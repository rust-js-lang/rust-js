import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cargoEnv, cargoSaid, commandNotice, exitOf, rustcShim, watched } from "../tooling/cargo.js";
import { createNativeBuilder } from "../tooling/build.js";
import { compatCrates, writePatch } from "../tooling/patch.js";
import { cargoApp } from "./cargo-app";
import { app, build, gitCrate } from "./compat";
import { buildCompiler, compiler, fixture, installStd, root, run, shadowLines } from "./support";
import { underLoad } from "../scripts/timing";

// Every Cargo build with one compiler runs the same rustc shim, and each
// writes it again. Rewritten in place while another's Cargo runs it, that
// run fails, Linux's ETXTBSY, as the parallel suite's Cargo and Vite tests
// did. Written whole and moved into place, a running one keeps its file.
test("the rustc shim is rewritten while other builds run it, and none fails", () => {
  const dir = fixture("rustc shim");
  const compiler = join(dir, "rust-js");
  writeFileSync(compiler, "#!/bin/sh\nexit 0\n");
  chmodSync(compiler, 0o755);
  const shim = rustcShim(compiler);
  const writer = `import { rustcShim } from ${JSON.stringify(join(root, "tooling", "cargo.js"))};
// One rewriting in place can itself be refused, the file being run: on.
for (;;) {
  try {
    rustcShim(${JSON.stringify(compiler)});
  } catch {}
}`;
  const writers = [1, 2, 3].map(() => Bun.spawn([process.execPath, "-e", writer], { stdout: "ignore", stderr: "ignore" }));
  const failed: string[] = [];
  try {
    const until = Date.now() + 2000;
    while (Date.now() < until) {
      const p = Bun.spawnSync([shim, "--version"], { stdout: "ignore", stderr: "pipe" });
      if (p.exitCode !== 0) failed.push(p.stderr.toString() || `exit ${p.exitCode}`);
    }
  } catch (error) {
    failed.push(String(error));
  } finally {
    for (const w of writers) w.kill();
  }
  expect(failed.slice(0, 3)).toEqual([]);
}, underLoad(60_000));

// A Cargo command that failed saying nothing, `cargo metadata` under load
// in test/manifest.test.ts, says how it ended: killed by a signal, or not
// spawned at all, which its stderr never has.
test("a Cargo command that failed with nothing on stderr says how it ended", () => {
  expect(cargoSaid({ stderr: "error: no such package\n", message: "Command failed: cargo metadata" })).toBe("error: no such package\n");
  expect(cargoSaid({ stderr: "", message: "Command failed: cargo metadata", signal: "SIGKILL", code: null })).toBe("Command failed: cargo metadata, killed by SIGKILL");
  expect(cargoSaid({ stderr: "", message: "spawn cargo EAGAIN", code: "EAGAIN" })).toBe("spawn cargo EAGAIN");
});

// A command tooling runs that's past the suite's notice says which it is
// and how far it got, where a test that hung at its timeout said nothing
// (#2441): still running, or exited with its `close` never come.
test("a command past its notice says which it is, and whether it exited", async () => {
  const notices = async (child: { pid: number; exitCode: number | null; signalCode: string | null }, ends: boolean) => {
    const said: string[] = [];
    let end = () => {};
    const done = new Promise<void>((resolve) => (end = resolve));
    const watching = watched(done, child as never, "cargo", ["metadata", "--manifest-path", "a/Cargo.toml"], (line) => said.push(line), { RUST_JS_COMMAND_NOTICE_MS: "20" });
    await Bun.sleep(60);
    end();
    await watching;
    if (ends) {
      // One that ends first says nothing.
      const quiet: string[] = [];
      await watched(Promise.resolve(), child as never, "cargo", [], (line) => quiet.push(line), { RUST_JS_COMMAND_NOTICE_MS: "20" });
      await Bun.sleep(40);
      expect(quiet).toEqual([]);
    }
    return said;
  };
  const running = await notices({ pid: 7, exitCode: null, signalCode: null }, true);
  const exited = await notices({ pid: 8, exitCode: 0, signalCode: null }, false);
  const killed = await notices({ pid: 9, exitCode: null, signalCode: "SIGKILL" }, false);
  expect(running).toEqual(["rust-js: `cargo metadata --manifest-path a/Cargo.toml` (pid 7) unfinished after 20 ms: still running"]);
  expect(exited).toEqual(["rust-js: `cargo metadata --manifest-path a/Cargo.toml` (pid 8) unfinished after 20 ms: it exited (0) and its `close` hasn't come"]);
  // Each is a notice by `commandNotice`, which a test reads them by; what
  // else a run says isn't, nor a notice with more on its line (#2739).
  for (const line of [...running, ...exited, ...killed]) expect(line).toMatch(commandNotice);
  for (const line of ["rust-js: the app's Prettier, which `node` looks for, can't be run", "error: could not compile `app`", `${running[0]} error: could not compile`, `warning: ${exited[0]}`]) expect(line).not.toMatch(commandNotice);
  // Unset, none.
  const unset: string[] = [];
  let end = () => {};
  const done = watched(new Promise<void>((resolve) => (end = resolve)), { pid: 9, exitCode: null, signalCode: null } as never, "cargo", [], (line) => unset.push(line), {});
  await Bun.sleep(40);
  end();
  await done;
  expect(unset).toEqual([]);
});

// A shadow of a Cargo build, a port's, is asked by `RUST_JS_SHADOW`, the
// one `--shadow` flag carried by Cargo's wrapper to each crate it compiles,
// as its other flags are (ADR 1199): each crate's lines are those the flag
// gives the crate compiled by itself, its places but where its file is.
test("RUST_JS_SHADOW gives a Cargo build's crate the lines --shadow gives it", async () => {
  buildCompiler();
  const app = realpathSync(mkdtempSync(join(tmpdir(), "rust-js-shadow-")));
  installStd(app);
  const source = "pub fn first(v: &[u32]) -> u32 {\n    if v.is_empty() { 0 } else { v[0] }\n}\n";
  const lines = (file: string) => shadowLines(file, "intervals").map((line) => line.replace(/\S*lib\.rs:/, "lib.rs:")).sort();
  try {
    const options = cargoApp(app, source);
    const shadows = join(app, "shadows");
    mkdirSync(shadows);
    process.env.RUST_JS_SHADOW = `intervals=${shadows}`;
    try {
      await createNativeBuilder({ root: app, rustJs: compiler }).checkCargo(options);
    } finally {
      delete process.env.RUST_JS_SHADOW;
    }
    const written = readdirSync(shadows).filter((name) => name.startsWith("app"));
    expect(written.length).toBe(1);
    const log = join(app, "flag.txt");
    run([compiler, "--shadow", `intervals=${log}`, join(app, "src/lib.rs"), "-o", join(app, "flag.js"), "--", "--crate-type=lib", "--crate-name=app", "--edition=2024"]);
    const byFlag = lines(log);
    expect(byFlag.some((line) => line.startsWith("proved-bounds\t"))).toBe(true);
    expect(lines(join(shadows, written[0]!))).toEqual(byFlag);
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
}, 600_000);

// A panic raised in rust-js's own js-sys, which a dependency uses in place
// of crates.io's (ADR 1112), names its file as the tooling names rust-js's
// own crates, `/rust-js/<version>/tooling/compat/..`, its package's version,
// on every machine: Cargo's wrapper gives every compile `RUST_JS_COMPAT` as
// rustc's `--remap-path-prefix`, where the JS named where this machine keeps
// rust-js (ADR 0262's difference 63, #2438).
test("rust-js's own crates' panics name their files the same on every machine", () => {
  buildCompiler();
  const { version } = JSON.parse(readFileSync(join(root, "tooling", "package.json"), "utf8"));
  const named = `/rust-js/${version}/tooling/compat`;
  expect(cargoEnv(compiler, undefined, { apps: [], crates: [] }).RUST_JS_COMPAT).toBe(`${join(root, "tooling", "compat")}=${named}`);
  const dir = fixture("compat-named");
  const source = "pub fn answer() -> u32 {\n    let mut bytes = [0; 3];\n    js_sys::Uint8Array::new_with_length(2).copy_to(&mut bytes);\n    u32::from(bytes[0])\n}\n";
  const at = app(dir, gitCrate(dir, 'js-sys = "0.3"\n', source));
  writePatch(at, [...compatCrates().keys()]);
  const built = build(at);
  expect(built.stderr).toBe("");
  expect(built.code).toBe(0);
  const js = [...new Bun.Glob("**/*.js").scanSync(at)].map((file) => readFileSync(join(at, file), "utf8")).join("\n");
  expect(js).toMatch(new RegExp(`"${named}/js-sys/src/lib\\.rs:\\d+:\\d+"`));
  expect(js).not.toContain(`${root}/`);
}, 600_000);

// A child's end is its exit code once it's known, whether or not its
// `exit` comes: Bun's `node:child_process` set a child's `exitCode` and,
// now and then under load, never emitted its `exit`, so the builder's run
// of `rust-js --version-json` waited a push's check out, 120 s (#2639).
test("a child's end is known by its exit code, though its exit never comes", async () => {
  const { EventEmitter } = await import("node:events");
  const child = (exitCode: number | null = null, signalCode: string | null = null) => Object.assign(new EventEmitter(), { exitCode, signalCode });
  const within = <T>(said: Promise<T>) => Promise.race([said, Bun.sleep(2_000).then(() => "never")]);
  // Its code known, its `exit` never emitted.
  const lost = child();
  setTimeout(() => (lost.exitCode = 0), 30);
  expect(await within(exitOf(lost as never, 10))).toEqual({ code: 0, signal: null });
  // Its `exit`, as Node's always comes.
  const emitted = child();
  setTimeout(() => emitted.emit("exit", null, "SIGTERM"), 30);
  expect(await within(exitOf(emitted as never, 10_000))).toEqual({ code: null, signal: "SIGTERM" });
});
