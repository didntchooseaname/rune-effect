mod data;

pub use data::Data;

// QuickJS is C and needs a libc, so the engine builds for native targets only. On the web the
// page's own JavaScript engine runs the app and only `Data` crosses the boundary.
#[cfg(not(target_arch = "wasm32"))]
mod engine;

#[cfg(not(target_arch = "wasm32"))]
pub use engine::*;
