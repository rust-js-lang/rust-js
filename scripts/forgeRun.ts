// An isolated corpus invocation used by Forge locally, over SSH and on Actions.
// Keep the normal build, lease, cache pruning, process limits and test oracle.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { holdLease } from "./leases";
import { shard } from "./shard";

const root = join(import.meta.dir, "..");
process.chdir(root);
const [part, output, ...only] = process.argv.slice(2);
if (!part || !output || !/^[1-9]\d*\/[1-9]\d*$/.test(part)) throw new Error("usage: bun scripts/forgeRun.ts i/n receipt.json [case.rs ...]");
const [index, count] = part.split("/").map(Number);
const all = readdirSync("test/corpus").filter((name) => name.endsWith(".rs")).sort();
const names = only.length ? only : all;
if (!names.length || names.some((name) => !all.includes(name)) || new Set(names).size !== names.length || count > names.length) throw new Error("unknown, repeated or missing cases, or empty shard");
const expected = shard(names, index, count);
if (existsSync(output)) throw new Error("receipt already exists");
for (const key of Object.keys(process.env)) if (key === "BLESS" || key.startsWith("RUST_JS_")) delete process.env[key];
const began = performance.now();
holdLease("forge", { limit: 1500 });
const elapsed = () => (performance.now() - began) / 1000;
const lease = elapsed();
mkdirSync("target", { recursive: true });
const dir = mkdtempSync(join(root, "target", "forge-selection-"));
function command(args: string[]) {
  const result = Bun.spawnSync(args, { stderr: "inherit" });
  if (result.exitCode !== 0) throw new Error(`failed: ${args.join(" ")}`);
  return result.stdout.toString().trim();
}
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const compiler = join(root, "target/debug/rust-js");
try {
  const selection = join(dir, "selection.json");
  const report = join(dir, "report.json");
  writeFileSync(selection, JSON.stringify({ all: false, files: [], cases: names }));
  let artifacts = 0;
  let fresh = 0;
  if (process.env.FORGE_BINARY_SHA256) {
    if (digest(compiler) !== process.env.FORGE_BINARY_SHA256) throw new Error("compiler digest mismatch");
  } else {
    const messages = command(["cargo", "build", "--locked", "--message-format=json-render-diagnostics"]);
    for (const line of messages.split("\n")) {
      const event = JSON.parse(line);
      if (event.reason === "compiler-artifact") {
        artifacts++;
        if (event.fresh) fresh++;
      }
    }
  }
  const build = elapsed() - lease;
  const binary = digest(compiler);
  const testing = elapsed();
  const child = Bun.spawn([process.execPath, "scripts/test.ts", "--shard=" + part, "--selection=" + selection, "--forge-receipt=" + report], {
    env: { ...process.env, RUST_JS_COMPILER: compiler }, stdout: "inherit", stderr: "inherit",
  });
  if (await child.exited !== 0) throw new Error("corpus failed");
  const tests = elapsed() - testing;
  const { times, spans, cache, capacity, setup } = JSON.parse(readFileSync(report, "utf8"));
  if (JSON.stringify(Object.keys(times).sort()) !== JSON.stringify(expected) || binary !== digest(compiler)) throw new Error("invalid corpus evidence or changed compiler");
  writeFileSync(output, JSON.stringify({ part, binary, profile: { available: all.length, selected: expected.length, lease, build, tests, artifacts, fresh, shared: !!process.env.FORGE_BINARY_SHA256, stores: setup.stores, compiles: setup.compiles, spans, cache, capacity }, bun: Bun.version, node: command(["node", "--version"]), rustc: command(["rustc", "-vV"]), times }), { flag: "wx" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
