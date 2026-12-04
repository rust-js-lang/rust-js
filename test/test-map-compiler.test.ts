// The test map's stand-in compiler (scripts/testMapCompiler.ts, ADR 1101):
// what each compile it runs for a test counts, and whose test it is.
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { fixture, root } from "./support";

// Each case's compiles are its own test's, a binary build's of the case
// itself as a program's of the wrapper including it, and a job of the
// worker's as one compiled apart (#2683): the worker a test process kept
// counted every job it ran as one compile, its file's, ended unended as
// the process did, and a binary build was its file's, so every case of the
// corpus and of std's iterator structs ran no compiler, `null` in CI's
// maps, and every compiler change ran all 3,140.
test("a case's compiles are its own test's, each job of the worker counted as its own and the binary build's as the wrapper's", async () => {
  const dir = fixture("test-map-compiler");
  const record = join(dir, "record");
  for (const sub of ["raw", "units", "test/corpus", "build"]) mkdirSync(join(sub === "raw" || sub === "units" ? record : dir, sub), { recursive: true });
  const names = ["a.rs", "b.rs", "c.rs", "lib.rs", "worker", "apart"];
  writeFileSync(join(record, "names.json"), JSON.stringify(names));
  for (const name of ["a.rs", "b.rs", "c.rs"]) writeFileSync(join(dir, "test/corpus", name), "fn main() {}\n");
  writeFileSync(join(dir, "build/lib.rs"), `include!(${JSON.stringify(join(dir, "test/corpus/b.rs"))});\npub fn entry() {\n    main()\n}\n`);
  // A compiler whose counts are the inputs it compiled, the worker's each
  // job's, written as its process ends, as LLVM's are; and a profdata that
  // reads them back. A job of `dies.rs` ends it, unanswered and uncounted.
  const compiler = join(dir, "compiler.ts");
  writeFileSync(
    compiler,
    `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { basename } from "node:path";
const ran = new Set<string>();
const end = (code: number) => {
  writeFileSync(Bun.env.LLVM_PROFILE_FILE!.replace("%p", String(process.pid)), [...ran].map((name) => name + "\\n# Func Hash:\\n1\\n").join(""));
  process.exit(code);
};
if (process.argv[2] === "--worker") {
  for await (const line of console) {
    if (line === "") continue;
    const builds: string[][] = JSON.parse(line).builds;
    if (builds[0][0] === "dies.rs") process.exit(101);
    ran.add("worker");
    for (const build of builds) ran.add(basename(build[0]));
    process.stdout.write(JSON.stringify({ builds: builds.map((build) => ({ code: 0, stdout: build[0], stderr: "" })) }) + "\\n");
  }
  end(0);
}
ran.add("apart");
ran.add(basename(process.argv[2]));
end(0);
`,
  );
  const profdata = join(dir, "profdata.ts");
  writeFileSync(profdata, `#!/usr/bin/env bun\nimport { existsSync, readFileSync } from "node:fs";\nprocess.stdout.write(process.argv.slice(2).filter((arg) => arg.endsWith(".profraw") && existsSync(arg)).map((raw) => readFileSync(raw, "utf8")).join(""));\n`);
  for (const file of [compiler, profdata]) chmodSync(file, 0o755);
  const env = (unit: string) => ({
    ...process.env,
    RUST_JS_TEST_MAP_COMPILER: compiler,
    RUST_JS_TEST_MAP_DIR: record,
    RUST_JS_TEST_MAP_PROFDATA: profdata,
    RUST_JS_TEST_MAP_ROOT: dir,
    RUST_JS_TEST_MAP_UNIT: unit,
  });
  const stand = join(root, "scripts", "testMapCompiler.ts");
  // What each test's compiles ran, by its unit, and the compiles unended.
  const units = () => {
    const ran: Record<string, string[]> = {};
    const unended: string[] = [];
    for (const name of readdirSync(join(record, "units"))) {
      const [, slug, kind] = /^(.*)\.\d+-\d+\.(bits|start)$/.exec(name)!;
      const unit = slug.replaceAll("__", "/");
      if (kind === "start") {
        unended.push(unit);
        continue;
      }
      const bits = readFileSync(join(record, "units", name));
      ran[unit] = [...new Set([...(ran[unit] ?? []), ...names.filter((_, at) => (bits[at >> 3] & (1 << (at & 7))) !== 0)])].sort();
    }
    rmSync(join(record, "units"), { recursive: true });
    mkdirSync(join(record, "units"));
    return { ran, unended };
  };
  const binary = (input: string) => [input, "-o", "x.js", "--", "--crate-type", "bin"];
  // Each job given as the harness gives it, once the one before is
  // answered; and at each answer, whether its compile was counted by then,
  // as a test process may end at its last answer and its worker with it.
  const worker = async (unit: string, jobs: string[][][]) => {
    const p = Bun.spawn([stand, "--worker"], { cwd: dir, env: env(unit), stdin: "pipe", stdout: "pipe", stderr: "inherit" });
    const reader = p.stdout.getReader();
    let buffered = "";
    const line = async (): Promise<string | undefined> => {
      while (!buffered.includes("\n")) {
        const read = await reader.read();
        if (read.done) return undefined;
        buffered += new TextDecoder().decode(read.value);
      }
      const at = buffered.indexOf("\n");
      const text = buffered.slice(0, at);
      buffered = buffered.slice(at + 1);
      return text;
    };
    const answers: string[][] = [];
    const counted: boolean[] = [];
    for (const builds of jobs) {
      p.stdin.write(`${JSON.stringify({ builds })}\n`);
      p.stdin.flush();
      // Or none, where it ended, or went on waiting past a while.
      const answer = await Promise.race([line(), p.exited.then(() => undefined), Bun.sleep(2000).then(() => undefined)]);
      if (answer === undefined) break;
      answers.push(JSON.parse(answer).builds.map((build: { stdout: string }) => build.stdout));
      const now = readdirSync(join(record, "units"));
      counted.push(!now.some((name) => name.endsWith(".start")) && now.filter((name) => name.endsWith(".bits")).length >= answers.length);
    }
    await p.stdin.end();
    return { answers, counted, code: await p.exited };
  };

  // A test process's jobs, a case's binary and its program and library,
  // through one worker: each job its case's, and answered.
  const kept = await worker("test/corpus.test.ts", [[binary("test/corpus/a.rs")], [["build/lib.rs", "-o", "p.js"], ["build/lib.rs", "-o", "l.js", "--library"]]]);
  expect(kept).toEqual({ answers: [["test/corpus/a.rs"], ["build/lib.rs", "build/lib.rs"]], counted: [true, true], code: 0 });
  expect(units()).toEqual({ ran: { "test/corpus/a.rs": ["a.rs", "worker"], "test/corpus/b.rs": ["lib.rs", "worker"] }, unended: [] });
  // A binary build compiled apart, the case's; std's iterator structs' too.
  expect(Bun.spawnSync([stand, ...binary("test/corpus/c.rs")], { cwd: dir, env: env("test/corpus.test.ts") }).exitCode).toBe(0);
  expect(Bun.spawnSync([stand, ...binary(join(dir, "test/corpus/c.rs"))], { cwd: dir, env: env("test/iterator-forms.test.ts") }).exitCode).toBe(0);
  expect(units()).toEqual({ ran: { "test/corpus/c.rs": ["apart", "c.rs"], "test/iterator-forms.test.ts test/corpus/c.rs": ["apart", "c.rs"] }, unended: [] });
  // Of a file not of the corpus's cases, its compiles of a case its own.
  expect((await worker("test/other.test.ts", [[binary("test/corpus/a.rs")]])).code).toBe(0);
  expect(Bun.spawnSync([stand, "build/lib.rs", "-o", "p.js"], { cwd: dir, env: env("test/other.test.ts") }).exitCode).toBe(0);
  expect(units()).toEqual({ ran: { "test/other.test.ts": ["a.rs", "apart", "lib.rs", "worker"] }, unended: [] });
  // A worker that ends without an answer ends the stand-in, its exit its
  // own, and what it ran unknown; the job before it counted.
  rmSync(join(record, "unknown"), { force: true });
  expect(await worker("test/corpus.test.ts", [[binary("test/corpus/a.rs")], [binary("dies.rs")]])).toEqual({ answers: [["test/corpus/a.rs"]], counted: [true], code: 101 });
  expect(units()).toEqual({ ran: { "test/corpus/a.rs": ["a.rs", "worker"] }, unended: ["test/corpus.test.ts"] });
  expect(readFileSync(join(record, "unknown"), "utf8")).toBe("test/corpus.test.ts\n");
});
