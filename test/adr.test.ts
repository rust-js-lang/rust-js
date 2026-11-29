// A decision's number (scripts/adr.ts): the next free one, one a change
// adds that another takes, and the numbers a push gives a branch's new
// decisions, written without one, in each commit's tree and message.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { addedSharing, AMENDED_MOST, amendments, decisionNumber, mostAmended, nextNumber, numberBranch, numbered, numberingPlan, numbers, ownerRows, sharedNumbers, unnumbered, unnumberedIn, unnumberedRefusals } from "../scripts/adr";
import { fixture, root } from "./support";

// An unnumbered decision's name, made here so this file names none: the
// architecture test refuses one on the tree.
const u = (slug: string) => ["0000", slug].join("-");

test("the next number is one past the highest either side takes", () => {
  const main = numbers(["0001-a.md", "0790-b.md", "README.md", "draft"]);
  const branch = numbers(["0001-a.md", "0791-c.md"]);
  expect(main).toEqual([1, 790]);
  expect(nextNumber(main, branch)).toBe("0792");
  expect(nextNumber([], [])).toBe("0001");
});

// A decision's number is its file's four digits, and a change that adds
// one another takes, main's or its own, is named with the files: two
// pushes each took 1209 and both landed (#2641).
test("a number a change adds that another takes is named, with its files", () => {
  expect(decisionNumber("1209-a-rule.md")).toBe("1209");
  expect(["README.md", "draft", "draft/a.md", "1209-a.md.orig", "120-a.md"].map(decisionNumber)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  const main = ["1208-x.md", "1209-a.md", "README.md"];
  expect(sharedNumbers([...main, "1209-b.md"])).toEqual([["1209", ["1209-a.md", "1209-b.md"]]]);
  // Main's 1209 and the change's own.
  expect(addedSharing(main, [...main, "1209-b.md"])).toEqual([["1209", ["1209-a.md", "1209-b.md"]]]);
  // Two the change adds, each 1210.
  expect(addedSharing(main, [...main, "1210-c.md", "1210-d.md"])).toEqual([["1210", ["1210-c.md", "1210-d.md"]]]);
  // The next free one, and one of main's renamed, are the change's to add.
  expect(addedSharing(main, [...main, "1210-c.md"])).toEqual([]);
  expect(addedSharing(main, ["1208-x.md", "1209-a-renamed.md"])).toEqual([]);
  // A number main's decisions share already is main's, not the change's.
  expect(addedSharing([...main, "1208-y.md"], [...main, "1208-y.md", "1210-c.md"])).toEqual([]);
});

// A decision's names: `0000-<slug>.md` its file's, numbered
// `<NNNN>-<slug>.md`, and `0000-<slug>` anywhere else its number, the
// longest slug a name spells; not one inside a longer word or number, and
// one misspelt found as it is. Taken back, a numbered text is what was
// numbered, unless numbering changed more than its names, or the number
// stood alone in it before (#2641).
test("an unnumbered decision's names are given its number, and taken back", () => {
  const numbers = new Map([["alpha", "1213"], ["alpha-two", "1214"]]);
  const text = `# ${u("alpha")}. Alpha\n\n[${u("alpha")}](${u("alpha")}.md), ../decisions/${u("alpha-two")}.md, ADRs 0315 and ${u("alpha-two")}'s; ADR ${u("alpha")}.\n`;
  const given = numbered(text, numbers);
  expect(given).toBe("# 1213. Alpha\n\n[1213](1213-alpha.md), ../decisions/1214-alpha-two.md, ADRs 0315 and 1214's; ADR 1213.\n");
  // An unnumbered decision's file takes no number.
  expect(decisionNumber(`${u("alpha")}.md`)).toBeUndefined();
  expect(sharedNumbers([`${u("alpha")}.md`, `${u("beta")}.md`])).toEqual([]);
  expect(unnumbered(given, numbers)).toBe(text);
  // Not a name: part of a longer number or word.
  const not = `1${u("alpha")} x${u("alpha")} -${u("alpha")} 0000-1 0000-<slug>`;
  expect(unnumberedIn(not)).toEqual([]);
  expect(numbered(not, numbers)).toBe(not);
  // A name misspelt is found as it's written, and left: push refuses it.
  expect(unnumberedIn(`ADR ${u("alpha")}_x and ${u("Alpha")}, ${u("alphA")}`).map(({ slug }) => slug)).toEqual(["alpha_x", "alphA"]);
  expect(numbered(`ADR ${u("beta")}`, numbers)).toBe(`ADR ${u("beta")}`);
  // A number that stood alone before isn't taken back as it was: the file
  // counts as changed under its verdicts.
  const before = `#1213 and ADR ${u("alpha")}`;
  expect(unnumbered(numbered(before, numbers), numbers)).not.toBe(before);
});

// The numbers come past main's highest, in the order the branch added its
// decisions; a new decision numbered by hand, a misnamed one, and one of a
// numbered decision's slug are refused, each naming what to write.
test("a branch's unnumbered decisions are numbered past main's, in the order it added them", () => {
  const main = ["1211-a.md", "1212-b.md", "README.md"];
  const head = [...main, `${u("zeta")}.md`, `${u("alpha")}.md`];
  expect(numberingPlan(main, head, [`${u("zeta")}.md`, `${u("alpha")}.md`])).toEqual({ numbers: new Map([["zeta", "1213"], ["alpha", "1214"]]) });
  // Of one commit, by slug.
  expect(numberingPlan(main, head, [])).toEqual({ numbers: new Map([["alpha", "1213"], ["zeta", "1214"]]) });
  expect(numberingPlan(main, main, [])).toEqual({ numbers: new Map() });
  const refused = (plan: ReturnType<typeof numberingPlan>) => ("refused" in plan ? plan.refused : "");
  expect(refused(numberingPlan(main, [...main, "1213-c.md"], ["1213-c.md"]))).toStartWith("docs/decisions/1213-c.md is a new decision numbered by hand: write a new decision as docs/decisions/0000-<slug>.md, and `0000-<slug>` wherever its number goes;");
  expect(refused(numberingPlan(main, [...main, `${u("Alpha")}.md`], []))).toStartWith(`docs/decisions/${u("Alpha")}.md: an unnumbered decision's file is 0000-<slug>.md`);
  expect(refused(numberingPlan(main, [...main, `${u("a")}.md`], []))).toStartWith(`${u("a")}: a numbered decision has its slug`);
});

// A branch of two commits: the first adds one decision, named in a
// comment, a guide page's link, TESTS.md and the index, and its message;
// the second edits it and adds another, which names the first and amends
// main's 1212, as its message says. Main took 1213 meanwhile. Each commit
// is made again numbered past it, its author, committer and dates kept,
// the first's tree without the second's decision; what numbering changed
// is its names alone, but where a number stood alone before.
test("a branch's commits are made again numbered, each tree and message, past the main it's rebased onto", () => {
  const dir = fixture("adr-number-branch");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = (who: string, when: string) => ({ ...process.env, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: `${who}@example.com`, GIT_AUTHOR_DATE: when, GIT_COMMITTER_NAME: "c", GIT_COMMITTER_EMAIL: "c@example.com", GIT_COMMITTER_DATE: when });
  const git = (args: string[], who = "t", when = "1764400000 +0700") => {
    const p = spawnSync("git", args, { cwd: dir, env: env(who, when), encoding: "utf8" });
    expect(p.status, p.stderr).toBe(0);
    return p.stdout;
  };
  const write = (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(dir, file, ".."), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
  };
  const commit = (message: string, who?: string, when?: string) => {
    git(["add", "-A"]);
    git(["commit", "-q", "-m", message], who, when);
  };
  const [a, b] = [u("alpha"), u("beta-of-alpha")];
  git(["init", "-q", "-b", "main"]);
  // The index a ledger, merged by git's driver as `bun install` names it.
  git(["config", "merge.ledger.driver", `"${process.execPath}" "${join(root, "scripts/ledgers.ts")}" %O %A %B %P`]);
  write({ ".gitattributes": "docs/decisions/README.md merge=ledger\n", "docs/decisions/1211-x.md": "# 1211. X\n", "docs/decisions/1212-y.md": "# 1212. Y\n\nStatus: accepted.\n", "docs/decisions/README.md": "- [1211 X](1211-x.md)\n- [1212 Y](1212-y.md)\n", "TESTS.md": "Changed on 2026-11-28 (#1): x.\n", "src/a.ts": "// A rule, #1213's.\nexport const a = 1;\n" });
  commit("base");
  const base = git(["rev-parse", "HEAD"]).trim();
  git(["switch", "-q", "-c", "change"]);
  write({
    [`docs/decisions/${a}.md`]: `# ${a}. Alpha\n\nStatus: accepted. Amends [1211](1211-x.md).\n`,
    "docs/decisions/README.md": `- [1211 X](1211-x.md)\n- [1212 Y](1212-y.md)\n- [${a} Alpha](${a}.md)\n`,
    "TESTS.md": `Changed on 2026-11-29 (#2, ADR ${a}): y.\nChanged on 2026-11-28 (#1): x.\n`,
    "src/b.ts": `// What it's for (ADR ${a}), beside #1214.\nexport const b = 2;\n`,
    "docs/guide/page.md": `As [the decision](../decisions/${a}.md) says.\n`,
  });
  commit(`feat: alpha (ADR ${a})\n\nIts body, ADR ${a} again.\n`, "ann", "1764400100 +0700");
  write({
    [`docs/decisions/${a}.md`]: `# ${a}. Alpha\n\nStatus: accepted. Amends [1211](1211-x.md).\n\nAmended by [${b}](${b}.md).\n`,
    [`docs/decisions/${b}.md`]: `# ${b}. Beta\n\nStatus: accepted. Builds on ADR ${a}.\n`,
    "docs/decisions/1212-y.md": `# 1212. Y\n\nStatus: accepted.\n\n## Amended (2026-11-29): by ADR ${b}\n`,
    "docs/decisions/README.md": `- [1211 X](1211-x.md)\n- [1212 Y](1212-y.md)\n- [${a} Alpha](${a}.md)\n- [${b} Beta](${b}.md) *(amends 1212)*\n`,
    "src/a.ts": `// A rule, #1213's, and ADR ${b}'s.\nexport const a = 1;\n`,
  });
  commit(`feat: beta (ADR ${b}; ADR ${a} and 1212 amended)`, "bo", "1764400200 +0700");
  git(["switch", "-q", "main"]);
  write({ "docs/decisions/1213-z.md": "# 1213. Z\n", "docs/decisions/README.md": "- [1211 X](1211-x.md)\n- [1212 Y](1212-y.md)\n- [1213 Z](1213-z.md)\n" });
  commit("another's 1213");
  const main = git(["rev-parse", "HEAD"]).trim();
  git(["switch", "-q", "change"]);
  git(["rebase", "-q", "main"]);
  const drafted = git(["rev-parse", "HEAD"]).trim();
  const done = numberBranch(dir, main);
  if (done === undefined || "refused" in done) throw new Error(`not numbered: ${JSON.stringify(done)}`);
  expect([...done.numbers]).toEqual([["alpha", "1214"], ["beta-of-alpha", "1215"]]);
  // HEAD isn't moved: push moves it.
  expect(git(["rev-parse", "HEAD"]).trim()).toBe(drafted);
  const show = (at: string, file: string) => git(["show", `${at}:${file}`]);
  const tip = done.tip;
  expect(git(["rev-list", "--reverse", `${main}..${tip}`]).trim().split("\n").length).toBe(2);
  expect(git(["ls-tree", "--name-only", tip, "docs/decisions/"]).trim().split("\n")).toEqual(["docs/decisions/1211-x.md", "docs/decisions/1212-y.md", "docs/decisions/1213-z.md", "docs/decisions/1214-alpha.md", "docs/decisions/1215-beta-of-alpha.md", "docs/decisions/README.md"]);
  expect(show(tip, "docs/decisions/1214-alpha.md")).toBe("# 1214. Alpha\n\nStatus: accepted. Amends [1211](1211-x.md).\n\nAmended by [1215](1215-beta-of-alpha.md).\n");
  expect(show(tip, "docs/decisions/1215-beta-of-alpha.md")).toBe("# 1215. Beta\n\nStatus: accepted. Builds on ADR 1214.\n");
  expect(show(tip, "docs/decisions/1212-y.md")).toBe("# 1212. Y\n\nStatus: accepted.\n\n## Amended (2026-11-29): by ADR 1215\n");
  expect(show(tip, "docs/decisions/README.md")).toBe("- [1211 X](1211-x.md)\n- [1212 Y](1212-y.md)\n- [1213 Z](1213-z.md)\n- [1214 Alpha](1214-alpha.md)\n- [1215 Beta](1215-beta-of-alpha.md) *(amends 1212)*\n");
  expect(show(tip, "TESTS.md")).toBe("Changed on 2026-11-29 (#2, ADR 1214): y.\nChanged on 2026-11-28 (#1): x.\n");
  expect(show(tip, "src/b.ts")).toBe("// What it's for (ADR 1214), beside #1214.\nexport const b = 2;\n");
  expect(show(tip, "src/a.ts")).toBe("// A rule, #1213's, and ADR 1215's.\nexport const a = 1;\n");
  expect(show(tip, "docs/guide/page.md")).toBe("As [the decision](../decisions/1214-alpha.md) says.\n");
  // The first commit's tree: the first decision alone, numbered.
  const first = `${tip}~1`;
  expect(git(["ls-tree", "--name-only", first, "docs/decisions/"]).trim().split("\n")).toEqual(["docs/decisions/1211-x.md", "docs/decisions/1212-y.md", "docs/decisions/1213-z.md", "docs/decisions/1214-alpha.md", "docs/decisions/README.md"]);
  expect(show(first, "src/b.ts")).toBe("// What it's for (ADR 1214), beside #1214.\nexport const b = 2;\n");
  expect(git(["rev-parse", `${first}~1`]).trim()).toBe(main);
  // Each message numbered, each author, committer and date kept: the
  // rebase's committer and date, as it made them.
  expect(git(["log", "--format=%an <%ae> %ad|%cn <%ce> %cd|%B%x00", "--date=raw", `${main}..${tip}`]).split("\0\n").filter(Boolean)).toEqual([
    "bo <bo@example.com> 1764400200 +0700|c <c@example.com> 1764400000 +0700|feat: beta (ADR 1215; ADR 1214 and 1212 amended)\n",
    "ann <ann@example.com> 1764400100 +0700|c <c@example.com> 1764400000 +0700|feat: alpha (ADR 1214)\n\nIts body, ADR 1214 again.\n",
  ]);
  // Numbering changed names alone, taken back to what was numbered byte
  // for byte, but in src/b.ts, whose #1214 stood alone before: taken back,
  // it's a name too, so the file counts as changed under its verdicts.
  // src/a.ts' #1213 is a number numbering gave none.
  expect(done.touched).toEqual(["src/b.ts"]);
  // No name left.
  expect(spawnSync("git", ["grep", "-q", "0000-[a-z]", tip, "--", "."], { cwd: dir }).status).toBe(1);
  // A numbering that writes more than the names, a byte past each `ADR
  // <NNNN>`, makes each file it wrote so touched, by both its names, as
  // taken back it isn't what was numbered; the first decision's, whose
  // names are links alone, isn't.
  const sloppy = numberBranch(dir, main, (text, numbers) => numbered(text, numbers).replace(/(ADR 121[45])/g, "$1 "));
  if (sloppy === undefined || "refused" in sloppy) throw new Error(`not numbered: ${JSON.stringify(sloppy)}`);
  expect(sloppy.touched).toEqual(["TESTS.md", `docs/decisions/${b}.md`, "docs/decisions/1212-y.md", "docs/decisions/1215-beta-of-alpha.md", "src/a.ts", "src/b.ts"]);
});

// What can't be numbered is refused, naming it: a name of one the branch
// hasn't, in a file at its line or in a message; one in another path; a
// merge among its commits. A branch with none is left alone.
test("a branch that names an unnumbered decision it hasn't is refused, naming where", () => {
  const dir = fixture("adr-number-refused");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    expect(p.status, p.stderr).toBe(0);
    return p.stdout.trim();
  };
  const commit = (files: Record<string, string>, message: string) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(dir, file, ".."), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    git("add", "-A");
    git("commit", "-q", "-m", message);
  };
  git("init", "-q", "-b", "main");
  commit({ "docs/decisions/1211-x.md": "# 1211. X\n" }, "base");
  const base = git("rev-parse", "HEAD");
  git("switch", "-q", "-c", "change");
  commit({ "src/a.ts": "// A plain change.\n" }, "plain");
  expect(numberBranch(dir, base)).toBeUndefined();
  const at = git("rev-parse", "HEAD");
  commit({ "src/a.ts": `// A plain change.\n// Of ADR ${u("gamma")}.\n` }, "names one it hasn't");
  expect(numberBranch(dir, base)).toEqual({ refused: `a name of an unnumbered decision the change hasn't: src/a.ts (${git("rev-parse", "--short=9", "HEAD")}):2: ${u("gamma")}` });
  git("reset", "-q", "--hard", at);
  commit({ "src/b.ts": "// b\n" }, `of ADR ${u("delta")}`);
  expect(numberBranch(dir, base)).toEqual({ refused: `a name of an unnumbered decision the change hasn't: the message of ${git("rev-parse", "--short=9", "HEAD")}:1: ${u("delta")}` });
  git("reset", "-q", "--hard", at);
  commit({ [`docs/decisions/${u("eps")}.md`]: `# ${u("eps")}. E\n`, [`test/fixtures/${u("eps")}/a.txt`]: "a\n" }, `ADR ${u("eps")}`);
  expect(numberBranch(dir, base)).toEqual({ refused: `a name of an unnumbered decision the change hasn't: test/fixtures/${u("eps")}/a.txt: a path other than an unnumbered decision's own file names one` });
  git("reset", "-q", "--hard", at);
  commit({ [`docs/decisions/${u("eps")}.md`]: `# ${u("eps")}. E\n` }, `ADR ${u("eps")}`);
  git("switch", "-q", "-c", "side", "main");
  commit({ "src/c.ts": "// c\n" }, "side");
  git("switch", "-q", "change");
  git("merge", "-q", "--no-edit", "side");
  const merge = git("rev-parse", "--short=9", "HEAD");
  expect(numberBranch(dir, base)).toEqual({ refused: `the branch has a merge, ${merge}, which numbering can't make again: rebase it onto main, \`git rebase origin/main\`` });
});

// The architecture test's rule: on main no name of an unnumbered decision
// is, nor a file of one, as push numbers each as it lands; one there was
// pushed by `git push`, each said with where it is and what to do.
test("a name of an unnumbered decision on the tree is refused, naming it", () => {
  expect(unnumberedRefusals([{ path: "src/a.ts", text: `// x\n// (ADR ${u("alpha")})\n` }, { path: "b.md", text: "none, 0000-<slug>\n" }], ["1211-x.md", `${u("alpha")}.md`])).toEqual([
    `docs/decisions/${u("alpha")}.md: an unnumbered decision's: \`bun run push\` gives it its number as it lands, where a \`git push\` of it doesn't`,
    `src/a.ts:2: \`${u("alpha")}\` is an unnumbered decision's: \`bun run push\` gives it its number as it lands, where a \`git push\` of it doesn't`,
  ]);
  expect(unnumberedRefusals([], ["1211-x.md"])).toEqual([]);
});
// A decision amended again and again is a list of cases (#1465): the
// audit counts each one's amendments, by its headings.
test("a decision's amendments are its headings that say so", () => {
  const text = "# 0001. A rule\n\n## Decision\n\nAmended below.\n\n## Amendment: a case (#2)\n\n## Amended (2026-11-06, #3): another\n\n### Amendment of a part\n\n## Amends\n\nADR 0002.\n";
  expect(amendments(text)).toBe(2);
  const texts = new Map([
    ["0001-a.md", text],
    ["0002-b.md", "# 0002. Another\n"],
    ["0003-c.md", `${text}\n## Amendment: a third\n`],
  ]);
  expect(mostAmended(texts, 2)).toEqual([
    ["0003-c.md", 3],
    ["0001-a.md", 2],
  ]);
  expect(mostAmended(texts, 4)).toEqual([]);
});

test("the semantic owners' rows are read with their lengths, the longest first", () => {
  const short = "| Is it short? | `a.rs` | `ask` | | 1 |";
  const long = `| Is it long, ${"its cases, ".repeat(8)}? | \`b.rs\` | \`ask\` | | 1 |`;
  const page = ["# Architecture", "### Semantic owners", "", "| Question | Owner | API | Primitive | Source |", "|---|---|---|---|---|", short, long, "", "**Calls.** The rest.", "| not | a | row |"].join("\n");
  expect(ownerRows(page)).toEqual([
    [`Is it long, ${"its cases, ".repeat(8)}?`, long.length],
    ["Is it short?", short.length],
  ]);
  expect(() => ownerRows("# Architecture\n")).toThrow("no table of semantic owners");
});

// Each decision amended `AMENDED_MOST` times or more has its row in the
// audit's table, docs/bug-clusters.md's "The decisions amended most": what
// its amendments have in common, and the refactor that would end them or
// why none is wanted. Whoever amends one past that adds its row, so a rule
// that keeps growing by cases is named where the next refactor is chosen.
test("a decision amended most has its row in the audit's table", () => {
  const root = join(import.meta.dir, "..");
  const dir = join(root, "docs", "decisions");
  const texts = new Map(
    readdirSync(dir)
      .filter((name) => /^\d{4}-.*\.md$/.test(name))
      .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
  const page = readFileSync(join(root, "docs", "bug-clusters.md"), "utf8");
  const from = page.indexOf("## The decisions amended most");
  expect(from).toBeGreaterThan(0);
  const rows = page.slice(from, page.indexOf("\n## ", from + 1)).split("\n").filter((line) => /^\| \d{4}/.test(line));
  const named = new Set(rows.flatMap((row) => row.split(" | ")[0].match(/\d{4}/g) ?? []));
  const most = mostAmended(texts, AMENDED_MOST).map(([name]) => name.slice(0, 4));
  expect(most.length).toBeGreaterThan(5);
  expect(most.filter((number) => !named.has(number))).toEqual([]);
  // And each row says what would end them: none is left to fill in.
  expect(rows.filter((row) => row.split(" | ").length < 4 || row.split(" | ").some((cell) => cell.trim() === ""))).toEqual([]);
});
