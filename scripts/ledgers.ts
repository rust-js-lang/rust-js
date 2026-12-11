// The ledgers: the files nearly every change adds an entry to, whose two
// changes at once conflict where each adds its own at the same place, a
// row atop docs/dev-loop.md's table, a mutation at a list's end, a line of
// TESTS.md (#2642). Each conflict of a ledger's entries alone is merged
// entry by entry, by one rule (`mergedLedger`), wherever git meets it:
//
//   bun scripts/ledgers.ts %O %A %B %P       git's merge driver `ledger`
//                                            (.gitattributes), which `bun
//                                            install` names in git's
//                                            config: a cherry-pick's, a
//                                            `git am -3`'s and a rebase's
//   bun scripts/ledgers.ts --resolve <file>  a conflict git left in a
//                                            ledger, where the driver isn't
//                                            named: merged as push merges
//                                            it, and added
//
// and `bun run push`'s rebase merges each by it where git left one
// (scripts/push.ts' `remakeable`). An unnamed driver is git's own merge,
// which stops on such a conflict as it did, never a merge of its own: so
// the driver can't merge a ledger otherwise than push (ADR 1212's
// objection to one for std/, whose line merge writes a std/ no compiler
// wrote, holds of none of these).

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

/** A ledger's text cut into what git merges: each entry whole, and each of
 * the other lines, its frame, alone. Joined, the text as it was. */
export type Part = { entry: boolean; lines: string[] };

/** A file every change adds to, as .gitattributes names it (`paths`, the
 * patterns of its `merge=ledger` lines, which test/ledgers.test.ts holds
 * alike), and how a conflict in it is merged:
 * - `set`: each conflict of entries alone (`parts`) as a set, an entry
 *   either side took off gone, one either added kept, once where both
 *   did, its new ones `newest first` (theirs', the commit replayed, before
 *   ours') or `appended` (ours', then theirs'); one that holds a frame's
 *   line, or where each side both added and took off entries, an entry
 *   each side changed, stops;
 * - `appended`: the whole file, where each side only appended to the base
 *   they shared: the base, ours', then theirs' (`appendedBoth`).
 * `refused` ends what's said where it isn't merged: "the rebase stopped on
 * a conflict in <file> <refused>". `patched`: a merge of it changes what
 * the round's checks judged, so push run again past it isn't carried on
 * from the round's patches with it left out (`withoutRemade`). `counted`:
 * a line of its frame that holds a count each change recounts, its first
 * group the count, `3,212`; where both sides changed only that count, it's
 * merged as what each side added to it, ours' plus theirs' less the base's,
 * before the rest is (`countsMerged`, #2744). */
export type Ledger = {
  name: string;
  paths: string[];
  refused: string;
  patched?: boolean;
  counted?: RegExp;
} & ({ rule: "set"; order: "newest first" | "appended"; parts: (text: string) => Part[] } | { rule: "appended" });

const frame = (line: string): Part => ({ entry: false, lines: [line] });
const entry = (lines: string[]): Part => ({ entry: true, lines });

/** Each line an entry: a known list's rows and headings, each standing for
 * itself (ADR 1180). */
const eachLine = (text: string): Part[] => text.split("\n").map((line, at, all) => (at === all.length - 1 && line === "" ? frame(line) : entry([line])));

/** TESTS.md: each `Changed on ..` line an entry, with the blank line after
 * it; the rest, its table and prose, the frame. */
function changedOn(text: string): Part[] {
  const lines = text.split("\n");
  const parts: Part[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.startsWith("Changed on ")) parts.push(frame(lines[i]!));
    else if (lines[i + 1] === "") parts.push(entry([lines[i]!, lines[++i]!]));
    else parts.push(entry([lines[i]!]));
  }
  return parts;
}

/** docs/dev-loop.md's sections that are its ledger, a row each. */
export const loopSections = ["## Active", "## Dropped", "## Superseded", "## In progress"];

/** docs/dev-loop.md: each row of a table in its ledger's sections
 * (`loopSections`) an entry, its header's too, but the line under a
 * header; the rest, its prose and its measurements' tables, the frame. */
function loopRows(text: string): Part[] {
  let section = "";
  return text.split("\n").map((line) => {
    if (line.startsWith("## ")) section = line;
    const row = loopSections.includes(section) && line.startsWith("|") && !/^\|(?:\s*:?-+:?\s*\|)+$/.test(line);
    return row ? entry([line]) : frame(line);
  });
}

/** docs/decisions/README.md: each decision's line, `- [..`, an entry; its
 * groups' headings and prose the frame. */
const indexLines = (text: string): Part[] => text.split("\n").map((line) => (line.startsWith("- [") ? entry([line]) : frame(line)));

/** The line a mutation list's mutations follow (scripts/mutations.ts). */
const listOpens = "export const mutations: Mutation[] = [";

/** A mutation list cut into its mutations, each an entry from the line
 * after the one before it, its comments and blank lines above it too, to
 * the line its `,` ends; what's above them, `]` and below it, the frame. A
 * string literal, a template's text and a comment are read past, never as
 * code. Undefined where the list isn't so: its opening line not
 * `listOpens` alone, a mutation ending on a line another starts, its `]`
 * on a line of its own or not, which test/ledgers.test.ts holds every list
 * to. An empty list, `[];`, is its frame alone. */
export function listParts(text: string): Part[] | undefined {
  const at = text.indexOf(listOpens);
  if (at < 0 || text.indexOf(listOpens, at + 1) >= 0) return undefined;
  const open = at + listOpens.length;
  if (text.startsWith("];", open)) return text.split("\n").map(frame);
  if (text[open] !== "\n") return undefined;
  const ends: number[] = [];
  let depth = 0;
  let close = -1;
  const past = (from: number, quote: string): number => {
    for (let i = from; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === quote) return i;
      else if (quote !== "`" && text[i] === "\n") return -1;
      else if (quote === "`" && text[i] === "$" && text[i + 1] === "{") {
        let inner = 1;
        for (i += 2; i < text.length && inner > 0; i++) {
          if (text[i] === "`") i = past(i + 1, "`");
          else if (text[i] === '"' || text[i] === "'") i = past(i + 1, text[i]!);
          else if (text[i] === "{") inner++;
          else if (text[i] === "}") inner--;
          if (i < 0) return -1;
        }
        i--;
      }
    }
    return -1;
  };
  for (let i = open; i < text.length && close < 0; i++) {
    const c = text[i]!;
    if (c === "/" && text[i + 1] === "/") i = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i) - 1;
    else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
      if (i <= 0) return undefined;
    } else if (c === '"' || c === "'" || c === "`") {
      i = past(i + 1, c);
      if (i < 0) return undefined;
    } else if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")") depth--;
    else if (c === "]" && depth === 0) close = i;
    else if (c === "]") depth--;
    else if (c === "," && depth === 0) ends.push(i);
  }
  if (close < 0) return undefined;
  const lineEnd = (i: number) => (text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i));
  const lineStart = text.lastIndexOf("\n", close - 1) + 1;
  // What's between the last `,` and `]` is blank or a comment: no mutation
  // without its `,`.
  const last = ends.at(-1) ?? open;
  if (text.slice(last + 1, lineStart).split("\n").some((line) => line.trim() !== "" && !line.trim().startsWith("//"))) return undefined;
  if (text.slice(lineStart, close).trim() !== "") return undefined;
  for (const end of ends) if (text.slice(end + 1, lineEnd(end)).trim() !== "") return undefined;
  const parts: Part[] = text.slice(0, open).split("\n").map(frame);
  let from = open + 1;
  for (const end of ends) {
    parts.push(entry(text.slice(from, lineEnd(end)).split("\n")));
    from = lineEnd(end) + 1;
  }
  parts.push(...text.slice(from).split("\n").map(frame));
  return parts;
}

/** Every ledger: the one catalog of what's merged entry by entry, which
 * .gitattributes' `merge=ledger` lines and push's rebase each read. */
export const ledgers: Ledger[] = [
  {
    // Each known list, each issue's file of one kept as a directory
    // (#2260, ADR 1180), and the rustc suite's three (ADR 0089).
    name: "a known list",
    paths: ["test/*-known.txt", "test/known/*/*.txt", "test/rustc-known-failures.txt", "test/rustc-native-failures.txt", "test/rustc-out-of-scope.txt"],
    rule: "set",
    order: "appended",
    parts: eachLine,
    refused: "where each side changed a line, aborted",
  },
  {
    // A `Changed on ..` line each change adds atop it (#2587).
    name: "TESTS.md's `Changed on` lines",
    paths: ["TESTS.md"],
    rule: "set",
    order: "newest first",
    parts: changedOn,
    refused: "beyond its `Changed on` lines, aborted",
    // Its corpus row, which each change adding a case recounts (#2744).
    counted: /^\| ↳ corpus \| (\d[\d,]*) Rust programs /,
  },
  {
    // A row each loop fix adds atop its Active table (#2472, #2608).
    name: "the loop's ledger",
    paths: ["docs/dev-loop.md"],
    rule: "set",
    order: "newest first",
    parts: loopRows,
    refused: "beyond its tables' rows, or in a row each side changed, aborted",
  },
  {
    // A change amends a decision by appending to its end (ADR 1150's two
    // amendments at once, 2026-11-18).
    name: "a decision",
    paths: ["docs/decisions/[0-9]*-*.md"],
    rule: "appended",
    refused: "that isn't two amendments appended to its end, aborted",
  },
  {
    // A line each new decision adds to its group, and a superseded one's
    // note (ADR 1213).
    name: "the decisions' index",
    paths: ["docs/decisions/README.md"],
    rule: "set",
    order: "appended",
    parts: indexLines,
    refused: "beyond its decisions' lines, or in a line each side changed, aborted",
  },
  {
    // A mutation each change adds to its file's list (ADR 0093).
    name: "a mutation list",
    paths: ["scripts/mutations/**/*.ts"],
    rule: "set",
    order: "appended",
    parts: (text) => listParts(text) ?? text.split("\n").map(frame),
    refused: "beyond its mutations, or in a mutation each side changed, aborted",
    patched: true,
  },
];

/** The ledger `file` is, a path from the checkout's root, or none. */
export function ledger(file: string): Ledger | undefined {
  return ledgers.find((each) => each.paths.some((path) => new Bun.Glob(path).match(file)));
}

/** A decision both sides only appended to, each its amendment at the end of
 * `base`, the text they shared: `base`, then `ours`' amendment, the commit
 * the rebase is onto, then `theirs`, the one replayed, each whole, as two
 * pushes amending ADR 1150 at once stopped katniss agent's twice
 * (2026-11-18). Undefined where either side changed `base` itself, which
 * stays the change's author's to merge. */
export function appendedBoth(base: string, ours: string, theirs: string): string | undefined {
  if (!ours.startsWith(base) || !theirs.startsWith(base)) return undefined;
  const mine = ours.slice(base.length);
  const yours = theirs.slice(base.length);
  const joined = mine.endsWith("\n") || mine === "" ? mine : `${mine}\n`;
  return base + joined + yours;
}

/** `parts` as one line each, so git's merge sees each entry whole: a
 * frame's line as `F<line>`, an entry as `E<its lines as JSON>`. */
const encoded = (parts: Part[]) => parts.map((part) => (part.entry ? `E${JSON.stringify(part.lines.join("\n"))}` : `F${part.lines[0]}`)).join("\n");
const decoded = (lines: string[]) => lines.map((line) => (line.startsWith("E") ? (JSON.parse(line.slice(1)) as string) : line.slice(1))).join("\n");

/** `merged`, git's merge of encoded parts with its diff3 markers, each
 * conflict resolved as a set in `order`; undefined where one holds a
 * frame's line, or where each side both added and took off entries. */
export function mergedSet(merged: string, order: "newest first" | "appended"): string[] | undefined {
  const out: string[] = [];
  const lines = merged.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.startsWith("<<<<<<< ")) {
      out.push(lines[i]!);
      continue;
    }
    const sides: [string[], string[], string[]] = [[], [], []];
    let side: 0 | 1 | 2 = 0;
    for (i++; i < lines.length && !lines[i]!.startsWith(">>>>>>> "); i++) {
      const line = lines[i]!;
      if (line.startsWith("||||||| ")) side = 1;
      else if (line === "=======") side = 2;
      else sides[side].push(line);
    }
    const [ours, base, theirs] = sides;
    if (![...ours, ...base, ...theirs].every((line) => line.startsWith("E"))) return undefined;
    const count = (of: string[]) => of.reduce((counts, line) => counts.set(line, (counts.get(line) ?? 0) + 1), new Map<string, number>());
    const [o, b, t] = [count(ours), count(base), count(theirs)];
    const edits = (side: Map<string, number>) => {
      const keys = new Set([...side.keys(), ...b.keys()]);
      const at = (line: string) => (side.get(line) ?? 0) - (b.get(line) ?? 0);
      return { adds: [...keys].some((line) => at(line) > 0), takes: [...keys].some((line) => at(line) < 0) };
    };
    const [mine, yours] = [edits(o), edits(t)];
    if (mine.adds && mine.takes && yours.adds && yours.takes) return undefined;
    // How many of each are left: what either added, less what either took.
    const left = new Map<string, number>();
    for (const line of new Set([...o.keys(), ...t.keys()])) {
      const [n, m] = [o.get(line) ?? 0, t.get(line) ?? 0];
      left.set(line, Math.min(Math.max(n + m - (b.get(line) ?? 0), 0), Math.max(n, m)));
    }
    const take = (from: string[]) =>
      from.filter((line) => {
        if (left.get(line)! === 0) return false;
        left.set(line, left.get(line)! - 1);
        return true;
      });
    const kept = take(ours);
    const added = take(theirs);
    out.push(...(order === "newest first" ? [...added, ...kept] : [...kept, ...added]));
  }
  return out;
}

/** git's merge of three texts, `--diff3`, `ours` labelled so: its text,
 * and whether it's clean. */
function mergeFile(base: string, ours: string, theirs: string): { text: string; clean: boolean } {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const files = Object.entries({ ours, base, theirs }).map(([name, text]) => {
      writeFileSync(join(dir, name), text);
      return join(dir, name);
    });
    const p = spawnSync("git", ["merge-file", "-p", "--diff3", "-L", "ours", "-L", "base", "-L", "theirs", ...files], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (p.status === null || p.status < 0) throw new Error(`git merge-file failed: ${p.stderr}`);
    return { text: p.stdout, clean: p.status === 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `count` as TESTS.md writes it, `3,212`. */
const countText = (count: number) => count.toLocaleString("en-US");

/** The three sides, `base`, `ours` and `theirs`, with the line `counted`
 * matches merged where each side changed only its count: ours' plus
 * theirs' less the base's, what each added to it, written on both sides,
 * so git's merge takes it as one change (#2744). As they were where the
 * line isn't one each, or it differs past its count, which stays a
 * conflict. */
export function countsMerged(counted: RegExp, base: string, ours: string, theirs: string): [string, string, string] {
  const sides = [base, ours, theirs].map((text) => text.split("\n"));
  const at = sides.map((lines) => lines.findIndex((line) => counted.test(line)));
  if (at.some((i) => i < 0) || sides.some((lines) => lines.filter((line) => counted.test(line)).length !== 1)) return [base, ours, theirs];
  const rows = sides.map((lines, i) => lines[at[i]!]!);
  const counts = rows.map((row) => Number(counted.exec(row)![1]!.replaceAll(",", "")));
  const rest = rows.map((row) => row.replace(counted.exec(row)![1]!, "#"));
  if (new Set(rest).size !== 1 || counts[1] === counts[0] || counts[2] === counts[0]) return [base, ours, theirs];
  const merged = rows[1]!.replace(counted.exec(rows[1]!)![1]!, countText(counts[1]! + counts[2]! - counts[0]!));
  for (const i of [1, 2]) sides[i]![at[i]!] = merged;
  return [base, sides[1]!.join("\n"), sides[2]!.join("\n")];
}

/** `file`'s three sides merged as its ledger merges them (`Ledger`):
 * `base` the text both had, `ours` the commit the rebase is onto, main,
 * `theirs` the one replayed. Undefined where `file` is no ledger, or its
 * ledger doesn't merge what each side did, which stays the change's
 * author's to merge. */
export function mergedLedger(file: string, base: string, ours: string, theirs: string): string | undefined {
  const of = ledger(file);
  if (of === undefined) return undefined;
  if (of.rule === "appended") return appendedBoth(base, ours, theirs);
  if (of.counted !== undefined) [base, ours, theirs] = countsMerged(of.counted, base, ours, theirs);
  const merge = mergeFile(...([base, ours, theirs].map((text) => `${encoded(of.parts(text))}\n`) as [string, string, string]));
  const lines = merge.clean ? merge.text.split("\n") : mergedSet(merge.text, of.order);
  return lines === undefined ? undefined : decoded(lines.slice(0, -1));
}

/** git's driver of `path`'s files `base`, `ours` and `theirs`: `ours`
 * written as its ledger merges the three (`mergedLedger`), and 0; where it
 * doesn't, git's own merge, and 0 where that's clean, a change to distant
 * lines of one mutation, else its conflicts' markers and 1, a conflict
 * left as git's own leaves it. */
export function driver(base: string, ours: string, theirs: string, path: string): number {
  const [b, o, t] = [base, ours, theirs].map((file) => readFileSync(file, "utf8")) as [string, string, string];
  const merged = mergedLedger(path, b, o, t);
  if (merged !== undefined) {
    writeFileSync(ours, merged);
    return 0;
  }
  const plain = mergeFile(b, o, t);
  writeFileSync(ours, plain.text);
  return plain.clean ? 0 : 1;
}

/** What `--resolve <file>` says of a conflict git left in `file`, a ledger,
 * at `root`: merged as push merges it, written and added, or why not. */
export function resolve(file: string, root = process.cwd()): { merged: true } | { refused: string } {
  const of = ledger(file);
  if (of === undefined) return { refused: `${file} isn't a ledger (scripts/ledgers.ts' \`ledgers\`): it's yours to merge` };
  const stage = (n: number) => spawnSync("git", ["show", `:${n}:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const [b, o, t] = [1, 2, 3].map(stage);
  if (b!.status !== 0 || o!.status !== 0 || t!.status !== 0) return { refused: `${file} has no conflict of three sides to merge: git's stages 1, 2 and 3 aren't each there` };
  const merged = mergedLedger(file, b!.stdout, o!.stdout, t!.stdout);
  if (merged === undefined) return { refused: `the conflict in ${file} is ${of.refused.replace(/, aborted$/, "")}: it's yours to merge` };
  writeFileSync(join(root, file), merged);
  const added = spawnSync("git", ["add", "--", file], { cwd: root, encoding: "utf8" });
  if (added.status !== 0) return { refused: `${file} merged, but \`git add\` failed: ${added.stderr.trim()}` };
  return { merged: true };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "--resolve" && args.length === 2) {
    const done = resolve(args[1]!);
    if ("refused" in done) {
      console.error(`ledgers: ${done.refused}`);
      process.exit(1);
    }
    console.log(`ledgers: ${args[1]} merged as push merges it, and added`);
    process.exit(0);
  }
  const [base, ours, theirs, path] = args;
  if (args.length !== 4 || base === undefined || ours === undefined || theirs === undefined || path === undefined) {
    console.error("usage: bun scripts/ledgers.ts <base> <ours> <theirs> <path>, git's %O %A %B %P; or --resolve <file>");
    process.exit(2);
  }
  process.exit(driver(base, ours, theirs, path));
}
