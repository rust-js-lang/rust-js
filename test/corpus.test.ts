// The corpus: Rust programs, each a `fn main()` as rustc's own tests are,
// run natively and as JS under Node, as compiled and as shipped, which must print the same and
// end the same (ADR 0088). What a case expects is in its `//@` directives,
// which `corpus-cases.ts` reads.
//
// A case that runs, run-pass or run-fail, keeps the JS rust-js makes of it
// beside it, `<case>.js`, as `test/snapshots/` keeps the examples' (ADR
// 0050): the JS each feature is, to read, and any change to it a diff.
// `bun run bless` writes them anew. Where its JS as a program, the crate
// that exports `entry`, isn't its binary's but for what the wrapper adds,
// that's kept too, `<case>.program.js` (ADR 1198, amended).
//
//   case.rs ─┬─ rustc ──► native ─────────────────┐
//            └─ rust-js ──► case.js ─┬─ bun  ──────┼─► stdout, stderr, outcome: the same?
//                                    └─ node ──────┘

import { afterAll, beforeAll, expect, test } from "bun:test";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "vite";

import { compileStats } from "./compiles";
import { excerpt } from "./child";
import { cases, corpus, directives, type Directives } from "./corpus-cases";
import { same, type Outcome } from "./oracle";
import { aborted, agree, compileBuilds, compileJs, compared, hookSays, node, runJs, runNative, runtimes, show, unplaced, type Run } from "./programs";
import { buildCompiler, caseShard, compiler, firstPart, fixture, root, helpersModule } from "./support";
import { generatedTexts, record, runKey, shared, verified } from "./verified-runs";
import { underLoad } from "../scripts/timing";
import { devTimes, ownsTimes } from "../scripts/devTimes";

/** The case's JS as a production build ships it: one file, bundled and
 * minified by Vite, with Rolldown and Oxc, as an app's is. */
async function bundle(js: string, dir: string): Promise<string> {
  const outDir = join(dir, "production");
  await build({
    configFile: false,
    logLevel: "silent",
    root: dir,
    build: {
      outDir,
      emptyOutDir: true,
      minify: true,
      target: "esnext",
      lib: { entry: js, formats: ["es"], fileName: () => "case.min.js" },
    },
  });
  return join(outDir, "case.min.js");
}

// Where a case's time goes (#2296): each step's wall time, its native run,
// its compiles, its JS runs and their comparing, where
// `RUST_JS_PHASE_TIMES` names the file the compiler appends its own phases
// to, a line a case appended there too; nothing measured without it.
const timesFile = process.env.RUST_JS_PHASE_TIMES;
let steps: [string, number][] = [];
function timed<T>(step: string, run: () => T): T {
  if (timesFile === undefined) return run();
  const began = performance.now();
  const ran = run();
  steps.push([step, performance.now() - began]);
  return ran;
}
async function timedAsync<T>(step: string, run: () => Promise<T>): Promise<T> {
  if (timesFile === undefined) return run();
  const began = performance.now();
  const ran = await run();
  steps.push([step, performance.now() - began]);
  return ran;
}

/** What's wrong with a case: nothing, if native Rust does what its
 * directives say and the JS does what native Rust does, as it's compiled
 * and as it's shipped. */
async function check(file: string): Promise<string[]> {
  const text = readFileSync(file, "utf8");
  const want = directives(text);
  if (typeof want === "string") return [want];
  const dir = fixture(`corpus-${basename(file, ".rs")}`);
  if (snapshotsAlone) return snapshotAlone(file, want, dir);
  const located = timed("native run", () => runNative(file, dir, want.edition, want.native, [], { located: true }));
  if (typeof located === "string") return [located];
  // Of one `located-otherwise` says panics elsewhere than native's, every
  // run compared but for where (`unplaced`), then that it still differs.
  const native = want.locatedOtherwise !== undefined ? unplaced(located) : located;
  // Its runs, kept by what they ran (ADR 0567): the case, the JS, what
  // native Rust printed and how it ended, and what every case's share with
  // the std code the JS at `entry` can run. The same as a run verified
  // before isn't run again.
  const ranKey = async (what: string, js: string[], entry: string) =>
    runKey([what, text, ...js, native.bytes.stdout, native.bytes.stderr, show(native.outcome), await shared(entry)]);

  // The directive is checked against Rust itself, so it can't be wrong: its
  // status, and of a panic, its hook's text of the message (#2447).
  const message = want.kind === "run-fail" || want.kind === "ignore-rust-js" ? want.message : undefined;
  const status = want.kind === "run-abort" ? aborted : { exit: message === undefined ? 0 : 101 };
  if (typeof native.outcome === "string" || !same(native.outcome, status) || (message !== undefined && !hookSays(native.stderr, message))) {
    const said = message === undefined ? show(status) : `${show(status)}, panicking ${JSON.stringify(message)}`;
    return [`native Rust ended ${show(native.outcome)}${panicsOf(native.stderr)}, but the directive says ${said}`];
  }

  // A case that runs is built as a program and a library too (below): those
  // two compiled together, in one rustc session (#2301), the binary beside.
  const alsoBuilt = want.kind !== "compile-fail" && want.kind !== "ignore-rust-js";
  const [compiled, programBuild, libraryBuild] = await timedAsync("compile", () =>
    compileBuilds(file, dir, want.edition, alsoBuilt ? ["binary", "program", "library"] : ["binary"]),
  );
  if (want.kind === "compile-fail") {
    if ("js" in compiled) return ["rust-js compiled it, but `compile-fail` says it can't"];
    // A rejection, not a crash, which may begin with the rejection it expects.
    if (compiled.kind === "crashed") return [`${compiled.error}\n\n\`compile-fail\` expects a rejection`];
    // The first error, so an error of rustc's own can't hide before rust-js's.
    const first = compiled.error.split("\n").find((line) => line.startsWith("error")) ?? "";
    return first.includes(want.text) ? [] : [`rust-js's first error doesn't say \`${want.text}\`:\n${compiled.error}`];
  }
  const problems: string[] = [];
  const runs: [string, Run][] = [];
  // A run as it's compared (`compared`), of a case `located-otherwise`
  // without where its panics were raised.
  const judged = (run: Run) => compared(native.unplaced ? unplaced(run) : run);
  const nativeJudged = compared(native);
  // The binary's runs, as compiled and as shipped: kept as verified once
  // they agree with native Rust, or, of a case rust-js gets wrong for now,
  // once they still don't.
  const binaryKey = "js" in compiled ? await ranKey("binary", generatedTexts(dir, ["program", "library", "production", "runs"]), compiled.js) : undefined;
  const binaryVerified = binaryKey !== undefined && verified(binaryKey);
  if ("js" in compiled && !binaryVerified) {
    for (const [name, cmd] of runtimes) runs.push([name, timed(`JS run: ${name}`, () => runJs(cmd, compiled.js, dir, name))]);
    const minified = await timedAsync("bundle", () => bundle(compiled.js, dir));
    runs.push(["node, minified", timed("JS run: node, minified", () => runJs([node ?? "node"], minified, dir, "minified"))]);
  }
  if (want.kind === "ignore-rust-js") {
    // Wrong for now, rejected or answered otherwise, but not a crash.
    if ("error" in compiled && compiled.kind === "crashed") return [compiled.error];
    if (binaryVerified) return [];
    const passes = runs.length > 0 && runs.every(([, run]) => agree(run, native));
    if (!passes && binaryKey !== undefined) record(binaryKey, basename(file));
    return passes ? [`it passes now: remove \`ignore-rust-js: ${want.reason}\``] : [];
  }
  if ("error" in compiled) return [`rust-js can't compile it:\n${compiled.error}`];
  const compareBegan = performance.now();
  const snapshot = snapshotProblem(file, compiled.js);
  if (snapshot) problems.push(snapshot);
  const before = problems.length;
  for (const [name, ran] of runs) {
    const run = judged(ran);
    for (const stream of ["stdout", "stderr"] as const) {
      if (!run.bytes[stream].equals(nativeJudged.bytes[stream])) {
        problems.push(`${name} ${stream}:\n${excerpt(run, nativeJudged, stream)}\nnative ${stream}:\n${excerpt(nativeJudged, run, stream)}`);
      }
    }
    if (typeof run.outcome === "string" || !same(run.outcome, native.outcome as Outcome)) {
      problems.push(`${name} ended ${show(run.outcome)}, native Rust ${show(native.outcome)}`);
    }
  }
  // Where it panics, native's in every run now: its directive is wrong.
  // Of runs made now: one kept from a run verified before compares nothing here.
  if (want.locatedOtherwise !== undefined && runs.length > 0 && runs.every(([, run]) => compared(run).bytes.stderr.equals(compared(located).bytes.stderr))) {
    problems.push(`its panic is raised where native Rust's is now: remove \`located-otherwise: ${want.locatedOtherwise}\``);
  }
  if (timesFile !== undefined) steps.push(["compare", performance.now() - compareBegan]);
  if (binaryKey !== undefined && !binaryVerified && problems.length === before) record(binaryKey, basename(file));
  if (programBuild === undefined || libraryBuild === undefined) throw new Error("a case that runs is compiled as a program and a library with its binary");
  // Built as a program, the case included in a crate that exports `entry`
  // (#2447): compiled for every case, and run, as a binary's `main` is,
  // where its JS isn't the binary's but for what its wrapper adds
  // (`asBinary`), so the compiler's output says where.
  if ("error" in programBuild) {
    problems.push(`rust-js can't compile it as a program:\n${programBuild.error}`);
    return problems;
  }
  const programDiffers = asBinary(programBuild.js) !== asBinary(compiled.js);
  const programSnapshot = programSnapshotProblem(file, programDiffers ? programBuild.js : undefined);
  if (programSnapshot) problems.push(programSnapshot);
  if (programDiffers) {
    const programKey = await ranKey("program", generatedTexts(join(dir, "program")), programBuild.js);
    if (!verified(programKey)) {
      const run = judged(timed("JS run: program", () => runJs([node ?? "node"], programBuild.js, dir, "program", undefined, "program")));
      if (!agree(run, native)) problems.push(`as a program, it ended ${show(run.outcome)}, native Rust ${show(native.outcome)}, or printed otherwise:\n${excerpt(run, nativeJudged, "stderr")}`);
      else record(programKey, basename(file));
    }
  }
  // Built as a library, as a crate another crate uses is (ADR 0360): it
  // does what native Rust does too, or it's refused, as its directive says.
  // Every run builds every case so, each push's too (#1920), and says where
  // its `library-differs` is wrong: a change to what decides a library's JS
  // is seen where it's pushed, not by the next check's mutation shards.
  const library = libraryBuild;
  if ("error" in library) {
    if (!want.libraryRefused) problems.push(`rust-js can't compile it as a library:\n${library.error}`);
    else if (library.kind === "crashed" || !library.error.includes(want.libraryRefused)) {
      problems.push(`as a library, rust-js doesn't refuse it with \`${want.libraryRefused}\`:\n${library.error}`);
    }
  } else if (want.libraryRefused) {
    problems.push(`it compiles as a library now: remove \`library-refused: ${want.libraryRefused}\``);
  } else {
    // The same JS runs as the program's did: only another JS is run again.
    const differs = generated(library.js) !== generated(programBuild.js);
    if (differs !== want.libraryDiffers) {
      if (process.env.BLESS) writeFileSync(file, withLibraryDiffers(text, differs));
      else if (differs) problems.push("its JS as a library isn't its program's: add `//@ library-differs`, or run `bun run bless`");
      else problems.push("its JS as a library is its program's now: remove `//@ library-differs`, or run `bun run bless`");
    }
    const libraryKey = await ranKey("library", generatedTexts(join(dir, "library")), library.js);
    if (differs && !verified(libraryKey)) {
      const run = judged(timed("JS run: library", () => runJs([node ?? "node"], library.js, dir, "library", undefined, "library")));
      if (!agree(run, native)) problems.push(`as a library, it ended ${show(run.outcome)}, native Rust ${show(native.outcome)}, or printed otherwise`);
      else record(libraryKey, basename(file));
    }
  }
  return problems;
}

/** What std's hook said `stderr`'s panics were, each message's first line,
 * for a report: ``, panicking "..", ".."``, or nothing. */
function panicsOf(stderr: string): string {
  const said = [...stderr.matchAll(/panicked at [^\n]*:\n([^\n]*)\n/g)].map((m) => JSON.stringify(m[1]));
  return said.length === 0 ? "" : `, panicking ${said.join(", ")}`;
}

// A mutation of how the JS reads that its own tests miss is judged by the
// snapshots of the cases that reach it (scripts/mutations.ts, #864):
// `RUST_JS_SNAPSHOTS=only` compiles each case and compares its JS with its
// snapshot, and runs it neither natively nor as JS.
const snapshotsAlone = process.env.RUST_JS_SNAPSHOTS === "only";

/** What's wrong with a case's JS alone: nothing, if it's its snapshot. A
 * case with none, one that doesn't run, says nothing. */
async function snapshotAlone(file: string, want: Directives, dir: string): Promise<string[]> {
  if (want.kind !== "run-pass" && want.kind !== "run-fail" && want.kind !== "run-abort") return [];
  const [compiled, programBuild] = await compileBuilds(file, dir, want.edition, ["binary", "program"]);
  if ("error" in compiled) return [`rust-js can't compile it:\n${compiled.error}`];
  if ("error" in programBuild) return [`rust-js can't compile it as a program:\n${programBuild.error}`];
  const differs = asBinary(programBuild.js) !== asBinary(compiled.js);
  return [snapshotProblem(file, compiled.js), programSnapshotProblem(file, differs ? programBuild.js : undefined)].filter((problem) => problem !== undefined);
}

/** A build's JS but the line naming where it was written from. */
// Less a library's internal exports, `export { LIMIT as $$LIMIT };`, what a
// crate that uses it imports where it compiles the library's functions
// itself (#2017, ADR 0914, amended): the program's JS runs as it does
// without them.
const withoutInternalExports = (js: string) =>
  js.replace(/\nexport \{([^}]*)\};\n/g, (whole, specifiers: string) => {
    const kept = specifiers.split(",").map((s) => s.trim()).filter((s) => s && !/ as \$\$/.test(s));
    return kept.length === specifiers.split(",").filter((s) => s.trim()).length ? whole
      : kept.length === 0 ? "" : `\nexport { ${kept.join(", ")} };\n`;
  });
const generated = (js: string) =>
  withoutInternalExports(readFileSync(js, "utf8").replace(/^\/\/ Generated by rust-js from .*$/m, ""));

/** A build's JS as its binary's would be but for what its wrapper adds,
 * of a program's, and what a binary adds, of a binary's (#2447): neither's
 * comments, the crate root's the binary's begins with and its header and
 * source map's line among them, nor blank lines; no `$main` imported or
 * called, no `entry` calling `main`, nothing exported. Where a program's
 * is its binary's so, it runs as its binary does. */
function asBinary(js: string): string {
  return readFileSync(js, "utf8")
    .replace(/^export function entry\(\) \{\n {2}main\(\);\n\}$/m, "")
    .replace(/^\$main\(main\);$/m, "")
    .replace(/^import \{([^}]*)\} from "@rust-js\/std";$/m, (_, specifiers: string) => {
      const kept = specifiers.split(",").map((s) => s.trim()).filter((s) => s !== "" && s !== "$main");
      return kept.length === 0 ? "" : `import { ${kept.join(", ")} } from "@rust-js/std";`;
    })
    .replace(/^export \{[^}]*\};$/gm, "")
    .replace(/^export /gm, "")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trimStart().startsWith("//"))
    .join("\n");
}

/** A case's source with `//@ library-differs` after its other directives,
 * or without it. */
function withLibraryDiffers(source: string, differs: boolean): string {
  const without = source.replace(/^\/\/@ library-differs\n/m, "");
  if (!differs) return without;
  const directives = /^(?:\/\/@.*\n)*/.exec(without)?.[0] ?? "";
  return `${directives}//@ library-differs\n${without.slice(directives.length)}`;
}

/** Its JS, as its snapshot is: named after the case's own file, not the
 * wrapper it's compiled through, which lives in a folder of its own. */
function snapshotText(file: string, js: string): string {
  return readFileSync(js, "utf8").replace(
    /^\/\/ Generated by rust-js from .*\. Do not edit\.$/m,
    `// Generated by rust-js from test/corpus/${basename(file)}. Do not edit.`,
  );
}

/** Whether a case's JS is its snapshot, `<case>.js` beside it, or with
 * `BLESS` set, the snapshot it is now. */
function snapshotProblem(file: string, js: string): string | undefined {
  // A mutation's run checks what the JS does, not that it's the same JS,
  // which nearly any change to the compiler isn't (ADR 0093).
  if (process.env.RUST_JS_SNAPSHOTS === "ignore") return undefined;
  const snapshot = file.replace(/\.rs$/, ".js");
  const text = snapshotText(file, js);
  if (process.env.BLESS) {
    writeFileSync(snapshot, text);
    return undefined;
  }
  if (!existsSync(snapshot)) return `it has no snapshot of its JS, ${basename(snapshot)}: run \`bun run bless\``;
  if (readFileSync(snapshot, "utf8") !== text) {
    return `its JS isn't its snapshot, ${basename(snapshot)}: if that's intended, run \`bun run bless\` and review the diff`;
  }
  return undefined;
}

/** Whether a case's JS as a program is its snapshot, `<case>.program.js`
 * beside it, where `js`, the program's, isn't its binary's but for what its
 * wrapper adds (`asBinary`), or there's none, where it is; with `BLESS` set,
 * the snapshot it is now, or none. A decision the exported build alone
 * shows, a cell counted where `entry` hands its crate to a caller, a copy
 * kept, is so held by a snapshot as the binary's are (#2447: the binary's
 * snapshot no longer showed them, and `held-field-read-unsettled`
 * survived). */
function programSnapshotProblem(file: string, js: string | undefined): string | undefined {
  if (process.env.RUST_JS_SNAPSHOTS === "ignore") return undefined;
  const snapshot = file.replace(/\.rs$/, ".program.js");
  if (js === undefined) {
    if (!existsSync(snapshot)) return undefined;
    if (process.env.BLESS) {
      rmSync(snapshot);
      return undefined;
    }
    return `its JS as a program is its binary's now: remove ${basename(snapshot)}, or run \`bun run bless\``;
  }
  const text = snapshotText(file, js);
  if (process.env.BLESS) {
    writeFileSync(snapshot, text);
    return undefined;
  }
  if (!existsSync(snapshot)) return `its JS as a program isn't its binary's, and it has no snapshot of it, ${basename(snapshot)}: run \`bun run bless\``;
  if (readFileSync(snapshot, "utf8") !== text) {
    return `its JS as a program isn't its snapshot, ${basename(snapshot)}: if that's intended, run \`bun run bless\` and review the diff`;
  }
  return undefined;
}

beforeAll(() => {
  buildCompiler();
  if (!node) throw new Error("the corpus runs under Node too: install Node 22.18 or later");
});


firstPart("the corpus has cases", () => {
  expect(cases.length).toBeGreaterThan(0);
});

// A snapshot is a case's that runs: one left of a case removed, or of one
// that's compile-fail or ignore-rust-js now, would be JS nothing checks.
firstPart("every snapshot in the corpus is the JS of a case that runs", () => {
  const snapshots = readdirSync(corpus).filter((f) => f.endsWith(".js") && !f.endsWith(".program.js")).sort();
  const running = cases.filter((name) => {
    const want = directives(readFileSync(join(corpus, name), "utf8"));
    return typeof want !== "string" && (want.kind === "run-pass" || want.kind === "run-fail" || want.kind === "run-abort");
  });
  expect(snapshots).toEqual(running.map((name) => name.replace(/\.rs$/, ".js")));
  // And a program's, `<case>.program.js`, of a case that runs.
  const programs = readdirSync(corpus).filter((f) => f.endsWith(".program.js"));
  expect(programs.filter((f) => !running.includes(f.replace(/\.program\.js$/, ".rs")))).toEqual([]);
});

// Run on its own, not as a part of check:fast's or a mutant's, its line in
// the machine's log (scripts/devTimes.ts), with how many cases failed.
const owned = ownsTimes("corpus");
let failedCases = 0;
afterAll(() => {
  const assigned = /^\d+\/\d+=(.+)$/.exec(process.env.RUST_JS_CASES ?? "");
  if (assigned) writeFileSync(assigned[1] + ".stats", JSON.stringify(compileStats));
  if (owned) devTimes("corpus", { started: 0, selection: `${caseShard(cases).length} cases`, ok: failedCases === 0, note: failedCases ? `${failedCases} failed` : "" });
});

for (const name of caseShard(cases)) {
  test(name, async () => {
    steps = [];
    const began = performance.now();
    const problems = await check(join(corpus, name));
    if (timesFile !== undefined) {
      appendFileSync(timesFile, `${JSON.stringify({ case: name, total: performance.now() - began, steps })}\n`);
    }
    failedCases += Number(problems.length > 0);
    expect(problems).toEqual([]);
  }, underLoad(120_000));
}

// Negative controls: each of these cases is wrong, and must be reported.
function control(name: string, source: string): Promise<string[]> {
  const file = join(fixture("corpus-control"), `${name}.rs`);
  writeFileSync(file, source);
  return check(file);
}

firstPart("a directive native Rust disagrees with is reported", async () => {
  const problems = await control("wrong-message", '//@ run-fail: attempt to divide by zero\nfn main() { panic!("another message") }\n');
  expect(problems).toEqual([expect.stringContaining("native Rust ended")]);
  expect(await control("unexpected-panic", "fn main() { let v: Vec<i32> = vec![]; v[0]; }\n")).toEqual([expect.stringContaining("native Rust ended")]);
}, underLoad(120_000));

firstPart("an ignored case that passes is reported, so the list only shrinks", async () => {
  const problems = await control("passes", '//@ ignore-rust-js: a reason\nfn main() { println!("fine"); }\n');
  expect(problems).toEqual(["it passes now: remove `ignore-rust-js: a reason`"]);
}, underLoad(120_000));

// Where a panic was raised is its hook's line, compared with the rest of
// stderr (#2292, #2447; test/programs.test.ts holds one raised elsewhere
// reported): a case a directive says waits, once its panic is raised where
// native Rust's is, is reported, so the list only shrinks.
firstPart("a located-otherwise case raised where native Rust's is is reported", async () => {
  // A control has no snapshot of its JS, which isn't what's asked.
  const unsnapshotted = (problems: string[]) => problems.filter((problem) => !problem.includes("no snapshot of its JS"));
  const now = unsnapshotted(await control("located-now", '//@ run-fail: no\n//@ located-otherwise: #1 a reason\nfn main() {\n    panic!("no")\n}\n'));
  expect(now).toEqual(["its panic is raised where native Rust's is now: remove `located-otherwise: #1 a reason`"]);
}, underLoad(120_000));

// A trait's generic method a consumer may give a value with a destructor
// drops it as a library, where the program's own call gives none.
const traitMethod = `use std::fmt::Display;
pub trait Tag {
    fn tagged<T: Display>(&self, tag: T) -> String;
}
pub struct Unit;
impl Tag for Unit {
    fn tagged<T: Display>(&self, tag: T) -> String {
        format!("{tag}")
    }
}
fn main() {
    println!("{}", Unit.tagged(1));
}
`;

// Each push builds a case as a library only where it says it differs: one
// that differs unsaid is found where every case is built, the nightly's. A
// bless writes the directive, and reports nothing.
(process.env.BLESS ? test.skip : firstPart)("a case whose library JS differs, or doesn't, as its directive doesn't say, is reported", async () => {
  // A control has no snapshot, which is another problem.
  const said = async (name: string, source: string) => (await control(name, source)).filter((p) => p.includes("`//@ library-differs`"));
  expect(await said("library-differs-unsaid", traitMethod)).toEqual([expect.stringContaining("add `//@ library-differs`")]);
  expect(await said("library-differs-said", `//@ library-differs\n${traitMethod}`)).toEqual([]);
  expect(await said("library-same-said", '//@ library-differs\nfn main() { println!("fine"); }\n')).toEqual([
    expect.stringContaining("remove `//@ library-differs`"),
  ]);
}, underLoad(120_000));

firstPart("a compile-fail case rust-js compiles, or rejects for another reason, is reported", async () => {
  expect(await control("compiles", "//@ compile-fail: does not support\nfn main() {}\n")).toEqual([
    "rust-js compiled it, but `compile-fail` says it can't",
  ]);
  expect(await control("other-error", "//@ compile-fail: a text no error has\nfn main() { let x: usize = unsafe { std::mem::transmute(&1u32) }; println!(\"{}\", x); }\n")).toEqual([
    expect.stringContaining("rust-js's first error doesn't say"),
  ]);
}, underLoad(120_000));

firstPart("unknown and repeated directives are reported", () => {
  expect(directives("//@ run-passes\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@ run-fail\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@ run_pass\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@run-pass\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@ run-pass\n//@ run-fail: x\nfn main() {}")).toBe("more than one directive");
  expect(directives("fn main() {}")).toEqual({ kind: "run-pass", edition: "2024", native: "host", libraryDiffers: false });
  expect(directives("//@ native: wasm32\nfn main() {}")).toEqual({ kind: "run-pass", edition: "2024", native: "wasm32", libraryDiffers: false });
  expect(directives("//@ library-differs\nfn main() {}")).toEqual({ kind: "run-pass", edition: "2024", native: "host", libraryDiffers: true });
  expect(directives("//@ library-differs: x\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@ native: wasm32\n//@ run-fail: x\nfn main() {}")).toContain("aborts on a panic");
  expect(directives("//@ native: wasm64\nfn main() {}")).toContain("unknown or malformed directive");
  expect(directives("//@ edition: 2015\n//@ run-fail: x\nfn main() {}")).toEqual({ kind: "run-fail", message: "x", edition: "2015", native: "host", libraryDiffers: false });
  expect(directives("//@ edition: 2016\nfn main() {}")).toContain("unknown or malformed directive");
});

// Where JS has no `process`, as in a browser, `print!` writes each line to
// `console.log` as it ends, and what's left when the task ends (ADR 0087). A
// whole line, `println!`'s, is written at once, before what's left.
firstPart("print! without a process writes whole lines, and loses none", () => {
  const dir = fixture("corpus-print");
  const file = join(dir, "print.rs");
  writeFileSync(file, 'fn main() { print!("a"); print!("b\\nc"); print!("d"); eprint!("x\\n"); print!("\\n"); print!("left"); }\n');
  const compiled = compileJs(file, dir);
  if (!("js" in compiled)) throw new Error(compiled.error);
  const lines: string[] = [];
  const tasks: (() => void)[] = [];
  const context = {
    console: { log: (s: string) => lines.push(`log ${s}`), error: (s: string) => lines.push(`error ${s}`) },
    queueMicrotask: (task: () => void) => tasks.push(task),
    // What a browser has, and the runtime makes one of as it loads.
    TextDecoder,
  };
  // A script, with the runtime it imports before it (ADR 0103), in a context
  // with no `process`.
  const runtime = readFileSync(helpersModule, "utf8").replace(/^export /gm, "");
  const code = readFileSync(compiled.js, "utf8")
    .replace(/^import \{[^}]*\} from "@rust-js\/std";$/m, "")
    .replace(/^export /gm, "")
    .replace(/^\/\/# sourceMappingURL=.*$/m, "");
  // A binary's JS, its `main` run as it loads (`$main`).
  runInNewContext(`${runtime}\n${code}`, context);
  // Each line as native's: `cd`, ended by a `print!("\n")`, a line of its
  // own, through what's held (#1599).
  expect(lines).toEqual(["log ab", "error x", "log cd"]);
  // The task ends: what no line end wrote is written.
  for (const task of tasks) task();
  expect(lines).toEqual(["log ab", "error x", "log cd", "log left"]);
});

// A crate root may enable the features rust-js enables for itself, and
// choose its edition: rustc takes each only once.
firstPart("a crate's own features and edition are its own", () => {
  const dir = fixture("corpus-root");
  const file = join(dir, "root.rs");
  writeFileSync(
    file,
    "#![feature(decl_macro, stmt_expr_attributes)]\n" +
      "macro double($x:expr) { $x * 2 }\n" +
      // Edition 2015's trait objects need no `dyn`.
      "pub fn f() -> i32 { let g: Box<Fn() -> i32> = Box::new(|| #[allow(unused_parens)] (3)); double!(g()) }\n",
  );
  const js = join(dir, "root.js");
  const p = Bun.spawnSync([compiler, file, "-o", js, "--", "--edition=2015", "-Awarnings"], { cwd: root, stderr: "pipe" });
  expect(p.stderr.toString()).toBe("");
  expect(p.exitCode).toBe(0);
  const run = Bun.spawnSync([process.execPath, "-e", `import(${JSON.stringify(js)}).then((m) => console.log(m.f()))`]);
  expect(run.stdout.toString()).toBe("6\n");
});

// What rustc works out for a program, rust-js's runtime agrees with: a
// `usize` is 32 bits in constants, `size_of` and `cfg`, as in its arithmetic,
// and `cfg(rust_js)` says it's rust-js (ADR 0090). Native Rust, on a 64-bit
// machine, can't be the oracle here.
firstPart("rustc checks programs for rust-js's 32-bit usize", () => {
  const dir = fixture("corpus-target");
  const file = join(dir, "width.rs");
  writeFileSync(
    file,
    "const MAX: usize = usize::MAX;\n" +
      "const SIZE: usize = std::mem::size_of::<usize>();\n" +
      "pub fn width() -> String {\n" +
      "    let max = usize::MAX;\n" +
      "    let wrapped = max.wrapping_add(1);\n" +
      "    let who = if cfg!(rust_js) { \"rust-js\" } else { \"native\" };\n" +
      '    format!("{MAX} {max} {wrapped} {} {} {} {who}", SIZE, cfg!(target_pointer_width = "32"), MAX == max)\n' +
      "}\n",
  );
  const js = join(dir, "width.js");
  const p = Bun.spawnSync([compiler, file, "-o", js], { cwd: root, stderr: "pipe" });
  expect(p.stderr.toString()).toBe("");
  const run = Bun.spawnSync([process.execPath, "-e", `import(${JSON.stringify(js)}).then((m) => console.log(m.width()))`]);
  expect(run.stdout.toString()).toBe("4294967295 4294967295 0 4 true true rust-js\n");
});

// Which features a crate enables itself is read as Rust reads it: spaces
// anywhere, comments and strings aren't attributes. Found in review. rust-js
// enables none of its own for a crate (ADR 0110), and one a crate enables
// needs `RUSTC_BOOTSTRAP`, as the tests have it.
firstPart("a crate's own features are read from its syntax, not its text", () => {
  const compiles = (name: string, source: string) => {
    const dir = fixture(`corpus-features-${name}`);
    const file = join(dir, "root.rs");
    writeFileSync(file, source + "macro double($x:expr) { $x * 2 }\npub fn f() -> i32 { double!(3) }\n");
    const p = Bun.spawnSync([compiler, file, "-o", join(dir, "root.js"), "--", "-Awarnings"], { cwd: root, stderr: "pipe" });
    return [name, p.exitCode === 0 ? "compiles" : p.stderr.toString().split("\n")[0]];
  };
  expect(compiles("spaced", "#![feature (decl_macro)]\n")).toEqual(["spaced", "compiles"]);
  expect(compiles("lines", "#![feature(\n    decl_macro,\n    stmt_expr_attributes,\n)]\n")).toEqual(["lines", "compiles"]);
  expect(compiles("documented", "//! A crate.\n/* #![feature(nothing)] */\n#![allow(unused)]\n#![feature(decl_macro)]\n")).toEqual(["documented", "compiles"]);
  // Only text: the crate doesn't enable it, so it isn't.
  const unenabled = "error[E0658]: `macro` is experimental";
  expect(compiles("commented", "// Enable it with #![feature(decl_macro)] if you need it.\n")).toEqual(["commented", unenabled]);
  expect(compiles("quoted", 'pub const S: &str = "#![feature(decl_macro)]";\n')).toEqual(["quoted", unenabled]);
});

// What a crate root enables through a `cfg_attr` is enabled only when its
// `cfg` holds, as rustc configures it, and a crate may register `rust_js`
// itself, which rust-js has as a tool anyway (ADR 0110). An unfinished attribute is rustc's syntax error. Found in review.
firstPart("a crate's own features and tools are as rustc configures them", () => {
  const compile = (name: string, source: string) => {
    const dir = fixture(`corpus-configured-${name}`);
    const file = join(dir, "root.rs");
    writeFileSync(file, source);
    const p = Bun.spawnSync([compiler, file, "-o", join(dir, "root.js"), "--", "-Awarnings"], { cwd: root, stderr: "pipe" });
    return [name, p.exitCode === 0 ? "compiles" : p.stderr.toString().split("\n")[0]];
  };
  const body = "macro double($x:expr) { $x * 2 }\npub fn f() -> i32 { #[rust_js::link_name = \"g\"] fn g() {} double!(3) }\n";
  expect(compile("enabled", "#![cfg_attr(all(), feature(decl_macro))]\n" + body)).toEqual(["enabled", "compiles"]);
  expect(compile("disabled", "#![cfg_attr(any(), feature(decl_macro))]\n" + body)).toEqual(["disabled", "error[E0658]: `macro` is experimental"]);
  expect(compile("several", "#![cfg_attr(all(), feature(register_tool, stmt_expr_attributes, decl_macro))]\n" + body)).toEqual(["several", "compiles"]);
  expect(compile("tool", "#![feature(register_tool, decl_macro)]\n#![register_tool(rust_js)]\n" + body)).toEqual(["tool", "compiles"]);
  expect(compile("tool-configured", "#![feature(register_tool, decl_macro)]\n#![cfg_attr(all(), register_tool(rust_js))]\n" + body)).toEqual(["tool-configured", "compiles"]);
  expect(compile("unfinished", "#![")).toEqual(["unfinished", "error: this file contains an unclosed delimiter"]);
});

// A `cfg` rustc doesn't expect, `FALSE` for `false`, is rustc's warning to
// give, once. rust-js's own early look at a crate root's `cfg`s raised it for
// no node, and rustc panicked. Found by rustc's `cfg-macros-notfoo`.
firstPart("an unexpected cfg is rustc's warning, not a panic", () => {
  const dir = fixture("corpus-unexpected-cfg");
  const file = join(dir, "root.rs");
  writeFileSync(file, '#[cfg(FALSE)]\nmod shape {}\n#[cfg(not(FALSE))]\nmod shape {\n    pub fn name() -> &\'static str {\n        "shown"\n    }\n}\npub fn f() -> &\'static str {\n    shape::name()\n}\n');
  const js = join(dir, "root.js");
  const p = Bun.spawnSync([compiler, file, "-o", js], { cwd: root, stderr: "pipe" });
  const stderr = p.stderr.toString();
  expect(stderr).not.toContain("panicked");
  // As many as rustc gives, checking the same cfgs: one for each `FALSE`.
  const warnings = (text: string) => text.match(/warning: unexpected `cfg` condition name: `FALSE`/g)?.length;
  const native = Bun.spawnSync(["rustc", "--crate-type=lib", "--emit=metadata", "--check-cfg=cfg(browser, test, rust_js)", file, "-o", join(dir, "root.rmeta")], { cwd: root, stderr: "pipe" });
  expect(warnings(native.stderr.toString())).toBe(2);
  expect(warnings(stderr)).toBe(2);
  expect(p.exitCode).toBe(0);
  const run = Bun.spawnSync([process.execPath, "-e", `import(${JSON.stringify(js)}).then((m) => console.log(m.f()))`]);
  expect(run.stdout.toString()).toBe("shown\n");
});
