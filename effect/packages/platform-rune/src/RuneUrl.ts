/**
 * `URL` and `URLSearchParams` for engines without them. The platform layers install them
 * on first use; call `install` when app code needs them earlier.
 */
export { installGlobals as install, URL, URLSearchParams } from "./internal/url.ts"
