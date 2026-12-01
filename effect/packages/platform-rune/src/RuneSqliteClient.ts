import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Reactivity from "effect/reactivity/Reactivity"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Client from "effect/sql/SqlClient"
import type { Connection } from "effect/sql/SqlConnection"
import { classifySqliteError, SqlError } from "effect/sql/SqlError"
import * as Statement from "effect/sql/Statement"
import * as Stream from "effect/Stream"
import { messageOf, natives, type SqlResult } from "./internal/native.ts"

const ATTR_DB_SYSTEM_NAME = "db.system.name"
const MAX_BUSY_TIMEOUT = 2_147_483_647

export const TypeId: TypeId = "~@effect/platform-rune/SqliteClient"

export type TypeId = "~@effect/platform-rune/SqliteClient"

export interface SqliteClient extends Client.Base {
  readonly [TypeId]: TypeId
  readonly config: SqliteClientConfig
  readonly backup: (destination: string) => Effect.Effect<BackupMetadata, SqlError>
  readonly loadExtension: (path: string) => Effect.Effect<void, SqlError>
  readonly updateValues: never
}

export interface BackupMetadata {
  readonly totalPages: number
  readonly remainingPages: number
}

export const SqliteClient = Context.Service<SqliteClient, SqliteClient & Client.SqlClient>(
  "@effect/platform-rune/SqliteClient"
)

export interface SqliteClientConfig {
  readonly filename: string
  readonly readonly?: boolean | undefined
  readonly prepareCacheSize?: number | undefined
  readonly disableWAL?: boolean | undefined
  readonly busyTimeout?: Duration.Input | undefined
  readonly spanAttributes?: Record<string, unknown> | undefined
  readonly transformResultNames?: ((str: string) => string) | undefined
  readonly transformQueryNames?: ((str: string) => string) | undefined
}

interface SqliteConnection extends Connection {
  readonly isTransaction: () => boolean
  readonly backup: (destination: string) => Effect.Effect<BackupMetadata, SqlError>
  readonly loadExtension: (path: string) => Effect.Effect<void, SqlError>
}

/** Natives fail with `"SQLITE:<extended code>:<message>"`. */
const sqliteCause = (cause: unknown): unknown => {
  const match = /^SQLITE:(\d+):([\s\S]*)$/.exec(messageOf(cause))
  if (match === null) return cause
  return Object.assign(new Error(match[2]), { errno: Number(match[1]) })
}

const classifyError = (cause: unknown, message: string, operation: string) =>
  classifySqliteError(sqliteCause(cause), { message, operation })

const toParam = (value: unknown): unknown =>
  typeof value === "bigint" ? { $bigint: value.toString() } : value === null ? undefined : value

const fromValue = (value: unknown): unknown => {
  if (value === undefined) return null
  if (typeof value === "object" && value !== null && !(value instanceof Uint8Array)) {
    return BigInt((value as { readonly $bigint: string }).$bigint)
  }
  return value
}

const valuesOf = (result: SqlResult): Array<Array<unknown>> =>
  "rows" in result ? result.rows.map((row) => row.map(fromValue)) : []

const objectsOf = (result: SqlResult): Array<Record<string, unknown>> => {
  if (!("rows" in result)) return []
  const columns = result.columns
  return result.rows.map((row) => {
    const out: Record<string, unknown> = {}
    for (let i = 0; i < columns.length; i++) out[columns[i]] = fromValue(row[i])
    return out
  })
}

export const make = (
  options: SqliteClientConfig
): Effect.Effect<SqliteClient & Client.SqlClient, SqlError, Scope.Scope | Reactivity.Reactivity> =>
  Effect.gen(function*() {
    const compiler = Statement.makeCompilerSqlite(options.transformQueryNames)
    const transformRows = options.transformResultNames
      ? Statement.defaultTransforms(options.transformResultNames).array
      : undefined
    const sql = natives().sql
    const busyTimeout = Math.min(
      MAX_BUSY_TIMEOUT,
      Math.max(0, Math.round(Duration.toMillis(options.busyTimeout ?? Duration.seconds(5))))
    )

    const makeConnection = Effect.gen(function*() {
      const { id, ready } = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            sql.open(options.filename, {
              readonly: options.readonly ?? false,
              cacheSize: options.prepareCacheSize ?? 200,
              busyTimeout,
              wal: options.disableWAL !== true
            }),
          catch: (cause) => new SqlError({ reason: classifyError(cause, "Failed to open database", "connect") })
        }),
        ({ id }) => Effect.sync(() => sql.close(id))
      )
      yield* Effect.tryPromise({
        try: () => ready,
        catch: (cause) => new SqlError({ reason: classifyError(cause, "Failed to open database", "connect") })
      })

      let inTransaction = false
      const run = (statement: string, params: ReadonlyArray<unknown>, cached: boolean, raw: boolean) =>
        Effect.withFiber<SqlResult, SqlError>((fiber) => {
          const safeIntegers = Context.get(fiber.context, Client.SafeIntegers)
          return Effect.tryPromise({
            try: () => sql.query(id, statement, params.map(toParam), { cached, raw, safeIntegers }),
            catch: (cause) => new SqlError({ reason: classifyError(cause, "Failed to execute statement", "execute") })
          }).pipe(Effect.tap((result) =>
            Effect.sync(() => {
              inTransaction = result.tx
            })
          ))
        })
      const rows = (
        statement: string,
        params: ReadonlyArray<unknown>,
        cached: boolean,
        transform: (<A extends object>(row: ReadonlyArray<A>) => ReadonlyArray<A>) | undefined
      ) =>
        Effect.map(run(statement, params, cached, false), (result) => {
          const objects = objectsOf(result)
          return transform ? transform(objects) : objects
        })

      const connection: SqliteConnection = {
        isTransaction: () => inTransaction,
        execute: (statement, params, transform) => rows(statement, params, true, transform),
        executeRaw: (statement, params) =>
          Effect.map(run(statement, params, true, true), (result) =>
            "rows" in result
              ? objectsOf(result)
              : { changes: result.changes, lastInsertRowid: fromValue(result.lastInsertRowid) }),
        executeValues: (statement, params) => Effect.map(run(statement, params, true, false), valuesOf),
        executeValuesUnprepared: (statement, params) => Effect.map(run(statement, params, false, false), valuesOf),
        executeUnprepared: (statement, params, transform) => rows(statement, params ?? [], false, transform),
        executeStream: () => Stream.die("executeStream not implemented"),
        backup: (destination) =>
          Effect.tryPromise({
            try: () => sql.backup(id, destination),
            catch: (cause) => new SqlError({ reason: classifyError(cause, "Failed to backup database", "backup") })
          }),
        loadExtension: () =>
          Effect.fail(
            new SqlError({
              reason: classifyError(new Error("extensions are not supported"), "Failed to load extension", "loadExtension")
            })
          )
      }
      return connection
    })

    const connection = yield* makeConnection
    const { acquirer, borrower, isTransaction, onCommitFailure, transactionAcquirer } = Client.makeSqliteAcquirers({
      connection: Effect.succeed(connection),
      semaphore: yield* Semaphore.make(1),
      isTransaction: (conn) => conn.isTransaction()
    })

    return Object.assign(
      (yield* Client.make({
        driver: "sqlite-rune",
        acquirer,
        borrower,
        compiler,
        transactionAcquirer,
        onCommitFailure,
        isTransaction,
        releaseSavepoint: (name) => `RELEASE SAVEPOINT ${name}`,
        beginTransaction: options.readonly === true ? "BEGIN" : "BEGIN IMMEDIATE",
        spanAttributes: [
          ...(options.spanAttributes ? Object.entries(options.spanAttributes) : []),
          [ATTR_DB_SYSTEM_NAME, "sqlite"]
        ],
        transformRows
      })) as SqliteClient & Client.SqlClient,
      {
        [TypeId]: TypeId as TypeId,
        config: options,
        backup: (destination: string) => Effect.scoped(Effect.flatMap(acquirer, (_) => _.backup(destination))),
        loadExtension: (path: string) => Effect.scoped(Effect.flatMap(acquirer, (_) => _.loadExtension(path)))
      }
    )
  })

export const layerConfig = (
  config: Config.Wrap<SqliteClientConfig>
): Layer.Layer<SqliteClient | Client.SqlClient, Config.ConfigError | SqlError> =>
  Layer.effectContext(
    Config.unwrap(config).pipe(
      Effect.flatMap(make),
      Effect.map((client) => Context.make(SqliteClient, client).pipe(Context.add(Client.SqlClient, client)))
    )
  ).pipe(Layer.provide(Reactivity.layer))

export const layer = (config: SqliteClientConfig): Layer.Layer<SqliteClient | Client.SqlClient, SqlError> =>
  Layer.effectContext(
    Effect.map(make(config), (client) => Context.make(SqliteClient, client).pipe(Context.add(Client.SqlClient, client)))
  ).pipe(Layer.provide(Reactivity.layer))
