use std::time::{Duration, SystemTime, UNIX_EPOCH};

use super::*;

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("rune-platform-fs-{}-", std::process::id()));
        Self(PathBuf::from(mkdtemp(&base.to_string_lossy()).unwrap()))
    }

    fn path(&self, rel: &str) -> PathBuf {
        self.0.join(rel)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn kind(e: io::Error) -> io::ErrorKind {
    e.kind()
}

#[test]
fn open_flags_follow_node() {
    let t = TempDir::new();
    let p = t.path("f");
    assert_eq!(open_options("r", None, false).unwrap().open(&p).map_err(kind).unwrap_err(), io::ErrorKind::NotFound);
    open_options("w", None, false).unwrap().open(&p).unwrap().write_all(b"abc").unwrap();
    assert_eq!(
        open_options("wx", None, false).unwrap().open(&p).map_err(kind).unwrap_err(),
        io::ErrorKind::AlreadyExists
    );
    open_options("a", None, false).unwrap().open(&p).unwrap().write_all(b"def").unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"abcdef");
    open_options("w+", None, false).unwrap().open(&p).unwrap();
    assert_eq!(fs::read(&p).unwrap(), b"");
    assert_eq!(open_options("rw", None, false).unwrap_err(), "BadArgument: unknown open flag \"rw\"");
}

#[cfg(unix)]
#[test]
fn open_respects_mode_and_no_follow() {
    use std::os::unix::fs::PermissionsExt;
    let t = TempDir::new();
    let p = t.path("private");
    open_options("w", Some(0o600), false).unwrap().open(&p).unwrap();
    assert_eq!(fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
    std::os::unix::fs::symlink(&p, t.path("link")).unwrap();
    assert!(open_options("r", None, true).unwrap().open(t.path("link")).is_err());
}

#[test]
fn temp_directories_are_unique() {
    let t = TempDir::new();
    let prefix = t.path("tmp-").to_string_lossy().into_owned();
    let (a, b) = (mkdtemp(&prefix).unwrap(), mkdtemp(&prefix).unwrap());
    assert_ne!(a, b);
    assert!(a.starts_with(&prefix) && a.len() == prefix.len() + 6);
    assert!(Path::new(&a).is_dir());
    assert!(random_suffix(32).unwrap().chars().all(|c| c.is_ascii_alphanumeric()));
}

#[test]
fn directories_list_relative_names() {
    let t = TempDir::new();
    fs::create_dir_all(t.path("a/b")).unwrap();
    fs::write(t.path("a/b/c.txt"), "x").unwrap();
    fs::write(t.path("top.txt"), "x").unwrap();
    let mut flat = read_dir(&t.0, false).unwrap();
    flat.sort();
    assert_eq!(flat, ["a", "top.txt"]);
    let mut deep = read_dir(&t.0, true).unwrap();
    deep.sort();
    assert_eq!(deep, ["a", "a/b", "a/b/c.txt", "top.txt"]);
}

#[test]
fn remove_handles_force_and_recursion() {
    let t = TempDir::new();
    remove(&t.path("missing"), false, true).unwrap();
    assert_eq!(kind(remove(&t.path("missing"), false, false).unwrap_err()), io::ErrorKind::NotFound);
    fs::create_dir_all(t.path("d/e")).unwrap();
    assert_eq!(kind(remove(&t.path("d"), false, false).unwrap_err()), io::ErrorKind::DirectoryNotEmpty);
    remove(&t.path("d/e"), false, false).unwrap();
    fs::write(t.path("d/f"), "x").unwrap();
    remove(&t.path("d"), true, false).unwrap();
    assert!(!t.path("d").exists());
}

#[test]
fn copy_keeps_existing_files_unless_asked() {
    let t = TempDir::new();
    fs::create_dir_all(t.path("src/sub")).unwrap();
    fs::write(t.path("src/sub/a.txt"), "new").unwrap();
    fs::create_dir_all(t.path("dst/sub")).unwrap();
    fs::write(t.path("dst/sub/a.txt"), "old").unwrap();
    copy(&t.path("src"), &t.path("dst"), false, false).unwrap();
    assert_eq!(fs::read_to_string(t.path("dst/sub/a.txt")).unwrap(), "old");
    copy(&t.path("src"), &t.path("dst"), true, true).unwrap();
    assert_eq!(fs::read_to_string(t.path("dst/sub/a.txt")).unwrap(), "new");
    let (src, dst) = (fs::metadata(t.path("src/sub/a.txt")).unwrap(), fs::metadata(t.path("dst/sub/a.txt")).unwrap());
    assert_eq!(src.modified().unwrap(), dst.modified().unwrap());
    assert_eq!(
        kind(copy(&t.path("src"), &t.path("src/sub/inner"), false, false).unwrap_err()),
        io::ErrorKind::InvalidInput
    );
}

#[cfg(unix)]
#[test]
fn copy_keeps_symlinks_verbatim() {
    let t = TempDir::new();
    fs::create_dir(t.path("src")).unwrap();
    std::os::unix::fs::symlink("target.txt", t.path("src/link")).unwrap();
    copy(&t.path("src"), &t.path("dst"), false, false).unwrap();
    assert_eq!(fs::read_link(t.path("dst/link")).unwrap(), Path::new("target.txt"));
}

#[test]
fn info_reports_types_and_sizes() {
    let t = TempDir::new();
    fs::write(t.path("f"), "hello").unwrap();
    let file = info(&fs::metadata(t.path("f")).unwrap());
    assert_eq!(file.get("type"), Some(&Data::str("File")));
    assert_eq!(file.get("size"), Some(&Data::str("5")));
    assert!(matches!(file.get("mtime"), Some(Data::Num(_))));
    let dir = info(&fs::metadata(&t.0).unwrap());
    assert_eq!(dir.get("type"), Some(&Data::str("Directory")));
    #[cfg(unix)]
    {
        assert!(matches!(dir.get("ino"), Some(Data::Str(_))));
        assert_eq!(dir.get("mode").and_then(|m| m.as_f32()).map(|m| m as u32 & 0o170000), Some(0o040000));
    }
}

#[test]
fn times_before_the_epoch_are_negative() {
    assert_eq!(millis(Ok(UNIX_EPOCH - Duration::from_secs(1))), Data::Num(-1000.0));
    assert_eq!(millis(Ok(UNIX_EPOCH + Duration::from_millis(1500))), Data::Num(1500.0));
    assert_eq!(millis(Err(io::Error::other("unsupported"))), Data::Nil);
    assert_eq!(time_arg(-1000.0), UNIX_EPOCH - Duration::from_secs(1));
    assert!(time_arg(1e12) > SystemTime::UNIX_EPOCH);
}

#[test]
fn utimes_sets_both_times() {
    let t = TempDir::new();
    fs::write(t.path("f"), "x").unwrap();
    let when = UNIX_EPOCH + Duration::from_secs(1_600_000_000);
    utimes(&t.path("f"), when, when).unwrap();
    assert_eq!(fs::metadata(t.path("f")).unwrap().modified().unwrap(), when);
}

#[test]
fn positional_reads_and_writes_leave_the_cursor() {
    let t = TempDir::new();
    let mut file = open_options("w+", None, false).unwrap().open(t.path("f")).unwrap();
    file.write_all(b"0123456789").unwrap();
    let mut buf = [0u8; 3];
    assert_eq!(read_at(&mut file, &mut buf, 4).unwrap(), 3);
    assert_eq!(&buf, b"456");
    assert_eq!(write_at(&mut file, b"ab", 0).unwrap(), 2);
    assert_eq!(fs::read(t.path("f")).unwrap(), b"ab23456789");
}
