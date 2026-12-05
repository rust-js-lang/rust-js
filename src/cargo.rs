//! rust-js as Cargo's `RUSTC_WRAPPER` (ADRs 0101, 0414). Cargo runs it with
//! rustc's path and the flags it worked out, for each crate it builds, and
//! for its probes of rustc. A library of the app's own, one `RUST_JS_CRATES`
//! names, checked for rust-js's target, is compiled by rust-js: its metadata
//! where Cargo expects it (ADR 0100), and its JS and manifest beside it, in
//! `rust-js/<crate>-<hash>/`, one for each build of it Cargo keeps. Anything
//! else, a probe, a build script, a procedural macro, a native build, a
//! registry's crate, is rustc's, as Cargo asked.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use crate::command::{TARGET, flag_values};
use rust_js_program::manifest::Compiler;

/// What running rust-js as it was run comes to.
pub enum Invocation {
    /// rust-js's own arguments: as given, or as Cargo's flags make them.
    RustJs(Vec<String>),
    /// rustc was run as Cargo asked, and ended so.
    Rustc(ExitCode),
    /// rustc checked a crate, ended so, and what's to be written beside its
    /// metadata, where: why rust-js refused a crate of crates.io's, its
    /// types alone, where `library::refusal` says (ADR 0415); or the version
    /// of crates.io's a crate of the catalog's is qualified at, where
    /// `library::qualified` says (#2326).
    Noted(ExitCode, PathBuf, String),
    /// A crate of the app's own, linted, not compiled (ADR 0888): Cargo's
    /// flags, `CLIPPY`'s lint flags, and its value, as it was read.
    Clippy(Vec<String>, Vec<String>, String),
}

/// `rust-js clippy`'s lint flags, a JSON list, `["-D", "warnings"]` (ADR
/// 0888): set, each crate of the app's own is linted, as clippy-driver
/// lints it, and none is compiled; the rest are rustc's, as Cargo asked.
pub const CLIPPY: &str = "RUST_JS_CLIPPY";

/// The crates compiled as programs, by their directories, as the tooling
/// says: each of the workspace's that no crate of it uses, whichever of its
/// packages Cargo builds, so the list is the same for every build of the
/// workspace (ADR 0360, amended).
pub const APPS: &str = "RUST_JS_APPS";

/// Which rust-js builds for rust-js's target, `identity()`, as the tooling
/// asks it once a build (`rust-js --build-identity`) and gives Cargo: each
/// crate built for the target names it in its dep-info, the JS's crates and
/// the binding crates rustc checks alike, so another rust-js, an upgrade, a
/// rollback, another build of one version or another declarations printer,
/// builds them again; and a build script's or a procedural macro's, for the
/// host, which no rust-js decision reaches, doesn't, nor is any crate's
/// `-C metadata`, its file names and `stable_crate_id`, another, as Cargo's
/// `rustc -vV` names rust-js but never which (ADR 1003, amended; #2473).
pub const BUILD: &str = "RUST_JS_BUILD";

/// Set by `rust-js test`: its programs, `RUST_JS_APPS`' crates, are
/// compiled as `rust-js build` compiles them, and write a contract for
/// their integration tests, which use them (ADR 1076, amended, #597).
pub const TEST_BUILD: &str = "RUST_JS_TEST_BUILD";

/// The shadows a run asks of each crate a Cargo build compiles (ADR 1199):
/// `<kind>[,<kind>]=<dir>`, which this, the wrapper, carries to each as
/// `--shadow <kind>[,<kind>]=<dir>/<crate>.txt`, the one flag's; the driver
/// never reads it.
pub const SHADOW: &str = "RUST_JS_SHADOW";

/// The crates rust-js compiles, the app's own, by their directories, as the
/// tooling says: each of Cargo's packages of a path, its workspace's, a path
/// dependency, or a crate an npm package has, but a binding crate (ADR 0414).
pub const CRATES: &str = "RUST_JS_CRATES";

/// The crates of crates.io's or git's, by their directories, as the tooling
/// says, which rust-js compiles where it can, rustc where it can't, their
/// types alone (ADR 0415).
pub const DEPENDENCIES: &str = "RUST_JS_DEPENDENCIES";

/// How rustc names the files of rust-js's own crates, the tooling's
/// `compat/`, on every machine, as the tooling says: `<dir>=<name>`, its
/// version's `/rust-js/<version>/tooling/compat`, which this, the wrapper,
/// gives every compile as rustc's `--remap-path-prefix`, as it is, so no
/// app's JS names where the builder keeps rust-js (ADR 0262's difference
/// 63, #2438). The tooling owns the name; the compiler never makes it.
pub const COMPAT: &str = "RUST_JS_COMPAT";

/// Set in the process that tries a dependency, which compiles it as its own.
const TRYING: &str = "RUST_JS_TRYING";

/// A crate of crates.io's rust-js reads as rustc builds it, never compiled
/// by it, by its package's name; of one whose API rust-js writes the JS of,
/// the versions of crates.io's it's qualified at, and none else (ADR 0529).
struct ReadAsRustc {
    name: &'static str,
    qualified: Option<&'static [Qualified]>,
}

/// A version of crates.io's a crate of the catalog is qualified at, and the
/// `--cfg`s rustc's check of it is given: the crate's own documented choice
/// of a backend, where it refuses rust-js's target without one, getrandom
/// 0.2's `custom` feature (#2326), unless the check chooses one already, a
/// `--cfg` given that starts with one of `unless`. Its JS is rust-js's,
/// never the backend's.
struct Qualified {
    version: &'static str,
    cfgs: &'static [&'static str],
    unless: &'static [&'static str],
}

impl Qualified {
    /// The `--cfg`s rustc's check given `flags` is given: `cfgs`, unless a
    /// `--cfg` of `flags` chooses a backend already.
    fn cfgs_given(&self, flags: &[String]) -> &'static [&'static str] {
        let given: Vec<&str> = (flags.iter().enumerate())
            .filter_map(|(i, flag)| match flag.strip_prefix("--cfg") {
                Some("") => flags.get(i + 1).map(String::as_str),
                Some(rest) => rest.strip_prefix('='),
                None => None,
            })
            .collect();
        match (self.unless.iter()).any(|chosen| given.iter().any(|cfg| cfg.starts_with(chosen))) {
            true => &[],
            false => self.cfgs,
        }
    }
}

/// The crates of crates.io's rust-js reads as rustc builds them: serde's
/// (ADR 0077), and hashbrown, with what it alone uses, and indexmap, whose
/// maps are std's (ADRs 0423, 0424); and memchr, whose searches rust-js
/// writes (ADR 0529), getrandom, whose bytes it writes (#2326), and
/// serde_path_to_error, whose read it writes (ADR 1188). The one catalog.
const READ_AS_RUSTC_BUILDS_THEM: [ReadAsRustc; 10] = [
    ReadAsRustc {
        name: "serde",
        qualified: None,
    },
    ReadAsRustc {
        name: "serde_core",
        qualified: None,
    },
    ReadAsRustc {
        name: "serde_json",
        qualified: None,
    },
    ReadAsRustc {
        name: "hashbrown",
        qualified: None,
    },
    ReadAsRustc {
        name: "foldhash",
        qualified: None,
    },
    ReadAsRustc {
        name: "allocator-api2",
        qualified: None,
    },
    ReadAsRustc {
        name: "indexmap",
        qualified: None,
    },
    ReadAsRustc {
        name: "memchr",
        qualified: Some(&[Qualified {
            version: "2.8.3",
            cfgs: &[],
            unless: &[],
        }]),
    },
    // Its read, the path it keeps and its `Error` are the runtime's, of
    // this version's rules (ADR 1188).
    ReadAsRustc {
        name: "serde_path_to_error",
        qualified: Some(&[Qualified {
            version: "0.1.20",
            cfgs: &[],
            unless: &[],
        }]),
    },
    // 0.1 takes its always-failing backend on rust-js's target with none
    // chosen; 0.2 refuses it but for its `custom` feature, which its `js`
    // feature's backend comes before; 0.3 and 0.4 but for their
    // `getrandom_backend = "custom"`, unless one is chosen already, and 0.4's
    // `wasm_js` feature chooses its own, whose `Error::WEB_CRYPTO` its
    // `Display` names (#2326).
    ReadAsRustc {
        name: "getrandom",
        qualified: Some(&[
            Qualified {
                version: "0.1.16",
                cfgs: &[],
                unless: &[],
            },
            Qualified {
                version: "0.2.17",
                cfgs: &["feature=\"custom\""],
                unless: &[],
            },
            Qualified {
                version: "0.3.4",
                cfgs: &["getrandom_backend=\"custom\""],
                unless: &["getrandom_backend="],
            },
            Qualified {
                version: "0.4.3",
                cfgs: &["getrandom_backend=\"custom\""],
                unless: &["getrandom_backend=", "feature=\"wasm_js\""],
            },
        ]),
    },
];

pub fn translate(args: Vec<String>) -> Invocation {
    let Some(rustc) = args
        .first()
        .filter(|arg| Path::new(arg).file_stem().is_some_and(|stem| stem == "rustc"))
        .cloned()
    else {
        return Invocation::RustJs(args);
    };
    if let [flag] = &args[1..]
        && flag == "-vV"
    {
        return verbose_version(&rustc);
    }
    let flags = match expand(&args[1..]) {
        Ok(flags) => flags,
        Err(error) => {
            eprintln!("rust-js: {error}");
            return Invocation::Rustc(ExitCode::FAILURE);
        }
    };
    let library = flag_values(&flags, "--crate-type").any(|kind| kind == "lib" || kind == "rlib");
    let tests = builds_tests(&flags);
    // A bin target of the app's own, whose `main` runs as it loads (#2292);
    // not a build script, a bin Cargo runs natively as it builds.
    let bin = flag_values(&flags, "--crate-type").any(|kind| kind == "bin")
        && flag_values(&flags, "--crate-name").all(|name| name != "build_script_build");
    let probe = flags
        .iter()
        .any(|flag| flag == "-" || flag == "-vV" || flag.starts_with("--print"));
    // A probe compiles nothing: rustc's, as Cargo asked, which Cargo keeps
    // what it says of, a failure too, by rustc and the wrapper alone.
    if probe {
        return rustc_itself(&rustc, &args[1..]);
    }
    // Every compile, rustc's and rust-js's, names rust-js's own crates'
    // files as the tooling says (`COMPAT`).
    let Ok(named) = std::env::var(COMPAT) else {
        eprintln!(
            "rust-js: Cargo ran rust-js without `{COMPAT}`, how rust-js's own crates' files are named, which `rust-js build` gives it: run that"
        );
        return Invocation::Rustc(ExitCode::FAILURE);
    };
    let remap = [format!("--remap-path-prefix={named}")];
    let given: &[String] = &[&args[1..], &remap].concat();
    let flags = [flags, remap.to_vec()].concat();
    // rustc is rust-js's `--rustc`, with its tool known, as the tooling runs
    // Cargo (ADR 0112): a binding crate's, which is metadata only (ADR 0024),
    // and a registry's, which `RUST_JS_CRATES` leaves out, are checked by it.
    if !(library || tests || bin) || flag_values(&flags, "--target").next().as_deref() != Some(TARGET) {
        return rustc_itself(&rustc, given);
    }
    // A crate for the target names `BUILD` in its dep-info as Cargo gave it,
    // so it's built only where Cargo gave this compiler's own.
    if let Err(error) = given_build() {
        eprintln!("rust-js: {error}");
        return Invocation::Rustc(ExitCode::FAILURE);
    }
    let clippy = std::env::var(CLIPPY).ok();
    match whose() {
        Ok(Whose::Own) => {}
        // Only the app's own crates' tests and bins are compiled.
        _ if tests || bin => return rustc_itself(&rustc, given),
        // Linted, a dependency is rustc's, as `cargo clippy` lints none of
        // crates.io's, and nothing reads its JS (ADR 0888).
        Ok(Whose::Dependency) if clippy.is_some() => return rustc_itself(&rustc, given),
        Ok(Whose::Dependency) if std::env::var_os(TRYING).is_none() => {
            return try_dependency(&rustc, &args[1..], given, &flags);
        }
        Ok(Whose::Dependency) => {}
        Ok(Whose::Rustc(None)) => return rustc_itself(&rustc, given),
        Ok(Whose::Rustc(Some(qualified))) => return checked_qualified(&rustc, given, &flags, qualified),
        Ok(Whose::Sited(name, dir)) => return checked_with_sites(&rustc, given, &flags, name, &dir),
        Ok(Whose::Unqualified(why)) => return refused(&rustc, given, &flags, why),
        Err(error) => {
            eprintln!("rust-js: {error}");
            return Invocation::Rustc(ExitCode::FAILURE);
        }
    }
    if let Some(value) = clippy {
        return match serde_json::from_str(&value) {
            Ok(lints) => Invocation::Clippy(flags, lints, value),
            Err(error) => {
                eprintln!("rust-js: `{CLIPPY}` isn't a list of lint flags: {error}");
                Invocation::Rustc(ExitCode::FAILURE)
            }
        };
    }
    match compile(&flags) {
        Ok(args) => Invocation::RustJs(args),
        Err(error) => {
            eprintln!("rust-js: {error}");
            Invocation::Rustc(ExitCode::FAILURE)
        }
    }
}

/// Whether Cargo builds a library's `#[test]`s, `rust-js test`'s `cargo
/// check --profile test --lib`: rustc's harness, of no crate type (ADR 0916).
fn builds_tests(flags: &[String]) -> bool {
    flags.iter().any(|flag| flag == "--test")
}

/// Who compiles a crate Cargo builds.
enum Whose {
    /// rust-js: one of the app's own, which `RUST_JS_CRATES` names.
    Own,
    /// rust-js where it can, rustc where it can't: a crate of crates.io's or
    /// git's, which `RUST_JS_DEPENDENCIES` names (ADR 0415).
    Dependency,
    /// rustc: a binding crate, or one rust-js reads as rustc builds it, and
    /// of one whose API rust-js writes, the version it's qualified at.
    Rustc(Option<&'static Qualified>),
    /// rustc: one rust-js reads as rustc builds it whose runtime model
    /// raises panics in its place, serde_json, hashbrown, by its name and
    /// where Cargo has it, whose sites are found as it's checked (#2325).
    Sited(&'static str, PathBuf),
    /// A crate of the catalog's not at a version it's qualified at, or not
    /// crates.io's: its types alone, as rustc builds it, and why (ADR 0529).
    Unqualified(String),
}

/// Who compiles the crate Cargo builds, by where Cargo has it.
fn whose() -> Result<Whose, String> {
    let dir = manifest_dir()?;
    // One rust-js reads as rustc builds it is rustc's, wherever it is; one
    // whose API rust-js writes, only crates.io's, at a version it's
    // qualified at (ADR 0529).
    let name = std::env::var("CARGO_PKG_NAME").unwrap_or_default();
    if let Some(read) = READ_AS_RUSTC_BUILDS_THEM.iter().find(|read| read.name == name) {
        let Some(qualified) = read.qualified else {
            return Ok(match rust_js_program::library::registry_sites::has_sites(read.name) {
                true => Whose::Sited(read.name, dir),
                false => Whose::Rustc(None),
            });
        };
        let version = std::env::var("CARGO_PKG_VERSION").unwrap_or_default();
        let crates_io =
            (dir.components()).any(|part| part.as_os_str().to_string_lossy().starts_with("index.crates.io-"));
        if crates_io && let Some(at) = qualified.iter().find(|at| at.version == version) {
            return Ok(Whose::Rustc(Some(at)));
        }
        let versions: Vec<&str> = qualified.iter().map(|at| at.version).collect();
        let from = match crates_io {
            true => String::new(),
            false => format!(" from {}, not crates.io,", dir.display()),
        };
        // The one Cargo's requirement of it may take, of its semver's
        // compatible releases, else the newest.
        let precise = (qualified.iter())
            .find(|at| semver_compatible(at.version, &version))
            .unwrap_or(&qualified[qualified.len() - 1]);
        return Ok(Whose::Unqualified(format!(
            "{name} {version}{from} isn't the {name} rust-js writes the JS of, crates.io's {}: depend on it, \
             `cargo update -p {name} --precise {}`",
            versions.join(" or "),
            precise.version
        )));
    }
    if listed(CRATES)?.contains(&dir) {
        return Ok(Whose::Own);
    }
    Ok(match listed(DEPENDENCIES)?.contains(&dir) {
        true => Whose::Dependency,
        false => Whose::Rustc(None),
    })
}

/// Whether two versions are compatible as Cargo's `^` requirement reads
/// them: the same up to their first part that isn't 0, `0.2.17`'s `0.2`.
fn semver_compatible(a: &str, b: &str) -> bool {
    let parts = |v: &str| -> Vec<u64> { v.split(['.', '-', '+']).take(3).map_while(|p| p.parse().ok()).collect() };
    let (a, b) = (parts(a), parts(b));
    let leading = a.iter().position(|&p| p != 0).map_or(a.len(), |at| at + 1);
    leading <= a.len() && a.len() == 3 && b.len() == 3 && a[..leading] == b[..leading]
}

/// The crates the tooling lists in `var`, by their directories, a JSON
/// array: `RUST_JS_CRATES`, `RUST_JS_DEPENDENCIES` or `RUST_JS_APPS`.
fn listed(var: &str) -> Result<Vec<PathBuf>, String> {
    let list = std::env::var(var).map_err(|_| {
        format!("Cargo ran rust-js without `{var}`, the crates it compiles, which `rust-js build` gives it: run that")
    })?;
    serde_json::from_str(&list).map_err(|e| format!("`{var}` isn't a list of directories: {e}"))
}

/// The directory of the package Cargo builds, as the tooling lists them.
fn manifest_dir() -> Result<PathBuf, String> {
    let dir = std::env::var("CARGO_MANIFEST_DIR").map_err(|_| "Cargo gave no CARGO_MANIFEST_DIR")?;
    std::fs::canonicalize(&dir).map_err(|e| format!("{dir}: {e}"))
}

/// What tells the package of the crate compiled from every other a program
/// may hold, wherever its files are, which its identity hashes
/// (`rust_js_program::library::crate_identity`, ADR 1196, amended). Of
/// Cargo's build, `cargo`, its package's name and version and its source:
/// a registry's index or a git checkout's repository and commit, as Cargo
/// keeps them under its home, vendored, or a path, as Cargo refuses two
/// path packages of one name and version in a build; never the directory,
/// which Cargo's `-C metadata` hashes of a path dependency outside the
/// workspace (#2403). Else rustc's `-C metadata`, `metadata`, which tells
/// two crates of one name apart where rustc runs alone, as Cargo's
/// wouldn't.
pub fn package(cargo: bool, metadata: &[String]) -> Vec<String> {
    if !cargo {
        let mut given = metadata.to_vec();
        given.sort();
        given.dedup();
        return std::iter::once("rustc".to_string()).chain(given).collect();
    }
    let var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("rust-js: Cargo gave no {name}"));
    let dir = PathBuf::from(var("CARGO_MANIFEST_DIR"));
    vec![
        "cargo".to_string(),
        var("CARGO_PKG_NAME"),
        var("CARGO_PKG_VERSION"),
        package_source(&dir),
    ]
}

/// Where Cargo has the package whose directory is `dir`, of no path: the
/// last `registry/src/<index>` or `git/checkouts/<repository>/<commit>` it's
/// under, Cargo's home's layout, with the package's directory in the
/// checkout; else `vendored`, of a directory source's `.cargo-checksum.json`,
/// or `path`.
fn package_source(dir: &Path) -> String {
    let parts: Vec<&str> = dir.components().filter_map(|part| part.as_os_str().to_str()).collect();
    for at in (0..parts.len()).rev() {
        match &parts[at..] {
            ["registry", "src", index, ..] => return format!("registry {index}"),
            ["git", "checkouts", repository, commit, inside @ ..] => {
                return format!("git {repository} {commit} {}", inside.join("/"));
            }
            _ => {}
        }
    }
    match dir.join(".cargo-checksum.json").exists() {
        true => "vendored".to_string(),
        false => "path".to_string(),
    }
}

/// Whether the crate Cargo builds is one `RUST_JS_APPS` lists, a program
/// (ADR 0360).
fn is_app() -> Result<bool, String> {
    Ok(listed(APPS)?.contains(&manifest_dir()?))
}

/// A dependency (ADR 0415), tried in a process of its own, what it says held:
/// compiled, it's said, as an own crate's is. Refused, rustc checks it, its
/// types alone, as it would without rust-js, and why it isn't compiled is
/// written beside its metadata, for a call into it to say. The process is
/// given what Cargo gave, `asked`, which it names as this does (`COMPAT`);
/// rustc's check, `given`, as this names it.
fn try_dependency(rustc: &str, asked: &[String], given: &[String], flags: &[String]) -> Invocation {
    let tried = std::env::current_exe().and_then(|exe| {
        std::process::Command::new(exe)
            .arg(rustc)
            .args(asked)
            .env(TRYING, "1")
            .output()
    });
    let tried = match tried {
        Ok(tried) => tried,
        Err(error) => {
            eprintln!("rust-js: cannot try the crate: {error}");
            return Invocation::Rustc(ExitCode::FAILURE);
        }
    };
    if tried.status.success() {
        let _ = std::io::stdout().write_all(&tried.stdout);
        let _ = std::io::stderr().write_all(&tried.stderr);
        return Invocation::Rustc(ExitCode::SUCCESS);
    }
    refused(rustc, given, flags, refused_for(&tried.stderr))
}

/// A crate rust-js doesn't compile, `why`: its types alone, as rustc checks
/// them, and why, written beside its metadata, for a call into it to say.
fn refused(rustc: &str, given: &[String], flags: &[String], why: String) -> Invocation {
    match (rustc_itself(rustc, given), metadata_path(flags)) {
        (Invocation::Rustc(exit), Some(metadata)) => {
            Invocation::Noted(exit, rust_js_program::library::refusal(&metadata), why)
        }
        (checked, _) => checked,
    }
}

/// A crate of the catalog's at a version it's qualified at (ADR 0529),
/// checked by rustc given its version's `--cfg`s, and that version written
/// beside its metadata, where it checked, for a crate that uses it to read
/// which version's API it calls (#2326).
fn checked_qualified(rustc: &str, given: &[String], flags: &[String], qualified: &Qualified) -> Invocation {
    let cfgs = qualified.cfgs_given(flags);
    let given: Vec<String> = (given.iter().cloned())
        .chain(cfgs.iter().flat_map(|cfg| ["--cfg".to_string(), cfg.to_string()]))
        .collect();
    match (rustc_itself(rustc, &given), metadata_path(flags)) {
        (Invocation::Rustc(exit), Some(metadata)) if exit == ExitCode::SUCCESS => Invocation::Noted(
            exit,
            rust_js_program::library::qualified(&metadata),
            qualified.version.to_string(),
        ),
        (checked, _) => checked,
    }
}

/// A crate rust-js reads as rustc builds it whose runtime model raises
/// panics in its place, `name` at `dir`, checked by rustc, and where it
/// raises them, of the version Cargo built, kept beside its metadata
/// (`library::sites`): each site's key and `file:line:column`, or, where
/// they can't be found, `{ "unfound": why }`, which a consumer's lowering
/// says where it needs one (#2325).
fn checked_with_sites(rustc: &str, given: &[String], flags: &[String], name: &str, dir: &Path) -> Invocation {
    match (rustc_itself(rustc, given), metadata_path(flags)) {
        (Invocation::Rustc(exit), Some(metadata)) if exit == ExitCode::SUCCESS => {
            let sites = match rust_js_program::library::registry_sites::find_sites(name, dir) {
                Ok(sites) => serde_json::to_string(&sites),
                Err(why) => serde_json::to_string(&serde_json::json!({ "unfound": why })),
            };
            Invocation::Noted(
                exit,
                rust_js_program::library::sites(&metadata),
                sites.expect("sites serialize"),
            )
        }
        (checked, _) => checked,
    }
}

/// Why rust-js refused a crate: its first error, of rustc's JSON messages;
/// else one it wrote as text, past compiling, "can't read the module it
/// wrote"; else a crash's panic and its message: never nothing where it
/// said something (#1117).
fn refused_for(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let json = (text.lines())
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .find(|message| message["level"] == "error")
        .and_then(|message| message["message"].as_str().map(str::to_string));
    let written = || {
        (text.lines())
            .find(|line| line.starts_with("error") && !line.starts_with("error: aborting"))
            .map(|line| line.split_once(": ").map_or(line, |(_, why)| why).to_string())
    };
    let crashed = || {
        let lines: Vec<&str> = text.lines().collect();
        let at = lines.iter().position(|line| line.contains("panicked at"))?;
        let message = lines.get(at + 1).map_or("", |line| line.trim());
        Some(
            format!("rust-js crashed: {} {message}", lines[at].trim())
                .trim_end()
                .to_string(),
        )
    };
    json.or_else(written)
        .or_else(crashed)
        .unwrap_or_else(|| "rust-js refused it, and said nothing of why".to_string())
}

/// Where Cargo expects the metadata of the crate its `flags` build.
fn metadata_path(flags: &[String]) -> Option<PathBuf> {
    let name = flag_values(flags, "--crate-name").next()?;
    let out_dir = PathBuf::from(flag_values(flags, "--out-dir").next()?);
    let extra = flag_values(flags, "-C")
        .find_map(|option| option.strip_prefix("extra-filename=").map(str::to_string))
        .unwrap_or_default();
    Some(out_dir.join(format!("lib{name}{extra}.rmeta")))
}

/// Where rust-js writes each crate's JS of a Cargo build, beside one
/// another, so one imports another's by a short path, `../shared-1a2b/flags.js`:
/// the profile directory's `rust-js`, of the crate's `--out-dir`, `out_dir`.
/// Cargo 1.100 keeps each build step's artifacts in a directory of its own,
/// `<profile>/build/<package>/<hash>/out`, where 1.99's were `<profile>/deps`
/// (ADR 0109, amended). The one place rust-js reads Cargo's layout; what
/// reads the JS reads where it is of the manifest beside the crate's metadata.
fn js_root(out_dir: &Path) -> PathBuf {
    profile_dir(out_dir).join("rust-js")
}

/// The profile directory of a crate's `--out-dir`, `js_root`'s parent.
fn profile_dir(out_dir: &Path) -> &Path {
    let profile = match out_dir.file_name().and_then(|name| name.to_str()) {
        Some("out") => out_dir.ancestors().nth(4),
        _ => out_dir.parent(),
    };
    profile.unwrap_or(out_dir)
}

/// The directory of a crate's JS of a Cargo build, beside the others in
/// `js_root`: its crate's name and a hash of its build, of no path, so the
/// same files built in two directories are named alike, and a crate that
/// imports them imports them alike (#2616, ADR 1196 amended). Cargo names
/// its own of `-C metadata`, which hashes a path dependency outside the
/// workspace by where it is. The hash (`build_hash`) is of the crate's
/// identity, a brand's, and of the flags Cargo gave, so each build of one
/// package Cargo keeps, of a feature set say, has a directory of its own.
fn build_dir(name: &str, flags: &[String], source: &str, out_dir: &Path) -> Result<String, String> {
    let bin = flag_values(flags, "--crate-type").any(|kind| kind == "bin");
    let identity = rust_js_program::library::crate_identity(name, bin, &package(true, &[]));
    // Cargo's target directory: the profile's parent, a target's
    // directory's under `--target`.
    let profile = profile_dir(out_dir);
    let target = match flag_values(flags, "--target").next() {
        Some(_) => profile.parent().and_then(Path::parent),
        None => profile.parent(),
    }
    .unwrap_or(profile);
    // A path package's directory, from the target directory: one package
    // at two places Cargo keeps two builds of, two workspaces' checkouts
    // sharing a target directory, has two, where the same checkout's
    // target directory in two places names it alike.
    let dir = manifest_dir()?;
    let place = match package_source(&dir).as_str() {
        "path" => rust_js_program::paths::relative(target, &dir),
        _ => String::new(),
    };
    let workspace = std::env::current_dir().map_err(|e| format!("rust-js's directory: {e}"))?;
    let roots = [(target, "<target>"), (workspace.as_path(), "<workspace>")];
    let hash = build_hash(&identity, &place, flags, source, &roots, &|metadata: &str| {
        // A library rust-js compiled, by its JS's directory, itself of no
        // path; one rustc built alone, a registry's, by its file's name.
        let metadata = Path::new(metadata);
        let library = std::fs::read_to_string(marker(metadata)).ok().and_then(|recorded| {
            let manifest = PathBuf::from(recorded.lines().next()?);
            Some(manifest.parent()?.file_name()?.to_str()?.to_string())
        });
        library.unwrap_or_else(|| {
            metadata
                .file_name()
                .map(|file| file.to_string_lossy().into_owned())
                .unwrap_or_default()
        })
    });
    Ok(format!("{name}-{hash:016x}"))
}

/// The hash of a crate's build that names its JS's directory (`build_dir`):
/// of its `identity`, its package's `place`, and the flags Cargo gave it, but
/// where its files are, its `source`, `--out-dir`, `-L`, and Cargo's own
/// names of it, `-C metadata`, `-C extra-filename` and `-C incremental`;
/// and how rustc is to say what it says, `--error-format`, `--json`,
/// `--diagnostic-width` and `--color`, which a terminal's width changes.
/// Each `--extern` names its library as `library` does, never its path.
/// A path under one of `roots`, Cargo's target directory and the directory
/// it runs rustc in, the workspace's root, is named from it, `<target>/..`;
/// any other is kept, as a `RUSTFLAGS` of `--remap-path-prefix=$HOME=~`:
/// another directory is then another name, as sound, less alike.
fn build_hash(
    identity: &str,
    place: &str,
    flags: &[String],
    source: &str,
    roots: &[(&Path, &str)],
    library: &dyn Fn(&str) -> String,
) -> u64 {
    const DROPPED: [&str; 6] = [
        "--out-dir",
        "-L",
        "--error-format",
        "--json",
        "--diagnostic-width",
        "--color",
    ];
    const CODEGEN_DROPPED: [&str; 3] = ["metadata=", "extra-filename=", "incremental="];
    let mut roots: Vec<(String, &str)> = (roots.iter())
        .map(|(root, name)| (root.display().to_string(), *name))
        .filter(|(root, _)| root.len() > 1)
        .collect();
    roots.sort_by_key(|(root, _)| std::cmp::Reverse(root.len()));
    let mut parts = vec![identity.to_string(), place.to_string()];
    let mut rest = flags.iter();
    while let Some(flag) = rest.next() {
        if flag == source {
            continue;
        }
        if DROPPED.contains(&flag.as_str()) {
            rest.next();
            continue;
        }
        if DROPPED.iter().any(|dropped| flag.starts_with(&format!("{dropped}=")))
            || (flag.starts_with("-L") && flag.len() > 2)
        {
            continue;
        }
        let codegen = |value: &str| CODEGEN_DROPPED.iter().any(|dropped| value.starts_with(dropped));
        if flag == "-C" || flag == "--codegen" {
            match rest.next() {
                Some(value) if codegen(value) => continue,
                Some(value) => {
                    parts.push(flag.clone());
                    parts.push(rooted(value, &roots));
                    continue;
                }
                None => break,
            }
        }
        if flag.strip_prefix("-C").is_some_and(codegen) {
            continue;
        }
        if flag == "--extern" {
            parts.push(flag.clone());
            if let Some(given) = rest.next() {
                parts.push(match given.split_once('=') {
                    Some((crate_name, metadata)) => format!("{crate_name}={}", library(metadata)),
                    None => given.clone(),
                });
            }
            continue;
        }
        parts.push(rooted(flag, &roots));
    }
    rust_js_program::stable_hash::parts_hash(parts.iter().map(String::as_str))
}

/// `flag` with each path under one of `roots` named from it, `<target>/..`:
/// a root's name, where what follows it is the end or a separator, not
/// more of a name, `/ws` of `/ws2`.
fn rooted(flag: &str, roots: &[(String, &str)]) -> String {
    let mut text = flag.to_string();
    for (root, name) in roots {
        let mut named = String::new();
        let mut rest = text.as_str();
        while let Some(at) = rest.find(root.as_str()) {
            let after = &rest[at + root.len()..];
            let whole = after
                .chars()
                .next()
                .is_none_or(|c| !(c.is_alphanumeric() || "-_.".contains(c)));
            named.push_str(&rest[..at]);
            named.push_str(if whole { name } else { root });
            rest = after;
        }
        named.push_str(rest);
        text = named;
    }
    text
}

/// rust-js's arguments for a library Cargo checks for its target.
fn compile(flags: &[String]) -> Result<Vec<String>, String> {
    let name = flag_values(flags, "--crate-name")
        .next()
        .ok_or("Cargo gave no --crate-name")?;
    let source = flags
        .iter()
        .find(|flag| flag.ends_with(".rs"))
        .ok_or("Cargo gave no source file")?
        .clone();
    let out_dir = PathBuf::from(
        flag_values(flags, "--out-dir")
            .next()
            .ok_or("Cargo gave no --out-dir")?,
    );
    let extra = flag_values(flags, "-C")
        .find_map(|option| option.strip_prefix("extra-filename=").map(str::to_string))
        .unwrap_or_default();
    let emitted: Vec<String> = flag_values(flags, "--emit")
        .flat_map(|kinds| kinds.split(',').map(str::to_string).collect::<Vec<_>>())
        .collect();
    // What `cargo build` asks for, rustc links. Only a check's crates are
    // metadata alone, which Cargo never starts a dependent before rustc ends:
    // rust-js publishes a crate's with its JS, after.
    if emitted.iter().any(|kind| kind == "link") {
        return Err("rust-js writes JS for `cargo check`; `cargo build` asks for what rustc links".into());
    }
    // Each build of the crate Cargo keeps, of a feature set say, has JS of its
    // own, as it has metadata, so a build Cargo has as done is still its JS:
    // named of the build, not of where its files are (#2616).
    let built = build_dir(&name, flags, &source, &out_dir)?;
    let dir = js_root(&out_dir).join(&built);
    // Its `#[test]`s, rust-js's `--test`, which gives rustc its own (ADR 0026):
    // a `.test.js` beside each module's JS that has tests, which `rust-js
    // test` runs (ADRs 0916, 1076). A test build's root is named as its file
    // is, an integration test's `tests/shapes.rs` `shapes.js`, its tests
    // `shapes.test.js`, as a library's `src/lib.rs` is `lib.js`.
    let tests = builds_tests(flags);
    // A bin's root is named as its file is too, `src/main.rs`'s `main.js`
    // and `src/bin/tool.rs`'s `tool.js` (#2292).
    let bin = flag_values(flags, "--crate-type").any(|kind| kind == "bin");
    let root = match tests || bin {
        true => Path::new(&source)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        false => "lib".to_string(),
    };
    let mut ours: Vec<String> = tests.then(|| "--test".to_string()).into_iter().collect();
    ours.extend([
        source.clone(),
        "-o".into(),
        dir.join(format!("{root}.js")).display().to_string(),
        "--manifest".into(),
        dir.join("lib.manifest.json").display().to_string(),
        "--cargo".into(),
    ]);
    // Each module's declarations, `rust-js build`'s always (ADR 0412); a test
    // build's are of no use.
    if !tests {
        ours.push("--declarations".into());
    }
    // Each is a library, but an app, a crate `RUST_JS_APPS` lists, which no
    // crate of its workspace uses (ADR 0360), and a test build, a harness's.
    // What `RUST_JS_APPS` is, rust-js records for Cargo, which builds it
    // again where it changes: the workspace's, it's the same whichever of
    // its packages is built, and a crate built for one is fresh for another.
    // A test build's program writes a contract too, `--tested`, which its
    // integration tests read (ADR 1076, amended).
    match (tests, is_app()?) {
        (true, _) => {}
        (false, false) => ours.push("--library".into()),
        (false, true) if std::env::var_os(TEST_BUILD).is_some() => ours.push("--tested".into()),
        (false, true) => {}
    }
    // The shadows a run asks, each crate's lines in a file of its own, as
    // each build's JS is (`dir`'s name).
    if let Some(shadow) = std::env::var_os(SHADOW) {
        let shadow = shadow.to_string_lossy().into_owned();
        ours.push("--shadow".into());
        ours.push(match shadow.split_once('=') {
            Some((kinds, at)) => format!("{kinds}={}", Path::new(at).join(format!("{built}.txt")).display()),
            None => shadow,
        });
    }
    for manifest in dependencies(flags)? {
        ours.push("--dependency".into());
        ours.push(manifest.display().to_string());
    }
    ours.push("--".into());
    // What rustc writes is what Cargo expects, where it expects it: the
    // metadata, published with the JS, and Cargo's own record of the sources.
    let mut emit = vec![format!(
        "metadata={}",
        out_dir.join(format!("lib{name}{extra}.rmeta")).display()
    )];
    if emitted.iter().any(|kind| kind == "dep-info") {
        emit.push(format!(
            "dep-info={}",
            out_dir.join(format!("{name}{extra}.d")).display()
        ));
    }
    ours.push(format!("--emit={}", emit.join(",")));
    let mut rest = flags.iter();
    while let Some(flag) = rest.next() {
        if *flag == source {
            continue;
        }
        if flag == "--emit" {
            rest.next();
            continue;
        }
        if flag.starts_with("--emit=") || flag == "--test" {
            continue;
        }
        ours.push(flag.clone());
    }
    Ok(ours)
}

/// The manifests of the libraries of the workspace this crate uses, directly
/// or through one of them. Beside the metadata of each is its manifest, and
/// the manifests it was compiled with (`record`), of the builds Cargo gave
/// it; a dependency without that, serde say, is a crate rustc built. One with
/// it and a manifest gone is refused: a crate that uses it would be compiled
/// as if it were rustc's.
fn dependencies(flags: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut found: Vec<PathBuf> = flag_values(flags, "--extern")
        .filter_map(|given| Some(PathBuf::from(given.split_once('=')?.1)))
        .filter_map(|metadata| std::fs::read_to_string(marker(&metadata)).ok())
        .flat_map(|recorded| recorded.lines().map(PathBuf::from).collect::<Vec<_>>())
        .collect();
    found.sort();
    found.dedup();
    if let Some(gone) = found.iter().find(|manifest| !manifest.is_file()) {
        return Err(format!(
            "{} is gone; rust-js wrote it for Cargo's build, which has it as done: `cargo clean` to build it again",
            gone.display()
        ));
    }
    Ok(found)
}

/// What Cargo is told of a crate rust-js compiled (ADR 0101), each file as
/// it's published with the JS, or not at all: beside its metadata, where its
/// manifest is, and those of the libraries it was compiled with, `used`, for
/// the crates that use it. Its record of the sources is `dep_info`'s.
pub fn record(manifest: &Path, used: &[PathBuf], metadata: &Path) -> Result<Vec<(PathBuf, Vec<u8>)>, String> {
    let mut manifests = Vec::new();
    for manifest in std::iter::once(manifest).chain(used.iter().map(PathBuf::as_path)) {
        let path = std::path::absolute(manifest).map_err(|e| format!("{}: {e}", manifest.display()))?;
        manifests.push(format!("{}\n", path.display()));
    }
    Ok(vec![(marker(metadata), manifests.concat().into_bytes())])
}

/// Cargo's record of a crate's sources, as rustc wrote it to `written`,
/// with what else the build read added to its files: rust-js
/// itself, or Cargo would have the crate as done when rust-js had changed,
/// and `read`, the app's Prettier configs (ADR 0381), which lay its JS out.
pub fn dep_info(written: &Path, read: &[PathBuf]) -> Result<Vec<u8>, String> {
    let exe = std::env::current_exe().map_err(|e| format!("rust-js's own path: {e}"))?;
    let text = std::fs::read_to_string(written).map_err(|e| format!("cannot read the dep-info rustc wrote: {e}"))?;
    // Cargo reads the files of the first `<output>: <files>` line only.
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    let first = lines
        .iter_mut()
        .find(|line| !line.starts_with('#') && line.contains(": "))
        .ok_or("rustc's dep-info lists no sources")?;
    for file in std::iter::once(&exe).chain(read) {
        first.push(' ');
        first.push_str(&file.display().to_string().replace(' ', "\\ "));
    }
    Ok((lines.join("\n") + "\n").into_bytes())
}

/// Where the manifest of the crate whose metadata is `metadata` is recorded.
fn marker(metadata: &Path) -> PathBuf {
    metadata.with_extension("rust-js")
}

/// Cargo's flags, with each `@file` it wrote for a long command read in.
fn expand(given: &[String]) -> Result<Vec<String>, String> {
    let mut flags = Vec::new();
    for flag in given {
        match flag.strip_prefix('@') {
            Some(file) => {
                let text = std::fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?;
                flags.extend(text.lines().map(str::to_string));
            }
            None => flags.push(flag.clone()),
        }
    }
    Ok(flags)
}

/// `rustc -vV`, and that rust-js is its wrapper, `WRAPPED`, never which:
/// Cargo hashes what it says into every crate's `-C metadata`, the host's
/// too, so a crate rustc checked without rust-js is another unit, not one
/// Cargo has as done when rust-js is asked for; but every rust-js's is the
/// same, so a build script or a procedural macro, which no rust-js decision
/// reaches, is built once for all of them, and a crate's file names and
/// `stable_crate_id` are the same in each. Which rust-js builds a crate is
/// `BUILD`, in its dep-info (ADR 1003, amended; #2473).
fn verbose_version(rustc: &str) -> Invocation {
    let output = match std::process::Command::new(rustc).arg("-vV").output() {
        Ok(output) => output,
        Err(error) => {
            eprintln!("rust-js: cannot run {rustc}: {error}");
            return Invocation::Rustc(ExitCode::FAILURE);
        }
    };
    if !output.status.success() {
        let _ = std::io::stderr().write_all(&output.stderr);
        return Invocation::Rustc(ExitCode::FAILURE);
    }
    let mut out = std::io::stdout().lock();
    match out.write_all(&output.stdout).and_then(|()| writeln!(out, "{WRAPPED}")) {
        Ok(()) => Invocation::Rustc(ExitCode::SUCCESS),
        Err(error) => {
            eprintln!("rust-js: cannot write rustc's version: {error}");
            Invocation::Rustc(ExitCode::FAILURE)
        }
    }
}

/// What `rustc -vV` through the wrapper says after rustc's lines: the same
/// of every rust-js (`verbose_version`).
const WRAPPED: &str = "rust-js: the wrapper, its build in each target crate's dep-info";

/// rust-js's own identity, `BUILD`'s: its version, its Rust and ABI, its
/// build, a hash of what it's made of, as another build of one version,
/// another checkout's or worktree's, decides otherwise (ADR 1003), and the
/// `@rust-js/typescript` that prints its `.d.ts`, which isn't in the binary:
/// another, at the same path, is another build too (#675). An installed
/// compiler's file is as old as its package says, too old for Cargo to see
/// by its date that it changed, so it's by what it is. The app's Prettier,
/// which lays its JS out (#684), isn't of it: it's the crates' own,
/// `RUST_JS_LAYOUT` in each one's dep-info (#892).
pub fn identity() -> Result<String, String> {
    let Compiler {
        version,
        toolchain,
        abi,
        ..
    } = Compiler::current();
    let build = rust_js_program::manifest::build();
    let printer = rust_js_emit::typescript::printer()?
        .map(|hash| format!(", declarations {hash}"))
        .unwrap_or_default();
    Ok(format!(
        "rust-js: {version}, Rust {toolchain}, ABI {abi}, build {build}{printer}"
    ))
}

/// Whether Cargo was given this compiler's own `BUILD`: a crate for the
/// target names it in its dep-info as Cargo gave it, so one built where
/// Cargo was given none, or another's, would be another rust-js's crate
/// Cargo has as this one's (ADR 1003, amended; #2473).
fn given_build() -> Result<(), String> {
    let own = identity()?;
    match std::env::var(BUILD) {
        Ok(given) if given == own => Ok(()),
        given => Err(format!(
            "Cargo was given {}, not this compiler's own build, `{own}`, so what it builds couldn't be told from another rust-js's: build through rust-js's tooling (`rust-js build`), which gives it",
            match given {
                Ok(given) => format!("`{BUILD}={given}`"),
                Err(_) => format!("no `{BUILD}`"),
            }
        )),
    }
}

/// Which Prettier lays out the JS of the crates rust-js compiles, of the
/// app's own and of crates.io's, as the tooling lists them: none where it
/// lists none, outside its build. `rust-js --layout-identity`'s, which the
/// tooling asks once a build and gives Cargo as `RUST_JS_LAYOUT` (#892).
pub fn layout() -> Result<Option<String>, String> {
    let mut dirs = Vec::new();
    for var in [CRATES, DEPENDENCIES] {
        if std::env::var_os(var).is_some() {
            dirs.extend(listed(var)?);
        }
    }
    match dirs.is_empty() {
        true => Ok(None),
        false => rust_js_emit::prettier::identity(&dirs),
    }
}

/// rustc, run as Cargo asked, with what it prints passed through.
fn rustc_itself(rustc: &str, given: &[String]) -> Invocation {
    match std::process::Command::new(rustc).args(given).status() {
        Ok(status) => Invocation::Rustc(match status.code() {
            Some(0) => ExitCode::SUCCESS,
            Some(code) => ExitCode::from(u8::try_from(code).unwrap_or(1)),
            None => ExitCode::FAILURE,
        }),
        Err(error) => {
            eprintln!("rust-js: cannot run {rustc}: {error}");
            Invocation::Rustc(ExitCode::FAILURE)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{READ_AS_RUSTC_BUILDS_THEM, build_hash, package_source, refused_for, rooted, semver_compatible};

    /// Where Cargo has a package, of no path: a registry's index, a git
    /// checkout's repository, commit and directory in it, or a path; the
    /// same wherever Cargo's home or the workspace is (ADR 1196, amended).
    #[test]
    fn a_packages_source_is_of_no_path() {
        let source = |dir: &str| package_source(std::path::Path::new(dir));
        assert_eq!(
            source("/home/a/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/serde-1.0.200"),
            "registry index.crates.io-1949cf8c6b5b557f"
        );
        assert_eq!(
            source("/Users/b/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/serde-1.0.200"),
            "registry index.crates.io-1949cf8c6b5b557f"
        );
        assert_eq!(
            source("/c/cargo-home/git/checkouts/tokio-9f2e/1a2b3c4/tokio-macros"),
            "git tokio-9f2e 1a2b3c4 tokio-macros"
        );
        assert_ne!(
            source("/c/git/checkouts/tokio-9f2e/1a2b3c4/x"),
            source("/c/git/checkouts/tokio-9f2e/5d6e7f8/x")
        );
        assert_eq!(source("/work/one/app"), "path");
        assert_eq!(source("/elsewhere/app"), "path");
    }

    /// A build's JS's directory is named of no path (#2616, ADR 1196
    /// amended): the same flags in another workspace and target directory,
    /// Cargo's hashes of where they are among them, hash alike; a feature, a
    /// library's build, a package's place from the target directory, or a
    /// path outside both, as `RUSTFLAGS` may give, hash apart.
    #[test]
    fn a_builds_hash_is_of_no_path() {
        let flags = |ws: &str, target: &str, cargo: &str, extra: &[&str]| -> Vec<String> {
            let profile = format!("{target}/wasm32-unknown-unknown/debug");
            let given = [
                "--crate-name",
                "app",
                "--edition=2024",
                "src/lib.rs",
                "--error-format=json",
                "--json=artifacts",
                "--diagnostic-width=120",
                "--crate-type",
                "lib",
                "--emit=dep-info,metadata",
                "-C",
                "debuginfo=2",
                "--cfg",
                "feature=\"x\"",
            ];
            let placed = [
                "-C".to_string(),
                format!("metadata={cargo}"),
                "-C".to_string(),
                format!("extra-filename=-{cargo}"),
                "--out-dir".to_string(),
                format!("{profile}/build/app/{cargo}/out"),
                "--target".to_string(),
                "wasm32-unknown-unknown".to_string(),
                format!("-Cincremental={profile}/incremental"),
                "-L".to_string(),
                format!("dependency={profile}/deps"),
                "--extern".to_string(),
                format!("dep={profile}/build/dep/{cargo}/out/libdep-{cargo}.rmeta"),
                format!("--remap-path-prefix={ws}/src=/app"),
            ];
            (given.iter().map(|flag| flag.to_string()))
                .chain(placed)
                .chain(extra.iter().map(|flag| flag.to_string()))
                .collect()
        };
        let hash = |ws: &str, place: &str, flags: &[String], library: &str| {
            let target = format!("{ws}/target");
            let roots = [
                (std::path::Path::new(&target), "<target>"),
                (std::path::Path::new(ws), "<workspace>"),
            ];
            build_hash("app#1", place, flags, "src/lib.rs", &roots, &|_: &str| {
                library.to_string()
            })
        };
        let here = hash(
            "/a/ws",
            "../app",
            &flags("/a/ws", "/a/ws/target", "1a2b", &[]),
            "dep-77",
        );
        assert_eq!(
            here,
            hash(
                "/b/elsewhere",
                "../app",
                &flags("/b/elsewhere", "/b/elsewhere/target", "3c4d", &[]),
                "dep-77"
            )
        );
        let featured = flags("/a/ws", "/a/ws/target", "1a2b", &["--cfg", "feature=\"y\""]);
        assert_ne!(here, hash("/a/ws", "../app", &featured, "dep-77"));
        assert_ne!(
            here,
            hash(
                "/a/ws",
                "../app",
                &flags("/a/ws", "/a/ws/target", "1a2b", &[]),
                "dep-88"
            )
        );
        assert_ne!(
            here,
            hash(
                "/a/ws",
                "../../b/app",
                &flags("/a/ws", "/a/ws/target", "1a2b", &[]),
                "dep-77"
            )
        );
        let home = |at: &str| {
            flags(
                "/a/ws",
                "/a/ws/target",
                "1a2b",
                &[&format!("--remap-path-prefix={at}=~")],
            )
        };
        assert_ne!(
            hash("/a/ws", "../app", &home("/home/a"), "dep-77"),
            hash("/a/ws", "../app", &home("/home/b"), "dep-77")
        );
        let roots = [("/ws".to_string(), "<workspace>")];
        assert_eq!(
            rooted("--remap-path-prefix=/ws/src=/x", &roots),
            "--remap-path-prefix=<workspace>/src=/x"
        );
        assert_eq!(
            rooted("--remap-path-prefix=/ws2/src=/x", &roots),
            "--remap-path-prefix=/ws2/src=/x"
        );
    }

    /// getrandom's custom backend is given where its check chooses none,
    /// and not where a backend is chosen already: a `getrandom_backend`
    /// `--cfg` of the user's, or 0.4's `wasm_js` feature, whose
    /// `Error::WEB_CRYPTO` the custom backend leaves undefined (#2326).
    #[test]
    fn getrandoms_custom_backend_only_where_none_is_chosen() {
        let getrandom = READ_AS_RUSTC_BUILDS_THEM.iter().find(|read| read.name == "getrandom");
        let qualified = getrandom.and_then(|read| read.qualified).expect("getrandom's versions");
        let at = |version: &str| qualified.iter().find(|at| at.version == version).expect(version);
        let flags = |given: &[&str]| -> Vec<String> { given.iter().map(|flag| flag.to_string()).collect() };
        let custom = ["getrandom_backend=\"custom\""];
        assert_eq!(at("0.3.4").cfgs_given(&flags(&["--cfg", "feature=\"std\""])), custom);
        assert_eq!(at("0.4.3").cfgs_given(&flags(&[])), custom);
        assert!(
            at("0.3.4")
                .cfgs_given(&flags(&["--cfg", "getrandom_backend=\"wasm_js\""]))
                .is_empty()
        );
        assert!(
            at("0.3.4")
                .cfgs_given(&flags(&["--cfg=getrandom_backend=\"wasm_js\""]))
                .is_empty()
        );
        assert!(
            at("0.4.3")
                .cfgs_given(&flags(&["--cfg", "feature=\"wasm_js\""]))
                .is_empty()
        );
        assert_eq!(
            at("0.3.4").cfgs_given(&flags(&["--cfg", "feature=\"wasm_js\""])),
            custom
        );
        assert_eq!(
            at("0.2.17").cfgs_given(&flags(&["--cfg", "feature=\"js\""])),
            ["feature=\"custom\""]
        );
    }

    /// The version an unqualified one's hint names is the one its `^`
    /// requirement takes (#2326).
    #[test]
    fn a_hint_names_the_compatible_version() {
        assert!(semver_compatible("0.2.17", "0.2.15"));
        assert!(!semver_compatible("0.1.16", "0.2.15"));
        assert!(semver_compatible("2.8.3", "2.7.4"));
        assert!(!semver_compatible("0.3.4", "0.4.3"));
    }

    /// Why rust-js refused a crate, however it said it: rustc's JSON, an
    /// error it wrote as text past compiling, or a panic, never nothing
    /// where it said something (#1117).
    #[test]
    fn a_refusal_keeps_why_however_it_was_said() {
        let json = br#"{"message":"a refusal of x","level":"error"}"#;
        assert_eq!(refused_for(json), "a refusal of x");
        let written = b"warning: unused\nerror: rust-js: rust-js can't read the module it wrote: Invalid Character: a bug of rust-js's\nerror: aborting due to 1 previous error\n";
        assert_eq!(
            refused_for(written),
            "rust-js: rust-js can't read the module it wrote: Invalid Character: a bug of rust-js's"
        );
        let panic =
            b"\nthread 'rustc' panicked at crates/rust-js-lower/src/lib.rs:1:1:\nindex out of bounds\nnote: run with `RUST_BACKTRACE=1`\n";
        assert_eq!(
            refused_for(panic),
            "rust-js crashed: thread 'rustc' panicked at crates/rust-js-lower/src/lib.rs:1:1: index out of bounds"
        );
        assert_eq!(refused_for(b""), "rust-js refused it, and said nothing of why");
    }
}
