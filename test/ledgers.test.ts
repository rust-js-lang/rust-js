// The ledgers (scripts/ledgers.ts, #2642): the files nearly every change
// adds an entry to, each conflict of their entries alone merged entry by
// entry, by git's driver `ledger` and by a push's rebase alike.

import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { appendedBoth, ledger, ledgers, listParts, mergedLedger } from "../scripts/ledgers";
import { remakeable } from "../scripts/push";
import { fixture, root } from "./support";

const lines = (...of: string[]) => [...of, ""].join("\n");
// A decision's name as one is written before push numbers it (ADR 1213),
// made here so the tree holds no unnumbered decision's name.
const unnumbered = (slug: string) => ["0000", slug].join("-");

// .gitattributes names each ledger's paths `merge=ledger`, the driver
// `bun install` names in git's config, and nothing else merges a file by
// a rule of its own: the decisions' index was `merge=union`, which keeps
// both a line one side edited and the line it was, and TESTS.md had its
// own driver (#2587), both now ledgers.
test("each ledger's paths are .gitattributes' `merge=ledger` lines, the driver named by `bun install`", () => {
  const attributes = readFileSync(join(root, ".gitattributes"), "utf8").split("\n");
  const named = attributes.filter((line) => / merge=ledger$/.test(line)).map((line) => line.replace(/ merge=ledger$/, ""));
  expect(named).toEqual(ledgers.flatMap((each) => each.paths));
  expect(attributes.filter((line) => /merge=(?!ledger$|binary$)/.test(line))).toEqual([]);
  const prepare = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts.prepare!;
  expect(prepare).toContain('git config merge.ledger.driver \"bun scripts/ledgers.ts %O %A %B %P\"');
  // Each path names a file the checkout has.
  const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  for (const path of ledgers.flatMap((each) => each.paths)) expect([path, tracked.some((file) => new Bun.Glob(path).match(file))]).toEqual([path, true]);
  for (const file of ["TESTS.md", "docs/dev-loop.md", "docs/decisions/README.md", "docs/decisions/1150-names-are-ids.md", "scripts/mutations/push.ts", "scripts/mutations/lower/std_impls/clones.ts", "test/known/metamorphic/1022.txt", "test/rustc-known-failures.txt"]) {
    expect([file, ledger(file) !== undefined, remakeable([file])]).toEqual([file, true, true]);
  }
  for (const file of ["docs/guide/README.md", "docs/architecture.md", "scripts/push.ts", "docs/decisions/draft/README.md", "docs/readability.txt"]) expect([file, ledger(file)]).toEqual([file, undefined]);
});

// docs/dev-loop.md's Active table: each loop fix adds its row at the top,
// so two landing at once conflicted on every pair (#2472's push, twice in
// an hour; #2608's, a whole check again). Both kept, the replayed one's
// first, the newest, as main has them landed one after the other.
test("a conflict of rows atop dev-loop.md's tables keeps both, the replayed one's first; one in its prose or a row each side changed stops", () => {
  const head = ["# The development loop's ledger", "", "Every experiment.", "", "## Active", "", "| Speed-up | Before | After | How | Where |", "|---|---|---|---|---|"];
  const rows = ["| an older | a | b | c | d |", "| the oldest | a | b | c | d |"];
  const tail = ["", "## Dropped", "", "| Tried | Measured | Why dropped | Where |", "|---|---|---|---|", "| one | a | b | c |"];
  const base = lines(...head, ...rows, ...tail);
  const main = lines(...head, "| main's | a | b | c | d |", ...rows, ...tail);
  const mine = lines(...head, "| mine | a | b | c | d |", ...rows, ...tail);
  expect(mergedLedger("docs/dev-loop.md", base, main, mine)).toBe(lines(...head, "| mine | a | b | c | d |", "| main's | a | b | c | d |", ...rows, ...tail));
  // A row moved from Active to Dropped beside a new one atop it.
  const moved = lines(...head, rows[1]!, ...tail.slice(0, 5), "| an older, dropped | a | b | c |", tail[5]!);
  expect(mergedLedger("docs/dev-loop.md", base, moved, mine)).toBe(lines(...head, "| mine | a | b | c | d |", rows[1]!, ...tail.slice(0, 5), "| an older, dropped | a | b | c |", tail[5]!));
  // A row each side changed, and prose each side changed, stop.
  expect(mergedLedger("docs/dev-loop.md", base, base.replace("| an older | a", "| an older | A"), base.replace("| an older | a", "| an older | á"))).toBeUndefined();
  expect(mergedLedger("docs/dev-loop.md", base, base.replace("Every experiment.", "Every experiment, mine."), base.replace("Every experiment.", "Every experiment, main's."))).toBeUndefined();
  // A table of measurements outside the ledger's sections is prose.
  const measured = lines("## Where a check's time goes", "", "| step | s |", "|---|---:|", "| compile | 5 |");
  expect(mergedLedger("docs/dev-loop.md", measured, measured.replace("| compile | 5 |", "| compile | 5 |\n| link | 1 |"), measured.replace("| compile | 5 |", "| compile | 5 |\n| print | 2 |"))).toBeUndefined();
});

// A mutation list: each change adds its mutations at the list's end, so
// two at once conflicted (scripts/mutations/lower/library.ts' and
// std_impls/clones.ts', 2026-11-22 and 2026-11-27, a whole check again
// each). Both kept, main's first, each whole, its comments above it too.
test("a conflict of two mutations appended to one list keeps both, main's first; one each side changed, or in the list's imports, stops", () => {
  const entry = (name: string, replace = "b") => `  {\n    name: "${name}",\n    breaks: "it, the \`{\` and \`},\` of a string too",\n    find: "a\\n  },",\n    replace: "${replace}",\n    tests: ["test/a.test.ts", "-t", "x, y"],\n  },`;
  const list = (...entries: string[]) => `// Mutations of a.rs.\nimport type { Mutation } from "../mutations";\nconst tests = ["test/a.test.ts"];\n\nexport const mutations: Mutation[] = [\n${entries.map((each) => `${each}\n`).join("")}];\n`;
  const base = list(entry("first"));
  const main = list(entry("first"), `  // Main's, with a comment.\n${entry("main's")}`);
  const mine = list(entry("first"), entry("mine"));
  expect(mergedLedger("scripts/mutations/a.ts", base, main, mine)).toBe(list(entry("first"), `  // Main's, with a comment.\n${entry("main's")}`, entry("mine")));
  // One changed beside one added; each changed.
  expect(mergedLedger("scripts/mutations/a.ts", list(entry("first"), entry("second")), list(entry("first", "c"), entry("second")), list(entry("first"), entry("added"), entry("second")))).toBe(list(entry("first", "c"), entry("added"), entry("second")));
  expect(mergedLedger("scripts/mutations/a.ts", base, list(entry("first", "c")), list(entry("first", "d")))).toBeUndefined();
  // Its frame each side changed: what's above the list.
  expect(mergedLedger("scripts/mutations/a.ts", base, main.replace('const tests = ["test/a.test.ts"];', 'const tests = ["test/b.test.ts"];'), mine.replace('const tests = ["test/a.test.ts"];', 'const tests = ["test/c.test.ts"];'))).toBeUndefined();
  // Cut so, a list's mutations join back to it, and a mutation sharing a
  // line with another, as 24 lists had before #2642, is no list's.
  expect(listParts(main)!.flatMap((part) => part.lines).join("\n")).toBe(main);
  expect(listParts(main)!.filter((part) => part.entry).length).toBe(2);
  expect(listParts(list(entry("first"), entry("second")).replace("  },\n  {", "  },  {"))).toBeUndefined();
  expect(listParts(list(entry("first")).replace("[\n  {", "[  {"))).toBeUndefined();
  expect(listParts(list(entry("first")).replace("  },\n];", "  },];"))).toBeUndefined();
  expect(listParts("import type { Mutation } from \"../mutations\";\nexport const mutations: Mutation[] = [];\n")!.every((part) => !part.entry)).toBe(true);
});

// TESTS.md's top, a `Changed on ..` line each change adds, conflicts on
// almost every two pushes at once (a dozen PR merges by hand, 2026-11-18):
// both sides' new lines kept, the replayed change's first, newest; one in
// the table still stops.
test("a conflict in TESTS.md's `Changed on` lines keeps both sides' new lines, newest first; one in its table stops", () => {
  const head = ["# Tests at a glance", ""];
  const base = [...head, "Changed on 1: a", "", "| Suite | Tests |", "| corpus | 2 |"];
  const merged = (ours: string[], theirs: string[]) => mergedLedger("TESTS.md", lines(...base), lines(...ours), lines(...theirs));
  expect(merged([...head, "Changed on 2: main's", "", ...base.slice(2)], [...head, "Changed on 2: mine", "", ...base.slice(2)])).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 2: main's", "", ...base.slice(2)));
  // Main rewrote a line, a count raised, that the replayed change kept and
  // added its own before: its own, then main's rewrite, never the old line.
  expect(merged([...head, "Changed on 1: a, raised", "", ...base.slice(4)], [...head, "Changed on 2: mine", "", ...base.slice(2)])).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 1: a, raised", "", ...base.slice(4)));
  expect(merged([...base.slice(0, 5), "| corpus | 3 |"], [...base.slice(0, 5), "| corpus | 4 |"])).toBeUndefined();
});

// Two changes that each add a corpus case recount TESTS.md's corpus row,
// so a push whose check ran while another landed stopped on it, #2738's
// twice (#2744): the row's count is merged as what each side added, the
// rest of the row the same; a row changed past its count still stops.
test("a conflict in TESTS.md's corpus count keeps what each side added to it; one past its count stops", () => {
  const row = (count: string, what = "Each one's binary's JS runs as native Rust's binary does") => `| ↳ corpus | ${count} Rust programs (\`test/corpus/*.rs\`) | ${what} | about half the suite |`;
  const head = ["# Tests at a glance", ""];
  const table = (count: string, what?: string) => ["| Suite | Tests | What | Time |", row(count, what)];
  const base = [...head, "Changed on 1: a", "", ...table("3,212")];
  const merged = (ours: string[], theirs: string[]) => mergedLedger("TESTS.md", lines(...base), lines(...ours), lines(...theirs));
  const changed = (line: string, count: string, what?: string) => [...head, line, "", "Changed on 1: a", "", ...table(count, what)];
  expect(merged(changed("Changed on 2: main's", "3,213"), changed("Changed on 2: mine", "3,214"))).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 2: main's", "", "Changed on 1: a", "", ...table("3,215")));
  // One taken off on main, two added here; and one side's alone, as git's.
  expect(merged(changed("Changed on 2: main's", "3,211"), changed("Changed on 2: mine", "3,214"))).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 2: main's", "", "Changed on 1: a", "", ...table("3,213")));
  expect(merged(changed("Changed on 2: main's", "3,212"), changed("Changed on 2: mine", "3,214"))).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 2: main's", "", "Changed on 1: a", "", ...table("3,214")));
  // Its count as TESTS.md writes it past a thousand.
  const small = [...head, "Changed on 1: a", "", ...table("999")];
  expect(mergedLedger("TESTS.md", lines(...small), lines(...changed("Changed on 2: main's", "1,000")), lines(...changed("Changed on 2: mine", "1,001")))).toBe(lines(...head, "Changed on 2: mine", "", "Changed on 2: main's", "", "Changed on 1: a", "", ...table("1,002")));
  expect(merged(changed("Changed on 2: main's", "3,213", "changed"), changed("Changed on 2: mine", "3,214"))).toBeUndefined();
});

// Two pushes amending one decision at once each append to its end: katniss
// agent's stopped twice on ADR 1150 (2026-11-18). Both kept, main's first,
// each whole; a change to the text they share still stops.
test("a conflict in a decision both sides only appended to keeps both amendments, any other stops", () => {
  const base = "# ADR 1150\n\nThe decision.\n";
  const ours = `${base}\n### Amended: one (m3-max)\n\nIts text.\n`;
  const theirs = `${base}\n### Amended: another (ioCP)\n\nIts text.\n`;
  expect(mergedLedger("docs/decisions/1150-names-are-ids.md", base, ours, theirs)).toBe(`${base}\n### Amended: one (m3-max)\n\nIts text.\n\n### Amended: another (ioCP)\n\nIts text.\n`);
  // A new one, written unnumbered (ADR 1213), too.
  expect(mergedLedger(`docs/decisions/${unnumbered("a-ledger")}.md`, base, ours, theirs)).toBe(`${base}\n### Amended: one (m3-max)\n\nIts text.\n\n### Amended: another (ioCP)\n\nIts text.\n`);
  // One with no newline at its end is ended before the other's.
  expect(appendedBoth(base, `${base}X`, `${base}Y\n`)).toBe(`${base}X\nY\n`);
  expect(mergedLedger("docs/decisions/1150-names-are-ids.md", base, ours.replace("The decision.", "The decision, amended."), theirs)).toBeUndefined();
  expect(mergedLedger("docs/decisions/1150-names-are-ids.md", base, ours, theirs.replace("# ADR 1150", "# ADR 1150, renamed"))).toBeUndefined();
});

// The decisions' index: each new decision adds its line to its group, at
// its end, so two at once conflicted, and git's union kept both, also a
// line one side edited beside the line it was (#2642): each decision's
// line is an entry, main's new ones first.
test("a conflict in the decisions' index keeps both sides' new lines, main's first, and a line one side edited once", () => {
  const head = ["# Decisions", "", "**Semantics**", ""];
  const base = lines(...head, "- [1211 X](1211-x.md)", "- [1212 Y](1212-y.md)");
  const main = lines(...head, "- [1211 X](1211-x.md)", "- [1212 Y](1212-y.md) *(superseded by 1213)*", "- [1213 Z](1213-z.md)");
  const mine = lines(...head, "- [1211 X](1211-x.md)", "- [1212 Y](1212-y.md)", `- [${unnumbered("alpha")} Alpha](${unnumbered("alpha")}.md)`);
  expect(mergedLedger("docs/decisions/README.md", base, main, mine)).toBe(lines(...head, "- [1211 X](1211-x.md)", "- [1212 Y](1212-y.md) *(superseded by 1213)*", "- [1213 Z](1213-z.md)", `- [${unnumbered("alpha")} Alpha](${unnumbered("alpha")}.md)`));
  expect(mergedLedger("docs/decisions/README.md", base, base.replace("**Semantics**", "**Semantics, main's**"), base.replace("**Semantics**", "**Semantics, mine**"))).toBeUndefined();
});

// Two changes that each took a line off a known list conflict where the
// lines are neighbours: worker-02 agent's #2054 and worker-03 agent's #2056 off the
// metamorphic net's list stopped a push (2026-11-18). A known list's
// conflict is merged as a set: what either side took off is gone, what
// either added is kept; a line each side changed still stops.
test("a conflict in a known list keeps what neither side took off and what either added, a line both changed stops", () => {
  const merged = (base: string[], ours: string[], theirs: string[]) => mergedLedger("test/metamorphic-known.txt", lines(...base), lines(...ours), lines(...theirs))?.split("\n").slice(0, -1);
  const base = ["// the list", "", "#2054 P0: one", "plain std generic a.rs", "", "#2056 P0: another", "plain loud-drop b.rs", "", "#1022 P2: a third", "plain std c.rs"];
  // Each took its issue's lines off.
  expect(merged(base, [...base.slice(0, 2), ...base.slice(5)], [...base.slice(0, 5), ...base.slice(8)])).toEqual(["// the list", "", "#1022 P2: a third", "plain std c.rs"]);
  // One took a line off, the other added one beside it.
  expect(merged(base, base.filter((line) => line !== "plain std generic a.rs"), base.toSpliced(4, 0, "std generic a.rs"))).toEqual(base.toSpliced(3, 1, "std generic a.rs"));
  // Both took the same line off, one adding another; both added one line, kept once.
  expect(merged(base, base.toSpliced(3, 1), base.toSpliced(3, 1, "plain field e.rs"))).toEqual(base.toSpliced(3, 1, "plain field e.rs"));
  expect(merged(base, base.toSpliced(4, 0, "plain fact d.rs"), base.toSpliced(4, 0, "plain fact d.rs", "plain field e.rs"))).toEqual(base.toSpliced(4, 0, "plain fact d.rs", "plain field e.rs"));
  // A line each side changed: no set says which is the list's.
  expect(merged(base, base.toSpliced(3, 1, "plain a.rs"), base.toSpliced(3, 1, "std a.rs"))).toBeUndefined();
  // Every known list is one, each issue's file of one kept as a directory
  // (#2260), and the rustc suite's lists.
  const known = readdirSync(join(root, "test")).filter((name) => name.endsWith("-known.txt"));
  expect(known.length).toBeGreaterThan(3);
  for (const name of [...known, "rustc-known-failures.txt", "rustc-native-failures.txt", "rustc-out-of-scope.txt"]) expect([name, ledger(`test/${name}`)?.name, existsSync(join(root, "test", name))]).toEqual([name, "a known list", true]);
  for (const list of ["metamorphic", "iterator-matrix", "neighbours"]) {
    const files = readdirSync(join(root, "test", "known", list)).filter((name) => name.endsWith(".txt"));
    expect(files.length).toBeGreaterThan(1);
    for (const name of files) expect([name, ledger(`test/known/${list}/${name}`)?.name]).toEqual([name, "a known list"]);
  }
});

// git's driver `ledger` merges each in a cherry-pick, a `git am -3` and a
// rebase: a relay's cherry-pick stopped on TESTS.md's lines nearly every
// time (#2587). A checkout that hasn't named it, never `bun install`ed,
// gets git's own merge, a conflict as before, never a merge of its own:
// `--resolve` merges it as push does, or says why it's the author's.
test("git's driver merges each ledger's conflict; unnamed, git stops on it, which --resolve merges as push does", () => {
  const dir = fixture("ledgers-driver");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
  const write = (file: string, text: string) => {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const head = "# Tests at a glance\n\n";
  const table = "| Suite | Tests |\n| corpus | 2 |\n";
  const loop = (...rows: string[]) => lines("## Active", "", "| Speed-up | Before |", "|---|---|", ...rows, "| old | a |");
  const commit = (message: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) write(file, text);
    git("add", "-A");
    expect(git("commit", "-q", "-m", message).status).toBe(0);
  };
  git("init", "-q", "-b", "main");
  commit("base", { ".gitattributes": readFileSync(join(root, ".gitattributes"), "utf8"), "TESTS.md": `${head}Changed on 1: a\n\n${table}`, "docs/dev-loop.md": loop() });
  git("checkout", "-q", "-b", "relay");
  commit("relay", { "TESTS.md": `${head}Changed on 2: the relay's\n\nChanged on 1: a\n\n${table}`, "docs/dev-loop.md": loop("| the relay's | a |") });
  git("checkout", "-q", "main");
  commit("main", { "TESTS.md": `${head}Changed on 2: main's\n\nChanged on 1: a\n\n${table}`, "docs/dev-loop.md": loop("| main's | a |") });
  const merged = { "TESTS.md": `${head}Changed on 2: the relay's\n\nChanged on 2: main's\n\nChanged on 1: a\n\n${table}`, "docs/dev-loop.md": loop("| the relay's | a |", "| main's | a |") };
  const main = git("rev-parse", "HEAD").stdout.trim();
  // Unnamed: git's own merge, stopped on each.
  expect(git("cherry-pick", "relay").status).not.toBe(0);
  expect(readFileSync(join(dir, "TESTS.md"), "utf8")).toContain("<<<<<<< ");
  const resolve = (file: string) => spawnSync(process.execPath, [join(root, "scripts/ledgers.ts"), "--resolve", file], { cwd: dir, env, encoding: "utf8" });
  for (const file of Object.keys(merged)) expect(resolve(file).status).toBe(0);
  for (const [file, text] of Object.entries(merged)) expect(readFileSync(join(dir, file), "utf8")).toBe(text);
  expect(git("-c", "core.editor=true", "cherry-pick", "--continue").status).toBe(0);
  git("reset", "-q", "--hard", main);
  // Named, as `bun install` names it: merged by git itself.
  git("config", "merge.ledger.driver", `"${process.execPath}" "${join(root, "scripts/ledgers.ts")}" %O %A %B %P`);
  expect(git("cherry-pick", "relay").status).toBe(0);
  for (const [file, text] of Object.entries(merged)) expect(readFileSync(join(dir, file), "utf8")).toBe(text);
  // A conflict in the table stops it, as git's own, and --resolve says why.
  git("checkout", "-q", "-b", "counted", "relay");
  commit("counted", { "TESTS.md": `${head}Changed on 2: the relay's\n\nChanged on 1: a\n\n| Suite | Tests |\n| corpus | 3 |\n` });
  git("checkout", "-q", "main");
  commit("main again", { "TESTS.md": `${head}Changed on 3: main's\n\nChanged on 2: the relay's\n\nChanged on 2: main's\n\nChanged on 1: a\n\n| Suite | Tests |\n| corpus | 4 |\n` });
  expect(git("cherry-pick", "counted").status).not.toBe(0);
  expect(readFileSync(join(dir, "TESTS.md"), "utf8")).toContain("<<<<<<< ");
  const refused = resolve("TESTS.md");
  expect([refused.status, refused.stderr.trim()]).toEqual([1, "ledgers: the conflict in TESTS.md is beyond its `Changed on` lines: it's yours to merge"]);
  expect(resolve("src/a.rs").stderr.trim()).toBe("ledgers: src/a.rs isn't a ledger (scripts/ledgers.ts' `ledgers`): it's yours to merge");
  git("cherry-pick", "--abort");
});
