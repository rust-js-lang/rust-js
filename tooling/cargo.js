// Cargo's builds of rust-js crates (ADR 0101). Cargo owns resolution; this
// adapter does not infer dependencies from source files or run build scripts.
import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { parseManifest } from "./manifest.js";
import { compatCrates, compatNamed, settleCompat } from "./patch.js";
import { commit, fingerprint, removable } from "./publish.js";

/** rust-js's target (ADR 0090), which Cargo checks its crates for: the compiler's `TARGET`. */
export const target = "wasm32-unknown-unknown";

const executed = promisify(execFile);

/** A command's run, as `execFile`'s, watched (`watched`). */
const execute = (command, args, options) => {
  const done = executed(command, args, options);
  return watched(done, done.child, command, args);
};

/** `done`, the end of `child`, a run of `command` with `args`; where it
 * hasn't ended past `RUST_JS_COMMAND_NOTICE_MS`, which the test suite sets
 * (test/setup.ts), a line on stderr saying which command it is, and
 * whether it exited and its `close` hasn't come, or it's still running,
 * the two a test that hangs at its timeout can't tell apart (#2441). The
 * run goes on: a crate's `cargo check` may take longer. Unset, no notice.
 * @template T
 * @param {Promise<T>} done
 * @param {import("node:child_process").ChildProcess} child
 * @param {string} command
 * @param {readonly string[]} args
 * @param {(line: string) => void} [say]
 * @returns {Promise<T>} */
export function watched(done, child, command, args, say = (line) => process.stderr.write(`${line}\n`), env = process.env) {
  const ms = Number(env.RUST_JS_COMMAND_NOTICE_MS);
  if (!(ms > 0)) return done;
  const timer = setTimeout(() => {
    const ended = child.exitCode ?? child.signalCode;
    say(`rust-js: \`${[command, ...args].join(" ")}\` (pid ${child.pid}) unfinished after ${ms} ms: ${ended === null ? "still running" : `it exited (${ended}) and its \`close\` hasn't come`}`);
  }, ms);
  timer.unref?.();
  return done.finally(() => clearTimeout(timer));
}

/** A line `watched` says, and only one: a test that holds a run's stderr
 * to nothing but its notices reads them by this, as a slow command isn't
 * a failure (#2739). */
export const commandNotice = /^rust-js: `.*` \(pid \d+\) unfinished after \d+ ms: (?:still running|it exited \(\w+\) and its `close` hasn't come)$/;

/** How `child` ended, `{ code, signal }`, once it has: at its `exit`, or,
 * where that never comes, once its exit code or signal is known. Bun's
 * `node:child_process` sets a child's `exitCode` and, now and then under
 * load, never emits its `exit`: 7 of 192 builder runs of a script that
 * echoes a line, 48 at once, and a push's check waited its 120 s on it
 * (#2639). Node's always emits it, at once.
 * @param {import("node:child_process").ChildProcess} child
 * @param {number} [every] how often, in ms, its code is asked
 * @returns {Promise<{ code: number | null, signal: NodeJS.Signals | null }>} */
export function exitOf(child, every = 100) {
  return new Promise((resolve) => {
    const ended = () => {
      if (child.exitCode === null && child.signalCode === null) return false;
      clearInterval(asked);
      resolve({ code: child.exitCode, signal: child.signalCode });
      return true;
    };
    const asked = setInterval(ended, every);
    child.once("exit", (code, signal) => {
      clearInterval(asked);
      resolve({ code, signal });
    });
    // One that never ran has no end to wait for: its `error` says so.
    child.once("error", () => clearInterval(asked));
  });
}

/** What a Cargo command that failed said: its stderr; where it said
 * nothing, how it ended, a signal or an error spawning it, `spawn cargo
 * EAGAIN` under load, which its stderr never has (test/manifest.test.ts's
 * "cargo metadata failed:" with nothing after it). The one form of each
 * Cargo failure's words.
 * @param {any} error
 * @returns {string} */
export function cargoSaid(error) {
  if (error.stderr) return error.stderr;
  const ended = error.signal ? `killed by ${error.signal}` : typeof error.code === "number" ? `exit ${error.code}` : "";
  return [error.message, ended].filter(Boolean).join(", ");
}

/** Cargo's environment of a check through rust-js: rust-js as the wrapper
 * of every crate, compiling those `crates` names, the app's own, and
 * rustc's shim, the React the react crate is built for, the apps,
 * `RUST_JS_APPS`, the programs, those no crate of the workspace uses (ADR 0360), and
 * where `@rust-js/typescript` is, `@rust-js/build`'s own, which prints each
 * module's `.d.ts` (ADRs 0207, 0412).
 * @param {string} compiler
 * @param {string | undefined} react
 * @param {{ apps: string[], crates: string[], dependencies?: { dir: string }[] }} build
 * @param {{ tests?: boolean }} [options] `rust-js test`'s build: each app
 * writes a contract too, `RUST_JS_TEST_BUILD`, its integration tests'
 * (ADR 1076, amended). And which Prettier lays out the JS of the crates
 * rust-js compiles, `RUST_JS_LAYOUT`, asked of the compiler once a build,
 * which each of those crates names in its dep-info (ADR 1003, amended;
 * #892). And how rustc names rust-js's own crates' files, `RUST_JS_COMPAT`
 * (`compatNamed`), on every machine the same (#2438).
 * And which rust-js builds them, `RUST_JS_BUILD`, asked so, which
 * each crate built for the target names in its dep-info, so Cargo's `rustc
 * -vV`, and every crate's `-C metadata`, are the same of every rust-js
 * (#2473).
 * @returns {NodeJS.ProcessEnv} */
export function cargoEnv(compiler, react, { apps, crates, dependencies = [] }, { tests = false } = {}) {
  const env = {
    ...process.env,
    RUSTC_WRAPPER: resolve(compiler),
    RUSTC: rustcShim(resolve(compiler)),
    RUST_JS_APPS: JSON.stringify(apps),
    RUST_JS_CRATES: JSON.stringify(crates),
    RUST_JS_DEPENDENCIES: JSON.stringify(dependencies.map(({ dir }) => dir)),
    RUST_JS_TYPESCRIPT: createRequire(import.meta.url).resolve("@rust-js/typescript"),
    RUST_JS_COMPAT: compatNamed(),
  };
  env.RUST_JS_LAYOUT = layoutIdentity(compiler, env);
  env.RUST_JS_BUILD = buildIdentity(compiler, env);
  if (react) env.RUST_JS_REACT = react;
  else delete env.RUST_JS_REACT;
  if (tests) env.RUST_JS_TEST_BUILD = "1";
  else delete env.RUST_JS_TEST_BUILD;
  return env;
}

/** What a check builds: the apps, the programs, each of the workspace's
 * packages that no crate of it uses, as Cargo's metadata resolves the
 * workspace, by its directory: which packages Cargo is asked for is no part
 * of it, so a crate's JS is the same whichever are built, and Cargo has a
 * crate one build checked as done for the next (ADR 0360, amended); and the crates
 * rust-js compiles, the app's own, each of Cargo's packages of a path, not a registry's or git's: the workspace's members,
 * a path dependency, and a crate an npm package has, which the patch names
 * (ADR 0414), by its directory. A binding crate, one whose
 * `[package.metadata.rust-js]` says `bindings = true`, is rustc's: what it
 * binds is JS's own, and rust-js reads its metadata (ADR 0024). And the
 * crates of crates.io's or git's, `dependencies`, each by its directory,
 * name and version, which rust-js compiles where it can, its types alone
 * where it can't (ADR 0415). And the workspace's members, by name. Of the
 * features the build is asked for, `features` and `noDefaultFeatures`, as
 * its graph is: a dependency a feature brings in, getrandom's `wasm_js`
 * `wasm-bindgen`, is the patch's too (ADR 1112).
 * @param {{ manifestPath: string, toolchain?: string, offline?: boolean, features?: string[], noDefaultFeatures?: boolean }} options
 * @returns {Promise<{ apps: string[], crates: string[], dependencies: { dir: string, name: string, version: string }[], members: string[], own?: string }>} */
export async function cargoBuild({ manifestPath, toolchain, offline = false, features = [], noDefaultFeatures = false }) {
  const manifest = resolve(manifestPath);
  // The graph rust-js's target builds: a dependency of another platform's,
  // chrono's `cfg(unix)` iana-time-zone, is none of it (#1121).
  const args = [...(toolchain ? [`+${toolchain}`] : []), "metadata", "--format-version=1", "--filter-platform", target, "--manifest-path", manifest, ...(offline ? ["--offline"] : [])];
  if (features.length) args.push("--features", features.join(","));
  if (noDefaultFeatures) args.push("--no-default-features");
  const read = async () => {
    const { stdout } = await execute("cargo", args, { cwd: dirname(manifest), maxBuffer: 64 * 1024 * 1024 }).catch((error) => {
      throw new Error(`cargo metadata failed:\n${cargoSaid(error)}`);
    });
    return JSON.parse(stdout);
  };
  // rust-js's own wasm-bindgen, js-sys and web-sys where the graph has one,
  // crates.io's or rust-js's, and no patch of them where it has none: read
  // again where the patch changed (ADR 1112).
  const compat = compatCrates();
  let metadata = await read();
  const settled = settleCompat(dirname(manifest), metadata.workspace_root, metadata.packages.map((pkg) => pkg.name), compatDependents(metadata, compat));
  // A lock of crates.io's of another release, a crate's own packed one,
  // holds against the patch: each moved onto rust-js's, as Cargo's
  // warning says to (#1121). Whether or not the patch changed: one an
  // earlier build wrote still holds against a lock put back since, as the
  // Crater puts a crate's own back for each build, itertools' of
  // wasm-bindgen 0.2.92, and Cargo would build crates.io's (#1420).
  const locked = settled.patched.filter((name) => metadata.packages.some((pkg) => pkg.name === name && pkg.source !== null));
  if (settled.changed || locked.length > 0) {
    if (locked.length > 0) {
      const update = [...(toolchain ? [`+${toolchain}`] : []), "update", ...locked.flatMap((name) => ["-p", name]), "--manifest-path", manifest, ...(offline ? ["--offline"] : [])];
      await execute("cargo", update, { cwd: dirname(manifest) }).catch((error) => {
        throw new Error(`cargo update of rust-js's own ${locked.join(", ")} failed:\n${cargoSaid(error)}`);
      });
    }
    metadata = await read();
  }
  const { packages, resolve: graph, workspace_members: members } = metadata;
  compatRefused(packages, graph, compat, settled.patched);
  // A crate another of the workspace uses is a library whichever package
  // is built: its JS, written once beside its Rust, is the same built alone
  // as through the crate that uses it (ADR 0360, amended).
  const used = new Set((graph?.nodes ?? []).flatMap((node) => node.deps.map((dep) => dep.pkg)));
  const apps = packages
    .filter((pkg) => members.includes(pkg.id) && !used.has(pkg.id))
    .map((pkg) => realpathSync(dirname(pkg.manifest_path)))
    .sort();
  const compiled = packages.filter((pkg) => pkg.metadata?.["rust-js"]?.bindings !== true);
  // rust-js's own wasm-bindgen family is a dependency's, compiled as one
  // and its JS vendored as one's, though Cargo has it of a path (ADR 1112).
  const own = (pkg) => pkg.source === null && !(compat.get(pkg.name)?.dir && realpathSync(dirname(pkg.manifest_path)) === realpathSync(compat.get(pkg.name).dir));
  const crates = compiled
    .filter(own)
    .map((pkg) => realpathSync(dirname(pkg.manifest_path)))
    .sort();
  const dependencies = compiled
    .filter((pkg) => !own(pkg))
    .map((pkg) => ({ dir: realpathSync(dirname(pkg.manifest_path)), name: pkg.name, version: pkg.version }))
    .sort((a, b) => a.dir.localeCompare(b.dir));
  const names = packages.filter((pkg) => members.includes(pkg.id)).map((pkg) => pkg.name).sort();
  return { apps, crates, dependencies, members: names, own: ownPackage(packages, manifest), targetDirectory: metadata.target_directory };
}

/** The file a target keeps of what a build wrote in source (`checkCargo`'s
 * ledger), the app's, whichever compiler wrote it. */
export const ledgerName = "rust-js-in-source.json";

/** The ledger of Cargo's builds for rust-js's target in `targetDirectory`,
 * its profile directory's, where `check` and `--profile test` put what they
 * make: not beside a crate's metadata, which Cargo 1.100's build directory
 * keeps in a directory of each build step's (ADR 0109, amended). The one
 * place the profile directory's path is made. */
export function ledgerOf(targetDirectory) {
  return join(targetDirectory, target, "debug", ledgerName);
}

/**
 * The crates of Cargo's graph that use one of rust-js's own wasm-bindgen,
 * js-sys or web-sys, or crates.io's of their names, but aren't one of
 * those: each's name and version (ADR 1112, #1129). Of the crates reached
 * from the workspace's members past none of those, whose own dependencies,
 * crates.io's wasm-bindgen-test's wasm-bindgen-futures say, the patch
 * replaces with rust-js's.
 * @param {any} metadata Cargo's
 * @param {Map<string, unknown>} compat
 * @returns {{ name: string, version: string }[]}
 */
function compatDependents(metadata, compat) {
  const byId = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const nodes = new Map((metadata.resolve?.nodes ?? []).map((node) => [node.id, node]));
  const reached = new Set();
  const queue = [...metadata.workspace_members];
  while (queue.length > 0) {
    const id = queue.shift();
    if (reached.has(id) || compat.has(byId.get(id)?.name)) continue;
    reached.add(id);
    queue.push(...(nodes.get(id)?.deps ?? []).map((dep) => dep.pkg));
  }
  return [...reached]
    .map((id) => ({ pkg: byId.get(id), deps: (nodes.get(id)?.deps ?? []).map((dep) => byId.get(dep.pkg)) }))
    .filter(({ pkg, deps }) => pkg && deps.some((dep) => dep && compat.has(dep.name)))
    .map(({ pkg }) => ({ name: pkg.name, version: pkg.version }));
}

/**
 * Whether the crate of `manifest`, its Cargo.toml, is as Cargo packaged it,
 * a dependency's source, not one an app writes: `cargo package` writes the
 * manifest it was given beside its own as `Cargo.toml.orig`, so each crate
 * of crates.io's has one, unpacked, vendored, a `[patch]`'s copy, or the
 * Crater's; no source an app writes does (ADR 1112). The one answer.
 * @param {string | undefined} manifest
 */
export function packaged(manifest) {
  return manifest !== undefined && existsSync(join(dirname(manifest), "Cargo.toml.orig"));
}

/**
 * Throws where rust-js's own wasm-bindgen, js-sys or web-sys can't be what
 * Cargo's graph has (ADR 1112): a crate the app writes, of a path and not
 * as Cargo packaged it (`packaged`), that depends on one, as an app binds
 * JS by the js and webapi crates, the one way; or, where the patch names
 * rust-js's, `patched`, crates.io's, which a dependency asks for at a
 * version rust-js's isn't, `=0.2.100`, and rust-js can't compile.
 * @param {any[]} packages Cargo's metadata's
 * @param {any} graph its `resolve`
 * @param {Map<string, { dir: string, version: string, uses: string[] }>} compat
 * @param {string[]} patched
 */
export function compatRefused(packages, graph, compat, patched) {
  const byId = new Map(packages.map((pkg) => [pkg.id, pkg]));
  for (const node of graph?.nodes ?? []) {
    const pkg = byId.get(node.id);
    if (!pkg || compat.has(pkg.name)) continue;
    for (const dep of node.deps) {
      const used = byId.get(dep.pkg);
      if (!used || !compat.has(used.name)) continue;
      if (pkg.source === null && pkg.metadata?.["rust-js"]?.bindings !== true && !packaged(pkg.manifest_path)) {
        throw new Error(
          `rust-js: ${pkg.name} depends on ${used.name}, which rust-js gives an app's dependencies alone, in place of crates.io's: an app's own Rust binds JS with the js and webapi crates (docs/guide/interop/bindings.md)`,
        );
      }
      const asked = pkg.dependencies.find((d) => d.name === used.name)?.req ?? used.version;
      // An exact pin of another release than rust-js's; a `^` that takes it
      // is moved onto it with the lock (`cargoBuild`).
      if (used.source !== null && patched.includes(used.name) && asked.startsWith("=") && asked.slice(1).trim() !== compat.get(used.name)?.version) {
        throw new Error(
          `rust-js: ${pkg.name} ${pkg.version} asks for ${used.name} ${asked}, and rust-js's own ${used.name}, which a dependency uses in place of crates.io's, is ${compat.get(used.name)?.version}, so Cargo takes crates.io's, which rust-js can't compile: use a release of ${pkg.name} that takes ${used.name} ${compat.get(used.name)?.version}`,
        );
      }
    }
  }
}

/**
 * The check an editor runs, rust-analyzer's `check.overrideCommand` (ADR
 * 0222): the app's `cargo check`, as its build's, through rust-js, which
 * reads inside JSX as a plain rustc doesn't, Cargo's JSON messages printed as
 * they come. In a target directory of its own, `targetDir`, it neither waits
 * for the dev server's check nor makes it check again.
 *
 * Of `packageNames`, or Cargo's default, the manifest's: a full-stack
 * workspace's client, whose other members [`nativeCheck`] checks (ADR 1094).
 *
 * With `lints`, it's `rust-js clippy`'s (ADR 0888): each crate of the app's
 * own linted by clippy's lints, with those flags, `["-D", "warnings"]`, as
 * rust-js reads it, and none compiled; what Cargo says printed as Cargo
 * prints it.
 * @param {{ manifestPath: string, toolchain: string, compiler: string, react?: string, targetDir: string, packageNames?: string[], lints?: string[] }} options
 * @returns {Promise<number>} Cargo's exit code
 */
export async function lintCheck({ manifestPath, toolchain, compiler, react, targetDir, packageNames = [], lints }) {
  if (!exactToolchain(toolchain)) throw new Error("Cargo builds require an exact toolchain pin");
  const manifest = resolve(manifestPath);
  const linted = [...packageNames.flatMap((name) => ["--package", name]), ...(lints ? [] : ["--message-format=json"])];
  const args = [`+${toolchain}`, "check", ...linted, "--target", target, "--manifest-path", manifest];
  const env = { ...cargoEnv(compiler, react, await cargoBuild({ manifestPath: manifest, toolchain })), CARGO_TARGET_DIR: targetDir };
  if (lints) env.RUST_JS_CLIPPY = JSON.stringify(lints);
  else delete env.RUST_JS_CLIPPY;
  return new Promise((done, failed) => {
    spawn("cargo", args, { cwd: dirname(manifest), env, stdio: ["ignore", "inherit", "inherit"] })
      .on("error", failed)
      .on("close", (code) => done(code ?? 1));
  });
}

/**
 * The rest of an editor's check of a full-stack workspace (ADR 1094): each
 * member but `except`, the packages rust-js checks, native Rust, by a plain
 * `cargo check` of every target, as rust-analyzer's own check is, Cargo's
 * JSON messages printed as they come. Its toolchain and target directory are
 * the workspace's own, as a `cargo check` there has them.
 * @param {{ manifestPath: string, except: string[] }} options
 * @returns {Promise<number>} Cargo's exit code, 0 where no member is left
 */
export async function nativeCheck({ manifestPath, except }) {
  const manifest = resolve(manifestPath);
  const { members } = await cargoBuild({ manifestPath: manifest });
  const native = members.filter((name) => !except.includes(name));
  if (native.length === 0) return 0;
  const args = ["check", ...native.flatMap((name) => ["--package", name]), "--all-targets", "--message-format=json", "--manifest-path", manifest];
  return new Promise((done, failed) => {
    spawn("cargo", args, { cwd: dirname(manifest), stdio: ["ignore", "inherit", "inherit"] })
      .on("error", failed)
      .on("close", (code) => done(code ?? 1));
  });
}

/** Which Prettier lays out the JS of the crates `env` lists, as `compiler`
 * says, `rust-js --layout-identity`: a hash, or `""` where none has one.
 * Cargo's `-vV` line named it, each `-vV` a Node session, four a build, and
 * every crate of a build, a binding crate's too, another in each app (ADR
 * 1003, amended; #892). Now each crate rust-js compiles names it, as an
 * `env!`'s variable, and a change rebuilds those alone.
 * @param {string} compiler
 * @param {NodeJS.ProcessEnv} env
 * @returns {string} */
export function layoutIdentity(compiler, env) {
  const asked = spawnSync(resolve(compiler), ["--layout-identity"], { env, encoding: "utf8" });
  if (asked.status !== 0) {
    throw new Error(`rust-js can't say which Prettier lays out the app's JS:\n${(asked.stderr || String(asked.error ?? "")).trim()}`);
  }
  return asked.stdout.trim();
}

/** Which rust-js `compiler` is, in `env`, whose `RUST_JS_TYPESCRIPT` names
 * its declarations printer, as `rust-js --build-identity` says: what each
 * crate it builds for the target names in its dep-info, `RUST_JS_BUILD`,
 * which the wrapper refuses a build without (ADR 1003, amended; #2473).
 * @param {string} compiler
 * @param {NodeJS.ProcessEnv} env
 * @returns {string} */
export function buildIdentity(compiler, env) {
  const asked = spawnSync(resolve(compiler), ["--build-identity"], { env, encoding: "utf8" });
  if (asked.status !== 0) {
    throw new Error(`rust-js can't say which build it is:\n${(asked.stderr || String(asked.error ?? "")).trim()}`);
  }
  return asked.stdout.trim();
}

/** Cargo's rustc, for every crate it compiles: rust-js's `--rustc`, rustc
 * with rust-js's tool known (ADR 0112). The binding crates need it, which
 * the wrapper gives to rustc, and a plain rustc doesn't know the tool. The
 * same pinned rustc, for the rest. */
export function rustcShim(compiler) {
  const dir = join(tmpdir(), "rust-js", createHash("sha256").update(compiler).digest("hex").slice(0, 16));
  const shim = join(dir, "rustc");
  mkdirSync(dir, { recursive: true });
  // Written whole, then moved into place: every build with this compiler
  // shares the shim, and one rewriting it in place while another's Cargo
  // runs it fails both, Linux's ETXTBSY. A Cargo running it keeps the file
  // it opened; the next one runs the new.
  const writing = `${shim}.${process.pid}`;
  writeFileSync(writing, `#!/bin/sh\nexec ${JSON.stringify(compiler)} --rustc "$@"\n`, { mode: 0o755 });
  renameSync(writing, shim);
  return shim;
}

/** One exact toolchain: a release, `1.99.0`, or a dated nightly (ADR 0109). */
const exactToolchain = toolchain => /^(\d+\.\d+\.\d+|nightly-\d{4}-\d{2}-\d{2})$/.test(toolchain ?? "");

/**
 * `cargo check` of a workspace for rust-js's target, with rust-js as Cargo's
 * workspace wrapper (ADR 0101), and where each crate rust-js compiled has its
 * JS: beside the metadata Cargo keeps for that build of it, so a feature set
 * built before is the JS it was. Cargo reports each crate it built or found
 * fresh; the `.rust-js` beside its metadata says where its manifest is.
 * `packageNames` are the packages Cargo is asked for, `-p` each, all at
 * once: none is Cargo's default, the manifest's own package, or each member
 * of a workspace's root without one. `js` is the package's built, where one
 * is: the one named, or the manifest's own. `react` is the
 * React release the react crate is checked for (ADR 0043), or its latest.
 * With `inSource`, each module's JS is written beside its Rust too, as a
 * project commits it (`writeInSource`), and `js` and `crates` are those;
 * `routes` are directories where a file is a route, which get no
 * declarations. With `check` too, nothing is written: a JS or `.d.ts`
 * file beside the Rust that isn't what it compiles to is an error, which
 * names each (ADR 0412).
 * `targetDir` is where Cargo builds, its own `target/` without one.
 * @param {{ manifestPath: string, toolchain: string, compiler: string, packageNames?: string[], packageIds?: Map<string, string>, features?: string[], noDefaultFeatures?: boolean, offline?: boolean, react?: string, inSource?: boolean, check?: boolean, routes?: string[], targetDir?: string }} options
 * `crates` is every crate it built, two releases of one name each its
 * own (#1799): its name, its root module's JS, its manifest's file, the
 * manifest, validated, as the compiler wrote it, `contract`, and its
 * modules' JS, where it's served from, `files`.
 * `warnings` are what rust-js says of a build that succeeds, past rustc's
 * diagnostics, each a line.
 * @returns {Promise<{ js?: string, crates: { crate: string, js?: string, manifest: string, contract: any, files: string[] }[], warnings: string[] }>}
 */
export async function checkCargo({ manifestPath, toolchain, compiler, packageNames = [], packageIds = new Map(), features = [], noDefaultFeatures = false, offline = false, react, inSource = false, check = false, routes = [], packages = [], targetDir, tests = false, integrationTests = [] }) {
  if (!exactToolchain(toolchain)) throw new Error("Cargo builds require an exact toolchain pin");
  const manifest = resolve(manifestPath);
  const args = [`+${toolchain}`, "check", "--message-format=json", "--target", target, "--manifest-path", manifest];
  // Its library's `#[test]`s and its integration tests', `rust-js test`'s
  // (ADRs 0916, 1076): rustc's `--test`, which the wrapper gives rust-js's.
  if (tests) args.push("--profile", "test", "--lib", ...integrationTests.flatMap((name) => ["--test", name]));
  // Each by its ID where it's known (`cargoWorkspace`'s `ids`): its name
  // alone is ambiguous where the lock has another of it.
  for (const name of packageNames) args.push("-p", packageIds.get(name) ?? name);
  if (features.length) args.push("--features", features.join(","));
  if (noDefaultFeatures) args.push("--no-default-features");
  if (offline) args.push("--offline");
  const build = await cargoBuild({ manifestPath: manifest, toolchain, offline, features, noDefaultFeatures });
  // Of a test build, each package's library is what `rust-js build` makes
  // of it, so its tests run the JS it ships: its integration tests use it
  // as a crate of their own, held to what it decided (ADR 1076, amended).
  const env = { ...cargoEnv(compiler, react, build, { tests }), ...(targetDir ? { CARGO_TARGET_DIR: targetDir } : {}) };
  const { stdout, stderr } = await execute("cargo", args, { cwd: dirname(manifest), env, maxBuffer: 64 * 1024 * 1024 }).catch((error) => {
    const messages = String(error.stdout ?? "").split("\n").filter(Boolean).map(line => JSON.parse(line));
    // A package's crate is quiet: what it warns of is its author's, which
    // the app can't act on, as ReScript has a dependency's (ADR 0414).
    const quiet = (m) => m.message.level === "warning" && packageOf(packages, realpathSync(m.manifest_path));
    const rendered = messages.filter(m => m.reason === "compiler-message" && !quiet(m)).map(m => m.message.rendered).join("");
    throw new Error(`cargo check failed:\n${rendered}${rendered && !error.stderr ? "" : cargoSaid(error)}`);
  });
  // Every crate it built, two of one name too, two releases of cfg-if,
  // each a library of its own (#1130), never one of a name for both
  // (#1799): its name, its root module's JS and its manifest's file.
  const crates = [];
  const ledger = ledgerOf(targetDir ?? build.targetDirectory);
  let js;
  // The packages asked for that rust-js compiled, by their names.
  const compiled = new Set();
  // Of a test build, each test target's test files, and their runner.
  const testRuns = [];
  for (const line of stdout.split("\n").filter(Boolean)) {
    const message = JSON.parse(line);
    if (message.reason !== "compiler-artifact") continue;
    const metadata = message.filenames.find(file => file.endsWith(".rmeta"));
    const marker = metadata?.replace(/\.rmeta$/, ".rust-js");
    if (!marker || !existsSync(marker)) continue;
    // Its own manifest, then those of the libraries it was compiled with.
    const library = readFileSync(marker, "utf8").split("\n")[0];
    const built = existsSync(library) ? parseManifest(readFileSync(library, "utf8")) : { artifacts: [{ file: library }] };
    // What it published, as it published it, for a build Cargo has as done
    // too: Cargo checks its own outputs, not rust-js's.
    const changed = built.artifacts.find(({ file, hash }) => !existsSync(file) || fingerprint(readFileSync(file)) !== hash);
    if (changed) {
      const name = packageNameOf(message.package_id);
      throw new Error(`${changed.file} isn't what rust-js wrote for Cargo's build of ${name}, which has it as done: `
        + `\`cargo clean -p ${name} --target ${target}\` to build it again`);
    }
    // The crate root's module: `lib.jsx` when it has JSX (ADR 0075); none
    // for a root of `mod`s alone, an app's list of its files (ADR 0382).
    crates.push({ crate: message.target.name, js: built.modules.find(module => module.module.length === 0)?.file, manifest: library });
    const name = packageNameOf(message.package_id);
    const ours = packageNames.length ? packageNames.includes(name) : message.manifest_path === manifest;
    // Of a test build, each of the package's test targets, its library's
    // and each integration test's: its test files and their runner, as its
    // manifest says (ADR 1076).
    if (ours && tests === Boolean(message.profile?.test)) {
      compiled.add(name);
      if (tests) {
        if (built.tests) testRuns.push(built.tests);
      } else js = crates.at(-1).js;
    }
  }
  // Each package asked for, or the manifest's own, where it has one: a
  // workspace's root without one asks for its members, whichever have JS.
  const asked = packageNames.length ? packageNames : build.own ? [build.own] : [];
  const missing = asked.find((name) => !compiled.has(name));
  if (missing) throw new Error(`rust-js compiled no ${tests ? "tests" : "library"} of ${packageNames.length ? missing : manifest}`);
  if (asked.length !== 1) js = undefined;
  // What rust-js says of a build that succeeds, past rustc's diagnostics,
  // which Cargo passes on as it is: the app's Prettier's layout not taken,
  // and why (ADR 0381, amended).
  const warnings = String(stderr ?? "").split("\n").filter((line) => line.startsWith("warning: rust-js:"));
  if (tests) return { tests: testRuns, crates, warnings };
  // Each with its crate's name, as Cargo has it: the app's manifest, a
  // program's, has no library to say it (ADR 0360).
  const manifests = crates.map(({ crate, manifest }) => ({ crate, ...parseManifest(readFileSync(manifest, "utf8")) }));
  // Each crate's manifest, and its modules' JS, where it's served from:
  // none of one of types alone (ADR 1005).
  const served = (where) => crates.map((entry, at) => ({
    ...entry,
    js: entry.js && where(entry.js),
    contract: manifests[at],
    files: manifests[at].modules.filter((module) => !module.types_only).map((module) => where(module.file)),
  }));
  if (!inSource) return { js, crates: served((file) => file), warnings };
  // A crate of crates.io's JS is the app's, where its Cargo.toml is (ADR 0415).
  const vendored = build.dependencies.map((dependency) => ({ ...dependency, to: join(dirname(manifest), "rust-js", "crates", `${dependency.name}-${dependency.version}`) }));
  const moved = writeInSource(manifests, ledger, routes, { check, packages, vendored });
  return { js: moved.get(js), crates: served((file) => moved.get(file)), warnings };
}

/**
 * Each module's JS, and its map, beside its Rust, as ReScript writes it in
 * source and a project commits it (ADRs 0041, 0273), where the compiler
 * says, its manifest's `in_source`: `src/api.rs`'s is `src/api.js`, or
 * `.jsx`, and an inline `mod inner { .. }`'s is where its file would be.
 * It's an error if that's another module's, before anything's written. An import of another crate's module is of its
 * copy, where it is; any other stays as written. A file is written only if
 * it changed. What's written is published as a build's output is (ADR
 * 0091): every byte prepared first, then all of it or none. `ledger` records
 * what was written beside each crate's Rust, and how; a file it records
 * that this build doesn't write goes, if it's still as written: an edited
 * one is a person's, and one rust-js wrote some other way isn't this
 * build's. Where each JS went.
 * @param {{ crate?: string, input: string, output?: string, library?: { name: string }, modules: { file: string, map?: string, types?: string, types_only?: boolean, source: string, module: string[], in_source?: string, links?: { start: number, end: number, file: string }[], type_links?: { start: number, end: number, file: string }[] }[] }[]} manifests
 * @param {string} ledger
 * @param {string[]} [routes] directories where each file is a route,
 * Next.js's `pages/`: a module's there gets no declarations, which
 * Turbopack would take as a route of its own (ADR 0276).
 * @param {{ check?: boolean, packages?: { name: string, dir: string }[], vendored?: { dir: string, to: string }[] }} [options] `packages`,
 * the npm packages whose crates the build compiles, as the patch has them:
 * what's in one is the package's (ADR 0414), imported by its name, replaced
 * and never written through, as a store may share it, and not the app's to
 * check. `vendored`, the crates of crates.io's or git's it compiles: each
 * one's JS is where `to` says, in the app, its Rust being Cargo's, not the
 * app's to write beside (ADR 0415).
 * @returns {Map<string, string>}
 */
export function writeInSource(manifests, ledger, routes = [], { check = false, packages = [], vendored = [] } = {}) {
  const routed = (file) => routes.some((dir) => !relative(resolve(dir), file).startsWith(".."));
  const moved = new Map();
  // `mod root { .. }` of a `[lib] path = "src/root.rs"` is where the root
  // is, and two crates' inline `mod helper` of `sources/alpha.rs` and
  // `sources/beta.rs` are in one place: none is written over another, as
  // rust-js's own output refuses `mod lib` of `lib.rs`.
  const byDestination = new Map();
  const named = ({ crate, module }, other) => {
    const own = module.length === 0 ? "the crate root" : `module \`${module.join("::")}\``;
    if (crate === other.crate) return own;
    return `crate \`${crate}\`'s ${module.length === 0 ? "root" : own}`;
  };
  for (const { crate, library, modules } of manifests) {
    for (const { file, in_source, links } of modules) {
      // A manifest of an older compiler's says neither where its JS goes nor
      // where it names another's, and Cargo has its build as done.
      if (in_source == null || links === undefined) {
        throw new Error(`${file} was built by an older rust-js, whose manifest doesn't say where its JS goes in source: `
          + `\`cargo clean --target ${target}\` to build it again`);
      }
      const crate = vendored.find(({ dir }) => in_source.startsWith(dir + sep));
      moved.set(file, crate ? join(crate.to, relative(crate.dir, in_source)) : in_source);
    }
    for (const { file, module } of [...modules].sort((a, b) => a.module.length - b.module.length)) {
      const to = moved.get(file);
      const here = { crate: library?.name ?? crate, module };
      // By its case-folded path, as rust-js's own output: `helper.js` and
      // `Helper.js` are one file on macOS and Windows.
      const other = byDestination.get(to.toLowerCase());
      if (other) {
        const where = other.to === to ? to : `${other.to} and ${to}, which differ only by case, one file on macOS and Windows`;
        throw new Error(`rust-js can't write the JS in source: ${named(other, here)} and ${named(here, other)} would both be ${where}; rename the module`);
      }
      byDestination.set(to.toLowerCase(), { ...here, to });
    }
  }
  // Every file's bytes, each crate's, before any is written: a read or a
  // map that fails, fails here.
  const writes = new Map();
  // A crate of crates.io's module is written where the app imports it, from
  // its own or such a module the app imports: one no module of the app's
  // reaches, serde_json's crates', which rustc builds, isn't (ADR 0415).
  const all = manifests.flatMap(({ modules }) => modules);
  const vendoredFile = (file) => vendored.some(({ to }) => moved.get(file)?.startsWith(to + sep));
  const reached = new Set();
  const pending = all.filter(({ file }) => !vendoredFile(file));
  while (pending.length) {
    const { links = [], type_links = [] } = /** @type {typeof all[number]} */ (pending.pop());
    for (const { file } of [...links, ...type_links]) {
      if (!vendoredFile(file) || reached.has(file)) continue;
      reached.add(file);
      const module = all.find((m) => m.file === file);
      if (module) pending.push(module);
    }
  }
  const crates = manifests.map(({ input, output, modules }) => {
    const files = [];
    // A file rust-js doesn't write, a binding's JS, is named relative to
    // the root's JS (ADR 0028), which is in the build's directory, and in
    // source beside the root's Rust: there it's that far from the root's
    // Rust, as each module of the crate's directory names it already, and
    // one placed outside it, `#[path = "../client/src/Loader.rs"]`, names
    // it there too (#618). A crate of crates.io's keeps what it names.
    const own = output === undefined || vendored.some(({ dir }) => input.startsWith(dir + sep))
      ? undefined
      : (/** @type {string} */ file) => join(dirname(input), relative(dirname(output), file));
    for (const { file, map, types, types_only, links, type_links } of modules) {
      if (vendoredFile(file) && !reached.has(file)) continue;
      const to = moved.get(file);
      // Of types alone, its `.d.ts` alone (ADR 1005).
      if (!types_only) {
        const js = relinked(readFileSync(file), links, to, { moved, own }, packages).toString("utf8")
          .replace(/\/\/# sourceMappingURL=\S+(\s*)$/, `//# sourceMappingURL=${basename(to)}.map$1`);
        writes.set(to, Buffer.from(js));
        files.push(to);
      }
      // Its declarations, `Tag.d.ts` beside `Tag.jsx` (ADR 0196), naming
      // what they import where it's copied too.
      if (types && existsSync(types) && !routed(to)) {
        const typesTo = to.replace(/\.jsx?$/, ".d.ts");
        writes.set(typesTo, relinked(readFileSync(types), type_links ?? [], typesTo, { moved, own }, packages));
        files.push(typesTo);
      }
      if (!types_only && map && existsSync(map)) {
        const json = JSON.parse(readFileSync(map, "utf8"));
        json.file = basename(to);
        json.sources = (json.sources ?? []).map((path) => relative(dirname(to), resolve(dirname(map), path)));
        writes.set(`${to}.map`, Buffer.from(JSON.stringify(json)));
        files.push(`${to}.map`);
      }
    }
    // The app's crates of crates.io's are one, `rust-js/crates/`: one no
    // longer built, another version's, is what goes (ADR 0415).
    const crate = vendored.find(({ dir }) => input.startsWith(dir + sep));
    return { root: crate ? dirname(crate.to) : dirname(input), files };
  });
  // What this build wrote before beside each of its crates' Rust, by the
  // ledger, that it doesn't now: gone, if no one has changed it since.
  const recorded = existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : { version: 1, crates: {} };
  const reads = manifests.flatMap((manifest) => [manifest.input, ...(manifest.sources ?? [])].filter(Boolean));
  const roots = [...new Set(crates.map(({ root }) => root))];
  const stale = removable(roots.flatMap((root) => recorded.crates[root] ?? []), [...writes.keys(), ...reads]);
  for (const root of roots) {
    const files = crates.filter((crate) => crate.root === root).flatMap((crate) => crate.files);
    recorded.crates[root] = files.map((file) => ({ file, hash: fingerprint(writes.get(file)) }));
  }
  // Checked, not written: each committed file that isn't what it compiles
  // to, or that's missing. A map, which a project doesn't commit, isn't, nor
  // a package's, which isn't the app's.
  if (check) {
    const outdated = [...writes].filter(([file, bytes]) => !file.endsWith(".map") && !packageOf(packages, file)
      && !(existsSync(file) && readFileSync(file).equals(Buffer.from(bytes))));
    if (outdated.length) {
      const files = outdated.map(([file]) => `  ${relative(process.cwd(), file)}`).join("\n");
      throw new Error(`rust-js: the JS beside the Rust isn't what it compiles to; run \`rust-js build\`:\n${files}`);
    }
    return moved;
  }
  writes.set(ledger, Buffer.from(JSON.stringify(recorded, null, 2) + "\n"));
  commit(writes, stale, ledger, (file) => !packageOf(packages, file));
  // A crate of crates.io's another version's, or gone, leaves no directory
  // behind, as its JS was all rust-js's (ADR 0415).
  for (const file of stale) {
    const root = vendored.map(({ to }) => dirname(to)).find((dir) => file.startsWith(dir + sep));
    for (let dir = dirname(file); root && dir.startsWith(root + sep) && existsSync(dir) && readdirSync(dir).length === 0; dir = dirname(dir)) {
      rmdirSync(dir);
    }
  }
  return moved;
}

/**
 * The npm package of `packages` that `file` is in, if one is: a crate's
 * there is the package's (ADR 0414).
 * @param {{ name: string, dir: string }[]} packages
 * @param {string} file
 */
export function packageOf(packages, file) {
  return packages.find(({ dir }) => file.startsWith(dir + sep));
}

/**
 * `bytes`, a file rust-js wrote, for where it's copied, `to`: each
 * specifier the compiler found in it by a parse, its manifest's `links`
 * (ADR 0101), that names a file copied too names the copy, from `to`, and
 * one that names a file rust-js doesn't write names it where `own` says it
 * is in source; after a directive, in an `export .. from`, an `import()`, a
 * `require` or in a declaration alike. One
 * in another npm package than `to` is by the package's name, as Node finds
 * it wherever its package manager put it, `@acme/greet/src/util.js` (ADR
 * 0414). Nothing else changes: a string that reads like an import is the
 * program's.
 * @param {Buffer} bytes
 * @param {{ start: number, end: number, file: string }[]} links
 * @param {string} to
 * @param {{ moved: Map<string, string>, own?: (file: string) => string }} where
 * @param {{ name: string, dir: string }[]} packages
 */
function relinked(bytes, links, to, { moved, own }, packages) {
  const parts = [];
  let at = 0;
  for (const { start, end, file } of links) {
    const target = moved.get(file) ?? own?.(file);
    if (!target) continue;
    const home = packageOf(packages, target);
    const path = relative(dirname(to), target);
    const specifier = home && home !== packageOf(packages, to)
      ? imported(home, `./${relative(home.dir, target).split(sep).join("/")}`)
      : path.startsWith(".") ? path : `./${path}`;
    parts.push(bytes.subarray(at, start), Buffer.from(specifier));
    at = end;
  }
  parts.push(bytes.subarray(at));
  return Buffer.concat(parts);
}

/**
 * The specifier a package's file, `subpath` in it, `./src/lib.js`, is
 * imported by: the package's name and the path, `@acme/greet/src/util.js`,
 * which its `exports`, if it has them, export as that file, as Node reads
 * them; else an error that says what to export (ADR 0414).
 * @param {{ name: string, dir: string }} home
 * @param {string} subpath
 */
function imported(home, subpath) {
  const specifier = `${home.name}${subpath.slice(1)}`;
  const { exports } = JSON.parse(readFileSync(join(home.dir, "package.json"), "utf8"));
  if (exports === undefined || exportsFile(exports, subpath)) return specifier;
  throw new Error(`${home.name}'s \`exports\` hides ${subpath}, which the app's JS imports, \`${specifier}\`: export it, \`"./src/*": "./src/*"\``);
}

/** Whether `exports`, a package's, export `subpath` as that file: by its
 * own key, or a pattern's, `"./src/*": "./src/*"`, of any condition. Ones
 * with no subpath export only the package's root. */
function exportsFile(exports, subpath) {
  if (typeof exports !== "object" || exports === null || Array.isArray(exports)) return false;
  /** @returns {string[]} */
  const targets = (value) => typeof value === "string" ? [value]
    : Array.isArray(value) ? value.flatMap(targets)
    : value && typeof value === "object" ? Object.values(value).flatMap(targets) : [];
  return Object.entries(exports).some(([key, value]) => {
    if (!key.startsWith(".")) return false;
    const star = key.indexOf("*");
    if (star < 0) return key === subpath && targets(value).includes(subpath);
    const before = key.slice(0, star), after = key.slice(star + 1);
    if (subpath.length < before.length + after.length || !subpath.startsWith(before) || !subpath.endsWith(after)) return false;
    const middle = subpath.slice(before.length, subpath.length - after.length);
    return targets(value).some((target) => target.replaceAll("*", middle) === subpath);
  });
}

/**
 * The workspace a Cargo manifest is of, a member's or the root's, and where
 * Cargo builds it: what Cargo reads, and what it writes (ADR 0101), where each of its
 * packages is, each one's library's root, `src/lib.rs` or its `[lib] path`,
 * and `own`, the package the manifest is of, none of a workspace's root
 * without one.
 * @param {{ manifestPath: string, toolchain?: string, offline?: boolean, targetDir?: string }} options
 * `ids` is each package's ID, `path+file:///dir#name@1.0`, what names it
 * apart from another of its name in the lock, a crates.io release a
 * dev-dependency brings, as serde_json's own tests bring serde_json 1.0.153
 * beside it, where its name alone is ambiguous to `cargo -p`.
 * @returns {Promise<{ root: string, target: string, packages: Map<string, string>, libs: Map<string, string>, ids: Map<string, string>, own?: string }>}
 */
export async function cargoWorkspace({ manifestPath, toolchain, offline = false, targetDir }) {
  const manifest = resolve(manifestPath);
  // Cargo's own Rust, without a pin: a workspace's metadata is the same.
  const args = [...(toolchain ? [`+${toolchain}`] : []), "metadata", "--no-deps", "--format-version=1", "--manifest-path", manifest, ...(offline ? ["--offline"] : [])];
  const env = { ...process.env, ...(targetDir ? { CARGO_TARGET_DIR: targetDir } : {}) };
  const { stdout } = await execute("cargo", args, { cwd: dirname(manifest), env, maxBuffer: 64 * 1024 * 1024 }).catch((error) => {
    throw new Error(`cargo metadata failed:\n${cargoSaid(error)}`);
  });
  const metadata = JSON.parse(stdout);
  const packages = new Map(metadata.packages.map((pkg) => [pkg.name, dirname(pkg.manifest_path)]));
  const libs = new Map(metadata.packages.flatMap((pkg) => {
    const lib = pkg.targets.find((target) => target.kind.includes("lib"));
    return lib ? [[pkg.name, lib.src_path]] : [];
  }));
  // Each package's integration tests, `tests/*.rs`, by their targets' names.
  const integrationTests = new Map(metadata.packages.map((pkg) => [pkg.name, pkg.targets.filter((target) => target.kind.includes("test")).map((target) => target.name)]));
  const ids = new Map(metadata.packages.map((pkg) => [pkg.name, pkg.id]));
  const own = ownPackage(metadata.packages, manifest);
  return { root: metadata.workspace_root, target: metadata.target_directory, packages, libs, integrationTests, ids, own };
}

/** The package of Cargo's metadata `manifest` is of, by its name: none of
 * a workspace's root without one.
 * @param {{ name: string, manifest_path: string }[]} packages
 * @param {string} manifest */
function ownPackage(packages, manifest) {
  return packages.find((pkg) => realpathSync(pkg.manifest_path) === realpathSync(manifest))?.name;
}

/** The package's name in a Cargo package ID: `path+file:///dir#name@1.0`, or `path+file:///dir/name#1.0`. */
function packageNameOf(id) {
  const [url, fragment = ""] = id.split("#");
  return fragment.includes("@") ? fragment.slice(0, fragment.lastIndexOf("@")) : url.slice(url.lastIndexOf("/") + 1);
}
