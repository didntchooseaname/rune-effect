use std::path::{Path, PathBuf};
use std::process::Command;

pub fn bundle(entry: &str, out: &str) {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("run from build.rs"));
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("run from build.rs"));
    let target = out_dir.join(out);
    let env_key = format!("RUNE_EFFECT_PREBUILT_{}", out.replace(['.', '-'], "_").to_uppercase());
    println!("cargo:rerun-if-env-changed={env_key}");
    println!("cargo:rerun-if-env-changed=RUNE_EFFECT_DEV");
    if let Ok(prebuilt) = std::env::var(&env_key) {
        std::fs::copy(&prebuilt, &target).unwrap_or_else(|e| panic!("{env_key}={prebuilt}: {e}"));
        return;
    }
    let workspace = find_workspace(&manifest);
    let entry_path = manifest.join(entry);
    for dir in [entry_path.parent().unwrap().to_path_buf(), workspace.join("packages"), workspace.join("tools/bundle")] {
        watch(&dir);
    }
    println!("cargo:rerun-if-changed={}", workspace.join("package.json").display());
    let bun = std::env::var("RUNE_EFFECT_BUN").unwrap_or_else(|_| "bun".into());
    let mut cmd = Command::new(&bun);
    cmd.current_dir(&workspace).arg(workspace.join("tools/bundle/build.ts")).arg(&entry_path).arg(&target);
    let release = std::env::var("PROFILE").is_ok_and(|p| p == "release");
    // Debug builds get development bundles (Effect UI's checks, DevTools); RUNE_EFFECT_DEV=0/1 overrides.
    let dev = std::env::var("RUNE_EFFECT_DEV").map_or(!release, |v| v != "0");
    if dev {
        cmd.arg("--dev");
    } else {
        cmd.arg("--minify");
    }
    match cmd.status() {
        Ok(s) if s.success() => {}
        Ok(s) => panic!("bundling {} failed ({s})", entry_path.display()),
        Err(e) => panic!("can't run `{bun}` to bundle {} ({e}); install bun or set {env_key}", entry_path.display()),
    }
    write_bytecode(&target, release);
}

// Bytecode only when the engine running here matches the app's target; elsewhere the app
// loads the source (an empty file).
fn write_bytecode(bundle: &Path, strip: bool) {
    println!("cargo:rerun-if-env-changed=RUNE_EFFECT_BYTECODE");
    let out = bundle.with_extension("js.bc");
    let same_target = std::env::var("HOST").ok() == std::env::var("TARGET").ok();
    let wanted = std::env::var("RUNE_EFFECT_BYTECODE").map_or(true, |v| v != "0");
    let bytes = if same_target && wanted {
        let source = std::fs::read_to_string(bundle).expect("bundle");
        let engine = rune_effect_js::Engine::new(Default::default()).expect("engine");
        engine
            .compile_module_with("app.js", &source, strip)
            .unwrap_or_else(|e| panic!("compiling {} to bytecode failed: {e}", bundle.display()))
    } else {
        Vec::new()
    };
    std::fs::write(&out, bytes).expect("write bytecode");
}

fn find_workspace(start: &Path) -> PathBuf {
    let mut dir = start;
    loop {
        if dir.join("tools/bundle/build.ts").is_file() {
            return dir.to_path_buf();
        }
        dir = dir.parent().expect("rune-effect workspace (tools/bundle/build.ts) not found above the crate");
    }
}

fn watch(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        if name == "node_modules" || name == "dist" {
            continue;
        }
        if path.is_dir() {
            watch(&path);
        } else if path.extension().is_some_and(|e| e == "ts" || e == "json") {
            println!("cargo:rerun-if-changed={}", path.display());
        }
    }
}
