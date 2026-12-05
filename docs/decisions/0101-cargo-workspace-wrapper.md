# 0101. Cargo builds a workspace with rust-js as its workspace wrapper

Status: Accepted, amended by [0412](0412-rust-js-build-is-its-own-process.md):
its one host is `rust-js build`; and by [0414](0414-a-library-on-npm-as-rescripts-are.md):
rust-js is Cargo's `RUSTC_WRAPPER`, compiling the app's own crates, each of
Cargo's packages of a path, a crate an npm package has too, as
`RUST_JS_CRATES` names them; and by [0415](0415-a-crate-of-crates-io-in-an-app.md):
a registry's or git's crate is rust-js's to compile where it can, rustc's,
its types alone, where it can't. Extends [0100](0100-separate-crates.md), and replaces
[0085](0085-scalar-library-linkage.md)'s planning of a Cargo graph for
building one.

Case: N ([0262](0262-when-rust-and-js-disagree.md)).

## Context

ADR 0100 compiles each crate on its own, dependencies first, to JS, its
metadata and a manifest. Something must run those compilations in order,
with each crate's flags: its edition, features, `cfg`s and the `--extern`
of each dependency. Cargo already works all of that out, for crates of the
workspace and of crates.io alike, and runs build scripts and procedural
macros on the host.

`tooling/cargo.js` (ADR 0085) reads Cargo's graph and would run rust-js
itself. It refuses registry crates and procedural macros, so `models`,
deriving serde's traits, can't be built with it.

## Decision

rust-js is Cargo's `RUSTC_WORKSPACE_WRAPPER`, as Clippy is:

```
RUSTC_WORKSPACE_WRAPPER=rust-js cargo check --target wasm32-unknown-unknown -p frontend
```

Cargo runs `rust-js <rustc> <flags>` for each member of the workspace, and
`rustc <flags>` for everything else. Running as a wrapper is known by the
first argument, a path whose name is `rustc`:

```
cargo ──► rust-js rustc --crate-name validation --crate-type lib ...
            │
            ├─ a probe (`-`, `-vV`, `--print`), not a library, or not for
            │  wasm32-unknown-unknown ──► rustc, as asked
            │
            └─ a library of the workspace for rust-js's target ──► rust-js,
               into Cargo's <out-dir>, with <hash> Cargo's for this build:
                 libvalidation-<hash>.rmeta                (Cargo's --extern)
                 libvalidation-<hash>.rust-js              (where the manifests are)
                 validation-<hash>.d                       (Cargo's dep-info)
                 rust-js/validation-<build>/lib.js, lib.manifest.json
                   (<build> of no path, as amended below, #2616)
```

- **A crate's JS is beside its metadata, one for each build of it Cargo
  keeps.** Cargo keeps a build for each feature set, profile and target,
  and runs nothing for one it has as done. Written one place for all of
  them, the JS would be the last build's, whichever Cargo then found
  done. A consumer imports a library's JS where it is (ADR 0100).
- **The wrapper is the switch:** Cargo rebuilds what it checked with rustc
  once rust-js is its wrapper, and the other way round.
- **Each is a library, with `--library`,** the package Cargo was asked for
  too. Built as an app, it would be done, and still an app, when a later
  build uses it. Cargo can't be told which it was: it drops what it set for
  rustc itself, `CARGO_PRIMARY_PACKAGE`, from what it tracks.
- **What rustc writes is what Cargo expects:** the metadata where Cargo
  looks for it, and its dep-info. Cargo's `--emit` is replaced by those two.
- **`cargo check`, not `cargo build`:** a build asks rustc for what it links,
  and is refused. And only a build is pipelined: Cargo starts a crate's
  dependents once rustc says its metadata is written, before rust-js would
  publish it with the JS. A check's dependents start when rustc ends.
- **A crate's dependencies are found by the marker beside their metadata:**
  a `.rust-js` file with its manifest's path, then those of the libraries
  it was compiled with. Every manifest in the markers of a crate's
  `--extern`s is a `--dependency`, so a library it uses through another is
  the build that one was compiled with (ADR 0100). A crate without a marker
  is one rustc built, serde say. A manifest in a marker that's gone is
  refused, with `cargo clean` as the remedy: compiled as if it were
  rustc's, its consumer would be wrong.
- **Cargo's record of the sources lists rust-js too:** Cargo rebuilds a
  crate when a file it lists is newer than the build.
- **`rustc -vV` says which rust-js it is too,** `rust-js: 0.0.3, Rust
  1.98.1, ABI 1` after rustc's lines: Cargo hashes what it says into each
  crate's fingerprint and file names, so another rust-js's build is another,
  and both are kept. An installed compiler's file is as old as its package
  says, older than any build, so by the record's dates alone Cargo had the
  crates another rust-js built as done, and the identity check refused them.
  (Amended: found rolling the pilot back from 0.0.3 to 0.0.2.)
- **What Cargo is told is published with the JS,** the marker and the
  dep-info, staged as the metadata is: from one plan, or none of it
  (ADR 0100). Written after, a failure to write them would leave Cargo
  told the build failed, beside the new JS.

A crate's JS is where Cargo's hash for its build says, so
`checkCargo` (`tooling/cargo.js`) runs `cargo check --message-format=json`
and says where. Cargo reports each crate's metadata, built or found done,
and the marker beside it says where its manifest is, which says where its
JS is: the crate root's module, `lib.jsx` when it has JSX. Cargo checks
its own outputs, not rust-js's, so `checkCargo` checks each file a crate's
manifest lists, of a build Cargo has as done too, against the fingerprint
it was published with. One gone or changed is
refused, with `cargo clean -p <package> --target wasm32-unknown-unknown`
as the remedy, not given to an app that imports it.

**The bindings are Cargo dependencies,** `rust-js-react` (its library
`react`) and `rust-js-webapi` (`web`), paths into rust-js or the tooling's
resources for now. They're rustc's crates to check, as `react/build.sh`
checks them: rust-js knows their items by their `#[rust_js::link_name]`s,
not by the crate. Installed under an app's `node_modules`, they're in its
workspace, and so its members, which Cargo runs the wrapper for: the
wrapper gives these two packages, by `CARGO_PKG_NAME`, to rustc, which
is rust-js's `--rustc`, with its tool known, since ADR 0112. Neither
is a workspace of its own, or Cargo would find two roots. The React
release's `cfg`s (ADR 0043) are the build script's, for the release
`RUST_JS_REACT` names, which `checkCargo` sets from its `react`.

**In Vite,** the plugin's `cargo` option runs `checkCargo` for the React the
app has installed, and resolves `rust-js:<package>` to the package's JS.
An edit to a Rust source, `Cargo.toml` or `Cargo.lock` of the workspace,
the one `cargo metadata` says the manifest given is of, a member's too, or
of a source a manifest lists, a module by `#[path]` outside it, is
one `cargo check`: Cargo rebuilds what it changed, and each JS file it
rewrites is Vite's to update, a Fast Refresh. Another set of files, another
build's, is a reload. A package a module Cargo built imports is resolved
as from Vite's root: it's the app's, in its `node_modules`, not the
target directory's.

**The JS is beside the Rust too, as a project commits it** (ADR 0041, and
ReScript's in-source output): after each check, `checkCargo`'s `inSource`
writes each module's JS beside its source, `frontend/src/api.rs`'s as
`frontend/src/api.js`, from the build Cargo has now. A module that isn't
a file of its own, an inline `mod inner { .. }`, is where its file would
be, `src/inner.js` of `src/lib.rs`'s, not in its parent's, which it
would overwrite. If that's another module's, `mod root` of a `[lib] path
= "src/root.rs"`, or another crate's, two crates' `mod helper` of
`sources/alpha.rs` and `sources/beta.rs`, it's an error, before anything's
written, as rust-js's own output refuses `mod lib` of `lib.rs`. An import of
another crate's module is of its copy, `../../models/src/lib.js`: only
the specifiers the compiler found where it names another module's file,
its manifest's `links` of its JS and `type_links` of its declarations, by
its parse of what it printed, and the closing source-map comment, change,
never a string that reads like one. (Amended: they were found by scanning
the text for the imports each module begins with, which missed one after a
`"use client"`, every `export .. from`, and each declaration's.) A
manifest of an older compiler's, without them, is an error that says to
build again. A copy is
written only if it changed, and the copies are published as a build's
output is (ADR 0091): every byte prepared first, then all of it or none.
A ledger beside Cargo's build records what was written beside each
crate's Rust, and how; a copy it records that this build doesn't write
goes, if it's still as written. (Amended: a copy went if its first line
said rust-js wrote it, which also removed a person's edited copy, and a
file rust-js wrote some other way.) `cargo clean` forgets the ledger,
and then nothing in source is taken as this build's. Vite serves the
copies, and without rust-js, builds from them, as it does a committed
`App.jsx`.

## Why

- **Cargo's flags are Cargo's:** features, `cfg`s, editions, renamed
  dependencies and every `--extern` come as Cargo resolves them, without
  rust-js reading `Cargo.toml` or `cargo metadata`.
- **Cargo's cache is the JS's:** what Cargo keeps a build of, its metadata,
  has JS of its own, so a build Cargo has as done has the JS it was.
- **Registry crates, build scripts and procedural macros work as they do
  for Clippy:** rustc builds them. serde's derive runs on the host, and
  serde and serde_json are the metadata rust-js reads (ADR 0077).
- **A workspace wrapper, not `RUSTC_WRAPPER`:** only the workspace's crates
  are rust-js's to compile.

## Alternatives

- **An output directory of the user's (`RUST_JS_OUT`),** a crate's JS in
  `<dir>/<crate>/`: the first version of this ADR. A crate's builds shared
  it, and Cargo, finding one done, ran nothing to write its JS back. Nor
  could Cargo see the directory set once a crate was checked without it.
  Found in review.
- **Planning the graph ourselves (`tooling/cargo.js`, ADR 0085),** then
  running rust-js for each library. It would repeat what Cargo decides
  about features and flags, and it can't build a registry crate or a
  procedural macro without becoming Cargo.
- **`cargo build` with a linker for JS:** Cargo would ask rustc for
  machine code and link it. rust-js writes JS from THIR, not from codegen.
- **Tracking the JS as one of Cargo's outputs:** Cargo sets the dep-info's
  time to when the build began, and a file written during the build, the
  JS, would be newer than that on every run.

## Consequences

- **The proof** (`test/cargo-workspace.test.ts`, and
  `test/cargo-in-source.test.ts` and `test/cargo-react.test.ts` of the JS
  in source and the bindings): ADR 0100's `validation`, `models`
  and `frontend` as a workspace, with serde from crates.io, and a native
  `check` binary calling `frontend::main`. Built with `cargo check`, the
  JS prints what `cargo run -p check` does, and after an edit to
  `validation`, what the edited program does. `models` built alone first
  is a library when `frontend` uses it, and `shell`, which names only
  `frontend`, is told of the rest. An unchanged build rewrites no JS, a
  library whose manifest is gone is refused, and so is `cargo build`.
- **Found in review, each a test:** a feature set, another, and the first
  again, each its own JS; a crate checked by rustc, then with rust-js as
  the wrapper, compiled by it; a marker that can't be written, which
  leaves the previous build's JS; and a library's JS deleted from a build
  Cargo has as done, refused until `cargo clean -p` builds it again. Each rule above has a mutation the tests
  catch.
- **A component using the react crate** is the JS it is outside Cargo, and
  a build for React 18.2 refuses what 19.2 added, then compiles for 19.3,
  then refuses it again. The bindings as the tooling installs them, inside
  the app's workspace, are checked by rustc, the whole workspace too.
  Found in review.
- **In Vite** (`test/vite.test.ts`): an app in `web/` of a workspace of
  `ui` and `models`, given `ui`'s manifest, builds, and in the browser, a
  binding into a package of `web/node_modules` works, an edit to `models` is
  a Fast Refresh that keeps a counter's state; an error is the overlay, and
  gone once it's fixed; a broken crate fails `vite build`; and an edit of
  a module outside the workspace, by `#[path]`, is a Fast Refresh too.
  Found in review: the package, resolved from the target directory, and
  the sibling's edit, outside the member's directory, and the module's,
  outside the workspace, each failed.
- **Found by the proof:** an import took the name of the crate's own
  function, and it was the crate's that was renamed, `main$1`, so JS
  calling `shell.main` found none. A crate's items are now named first,
  and imports around them (`test/crates/pairs/same_name`).
- **The JS is Cargo's, in its target directory:** `cargo clean` removes it
  with the metadata, and a bundler is given the app's path by `checkCargo`,
  which changes with Cargo's hash.
- **A registry crate used at run time is rustc's,** so a call into it is
  refused, as a call into any crate without a manifest is, unless rust-js
  knows it: serde's derives and `serde_json` (ADR 0077). Compiling registry
  crates with rust-js too is a decision of its own.
- **Every workspace library exports what its consumers can reach,** the
  app too (ADR 0100): its JS is a library's.

## Amended by

- [0414](0414-a-library-on-npm-as-rescripts-are.md): rust-js compiles each of Cargo's packages of a path, not only the workspace's members: a crate from npm is one.
- [0374](0374-cargo-the-one-build.md): An app's Rust is built with Cargo, its one way

## Amendment: a crate's JS's directory is named of its build, of no path (2026-12-06, #2616)

A crate's JS was in `rust-js/<name><-C extra-filename>`, Cargo's name of
its build, and a crate that imports it names that directory,
`../sealed-6f5bf3fc023f41fa/lib.js`. Cargo hashes a path dependency
outside the workspace by its directory, so the same files built in two
directories imported their libraries from two names, and the import
aliases, allotted in the specifiers' sorted order, swapped:
`Sealed.domain$(..) + Sealed$1.domain$(..)` in one,
`Sealed$1.domain$(..) + Sealed.domain$(..)` in the other. Not a wrong
answer, but machine-specific output, the last a Cargo build carried after
ADR 1196's brand keys and ADR 0331's `TypeId`s (#2616; the lead's choice,
option B of three).

**A crate's JS is in `rust-js/<name>-<hash>`, the hash of its build of no
path** (`cargo::build_dir`, `build_hash`, FNV-1a of length-prefixed
parts, `stable_hash::parts_hash`): of the crate's identity, a brand's
(ADR 1196, amended); of a path package's directory from Cargo's target
directory; and of the flags Cargo gave rustc, but where its files are,
the source, `--out-dir`, `-L`, and Cargo's own names of the build, `-C
metadata`, `-C extra-filename` and `-C incremental`, and how rustc says
what it says, `--error-format`, `--json`, `--diagnostic-width` and
`--color`, which a terminal's width changes. Each `--extern` is its
library's directory's name, itself of no path, or a crate rustc built
alone, a registry's, its file's name, of Cargo's hash of no path. So
each build of one package Cargo keeps has a directory of its own, as
before (a feature set's `--cfg`, a profile's `-C`, a target's
`--target`, its libraries' builds), and the same files built anywhere
give the same.

- **A path in a flag, `RUSTFLAGS`' among them,** under Cargo's target
  directory or the directory Cargo runs rustc in is named from it,
  `<target>/..`, `<workspace>/..`. That directory is the workspace's root
  for its members; for a path package outside the workspace Cargo runs
  rustc in the package's own, so a `RUSTFLAGS` path into the workspace
  stays whole in that package's hash. **Any other absolute path stays in
  the hash,** `--remap-path-prefix=$HOME=~` among them: two such
  directories are two names, sound, as each is its own build's, only
  less alike across machines.
- **A path package's place, from the target directory,** `../app`, tells
  apart two packages of one name and version at two places that Cargo
  keeps two builds of in one target directory, two checkouts sharing a
  `CARGO_TARGET_DIR`, whose identities and flags are one; the same
  checkout with its target directory inside it, anywhere, names it alike.
  A target directory outside the checkout names its path packages by
  where they are from it: sound, less alike.
- **The import aliases follow,** allotted in the specifiers' order as
  before, which is now the same of every directory.

Held by `test/cargo-workspace.test.ts`' "a brand's key is the same of
every build of rust-js and every directory, and two versions' are two",
whose app's JS is now the same byte for byte in two directories (red
before: its imports and aliases), and "a Cargo build of another feature
set, and back, is each one's JS", whose two feature sets' JS is in two
directories and the first's again in its own; and the unit test
`cargo::tests::a_builds_hash_is_of_no_path`. Mutations
`build-dir-of-cargo-metadata`, `build-dir-of-identity-alone`,
`build-hash-rooted-paths-kept`, `build-hash-extern-by-its-path`,
`build-hash-place-unread` and `build-hash-root-of-a-longer-name`
(`cargo.ts`).

