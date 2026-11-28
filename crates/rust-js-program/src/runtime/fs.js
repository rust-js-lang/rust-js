// std's files (#1156), through Node's fs, `$nodeFs`, which in a browser
// panics, saying what needed it (ADR 0391). A `File` is `{ fd, pos, path,
// read, write, append }`: its descriptor and the position std's would keep, a
// `u64` passed to each read and write, so `Seek` moves it as `lseek` would;
// the path it was opened by, made absolute, and the modes it was opened
// with, which `{:?}` shows (#1397); and whether it was opened to append,
// `O_APPEND`, whose writes go to its end. It's closed once it's collected:
// rustc checks a program for a target whose `File` drops nothing, so its
// MIR has no drop of one (ADR 0425, amended). An `io::Result<()>`'s `Err` is
// thrown (ADR 0462), another's a value.

// Each file's descriptor, and each directory's that's read, closed once
// it's collected, its error unseen, as std's drop's is (difference 51;
// exact close at Rust's drop, #1391): made where one is first opened.
let $openFiles;
// `close()` of each held: a file's descriptor, or a directory being read.
function $closeOnCollect(owner, held) {
  $openFiles ??= new FinalizationRegistry((opened) => {
    try {
      if (typeof opened === "number") $nodeFs("`std::fs::File`").closeSync(opened);
      else opened.closeSync();
    } catch {}
  });
  $openFiles.register(owner, held);
}
// A file of a descriptor just opened from `path`, its modes as std's
// `get_mode` reads them, the access mode it was opened with, and whether it
// appends; closed once it's collected.
function $opened(fd, path, read, write, append) {
  const absolute = $process("`std::fs::File`").getBuiltinModule("node:path").resolve(path);
  const file = { fd, pos: 0n, path: absolute, read, write, append };
  $closeOnCollect(file, fd);
  return file;
}

// std's `decode_error_kind` of each code it maps, and the code's message,
// `strerror`'s: glibc's, then macOS's where it differs. A code std doesn't
// map is `Uncategorized`, `EBADF`'s too.
const $osErrors = {
  E2BIG: ["ArgumentListTooLong", "Argument list too long"],
  EACCES: ["PermissionDenied", "Permission denied"],
  EADDRINUSE: ["AddrInUse", "Address already in use"],
  EADDRNOTAVAIL: ["AddrNotAvailable", "Cannot assign requested address", "Can't assign requested address"],
  EAGAIN: ["WouldBlock", "Resource temporarily unavailable"],
  EBADF: ["Uncategorized", "Bad file descriptor"],
  EBUSY: ["ResourceBusy", "Device or resource busy", "Resource busy"],
  ECONNABORTED: ["ConnectionAborted", "Software caused connection abort"],
  ECONNREFUSED: ["ConnectionRefused", "Connection refused"],
  ECONNRESET: ["ConnectionReset", "Connection reset by peer"],
  EDEADLK: ["Deadlock", "Resource deadlock avoided"],
  EDQUOT: ["QuotaExceeded", "Disk quota exceeded"],
  EEXIST: ["AlreadyExists", "File exists"],
  EFBIG: ["FileTooLarge", "File too large"],
  EHOSTUNREACH: ["HostUnreachable", "No route to host"],
  EINPROGRESS: ["InProgress", "Operation now in progress"],
  EINTR: ["Interrupted", "Interrupted system call"],
  EINVAL: ["InvalidInput", "Invalid argument"],
  EIO: ["InputOutputError", "Input/output error"],
  EISDIR: ["IsADirectory", "Is a directory"],
  ELOOP: ["FilesystemLoop", "Too many levels of symbolic links"],
  EMFILE: ["TooManyOpenFiles", "Too many open files"],
  EMLINK: ["TooManyLinks", "Too many links"],
  ENAMETOOLONG: ["InvalidFilename", "File name too long"],
  ENETDOWN: ["NetworkDown", "Network is down"],
  ENETUNREACH: ["NetworkUnreachable", "Network is unreachable"],
  ENFILE: ["TooManyOpenFiles", "Too many open files in system"],
  ENOENT: ["NotFound", "No such file or directory"],
  ENOMEM: ["OutOfMemory", "Cannot allocate memory"],
  ENOSPC: ["StorageFull", "No space left on device"],
  ENOSYS: ["Unsupported", "Function not implemented"],
  ENOTCONN: ["NotConnected", "Transport endpoint is not connected", "Socket is not connected"],
  ENOTDIR: ["NotADirectory", "Not a directory"],
  ENOTEMPTY: ["DirectoryNotEmpty", "Directory not empty"],
  EOPNOTSUPP: ["Unsupported", "Operation not supported", "Operation not supported on socket"],
  EPERM: ["PermissionDenied", "Operation not permitted"],
  EPIPE: ["BrokenPipe", "Broken pipe"],
  EROFS: ["ReadOnlyFilesystem", "Read-only file system"],
  ESPIPE: ["NotSeekable", "Illegal seek"],
  ESTALE: ["StaleNetworkFileHandle", "Stale file handle", "Stale NFS file handle"],
  ETIMEDOUT: ["TimedOut", "Connection timed out", "Operation timed out"],
  ETXTBSY: ["ExecutableFileBusy", "Text file busy"],
  EXDEV: ["CrossesDevices", "Invalid cross-device link", "Cross-device link"],
};

// std's `io::Error` of Node's error of a call, `e`: its number the OS's,
// which Node's is the negation of, its kind and message std's of its code.
// Of a code the table hasn't, `Uncategorized` and Node's words (ADR 0262,
// a known difference).
function $osError(e) {
  const known = $osErrors[e.code];
  if (known === undefined) {
    const words = e.message.slice(e.code.length + 2).split(`, ${e.syscall}`)[0];
    return new $IoError("Uncategorized", undefined, words, -e.errno);
  }
  const [kind, message, darwin] = known;
  const platform = $process("`std::io::Error`").platform;
  return new $IoError(kind, undefined, platform === "darwin" && darwin !== undefined ? darwin : message, -e.errno);
}
// `io::Error::from_raw_os_error(code)`: the OS's error of its number, named
// as the platform names it, Node's `os.constants.errno`, the name the table
// knows first where two share it, `EAGAIN`'s and not `EWOULDBLOCK`'s; its
// kind and message std's, as `$osError` gives them. One the platform names
// that the table hasn't, `Uncategorized` and Node's words, the decided
// difference (ADR 0262); one it doesn't name, `strerror`'s own words of a
// number it doesn't know, glibc's or macOS's, and `Uncategorized`.
function $osErrorOf(code) {
  const process = $process("`std::io::Error::from_raw_os_error`");
  const names = Object.entries(process.getBuiltinModule("node:os").constants.errno)
    .filter(([, number]) => number === code)
    .map(([name]) => name);
  const name = names.find((name) => $osErrors[name] !== undefined) ?? names[0];
  if (name === undefined) {
    const darwin = process.platform === "darwin";
    const words = code === 0 ? (darwin ? "Undefined error: 0" : "Success") : darwin ? `Unknown error: ${code}` : `Unknown error ${code}`;
    return new $IoError("Uncategorized", undefined, words, code);
  }
  const words = process.getBuiltinModule("node:util").getSystemErrorMessage(-code);
  return $osError({ code: name, errno: -code, message: `${name}: ${words}`, syscall: "from_raw_os_error" });
}
// Node's form of an error of the OS's the runtime finds itself, `lseek`'s
// `EINVAL` or `ESPIPE`: its number, both platforms'.
function $osFailure(code, errno) {
  return { code, errno: -errno, message: `${code}: `, syscall: "lseek" };
}

// Whether `e` is Node's error of a call of the OS's, which `$osError` reads.
function $fromOs(e) {
  return typeof e?.errno === "number" && typeof e.code === "string";
}
// `f()`'s value, `Ok`, or its error of the OS's, `Err`.
function $fsTry(f) {
  try {
    return { TAG: "Ok", _0: f() };
  } catch (e) {
    if (!$fromOs(e)) throw e;
    return { TAG: "Err", _0: $osError(e) };
  }
}
// `f()`, an `io::Result<()>`'s: its error of the OS's, thrown.
function $fsThrow(f) {
  try {
    f();
  } catch (e) {
    throw $fromOs(e) ? $osError(e) : e;
  }
}

// `File::open(path)`: read only.
function $fileOpen(path) {
  const fs = $nodeFs("`std::fs::File::open`");
  return $fsTry(() => $opened(fs.openSync(path, fs.constants.O_RDONLY), path, true, false, false));
}
// `File::create(path)`: written from its start, made where there's none.
function $fileCreate(path) {
  const fs = $nodeFs("`std::fs::File::create`");
  const { O_WRONLY, O_CREAT, O_TRUNC } = fs.constants;
  return $fsTry(() => $opened(fs.openSync(path, O_WRONLY | O_CREAT | O_TRUNC, 0o666), path, false, true, false));
}

// An `OpenOptions`: its flags, each set by its method, which gives back the
// options, std's `&mut Self`, so they chain as Rust's do; `open(path)` opens
// a file of them.
class $OpenOptions {
  flags = { read: false, write: false, append: false, truncate: false, create: false, createNew: false };
  read(on) {
    this.flags.read = on;
    return this;
  }
  write(on) {
    this.flags.write = on;
    return this;
  }
  append(on) {
    this.flags.append = on;
    return this;
  }
  truncate(on) {
    this.flags.truncate = on;
    return this;
  }
  create(on) {
    this.flags.create = on;
    return this;
  }
  createNew(on) {
    this.flags.createNew = on;
    return this;
  }
  open(path) {
    return $openWith(this.flags, path);
  }
}
// `OpenOptions::new()` and `File::options()`: every flag off.
function $openOptions() {
  return new $OpenOptions();
}
// std's `io::Error::new(InvalidInput, message)` of options that open nothing.
function $openInvalid(message) {
  return { TAG: "Err", _0: new $IoError("InvalidInput", { value: message, impl: $stringError() }) };
}
// `options.open(path)`, of its flags: std's `get_access_mode`, then
// `get_creation_mode`, word for word, and their flags opened.
function $openWith(o, path) {
  const fs = $nodeFs("`std::fs::OpenOptions::open`");
  const { O_RDONLY, O_WRONLY, O_RDWR, O_APPEND, O_CREAT, O_TRUNC, O_EXCL } = fs.constants;
  const creating = o.create || o.createNew || o.truncate;
  const asked = "creating or truncating a file requires write or append access";
  if (!o.read && !o.write && !o.append) {
    return $openInvalid(creating ? asked : "must specify at least one of read, write, or append access");
  }
  const access = o.append ? (o.read ? O_RDWR : O_WRONLY) | O_APPEND : o.read && o.write ? O_RDWR : o.write ? O_WRONLY : O_RDONLY;
  if (!o.write && !o.append && creating) return $openInvalid(asked);
  // 1.100's words, where 1.99 said `asked`'s (ADR 0109, amended).
  if (o.append && o.truncate && !o.createNew) return $openInvalid("append and truncate cannot both be enabled");
  const creation = o.createNew ? O_CREAT | O_EXCL : (o.create ? O_CREAT : 0) | (o.truncate ? O_TRUNC : 0);
  // Its modes, `O_ACCMODE`'s: read where asked, written where it's written
  // or appended to.
  return $fsTry(() => $opened(fs.openSync(path, access | creation, 0o666), path, o.read, o.write || o.append, o.append));
}

// `n` bytes read into `buf` from `at`, at the file's position, which moves
// past them. One that can't seek, a pipe's, reads where it is.
function $fileReadInto(f, buf, at, n) {
  const fs = $nodeFs("`std::fs::File`");
  const bytes = new Uint8Array(n);
  let read;
  try {
    read = fs.readSync(f.fd, bytes, 0, n, f.pos);
  } catch (e) {
    if (e?.code !== "ESPIPE") throw e;
    read = fs.readSync(f.fd, bytes, 0, n, null);
  }
  for (let i = 0; i < read; i++) buf[at + i] = bytes[i];
  f.pos += BigInt(read);
  return read;
}
// What std's `buffer_capacity_required` says is left: its length past its
// position, or none where it can't say.
function $fileLeft(f) {
  try {
    const size = BigInt($nodeFs("`std::fs::File`").fstatSync(f.fd).size);
    return size > f.pos ? Number(size - f.pos) : 0;
  } catch {
    return 0;
  }
}
// Whether the file can't seek, a pipe or a socket, whose `lseek` is `ESPIPE`.
function $unseekable(f) {
  const stat = $nodeFs("`std::fs::File`").fstatSync(f.fd);
  return stat.isFIFO() || stat.isSocket();
}

// `impl Read for File` and `impl Seek for File`: std's, each a call of the
// OS's at the file's position; what `Read` provides, `read_exact`, std's
// default over its `read`.
const $fileReader = {
  Read: () => $fileReader,
  read: (r, buf) => $fsTry(() => $fileReadInto(r.value, buf, 0, buf.length)),
  readExact: (r, buf) => $defaultReadExact($fileReader, r, buf),
  // Room for what's left first, `try_reserve`, as std's does, then all of it.
  readToEnd(r, v) {
    const f = r.value;
    const len = v.length;
    $reserve(v, $fileLeft(f), 1);
    const read = $fsTry(() => {
      const chunk = new Array(8192);
      let all = 0;
      while (true) {
        const n = $fileReadInto(f, chunk, 0, chunk.length);
        if (n === 0) return all;
        for (let i = 0; i < n; i++) v.push(chunk[i]);
        all += n;
      }
    });
    return $grewUnsized(v, len, read);
  },
  // What's read kept where it's UTF-8, as `append_to_string` keeps it.
  readToString: (r, s) => $appendToString(s, (bytes) => $fileReader.readToEnd(r, bytes)),
  // `lseek`'s: `Start(n)` is `n`, `End(n)` and `Current(n)` from its length or
  // its position; `EINVAL` where that's below 0 or past an `off_t`.
  seek(r, style) {
    const f = r.value;
    return $fsTry(() => {
      if ($unseekable(f)) throw $osFailure("ESPIPE", 29);
      const fs = $nodeFs("`std::fs::File`");
      const base = style.TAG === "Start" ? 0n : style.TAG === "End" ? BigInt(fs.fstatSync(f.fd).size) : f.pos;
      const n = base + style._0;
      if (n < 0n || n > 0x7fffffffffffffffn) throw $osFailure("EINVAL", 22);
      f.pos = n;
      return n;
    });
  },
  streamPosition: (r) => $fileReader.seek(r, { TAG: "Current", _0: 0n }),
  seekRelative: (r, offset) => $defaultSeekRelative($fileReader, r, offset),
};

// `impl Write for File`'s `write`: `bytes` written at its position, which
// moves past them; of one opened to append, at its end, where it's then.
// Node writes at a position below 2^53 alone, a `number`'s.
function $fileWrite(w, bytes) {
  const f = w.value;
  return $fsTry(() => {
    const fs = $nodeFs("`std::fs::File`");
    const data = Uint8Array.from(bytes);
    if (f.append) {
      const n = fs.writeSync(f.fd, data, 0, data.length, null);
      f.pos = BigInt(fs.fstatSync(f.fd).size);
      return n;
    }
    if (f.pos > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw $unsupported("rust-js does not support a write to a file past 2^53 bytes, where Node writes none (#1418)");
    }
    let n;
    try {
      n = fs.writeSync(f.fd, data, 0, data.length, Number(f.pos));
    } catch (e) {
      if (e?.code !== "ESPIPE") throw e;
      n = fs.writeSync(f.fd, data, 0, data.length, null);
    }
    f.pos += BigInt(n);
    return n;
  });
}
// `impl Write for File`: its `write`, and what `Write` provides over it,
// std's; a file's writes aren't buffered, so `flush` does nothing.
const $fileWriter = {
  write: $fileWrite,
  writeAll: (w, bytes) => $ioWriteAll($fileWrite)(w, bytes),
  writeFmt: (w, args) => $ioWriteFmt($ioWriteAll($fileWrite))(w, args),
  flush: () => {},
};

// `f.metadata()`: `fstat`'s, Node's `Stats` of its numbers as `bigint`s,
// a `u64` length's and a time's nanoseconds whole.
function $fileMetadata(f) {
  return $fsTry(() => $nodeFs("`std::fs::File::metadata`").fstatSync(f.fd, { bigint: true }));
}
// `f.sync_all()`: `fsync`, `F_FULLFSYNC` on macOS, as std's.
function $fileSyncAll(f) {
  const fs = $nodeFs("`std::fs::File::sync_all`");
  $fsThrow(() => fs.fsyncSync(f.fd));
}
// `f.sync_data()`: `fdatasync`.
function $fileSyncData(f) {
  const fs = $nodeFs("`std::fs::File::sync_data`");
  $fsThrow(() => fs.fdatasyncSync(f.fd));
}
// `f.set_len(size)`: `ftruncate`, its position where it was. A size past an
// `off_t` is std's error of its conversion, a `TryFromIntError`'s; one past
// 2^53, which Node's `ftruncateSync` takes as a `number`, is refused where it
// runs, as a write there is.
function $fileSetLen(f, size) {
  if (size > 0x7fffffffffffffffn) {
    const tried = $tryFromInt(size, 0n, 0x7fffffffffffffffn)._0;
    throw new $IoError("InvalidInput", { value: tried, impl: $parseErrorDyn("core::num::error::TryFromIntError") });
  }
  if (size > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw $unsupported("rust-js does not support a file's length past 2^53 bytes, which Node sets none of (#1418)");
  }
  const fs = $nodeFs("`std::fs::File::set_len`");
  $fsThrow(() => fs.ftruncateSync(f.fd, Number(size)));
}
// `{:?}` of a `File`, std's on unix: `File { fd, path, read, write }`, its
// descriptor Node's, its path what the one it was opened by resolves to now,
// `realpath`'s, as macOS's `F_GETPATH` and Linux's `/proc/self/fd` say it,
// left out where it resolves to none, a file removed since (difference 54),
// and the modes it was opened with; a number and a `bool` given the
// options, as std's `debug_struct` gives each field them.
function $fileDebug(f, options) {
  const fd = $formatted($debugInt(String(f.fd), (f.fd >>> 0).toString(16), options), options, true);
  const fields = [`fd: ${fd}`];
  let path;
  try {
    path = $nodeFs("`std::fs::File`").realpathSync(f.path);
  } catch {}
  if (path !== undefined) fields.push(`path: ${$debugStr(path)}`);
  fields.push(`read: ${$formatted(String(f.read), options)}`, `write: ${$formatted(String(f.write), options)}`);
  return options?.alternate ? $pretty("File {", fields, "}") : `File { ${fields.join(", ")} }`;
}

// A `FileType` is the kind of file a `Stats` or a `Dirent` says, its name:
// `"file"`, `"dir"`, `"symlink"`, or one of the rest, each its own, as std's
// mode's `S_IFMT` bits are, so `==` of two is JS's.
function $fileType(stats) {
  if (stats.isFile()) return "file";
  if (stats.isDirectory()) return "dir";
  if (stats.isSymbolicLink()) return "symlink";
  if (stats.isFIFO()) return "fifo";
  if (stats.isSocket()) return "socket";
  if (stats.isBlockDevice()) return "blockDevice";
  return stats.isCharacterDevice() ? "charDevice" : undefined;
}
// `{:?}` of a `FileType`, std's: what it is of the three it says.
function $fileTypeDebug(type, options) {
  const fields = [
    `is_file: ${$formatted(String(type === "file"), options)}`,
    `is_dir: ${$formatted(String(type === "dir"), options)}`,
    `is_symlink: ${$formatted(String(type === "symlink"), options)}`,
  ];
  return options?.alternate ? $pretty("FileType {", fields, "}", true) : `FileType { ${fields.join(", ")}, .. }`;
}
// `m.modified()` and `m.accessed()`: a `SystemTime`, its nanoseconds.
function $modified(m) {
  return { TAG: "Ok", _0: m.mtimeNs };
}
function $accessed(m) {
  return { TAG: "Ok", _0: m.atimeNs };
}
// `fs::metadata(path)`: `stat`'s, a symbolic link followed.
function $fsMetadata(path) {
  const fs = $nodeFs("`std::fs::metadata`");
  return $fsTry(() => fs.statSync(path, { bigint: true }));
}
// `fs::symlink_metadata(path)`: `lstat`'s, of the link itself.
function $fsSymlinkMetadata(path) {
  const fs = $nodeFs("`std::fs::symlink_metadata`");
  return $fsTry(() => fs.lstatSync(path, { bigint: true }));
}

// `fs::create_dir(path)`: `mkdir`, of mode `0o777`, as std's `DirBuilder`'s.
function $fsCreateDir(path) {
  const fs = $nodeFs("`std::fs::create_dir`");
  $fsThrow(() => fs.mkdirSync(path, 0o777));
}
// `fs::create_dir_all(path)`: std's `DirBuilder::create_dir_all`, word for
// word: made, or made once its parent is, or there already as a directory.
function $fsCreateDirAll(path) {
  const fs = $nodeFs("`std::fs::create_dir_all`");
  const isDir = (p) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  const all = (path) => {
    if (path === "") return;
    try {
      return fs.mkdirSync(path, 0o777);
    } catch (e) {
      if (e?.code !== "ENOENT") {
        if ($fromOs(e) && isDir(path)) return;
        throw e;
      }
    }
    const parent = $pathParent(path);
    if (parent === undefined) throw new $IoError("Uncategorized", undefined, "failed to create whole tree");
    all(parent);
    try {
      fs.mkdirSync(path, 0o777);
    } catch (e) {
      if (!($fromOs(e) && isDir(path))) throw e;
    }
  };
  $fsThrow(() => all(path));
}

// `fs::remove_dir(path)`: `rmdir`, of an empty directory.
function $fsRemoveDir(path) {
  const fs = $nodeFs("`std::fs::remove_dir`");
  $fsThrow(() => fs.rmdirSync(path));
}

// `fs::canonicalize(path)` and `path.canonicalize()`: `realpath`'s, the
// absolute path, each link followed, or `Err` of the OS's error, a missing
// file's.
function $fsCanonicalize(path) {
  return $realpath($nodeFs("`std::fs::canonicalize`"), path);
}
function $pathCanonicalize(path) {
  return $realpath($nodeFs("`std::path::Path::canonicalize`"), path);
}
function $realpath(fs, path) {
  return $fsTry(() => fs.realpathSync.native(path));
}

// `fs::read_dir(path)`: `Ok` of its entries, each read as it's asked, in
// the order the OS gives them, `readdir`'s, as std's; the directory opened
// here, as std's `opendir` is, and closed once they're all read, or once
// they're collected.
function $fsReadDir(path) {
  const fs = $nodeFs("`std::fs::read_dir`");
  return $fsTry(() => {
    const dir = fs.opendirSync(path);
    // Each entry, `Ok` of a `DirEntry`, `{ path, name, type }`, its path the
    // directory's joined with its name, as std's `root.join(name)`, and its
    // type, what `readdir` says of it, `lstat`'s where it says nothing; or
    // `Err` of the OS's error reading it. Not one of the compiler's iterator
    // helpers: it's what `$fsReadDir` gives, inside its `Ok`.
    const entries = (function* () {
      while (true) {
        let entry;
        try {
          entry = dir.readSync();
        } catch (e) {
          if (!$fromOs(e)) throw e;
          yield { TAG: "Err", _0: $osError(e) };
          return;
        }
        if (entry === null) {
          dir.closeSync();
          return;
        }
        const at = $pathJoin(path, entry.name);
        const type = $fileType(entry) ?? $fileType(fs.lstatSync(at));
        yield { TAG: "Ok", _0: { path: at, name: entry.name, type } };
      }
    })();
    $closeOnCollect(entries, dir);
    return entries;
  });
}
// `entry.metadata()`: `lstat`'s of its path, a symbolic link's own, as
// std's `fstatat` of `AT_SYMLINK_NOFOLLOW` is.
function $entryMetadata(entry) {
  const fs = $nodeFs("`std::fs::DirEntry::metadata`");
  return $fsTry(() => fs.lstatSync(entry.path, { bigint: true }));
}

// `fs::read(path)`: its bytes, in a `Vec` of its length's capacity, as std's
// `try_with_capacity` of its metadata's is.
function $fsRead(path) {
  const fs = $nodeFs("`std::fs::read`");
  return $fsTry(() => {
    const bytes = fs.readFileSync(path);
    const v = $withCapacity(bytes.length);
    for (const byte of bytes) v.push(byte);
    return v;
  });
}
// `fs::read_to_string(path)`: its text, `InvalidData` where it isn't UTF-8.
function $fsReadToString(path) {
  const fs = $nodeFs("`std::fs::read_to_string`");
  const read = $fsTry(() => Array.from(fs.readFileSync(path)));
  if (read.TAG === "Err") return read;
  if ($utf8Check(read._0) !== undefined) return { TAG: "Err", _0: $invalidUtf8() };
  return { TAG: "Ok", _0: $utf8Decode(read._0) };
}
// `fs::write(path, bytes)`: `File::create(path)`, then all of `bytes`.
function $fsWrite(path, bytes) {
  const fs = $nodeFs("`std::fs::write`");
  $fsThrow(() => fs.writeFileSync(path, Uint8Array.from(bytes)));
}
// `fs::remove_file(path)`.
function $fsRemoveFile(path) {
  const fs = $nodeFs("`std::fs::remove_file`");
  $fsThrow(() => fs.unlinkSync(path));
}
