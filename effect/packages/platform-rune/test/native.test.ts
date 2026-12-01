import { describe, expect, it } from "vitest"
import { parseFailure, toPlatformError } from "../src/internal/native.ts"

describe("native failures", () => {
  it("parses tagged messages", () => {
    expect(parseFailure(new Error("NotFound: No such file or directory (os error 2)"))).toEqual({
      tag: "NotFound",
      description: "No such file or directory (os error 2)"
    })
    expect(parseFailure(new Error("BadArgument: size is too large")).tag).toBe("BadArgument")
  })

  it("treats untagged messages as unknown, and type errors as bad arguments", () => {
    expect(parseFailure(new Error("Connection: refused"))).toEqual({ tag: "Unknown", description: "Connection: refused" })
    expect(parseFailure(new TypeError("path must be a string")).tag).toBe("BadArgument")
    expect(parseFailure("operation dropped")).toEqual({ tag: "Unknown", description: "operation dropped" })
  })

  it("builds platform errors", () => {
    const system = toPlatformError("FileSystem", "readFile", "/x")(new Error("PermissionDenied: denied"))
    expect(system.reason._tag).toBe("PermissionDenied")
    expect(system.reason).toMatchObject({ module: "FileSystem", method: "readFile", pathOrDescriptor: "/x" })
    const bad = toPlatformError("FileSystem", "open")(new Error("BadArgument: unknown open flag"))
    expect(bad.reason._tag).toBe("BadArgument")
    expect(bad.reason.description).toBe("unknown open flag")
  })
})
