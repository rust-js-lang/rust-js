// A decision's number (docs/decisions/README.md), which `bun run push`
// gives (ADR 1213):
//
//   bun run adr:amended     # the decisions amended most, and the owners' longest rows
//
// A new decision is written without its number, as
// docs/decisions/0000-<slug>.md, and `0000-<slug>` is written wherever its
// number goes: its heading, the index's line, a link, a comment, a commit's
// message. Past its rebase, a push gives each the next number of the main
// it lands on (`numberBranch`), in each of its commits, and lands only on
// that main, so two pushes can't take one number: each took the next one
// by hand before, and two 1209s landed in one minute (#2641). A decision
// amended is amended in place, as it was.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ownerTable } from "./owners.ts";

const root = join(import.meta.dir, "..");
const dir = "docs/decisions";

/** The number a decision's file, `<NNNN>-<slug>.md` of docs/decisions,
 * takes, or `undefined` of any other name, an unnumbered decision's
 * `0000-<slug>.md` too: the one rule of what a decision's number is, which
 * push and the architecture test ask. */
export function decisionNumber(name: string): string | undefined {
  return /^(?!0000-)(\d{4})-[^/]*\.md$/.exec(name)?.[1];
}

/** The numbers a list of decision files' names take. */
export function numbers(names: string[]): number[] {
  return names.flatMap((name) => {
    const number = decisionNumber(name);
    return number === undefined ? [] : [Number(number)];
  });
}

/** The next number none of the lists takes: one past the highest. */
export function nextNumber(...lists: number[][]): string {
  return String(Math.max(0, ...lists.flat()) + 1).padStart(4, "0");
}

/** Of `names`, each number more than one decision takes, with the files
 * that take it, by number. */
export function sharedNumbers(names: string[]): [string, string[]][] {
  const by = new Map<string, string[]>();
  for (const name of [...names].sort()) {
    const number = decisionNumber(name);
    if (number !== undefined) by.set(number, [...(by.get(number) ?? []), name]);
  }
  return [...by].filter(([, files]) => files.length > 1).sort(([a], [b]) => a.localeCompare(b));
}

/** Of a change's decisions, `head`'s, each number one it adds, a file
 * `main` hasn't, takes with another: one main has already, or one the
 * change adds besides. Two pushes that each took the next number landed
 * two 1209s, git merging both files without a conflict (#2641). A number
 * main's decisions share already is main's, not the change's. */
export function addedSharing(main: string[], head: string[]): [string, string[]][] {
  const mains = new Set(main);
  return sharedNumbers(head).filter(([, files]) => files.some((name) => !mains.has(name)));
}

/** The decisions' file names in docs/decisions of `commit`'s tree, `git`
 * the checkout's. */
export function decisionsAt(commit: string, git: (args: string[]) => string): string[] {
  return git(["ls-tree", "--name-only", commit, `${dir}/`])
    .split("\n")
    .filter(Boolean)
    .map((path) => path.slice(dir.length + 1));
}

/** The slug of an unnumbered decision's file, `0000-<slug>.md`, its words
 * lowercase letters and digits joined by `-`, or `undefined`. */
export function unnumberedSlug(name: string): string | undefined {
  return /^0000-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.md$/.exec(name)?.[1];
}

/** A name of an unnumbered decision: `0000-`, not part of a longer word or
 * number, and what follows of a slug's letters, a wrong one's too, so one
 * misspelt is found, never left. */
const NAMED = /(?<![A-Za-z0-9_-])0000-[a-z][A-Za-z0-9_-]*/g;

/** Each place `text` names an unnumbered decision: where, and the slug it
 * names. */
export function unnumberedIn(text: string): { at: number; slug: string }[] {
  return [...text.matchAll(NAMED)].map((m) => ({ at: m.index!, slug: m[0].slice("0000-".length) }));
}

/** `text` with each unnumbered decision it names given its number,
 * `numbers`' slug to number: `0000-<slug>.md`, its file's name, is
 * `<NNNN>-<slug>.md`, and any other `0000-<slug>` is `<NNNN>`, as `ADR
 * <NNNN>`, `[<NNNN>](<NNNN>-<slug>.md)` and `# <NNNN>. Title` say. A slug
 * `numbers` hasn't is left as it is: push refuses it first. */
export function numbered(text: string, numbers: ReadonlyMap<string, string>): string {
  return text.replace(NAMED, (name: string, at: number) => {
    const slug = name.slice("0000-".length);
    const number = numbers.get(slug);
    if (number === undefined) return name;
    return text.startsWith(".md", at + name.length) ? `${number}-${slug}` : number;
  });
}

/** `text`, numbered, with each of `numbers`' numbers taken back to its
 * unnumbered decision's name: `<NNNN>-<slug>.md` to `0000-<slug>.md`, and
 * the number standing alone, not part of a longer word or number, to
 * `0000-<slug>`. Where it gives back the text numbered byte for byte,
 * numbering changed nothing else of it; where it doesn't, a `#1213` there
 * before or a numbering that wrote more than the number, the file is said
 * to be touched (`numberBranch`). */
export function unnumbered(text: string, numbers: ReadonlyMap<string, string>): string {
  let out = text;
  for (const [slug, number] of numbers) {
    const own = new RegExp(`(?<![A-Za-z0-9_-])${number}(?:-${slug}(?=\\.md))?(?![A-Za-z0-9_-])`, "g");
    out = out.replace(own, `0000-${slug}`);
  }
  return out;
}

/** The numbers a change's unnumbered decisions take, slug to number, past
 * the highest of `main`'s decisions, in the order the change added them,
 * `added`, each file's name, then by slug; or why it can't be numbered: a
 * new decision numbered by hand, a number `main` hasn't, which is the one
 * way's refusal; an unnumbered decision's file whose name isn't one; or
 * one whose slug a numbered decision has. `head` is the change's
 * decisions, rebased onto `main`. */
export function numberingPlan(main: string[], head: string[], added: string[]): { numbers: Map<string, string> } | { refused: string } {
  const mains = new Set(main.flatMap((name) => decisionNumber(name) ?? []));
  const byHand = head.filter((name) => {
    const number = decisionNumber(name);
    return number !== undefined && !mains.has(number);
  });
  if (byHand.length > 0) {
    return {
      refused: `${byHand.map((name) => `${dir}/${name}`).join(", ")} ${byHand.length === 1 ? "is a new decision" : "are new decisions"} numbered by hand: write a new decision as ${dir}/0000-<slug>.md, and \`0000-<slug>\` wherever its number goes; \`bun run push\` gives it the next number of the main it lands on (ADR 1213)`,
    };
  }
  const misnamed = head.filter((name) => name.startsWith("0000-") && unnumberedSlug(name) === undefined);
  if (misnamed.length > 0) {
    return { refused: `${misnamed.map((name) => `${dir}/${name}`).join(", ")}: an unnumbered decision's file is 0000-<slug>.md, its slug lowercase letters and digits joined by \`-\`` };
  }
  const slugs = head.flatMap((name) => unnumberedSlug(name) ?? []);
  const taken = new Set(head.flatMap((name) => (decisionNumber(name) === undefined ? [] : [name.slice("NNNN-".length, -".md".length)])));
  const twice = slugs.filter((slug) => taken.has(slug));
  if (twice.length > 0) return { refused: `${twice.map((slug) => `0000-${slug}`).join(", ")}: a numbered decision has its slug, so the file it's numbered as would name either; name it apart` };
  const order = (slug: string) => {
    const at = added.indexOf(`0000-${slug}.md`);
    return at < 0 ? added.length : at;
  };
  const ordered = [...slugs].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const next = Number(nextNumber(numbers(main), numbers(head)));
  return { numbers: new Map(ordered.map((slug, i) => [slug, String(next + i).padStart(4, "0")])) };
}

/** `git` in `cwd`, its stdout; `env` added to this process's, `input` its
 * stdin. A failure throws, naming the command. */
function gitIn(cwd: string, args: string[], { env = {}, input }: { env?: Record<string, string>; input?: string | Buffer } = {}): Buffer {
  const p = spawnSync("git", args, { cwd, env: { ...process.env, ...env }, input, maxBuffer: 256 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString().trim()}`);
  return p.stdout;
}

/** What numbering a branch made: the commit its commits end at,
 * numbered; the numbers it gave; and each file whose numbered text, taken
 * back (`unnumbered`), isn't what was numbered, byte for byte, in any
 * commit: one numbering changed more of than its names. Push carries a
 * judged mutation's verdict across the numbering unless it reads one of
 * them, as it does across a rebase's commits (ADR 1213). */
export type Numbering = { tip: string; numbers: Map<string, string>; touched: string[] };

/** The commits of `base..HEAD` in `cwd`, each unnumbered decision of the
 * branch given its number past `base`'s (`numberingPlan`): each commit's
 * tree with each file that names one numbered (`numbered`) and each such
 * decision's file renamed, and each commit's message so, its author,
 * committer and dates kept, made over the one before by `git commit-tree`,
 * never a merge, so the commits are the same commits but for the numbers.
 * HEAD isn't moved: push moves it. `undefined` where the branch has no
 * unnumbered decision and names none; its refusal where it can't be
 * numbered: the plan's, a name of an unnumbered decision it hasn't, in a
 * file or a message, at its line, one in a path other than its own file's,
 * or a merge among its commits. `give` numbers a file's text, `numbered`;
 * one that wrote more than names, the test's, makes each file it did so
 * touched. */
export function numberBranch(cwd: string, base: string, give: typeof numbered = numbered): Numbering | { refused: string } | undefined {
  const text = (args: string[], options?: Parameters<typeof gitIn>[2]) => gitIn(cwd, args, options).toString();
  const lines = (args: string[]) => text(args).split("\n").filter(Boolean);
  const commits = lines(["rev-list", "--reverse", "--topo-order", `${base}..HEAD`]);
  if (commits.length === 0) return undefined;
  const added = lines(["log", "--reverse", "--format=", "--name-only", "--diff-filter=A", "--no-renames", `${base}..HEAD`, "--", `${dir}/`]).map((path) => path.slice(dir.length + 1));
  const plan = numberingPlan(decisionsAt(base, (args) => text(args)), decisionsAt("HEAD", (args) => text(args)), added);
  if ("refused" in plan) return plan;
  const { numbers } = plan;
  const unknown = (where: string, body: string) =>
    unnumberedIn(body)
      .filter(({ slug }) => !numbers.has(slug))
      .map(({ at, slug }) => `${where}:${body.slice(0, at).split("\n").length}: 0000-${slug}`);
  const strays: string[] = [];
  const named: { commit: string; files: string[] }[] = [];
  for (const commit of commits) {
    // A file names one only where the branch wrote it: main names none
    // (test/architecture-decisions.test.ts).
    const changed = lines(["diff", "--name-only", "--no-renames", "--diff-filter=AMT", base, commit]);
    for (const path of changed) if (unnumberedIn(path).length > 0 && unnumberedSlug(path.slice(dir.length + 1)) === undefined) strays.push(`${path}: a path other than an unnumbered decision's own file names one`);
    const files = changed.length === 0 ? [] : spawnSync("git", ["grep", "-l", "-I", "-E", "0000-[a-z]", commit, "--", ...changed], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n").filter(Boolean).map((line) => line.slice(commit.length + 1));
    named.push({ commit, files });
    for (const file of files) strays.push(...unknown(`${file} (${commit.slice(0, 9)})`, text(["show", `${commit}:${file}`])));
    strays.push(...unknown(`the message of ${commit.slice(0, 9)}`, message(text(["cat-file", "commit", commit]))));
  }
  if (strays.length > 0) return { refused: `a name of an unnumbered decision the change hasn't: ${[...new Set(strays)].join("; ")}` };
  if (numbers.size === 0) return undefined;
  const merges = lines(["rev-list", "--min-parents=2", `${base}..HEAD`]);
  if (merges.length > 0) return { refused: `the branch has a merge, ${merges[0]!.slice(0, 9)}, which numbering can't make again: rebase it onto main, \`git rebase origin/main\`` };
  const gitDir = text(["rev-parse", "--absolute-git-dir"]).trim();
  const index = join(gitDir, `push-number-index-${process.pid}`);
  const touched = new Set<string>();
  let parent = text(["rev-parse", `${commits[0]}^`]).trim();
  try {
    for (const { commit, files } of named) {
      const env = { GIT_INDEX_FILE: index };
      text(["read-tree", commit], { env });
      for (const file of files) {
        const was = gitIn(cwd, ["show", `${commit}:${file}`]);
        const drafted = was.toString();
        if (!Buffer.from(drafted).equals(was)) continue;
        const now = give(drafted, numbers);
        if (unnumbered(now, numbers) !== drafted) touched.add(file);
        const mode = text(["ls-tree", commit, "--", file]).split(/\s/)[0]!;
        const blob = text(["hash-object", "-w", "--stdin"], { input: now }).trim();
        text(["update-index", "--cacheinfo", `${mode},${blob},${file}`], { env });
      }
      // Each unnumbered decision's file under its number's name.
      for (const name of decisionsAt(commit, (args) => text(args))) {
        const slug = unnumberedSlug(name);
        if (slug === undefined) continue;
        const [from, to] = [`${dir}/${name}`, `${dir}/${numbers.get(slug)}-${slug}.md`];
        // `<mode> <blob> <stage>\t<path>`.
        const [mode, blob] = text(["ls-files", "-s", "--", from], { env }).split(/\s/);
        text(["update-index", "--force-remove", "--", from], { env });
        text(["update-index", "--add", "--cacheinfo", `${mode},${blob},${to}`], { env });
        if (touched.has(from)) touched.add(to);
      }
      const tree = text(["write-tree"], { env }).trim();
      const raw = text(["cat-file", "commit", commit]);
      const said = (role: "author" | "committer") => {
        const m = new RegExp(`^${role} (.*) <(.*)> (\\d+ [+-]\\d{4})$`, "m").exec(raw.slice(0, raw.indexOf("\n\n")));
        if (!m) throw new Error(`${commit}: no ${role}`);
        const who = role.toUpperCase();
        return { [`GIT_${who}_NAME`]: m[1]!, [`GIT_${who}_EMAIL`]: m[2]!, [`GIT_${who}_DATE`]: m[3]! };
      };
      parent = text(["commit-tree", tree, "-p", parent, "-F", "-"], { env: { ...said("author"), ...said("committer") }, input: numbered(message(raw), numbers) }).trim();
    }
  } finally {
    rmSync(index, { force: true });
  }
  return { tip: parent, numbers, touched: [...touched].sort() };
}

/** A commit's message, of `git cat-file commit`'s text. */
function message(raw: string): string {
  return raw.slice(raw.indexOf("\n\n") + 2);
}

/** Of a tree's files, `files`, each path and text, and its decisions'
 * file names, `names`, why each name of an unnumbered decision there is
 * refused: on `main` none is, as `bun run push` numbers each as it lands,
 * so one there was pushed by hand, by `git push` (#2641). */
export function unnumberedRefusals(files: { path: string; text: string }[], names: string[]): string[] {
  const how = "an unnumbered decision's: `bun run push` gives it its number as it lands, where a `git push` of it doesn't";
  return [
    ...names.filter((name) => name.startsWith("0000-")).map((name) => `${dir}/${name}: ${how}`),
    ...files.flatMap(({ path, text }) => unnumberedIn(text).map(({ at, slug }) => `${path}:${text.slice(0, at).split("\n").length}: \`0000-${slug}\` is ${how}`)),
  ];
}

/** How often a decision was amended: its `## Amendment` and `## Amended`
 * headings. One amended again and again is a list of cases, each a bug
 * first: the weekly audit reads which (docs/bug-clusters.md, #1465). */
export function amendments(text: string): number {
  return (text.match(/^## Amend(?:ment|ed)\b/gm) ?? []).length;
}

/** The decisions of `texts`, name to text, amended `least` times or more,
 * the most amended first. */
export function mostAmended(texts: Map<string, string>, least: number): [string, number][] {
  return [...texts]
    .map(([name, text]): [string, number] => [name, amendments(text)])
    .filter(([, count]) => count >= least)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}

/** The rows of the architecture's table of semantic owners, each question
 * with its row's length, the longest first: a row that takes a paragraph
 * to say what its owner answers is a list of cases too. */
export function ownerRows(architecture: string): [string, number][] {
  const lines = architecture.split("\n");
  return ownerTable(architecture)
    .map((row): [string, number] => [row.question, lines[row.line - 1]!.length])
    .sort(([, x], [, y]) => y - x);
}

/** The least amendments a decision has that the audit's table names. */
export const AMENDED_MOST = 25;

function amended(least: number) {
  const texts = new Map(
    readdirSync(join(root, dir))
      .filter((name) => decisionNumber(name) !== undefined)
      .map((name) => [name, readFileSync(join(root, dir, name), "utf8")]),
  );
  const all = mostAmended(texts, 1);
  console.log(`${all.reduce((sum, [, count]) => sum + count, 0)} amendments of ${all.length} of ${texts.size} decisions; amended ${least} times or more:`);
  for (const [name, count] of mostAmended(texts, least)) console.log(`${String(count).padStart(4)}  ${name}`);
  const rows = ownerRows(readFileSync(join(root, "docs/architecture.md"), "utf8"));
  const long = rows.filter(([, length]) => length > 600);
  console.log(`\n${long.length} of the ${rows.length} semantic owners' rows are over 600 characters:`);
  for (const [concept, length] of long) console.log(`${String(length).padStart(5)}  ${concept.slice(0, 100)}`);
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === "amended" && /^\d*$/.test(args[0] ?? "")) amended(Number(args[0] ?? AMENDED_MOST));
    else {
      console.error("usage: bun scripts/adr.ts amended [least]");
      process.exit(2);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
