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
holdLease("forge", { limit: 1500 });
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
  if (process.env.FORGE_BINARY_SHA256) {
    if (digest(compiler) !== process.env.FORGE_BINARY_SHA256) throw new Error("compiler digest mismatch");
  } else command(["cargo", "build", "--locked"]);
  const binary = digest(compiler);
  const child = Bun.spawn([process.execPath, "scripts/test.ts", "--shard=" + part, "--selection=" + selection, "--forge-receipt=" + report], {
    env: { ...process.env, RUST_JS_COMPILER: compiler }, stdout: "inherit", stderr: "inherit",
  });
  if (await child.exited !== 0) throw new Error("corpus failed");
  const times = JSON.parse(readFileSync(report, "utf8"));
  if (JSON.stringify(Object.keys(times).sort()) !== JSON.stringify(expected) || binary !== digest(compiler)) throw new Error("invalid corpus evidence or changed compiler");
  writeFileSync(output, JSON.stringify({ part, binary, bun: Bun.version, node: command(["node", "--version"]), rustc: command(["rustc", "-vV"]), times }), { flag: "wx" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
