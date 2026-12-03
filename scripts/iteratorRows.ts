// Which rows of the iterator matrix (ADR 1090) and of the conformance table
// (ADR 1092) a change to the iterators' code runs before it lands (#818):
// most of the iterators' regressions were one fix breaking another adapter
// or consumer, which the fixed slices didn't sample and the nightly's full
// run found after it landed (#721, #757, #810, #823, #833, #834).
//
// Each hunk the change makes to the iterators' code (`iteratorPaths`, but
// the runtime's generated module and the tests), with the head of the
// function it's in, names adapters and consumers: in its code, never its
// comments, its identifiers name adapters, and what it calls, or names by
// path, consumers (#849). A name is one the generator
// gives its adapters and consumers, folded onto an identifier's words
// (`$taking`, `StepBy`, `next_back`). The rows of each adapter a hunk names
// run, whatever their consumer; of a hunk that names none, those of each
// consumer it names. `$given`, generic code's, names the generic sources.
// Within `budget` rows each runs; past it, `pairs` of them, as many of each
// pairing of an adapter with a consumer as fit, but the rows of what a hunk
// removes, which decides for every row of what it names, each (#823). A
// hunk in what every adapter shares (`shared`), or that names none, runs
// `pairs` of all of them. A hunk in what decides each chain's form
// (`deciding`) decides for each row of what it names, as a removal does,
// and each runs; and a name reaches each adapter whose text calls it,
// `flatten`'s `map` (`adapterCalls`), which its rows' ids don't name.
//
//   bun scripts/iteratorRows.ts [base [head]]   what the change picks, and why
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compilerRustFiles } from "./compiler-crates";
import { adapterCalls, allCases, conformanceCases, pairs, type Case, type Table } from "../test/iterator-matrix";

const root = join(import.meta.dir, "..");

/** What every adapter shares, whose change decides for all of them: the
 * runtime's protocol, its steps passed on, closing and consuming, and the
 * lowering's iterator value and its marks (ADR 1092's owners): files, and
 * the functions whose body a hunk is in. */
const shared = {
  files: ["crates/rust-js-program/src/runtime/forward.js", "crates/rust-js-program/src/runtime/closing.js", "crates/rust-js-lower/src/iterators/value.rs"],
  functions: ["$consume", "$consumed", "$closing", "$closed", "$forward", "$given", "$givenDrop", "$knowing", "$held", "$iterator"],
};

/** What decides, of each chain, whether it's std's compiled structs or the
 * hand-written forms (ADR 1136): the in-place adapters' stages and the
 * transparent-chain predicate. A hunk there decides for each row of the
 * adapters it names, whatever its source, as a removal does: every one
 * runs. The held flip's (bb518fcca) ran a sample of its `map` rows, and
 * none of `chain.flatten`'s, whose `map` its id doesn't name (#1780). */
export const deciding = ["crates/rust-js-lower/src/body_queries/in_place.rs", "crates/rust-js-lower/src/iterators/transparent.rs"];

/** `names` and each adapter whose text calls one of them (`adapterCalls`):
 * a change to `map` reaches `flatten`'s rows, whose per-item `map` their
 * ids don't name. */
export function reached(names: Set<string>, calls: Map<string, Set<string>> = adapterCalls()): Set<string> {
  const out = new Set(names);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [caller, called] of calls) {
      if (out.has(caller) || ![...called].some((name) => out.has(name))) continue;
      out.add(caller);
      grew = true;
    }
  }
  return out;
}

// The points tables, the iterators' (#817) and the unwind table's (#854),
// have no rows a change picks yet: #818 decides. The formatting grid
// (#941) runs its slice of a change to the formatting code, and the paths
// table (#2112) runs whole, as cheap as a change's rows.
type Picking = Exclude<Table, "points" | "unwind" | "format" | "numbers" | "async" | "consumers" | "std" | "copies" | "paths">;

/** The seconds each table's rows a change runs take, all its picks
 * together: some 2.5 minutes of the matrix's and 40 s of the table's alone,
 * about twice that beside check:fast's other jobs, within its cap. */
const seconds: Record<Picking, number> = { matrix: 150, conformance: 40 };

/** The rows a part runs a second, of each table, where this machine has
 * run none yet: the M3 Max's, 110 and 130 a second in 12 parts alone
 * (2026-11-06). */
const perPart: Record<Picking, number> = { matrix: 9.2, conformance: 10.8 };

/** Where each run of the rows a change names says how fast it ran, a
 * cache of what ran here, keyed by nothing else: the machine's own. */
export const ratesFile = join(root, "target", "iterator-rows-rates.json");

/** The cases in each program of the rows a change picks, of the iterator
 * matrix and the conformance table: a compile's start, some 90 ms, and
 * rustc's, some 400 ms, paid once for this many (#2340). A quarter of the
 * `take` rows in 6 parts beside 6 busy cores took 46 s in programs of 60,
 * 36 s of 120, 31 s of 240 and 38 s of 480, whose parts ran out of
 * programs unevenly; `pairs:32` 68 s and 64 s of 60 and 240. The tables'
 * own programs, their slices', stay 60, the batches their known cases and
 * kept runs are of. */
export const pickedPerBatch = 240;

type Rate = { table: Picking; rows: number; seconds: number; parts: number };

/** The rows a part of this machine runs a second, of `table`: the median of
 * its last runs' (`ratesFile`), else the M3 Max's. */
export function rowsPerPart(table: Picking): number {
  let rates: Rate[] = [];
  try {
    rates = JSON.parse(readFileSync(ratesFile, "utf8"));
  } catch {}
  const mine = rates.filter((r) => r.table === table && r.seconds > 0 && r.parts > 0).map((r) => r.rows / r.seconds / r.parts);
  if (mine.length === 0) return perPart[table];
  mine.sort((a, b) => a - b);
  return mine[Math.floor(mine.length / 2)];
}

/** That a run of `rows` of `table` in `parts` took `seconds`, kept with the
 * last 20. */
export function noteRate(rate: Rate) {
  let rates: Rate[] = [];
  try {
    rates = JSON.parse(readFileSync(ratesFile, "utf8"));
  } catch {}
  mkdirSync(dirname(ratesFile), { recursive: true });
  writeFileSync(ratesFile, JSON.stringify([...rates, rate].slice(-20)));
}

/** The rows each table runs in `parts`, all a change's picks together: as
 * many as its parts run in its seconds, at `rate`, a part's rows a second,
 * this machine's own (`rowsPerPart`). A machine of fewer or slower cores
 * runs fewer, in the same time (#857: the M1's 8 cores ran 16,000 and 5,000
 * in 4 parts in 43 to 55 min), and never fewer than 1,000. */
export function budgetOf(table: Picking, parts: number, rate = rowsPerPart(table)): number {
  return Math.max(1_000, Math.floor(rate * parts * seconds[table]));
}

/** What names nothing of its own: the helpers' module, generated of
 * crates/rust-js-program/src/runtime, and the tests and scripts, which run as they are. */
const unnamed = (file: string) => file === "std/runtime.js" || file.startsWith("test/") || file.startsWith("scripts/");

const keywords = new Set(
  "as async await break case catch const continue crate default do dyn else enum export extern false fn for function if impl import in let loop match mod move mut new of pub ref return self static struct super this throw trait true try type typeof undefined unsafe use var where while yield".split(
    " ",
  ),
);

/** An identifier's words, lower case: `$stepByEnds` is `step by ends`. */
const words = (identifier: string) =>
  identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());

/** Whether `name`'s words are some of `identifier`'s, one after another,
 * each as it's inflected: `take` of `taking`, `fuse` of `fused`. */
function names(identifier: string[], name: string[], first = false): boolean {
  const stem = (word: string) => (word.length > 3 && word.endsWith("e") ? word.slice(0, -1) : word);
  return identifier.some((_, at) => (!first || at === 0) && name.every((word, i) => identifier[at + i]?.startsWith(stem(word))));
}

/** The identifiers a line of code says, but the language's own words; a
 * comment's say none: its prose and what it quotes name what the code
 * near it is about, `for` and `len` and `none`, not what it runs (#849). */
/** Whether `line` is a comment's, which names no rows. */
const comment = (line: string) => /^\s*(\/\/|\/\*|\*)/.test(line);

/** `line` with each method call left nameless, `.(`, of an adapter's or a
 * consumer's name itself, `steps`, `.map(` or `.any(`, or of one `defined`
 * hasn't, `.skip_binder::<T>(`: of the compiler's Rust, a call of std's or
 * rustc's method, or of its own named as std's, `any(&self)`, on its own
 * values, which names no row of the iterators'; where a method it defines
 * of another name, `.lower_map(`, still names them (#2340). */
export function withoutForeignCalls(line: string, defined: Set<string>, steps: Set<string> = new Set()): string {
  return line.replace(/\.\s*([A-Za-z_][A-Za-z0-9_]*)(\s*(?:::\s*<[^>]*>\s*)?\()/g, (call, name, rest) =>
    defined.has(name) && !steps.has(name) ? call : `.${rest}`,
  );
}

let functions: Set<string> | undefined;
/** The names of the functions the compiler's crates define, `fn x`, read
 * once a process. */
export function compilerFunctions(): Set<string> {
  functions ??= new Set(compilerRustFiles().flatMap((file) => [...readFileSync(join(import.meta.dir, "..", file), "utf8").matchAll(/\bfn\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]!)));
  return functions;
}

function identifiers(line: string): string[] {
  if (comment(line)) return [];
  return [...line.matchAll(/\$?[A-Za-z_][A-Za-z0-9_$]*/g)].map((m) => m[0]).filter((id) => !keywords.has(id));
}

/** The steps a line of code calls or names by path, `it.count(` or
 * `IterMethod::Count`: what names a consumer, where a variable of its name,
 * `count`, a size's, doesn't (#849). */
function steps(line: string): string[] {
  if (comment(line)) return [];
  return [...line.matchAll(/(?:\.|::)([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|\b)/g)].map((m) => m[1]);
}

export type Hunk = { file: string; at: number; added: string[]; removed: string[]; head: string; arm?: string; outside?: boolean };

/** Whether the line at `at` of `lines` is outside any function: none
 * above it, or the one above it closed before it, its braces counted past
 * its head, comments and strings left out (#986). A hunk there, a comment
 * after the last function, names no rows. */
export function outsideFunctions(lines: string[], head: number, at: number): boolean {
  if (head < 0) return true;
  let depth = 0;
  let opened = false;
  for (let i = head; i < at; i++) {
    const code = lines[i].replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "").replace(/\/\/.*$/, "");
    for (const c of code) {
      if (c === "{") {
        depth++;
        opened = true;
      } else if (c === "}") depth--;
    }
    if (opened && depth <= 0) return true;
  }
  return false;
}

/** The arm of a `match` the line at `at` of `lines` is in, the nearest
 * above it of less indentation that has a `=>`: `Some(IterMethod::Copied |
 * IterMethod::Cloned) => match item {` of what a change to its body names,
 * though that line is the same (#850). */
export function enclosingArm(lines: string[], at: number): string | undefined {
  const indent = (line: string) => line.length - line.trimStart().length;
  let below = indent(lines[at] ?? "");
  for (let i = at - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.trim() === "") continue;
    if (/^\s*(pub(\([^)]*\))?\s+)?(const\s+)?fn\s/.test(line)) return undefined;
    if (indent(line) < below) {
      if (line.includes("=>")) return line;
      below = indent(line);
    }
  }
  return undefined;
}

/** The change's hunks to the iterators' code from `base` to `head` (the
 * working tree where it's none), each with the head of the function it's
 * in and the arm of a `match` it's in. */
function hunks(base: string, head: string | undefined, files: string[]): Hunk[] {
  const range = head === undefined ? [base] : [base, head];
  const diff = Bun.spawnSync(["git", "diff", "-U0", ...range, "--", ...files], { cwd: root }).stdout.toString();
  const out: Hunk[] = [];
  let file = "";
  for (const line of diff.split("\n")) {
    const named = /^\+\+\+ (?:b\/(.*)|\/dev\/null)$/.exec(line);
    if (named) {
      file = named[1] ?? "";
      continue;
    }
    if (line.startsWith("--- ")) continue;
    const at = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (at) out.push({ file, at: Number(at[1]), added: [], removed: [], head: "" });
    else if (out.length > 0 && line.startsWith("+")) out.at(-1)!.added.push(line.slice(1));
    else if (out.length > 0 && line.startsWith("-")) out.at(-1)!.removed.push(line.slice(1));
  }
  const isHead = (line: string) => /^\s*(export\s+)?(async\s+)?function\s|^\s*(pub(\([^)]*\))?\s+)?(const\s+)?fn\s/.test(line);
  for (const hunk of out) {
    if (hunk.file === "") continue;
    const text =
      head === undefined
        ? existsSync(join(root, hunk.file)) && readFileSync(join(root, hunk.file), "utf8")
        : Bun.spawnSync(["git", "show", `${head}:${hunk.file}`], { cwd: root }).stdout.toString();
    if (!text) continue;
    const lines = text.split("\n");
    let at = Math.min(hunk.at, lines.length) - 1;
    while (at > 0 && !isHead(lines[at])) at--;
    if (isHead(lines[at])) hunk.head = lines[at];
    hunk.outside = outsideFunctions(lines, isHead(lines[at]) ? at : -1, Math.min(hunk.at, lines.length) - 1);
    hunk.arm = enclosingArm(lines, Math.min(hunk.at, lines.length) - 1);
  }
  return out.filter((hunk) => !unnamed(hunk.file));
}

/** What a run of a table is given: `ITERATOR_MATRIX`'s setting, how many
 * rows it runs, and why. */
export type Picked = { table: Table; setting: string; rows: number; why: string[] };

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What a hunk names of a table's `adapters` and `consumers`: the
 * adapters, or, where it names none, the consumers; whether it names
 * generic code's (`$given`); whether it's in what every adapter shares;
 * and whether it takes away more than it puts back: more lines, and code
 * neither it nor the change's other hunks of its file (`saidInFile`, their
 * added code's identifiers) say again. Code moved, or folded onto fewer
 * lines, removed nothing: #2199's `.filter(present)`, gone from three arms
 * into one closure beside them, read as a removal and ran each of 84,036
 * rows of `filter`, `map` and `flatten`, 1,768 s of its push, where #823's
 * removed rule (766055774) said `iterator_item` and `is_some_and`, which
 * nothing put back. */
export function named(hunk: Hunk, adapters: Set<string>, consumers: Set<string>, saidInFile: Set<string> = new Set(), defined: Set<string> = compilerFunctions()) {
  // Of the compiler's Rust, a method it calls of an adapter's or a
  // consumer's name, std's `.map(` or `.any(` or one of its own named alike,
  // `any(&self)`, or of a name it doesn't define, rustc's `.skip_binder()`:
  // the compiler's own work, no row's (#2340, Tu's decision).
  const own = (line: string) => (hunk.file.endsWith(".rs") ? withoutForeignCalls(line, defined, new Set([...adapters, ...consumers])) : line);
  const lines = [...hunk.added, ...hunk.removed].map(own);
  const ids = [...lines, hunk.head, hunk.arm ?? ""].flatMap(identifiers);
  // A consumer's name, of what's called or named by path, and of the name
  // of the function and the arm the hunk is in, never a variable's or a
  // parameter's.
  const named = /\b(?:fn|function)\s+(\$?\w+)/.exec(hunk.head)?.[1];
  const called = [...lines.flatMap(steps), ...(named === undefined ? [] : [named]), ...identifiers(hunk.arm ?? "")];
  // Of a consumer, from its first word: `nthBack` is `nth_back`'s, `$roomFor`
  // no `for`'s.
  const of = (list: Set<string>, from: string[], first: boolean) => {
    const fromWords = from.map(words);
    return [...list].filter((name) => from.some((_, i) => names(fromWords[i], words(name), first))).sort();
  };
  const a = of(adapters, ids, false);
  return {
    adapters: a,
    consumers: a.length > 0 ? [] : of(consumers, called, true),
    generic: ids.some((id) => id.startsWith("$given")),
    shared: shared.files.includes(hunk.file) || identifiers(hunk.head).some((id) => shared.functions.includes(id)),
    decides: deciding.includes(hunk.file),
    removes:
      hunk.removed.filter((line) => line.trim() !== "").length > hunk.added.filter((line) => line.trim() !== "").length &&
      hunk.removed.flatMap(identifiers).some((id) => !saidInFile.has(id) && !hunk.added.flatMap(identifiers).includes(id)),
  };
}

/** What of `hunk` names rows: the hunk, in a function; outside any, a
 * comment after the last one, nothing (#986), but in what decides each
 * chain's form, where a `const` decides as a function's code does, the held
 * flip's `HELD_FLIPPED` (#1780), what it names of adapters, of no
 * function's head. */
export function naming(hunk: Hunk, adapters: Set<string>, consumers: Set<string>): Hunk | undefined {
  if (!hunk.outside) return hunk;
  if (!deciding.includes(hunk.file)) return undefined;
  const alone = { ...hunk, head: "", arm: undefined };
  return named(alone, adapters, consumers).adapters.length > 0 ? alone : undefined;
}

/** Of a hunk that changes a list literal's entries alone, the entries
 * its diff adds and removes, a hunk of them: `HELD_FLIPPED`'s line given
 * `"zip"` decides `zip`'s rows, not every adapter the line says, whose
 * rows were each run already (dev-loop, ioCF). Its entries alone: the
 * code the same but its strings and its numbers, `[&str; 3]` to
 * `[&str; 4]`, however rustfmt lays it out, its added strings and its
 * removed; or lines each an entry,
 * strings, `true`s and `false`s in brackets, each whose line changed. One
 * that changes anything else, the list's type, its name or what decides,
 * is the whole hunk's (`undefined`). */
export function entriesOf(hunk: Hunk): Hunk | undefined {
  const strings = (line: string) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  const skeleton = (line: string) =>
    line
      .replace(/"(?:[^"\\]|\\.)*"\s*,?\s*/g, "")
      .replace(/\b\d+\b/g, "N")
      .replace(/\s+/g, "");
  // Its comments name nothing (`comment`), the list's doc beside it that a
  // flip rewrites too, `HELD_FLIPPED`'s.
  const code = (lines: string[]) => lines.filter((line) => line.trim() !== "" && !comment(line));
  const [added, removed] = [code(hunk.added), code(hunk.removed)];
  if (added.length + removed.length === 0) return undefined;
  // Each string the one side has more of than the other.
  const beyond = (these: string[], those: string[]) => {
    const left = [...those];
    return these.filter((each) => {
      const at = left.indexOf(each);
      if (at < 0) return true;
      left.splice(at, 1);
      return false;
    });
  };
  const quoted = (names: string[]) => names.map((name) => `"${name}"`);
  // The code the same but its strings and numbers, read whole: a list
  // rustfmt lays out again, one line to one an entry, as `HELD_FLIPPED`'s
  // eighth entry did, is its entries still.
  if (skeleton(added.join(" ")) === skeleton(removed.join(" "))) {
    const [put, taken] = [added.flatMap(strings), removed.flatMap(strings)];
    return { ...hunk, added: quoted(beyond(put, taken)), removed: quoted(beyond(taken, put)), head: "", arm: undefined };
  }
  const entry = (line: string) => /^[([\]),]*(?:(?:true|false)[([\]),]*)*$/.test(skeleton(line)) && strings(line).length > 0;
  if (![...added, ...removed].every(entry)) return undefined;
  const trimmed = (lines: string[]) => lines.map((line) => line.trim());
  const [put, taken] = [beyond(trimmed(added), trimmed(removed)), beyond(trimmed(removed), trimmed(added))];
  return { ...hunk, added: quoted(put.flatMap(strings)), removed: quoted(taken.flatMap(strings)), head: "", arm: undefined };
}

/** The adapters a list's entries name, `entriesOf`'s hunk: each string an
 * entry adds or removes that's an adapter's name whole, `"filter_map"` the
 * one adapter `filter_map`, never its words, `filter` and `map`, whose rows
 * and, through what calls them, `flatten`'s, the filter_map flip's one
 * entry ran, 84,036 of the matrix's and 12,172 of the conformance table's
 * (009fdbb06, 2026-11-17). `undefined` where none is a name whole. */
export function entryAdapters(entries: Hunk, adapters: Set<string>): string[] | undefined {
  const names = [...entries.added, ...entries.removed].map((entry) => entry.replace(/^"|"$/g, ""));
  const whole = [...new Set(names.filter((name) => adapters.has(name)))].sort();
  return whole.length > 0 ? whole : undefined;
}

/** The rows of a table's cases each name is of: of adapters, those whose
 * chain has it; of consumers, those whose consumer it begins; generic, the
 * generic sources'. */
export function pattern(adapters: Set<string>, consumers: Set<string>, generic: boolean): RegExp | undefined {
  const alt = (list: Set<string>) => [...list].sort().map(escaped).join("|");
  const parts = [
    adapters.size > 0 ? `^[^|]+\\| (?:[^|]*\\.)?(?:${alt(adapters)})(?: [^.|]+)?(?:\\.[^|]*)? \\|` : undefined,
    consumers.size > 0 ? `^[^|]+\\|[^|]+\\| (?:${alt(consumers)})(?: [^|]+)? \\|` : undefined,
    generic ? "^generic " : undefined,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : new RegExp(parts.join("|"));
}

/** What the change from `base` to `head` runs of each table, in
 * `iteratorPaths`' `files`. */
export function pick(base: string, head: string | undefined, files: string[], parts: number): Picked[] {
  return pickedOf(hunks(base, head, files), parts);
}

/** What `found`, a change's hunks to the iterators' code, runs of each
 * table. */
export function pickedOf(found: Hunk[], parts: number): Picked[] {
  if (found.length === 0) return [];
  return (["matrix", "conformance"] as const).flatMap((table) => {
    const cases: Case[] = table === "matrix" ? allCases() : conformanceCases();
    const adapters = new Set(cases.flatMap((c) => c.chain.map((a) => a.name.split(" ")[0])));
    const consumers = new Set(cases.map((c) => c.consumer.name.split(" ")[0]));
    const why: string[] = [];
    const picked = { adapters: new Set<string>(), consumers: new Set<string>(), generic: false };
    const removing = new Set<string>();
    let everyAdapter = false;
    // What the change's hunks of each file add, which a hunk's removed code
    // said again there was moved, not removed.
    const saidIn = new Map<string, Set<string>>();
    for (const each of found) for (const id of each.added.flatMap(identifiers)) saidIn.set(each.file, (saidIn.get(each.file) ?? new Set()).add(id));
    for (const found_ of found) {
      const given = naming(found_, adapters, consumers);
      if (given === undefined) {
        why.push(`${found_.file}:${found_.at}: outside any function: none`);
        continue;
      }
      // A list's entries alone, those its diff adds and removes.
      const entries = entriesOf(given);
      const hunk = entries ?? given;
      const { adapters: words, consumers: c, generic, shared: sharedHunk, removes, decides } = named(hunk, adapters, consumers, saidIn.get(hunk.file));
      const a = (entries !== undefined && hunk === entries ? entryAdapters(hunk, adapters) : undefined) ?? words;
      // What's taken away more than put back, or what decides each chain's
      // form, decides for each row of what it names: every one runs (#823,
      // #1780).
      for (const name of a) (removes || decides ? removing : picked.adapters).add(name);
      for (const name of c) picked.consumers.add(name);
      picked.generic ||= generic;
      const none = a.length === 0 && c.length === 0 && !generic;
      if (sharedHunk || none) everyAdapter = true;
      const said = [...a, ...c, ...(generic ? ["generic"] : [])].join(", ") || "none";
      why.push(`${hunk.file}:${hunk.at}: ${said}${entries ? " (its list's entries)" : ""}${a.length === 0 ? "" : decides ? " (decides: each row)" : removes ? " (removes: each row)" : ""}${sharedHunk ? " (shared: pairs)" : none ? " (names none: pairs)" : ""}`);
    }
    // Each name reaches what calls it, `map` the rows of `flatten`.
    for (const set of [removing, picked.adapters]) {
      const all = reached(set);
      const more = [...all].filter((name) => !set.has(name));
      if (more.length > 0) why.push(`${[...set].sort().join(", ")} reach ${more.sort().join(", ")}, whose text calls them`);
      for (const name of more) set.add(name);
    }
    const picks: Picked[] = [];
    // One budget for the change, its rows taken in turn: what's removed,
    // each row whatever its count, as a sample of it would miss what the
    // removal decided for (#823); a sample of each adapter with each
    // consumer, of a change to what they share, a fifth of it, at most and
    // at least, past what's removed; then what's named. What's past what's left is
    // `pairs` of it, as many of each pairing as fit, said so (#856's
    // measure: 31,676 rows of a removal and `pairs` took 868 s inside
    // check:fast, past its cap).
    const budget = { [table]: budgetOf(table, parts) } as Record<Picking, number>;
    let left = budget[table];
    const take = (matching: Case[], source: string, label: string) => {
      if (matching.length === 0 || left <= 0) {
        if (matching.length > 0) why.push(`${label}: past ${budget[table]} rows, none left; ITERATOR_MATRIX='${source}' runs its ${matching.length}`);
        return;
      }
      if (matching.length <= left) {
        picks.push({ table, setting: source, rows: matching.length, why: [] });
        left -= matching.length;
        return;
      }
      let per = 60;
      while (per > 1 && pairs(matching, per).length > left) per = Math.floor(per * 0.8);
      const rows = pairs(matching, per).length;
      picks.push({ table, setting: `pairs:${per}${source}`, rows, why: [] });
      why.push(`${label}: past what's left of ${budget[table]} rows (${matching.length}), ${per} of each pairing; ITERATOR_MATRIX='${source}' runs each`);
      left -= rows;
    };
    const whole = pattern(removing, new Set(), false);
    if (whole) {
      const removed = cases.filter((c) => whole.test(c.id));
      picks.push({ table, setting: `/${whole.source}/`, rows: removed.length, why: [] });
      left -= removed.length;
      if (left < 0) why.push(`what's removed or decided: ${removed.length} rows, past ${budget[table]}, each run (#823, #1780)`);
    }
    const shared = everyAdapter ? pairs(cases, table === "matrix" ? 60 : 10) : [];
    const sharedCap = Math.min(shared.length, Math.floor(budget[table] / 5));
    const some = pattern(picked.adapters, picked.consumers, picked.generic);
    if (some) {
      const reserve = Math.min(sharedCap, left);
      left -= reserve;
      take(cases.filter((c) => some.test(c.id) && !whole?.test(c.id)), `/${some.source}/`, "what's named");
      left += reserve;
    }
    if (everyAdapter) {
      left = Math.max(left, Math.min(shared.length, sharedCap));
      if (shared.length <= left) picks.push({ table, setting: "pairs", rows: shared.length, why: [] });
      else take(cases, "", "what every adapter shares");
    }
    if (picks.length > 0) picks[0].why = why;
    return picks;
  });
}

if (import.meta.main) {
  const [given, head] = process.argv.slice(2);
  const base = given ?? Bun.spawnSync(["git", "merge-base", "HEAD", "origin/main"], { cwd: root }).stdout.toString().trim();
  const { iteratorPaths } = await import("./iteratorSlice");
  const range = head === undefined ? [base] : [base, head];
  const files = Bun.spawnSync(["git", "diff", "--name-only", ...range], { cwd: root }).stdout.toString().split("\n").filter(Boolean);
  const globs = iteratorPaths.map((path) => new Bun.Glob(path));
  const { caseParts, machine } = await import("./shard");
  const parts = caseParts(machine().cores * 2);
  for (const p of pick(base, head, files.filter((file) => globs.some((glob) => glob.match(file))), parts)) {
    for (const line of p.why) console.log(`  ${line}`);
    console.log(`${p.table}: ${p.rows} rows, ITERATOR_MATRIX='${p.setting}'`);
  }
}
