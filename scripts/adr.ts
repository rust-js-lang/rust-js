// A decision's number (docs/decisions/README.md), which several changes
// made at once may each take:
//
//   bun run adr:next                    # the next number neither main nor this branch has
//   bun run adr:renumber <from> <to>    # move this branch's decision <from> to <to>
//   bun run adr:amended                 # the decisions amended most, and the owners' longest rows
//
// `next` reads `main` as it's pushed, fetched first, and this checkout, so
// a number another change pushed is taken. `renumber` moves a decision
// this branch added, its file and its title, and rewrites the number in
// each line this branch added since it left `main`: the lines that name a
// number `main` gave another decision are `main`'s, and left as they are.

import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ownerTable } from "./owners.ts";

const root = join(import.meta.dir, "..");
const dir = "docs/decisions";

function git(args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], { cwd: root });
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
  return run.stdout.toString();
}

/** The number a decision's file, `<NNNN>-<slug>.md` of docs/decisions,
 * takes, or `undefined` of any other name: the one rule of what a
 * decision's number is, which push and the architecture test ask. */
export function decisionNumber(name: string): string | undefined {
  return /^(\d{4})-[^/]*\.md$/.exec(name)?.[1];
}

/** The numbers a list of decision files' names take. */
export function numbers(names: string[]): number[] {
  return names.flatMap((name) => {
    const number = decisionNumber(name);
    return number === undefined ? [] : [Number(number)];
  });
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

/** The next number neither list takes: one past the highest. */
export function nextNumber(...lists: number[][]): string {
  return String(Math.max(0, ...lists.flat()) + 1).padStart(4, "0");
}

/** `line` with the decision number `from` as `to`, where it's a number
 * of its own, not part of a longer one: `ADR 0774`, `0774-room.md`. */
export function renumbered(line: string, from: string, to: string): string {
  return line.replace(new RegExp(`(?<!\\d)${from}(?!\\d)`, "g"), to);
}

/** Of a `git diff -U0`, each file's added lines' numbers, in the new file. */
export function addedLines(diff: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>();
  let file = "";
  for (const line of diff.split("\n")) {
    const path = /^\+\+\+ b\/(.*)$/.exec(line);
    if (path) {
      file = path[1];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && file) {
      const [start, count] = [Number(hunk[1]), hunk[2] === undefined ? 1 : Number(hunk[2])];
      const lines = added.get(file) ?? new Set<number>();
      for (let n = start; n < start + count; n++) lines.add(n);
      added.set(file, lines);
    }
  }
  return added;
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
      .filter((name) => /^\d{4}-.*\.md$/.test(name))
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

function onMain(): string[] {
  git(["fetch", "--quiet", "origin", "main"]);
  return decisionsAt("origin/main", (args) => git(args));
}

/** The decisions' file names in docs/decisions of `commit`'s tree, `git`
 * the checkout's. */
export function decisionsAt(commit: string, git: (args: string[]) => string): string[] {
  return git(["ls-tree", "--name-only", commit, `${dir}/`])
    .split("\n")
    .filter(Boolean)
    .map((path) => path.slice(dir.length + 1));
}

function next() {
  console.log(nextNumber(numbers(onMain()), numbers(readdirSync(join(root, dir)))));
}

function renumber(from: string, to: string) {
  if (!/^\d{4}$/.test(from) || !/^\d{4}$/.test(to)) throw new Error("usage: bun run adr:renumber <from> <to>, each four digits");
  const main = onMain();
  const local = readdirSync(join(root, dir)).filter((name) => name.startsWith(`${from}-`) && name.endsWith(".md"));
  const ours = local.filter((name) => !main.includes(name));
  if (ours.length !== 1) throw new Error(`no decision ${from} of this branch's own: ${local.join(", ") || "none"} (main's are main's)`);
  if (numbers(main).includes(Number(to)) || numbers(readdirSync(join(root, dir))).includes(Number(to))) {
    throw new Error(`${to} is taken: bun run adr:next gives a free one`);
  }
  const [name] = ours;
  const moved = name.replace(from, to);
  // Each line this branch added since it left `main`, in what's checked out
  // now, committed or not.
  const base = git(["merge-base", "HEAD", "origin/main"]).trim();
  const added = addedLines(git(["diff", "-U0", "--no-color", base, "--", "."]));
  let rewritten = 0;
  for (const [file, lines] of added) {
    const path = join(root, file);
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const out = text.split("\n").map((line, i) => (lines.has(i + 1) ? renumbered(line, from, to) : line));
    if (out.join("\n") !== text) {
      writeFileSync(path, out.join("\n"));
      rewritten++;
    }
  }
  renameSync(join(root, dir, name), join(root, dir, moved));
  git(["add", "-A", `${dir}/${name}`, `${dir}/${moved}`]);
  console.log(`${name} is ${moved}; ${rewritten} file${rewritten === 1 ? "" : "s"} of this branch's lines renumbered: read the diff`);
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === "next") next();
    else if (command === "renumber") renumber(args[0] ?? "", args[1] ?? "");
    else if (command === "amended" && /^\d*$/.test(args[0] ?? "")) amended(Number(args[0] ?? AMENDED_MOST));
    else {
      console.error("usage: bun scripts/adr.ts next | renumber <from> <to> | amended [least]");
      process.exit(2);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
