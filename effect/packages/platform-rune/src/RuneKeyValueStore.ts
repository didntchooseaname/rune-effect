import * as Layer from "effect/Layer"
import * as KeyValueStore from "effect/persistence/KeyValueStore"
import type * as PlatformError from "effect/PlatformError"
import type { SqlError } from "effect/sql/SqlError"
import * as RuneFileSystem from "./RuneFileSystem.ts"
import * as RunePath from "./RunePath.ts"
import * as RuneSqliteClient from "./RuneSqliteClient.ts"

/** One file per key in `directory`, created when missing. */
export const layerFileSystem = (
  directory: string
): Layer.Layer<KeyValueStore.KeyValueStore, PlatformError.PlatformError> =>
  KeyValueStore.layerFileSystem(directory).pipe(Layer.provide(Layer.mergeAll(RuneFileSystem.layer, RunePath.layer)))

/** A table in an SQLite database file. */
export const layerSqlite = (
  options: RuneSqliteClient.SqliteClientConfig & KeyValueStore.LayerSqlOptions
): Layer.Layer<KeyValueStore.KeyValueStore, SqlError> =>
  KeyValueStore.layerSql(options.table === undefined ? {} : { table: options.table }).pipe(
    Layer.provide(RuneSqliteClient.layer(options))
  )
