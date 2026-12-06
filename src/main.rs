//! rust-js: compile Rust to readable JavaScript, in the spirit of ReScript.
//!
//! ReScript reuses OCaml's type checker and swaps in a JS backend. We do
//! the same with rustc:
//!
//! ```text
//!   .rs ─► rustc: parse, resolve, type check ─► THIR ──┐ (copied: shape, facts)
//!                                                │      │
//!                                               MIR ────┤ (copied: what runs)
//!                                                │      ▼
//!                                       borrowck │   lower.rs ─► js.rs ─► prepare.rs ─► to_oxc.rs ─► .js + .js.map
//!                          errors? stop here ◄───┘
//! ```
//!
//! Usage: `rust-js [--test] <input.rs> [-o <output.js>] [--manifest <file.json>]
//! [--library] [--dependency <manifest.json>] [-- <rustc flags>]`. Also
//! writes `<output.js>.map`. Flags after `--` go to rustc unchanged. With
//! `--test`, the crate's `#[test]` functions are compiled too, each
//! module's registered in a `<module>.test.js` beside its JS, for the
//! runner the crate names (ADRs 0026, 1076).

#![feature(rustc_private)]

extern crate rustc_abi;
extern crate rustc_arena;
extern crate rustc_ast;
extern crate rustc_const_eval;
extern crate rustc_data_structures;
extern crate rustc_driver;
extern crate rustc_errors;
extern crate rustc_expand;
extern crate rustc_feature;
extern crate rustc_hir;
extern crate rustc_hir_analysis;
extern crate rustc_index;
extern crate rustc_interface;
extern crate rustc_lexer;
extern crate rustc_lint_defs;
extern crate rustc_middle;
extern crate rustc_mir_dataflow;
extern crate rustc_mir_transform;
extern crate rustc_parse;
extern crate rustc_session;
extern crate rustc_span;
extern crate rustc_structures;
extern crate rustc_target;
extern crate rustc_trait_selection;

mod cargo;
mod clippy;
mod command;
mod phase_times;
mod pipeline;
#[cfg(not(target_os = "wasi"))]
mod source_format;
mod std_sysroot;
#[cfg(not(target_os = "wasi"))]
mod worker;

use rust_js_program::collections::IndexSet;
use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::OnceLock;

use rustc_driver::{Callbacks, Compilation};
use rustc_interface::interface::Compiler;
use rustc_middle::ty::RegisteredTools;
use rustc_middle::ty::TyCtxt;
use rustc_span::def_id::{LOCAL_CRATE, StableCrateId};
use rustc_span::{Ident, Symbol};
use rustc_structures::CrateType;

/// The crate's `StableCrateId`, as rustc computes it once it has the crate's
/// context, which is after JSX's expansions need it (ADR 0110). rustc's own
/// helpers, in its order; `after_expansion` checks it's rustc's.
fn stable_crate_id(compiler: &Compiler, krate: &rustc_ast::Crate) -> StableCrateId {
    let sess = &compiler.sess;
    let attrs = rustc_expand::config::pre_configure_attrs(sess, &krate.attrs);
    let name = rustc_interface::passes::get_crate_name(sess, &attrs);
    let backend = &compiler.codegen_backend;
    let types = rustc_interface::passes::collect_crate_types(
        sess,
        &backend.supported_crate_types(sess),
        backend.name(),
        &attrs,
        krate.spans.inner_span,
    );
    StableCrateId::new(
        name,
        types.contains(&CrateType::Executable),
        sess.opts.cg.metadata.clone(),
        sess.cfg_version,
    )
}

/// rustc's own tools, `rustfmt` and the rest, which `rust_js` joins.
static RUSTC_TOOLS: OnceLock<for<'tcx> fn(TyCtxt<'tcx>, ()) -> RegisteredTools> = OnceLock::new();

struct RustJs {
    dependencies: rust_js_program::library::Dependencies,
    export_library: bool,
    /// `--tested`: a program that writes a contract too, which its
    /// integration tests read (ADR 1076, amended, #597).
    program: bool,
    /// `--emit=metadata` among rustc's flags: rustc goes on to write the
    /// crate's metadata, for the crates that use it (ADR 0100).
    metadata: bool,
    /// What's lowered, and the sources it was of, planned and published once
    /// rustc is done, and has written the metadata too: a library's JS and
    /// its metadata are one build's, or neither is.
    lowered: Option<(rust_js_program::link::Linked, Vec<PathBuf>)>,
    /// `--std-coverage <file>`: where to write how much of std's data
    /// structures rust-js lowers (ADR 0314).
    std_coverage: Option<PathBuf>,
    /// `--std-catalogue <file>`: where to write the catalogue of std's
    /// bodies `@rust-js/std` compiles, which `bun run std` keeps (#2305).
    std_catalogue: Option<PathBuf>,
    /// `--std-signatures <file>`: where to write each function of std's
    /// bodies `@rust-js/std` compiles with its declared signature (#2750).
    std_signatures: Option<PathBuf>,
    /// `--std-raised <file>`: where to write where std's functions raise the
    /// panics std's hook names their own line of (#2292).
    std_raised: Option<PathBuf>,
    /// `--std-bodies`: the crate is given std's bodies to lower, from the MIR
    /// of a `core` built to unwind (ADR 0561, #424).
    std_bodies: bool,
    /// `--tidy-until <stage/pass>` (ADR 0659).
    tidy_until: Option<String>,
    /// `--std-iterators`, the differential job's hook (ADR 0908).
    std_iterators: bool,
    /// `--js-made-all`, the object model net's hook (ADR 1105).
    js_made_all: bool,
    /// `--without-recognizer <std path>`, the std functions no recogniser
    /// takes in this compile, and `--recognizers-found <file>`, where to
    /// write which each took (ADR 1128).
    without_recognizers: Vec<String>,
    recognizers_found: Option<PathBuf>,
    /// `--without-mutated <type>`, the types forgotten from what's changed
    /// in place in this compile (#1665).
    without_mutated: Vec<String>,
    /// `--without-intervals`, nothing MIR's intervals prove taken (#2112 B).
    without_intervals: bool,
    /// `--count-every-cell`, every `RefCell` borrow counted (#2491).
    count_every_cell: bool,
    /// `--js-reads`, every field read a getter's (ADR 1204's oracle C).
    js_reads: bool,
    /// `--without-moves`, rust-js's drop elaboration blind to moves
    /// (#2112's change D).
    without_moves: bool,
    /// `--intervals-by-effects` (#2112 B step 3a).
    intervals_by_effects: bool,
    /// `--shadow <kind>[,<kind>]=<file>`, the shadows recorded and where
    /// their lines are written (`lower::session::ShadowKind`).
    shadow: Option<(Vec<rust_js_lower::session::ShadowKind>, PathBuf)>,
    /// Cargo's build (ADR 0101), which is told what `RUST_JS_APPS` was.
    cargo: bool,
    /// `-C panic=abort`, which rust-js unwinds (ADR 0090): unwinding is
    /// refused of it (ADR 0660).
    panics_abort: bool,
    /// The JS files of the program's own its bindings import, read where
    /// lowering asks what they load (ADR 0031, amended).
    local_js: rust_js_emit::output::LocalJs,
    /// `--emit=dep-info=<path>` of a file compiled alone: its record names
    /// each crate it loaded, and is written as the session stops, where
    /// rustc's driver would write it after (ADR 1099).
    dep_info: bool,
}

/// `rust_js` is a tool rustc knows, as it knows `rustfmt`: a program
/// writes `#[rust_js::link_name = ".."]` as stable Rust (ADR 0110).
fn register_tool(config: &mut rustc_interface::interface::Config) {
    config.override_queries = Some(|_, providers| {
        RUSTC_TOOLS.get_or_init(|| providers.queries.registered_attr_tools);
        providers.queries.registered_attr_tools = |tcx, ()| {
            let mut tools = RUSTC_TOOLS.get().expect("rustc's tools, kept first")(tcx, ());
            tools.insert(Ident::with_dummy_span(Symbol::intern("rust_js")));
            tools
        };
        rust_js_lower::liveness::provide(providers);
    });
}

/// rustc itself, with rust-js's tool and syntax and nothing else, `--rustc`:
/// what the crates a program uses, js, webapi and react, are compiled with,
/// for their metadata (ADR 0112).
struct Syntax;

impl Callbacks for Syntax {
    fn config(&mut self, config: &mut rustc_interface::interface::Config) {
        register_tool(config);
        rust_js_jsx::resolved::held::install(config);
    }

    fn after_crate_root_parsing(&mut self, compiler: &Compiler, krate: &mut rustc_ast::Crate) -> Compilation {
        // Which rust-js builds it, `cargo::BUILD`, which Cargo reads of the
        // dep-info, as of an `env!`, of each crate for the target, rust-js's
        // and the binding crates its `--rustc` checks, the wrapper having
        // refused one Cargo gave another's or none; never a build script's
        // or a procedural macro's, for the host, nor a compile outside
        // Cargo's, which none gave (ADR 1003, amended; #2473).
        if compiler.sess.opts.target_triple.tuple() == command::TARGET
            && let Ok(value) = std::env::var(cargo::BUILD)
        {
            let read = (Symbol::intern(cargo::BUILD), Some(Symbol::intern(&value)));
            compiler.sess.env_depinfo.lock().insert(read);
        }
        rust_js_jsx::expand(&compiler.sess, krate, stable_crate_id(compiler, krate));
        Compilation::Continue
    }

    /// Each component's props rustc's names say the syntax pass predicted
    /// wrong: the compile stops there, before a literal is checked, for the
    /// replay that builds them by their companion (ADR 0213, amended).
    fn after_expansion<'tcx>(&mut self, _compiler: &Compiler, tcx: TyCtxt<'tcx>) -> Compilation {
        rust_js_jsx::check_crate_id(tcx.stable_crate_id(LOCAL_CRATE));
        match rust_js_jsx::resolved::verify(tcx) {
            true => Compilation::Stop,
            false => Compilation::Continue,
        }
    }

    /// A binding crate's names are held as a program's are (ADR 0573), its
    /// TypeScript types read (ADR 0811), and each `From` into an untagged
    /// enum of its the variant of its argument (ADR 0214, amended).
    fn after_analysis<'tcx>(&mut self, _compiler: &Compiler, tcx: TyCtxt<'tcx>) -> Compilation {
        match rust_js_lower::given_names_differ(tcx)
            & rust_js_lower::validate_types(tcx)
            & rust_js_lower::binding_froms_give_their_variants(tcx)
        {
            true => Compilation::Continue,
            false => Compilation::Stop,
        }
    }
}

/// `rust-js clippy`'s check of a crate of the app's own (ADR 0888): rustc as
/// `--rustc` runs it, rust-js's tool, JSX and liveness, with clippy's lints.
/// Its analysis is all: rustc writes the metadata Cargo asked for.
#[cfg(not(target_os = "wasi"))]
struct Clippy {
    /// What `cargo::CLIPPY` was, which Cargo is told the check read.
    value: Option<String>,
}

#[cfg(not(target_os = "wasi"))]
impl Callbacks for Clippy {
    fn config(&mut self, config: &mut rustc_interface::interface::Config) {
        register_tool(config);
        rust_js_jsx::resolved::held::install(config);
        // Again where the crate is compiled again (`run_resolving_props`).
        clippy::configure(config, self.value.clone());
    }

    fn after_crate_root_parsing(&mut self, compiler: &Compiler, krate: &mut rustc_ast::Crate) -> Compilation {
        Syntax.after_crate_root_parsing(compiler, krate)
    }

    fn after_expansion<'tcx>(&mut self, compiler: &Compiler, tcx: TyCtxt<'tcx>) -> Compilation {
        Syntax.after_expansion(compiler, tcx)
    }
}

/// rustc, run with `args` by `Clippy`.
#[cfg(not(target_os = "wasi"))]
fn linted(args: Vec<String>, value: String) -> ExitCode {
    run_resolving_props(&args, &mut Clippy { value: Some(value) })
}

/// The playground lints nothing: clippy's crates are the native compiler's.
#[cfg(target_os = "wasi")]
fn linted(_: Vec<String>, _: String) -> ExitCode {
    eprintln!("rust-js: clippy's lints are the native compiler's: run `rust-js clippy` where it's installed");
    ExitCode::FAILURE
}

impl Callbacks for RustJs {
    fn config(&mut self, config: &mut rustc_interface::interface::Config) {
        register_tool(config);
        rust_js_jsx::resolved::held::install(config);
        // A file's record of its build names each crate it loaded, what it
        // read of them as much as of its sources (ADR 1099).
        if self.dep_info {
            config.opts.unstable_opts.binary_dep_depinfo = true;
        }
        // Integers wrap, as the release profile has them: MIR read for what
        // runs says so, where it would check each operation (ADR 0364).
        config.opts.cg.overflow_checks = Some(false);
        // A pointer's address checked, and a transmute's enum, as a debug
        // build's MIR does before it's dereferenced: of addresses JS hasn't,
        // as `UbChecks` is read off (ADR 0917), so a library's MIR, which a
        // consumer compiles (ADR 0914), has no `assert` of them.
        config.opts.unstable_opts.ub_checks = Some(false);
        // Panics unwind, as a JS exception does, what's held dropped in its
        // `catch`: wasm32's abort would lay out a future, and answer
        // `cfg(panic)`, for another program (ADR 0090). One that asked to
        // abort is told it can't unwind (ADR 0660).
        self.panics_abort = config.opts.cg.panic == Some(rustc_target::spec::PanicStrategy::Abort);
        config.opts.cg.panic = Some(rustc_target::spec::PanicStrategy::Unwind);
        // A library's metadata keeps its functions' MIR, which a consumer
        // that gives one of them more than its own crate's calls do compiles
        // itself (ADR 0914).
        if self.export_library {
            config.opts.unstable_opts.always_encode_mir = true;
        }
        // The crate's hash from its HIR, as before 1.100, which hashes its
        // encoded metadata: a library's contract names its hash as it's
        // lowered, before metadata is encoded (ADR 0109, amended).
        config.opts.unstable_opts.metadata_crate_hash = false;
        // A type's name too long for its error's line is printed in the
        // error whole: rustc writes it to a file beside what it compiles
        // to, and a file compiled alone has no such place, so it was
        // written wherever the compiler ran. Cargo's crates keep rustc's
        // way, the file in their target (ADR 1118, amended, #1466).
        if !self.cargo {
            config.opts.unstable_opts.write_long_types_to_disk = false;
        }
    }

    fn after_crate_root_parsing(&mut self, compiler: &Compiler, krate: &mut rustc_ast::Crate) -> Compilation {
        // Whether the crate is a program is `RUST_JS_APPS`'s, which Cargo
        // reads of the dep-info, as of an `env!`: another value is another
        // build (ADR 0360).
        // And whether a program writes its tests' contract, `rust-js test`'s
        // (ADR 1076, amended). And which Prettier lays its JS out, the
        // tooling's `RUST_JS_LAYOUT`: Cargo's `-vV` line named it, so every
        // crate of a build, a binding crate's too, was another build in
        // each app, and each `-vV` started a Node session (ADR 1003,
        // amended; #892). Which rust-js compiles it is `Syntax`'s.
        if self.cargo {
            for var in [cargo::APPS, cargo::TEST_BUILD, rust_js_emit::prettier::LAYOUT] {
                let value = std::env::var(var).ok().map(|value| Symbol::intern(&value));
                compiler.sess.env_depinfo.lock().insert((Symbol::intern(var), value));
            }
        }
        Syntax.after_crate_root_parsing(compiler, krate)
    }

    fn after_expansion<'tcx>(&mut self, compiler: &Compiler, tcx: TyCtxt<'tcx>) -> Compilation {
        phase_times::mark("rustc: parse and expand");
        let Some(serde_attrs) = front(compiler, tcx) else {
            return Compilation::Stop;
        };
        // The lowering session, its caches its own, dropped as it ends (ADR
        // 1111).
        let _session = pipeline::start_session(tcx, self.session_flags(tcx));
        // 1. Copy each function's THIR. MIR building (for borrowck) steals it.
        let mut bodies = rust_js_lower::collect_bodies(tcx, self.library_filter());
        // `@rust-js/std`'s: std's own, from the MIR of a `core` built to
        // unwind (#424).
        if self.std_bodies {
            bodies.extend(rust_js_lower::collect_std_bodies(tcx));
        }
        let mut initializers = rust_js_lower::collect_initializers(tcx);
        // Then, read from their MIR, what runs (ADR 0364): the initializers
        // lowered as code too.
        rust_js_lower::collect_mir(tcx, &mut bodies);
        rust_js_lower::collect_mir(tcx, &mut initializers);

        // 2. Run rustc's full analysis: type check, borrow check, lints.
        tcx.ensure_ok().analysis(());
        phase_times::mark("rustc: type check, MIR and borrow check");
        if let Some(path) = &self.std_coverage
            && let Err(error) = rust_js_emit::publish::publish_file(
                path,
                rust_js_lower::std_coverage::report(tcx, &self.dependencies).into_bytes(),
            )
        {
            tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
        }
        if let Some(path) = &self.std_catalogue
            && let Err(error) =
                rust_js_emit::publish::publish_file(path, rust_js_lower::compiled_std_catalogue(tcx).into_bytes())
        {
            tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
        }
        if let Some(path) = &self.std_signatures
            && let Err(error) =
                rust_js_emit::publish::publish_file(path, rust_js_lower::compiled_std_signatures(tcx).into_bytes())
        {
            tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
        }
        if let Some(path) = &self.std_raised {
            match rust_js_lower::std_raised(tcx) {
                Ok(raised) => {
                    if let Err(error) = rust_js_emit::publish::publish_file(path, raised.into_bytes()) {
                        tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
                    }
                }
                Err(missing) => {
                    tcx.dcx()
                        .err(format!("rust-js: where std raises its panics: {missing}"));
                }
            }
        }
        self.lower_build(tcx, (&mut bodies, &mut initializers), &serde_attrs);
        self.after_builds(tcx, self.lowered.is_some())
    }
}

/// What every build of the crate reads of rustc's expanded crate before
/// it's lowered, `#[serde(..)]`; `None` where the syntax pass stopped it.
fn front(compiler: &Compiler, tcx: TyCtxt<'_>) -> Option<rust_js_lower::SerdeAttributes> {
    // 0. `#[serde(..)]`, which only the expanded crate still has, read
    // before props' resolution asks for its HIR, which takes the
    // resolver's AST (ADR 0077).
    let serde_attrs = rust_js_lower::serde_attributes(tcx);
    (Syntax.after_expansion(compiler, tcx) != Compilation::Stop).then_some(serde_attrs)
}

impl RustJs {
    /// Whether the build leaves out what only an unlowered impl reaches, as
    /// a library does (`rust_js_lower::bodies_of_build`).
    fn library_filter(&self) -> bool {
        self.export_library && !self.program
    }

    /// The flags of its lowering session: std's structs as their meaning,
    /// all of them, in std's own bodies' build and the differential one
    /// (ADR 0932); every struct the crate doesn't build, one JS may make, in
    /// the object model net's build (ADR 1105).
    fn session_flags(&mut self, tcx: TyCtxt<'_>) -> rust_js_lower::session::Flags {
        rust_js_lower::session::Flags {
            meaning: self.std_bodies || self.std_iterators,
            std_bodies: self.std_bodies,
            every_outside_struct: self.js_made_all,
            without_recognizers: std::mem::take(&mut self.without_recognizers),
            without_mutated: std::mem::take(&mut self.without_mutated),
            without_intervals: self.without_intervals,
            count_every_cell: self.count_every_cell,
            js_reads: self.js_reads,
            without_moves: self.without_moves,
            intervals_by_effects: self.intervals_by_effects,
            records_recognized: self.recognizers_found.is_some(),
            shadows: self.shadow.as_ref().map(|(kinds, _)| kinds.clone()).unwrap_or_default(),
            package: cargo::package(self.cargo, &tcx.sess.opts.cg.metadata),
            library_identities: (self.dependencies.libraries.iter())
                .map(|(key, library)| (key.clone(), library.crate_identity.clone()))
                .collect(),
        }
    }

    /// The build's lowering, step 3, in its session, of what rustc accepted,
    /// linked and kept for its publish (`lowered`). Only a program rustc
    /// accepts becomes JavaScript. A library's function its calls give more
    /// than it takes is compiled here, from the MIR its library's metadata
    /// keeps, and the crate lowered again with it (ADR 0914); and so is one
    /// with a thread-local made as its module loads by a function of a
    /// module that may load after it, made where it's first used then (ADR
    /// 0037, amended).
    fn lower_build<'tcx>(
        &mut self,
        tcx: TyCtxt<'tcx>,
        (bodies, initializers): (&mut Vec<rust_js_lower::Body<'tcx>>, &mut Vec<rust_js_lower::Body<'tcx>>),
        serde_attrs: &rust_js_lower::SerdeAttributes,
    ) {
        // rustc's walk of every crate's modules, which printing a type or a
        // path forces, a warning's too: none of the React port's lowerings
        // asks it (#2314), and a timed compile says where one did.
        let walked = || {
            rustc_middle::query::QueryCache::lookup(&tcx.query_system.query_vtables.visible_parent_map.cache, &())
                .is_some()
        };
        let walked_before = walked();
        let mut instances = rust_js_lower::Instances::default();
        let mut made_where_used = IndexSet::default();
        let lowered = loop {
            if tcx.dcx().has_errors().is_some() {
                break None;
            }
            let built = pipeline::Built {
                library: self.export_library,
                program: self.program,
                std_bodies: self.std_bodies,
                std_iterators: self.std_iterators,
                panics_abort: self.panics_abort,
                tidy_until: self.tidy_until.as_deref(),
                js_modules: &self.local_js,
            };
            match pipeline::lower_crate(
                tcx,
                (bodies, initializers),
                serde_attrs,
                (&self.dependencies, &instances, &made_where_used),
                built,
            ) {
                pipeline::Lowered::Crate(unlinked) => break unlinked.map(|unlinked| *unlinked),
                pipeline::Lowered::Instances(more) => {
                    let (more_bodies, made) = rust_js_lower::instance_bodies(tcx, &more);
                    bodies.extend(more_bodies);
                    instances.extend(more);
                    instances.extend(made);
                }
                pipeline::Lowered::MadeWhereUsed(keys) => made_where_used.extend(keys),
            }
        };
        // What std's code reaches of the crate's impls, each answered, of a
        // compile no refusal ended (#2376).
        #[cfg(debug_assertions)]
        rust_js_lower::instances::std_reach_answered(tcx);
        // Which std functions a recogniser took, of the crate's analysis and
        // every body's lowering, where it's asked (ADR 1128).
        if let Some(path) = &self.recognizers_found
            && let Err(error) =
                rust_js_emit::publish::publish_file(path, rust_js_lower::session::recognized(tcx).into_bytes())
        {
            tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
        }
        // Each shadow's lines, of the kinds asked.
        if let Some((_, path)) = &self.shadow
            && let Err(error) =
                rust_js_emit::publish::publish_file(path, rust_js_lower::session::shadow_report(tcx).into_bytes())
        {
            tcx.dcx().err(format!("rust-js: writing {}: {error}", path.display()));
        }
        if !walked_before && walked() {
            phase_times::forced("visible_parent_map");
        }
        phase_times::mark("lowering");
        if let Some(unlinked) = lowered
            && tcx.dcx().has_errors().is_none()
        {
            let linked = rust_js_program::link::link(unlinked);
            phase_times::mark("link");
            let sources = tcx
                .sess
                .source_map()
                .files()
                .iter()
                .filter(|file| file.src.is_some())
                .filter_map(|file| file.name.clone().into_local_path())
                .chain(self.dependencies.inputs.iter().cloned())
                .collect();
            self.lowered = Some((linked, sources));
        }
    }

    /// Whether rustc goes on once the crate's builds are lowered, `lowered`
    /// whether any was. We never want rustc's own codegen, only, for a
    /// library, the metadata its consumers' rustc reads: that of the crate
    /// rust-js compiled, as it configured it, `cfg(rust_js)` and all.
    fn after_builds(&self, tcx: TyCtxt<'_>, lowered: bool) -> Compilation {
        if self.metadata && tcx.dcx().has_errors().is_none() {
            Compilation::Continue
        } else {
            // rustc's driver writes the record of what it read after this,
            // where it goes on: here, once all of it's read (ADR 1099).
            if self.dep_info && lowered {
                rustc_interface::passes::write_dep_info(tcx);
            }
            Compilation::Stop
        }
    }
}

/// The stack rust-js runs with: a body's MIR is lowered block by block, as
/// deep as the function is long (ADR 0364), and its JS printed as deep as
/// it nests, a `match` of hundreds of arms' chain of `else if`s.
const STACK: usize = 256 * 1024 * 1024;

fn main() -> ExitCode {
    // What this build is made of, `build.rs`'s hash (ADR 1003), which owned
    // output's crate writes in each manifest.
    rust_js_program::manifest::set_build(env!("RUST_JS_BUILD"));
    // rustc's thread has the stack for it, unless `RUST_MIN_STACK` says
    // otherwise, as it does to rustc; and so has the thread that writes the
    // JS after rustc's ends, not the process's own, whose 8 MB rustc's
    // `issue-29227.rs` passed on macOS.
    if std::env::var_os("RUST_MIN_STACK").is_none() {
        let _ = rustc_interface::util::STACK_SIZE.set(STACK);
    }
    let code = on_its_thread();
    // What each decision answered, where asked (`decisions.rs`): every
    // answer into a file that has none yet, so it knows each there is.
    let whole = rust_js_program::decisions::path()
        .is_some_and(|path| std::fs::metadata(path).map_or(true, |file| file.len() == 0));
    if let Some((path, lines)) = rust_js_program::decisions::counts(whole) {
        let written = (std::fs::OpenOptions::new().create(true).append(true).open(path))
            .and_then(|mut file| file.write_all(lines.as_bytes()));
        if let Err(error) = written {
            eprintln!(
                "warning: rust-js: can't write the decisions' counts to {}: {error}",
                path.to_string_lossy()
            );
        }
    }
    code
}

/// `run` where WASI starts it: it has no threads, and its stack is what
/// its runtime gives (`wasm/`).
#[cfg(target_os = "wasi")]
fn on_its_thread() -> ExitCode {
    run()
}

/// `run` on a thread with rustc's stack.
#[cfg(not(target_os = "wasi"))]
fn on_its_thread() -> ExitCode {
    let stack = *rustc_interface::util::STACK_SIZE.get().unwrap_or(&STACK);
    match std::thread::Builder::new()
        .name("rust-js".into())
        .stack_size(stack)
        .spawn(run)
    {
        // A panic ends it as one on the main thread would, 101, which says
        // a crash where 1 says a refusal.
        Ok(thread) => thread.join().unwrap_or(ExitCode::from(101)),
        Err(error) => {
            eprintln!("error: rust-js: cannot start its thread: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // Cargo's workspace wrapper (ADR 0101): its call, as rust-js's, or rustc's.
    let args = match cargo::translate(args) {
        cargo::Invocation::RustJs(args) => args,
        cargo::Invocation::Rustc(exit) => return exit,
        cargo::Invocation::Clippy(flags, lints, value) => return linted(clippy::args(flags, lints), value),
        // Why rust-js refused a crate of crates.io's, or the version a crate
        // of the catalog's is qualified at, beside its metadata.
        cargo::Invocation::Noted(exit, note, said) => {
            if let Err(error) = rust_js_emit::publish::publish_file(&note, said.into_bytes()) {
                eprintln!("rust-js: cannot write {}: {error}", note.display());
            }
            return exit;
        }
    };
    let build = match command::parse(args) {
        Ok(command::Command::Build(build)) => *build,
        Ok(command::Command::BuildIdentity) => {
            return match cargo::identity() {
                Ok(identity) => {
                    println!("{identity}");
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("rust-js: {error}");
                    ExitCode::FAILURE
                }
            };
        }
        Ok(command::Command::LayoutIdentity) => {
            return match cargo::layout() {
                Ok(identity) => {
                    println!("{}", identity.unwrap_or_default());
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("rust-js: {error}");
                    ExitCode::FAILURE
                }
            };
        }
        // The tests' harness's compiles, a job's builds in one session (#2301).
        #[cfg(not(target_os = "wasi"))]
        Ok(command::Command::Worker) => return worker::run(),
        Ok(command::Command::TidyPasses) => {
            for pass in pipeline::tidy_pass_names() {
                println!("{pass}");
            }
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::PreparePasses) => {
            for (_, name) in rust_js_program::prepare::PASSES {
                println!("{name}");
            }
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::Knowns) => {
            for known in rust_js_program::js::Known::ALL {
                let role = match known.role() {
                    rust_js_program::js::Role::Permits => "permits",
                    rust_js_program::js::Role::AsWritten => "as written",
                    rust_js_program::js::Role::Warns => "warns",
                    rust_js_program::js::Role::Form => "form",
                };
                println!("{} {role}", known.name());
            }
            return ExitCode::SUCCESS;
        }
        // A CSS Module's binding, printed once for the app to keep (ADR 1133).
        Ok(command::Command::CssModuleBinding(specifier)) => {
            let printed = rust_js_program::css_modules::binding_of_file(&specifier);
            return match printed {
                Ok(binding) => {
                    print!("{binding}");
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("error: rust-js: {error}");
                    ExitCode::FAILURE
                }
            };
        }
        Ok(command::Command::RuntimeModule) => {
            print!("{}", rust_js_program::runtime::package_module());
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::StdDeclarations) => {
            print!("{}", rust_js_lower::std_declarations());
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::StdModels) => {
            println!("{}", rust_js_lower::std_models());
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::VersionJson) => {
            println!(
                "{}",
                serde_json::to_string(&rust_js_program::manifest::Compiler::current())
                    .expect("serialize compiler identity")
            );
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::Version) => {
            let compiler = rust_js_program::manifest::Compiler::current();
            println!(
                "rust-js {} ({}; ABI {})",
                compiler.version, compiler.toolchain, compiler.abi
            );
            return ExitCode::SUCCESS;
        }
        Ok(command::Command::Rustc(args)) => {
            let ours = std::iter::once("rust-js").chain(command::RUST_JS_CFG).map(String::from);
            let rustc_args: Vec<String> = ours.chain(args).collect();
            return run_resolving_props(&rustc_args, &mut Syntax);
        }
        // A crate's checks of its JS as a host has it, once Cargo is done (ADR 0117).
        Ok(command::Command::Checks(checks)) => {
            let checked = rust_js_program::settings::read(&checks.input, false)
                .and_then(|settings| rust_js_emit::hooks::check(&settings, &checks.files));
            return match checked {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("error: rust-js: {error}");
                    ExitCode::FAILURE
                }
            };
        }
        #[cfg(not(target_os = "wasi"))]
        Ok(command::Command::Fmt(fmt)) => return source_format::run(fmt),
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::FAILURE;
        }
    };
    match compile(build) {
        Ok(exit) => exit,
        // As rustc says its errors, which a build's are among.
        Err(error) => {
            eprintln!("error: rust-js: {error}");
            ExitCode::FAILURE
        }
    }
}

/// The directory rustc's outputs are staged in (`command::Staged`), made
/// where something is, and removed when it's dropped, however the build ends.
struct Stage(Option<std::path::PathBuf>);

impl Stage {
    fn create(staged: &command::Staged) -> Result<Self, String> {
        if !staged.any() {
            return Ok(Stage(None));
        }
        std::fs::create_dir_all(&staged.dir).map_err(|error| format!("cannot stage the build: {error}"))?;
        Ok(Stage(Some(staged.dir.clone())))
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        if let Some(dir) = &self.0 {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// A build: rustc run with rust-js's callbacks, then what it made published
/// and checked. Its error, whichever step's, `main` says.
fn compile(build: command::Build) -> Result<ExitCode, String> {
    // Where its time goes, where it's asked (#2296).
    phase_times::start();
    let timed = (build.input.display().to_string(), build.library);
    let mut prepared = prepare_build(build)?;
    let exit = run_resolving_props(&prepared.rustc_args, &mut prepared.callbacks);
    phase_times::mark("rustc: the rest");
    let exit = finish_build(prepared, exit)?;
    append_phase_times(Some(&timed.0), timed.1);
    Ok(exit)
}

/// A file rustc writes, staged and where it's published (`command::Staged`).
type StagedPaths = (PathBuf, PathBuf);

/// A build prepared to compile: rustc's arguments, the callbacks that
/// lower it, and what its publish needs once rustc is done (`finish_build`). A
/// compile's one build's, or each of a worker's job's (#2301).
struct Prepared {
    rustc_args: Vec<String>,
    callbacks: RustJs,
    plan: rust_js_emit::output::OutputPlan,
    stage: Stage,
    /// What Cargo is told of the build: its manifest and its metadata's
    /// staged and published paths (ADR 0101).
    recorded: Option<(Option<PathBuf>, Option<StagedPaths>)>,
    dependency_paths: Vec<PathBuf>,
    dep_info: Option<(PathBuf, PathBuf)>,
    printer_reads: Option<Vec<PathBuf>>,
    reports: Vec<PathBuf>,
    knowns_found: Option<PathBuf>,
    tidy_fired: Option<PathBuf>,
    label_census: Option<PathBuf>,
    props_replayed: Option<PathBuf>,
    cargo: bool,
}

/// What `build` compiles with, before rustc runs.
fn prepare_build(build: command::Build) -> Result<Prepared, String> {
    let read_settings = rust_js_program::settings::read(&build.input, build.cargo)?;
    let mut dependencies =
        rust_js_program::library::Dependencies::load(&build.dependencies, &build.output, &read_settings.dir)?;
    // Every crate's JS calls std's compiled bodies from `@rust-js/std`, but
    // that crate's own, which is them (ADR 0561).
    if !build.std_bodies {
        dependencies.add_std()?;
    }
    let (mut rustc_args, staged) = build.rustc_args()?;
    // A file's record says all its build read (ADR 1099): not what a hook,
    // a program of the crate's own, reads, nor the TypeScript Node finds
    // to print its declarations, where no `RUST_JS_TYPESCRIPT` names the
    // printer, whose files it reads then (`printer_reads`).
    let printer_reads = match build.declarations {
        true => rust_js_emit::typescript::printer_reads()?,
        false => Some(Vec::new()),
    };
    if !build.cargo && staged.dep_info.is_some() {
        let hooks = &read_settings.hooks;
        if printer_reads.is_none() || !hooks.transform.is_empty() || !hooks.check.is_empty() {
            return Err(format!(
                "--emit=dep-info can't say all a build reads {}: rust-js runs programs it doesn't see into",
                if printer_reads.is_none() {
                    "that prints declarations, with TypeScript no `RUST_JS_TYPESCRIPT` names"
                } else {
                    "whose crate has hooks"
                }
            ));
        }
    }
    // std's bodies lowered from a std built to unwind, where none is given
    // (#424).
    if build.std_bodies && command::flag_values(&rustc_args, "--sysroot").next().is_none() {
        let toolchain = rustc_session::config::Sysroot::new(None).default;
        let target = command::flag_values(&rustc_args, "--target")
            .last()
            .unwrap_or(command::TARGET.to_string());
        rustc_args.push(format!(
            "--sysroot={}",
            std_sysroot::sysroot(&toolchain, &target)?.display()
        ));
    }
    let stage = Stage::create(&staged)?;
    let command::Build {
        input,
        output,
        cargo,
        library,
        tested,
        dependencies: dependency_paths,
        declarations,
        manifest,
        std_coverage,
        std_catalogue,
        std_signatures,
        std_raised,
        std_bodies,
        tidy_until,
        tidy_fired,
        label_census,
        prepare_without,
        prepare_fired,
        without_known,
        knowns_found,
        without_recognizers: build_without_recognizers,
        recognizers_found: build_recognizers_found,
        props_replayed,
        without_mutated,
        without_intervals,
        count_every_cell,
        js_reads,
        without_moves,
        intervals_by_effects,
        shadow,
        std_iterators,
        js_made_all,
        no_thir_hints,
        std_paths_first,
        ..
    } = build;
    // Before anything is lowered: a fact forgotten is one never said, and
    // which of tidy's passes fire recorded from the first body (#1461).
    rust_js_program::js::forget_known(&without_known);
    if tidy_fired.is_some() {
        rust_js_lower::session::record_tidy_fired();
    }
    if label_census.is_some() {
        rust_js_lower::session::record_label_census();
    }
    if no_thir_hints {
        rust_js_lower::session::forget_thir_hints();
    }
    if std_paths_first {
        rust_js_lower::session::ask_std_paths_first();
    }
    let command::Staged { metadata, dep_info, .. } = staged;
    let recorded = cargo.then(|| (manifest.clone(), metadata.clone()));
    let settings = rust_js_program::settings::Settings {
        declarations,
        ..read_settings
    };
    let mut plan = rust_js_emit::output::OutputPlan::new(input, output, manifest);
    plan.metadata = metadata.clone();
    plan.settings = settings;
    plan.std_bodies = std_bodies;
    plan.toolchain = rustc_interface::util::rustc_version_str()
        .unwrap_or("unknown")
        .to_string();
    // What it writes beside its JS where it's asked, each a file its record
    // of the build names as written (ADR 1099), so a compile given again
    // from the tests' cache writes it again (#1526).
    let reports: Vec<PathBuf> = [
        &prepare_fired,
        &knowns_found,
        &build_recognizers_found,
        &props_replayed,
        &tidy_fired,
        &shadow.as_ref().map(|(_, path)| path.clone()),
        &std_catalogue,
        &std_signatures,
        &std_raised,
    ]
    .into_iter()
    .flatten()
    .map(|path| rust_js_program::paths::absolute(path))
    .collect::<Result<_, _>>()?;
    let recording = prepare_fired.is_some();
    plan.prepare = (
        rust_js_program::prepare::Passes::without(&prepare_without, recording),
        prepare_fired,
    );
    let (without_recognizers, recognizers_found) = (build_without_recognizers, build_recognizers_found);
    let callbacks = RustJs {
        dependencies,
        export_library: library || tested,
        program: tested,
        metadata: metadata.is_some(),
        lowered: None,
        std_coverage,
        std_catalogue,
        std_signatures,
        std_raised,
        std_bodies,
        tidy_until,
        std_iterators,
        js_made_all,
        without_recognizers,
        recognizers_found,
        without_mutated,
        without_intervals,
        count_every_cell,
        js_reads,
        without_moves,
        intervals_by_effects,
        shadow,
        cargo,
        panics_abort: false,
        local_js: rust_js_emit::output::LocalJs::new(&plan),
        dep_info: !cargo && dep_info.is_some(),
    };
    Ok(Prepared {
        rustc_args,
        callbacks,
        plan,
        stage,
        recorded,
        dependency_paths,
        dep_info,
        printer_reads,
        reports,
        knowns_found,
        tidy_fired,
        label_census,
        props_replayed,
        cargo,
    })
}

/// What `prepared` publishes once rustc is done, which ended `exit`, and
/// the crate's checks of it: the build's exit.
fn finish_build(prepared: Prepared, exit: ExitCode) -> Result<ExitCode, String> {
    let Prepared {
        rustc_args: _,
        mut callbacks,
        mut plan,
        stage,
        recorded,
        dependency_paths,
        dep_info,
        printer_reads,
        reports,
        knowns_found,
        tidy_fired,
        label_census,
        props_replayed,
        cargo,
    } = prepared;
    if let Some(file) = &props_replayed {
        let replayed: String = rust_js_jsx::resolved::replayed()
            .iter()
            .map(|name| format!("{name}\n"))
            .collect();
        rust_js_emit::publish::publish_file(file, replayed.into_bytes())
            .map_err(|error| format!("{}: {error}", file.display()))?;
    }
    // Once rustc has written the metadata: if it couldn't, nothing is published.
    if let Some((linked, sources)) = callbacks.lowered.take()
        && exit == ExitCode::SUCCESS
    {
        // Of the program's own: not a dependency's artifact, which Cargo
        // tracks by the dependency itself, and a deleted one of which is the
        // tooling's to refuse (#300).
        plan.bound = (callbacks.local_js.read().into_iter())
            .filter(|file| !callbacks.dependencies.inputs.contains(file))
            .collect();
        // What Cargo is told of the build, published with it (ADR 0101).
        plan.extra = match &recorded {
            Some((Some(manifest), Some((_, metadata)))) => cargo::record(manifest, &dependency_paths, metadata)?,
            _ => Vec::new(),
        };
        // Its record of the sources, once the plan knows what else it read.
        if let (Some((Some(_), Some(_))), Some((written, path))) = (&recorded, &dep_info) {
            let written = written.clone();
            plan.dep_info = Some((
                path.clone(),
                Box::new(move |read: &[PathBuf], _: &[PathBuf]| cargo::dep_info(&written, read)),
            ));
        }
        // A file's record of its build (ADR 1099): what it wrote too, and
        // what of it rust-js read itself, its libraries and the manifest a
        // build before wrote, which says what's stale, are what it read,
        // beside what the plan read, its settings among them.
        if let (false, Some((written, path))) = (cargo, &dep_info) {
            let written = written.clone();
            let mut reading: Vec<PathBuf> = callbacks.dependencies.inputs.clone();
            // And the printer's, of its declarations (`printer_reads`).
            reading.extend(printer_reads.clone().unwrap_or_default());
            if let Some(previous) = plan.manifest.as_ref().filter(|path| path.exists()) {
                reading.push(rust_js_program::paths::absolute(previous)?);
            }
            let coverage = callbacks
                .std_coverage
                .as_deref()
                .map(rust_js_program::paths::absolute)
                .transpose()?;
            plan.dep_info = Some((
                path.clone(),
                Box::new(move |read: &[PathBuf], wrote: &[PathBuf]| {
                    let read: Vec<PathBuf> = read.iter().cloned().chain(reading).collect();
                    let wrote: Vec<PathBuf> = wrote.iter().cloned().chain(coverage).chain(reports).collect();
                    rust_js_emit::output::file_dep_info(&written, &wrote, &read)
                }),
            ));
        }
        let planned = plan.plan(linked, sources)?;
        phase_times::mark("prepare and print");
        planned.publish()?;
        phase_times::mark("write");
        // Which facts a reader found, of lowering to printing, a line each,
        // where it's asked (ADR 1127): the driver's to write, as the
        // decisions' counts are, once all that reads a fact has run.
        if let Some(path) = &knowns_found {
            let found: String = rust_js_program::js::known_found()
                .iter()
                .map(|name| format!("{name}\n"))
                .collect();
            rust_js_emit::publish::publish_file(path, found.into_bytes())
                .map_err(|error| format!("can't write the facts found to {}: {error}", path.display()))?;
        }
        // Which of tidy's passes changed a body, and how many (#1461).
        if let Some(path) = &tidy_fired {
            rust_js_emit::publish::publish_file(
                path,
                rust_js_lower::session::tidy_fired(&pipeline::tidy_pass_names()).into_bytes(),
            )
            .map_err(|error| format!("can't write the tidy passes fired to {}: {error}", path.display()))?;
        }
        // Each compiler-made label kept, by its shape (#1461).
        if let Some(path) = &label_census {
            rust_js_emit::publish::publish_file(path, rust_js_lower::session::label_census().into_bytes())
                .map_err(|error| format!("can't write the label census to {}: {error}", path.display()))?;
        }
    }
    drop(stage);
    // Once it's all written, the crate's checks of it. Cargo's build runs
    // rust-js for each crate, so its driver is to run them, once (ADR 0117).
    if exit == ExitCode::SUCCESS && !cargo {
        rust_js_emit::hooks::check(&plan.settings, &plan.written)?;
    }
    phase_times::mark("the crate's checks");
    Ok(exit)
}

/// The phases' times a compile took, appended to the file
/// `RUST_JS_PHASE_TIMES` names, where it names one (#2296).
fn append_phase_times(input: Option<&str>, library: bool) {
    if let Some((path, line)) = phase_times::line(input, library) {
        let appended = (std::fs::OpenOptions::new().create(true).append(true).open(&path))
            .and_then(|mut file| file.write_all(line.as_bytes()));
        if let Err(error) = appended {
            eprintln!(
                "warning: rust-js: can't append the phase times to {}: {error}",
                path.to_string_lossy()
            );
        }
    }
}

/// rustc run with `callbacks`, and once more where the first compile stopped
/// for a replay: the syntax pass's prediction of a component's props, of a
/// glob or a prelude, proved wrong by rustc's names (ADR 0213, amended). A
/// crate whose predictions hold is compiled once. rust-js's, `--rustc`'s and
/// Clippy's, one way.
fn run_resolving_props(args: &[String], callbacks: &mut (impl Callbacks + Send)) -> ExitCode {
    rust_js_jsx::resolved::begin();
    let exit = rustc_driver::catch_with_exit_code(|| rustc_driver::run_compiler(args, callbacks));
    match exit == ExitCode::SUCCESS && rust_js_jsx::resolved::replay() {
        true => rustc_driver::catch_with_exit_code(|| rustc_driver::run_compiler(args, callbacks)),
        false => exit,
    }
}
