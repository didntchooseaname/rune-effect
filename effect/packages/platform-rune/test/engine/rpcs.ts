import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as Schema from "effect/Schema"

export class WorkerRpcs extends RpcGroup.make(
  Rpc.make("Sum", { payload: { values: Schema.Array(Schema.Number) }, success: Schema.Number }),
  Rpc.make("Exists", { payload: { path: Schema.String }, success: Schema.Boolean }),
  Rpc.make("Fail", { error: Schema.String })
) {}
