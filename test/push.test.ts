// How `bun run push` (scripts/push.ts) resolves a rebase's conflict of a
// file two changes may each change at once: a blessed baseline made again,
// a ratchet by the lower count, an ADR by both amendments, a line set as a
// set; any other stops the push.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changedWhileChecked, judgingFrom, untrackedRefusal, movedWhilePushed, againEnv, compileGate, gateRebase, givenRemade, beside, checkBeside, checkedRefusal, FAST_TESTS, fastAgain, givenBefore, givenRound, givenMerged, mergedSaid, conflictRefusal, carryOn, roundSaid, withoutRemade, loadedModules, lowerRatchets, phases, portRegen, ratchets, rebase, regenerated, remakeable, mutantsAgain, givenOriginal, judgedCarry, numberingRefs, numberRefusal, putBack, roundRefused, sanitySkipped, staleModules, STD_REMADE_BY, madeStd, stdMessage, stdWhy } from "../scripts/push";
import { finishStd, stdGenerated, stdWritten } from "../scripts/std";
import { PORT_DOES_NOT_COMPILE } from "../scripts/iteratorSlice";
import { underLoad } from "../scripts/timing";
import { numberBranch } from "../scripts/adr";
import { fixture, root } from "./support";

// A rebase's conflict in a blessed baseline alone is resolved by making it
// again from the rebased tree (`bun run push`, scripts/push.ts), where it
// stopped the second of two pushes that each blessed one (2 of katniss agent's 5
// failed pushes of 2026-11-17); one in hand-written code still stops it.
// The baselines are those .gitattributes merges as `merge=binary`, each
// with the test whose bless makes it.
test("a rebase's conflict in a blessed baseline alone is made again, any other stops it", () => {
  const binary = readFileSync(join(root, ".gitattributes"), "utf8").split("\n").flatMap((line) => {
    const m = line.match(/^(\S+) merge=binary$/);
    return m ? [m[1]!] : [];
  });
  expect(Object.keys(regenerated).sort()).toEqual(binary.sort());
  for (const [file, test] of Object.entries(regenerated)) {
    const source = readFileSync(join(root, test), "utf8");
    expect([file, source.includes(file) && /\bBLESS\b/.test(source)]).toEqual([file, true]);
  }
  expect(remakeable(["docs/readability.txt"])).toBe(true);
  expect(remakeable(["docs/readability.txt", "react/coverage.txt"])).toBe(true);
  expect(remakeable(["docs/readability.txt", "crates/rust-js-lower/src/analysis.rs"])).toBe(false);
  expect(remakeable(["crates/rust-js-lower/src/analysis.rs"])).toBe(false);
});

// A ratchet two changes lowered at once conflicts on rebase, and `bun run
// push` resolves it by the lower count, which holds of the rebased tree as
// each change only removed what's counted: KIN_PARSES, lowered 15 to 14 by
// one change and to 10 by others, cost a hand rebase (2026-11-17).
test("a rebase's conflict in a ratchet is resolved by the lower count, anything else in it stops", () => {
  const conflict = (ours: string[], theirs: string[], base?: string[]) =>
    ["# a ratchet", "<<<<<<< HEAD", ...ours, ...(base ? ["||||||| base", ...base] : []), "=======", ...theirs, ">>>>>>> theirs", "src/z.rs\t1", ""].join("\n");
  expect(lowerRatchets(conflict(["src/a.rs\t3", "src/b.rs\t5"], ["src/a.rs\t4", "src/b.rs\t2"]))).toBe(["# a ratchet", "src/a.rs\t3", "src/b.rs\t2", "src/z.rs\t1", ""].join("\n"));
  // A key one side alone names is kept as it says; a base section is read past.
  expect(lowerRatchets(conflict(["src/a.rs\t3"], ["src/a.rs\t2", "src/c.rs\t1"], ["src/a.rs\t9"]))).toBe(["# a ratchet", "src/a.rs\t2", "src/c.rs\t1", "src/z.rs\t1", ""].join("\n"));
  expect(lowerRatchets(conflict(["const KIN_PARSES = 10;"], ["const KIN_PARSES = 14;"]))).toBe(["# a ratchet", "const KIN_PARSES = 10;", "src/z.rs\t1", ""].join("\n"));
  expect(lowerRatchets(conflict(["const KIN_PARSES = 10;"], ["const KIN_PARSES = 14;", "test(\"x\", () => {});"]))).toBeUndefined();
  expect(remakeable(["test/sig-binders.txt", "docs/readability.txt"])).toBe(true);
  expect(remakeable(["test/architecture-names.test.ts", "crates/rust-js-lower/src/analysis.rs"])).toBe(false);
  // WORD_WALKS lowered by two changes at once, d8eb74bd1's and another's:
  // the lower; anything else in the test's conflict, stopped.
  expect(remakeable(["test/architecture-names.test.ts", "test/sig-binders.txt"])).toBe(true);
  expect(lowerRatchets(conflict(["const WORD_WALKS = 161;"], ["const WORD_WALKS = 137;"]))).toBe(["# a ratchet", "const WORD_WALKS = 137;", "src/z.rs\t1", ""].join("\n"));
  expect(lowerRatchets(conflict(["const WORD_WALKS = 161;", "  const free = [\"mentions_in\"];"], ["const WORD_WALKS = 137;"]))).toBeUndefined();
  for (const file of ratchets) expect([file, existsSync(join(root, file))]).toEqual([file, true]);
});

test("what runs beside a round's check, stopped, leaves nothing it started running", async () => {
  // A tree as the React regen's is, bun, node, cargo and rust-js: here a
  // shell and the two it starts. Killing only the shell left the rest.
  const it = beside(["sh", "-c", "sleep 300 & sleep 300 & wait"], join(root, "target", "push-beside.test.log"));
  const running = () => spawnSync("pgrep", ["-g", String(it.group)]).stdout.toString().split("\n").filter(Boolean);
  for (let i = 0; i < 250 && running().length < 3; i++) await Bun.sleep(20);
  expect(running().length).toBe(3);
  it.stop();
  // Ended by the stop: what it runs sleeps 300 s, so its end within the
  // test's time is the stop's. Not by its status, which a shell killed as
  // its `wait` ends may give as 0, under load (#2233): what's asked is the
  // tree, each process the group started gone.
  await it.done;
  for (let i = 0; i < 250 && running().length > 0; i++) await Bun.sleep(20);
  expect(running()).toEqual([]);
});

// A round's check, stopped as push stops what runs beside it, its group
// sent SIGTERM where the React regen refuses the push first (#2615), leaves
// none of its jobs running: each job is a group of its own, `detached`,
// which the group's signal doesn't reach, and each is `guarded`
// (test/child.ts), ended once check:fast is gone. Killing only a direct
// child left the regen's node, cargo and rust-js running for hours (#2317).
test("a check stopped as push stops it leaves none of its jobs running", async () => {
  const dir = fixture("push-check-stopped");
  const pool = join(dir, "pool.ts");
  // Of this run alone, by its pid: a mutation run tests its control and its
  // mutants at once.
  const sleeper = `sleep ${219 + (process.pid % 100_000) / 1e6}`;
  writeFileSync(
    pool,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 600, weight: 1, memory: 0 });
await run([job("a job and what it starts", ["sh", "-c", "${sleeper} & ${sleeper}"]), job("another", ["sh", "-c", "${sleeper}"])], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))});
`,
  );
  // Each sleep, not the shells whose line names it.
  const running = () => spawnSync("pgrep", ["-f", `^${sleeper}$`]).stdout.toString().split("\n").filter(Boolean);
  try {
    const check = beside(["bun", pool], join(dir, "check.log"), { RUST_JS_LEASED: "" });
    for (let i = 0; i < 500 && running().length < 3; i++) await Bun.sleep(20);
    expect(running().length).toBe(3);
    check.stop();
    await check.done;
    for (let i = 0; i < 250 && running().length > 0; i++) await Bun.sleep(20);
    expect(running()).toEqual([]);
  } finally {
    spawnSync("pkill", ["-f", sleeper]);
  }
}, underLoad(60_000));

// The React gate's refusal comes as its regen ends, not once the round's
// check has (#2615): #2403's regen differed from the pin in under a minute,
// and its push would have said so after `check:fast --all`, over an hour.
// A regen failed already keeps the check from starting; one failing as
// the check runs stops it, its group and all it started.
test("a round's React regen that fails stops its check, or keeps it from starting", async () => {
  const dir = fixture("push-check-beside");
  const log = (name: string) => join(dir, `${name}.log`);
  const sleeper = `sleep ${20 + (process.pid % 100_000) / 1e6}`;
  const check = () => beside(["sh", "-c", `${sleeper} & ${sleeper}`], log("check"));
  const running = () => spawnSync("pgrep", ["-f", `^${sleeper}$`]).stdout.toString().split("\n").filter(Boolean);
  try {
    const began = Date.now();
    const stopped = await checkBeside(check, beside(["sh", "-c", "sleep 0.3; exit 1"], log("regen")));
    expect(stopped).toEqual({ check: "stopped", regen: 1 });
    expect(Date.now() - began).toBeLessThan(10_000);
    for (let i = 0; i < 250 && running().length > 0; i++) await Bun.sleep(20);
    expect(running()).toEqual([]);
    // Ended before the check would start, heard or not yet, as where it
    // ended while push waited on a command of its own: the check isn't
    // started.
    let started = false;
    const heard = beside(["sh", "-c", "exit 1"], log("heard"));
    await heard.done;
    expect(await checkBeside(() => ((started = true), check()), heard)).toEqual({ check: "unstarted", regen: 1 });
    const failed = beside(["sh", "-c", `exit ${PORT_DOES_NOT_COMPILE}`], log("failed"));
    spawnSync("sleep", ["0.5"]);
    expect(await checkBeside(() => ((started = true), check()), failed)).toEqual({ check: "unstarted", regen: PORT_DOES_NOT_COMPILE });
    expect(started).toBe(false);
    expect(checkedRefusal({ check: "unstarted", regen: PORT_DOES_NOT_COMPILE }, "check failed")).toContain("the React port doesn't compile at its pin");
    expect(checkedRefusal({ check: "stopped", regen: 1 }, "check failed")).toContain("the React port differs at its pin");
  } finally {
    spawnSync("pkill", ["-f", `^${sleeper}$`]);
  }
}, underLoad(60_000));

// And never the other way: a check that passes first waits for the regen,
// whose difference refuses the push as it did after the check; a check
// that fails first refuses it, the regen stopped; a regen that passes
// leaves the check its own verdict.
test("a round's check that passes first waits for its React regen, whose difference refuses the push", async () => {
  const dir = fixture("push-check-waits");
  const log = (name: string) => join(dir, `${name}.log`);
  const passed = await checkBeside(() => beside(["true"], log("check")), beside(["sh", "-c", "sleep 1; exit 1"], log("regen")));
  expect(passed).toEqual({ check: 0, regen: 1 });
  expect(checkedRefusal(passed, "check failed: bun run check:fast")).toBe(
    "the React port differs at its pin (target/react-in-rust.diff; its run's output in target/push-react.log): regenerate the port and move ports/react-in-rust.pin in this push",
  );
  const regen = beside(["sleep", "30"], log("regen-stopped"));
  const failing = await checkBeside(() => beside(["false"], log("failing")), regen);
  expect(failing).toEqual({ check: 1 });
  expect(await regen.done).not.toBe(0);
  expect(checkedRefusal(failing, "check failed: bun run check:fast")).toBe("check failed: bun run check:fast");
  const both = await checkBeside(() => beside(["sh", "-c", "sleep 0.5"], log("slow")), beside(["true"], log("quick")));
  expect(both).toEqual({ check: 0, regen: 0 });
  expect(checkedRefusal(both, "check failed")).toBeUndefined();
  expect(await checkBeside(() => beside(["false"], log("alone")), undefined)).toEqual({ check: 1 });
}, underLoad(60_000));

// A round's order: what refuses a push whatever its check says, and is
// cheap, first. Nothing of its own to push, and a diff against main of a
// file no pushed commit changes, before the build; the React regen started
// once std/ is checked, before the mutants, the selector and the check
// (#2615). What needs the check stays after it: the mutations it judges,
// and the tree as it saw it.
test("a round refuses what it can cheaply first, and starts its React regen before its mutants and check", () => {
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const main = source.slice(source.indexOf("async function main"));
  const at = (text: string) => {
    expect(main.split(text).length, text).toBe(2);
    return main.indexOf(text);
  };
  const build = at('run("build", ["cargo", "build", "--quiet"]);');
  expect(at('throw new Refused("nothing to push: HEAD is origin/main')).toBeLessThan(build);
  expect(at("const stray = onlyPushedFiles(")).toBeLessThan(build);
  expect(at("if (stray.length > 0) throw new Refused(`the diff against origin/main holds files no pushed commit changes")).toBeLessThan(build);
  expect(at("staleModules(")).toBeLessThan(at("const stray = onlyPushedFiles("));
  // A decision's number another takes, past the rebase, before the build (#2641).
  expect(at("const shared = numberRefusal(mainIs, git);")).toBeGreaterThan(at("staleModules("));
  // Numbered past the rebase and a run again, before anything reads the
  // tree; the round it was given held to the branch numbered; a round
  // past one that numbered starts from the branch as it was (#2641).
  const numbering = at("const numberedNow = numberBranch(process.cwd(), mainIs);");
  expect(numbering).toBeGreaterThan(at("staleModules("));
  expect(numbering).toBeLessThan(at("const stray = onlyPushedFiles("));
  expect(numbering).toBeLessThan(at("const shared = numberRefusal(mainIs, git);"));
  expect(numbering).toBeLessThan(at("const refused = roundRefused(given, mainIs, git);"));
  expect(at('if (numbering && git("rev-parse", "HEAD").out.trim() !== original && git("reset", "-q", "--keep", original).code !== 0) {')).toBeLessThan(at("const remade = [...new Set([...rebase(ledgersMerged), ...carried])];"));
  expect(at("    if (!ok) unnumber();")).toBeGreaterThan(pushedAt());
  expect(at("if (shared !== undefined) throw new Refused(shared);")).toBeLessThan(build);
  const regen = at("regen = beside(cmd, reactLog, env);");
  expect(regen).toBeGreaterThan(at('run("std", ["bun", "scripts/std-fresh.ts"]);'));
  function pushedAt() {
    return at('git("push", "-q", "origin", "HEAD:main")');
  }
  expect(regen).toBeLessThan(at('run("mutants", '));
  expect(regen).toBeLessThan(at('sh(["bun", "scripts/select.ts", "--push", ...asked], true)'));
  expect(regen).toBeLessThan(at("await checkBeside(() => beside(cmd, undefined), regen);"));
  const pushed = at('git("push", "-q", "origin", "HEAD:main")');
  expect(at("const unjudged = askJudged([\"unjudged\", base]) as Unjudged;")).toBeGreaterThan(at("await checkBeside("));
  expect(at("changedWhileChecked(settled,")).toBeGreaterThan(at("await checkBeside("));
  expect(at("changedWhileChecked(settled,")).toBeLessThan(pushed);
});

// The React regen beside a round's check runs the round's own link of the
// compiler built, which it's given, so it builds none: a build in the
// check relinked the checkout's as the port's `cargo check` ran it, and
// the push failed, "could not execute .. rust-js (No such file)"
// (#2317). A relink is the old file removed and a new one written: here
// mid-run, and what runs beside still runs the build the round made.
test("a round's React regen runs the round's own compiler, which a relink mid-port leaves", async () => {
  const dir = fixture("push-own-compiler");
  const built = (n: number) => {
    const compiler = join(dir, "target", "debug", "rust-js");
    mkdirSync(join(dir, "target", "debug"), { recursive: true });
    rmSync(compiler, { force: true });
    writeFileSync(compiler, `#!/bin/sh\necho build ${n}\n`);
    chmodSync(compiler, 0o755);
  };
  built(1);
  const { cmd, env } = portRegen(dir);
  expect(cmd).toEqual(["bun", "scripts/react-in-rust.ts", "regen"]);
  expect(env.RUST_JS_COMPILER).not.toBe(join(dir, "target", "debug", "rust-js"));
  const started = join(dir, "started");
  const log = join(dir, "regen.log");
  const it = beside(["sh", "-c", `touch "${started}"; sleep 0.3; "$RUST_JS_COMPILER"`], log, env);
  for (let i = 0; i < 250 && !existsSync(started); i++) await Bun.sleep(20);
  built(2);
  expect(await it.done).toBe(0);
  expect(readFileSync(log, "utf8")).toBe("build 1\n");
  // The next round's is of the build it made.
  expect(spawnSync(portRegen(dir).env.RUST_JS_COMPILER!).stdout.toString()).toBe("build 2\n");
});

// A run's own compiler is own-compiler.ts's alone: check:fast's, a push
// round's and the mutation runner's are its links, and no other script
// links the checkout's build by hand. A run gone without exiting leaves its
// folder, which the next run of its kind removes.
test("a run's own compiler is own-compiler.ts's, and a dead run's folder goes", () => {
  const linking = readdirSync(join(root, "scripts"))
    .filter((file) => file.endsWith(".ts") && readFileSync(join(root, "scripts", file), "utf8").match(/linkSync\(join\(root, "target", "debug", "rust-js"\)/))
    .sort();
  expect(linking).toEqual(["own-compiler.ts"]);
  for (const file of ["checkFast.ts", "push.ts", "mutations.ts"]) expect(readFileSync(join(root, "scripts", file), "utf8")).toContain('from "./own-compiler"');
  const dir = fixture("push-own-folder");
  const dead = join(dir, "target", "push", "999999999");
  mkdirSync(dead, { recursive: true });
  mkdirSync(join(dir, "target", "debug"), { recursive: true });
  writeFileSync(join(dir, "target", "debug", "rust-js"), "");
  expect(portRegen(dir).env.RUST_JS_COMPILER).toBe(join(dir, "target", "push", String(process.pid), "rust-js"));
  expect(existsSync(dead)).toBe(false);
});

// What would refuse a push minutes in, or at its end, refuses it first, in
// seconds (`fast`): push-guard's `undone`, the rule git's hook runs as it
// pushes, after the whole check; and the mutation catalog's tests of a
// `find` its code moved past or a test renamed, which check:fast reaches
// minutes in.
test("a push's fast phase runs first, push-guard's rule and the catalog's quick tests", () => {
  expect(phases.slice(0, 6)).toEqual(["turn", "rebase", "gate", "number", "fast", "build"]);
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  // Its wait for the machine's turn the line's first phase (#2516), the
  // line's writer's (`turnPhase`, test/leases.test.ts), and carried to push
  // run again, which takes none of its own (#2517).
  expect(source).toContain("phases: [...before.phases, ...turnPhase(), ...timed]");
  const main = source.slice(source.indexOf("async function main"));
  const at = (text: string) => main.indexOf(text);
  expect(at('undone(process.cwd(), base, "HEAD")')).toBeGreaterThan(0);
  expect(at('undone(process.cwd(), base, "HEAD")')).toBeLessThan(at('run("build"'));
  const fast = at('run("fast", ');
  expect(fast).toBeGreaterThan(0);
  expect(main.slice(fast, main.indexOf("\n", fast))).toContain("...FAST_TESTS]");
  expect(fast).toBeLessThan(at('run("build"'));
  // The mutation catalog's test file, whole: none of its tests picked; and the owners' table's.
  expect(FAST_TESTS).toEqual(["test/mutations.test.ts", "test/architecture-owners.test.ts"]);
});

// A round past a rebase spends again only what the commits it brought can
// change (worker-03 agent's health check, 2026-11-20: a push's second round 230 s).
// The mutants type-check again where they touch a Rust source, a mutation
// list or the toolchain; the sanity pass checks nothing where no test is
// reached by both the change and them, and says why.
test("a round past a rebase type-checks the mutants and checks the interaction only where the incoming commits can change them", () => {
  expect(mutantsAgain(undefined)).toBe(true);
  expect(mutantsAgain(["docs/guide/README.md", "test/corpus/x.rs", "crates/rust-js-program/src/runtime/iter.js"])).toBe(false);
  for (const file of ["crates/rust-js-lower/src/iterators.rs", "scripts/mutations/runtime/iter.ts", "Cargo.lock", "rust-toolchain.toml"]) expect([file, mutantsAgain(["docs/x.md", file])]).toEqual([file, true]);
  expect(sanitySkipped("none")).toBe("incoming reach nothing this change reaches");
  expect(sanitySkipped("none, map 57283d2aa 3 behind")).toBe("incoming reach nothing this change reaches");
  expect(sanitySkipped("some (3 files, 2 cases), map 57283d2aa 3 behind")).toBeUndefined();
  expect(sanitySkipped("capped 56 of 334 files in 45 s")).toBeUndefined();
});

// A round past a rebase runs the fast phase's tests again only where the
// commits it brought touch what they read: the catalog, a file a mutation
// names, the compiler's sources, the owners' table or the tests (#2258).
test("a round past a rebase runs the fast tests again only where the incoming commits touch what they read", () => {
  const named = new Set(["crates/rust-js-program/src/runtime/iter.js", "tooling/cli.js"]);
  expect(fastAgain(undefined, named)).toBe(true);
  expect(fastAgain([], named)).toBe(false);
  expect(fastAgain(["docs/guide/README.md", "test/corpus/x.rs", "test/corpus/x.js", "TESTS.md"], named)).toBe(false);
  for (const file of ["crates/rust-js-lower/src/iterators.rs", "crates/rust-js-program/src/runtime/iter.js", "tooling/cli.js", "scripts/mutations/runtime/iter.ts", "scripts/mutations.ts", "docs/architecture.md", "scripts/owners.ts", ...FAST_TESTS])
    expect([file, fastAgain([file], named)]).toEqual([file, true]);
});

// std/'s generated files, its runtime, compiled modules, maps, manifest
// and entry, are made again on a rebase's conflict, never merged by hand;
// its crate, README and package.json are written by hand (#2259).
test("a rebase's conflict in std/'s generated files is made again, one in what's written by hand stops", () => {
  for (const file of ["std/runtime.js", "std/iter.js", "std/iter.js.map", "std/manifest.json", "std/compiled-std.json", "std/index.d.ts", "std/index.js"]) expect([file, stdGenerated(file)]).toEqual([file, true]);
  for (const file of ["std/lib.rs", "std/README.md", "std/package.json", "crates/rust-js-program/src/runtime/flat_map.js", "std/sub/x.js"]) expect([file, stdGenerated(file)]).toEqual([file, false]);
  expect(remakeable(["std/runtime.js", "std/iter.js", "docs/readability.txt"])).toBe(true);
  expect(remakeable(["std/runtime.js", "std/lib.rs"])).toBe(false);
});

// Which of std/'s files are generated is scripts/std.ts's, which writes
// them: what it writes of the committed manifest is each generated file
// std/ holds, and .gitattributes marks exactly those `-merge`, a module
// std hasn't yet too. std/compiled-std.json, which it writes, was merged
// line by line by git, into a catalogue no compiler wrote (#2640). Git
// asks the attributes in a repository of the test's own, as a mutation's
// copy of the tree is none.
test("std/'s generated files are what `bun run std` writes, and .gitattributes marks exactly them `-merge`", () => {
  const manifest = JSON.parse(readFileSync(join(root, "std", "manifest.json"), "utf8"));
  const held = readdirSync(join(root, "std"), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => `std/${entry.name}`);
  expect(stdWritten(manifest).sort()).toEqual(held.filter(stdGenerated).sort());
  const dir = fixture("push-std-attributes");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, ".gitattributes"), readFileSync(join(root, ".gitattributes"), "utf8"));
  const asked = [...held, "std/fmt.js", "std/fmt.js.map", "std/fmt.d.ts", "std/other.json"];
  expect(held).toContain("std/lib.rs");
  const attributes = spawnSync("git", ["check-attr", "merge", "--", ...asked], { cwd: dir, encoding: "utf8" }).stdout;
  const unmerged = attributes.split("\n").filter((line) => line.endsWith(": merge: unset")).map((line) => line.slice(0, -": merge: unset".length));
  expect(unmerged.sort()).toEqual(asked.filter(stdGenerated).sort());
});

// `bun run std` ends std/ as it writes it: its entry of its manifest, and
// a generated file it no longer writes, a module std's crate dropped,
// removed, which a rebase's resolution as main's keeps (#2640); what's
// written by hand is left.
test("std/ made again holds what it writes alone, a module it no longer has removed", () => {
  const dir = fixture("push-std-finished");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "std"), { recursive: true });
  writeFileSync(join(dir, "std", "manifest.json"), JSON.stringify({ modules: [{ file: "iter.js" }] }));
  for (const name of ["iter.js", "iter.js.map", "old.js", "old.js.map", "runtime.js", "compiled-std.json", "index.d.ts", "lib.rs", "README.md", "package.json"]) writeFileSync(join(dir, "std", name), name);
  expect(finishStd(join(dir, "std"))).toEqual(["std/old.js", "std/old.js.map"]);
  expect(readdirSync(join(dir, "std")).sort()).toEqual(["README.md", "compiled-std.json", "index.d.ts", "index.js", "iter.js", "iter.js.map", "lib.rs", "manifest.json", "package.json", "runtime.js"]);
  expect(readFileSync(join(dir, "std", "index.js"), "utf8")).toContain('export * from "./iter.js";');
});

// A rebase's std/ is made again as `bun run std` makes it: its second
// build links the manifest and catalogue it wrote into the compiler,
// which std-fresh and the React gate then run. `bun scripts/std.ts` alone
// left the round's compiler with main's built in (#2640).
test("std/ is made again past a rebase by `bun run std`, whose last step builds the compiler again", () => {
  expect(STD_REMADE_BY).toEqual(["bun", "run", "std"]);
  const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  expect(scripts.std!.endsWith("bun scripts/std.ts && cargo build")).toBe(true);
});

// std/ made again each round, and where it differs from what's committed,
// a rebase's resolution as main's or the change's own left stale,
// committed on top in a commit of its own that says why: a push refused a
// stale std/, naming `bun run std`, which it could run itself (#2660).
test("a round makes std/ again and commits what differs on top, its own commit naming why", () => {
  const dir = fixture("push-std-made");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "std"), { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, env, encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "std", "runtime.js"), "old\n");
  writeFileSync(join(dir, "std", "old.js"), "old\n");
  writeFileSync(join(dir, "own.txt"), "own\n");
  git("add", "-A");
  git("commit", "-q", "-m", "change");
  const change = git("rev-parse", "HEAD");
  // A recipe that writes std/ as its sources make it: one file changed,
  // one new, one gone.
  const recipe = ["sh", "-c", "printf 'new\\n' > std/runtime.js && printf 'x\\n' > std/iter.js && rm -f std/old.js"];
  const was = { ...process.env };
  Object.assign(process.env, env);
  try {
    const why = stdWhy(["docs/x.md"]);
    expect(why).toBe("the change's std/ wasn't what its sources make");
    expect(stdWhy(["std/runtime.js", "test/x.txt", "std/iter.js"])).toBe("the rebase took main's side of std/runtime.js, std/iter.js");
    const made = madeStd(why, dir, recipe)!;
    expect(made.files).toEqual(["std/iter.js", "std/old.js", "std/runtime.js"]);
    expect(made.commit).toBe(git("rev-parse", "HEAD"));
    // Its own commit, on top of the change's, which it leaves as it was.
    expect(git("rev-parse", "HEAD~1")).toBe(change);
    expect(git("log", "-1", "--format=%B")).toBe(stdMessage(why, made.files).trim());
    expect(stdMessage(why, made.files).split("\n")[0]).toBe("chore(std): std/ made again by `bun run std`, as the pushed tree's sources make it");
    expect(stdMessage(why, made.files)).toContain(`Written by \`bun run push\`: ${why}. Made again: ${made.files.join(", ")}.`);
    expect(git("show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual(["std/iter.js", "std/old.js", "std/runtime.js"]);
    expect(git("status", "--porcelain")).toBe("");
    // std/ as its sources make it: nothing to commit, no commit.
    expect(madeStd(why, dir, recipe)).toBeUndefined();
    expect(git("rev-parse", "HEAD")).toBe(made.commit);
    // A recipe that fails refuses the push, saying why it ran.
    expect(() => madeStd(why, dir, ["sh", "-c", "echo broken >&2; exit 3"])).toThrow(`std/ couldn't be made again (${why}):\nbroken`);
  } finally {
    for (const key of Object.keys(env)) if (!(key in was)) delete process.env[key];
  }
  // Each round's std phase makes it, not only one past a rebase that
  // resolved std/ as main's, and says why from what the rebase resolved.
  const push = readFileSync(join(root, "scripts/push.ts"), "utf8");
  expect(push).toContain("        const made = madeStd(stdWhy(remade));\n");
  expect(push.indexOf("const made = madeStd(stdWhy(remade));")).toBeGreaterThan(push.indexOf('run("build", ["cargo", "build", "--quiet"]);'));
  expect(push.indexOf("const made = madeStd(stdWhy(remade));")).toBeLessThan(push.indexOf('phase("std");'));
});

// A constructed conflict: main and the change each write std/runtime.js
// and std/iter.js, and the change a file of its own; the rebase takes
// main's std/, which the round makes again after its build, and goes on,
// the change's own file kept. One in std/lib.rs stops it, aborted (#2259).
// Main's side is taken whole, a file it deleted too: `checkout --ours` of
// one failed, and the change's copy was kept (#2640).
test("a rebase with std/'s generated files in conflict goes on, main's taken; one in std/lib.rs is aborted", () => {
  const dir = fixture("push-std-conflict");
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd: string, ...args: string[]) => {
    const p = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
    return p.stdout;
  };
  const write = (cwd: string, file: string, text: string) => {
    spawnSync("mkdir", ["-p", join(cwd, file, "..")]);
    writeFileSync(join(cwd, file), text);
  };
  const was = process.cwd();
  // `rebase()` commits as the process's environment says: CI's runner
  // has no identity of its own, and its `rebase --continue` failed there.
  const identity = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] as const;
  const before = identity.map((key) => process.env[key]);
  for (const key of identity) process.env[key] = env[key];
  // A side's `null` deletes the file.
  const setUp = (name: string, generated: string[], [base, ours, theirs]: [string, string | null, string | null] = ["base\n", "main\n", "change\n"]) => {
    const origin = join(dir, `${name}.git`);
    const main = join(dir, `${name}-main`);
    const work = join(dir, `${name}-work`);
    rmSync(origin, { recursive: true, force: true });
    rmSync(main, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
    const side = (cwd: string, file: string, text: string | null) => (text === null ? git(cwd, "rm", "-q", file) : write(cwd, file, text));
    git(dir, "init", "-q", "--bare", "-b", "main", origin);
    git(dir, "clone", "-q", origin, main);
    for (const file of generated) write(main, file, base);
    write(main, ".gitattributes", readFileSync(join(root, ".gitattributes"), "utf8"));
    git(main, "add", "-A");
    git(main, "commit", "-q", "-m", "base");
    git(main, "push", "-q", "origin", "HEAD:main");
    git(dir, "clone", "-q", origin, work);
    for (const file of generated) side(main, file, ours);
    git(main, "commit", "-q", "-am", "main");
    git(main, "push", "-q", "origin", "HEAD:main");
    for (const file of generated) side(work, file, theirs);
    write(work, "own.txt", "own\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "change");
    return work;
  };
  try {
    const work = setUp("generated", ["std/runtime.js", "std/iter.js"]);
    process.chdir(work);
    expect(rebase().sort()).toEqual(["std/iter.js", "std/runtime.js"]);
    expect(existsSync(join(work, ".git", "rebase-merge"))).toBe(false);
    expect(readFileSync(join(work, "std/runtime.js"), "utf8")).toBe("main\n");
    expect(readFileSync(join(work, "own.txt"), "utf8")).toBe("own\n");
    expect(git(work, "log", "--format=%s").trim().split("\n")).toEqual(["change", "main", "base"]);
    // Each side a line of its own, which a line merge would join into a
    // std/ no compiler wrote: .gitattributes' `-merge` makes it a conflict.
    const apart = setUp("apart", ["std/runtime.js"], ["a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n"]);
    process.chdir(apart);
    expect(rebase()).toEqual(["std/runtime.js"]);
    expect(readFileSync(join(apart, "std/runtime.js"), "utf8")).toBe("A\nb\nc\n");
    // A module main deleted and the change wrote again: deleted, as main has it.
    const gone = setUp("gone", ["std/old.js"], ["base\n", null, "change\n"]);
    process.chdir(gone);
    expect(rebase()).toEqual(["std/old.js"]);
    expect(existsSync(join(gone, "std/old.js"))).toBe(false);
    expect(git(gone, "ls-files", "std").trim()).toBe("");
    expect(git(gone, "status", "--porcelain", "--untracked-files=no").trim()).toBe("");
    // One the change deleted and main wrote again: main's, which `bun run
    // std` then removes, as it writes no such module (`finishStd`).
    const dropped = setUp("dropped", ["std/old.js"], ["base\n", "main\n", null]);
    process.chdir(dropped);
    expect(rebase()).toEqual(["std/old.js"]);
    expect(readFileSync(join(dropped, "std/old.js"), "utf8")).toBe("main\n");
    // The commit of std/ a round made again (`madeStd`), on top: a later
    // rebase that takes main's side of each of its files drops it as
    // empty and goes on, and the round makes it again.
    const made = setUp("made", ["std/runtime.js"]);
    write(made, "std/runtime.js", "made\n");
    git(made, "commit", "-q", "-am", "std made again");
    process.chdir(made);
    expect(rebase()).toEqual(["std/runtime.js"]);
    expect(existsSync(join(made, ".git", "rebase-merge"))).toBe(false);
    expect(git(made, "log", "--format=%s").trim().split("\n")).toEqual(["change", "main", "base"]);
    expect(readFileSync(join(made, "std/runtime.js"), "utf8")).toBe("main\n");
    const crate = setUp("crate", ["std/lib.rs"]);
    process.chdir(crate);
    const at = git(crate, "log", "-1", "--format=%h %s").trim();
    expect(() => rebase()).toThrow(`the rebase stopped on a conflict at ${at}, aborted: std/lib.rs, yours to merge`);
    expect(existsSync(join(crate, ".git", "rebase-merge"))).toBe(false);
  } finally {
    process.chdir(was);
    identity.forEach((key, at) => (before[at] === undefined ? delete process.env[key] : (process.env[key] = before[at])));
  }
});

// A rebase of two commits, the first in conflict in std/runtime.js alone,
// which it resolves, the second there and in a page written by hand: the
// whole rebase aborted, the branch as it was, and the refusal names the
// commit it stopped at, the page as its author's to merge, and std/ as
// what push makes again, with how to finish it by hand. #2509's said all
// three files alike, std/runtime.js among those to merge (#2640).
test("a rebase that conflicts in a file written by hand beside std/ is aborted, naming which is whose", () => {
  const dir = fixture("push-mixed-conflict");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd: string, ...args: string[]) => {
    const p = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
    return p.stdout;
  };
  const write = (cwd: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(cwd, file, ".."), { recursive: true });
      writeFileSync(join(cwd, file), text);
    }
    git(cwd, "add", "-A");
  };
  const origin = join(dir, "origin.git");
  const main = join(dir, "main");
  const work = join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, main);
  write(main, { ".gitattributes": readFileSync(join(root, ".gitattributes"), "utf8"), "std/runtime.js": "base\n", "docs/guide/page.md": "base\n" });
  git(main, "commit", "-q", "-m", "base");
  git(main, "push", "-q", "origin", "HEAD:main");
  git(dir, "clone", "-q", origin, work);
  write(main, { "std/runtime.js": "main\n", "docs/guide/page.md": "main\n" });
  git(main, "commit", "-q", "-m", "main");
  git(main, "push", "-q", "origin", "HEAD:main");
  write(work, { "std/runtime.js": "one\n", "own.txt": "own\n" });
  git(work, "commit", "-q", "-m", "one");
  write(work, { "std/runtime.js": "two\n", "docs/guide/page.md": "two\n" });
  git(work, "commit", "-q", "-m", "two");
  const at = git(work, "log", "-1", "--format=%h %s").trim();
  const was = process.cwd();
  const identity = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] as const;
  const before = identity.map((key) => process.env[key]);
  for (const key of identity) process.env[key] = env[key];
  try {
    process.chdir(work);
    expect(() => rebase()).toThrow(
      `the rebase stopped on a conflict at ${at}, aborted: docs/guide/page.md, yours to merge; std/runtime.js, which push resolves where they're a step's only conflicts: take either side, and once the rebase is done, \`bun run std\` and commit`,
    );
    expect(existsSync(join(work, ".git", "rebase-merge"))).toBe(false);
    expect(git(work, "log", "--format=%s").trim().split("\n")).toEqual(["two", "one", "base"]);
    expect(readFileSync(join(work, "std/runtime.js"), "utf8")).toBe("two\n");
  } finally {
    process.chdir(was);
    identity.forEach((key, at) => (before[at] === undefined ? delete process.env[key] : (process.env[key] = before[at])));
  }
});

// Two changes that each add a ledger's entry at one place conflicted on
// every concurrent pair, and a conflicted rebase ran the whole check again:
// dev-loop.md's Active table (#2472's push twice, #2608's), a mutation
// list's end (library.ts' and clones.ts', 2026-11-22 and 2026-11-27).
// The rebase merges each by its ledger (scripts/ledgers.ts) where git's
// driver isn't named, as in a fresh clone, and says which it merged.
test("a rebase of two changes that each add a ledger's entry at one place lands both, as main has them landed one after the other", () => {
  const dir = fixture("push-ledger-conflict");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd: string, ...args: string[]) => {
    const p = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
    return p.stdout;
  };
  const write = (cwd: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(cwd, file, ".."), { recursive: true });
      writeFileSync(join(cwd, file), text);
    }
  };
  const was = process.cwd();
  const identity = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] as const;
  const before = identity.map((key) => process.env[key]);
  for (const key of identity) process.env[key] = env[key];
  const loop = (...rows: string[]) => `## Active\n\n| Speed-up | Before | After | How | Where |\n|---|---|---|---|---|\n${rows.map((row) => `${row}\n`).join("")}| older | a | b | c | d |\n`;
  const entry = (name: string) => `  {\n    name: "${name}",\n    breaks: "",\n    file: "crates/a.rs",\n    find: "a",\n    replace: "b",\n    tests: ["test/a.test.ts"],\n  },\n`;
  const list = (...names: string[]) => `import type { Mutation } from "../mutations";\nexport const mutations: Mutation[] = [\n${names.map(entry).join("")}];\n`;
  const setUp = (name: string, base: Record<string, string>, main: Record<string, string>, change: Record<string, string>) => {
    const origin = join(dir, `${name}.git`);
    const [ahead, work] = [join(dir, `${name}-main`), join(dir, `${name}-work`)];
    git(dir, "init", "-q", "--bare", "-b", "main", origin);
    git(dir, "clone", "-q", origin, ahead);
    write(ahead, { ".gitattributes": readFileSync(join(root, ".gitattributes"), "utf8"), ...base });
    git(ahead, "add", "-A");
    git(ahead, "commit", "-q", "-m", "base");
    git(ahead, "push", "-q", "origin", "HEAD:main");
    git(dir, "clone", "-q", origin, work);
    write(ahead, main);
    git(ahead, "commit", "-q", "-am", "main");
    git(ahead, "push", "-q", "origin", "HEAD:main");
    write(work, change);
    git(work, "commit", "-q", "-am", "change");
    return work;
  };
  try {
    const files = { "docs/dev-loop.md": loop(), "scripts/mutations/a.ts": list("first") };
    const work = setUp("ledgers", files, { "docs/dev-loop.md": loop("| main's | a | b | c | d |"), "scripts/mutations/a.ts": list("first", "main's") }, { "docs/dev-loop.md": loop("| mine | a | b | c | d |"), "scripts/mutations/a.ts": list("first", "mine") });
    process.chdir(work);
    const merged = new Set<string>();
    expect(rebase(merged)).toEqual([]);
    expect([...merged].sort()).toEqual(["docs/dev-loop.md", "scripts/mutations/a.ts"]);
    expect(existsSync(join(work, ".git", "rebase-merge"))).toBe(false);
    expect(readFileSync(join(work, "docs/dev-loop.md"), "utf8")).toBe(loop("| mine | a | b | c | d |", "| main's | a | b | c | d |"));
    expect(readFileSync(join(work, "scripts/mutations/a.ts"), "utf8")).toBe(list("first", "main's", "mine"));
    expect(git(work, "log", "--format=%s").trim().split("\n")).toEqual(["change", "main", "base"]);
    // A row each side changed is the change's author's, named so.
    const both = setUp("both", files, { "docs/dev-loop.md": loop().replace("| older | a", "| older | A") }, { "docs/dev-loop.md": loop().replace("| older | a", "| older | á") });
    process.chdir(both);
    expect(() => rebase()).toThrow("the rebase stopped on a conflict in docs/dev-loop.md beyond its tables' rows, or in a row each side changed, aborted");
    expect(existsSync(join(both, ".git", "rebase-merge"))).toBe(false);
  } finally {
    process.chdir(was);
    identity.forEach((key, at) => (before[at] === undefined ? delete process.env[key] : (process.env[key] = before[at])));
  }
});

// A refused rebase names how to finish each ledger by hand, and a push's
// line names the ledgers its rebases merged (#2642). A round past a merged
// mutation list isn't carried on from with the list left out of its
// patches: the merge changed what the round's mutations judged.
test("a refused rebase names --resolve for each ledger, a push's line names those it merged, and a merged mutation list isn't left out of a round's patches", () => {
  expect(conflictRefusal(["docs/guide/page.md", "docs/dev-loop.md", "TESTS.md"], "abc1234 two")).toBe(
    "the rebase stopped on a conflict at abc1234 two, aborted: docs/guide/page.md, yours to merge; docs/dev-loop.md, TESTS.md, which push resolves where they're a step's only conflicts: merge each as push does, `bun scripts/ledgers.ts --resolve <file>`, as the step stops on it",
  );
  expect(mergedSaid("some (3 files, 2 cases)", [])).toBe("some (3 files, 2 cases)");
  expect(mergedSaid("some (3 files, 2 cases)", ["docs/dev-loop.md", "TESTS.md"])).toBe("some (3 files, 2 cases) [ledgers merged: docs/dev-loop.md, TESTS.md]");
  expect(mergedSaid("some (3 files, 2 cases)", [], ["abc123456"])).toBe("some (3 files, 2 cases) [std/ made again: abc123456]");
  expect(mergedSaid("none", ["TESTS.md"], ["abc123456"])).toBe("none [ledgers merged: TESTS.md] [std/ made again: abc123456]");
  expect(givenMerged(againEnv({}, undefined, undefined, [], undefined, ["docs/dev-loop.md", "TESTS.md"]))).toEqual(["docs/dev-loop.md", "TESTS.md"]);
  expect(givenMerged({})).toEqual([]);
  const section = (file: string) => [`diff --git a/${file} b/${file}`, "--- a/x", "+++ b/x", "@@ -1 +1 @@", "-a", "+b"];
  const log = ["commit 1", "", ...section("docs/dev-loop.md"), ...section("scripts/mutations/a.ts"), ...section("TESTS.md"), ...section("src/a.ts")].join("\n");
  expect(withoutRemade(log)).toBe(["commit 1", "", ...section("scripts/mutations/a.ts"), ...section("src/a.ts")].join("\n"));
});

// A rebase that stops with no conflict to resolve, a step git can't
// commit, is refused and aborted, never returned as done: it left a rebase
// stopped, and the push pushed `origin/main` as it was (2026-11-21).
test("a rebase that stops with no conflict to resolve is refused and aborted", () => {
  const dir = fixture("push-rebase-stopped");
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd: string, ...args: string[]) => {
    const p = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
    return p.stdout;
  };
  const origin = join(dir, "origin.git");
  const main = join(dir, "main");
  const work = join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, main);
  writeFileSync(join(main, "a.txt"), "a\n");
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "a");
  git(main, "push", "-q", "origin", "HEAD:main");
  git(dir, "clone", "-q", origin, work);
  writeFileSync(join(main, "b.txt"), "main\n");
  git(main, "add", "-A");
  git(main, "commit", "-q", "-m", "b");
  git(main, "push", "-q", "origin", "HEAD:main");
  writeFileSync(join(work, "c.txt"), "change\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "c");
  // A file of the working tree in the way of the incoming one, untracked.
  writeFileSync(join(work, "b.txt"), "in the way\n");
  const was = process.cwd();
  try {
    process.chdir(work);
    expect(() => rebase()).toThrow("the rebase stopped with no conflict to resolve, aborted");
    expect(existsSync(join(work, ".git", "rebase-merge"))).toBe(false);
    expect(git(work, "log", "--format=%s").trim().split("\n")).toEqual(["c", "a"]);
  } finally {
    process.chdir(was);
  }
});

// A rebase that changes a module the push has loaded runs push again from
// the rebased tree: its lazily imported, rebased modules met the loaded
// one's old exports, "Export named 'lockHeld' not found" (#2275). One not
// loaded yet loads as rebased; the install's manifests always count.
test("a rebase that changes what push has loaded runs it again, its line its own", () => {
  const loaded = loadedModules();
  expect(loaded).toContain("scripts/push.ts");
  expect(loaded).toContain("scripts/leases.ts");
  expect(staleModules(["scripts/leases.ts", "scripts/disk.ts", "src/lib.rs"], ["scripts/push.ts", "scripts/leases.ts"])).toEqual(["scripts/leases.ts"]);
  expect(staleModules(["scripts/disk.ts", "test/corpus/a.rs"], ["scripts/push.ts", "scripts/leases.ts"])).toEqual([]);
  expect(staleModules(["bun.lock", "package.json"], [])).toEqual(["bun.lock", "package.json"]);
  // The run again times itself, writing the one line.
  expect(againEnv({ RUST_JS_TIMED_BY: "push", RUST_JS_TIMED_OTHERS: "1", RUST_JS_AGENT: "a" })).toEqual({ RUST_JS_AGENT: "a" });
  // Asked right after each rebase, before anything it runs reads a module.
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const at = source.indexOf('      const remade = [...new Set([...rebase(ledgersMerged), ...carried])];\n      carried = [];\n      noteHead();\n      phase("rebase");\n');
  expect(at).toBeGreaterThan(0);
  expect(source.indexOf("staleModules(", at)).toBeLessThan(source.indexOf("fastAgain(since, named)", at));
});

// Push run again from the rebased tree carries on from the round before it
// (#2286): it checked everything again, 34 minutes of checks for one push.
// Only from a round that's its own: the old base an ancestor of the new,
// the tree clean, the branch's commits patch for patch those checked, as
// a rebase rewrites them; a forged or stale round is a full check.
test("push run again carries on from its round only where the round is its own", () => {
  const dir = fixture("push-round");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Every call of this repository's own, never one above it (#2279).
  const env = { ...process.env, GIT_DIR: join(dir, ".git"), GIT_WORK_TREE: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const ok = (...args: string[]) => {
    const done = git(...args);
    expect(done.code, done.out).toBe(0);
    return done.out.trim();
  };
  ok("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "a\n");
  ok("add", "a.txt");
  ok("commit", "-q", "-m", "base");
  const b1 = ok("rev-parse", "HEAD");
  ok("switch", "-q", "-c", "branch");
  writeFileSync(join(dir, "b.txt"), "the change\n");
  ok("add", "b.txt");
  ok("commit", "-q", "-m", "change");
  const h1 = ok("rev-parse", "HEAD");
  ok("switch", "-q", "main");
  writeFileSync(join(dir, "c.txt"), "incoming\n");
  ok("add", "c.txt");
  ok("commit", "-q", "-m", "incoming");
  const b2 = ok("rev-parse", "HEAD");
  ok("switch", "-q", "branch");
  ok("rebase", "-q", "main");
  expect(ok("rev-parse", "HEAD")).not.toBe(h1);
  // Its own round: carried on from, its sanity pass of what came in.
  expect(roundRefused({ checked: h1, base: b1 }, b2, git)).toBeUndefined();
  // Forged: a commit it didn't check.
  expect(roundRefused({ checked: b2, base: b1 }, b2, git)).toEqual({ why: "its commits aren't patch for patch those its round checked", full: false });
  // Stale: a base past this one.
  expect(roundRefused({ checked: h1, base: b2 }, b1, git)).toMatchObject({ full: true, why: expect.stringContaining("isn't an ancestor") });
  // A change in the tree.
  writeFileSync(join(dir, "b.txt"), "changed since\n");
  expect(roundRefused({ checked: h1, base: b1 }, b2, git)).toEqual({ why: "its tree has a change", full: true });
  ok("checkout", "--", "b.txt");
  // The round given through the environment, and none where none passed.
  const round = { checked: h1, base: b1, react: b1 };
  expect(givenRound(againEnv({ RUST_JS_TIMED_BY: "push" }, round))).toEqual(round);
  expect(givenRound(againEnv({ RUST_JS_PUSH_ROUND: "x:y:" }))).toBeUndefined();
  // Taken up past the rebase and its numbering, which it's held to (#2641),
  // before the selection asks the rebase's commits since its base, so its
  // round is a sanity pass.
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const taken = source.indexOf("({ checked, base: checkedBase, react: reactBase, said: carry } = carryOn(given, refused));");
  const rebased = source.indexOf('      const remade = [...new Set([...rebase(ledgersMerged), ...carried])];\n      carried = [];\n      noteHead();\n      phase("rebase");\n');
  expect(rebased).toBeGreaterThan(0);
  expect(taken).toBeGreaterThan(source.indexOf('phase("number");'));
  expect(taken).toBeLessThan(source.indexOf("const since = checkedBase"));
});

// A rebase that resolved a file mechanically, std/'s generated files taken
// as main's and a ratchet's lower count, rewrote the change's patches by
// itself, and push run again checked everything again: "its commits aren't
// patch for patch those its round checked" (#2484). The patches leave those
// files out, push's own writes, which their own phases make and check
// again; any other file's difference is still refused, and that refusal is
// the sanity pass a round past a rebase runs, with nothing of the round's
// own work reused, not a full check.
test("push run again carries on past a rebase's mechanical merge, and a refused carry is a sanity pass", () => {
  const dir = fixture("push-round-remade");
  rmSync(dir, { recursive: true, force: true });
  for (const sub of ["std", "test", "src"]) mkdirSync(join(dir, sub), { recursive: true });
  const env = { ...process.env, GIT_DIR: join(dir, ".git"), GIT_WORK_TREE: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const ok = (...args: string[]) => {
    const done = git(...args);
    expect(done.code, done.out).toBe(0);
    return done.out.trim();
  };
  const commit = (files: Record<string, string>, message: string) => {
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    ok("add", "-A");
    ok("commit", "-q", "-m", message);
    return ok("rev-parse", "HEAD");
  };
  ok("init", "-q", "-b", "main");
  const b1 = commit({ "src/a.rs": "fn a() {\n    1;\n}\n", "std/runtime.js": "const one = 1;\n", "test/sig-binders.txt": "src/a.rs\t3\n" }, "base");
  // The change: a function's body, a helper of std/'s and a ratchet lowered.
  ok("switch", "-q", "-c", "change");
  const changed = "fn a() {\n    2;\n}\n";
  const h1 = commit({ "src/a.rs": changed, "std/runtime.js": "const one = 1;\nconst two = 2;\n", "test/sig-binders.txt": "src/a.rs\t2\n" }, "change");
  // `main` moves on, std/ and the ratchet each its own way.
  ok("switch", "-q", "main");
  const b2 = commit({ "std/runtime.js": "const one = 1;\nconst three = 3;\n", "test/sig-binders.txt": "src/a.rs\t1\n" }, "incoming");
  // The change rebased as push resolves it: std/ as main's, to be made
  // again, and the ratchet's lower count, which is main's.
  ok("switch", "-q", "-c", "rebased");
  commit({ "src/a.rs": changed }, "change");
  expect(roundRefused({ checked: h1, base: b1 }, b2, git)).toBeUndefined();
  // And after push's own write: std/ made again, a commit of its own on
  // top (`madeStd`), which holds nothing else, so its patch is none.
  writeFileSync(join(dir, "std/runtime.js"), "const one = 1;\nconst three = 3;\nconst two = 2;\n");
  ok("commit", "-q", "-a", "-m", "std made again");
  expect(roundRefused({ checked: h1, base: b1 }, b2, git)).toBeUndefined();
  // The sections left out are those files' alone, whole.
  const log = withoutRemade(git("log", "-p", "--no-renames", "--format=commit %H", `${b1}..${h1}`).out);
  expect(log).toContain("diff --git a/src/a.rs b/src/a.rs");
  expect(log).toContain(`commit ${h1}`);
  expect(log).not.toContain("std/runtime.js");
  expect(log).not.toContain("sig-binders");
  // A hand-written file's resolution differs: refused, but not whole.
  ok("switch", "-q", "-c", "edited", b2);
  commit({ "src/a.rs": "fn a() {\n    3;\n}\n" }, "change");
  const refused = roundRefused({ checked: h1, base: b1 }, b2, git);
  expect(refused).toEqual({ why: "its commits aren't patch for patch those its round checked", full: false });
  // Carried: the round's commit, base and React gate, so its fast tests,
  // mutants and port are reused where the rebase's commits reach nothing
  // they read.
  const round = { checked: h1, base: b1, react: b1 };
  expect(carryOn(round, undefined)).toEqual({ checked: h1, base: b1, react: b1, said: "carried" });
  // Refused for its patches: the sanity pass over what came in since the
  // commit checked, `--sanity=<checked>`, each phase of the round run again.
  expect(carryOn(round, refused)).toEqual({ checked: h1, base: "", said: "refused (its commits aren't patch for patch those its round checked)" });
  // Refused whole: a full check.
  expect(carryOn(round, { why: "its tree has a change", full: true })).toEqual({ checked: "", base: "", said: "refused (its tree has a change)" });
  // Each round past a rebase says how it came by the one before.
  expect(roundSaid("check", undefined, "all (x)")).toBe("check all (x)");
  expect(roundSaid("sanity", "carried", "some (3 files, 2 cases)")).toBe("sanity carried some (3 files, 2 cases)");
  expect(roundSaid("check", "refused (its tree has a change)", "all (x)")).toBe("check refused (its tree has a change) all (x)");
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  expect(source).toContain("rounds.push(roundSaid(name, carry, selection));");
});

// What a rebase resolved as main's is carried into push run again from the
// rebased tree, whose own rebase finds nothing left to resolve: std/ made
// again there from the rebased tree, not main's text kept, which dropped a
// helper the change added, `$provided` (#2417).
test("push run again makes again what its rebase resolved as main's", () => {
  const remade = ["std/runtime.js", "std/iter.js", "docs/readability.txt"];
  expect(givenRemade(againEnv({}, undefined, undefined, remade))).toEqual(remade);
  // Only what the run before it said: none carried from further back.
  expect(givenRemade(againEnv({ RUST_JS_PUSH_REMADE: "std/runtime.js" }))).toEqual([]);
  expect(givenRemade({})).toEqual([]);
  // And push carries it: its first round makes them again with its own
  // rebase's, and the run again is given them.
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  expect(source).toContain("const remade = [...new Set([...rebase(ledgersMerged), ...carried])];");
  expect(source).toContain("againEnv(process.env, round, took, remade, original, [...ledgersMerged])");
});

// Push run again writes the one line of the push, its parent's time and
// phases in it: 0851a9307's said 740 s of some 2,100 s, the parent's two
// checks on no line.
test("push run again counts the time and phases of the push before it", () => {
  const before = { seconds: 612.4, phases: [["rebase", 3], ["check", 595]] as [string, number][] };
  expect(givenBefore(againEnv({ RUST_JS_TIMED_BY: "push" }, undefined, before))).toEqual(before);
  expect(givenBefore(againEnv({ RUST_JS_PUSH_BEFORE: JSON.stringify(before) }))).toEqual({ seconds: 0, phases: [] });
  expect(givenBefore({ RUST_JS_PUSH_BEFORE: "torn" })).toEqual({ seconds: 0, phases: [] });
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  expect(source).toContain("started: started - before.seconds * 1000, phases: [...before.phases, ...timed]");
});

// A push the server refused because `main` moved while it was pushed, in
// git's pre-push hook's minutes, is rebased and checked again, as a move
// seen before it is: its sanity pass, not a whole check (#2338). Both facts,
// the server's refusal of the ref and `main` moved: a hook's refusal that
// meets a move by chance is refused, as is a refusal with `main` where it was.
test("a push refused as main moved under it is checked again; any other refusal is refused", () => {
  const lock = "To github.com:o/r.git\n ! [remote rejected]     HEAD -> main (cannot lock ref 'refs/heads/main': is at 2cd281abf but expected 66a035ec4)\nerror: failed to push some refs";
  const behind = "To github.com:o/r.git\n ! [rejected]        HEAD -> main (fetch first)\nerror: failed to push some refs";
  const stale = " ! [rejected]        HEAD -> main (non-fast-forward)";
  const hook = "push: the guard refused: a file no commit changes\nerror: failed to push some refs to 'github.com:o/r.git'";
  expect(movedWhilePushed(1, lock, "66a035ec4", "2cd281abf")).toBe(true);
  expect(movedWhilePushed(1, behind, "66a035ec4", "2cd281abf")).toBe(true);
  expect(movedWhilePushed(1, stale, "66a035ec4", "2cd281abf")).toBe(true);
  expect(movedWhilePushed(1, hook, "66a035ec4", "2cd281abf")).toBe(false);
  expect(movedWhilePushed(1, lock, "66a035ec4", "66a035ec4")).toBe(false);
  expect(movedWhilePushed(0, lock, "66a035ec4", "2cd281abf")).toBe(false);
});

// A push pushes its commits, but its check saw the tree: a file written
// while it ran, though put back, or one made meanwhile, was what it built
// and tested, so it's refused (#2415).
test("a push refuses a tree written while it was checked, though put back", () => {
  const settled = { at: 1000, untracked: new Set(["notes.txt"]) };
  const tracked = (at: number) => new Map([["src/a.rs", 900], ["crates/b.rs", at]]);
  // Untouched since it settled: nothing.
  expect(changedWhileChecked(settled, tracked(900), new Map([["notes.txt", 950]]))).toEqual([]);
  // A tracked file written since, its content as it was or not.
  expect(changedWhileChecked(settled, tracked(1001), new Map([["notes.txt", 950]]))).toEqual(["crates/b.rs"]);
  // An untracked file made since, and one there before but written since.
  expect(changedWhileChecked(settled, tracked(900), new Map([["notes.txt", 950], ["test/corpus/new_case.rs", 1200]]))).toEqual(["test/corpus/new_case.rs"]);
  expect(changedWhileChecked(settled, tracked(900), new Map([["notes.txt", 1100]]))).toEqual(["notes.txt"]);
  // One gone since is no change of this kind: `git status` says a tracked
  // one's, and an untracked one left builds nothing.
  expect(changedWhileChecked(settled, tracked(900), new Map())).toEqual([]);
  // Push refuses with it before `git push`, the round's tree settled before
  // its build.
  const push = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const settles = push.indexOf("settled = { at: Date.now()");
  expect(settles).toBeGreaterThan(-1);
  expect(settles).toBeLessThan(push.indexOf('run("build", ["cargo", "build", "--quiet"]);'));
  expect(push.indexOf("the tree changed while it was checked; nothing pushed")).toBeLessThan(push.indexOf('git("push", "-q", "origin", "HEAD:main")'));
  // Its own write of std/ after the build, `madeStd`'s commit of what a
  // rebase resolved as main's or the change left stale, settles the tree
  // again: no refusal of it, where #2447's red fix was refused twice of
  // its own `std/runtime.js`.
  const remakes = push.indexOf("stdMade.add(made.commit.slice(0, 9));\n          // Its own write of std/ isn't a change meanwhile: the tree settles\n          // again past it, as it does past the amends before the build (both\n          // pushes of #2447's red fix refused their own `std/runtime.js`).\n          settled = { at: Date.now(), untracked: settled.untracked };");
  expect(remakes).toBeGreaterThan(push.indexOf('run("build", ["cargo", "build", "--quiet"]);'));
  const resettled = { ...settled, at: 1500 };
  expect(changedWhileChecked(settled, new Map([["std/runtime.js", 1400]]), new Map([["notes.txt", 950]]))).toEqual(["std/runtime.js"]);
  expect(changedWhileChecked(resettled, new Map([["std/runtime.js", 1400]]), new Map([["notes.txt", 950]]))).toEqual([]);
});

// An untracked file git doesn't ignore, there as a push starts, would be
// read by its check and not pushed: refused, naming where scratch goes
// (#2415).
test("a push refuses to start with an untracked file its check would read", () => {
  expect(untrackedRefusal([])).toBeUndefined();
  expect(untrackedRefusal(["test/corpus/new_case.rs", "notes.txt"])).toBe(
    "untracked test/corpus/new_case.rs, notes.txt would be tested but not pushed; commit it, delete it, or move it under target/",
  );
  const push = readFileSync(join(root, "scripts/push.ts"), "utf8");
  expect(push.indexOf("untrackedRefusal([...filesWritten(untrackedArgs).keys()])")).toBeLessThan(push.indexOf("const remade = [...new Set([...rebase(ledgersMerged), ...carried])];"));
});


// `--skip-check` without its reason is refused before anything runs: the
// rule (DEVELOPMENT.md's "Pushing") asks each skip to name whether the
// selector over-selects or who said so for that push (Tu's rule, 2026-11-24).
test("a push that skips its check is refused without its reason", () => {
  for (const arg of ["--skip-check", "--skip-check=", "--skip-check=  "]) {
    const p = Bun.spawnSync([process.execPath, join(root, "scripts/push.ts"), arg], { cwd: root, stdout: "pipe", stderr: "pipe", timeout: 30_000 });
    expect([arg, p.exitCode]).toEqual([arg, 2]);
    expect(p.stderr.toString()).toContain("--skip-check needs its reason, naming which it is");
  }
  const rule = readFileSync(join(root, "DEVELOPMENT.md"), "utf8");
  expect(rule).toContain("`--skip-check=<why>` is allowed only (a) where the selector is known to");
});

// A rebase's semantic conflict, the change removing what an incoming commit
// newly calls, which git merges cleanly, is found by a compile right after
// the rebase, not minutes later by a full check or CI: 567 s on the Mac
// mini (#2484). Each compile only where both sides touch its language, the
// one way a new conflict comes in.
test("a rebase that brought commits is compiled before its tests, where both sides touch the language", () => {
  expect(compileGate(["scripts/a.ts"], ["test/b.test.ts"])).toEqual(["typecheck"]);
  expect(compileGate(["crates/x/src/a.rs"], ["Cargo.lock"])).toEqual(["clippy"]);
  expect(compileGate(["scripts/a.ts", "crates/x/src/a.rs"], ["crates/y/src/b.rs", "test/c.mjs"])).toEqual(["typecheck", "clippy"]);
  expect(compileGate(["scripts/a.ts"], ["crates/y/src/b.rs"])).toEqual([]);
  expect(compileGate(["docs/a.md"], ["scripts/b.ts"])).toEqual([]);
  expect(compileGate(["crates/x/src/a.rs"], [])).toEqual([]);

  const dir = fixture("push-gate");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_DIR: join(dir, ".git"), GIT_WORK_TREE: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const ok = (...args: string[]) => {
    const done = git(...args);
    expect(done.code, done.out).toBe(0);
    return done.out.trim();
  };
  const commit = (file: string, text: string, message: string) => {
    writeFileSync(join(dir, file), text);
    ok("add", file);
    ok("commit", "-q", "-m", message);
  };
  ok("init", "-q", "-b", "main");
  commit("lib.ts", "export function old(): number {\n  return 1;\n}\n", "base");
  // `main` moves on: a commit that newly calls `old`.
  ok("switch", "-q", "-c", "incoming");
  commit("user.ts", 'import { old } from "./lib";\nexport const n = old();\n', "call old");
  const mainIs = ok("rev-parse", "HEAD");
  // The change, from the base, renames it: each side compiles alone.
  ok("switch", "-q", "main");
  const mainWas = ok("rev-parse", "HEAD");
  ok("switch", "-q", "-c", "change");
  commit("lib.ts", "export function renamed(): number {\n  return 1;\n}\n", "rename old");
  // A compile that refuses an import of what isn't exported, as the gate's
  // own `typecheck` does: Bun's, which a mutation's copy of the checkout
  // runs as a worktree does, with no node_modules (test/type-checked.ts
  // alone runs TypeScript's compiler).
  const typecheck = { typecheck: [process.execPath, "build", join(dir, "user.ts"), "--outdir", join(dir, "out")], clippy: ["false"] };
  ok("rebase", "-q", mainIs);
  const refused = gateRebase(mainWas, mainIs, git, typecheck, dir);
  expect(refused.ran).toEqual(["typecheck"]);
  expect(refused.refused).toContain("a semantic conflict with the commits the rebase brought");
  expect(refused.refused).toContain("call old");
  // The change that keeps what the incoming commit calls passes.
  commit("lib.ts", "export function renamed(): number {\n  return 1;\n}\nexport const old = renamed;\n", "keep old");
  expect(gateRebase(mainWas, mainIs, git, typecheck, dir)).toEqual({ ran: ["typecheck"] });
  // Nothing brought, nothing run.
  expect(gateRebase(mainIs, mainIs, git, typecheck, dir)).toEqual({ ran: [] });
});

// A push's first round carries what was judged of the commit it started
// at, over where that left `main`, past its rebase as a later round's is
// carried (`carryJudged`, #2638): a record judged before the push, merged
// from another checkout's shards or a run here, was of the tree before the
// rebase, and every mutation was judged again past a `main` that moved
// meanwhile. A later round carries its own round's.
test("a push carries the judging of the commit it started at past its first rebase", () => {
  const began = { checked: "start", base: "left-main-at" };
  expect(judgingFrom("", "", began)).toEqual(began);
  expect(judgingFrom("checked", "its-base", began)).toEqual({ checked: "checked", base: "its-base" });
  const source = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const from = source.indexOf("const judgedFrom = judgingFrom(checked, checkedBase, began);");
  expect(source.indexOf("const began = { checked: loadedAt, base: git(\"merge-base\", \"HEAD\", \"origin/main\").out.trim() };")).toBeGreaterThan(0);
  expect(from).toBeGreaterThan(0);
  expect(source.indexOf('askJudged(["carry", judgedFrom.checked, judgedFrom.base, mainIs, ...carrying.touched])')).toBeGreaterThan(from);
});

// Two pushes each took the next decision's number, 1209, and both landed:
// git merges two files of one number without a conflict, the index's two
// lines kept (.gitattributes' `union`), and the second's sanity pass left
// out the test that says so; main was red until one was renumbered
// (a76aa62b4, 657f9ca6f, 7eff026b9; #2641). Past its rebase, the change's
// own number main took is refused, with both files, as two it adds of one
// number are; the next free one and a decision of main's renamed aren't.
test("a change that adds a decision's number main took meanwhile is refused past its rebase", () => {
  const dir = fixture("push-numbers");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "docs/decisions"), { recursive: true });
  const env = { ...process.env, GIT_DIR: join(dir, ".git"), GIT_WORK_TREE: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const ok = (...args: string[]) => {
    const done = git(...args);
    expect(done.code, done.out).toBe(0);
    return done.out.trim();
  };
  const commit = (files: Record<string, string>, message: string) => {
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    ok("add", "-A");
    ok("commit", "-q", "-m", message);
  };
  ok("init", "-q", "-b", "main");
  // The index a ledger, merged by git's driver as `bun install` names it.
  ok("config", "merge.ledger.driver", `"${process.execPath}" "${join(root, "scripts/ledgers.ts")}" %O %A %B %P`);
  writeFileSync(join(dir, ".gitattributes"), readFileSync(join(root, ".gitattributes"), "utf8"));
  commit({ "docs/decisions/1208-x.md": "# 1208. X\n", "docs/decisions/README.md": "- [1208 X](1208-x.md)\n" }, "base");
  ok("switch", "-q", "-c", "change");
  commit({ "docs/decisions/1209-b.md": "# 1209. B\n", "docs/decisions/README.md": "- [1208 X](1208-x.md)\n- [1209 B](1209-b.md)\n" }, "the change's 1209");
  // Before main takes it, the change's alone.
  expect(numberRefusal("main", git)).toBeUndefined();
  ok("switch", "-q", "main");
  commit({ "docs/decisions/1209-a.md": "# 1209. A\n", "docs/decisions/README.md": "- [1208 X](1208-x.md)\n- [1209 A](1209-a.md)\n" }, "another's 1209");
  ok("switch", "-q", "change");
  // Git's driver merges the index: no conflict.
  ok("rebase", "-q", "main");
  expect(readFileSync(join(dir, "docs/decisions/README.md"), "utf8")).toBe("- [1208 X](1208-x.md)\n- [1209 A](1209-a.md)\n- [1209 B](1209-b.md)\n");
  expect(numberRefusal("main", git)).toBe(
    "the change's decisions take numbers another takes, of the main it's rebased onto: 1209: 1209-a.md, 1209-b.md. A new decision is written as docs/decisions/0000-<slug>.md, and `0000-<slug>` wherever its number goes: `bun run push` gives it the next number of the main it lands on",
  );
  // The next free one is the change's.
  ok("mv", "docs/decisions/1209-b.md", "docs/decisions/1210-b.md");
  ok("commit", "-q", "-m", "renumbered");
  expect(numberRefusal("main", git)).toBeUndefined();
  // Two it adds of one number.
  commit({ "docs/decisions/1210-c.md": "# 1210. C\n" }, "a second 1210");
  expect(numberRefusal("main", git)).toContain("1210: 1210-b.md, 1210-c.md.");
  ok("rm", "-q", "docs/decisions/1210-c.md");
  ok("commit", "-q", "-m", "one 1210");
  // One of main's renamed keeps its number.
  ok("mv", "docs/decisions/1208-x.md", "docs/decisions/1208-x-renamed.md");
  ok("commit", "-q", "-m", "renamed");
  expect(numberRefusal("main", git)).toBeUndefined();
});

// A push that numbered the branch's decisions and doesn't land puts the
// branch back as it was before the push, exactly; one that ended unawares,
// killed, is put back at the next push's start, by the refs it kept
// (`numberingRefs`); one with a commit made on it since, or a change in
// its tree, isn't touched, and says how to put it back (#2641).
test("a push that numbered and doesn't land puts the branch back as it was", () => {
  const dir = fixture("push-put-back");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_DIR: join(dir, ".git"), GIT_WORK_TREE: dir, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const ok = (...args: string[]) => {
    const done = git(...args);
    expect(done.code, done.out).toBe(0);
    return done.out.trim();
  };
  const commit = (file: string, text: string) => {
    writeFileSync(join(dir, file), text);
    ok("add", file);
    ok("commit", "-q", "-m", file);
    return ok("rev-parse", "HEAD");
  };
  ok("init", "-q", "-b", "main");
  const original = commit("a.txt", "as written\n");
  expect(putBack(git)).toBe("none");
  const numbered = commit("a.txt", "numbered\n");
  ok("update-ref", numberingRefs.original, original);
  ok("update-ref", numberingRefs.numbered, numbered);
  expect(putBack(git)).toBe("put back");
  expect(ok("rev-parse", "HEAD")).toBe(original);
  expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("as written\n");
  expect(git("rev-parse", "-q", "--verify", numberingRefs.original).code).not.toBe(0);
  expect(git("rev-parse", "-q", "--verify", numberingRefs.numbered).code).not.toBe(0);
  expect(putBack(git)).toBe("none");
  // At the branch as it was, the refs alone go.
  ok("update-ref", numberingRefs.original, original);
  ok("update-ref", numberingRefs.numbered, numbered);
  expect(putBack(git)).toBe("put back");
  expect(ok("rev-parse", "HEAD")).toBe(original);
  // A commit made since isn't touched.
  ok("reset", "-q", "--hard", numbered);
  ok("update-ref", numberingRefs.original, original);
  ok("update-ref", numberingRefs.numbered, numbered);
  const since = commit("b.txt", "since\n");
  const refused = putBack(git);
  expect(refused).toEqual({ refused: expect.stringContaining(`it has a commit since: \`git rebase --onto ${numberingRefs.original} ${numberingRefs.numbered}\``) });
  expect(ok("rev-parse", "HEAD")).toBe(since);
  // Nor a change in its tree that the reset would lose.
  ok("reset", "-q", "--hard", numbered);
  writeFileSync(join(dir, "a.txt"), "edited\n");
  expect(putBack(git)).toEqual({ refused: expect.stringContaining("its tree has a change since") });
  expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("edited\n");
  // The branch as it was is given to a run again.
  expect(givenOriginal(againEnv({}, undefined, undefined, [], original))).toBe(original);
  expect(givenOriginal(againEnv({ RUST_JS_PUSH_ORIGINAL: "x" }))).toBeUndefined();
});

// A round past a rebase numbers again from the branch as it was: main took
// the number it gave meanwhile, so the next round's is the next free one;
// each round's patches as it checked them, so a round given to a run again
// is carried on from where its numbers are the same (#2641).
test("a round past one that numbered numbers again from the branch as it was, past the number main took", () => {
  const dir = fixture("push-numbered-rounds");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const run = (cwd: string, ...args: string[]) => {
    const p = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
    return p.stdout.trim();
  };
  const write = (cwd: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(cwd, file, ".."), { recursive: true });
      writeFileSync(join(cwd, file), text);
    }
  };
  const land = (cwd: string, files: Record<string, string>, message: string) => {
    write(cwd, files);
    run(cwd, "add", "-A");
    run(cwd, "commit", "-q", "-m", message);
    run(cwd, "push", "-q", "origin", "HEAD:main");
  };
  const origin = join(dir, "origin.git");
  const [main, work] = [join(dir, "main"), join(dir, "work")];
  run(dir, "init", "-q", "--bare", "-b", "main", origin);
  run(dir, "clone", "-q", origin, main);
  land(main, { ".gitattributes": "docs/decisions/README.md merge=ledger\n", "docs/decisions/1212-y.md": "# 1212. Y\n", "docs/decisions/README.md": "- [1212 Y](1212-y.md)\n" }, "base");
  run(dir, "clone", "-q", origin, work);
  const slug = "alpha";
  const name = ["0000", slug].join("-");
  write(work, { [`docs/decisions/${name}.md`]: `# ${name}. Alpha\n`, "docs/decisions/README.md": `- [1212 Y](1212-y.md)\n- [${name} Alpha](${name}.md)\n`, "src/a.ts": `// ADR ${name}.\n` });
  run(work, "add", "-A");
  run(work, "commit", "-q", "-m", `feat: alpha (ADR ${name})`);
  const original = run(work, "rev-parse", "HEAD");
  land(main, { "docs/decisions/1213-z.md": "# 1213. Z\n", "docs/decisions/README.md": "- [1212 Y](1212-y.md)\n- [1213 Z](1213-z.md)\n" }, "another's 1213");
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: work, env, encoding: "utf8" });
    return { code: p.status ?? 1, out: `${p.stdout}${p.stderr}` };
  };
  const was = process.cwd();
  const identity = ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] as const;
  const before = identity.map((key) => process.env[key]);
  for (const key of identity) process.env[key] = env[key];
  try {
    process.chdir(work);
    const round = () => {
      if (run(work, "rev-parse", "HEAD") !== original) run(work, "reset", "-q", "--keep", original);
      rebase();
      const base = run(work, "rev-parse", "origin/main");
      const drafted = run(work, "rev-parse", "HEAD");
      const done = numberBranch(work, base);
      if (done === undefined || "refused" in done) throw new Error(`not numbered: ${JSON.stringify(done)}`);
      run(work, "reset", "-q", "--keep", done.tip);
      return { base, drafted, numbers: [...done.numbers] };
    };
    const first = round();
    expect(first.numbers).toEqual([["alpha", "1214"]]);
    expect(readFileSync(join(work, "src/a.ts"), "utf8")).toBe("// ADR 1214.\n");
    const checked = run(work, "rev-parse", "HEAD");
    // Main moves, taking none of its numbers: the same patches, carried.
    land(main, { "src/other.ts": "// other\n" }, "another's change");
    const second = round();
    expect(second.numbers).toEqual([["alpha", "1214"]]);
    expect(roundRefused({ checked, base: first.base }, second.base, git)).toBeUndefined();
    // A round of the branch before its numbering is held to it so, not to
    // HEAD, whose numbers it hasn't (`judgedCarry`'s `head`).
    expect(roundRefused({ checked: first.drafted, base: first.base }, second.base, git, second.drafted)).toBeUndefined();
    expect(roundRefused({ checked: first.drafted, base: first.base }, second.base, git)).toEqual({ why: "its commits aren't patch for patch those its round checked", full: false });
    // Main moves, taking its 1214: the next round numbers it 1215, every
    // name with it, and isn't the round it checked.
    const rechecked = run(work, "rev-parse", "HEAD");
    land(main, { "docs/decisions/1214-w.md": "# 1214. W\n", "docs/decisions/README.md": "- [1212 Y](1212-y.md)\n- [1213 Z](1213-z.md)\n- [1214 W](1214-w.md)\n" }, "another's 1214");
    const third = round();
    expect(third.numbers).toEqual([["alpha", "1215"]]);
    expect(run(work, "ls-tree", "--name-only", "HEAD", "docs/decisions/").split("\n")).toEqual(["docs/decisions/1212-y.md", "docs/decisions/1213-z.md", "docs/decisions/1214-w.md", "docs/decisions/1215-alpha.md", "docs/decisions/README.md"]);
    expect(readFileSync(join(work, "docs/decisions/README.md"), "utf8")).toBe("- [1212 Y](1212-y.md)\n- [1213 Z](1213-z.md)\n- [1214 W](1214-w.md)\n- [1215 Alpha](1215-alpha.md)\n");
    expect(run(work, "log", "-1", "--format=%s")).toBe("feat: alpha (ADR 1215)");
    expect(roundRefused({ checked: rechecked, base: second.base }, third.base, git)).toEqual({ why: "its commits aren't patch for patch those its round checked", full: false });
    // The judged verdicts of where it began are carried across its
    // numbering, held to the branch before it, the files numbering changed
    // more than names of counted as changed; past a round, as before.
    const began = { checked: original, base: run(work, "merge-base", original, first.base) };
    expect(judgedCarry(began, began, third.base, { drafted: "d", touched: ["src/a.ts"] })).toEqual({ head: "d", touched: ["src/a.ts"] });
    expect(judgedCarry(began, began, began.base, { drafted: "d", touched: [] })).toEqual({ head: "d", touched: [] });
    expect(judgedCarry(began, began, began.base)).toBeUndefined();
    expect(judgedCarry(began, began, third.base)).toEqual({ head: "HEAD", touched: [] });
    const roundOf = { checked: rechecked, base: second.base };
    expect(judgedCarry(roundOf, began, third.base, { drafted: "d", touched: ["src/a.ts"] })).toEqual({ head: "HEAD", touched: [] });
    expect(judgedCarry({ checked: "", base: "" }, began, third.base)).toBeUndefined();
  } finally {
    process.chdir(was);
    identity.forEach((key, at) => (before[at] === undefined ? delete process.env[key] : (process.env[key] = before[at])));
  }
});

