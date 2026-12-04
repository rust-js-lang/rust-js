#!/usr/bin/env -S bun --no-env-file
// The compiler the tests are given while the test map records what they
// reach (scripts/testMap.ts, #877): the build of it that counts each of its
// functions' runs (`-C instrument-coverage`), run as it was asked, then the
// functions it ran kept for the test it ran for, as a bit each of the map's
// table. Its exit, output and input are the compiler's own; and its
// environment, as Bun loads no `.env` file for it: `.env.test`'s
// `RUSTC_BOOTSTRAP`, which a test of the refusal unsets, set again, let a
// stable release's crate use a feature.
//
// What it ran for: the test file `RUST_JS_TEST_MAP_UNIT` names, or, of a
// file of the corpus's cases, the case it builds (`caseCompiled`), so each
// case is a test of its own (`caseUnit`).
//
// Asked to be the worker, `--worker` (ADR 1182), it's a worker whose each
// job is the counting build's worker's, one started for that job alone and
// ended by it, the job its only line: a worker counts the runs of every job
// it was given, together, as it ends, so one kept for a test process's jobs
// counted every case's compiles as one, its file's, and was ended unended
// as its test process did, every case of the corpus running no compiler
// and its file not counted whole (#2683). Each job is counted, then
// answered, so a test process that ends at its last answer ends none.
import { appendFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { caseCompiled, caseUnit } from "./testMap";

const env = (name: string) => {
  const value = process.env[name];
  if (value === undefined) throw new Error(`the test map's compiler is run by scripts/testMap.ts, which sets ${name}`);
  return value;
};
const real = env("RUST_JS_TEST_MAP_COMPILER");
const dir = env("RUST_JS_TEST_MAP_DIR");
const profdata = env("RUST_JS_TEST_MAP_PROFDATA");
const root = env("RUST_JS_TEST_MAP_ROOT");
const given = env("RUST_JS_TEST_MAP_UNIT");
const args = process.argv.slice(2);

/** The test a compile of `input` is: its case's, of a file of the corpus's
 * cases, else the file's. */
const unitOf = (input: string | undefined) => {
  const name = caseCompiled(input, root);
  return (name === undefined ? undefined : caseUnit(given, name)) ?? given;
};

let runs = 0;
/** `run` given where its counts go, the functions it ran then kept for
 * `unit`: what each of its processes counted, as each writes a file of
 * its own (the compiler runs itself again for each crate of crates.io it
 * tries, and those, given one file, wrote over it). Its start marked, and
 * unmarked once its bits are kept: one never finished, stopped by a test's
 * timeout say, left marked, and what it ran is unknown, so the test runs
 * on every change (`always`); as is one that ended without writing its
 * counts, killed or aborted. */
async function counted<T>(unit: string, run: (profile: string) => Promise<T> | T): Promise<T> {
  const id = `${process.pid}-${Date.now()}${String(runs++).padStart(6, "0")}`;
  const slug = unit.replaceAll("/", "__");
  const started = join(dir, "units", `${slug}.${id}.start`);
  writeFileSync(started, "");
  const ran = await run(join(dir, "raw", `${id}-%p.profraw`));
  const written = readdirSync(join(dir, "raw"))
    .filter((name) => name.startsWith(`${id}-`))
    .map((name) => join(dir, "raw", name));
  if (written.length === 0) {
    appendFileSync(join(dir, "unknown"), `${unit}\n`);
    return ran;
  }
  const index: Map<string, number> = new Map((JSON.parse(readFileSync(join(dir, "names.json"), "utf8")) as string[]).map((name, i) => [name, i]));
  // Of each function's counts, those not all zero: the functions it ran.
  const text = Bun.spawnSync([profdata, "merge", "-sparse", "--text", ...written, "-o", "-"], { stdout: "pipe", stderr: "pipe" });
  for (const raw of written) rmSync(raw, { force: true });
  if (text.exitCode !== 0) {
    appendFileSync(join(dir, "unknown"), `${unit}\n`);
    return ran;
  }
  const lines = text.stdout.toString().split("\n");
  const bits = new Uint8Array(Math.ceil(index.size / 8));
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i + 1] !== "# Func Hash:") continue;
    const at = index.get(lines[i]);
    // A function the table doesn't have: the map can't say what it is.
    if (at === undefined) appendFileSync(join(dir, "unknown"), `${unit}\t${lines[i]}\n`);
    else bits[at >> 3] |= 1 << (at & 7);
  }
  writeFileSync(join(dir, "units", `${slug}.${id}.bits`), bits);
  rmSync(started);
  return ran;
}

/** Each job on stdin, a worker's each, answered on stdout, till it ends. */
async function worker() {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (line.trim() === "") continue;
    // A job's builds are each of one input, or the worker refuses it.
    let input: string | undefined;
    try {
      const first = JSON.parse(line)?.builds?.[0]?.[0];
      input = typeof first === "string" ? first : undefined;
    } catch {
      input = undefined;
    }
    const { code, answer } = await counted(unitOf(input), async (profile) => {
      const worker = Bun.spawn([real, "--worker"], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: { ...process.env, LLVM_PROFILE_FILE: profile } });
      worker.stdin.write(`${line}\n`);
      await worker.stdin.end();
      const said = await new Response(worker.stdout).text();
      const exit = await worker.exited;
      const at = said.indexOf("\n");
      return { code: exit ?? 128 + 15, answer: at < 0 ? undefined : said.slice(0, at + 1) };
    });
    // One that ended without an answer ends this one, as it would have.
    if (answer === undefined) process.exit(code === 0 ? 1 : code);
    await new Promise<void>((done) => process.stdout.write(answer, () => done()));
  }
  return 0;
}

/** The compile it was asked for, its exit the compiler's. */
async function compile() {
  // And the jobserver's descriptors Cargo gives it, at their numbers:
  // without them the compiler warned it couldn't reach Cargo's jobserver,
  // which a guide page's output then said.
  const stdio: (string | number | null)[] = ["inherit", "inherit", "inherit"];
  for (const flags of [process.env.CARGO_MAKEFLAGS, process.env.MAKEFLAGS]) {
    for (const [, read, write] of (flags ?? "").matchAll(/--jobserver-(?:auth|fds)=(\d+),(\d+)/g)) {
      for (const fd of [Number(read), Number(write)]) {
        while (stdio.length <= fd) stdio.push(null);
        stdio[fd] = fd;
      }
    }
  }
  return counted(unitOf(args[0]), (profile) => {
    const ran = Bun.spawnSync([real, ...args], { stdio: stdio as never, env: { ...process.env, LLVM_PROFILE_FILE: profile } });
    return ran.exitCode ?? 128 + (ran.signalCode ? 15 : 0);
  });
}

// Its exit set, not taken: what follows its last line runs, as a source
// mutation's mark of its load does (scripts/source-mutations.ts).
process.exitCode = args.length === 1 && args[0] === "--worker" ? await worker() : await compile();
