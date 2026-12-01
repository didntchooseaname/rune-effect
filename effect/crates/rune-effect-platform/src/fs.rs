use std::collections::HashMap;
use std::fs::{self, File, FileType, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Data};

use crate::{Args, bad_argument, io_error, pool_fn, sync_fn};

const MAX_READ: u64 = 1 << 31;

type Handle = Arc<Mutex<File>>;

/// Open files, shared with the I/O pool so `open` can register a file from a worker.
#[derive(Default)]
struct Files {
    next: AtomicU32,
    map: Mutex<HashMap<u32, Handle>>,
}

impl Files {
    fn insert(&self, file: File) -> u32 {
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        self.map.lock().unwrap().insert(id, Arc::new(Mutex::new(file)));
        id
    }

    fn get(&self, id: u32) -> Result<Handle, String> {
        self.map.lock().unwrap().get(&id).cloned().ok_or_else(|| bad_argument(format!("file {id} is closed")))
    }
}

fn job(
    f: impl FnOnce() -> io::Result<Data> + Send + 'static,
) -> impl FnOnce() -> Result<Data, String> + Send + 'static {
    move || f().map_err(|e| io_error(&e))
}

fn nil<T>(_: T) -> Data {
    Data::Nil
}

fn mode_arg(args: &Args, i: usize) -> Result<Option<u32>, String> {
    args.opt_uint(i, "mode")?.map(|m| u32::try_from(m).map_err(|_| bad_argument("mode out of range"))).transpose()
}

fn str_path(p: &Path) -> Data {
    Data::Str(p.to_string_lossy().into())
}

pub(crate) fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let files = Arc::new(Files::default());

    o.set(
        "access",
        pool_fn(ctx, handle, |a| {
            let (path, readable, writable) = (a.str(0, "path")?, a.flag(1), a.flag(2));
            Ok(job(move || access(Path::new(&path), readable, writable).map(nil)))
        })?,
    )?;
    o.set(
        "copy",
        pool_fn(ctx, handle, |a| {
            let (from, to) = (a.str(0, "from")?, a.str(1, "to")?);
            let (overwrite, preserve) = (a.flag(2), a.flag(3));
            Ok(job(move || copy(Path::new(&from), Path::new(&to), overwrite, preserve).map(nil)))
        })?,
    )?;
    o.set(
        "copyFile",
        pool_fn(ctx, handle, |a| {
            let (from, to) = (a.str(0, "from")?, a.str(1, "to")?);
            Ok(job(move || fs::copy(from, to).map(nil)))
        })?,
    )?;
    o.set(
        "chmod",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            let mode = mode_arg(&a, 1)?.ok_or_else(|| "mode must be a number".to_owned())?;
            Ok(job(move || chmod(Path::new(&path), mode).map(nil)))
        })?,
    )?;
    o.set(
        "chown",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            let (uid, gid) = (a.uint(1, "uid")?, a.uint(2, "gid")?);
            Ok(job(move || chown(Path::new(&path), uid as u32, gid as u32).map(nil)))
        })?,
    )?;
    o.set(
        "link",
        pool_fn(ctx, handle, |a| {
            let (from, to) = (a.str(0, "from")?, a.str(1, "to")?);
            Ok(job(move || fs::hard_link(from, to).map(nil)))
        })?,
    )?;
    o.set(
        "symlink",
        pool_fn(ctx, handle, |a| {
            let (target, path) = (a.str(0, "target")?, a.str(1, "path")?);
            Ok(job(move || symlink(Path::new(&target), Path::new(&path)).map(nil)))
        })?,
    )?;
    o.set(
        "stat",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || fs::metadata(path).map(|m| info(&m))))
        })?,
    )?;
    o.set(
        "lstat",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || fs::symlink_metadata(path).map(|m| info(&m))))
        })?,
    )?;
    o.set(
        "mkdir",
        pool_fn(ctx, handle, |a| {
            let (path, recursive, mode) = (a.str(0, "path")?, a.flag(1), mode_arg(&a, 2)?);
            Ok(job(move || mkdir(Path::new(&path), recursive, mode).map(nil)))
        })?,
    )?;
    o.set(
        "mkdtemp",
        pool_fn(ctx, handle, |a| {
            let prefix = a.str(0, "prefix")?;
            Ok(job(move || mkdtemp(&prefix).map(|p| Data::Str(p.into()))))
        })?,
    )?;
    o.set(
        "readDir",
        pool_fn(ctx, handle, |a| {
            let (path, recursive) = (a.str(0, "path")?, a.flag(1));
            Ok(job(move || {
                read_dir(Path::new(&path), recursive)
                    .map(|names| Data::List(names.into_iter().map(|n| Data::Str(n.into())).collect()))
            }))
        })?,
    )?;
    o.set(
        "readDirEntries",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || {
                let mut out = Vec::new();
                for entry in fs::read_dir(path)? {
                    let entry = entry?;
                    out.push(Data::map([
                        ("name", Data::Str(entry.file_name().to_string_lossy().into())),
                        ("type", Data::str(type_name(&entry.file_type()?))),
                    ]));
                }
                Ok(Data::List(out))
            }))
        })?,
    )?;
    o.set(
        "readFile",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || fs::read(path).map(|b| Data::Bytes(b.into()))))
        })?,
    )?;
    o.set(
        "readLink",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || fs::read_link(path).map(|p| str_path(&p))))
        })?,
    )?;
    o.set(
        "realPath",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            Ok(job(move || fs::canonicalize(path).map(|p| str_path(&p))))
        })?,
    )?;
    o.set(
        "remove",
        pool_fn(ctx, handle, |a| {
            let (path, recursive, force) = (a.str(0, "path")?, a.flag(1), a.flag(2));
            Ok(job(move || remove(Path::new(&path), recursive, force).map(nil)))
        })?,
    )?;
    o.set(
        "rename",
        pool_fn(ctx, handle, |a| {
            let (from, to) = (a.str(0, "from")?, a.str(1, "to")?);
            Ok(job(move || fs::rename(from, to).map(nil)))
        })?,
    )?;
    o.set(
        "truncate",
        pool_fn(ctx, handle, |a| {
            let (path, len) = (a.str(0, "path")?, a.opt_uint(1, "length")?.unwrap_or(0));
            Ok(job(move || OpenOptions::new().write(true).open(path)?.set_len(len).map(nil)))
        })?,
    )?;
    o.set(
        "utimes",
        pool_fn(ctx, handle, |a| {
            let path = a.str(0, "path")?;
            let (atime, mtime) = (time_arg(a.num(1, "atime")?), time_arg(a.num(2, "mtime")?));
            Ok(job(move || utimes(Path::new(&path), atime, mtime).map(nil)))
        })?,
    )?;
    o.set(
        "writeFile",
        pool_fn(ctx, handle, |a| {
            let (path, data) = (a.str(0, "path")?, a.bytes(1, "data")?);
            let options = open_options(a.opt_str(2).as_deref().unwrap_or("w"), mode_arg(&a, 3)?, false)?;
            Ok(job(move || options.open(path)?.write_all(&data).map(nil)))
        })?,
    )?;

    let f = files.clone();
    o.set(
        "open",
        pool_fn(ctx, handle, move |a| {
            let path = a.str(0, "path")?;
            let options = open_options(a.opt_str(1).as_deref().unwrap_or("r"), mode_arg(&a, 2)?, a.flag(3))?;
            let files = f.clone();
            Ok(job(move || options.open(path).map(|file| Data::Num(f64::from(files.insert(file))))))
        })?,
    )?;
    let f = files.clone();
    o.set(
        "close",
        sync_fn(ctx, move |a| {
            f.map.lock().unwrap().remove(&a.id(0)?);
            Ok(Data::Nil)
        })?,
    )?;
    let f = files.clone();
    o.set(
        "read",
        pool_fn(ctx, handle, move |a| {
            let file = f.get(a.id(0)?)?;
            let size = a.uint(1, "size")?;
            if size > MAX_READ {
                return Err(bad_argument("size is too large"));
            }
            let position = a.opt_uint(2, "position")?;
            Ok(job(move || {
                let mut buf = vec![0u8; size as usize];
                let mut file = file.lock().unwrap();
                let n = match position {
                    Some(p) => read_at(&mut file, &mut buf, p)?,
                    None => file.read(&mut buf)?,
                };
                buf.truncate(n);
                Ok(Data::Bytes(buf.into()))
            }))
        })?,
    )?;
    let f = files.clone();
    o.set(
        "write",
        pool_fn(ctx, handle, move |a| {
            let file = f.get(a.id(0)?)?;
            let data = a.bytes(1, "data")?;
            let position = a.opt_uint(2, "position")?;
            Ok(job(move || {
                let mut file = file.lock().unwrap();
                let n = match position {
                    Some(p) => write_at(&mut file, &data, p)?,
                    None => file.write(&data)?,
                };
                Ok(Data::Num(n as f64))
            }))
        })?,
    )?;
    let f = files.clone();
    o.set(
        "fstat",
        pool_fn(ctx, handle, move |a| {
            let file = f.get(a.id(0)?)?;
            Ok(job(move || file.lock().unwrap().metadata().map(|m| info(&m))))
        })?,
    )?;
    let f = files.clone();
    o.set(
        "ftruncate",
        pool_fn(ctx, handle, move |a| {
            let file = f.get(a.id(0)?)?;
            let len = a.opt_uint(1, "length")?.unwrap_or(0);
            Ok(job(move || file.lock().unwrap().set_len(len).map(nil)))
        })?,
    )?;
    o.set(
        "fsync",
        pool_fn(ctx, handle, move |a| {
            let file = files.get(a.id(0)?)?;
            Ok(job(move || file.lock().unwrap().sync_all().map(nil)))
        })?,
    )?;
    Ok(o)
}

pub(crate) fn open_options(flag: &str, mode: Option<u32>, no_follow: bool) -> Result<OpenOptions, String> {
    let mut o = OpenOptions::new();
    match flag {
        "r" => o.read(true),
        "r+" => o.read(true).write(true),
        "w" => o.write(true).create(true).truncate(true),
        "wx" => o.write(true).create_new(true),
        "w+" => o.read(true).write(true).create(true).truncate(true),
        "wx+" => o.read(true).write(true).create_new(true),
        "a" => o.append(true).create(true),
        "ax" => o.append(true).create_new(true),
        "a+" => o.read(true).append(true).create(true),
        "ax+" => o.read(true).append(true).create_new(true),
        other => return Err(bad_argument(format!("unknown open flag {other:?}"))),
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        if let Some(mode) = mode {
            o.mode(mode);
        }
        if no_follow {
            o.custom_flags(libc::O_NOFOLLOW);
        }
    }
    #[cfg(not(unix))]
    {
        let _ = mode;
        if no_follow {
            return Err(bad_argument("noFollow is not supported on this platform"));
        }
    }
    Ok(o)
}

pub(crate) fn type_name(t: &FileType) -> &'static str {
    if t.is_file() {
        return "File";
    }
    if t.is_dir() {
        return "Directory";
    }
    if t.is_symlink() {
        return "SymbolicLink";
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::FileTypeExt;
        if t.is_block_device() {
            return "BlockDevice";
        }
        if t.is_char_device() {
            return "CharacterDevice";
        }
        if t.is_fifo() {
            return "FIFO";
        }
        if t.is_socket() {
            return "Socket";
        }
    }
    "Unknown"
}

pub(crate) fn millis(t: io::Result<SystemTime>) -> Data {
    match t {
        Ok(t) => Data::Num(match t.duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_secs_f64() * 1e3,
            Err(e) => -e.duration().as_secs_f64() * 1e3,
        }),
        Err(_) => Data::Nil,
    }
}

fn time_arg(ms: f64) -> SystemTime {
    let d = Duration::from_secs_f64(ms.abs() / 1e3);
    if ms >= 0.0 { UNIX_EPOCH + d } else { UNIX_EPOCH - d }
}

fn big(n: u64) -> Data {
    Data::Str(n.to_string().into())
}

/// `File.Info` fields; 64-bit integers cross as decimal strings so JS can make exact bigints.
pub(crate) fn info(m: &Metadata) -> Data {
    let mut fields = vec![
        ("type", Data::str(type_name(&m.file_type()))),
        ("mtime", millis(m.modified())),
        ("atime", millis(m.accessed())),
        ("birthtime", millis(m.created())),
        ("size", big(m.len())),
    ];
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        fields.extend([
            ("dev", big(m.dev())),
            ("ino", big(m.ino())),
            ("mode", Data::Num(f64::from(m.mode()))),
            ("nlink", big(m.nlink())),
            ("uid", Data::Num(f64::from(m.uid()))),
            ("gid", Data::Num(f64::from(m.gid()))),
            ("rdev", big(m.rdev())),
            ("blksize", big(m.blksize())),
            ("blocks", big(m.blocks())),
        ]);
    }
    #[cfg(not(unix))]
    {
        let kind = if m.is_dir() { 0o040000 } else { 0o100000 };
        let perm = if m.permissions().readonly() { 0o444 } else { 0o666 };
        fields.extend([("dev", big(0)), ("mode", Data::Num(f64::from(kind | perm)))]);
    }
    Data::map(fields)
}

fn access(path: &Path, readable: bool, writable: bool) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        let c = std::ffi::CString::new(path.as_os_str().as_bytes())
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
        let mut mode = libc::F_OK;
        if readable {
            mode |= libc::R_OK;
        }
        if writable {
            mode |= libc::W_OK;
        }
        // SAFETY: `c` is a valid NUL-terminated string for the duration of the call.
        if unsafe { libc::access(c.as_ptr(), mode) } == 0 { Ok(()) } else { Err(io::Error::last_os_error()) }
    }
    #[cfg(not(unix))]
    {
        let m = fs::metadata(path)?;
        if writable && m.permissions().readonly() {
            return Err(io::Error::from(io::ErrorKind::PermissionDenied));
        }
        let _ = readable;
        Ok(())
    }
}

fn chmod(path: &Path, mode: u32) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(mode))
    }
    #[cfg(not(unix))]
    {
        let mut p = fs::metadata(path)?.permissions();
        p.set_readonly(mode & 0o200 == 0);
        fs::set_permissions(path, p)
    }
}

fn chown(path: &Path, uid: u32, gid: u32) -> io::Result<()> {
    #[cfg(unix)]
    {
        std::os::unix::fs::chown(path, Some(uid), Some(gid))
    }
    #[cfg(not(unix))]
    {
        let _ = (path, uid, gid);
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
}

fn symlink(target: &Path, path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, path)
    }
    #[cfg(windows)]
    {
        let base = path.parent().unwrap_or(Path::new("."));
        if base.join(target).is_dir() {
            std::os::windows::fs::symlink_dir(target, path)
        } else {
            std::os::windows::fs::symlink_file(target, path)
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (target, path);
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
}

fn mkdir(path: &Path, recursive: bool, mode: Option<u32>) -> io::Result<()> {
    let mut b = fs::DirBuilder::new();
    b.recursive(recursive);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(mode.unwrap_or(0o777));
    }
    #[cfg(not(unix))]
    let _ = mode;
    b.create(path)
}

const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

pub(crate) fn random_suffix(len: usize) -> io::Result<String> {
    let mut bytes = vec![0u8; len];
    getrandom::fill(&mut bytes).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(bytes.iter().map(|b| ALPHABET[*b as usize % ALPHABET.len()] as char).collect())
}

/// `mkdtemp(3)`: `prefix` plus six random characters, created with mode 0700.
pub(crate) fn mkdtemp(prefix: &str) -> io::Result<String> {
    for _ in 0..64 {
        let path = format!("{prefix}{}", random_suffix(6)?);
        match mkdir(Path::new(&path), false, Some(0o700)) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "could not find an unused temporary name"))
}

/// Entry names relative to `root`; `recursive` walks into subdirectories but not through symlinks.
pub(crate) fn read_dir(root: &Path, recursive: bool) -> io::Result<Vec<String>> {
    let mut out = Vec::new();
    // Names use `/` on every platform, as `RunePath` does.
    let mut pending = vec![String::new()];
    while let Some(rel) = pending.pop() {
        for entry in fs::read_dir(root.join(&rel))? {
            let entry = entry?;
            let file = entry.file_name();
            let name = if rel.is_empty() { file.to_string_lossy().into_owned() } else { format!("{rel}/{}", file.to_string_lossy()) };
            if recursive && entry.file_type()?.is_dir() {
                pending.push(name.clone());
            }
            out.push(name);
        }
    }
    Ok(out)
}

pub(crate) fn remove(path: &Path, recursive: bool, force: bool) -> io::Result<()> {
    let meta = match fs::symlink_metadata(path) {
        Err(e) if force && e.kind() == io::ErrorKind::NotFound => return Ok(()),
        other => other?,
    };
    let result = match (meta.is_dir(), recursive) {
        (true, true) => fs::remove_dir_all(path),
        (true, false) => fs::remove_dir(path),
        (false, _) => fs::remove_file(path),
    };
    match result {
        Err(e) if force && e.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

/// Recursive copy like Node's `fs.cp` with `verbatimSymlinks`; existing files are kept
/// unless `overwrite`.
pub(crate) fn copy(from: &Path, to: &Path, overwrite: bool, preserve_times: bool) -> io::Result<()> {
    let meta = fs::symlink_metadata(from)?;
    if meta.is_dir()
        && let (Ok(src), Ok(dst)) = (fs::canonicalize(from), to.parent().map_or(Ok(PathBuf::new()), fs::canonicalize))
        && dst.join(to.file_name().unwrap_or_default()).starts_with(&src)
    {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "cannot copy a directory into itself"));
    }
    copy_entry(from, to, &meta, overwrite, preserve_times)
}

fn copy_entry(from: &Path, to: &Path, meta: &Metadata, overwrite: bool, preserve: bool) -> io::Result<()> {
    let exists = fs::symlink_metadata(to).is_ok();
    if meta.is_dir() {
        if !exists {
            fs::create_dir(to)?;
        }
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            let child = fs::symlink_metadata(entry.path())?;
            copy_entry(&entry.path(), &to.join(entry.file_name()), &child, overwrite, preserve)?;
        }
        if !exists {
            fs::set_permissions(to, meta.permissions())?;
        }
    } else if meta.file_type().is_symlink() {
        if exists {
            if !overwrite {
                return Ok(());
            }
            fs::remove_file(to)?;
        }
        symlink(&fs::read_link(from)?, to)?;
        return Ok(());
    } else {
        if exists && !overwrite {
            return Ok(());
        }
        fs::copy(from, to)?;
    }
    if preserve {
        utimes(to, meta.accessed()?, meta.modified()?)?;
    }
    Ok(())
}

fn utimes(path: &Path, atime: SystemTime, mtime: SystemTime) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        let spec = |t: SystemTime| {
            let d = t.duration_since(UNIX_EPOCH).unwrap_or_default();
            libc::timespec { tv_sec: d.as_secs() as libc::time_t, tv_nsec: d.subsec_nanos() as _ }
        };
        let times = [spec(atime), spec(mtime)];
        let c = std::ffi::CString::new(path.as_os_str().as_bytes())
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
        // SAFETY: `c` and `times` outlive the call.
        if unsafe { libc::utimensat(libc::AT_FDCWD, c.as_ptr(), times.as_ptr(), 0) } == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_WRITE_ATTRIBUTES, and FILE_FLAG_BACKUP_SEMANTICS so directories open too.
        let file = OpenOptions::new().access_mode(0x100).custom_flags(0x0200_0000).open(path)?;
        file.set_times(fs::FileTimes::new().set_accessed(atime).set_modified(mtime))
    }
    #[cfg(not(any(unix, windows)))]
    {
        let file = OpenOptions::new().write(true).open(path)?;
        file.set_times(fs::FileTimes::new().set_accessed(atime).set_modified(mtime))
    }
}

fn read_at(file: &mut File, buf: &mut [u8], position: u64) -> io::Result<usize> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::FileExt;
        match file.read_at(buf, position) {
            Err(e) if e.raw_os_error() == Some(libc::ESPIPE) => file.read(buf),
            other => other,
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileExt;
        file.seek_read(buf, position)
    }
    #[cfg(not(any(unix, windows)))]
    {
        use std::io::Seek;
        file.seek(io::SeekFrom::Start(position))?;
        file.read(buf)
    }
}

fn write_at(file: &mut File, buf: &[u8], position: u64) -> io::Result<usize> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::FileExt;
        match file.write_at(buf, position) {
            Err(e) if e.raw_os_error() == Some(libc::ESPIPE) => file.write(buf),
            other => other,
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileExt;
        file.seek_write(buf, position)
    }
    #[cfg(not(any(unix, windows)))]
    {
        use std::io::Seek;
        file.seek(io::SeekFrom::Start(position))?;
        file.write(buf)
    }
}

#[cfg(test)]
#[path = "fs_tests.rs"]
mod tests;
