// A set of work split across machines that run at once, as CI runs the
// mutations (DEVELOPMENT.md): shard `index` of `count`. (`bun test` splits
// the suite itself, `--shard`, by how long each file took.) And how much
// of a machine's cores and memory the work run at once on it may hold.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { availableParallelism, freemem, platform, totalmem } from "node:os";
import { leaseStore, liveLeases } from "./leases";

/** Shard `index`, from 1, of `count`: the items, sorted, dealt out in turn,
 * so each is in exactly one shard, whatever order they're given in. */
export function shard<T extends string>(items: T[], index: number, count: number): T[] {
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`a shard is 1 to ${count}, not ${index}`);
  }
  return [...items].sort().filter((_, i) => i % count === index - 1);
}

/** The part, from 1, of `count` that `name` is in, by a hash of the name
 * alone (32-bit FNV-1a): another name added or gone moves none, as
 * `shard`'s place in the sorted list would, so what names a case's part,
 * a mutation's test file, stays right (#2465). */
export function partOf(name: string, count: number): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(name)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return (hash % count) + 1;
}

/** The parts the crate pairs' table runs in, a test file each
 * (test/crates-pairs-<i>.test.ts), as bun's pool and CI's suite take a file
 * as their unit: a fixed count, not one sized to the machine, which a file
 * name can't follow. Three of some 23 s each of CI's 69 s (#2465). */
export const cratePairParts = 3;

/** The parts the export net runs in (test/export-net-parts.ts), a test
 * file each (test/export-net-<i>.test.ts), each the tests a hash of its
 * title puts in it (`partOf`): one file ran its 221 serially, 267 s of
 * one core of the M1's eight. A fixed count, as `cratePairParts` is. */
export const exportNetParts = 6;

/** Shard `index`, from 1, of `count`, of items that take time: each, the
 * longest first, given to the shard with the least time so far, the first
 * of those that tie, by `seconds` of each, those it doesn't know the median
 * of those it does. Each is in exactly one shard, whatever order they're
 * given in, as every shard given the same times deals the same: the
 * mutations, whose time is mostly a few, so dealt out in turn one shard of
 * the nightly's 16 took 411 min of work and another 230 (nightly
 * 43650311159, docs/dev-loop.md). */
/** The shard with the least load so far, the first of those even. */
function leastLoaded(load: number[]): number {
  let least = 0;
  for (let i = 1; i < load.length; i++) if (load[i]! < load[least]!) least = i;
  return least;
}

export function balanced<T extends string>(items: T[], index: number, count: number, seconds: ReadonlyMap<string, number>): T[] {
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`a shard is 1 to ${count}, not ${index}`);
  }
  const known = items.flatMap((item) => (seconds.has(item) ? [seconds.get(item)!] : [])).sort((a, b) => a - b);
  const usual = known.length === 0 ? 1 : known[Math.floor(known.length / 2)]!;
  const time = (item: T) => seconds.get(item) ?? usual;
  const sorted = [...items].sort((a, b) => time(b) - time(a) || (a < b ? -1 : a > b ? 1 : 0));
  const load = new Array<number>(count).fill(0);
  const mine: T[] = [];
  for (const item of sorted) {
    const least = leastLoaded(load);
    load[least] = load[least]! + time(item);
    if (least === index - 1) mine.push(item);
  }
  return mine.sort();
}

/** Shard `index` of `count` of the mutations, `bun scripts/mutations.ts
 * --shard=i/n --timings=<dir>`: by what each took in the runs whose
 * `timings.json`s are under `dir`, its build's share and its tests
 * (`balanced`), as CI's shards are given the last nightly's (`ci.ts
 * mutation-timings`); with none given, dealt out in turn (`shard`). */
export function timedShard<T extends string>(items: T[], index: number, count: number, dir?: string, groupOf?: (item: string) => string | undefined, controls?: Controls): T[] {
  if (dir === undefined) return shard(items, index, count);
  return groupOf === undefined ? balanced(items, index, count, timingsUnder(dir)) : balancedByGroup(items, index, count, timingsUnder(dir), groupOf, controls);
}

/** What an item adds to its shard beside its own time, by keys the shard's
 * other items share, each run once a shard: a mutation's tests as the
 * compiler is (`controlRuns`), 10 to 19 min of a nightly shard, which the
 * deal left out (#2304). */
export type Controls = (item: string) => readonly (readonly [string, number])[];

/** Of `items`, shard `index` of `count`, by what each took, `seconds`, and
 * of one no run timed, a change's new mutation, an estimate: the median of
 * its group's timed ones, `groupOf`'s, a mutation's file, whose build it
 * shares; else the timed ones' 90th percentile, a new site's build and
 * tests being the costly kind. Those untimed are dealt first, in turn, the
 * longest first, so no shard takes several of them; then the timed, the
 * longest first, each to the shard with the least so far. Of run
 * 43976170163's eight shards, dealt as the median, 10.7 s, its change's new
 * mutations made one 536 s and another 277 (2026-11-17). */
export function balancedByGroup<T extends string>(items: T[], index: number, count: number, seconds: ReadonlyMap<string, number>, groupOf: (item: string) => string | undefined, controls?: Controls): T[] {
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`a shard is 1 to ${count}, not ${index}`);
  }
  return dealtByGroup(items, count, seconds, groupOf, controls).shards[index - 1]!;
}

/** What a mutation no run timed is expected to take where no run timed
 * any: a check's twenty a machine in five minutes or so. Alike, they're
 * dealt in turn. */
export const UNTIMED_SECONDS = 15;

/** A mutation shard's test slots: `run` starts each work once those
 * running leave `weight` of `limit` free, or none runs, in the order they
 * asked. `weight`, the cores the work keeps busy, one of a test file's run,
 * `casePartCores` of a part of a file of cases: counted one each, a sweep
 * of mutants against the whole corpus ran 12 parts at once on 12 cores, a
 * load of 32 (2026-11-19). `holder`, where given, gains the seconds the
 * work held its slot, never those it waited for one: timed from its
 * asking, a nightly's mutation waited minutes behind thousands of others'
 * tests, its median 482 s and 90th percentile 987, where a check's run of
 * the same took 2 to 8 (main's merged times of run 44441216357). */
export function slots(limit: number): <T>(work: () => Promise<T>, holder?: { seconds: number }, weight?: number) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (work, holder, weight = 1) => {
    while (running > 0 && running + weight > limit) await new Promise<void>((resume) => waiting.push(resume));
    running += weight;
    const began = performance.now();
    try {
      return await work();
    } finally {
      if (holder !== undefined) holder.seconds += (performance.now() - began) / 1000;
      running -= weight;
      waiting.splice(0).forEach((resume) => resume());
    }
  };
}

/** A mutation's share of its shard's time, as its `timings.json` keeps
 * it, so a shard's mutations' shares sum to what their part of it takes:
 * its build's own seconds over the shard's build workers, `jobs`, and the
 * seconds its tests held a slot over the shard's test slots, `testSlots`. */
export function shareOfShard(own: { build: number; tests: number }, jobs: number, testSlots: number): { build: number; tests: number } {
  return { build: own.build / jobs, tests: own.tests / testSlots };
}

/** `balancedByGroup`'s deal of `items` to `count` shards: each shard's
 * items, sorted, and what it's expected to take, in seconds, its untimed
 * items by their estimate. `plan` sizes the mutations' machines by it, as
 * each shard deals its own by it. Of `controls`, each item's runs its
 * shard makes once, its load holds them too, and a timed item goes where
 * its time and the runs it adds there are least, so mutations of one test
 * file share its control (#2304). */
export function dealtByGroup<T extends string>(items: T[], count: number, seconds: ReadonlyMap<string, number>, groupOf: (item: string) => string | undefined, controls?: Controls): { shards: T[][]; load: number[] } {
  const all = [...seconds.values()].sort((a, b) => a - b);
  const p90 = all.length === 0 ? UNTIMED_SECONDS : all[Math.min(all.length - 1, Math.floor(all.length * 0.9))]!;
  const byGroup = new Map<string, number[]>();
  for (const [name, time] of seconds) {
    const group = groupOf(name);
    if (group !== undefined) byGroup.set(group, [...(byGroup.get(group) ?? []), time]);
  }
  const estimate = (item: string) => {
    const known = (byGroup.get(groupOf(item) ?? "") ?? []).sort((a, b) => a - b);
    return known.length === 0 ? p90 : known[known.length >> 1]!;
  };
  const byName = (a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
  const untimed = items.filter((item) => !seconds.has(item)).sort((a, b) => estimate(b) - estimate(a) || byName(a, b));
  const timed = items.filter((item) => seconds.has(item)).sort((a, b) => seconds.get(b)! - seconds.get(a)! || byName(a, b));
  const load = new Array<number>(count).fill(0);
  const shards: T[][] = Array.from({ length: count }, () => []);
  const held: Set<string>[] = Array.from({ length: count }, () => new Set());
  const added = (at: number, item: string) => (controls?.(item) ?? []).reduce((sum, [key, cost]) => (held[at]!.has(key) ? sum : sum + cost), 0);
  const put = (at: number, item: T, own: number) => {
    load[at] = load[at]! + own + added(at, item);
    for (const [key] of controls?.(item) ?? []) held[at]!.add(key);
    shards[at]!.push(item);
  };
  untimed.forEach((item, k) => put(k % count, item, estimate(item)));
  for (const item of timed) {
    const own = seconds.get(item)!;
    if (controls === undefined) {
      put(leastLoaded(load), item, own);
      continue;
    }
    let best = 0;
    for (let at = 1; at < count; at++) if (load[at]! + added(at, item) < load[best]! + added(best, item)) best = at;
    put(best, item, own);
  }
  return { shards: shards.map((shard) => shard.sort()), load };
}

/** The test files shard `index` of `count` runs of `files`, by their
 * times, `seconds` (`testFileSeconds`): `dealtByGroup`'s, the one deal
 * `plan` expects each shard's time by (`testShards`) and `bun run test`
 * runs, so a shard runs what it was expected to (2e's lesson). */
export function testShardFiles<T extends string>(files: T[], index: number, count: number, seconds: ReadonlyMap<string, number>): T[] {
  if (!Number.isInteger(index) || !Number.isInteger(count) || index < 1 || index > count) {
    throw new Error(`a shard is 1 to ${count}, not ${index}`);
  }
  return dealtByGroup(files, count, seconds, () => "suite").shards[index - 1]!;
}

/** The fewest of `choices`, machines a check may split work across, whose
 * every shard is expected to take `budget` seconds or less, `expected`'s
 * seconds of each shard of that many; else the fewest whose slowest shard
 * is expected soonest, as more machines than those end it no sooner: a
 * shard whose test drives a browser, its install and the compiler's tests
 * as it is over the budget before any mutant, took the most, 16, of one
 * mutation (#2220). The one rule that sizes a check's mutations' machines
 * (`mutationShards`) and its suite's (`testShards`), each by its own
 * shards' expected seconds. */
export function fewestShards(choices: readonly number[], expected: (count: number) => number[], budget: number): number {
  const slowest = choices.map((count) => Math.max(0, ...expected(count)));
  const fits = choices.findIndex((_, i) => slowest[i]! <= budget);
  if (fits !== -1) return choices[fits]!;
  const soonest = Math.min(...slowest);
  return choices[slowest.findIndex((seconds) => seconds <= soonest)]!;
}

/** What a test shard's run measured besides its files' times, which `bun
 * run test` keeps beside them in its timings, `shard` (scripts/test.ts):
 * of a shard of `count`, the rest of the suite's wall seconds, `rest`, and
 * its files' recorded seconds, `recorded`, by which each file's time is its
 * share of that wall (`testFileSeconds`); the pool of the files of cases,
 * its wall from its first part's start to its last's end, and its parts'
 * own seconds, the corpus's with how many cases they ran, the metamorphic
 * sample's; and the browsers' files run after both, their wall and how many. */
export type ShardRun = {
  count: number;
  /** Its machine's processor, as Node names it: GitHub's runners come in
   * tiers of speed (`ShardFacts`' `pace`), which a later plan may tell
   * apart by it. None of a run before 2026-11-19's. */
  cpu?: string;
  rest: number;
  recorded: number;
  pool: { wall: number; corpus: { seconds: number; cases: number }; metamorphic: { seconds: number } };
  browsers: { wall: number; files: number };
};

/** How long each test file took, in seconds, of the runs whose `bun test
 * --update-timings` files `paths` are (`{ version: 1, files: { [file]: ms },
 * shard? }`), the first that timed a file its time: of a run that kept what
 * its shard measured (`ShardRun`), the file's share of its rest's wall, its
 * recorded time times `rest / recorded`, as a mutation's time is its share
 * of its shard (`shareOfShard`). A file's recorded time is its wall beside
 * the others its run ran at once, so it's longer the more ran beside it:
 * of six runs' raw times, mostly a few files' runs, a check of nearly
 * everything took 1.58 times the 2,298 s plan expected (check
 * 44480685461). `measuredOnly`, `plan`'s, passes over a run that kept no
 * such share, an earlier one's; `plan.json`, which `plan` wrote of
 * shares, is read as it is. */
export function testFileSeconds(paths: string[], measuredOnly = false): Map<string, number> {
  const seconds = new Map<string, number>();
  for (const path of paths) {
    if (!existsSync(path)) continue;
    const timings: { files?: Record<string, number>; shard?: ShardRun } = JSON.parse(readFileSync(path, "utf8"));
    if (measuredOnly && timings.shard === undefined) continue;
    const share = timings.shard !== undefined && timings.shard.recorded > 0 ? timings.shard.rest / timings.shard.recorded : 1;
    for (const [file, ms] of Object.entries(timings.files ?? {})) if (!seconds.has(file)) seconds.set(file, (ms / 1000) * share);
  }
  return seconds;
}

/** What the test shards' runs of `paths` measured of the parts of a shard
 * its files' shares don't hold (`ShardRun`), for `plan` to expect each
 * shard's time by: a corpus case's seconds in the pool; the metamorphic
 * sample's whole seconds, a shard's times its count, the mean of the shards
 * that ran it; the pool's wall per second of its parts, as its width,
 * narrower while the rest runs, gives; a browsers' file's wall; and the
 * slowest pace of a run, its pool's wall over what these expect of it,
 * which `plan` expects every shard at, as a check waits on its slowest.
 * GitHub's standard runners come in tiers: the same build of the
 * compiler's three crates took 88 to 94 s, 104 to 125 s or 138 to 152 s in
 * 52 test shards of main's 34 checks of 2026-11-18 and 19, 20 the slowest,
 * so one of two shards is slow 62% of the time. Check 44493804830's two,
 * 678 s each expected at the mean, took 1,102 s on a slow one (its build
 * 149 s, its pool 827 s, pace 1.48) and 688 s on a fast one (88 s, 499 s,
 * 0.89). None where no run kept them. */
export type ShardFacts = { secondsPerCase: number; metamorphic: number; poolWallPerSecond: number; browserSeconds: number; pace: number };
export function shardFacts(paths: string[]): ShardFacts | undefined {
  const runs = paths.flatMap((path) => {
    if (!existsSync(path)) return [];
    const { shard }: { shard?: ShardRun } = JSON.parse(readFileSync(path, "utf8"));
    return shard === undefined ? [] : [shard];
  });
  if (runs.length === 0) return undefined;
  const sum = (of: (run: ShardRun) => number, runs_: ShardRun[] = runs) => runs_.reduce((total, run) => total + of(run), 0);
  const cases = sum((run) => run.pool.corpus.cases);
  const metamorphic = runs.filter((run) => run.pool.metamorphic.seconds > 0);
  const pooled = sum((run) => run.pool.corpus.seconds + run.pool.metamorphic.seconds);
  const pages = sum((run) => run.browsers.files);
  const secondsPerCase = cases === 0 ? 0 : sum((run) => run.pool.corpus.seconds) / cases;
  const metamorphicSeconds = metamorphic.length === 0 ? 0 : sum((run) => run.pool.metamorphic.seconds * run.count, metamorphic) / metamorphic.length;
  const poolWallPerSecond = pooled === 0 ? 0 : sum((run) => run.pool.wall) / pooled;
  // Each run's pool's wall over what the mean expects of its parts.
  const paces = runs.flatMap((run) => {
    const expected = (run.pool.corpus.cases * secondsPerCase + (run.pool.metamorphic.seconds > 0 ? metamorphicSeconds / run.count : 0)) * poolWallPerSecond;
    return expected > 0 ? [run.pool.wall / expected] : [];
  });
  return {
    secondsPerCase,
    metamorphic: metamorphicSeconds,
    poolWallPerSecond,
    browserSeconds: pages === 0 ? 0 : sum((run) => run.browsers.wall) / pages,
    pace: Math.max(1, ...paces),
  };
}

/** What each took of the runs' `timings.json`s under `dir`, in seconds, by
 * its name, of the files in their sorted order, a later one's over an
 * earlier's: none where there's none. */
export function timingsUnder(dir: string): Map<string, number> {
  const seconds = new Map<string, number>();
  if (!existsSync(dir)) return seconds;
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === "timings.json")
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) {
    const timings: Record<string, { build: number; tests: number }> = JSON.parse(readFileSync(file, "utf8"));
    for (const [name, time] of Object.entries(timings)) seconds.set(name, time.build + time.tests);
  }
  return seconds;
}

/** `timingsUnder`'s, of each folder a `timings.json` is in under `dir`, a
 * run's shards' downloaded each to its own, `mutation-timings-<n>/`: by
 * shard, so each is judged against its own machine (`normalizedShardTimes`). */
export function timingsByShard(dir: string): Map<string, Map<string, number>> {
  const shards = new Map<string, Map<string, number>>();
  if (!existsSync(dir)) return shards;
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === "timings.json")
    .map((entry) => entry.parentPath)
    .sort();
  for (const folder of files) shards.set(folder, timingsUnder(folder));
  return shards;
}

/** How many parts a file of cases runs in at once on `cores`, each a
 * process of its own, `RUST_JS_CASES=i/n` (test/support.ts): one for each
 * two cores. A case is a compile, then its runs, one core at a time, so
 * the cores a part leaves are the other files'. On 12 cores, 3 parts took
 * 85 s, 6 take 70 s, and 10 took 72 s, the rest twice as long and a test
 * of them timing out: it's bound by its CPU time. */
export function caseParts(cores: number): number {
  return Math.max(2, Math.floor(cores / 2));
}

/** The cores a part of a file of cases keeps busy, of `cores`, by
 * `caseParts`' rule: what a run that starts such parts beside other work
 * counts each as (`slots`). */
export function casePartCores(cores: number): number {
  return Math.max(1, Math.floor(cores / caseParts(cores)));
}

/** How many parts a file of cases is cut in where a pool of the `cores`
 * runs them, as `check:fast` does, each part a job it starts once a core
 * is free: one a core. A part keeps one core busy, as measured, not the
 * two `caseParts` gives it, and parts this small leave no part alone at
 * the end: on 12 cores, 6 parts of a minute kept the cores 63% busy, 12 of
 * 32 s beside the other jobs 92% (2026-11-07). */
export function pooledParts(cores: number): number {
  return Math.max(2, cores);
}

/** Of CI's 4-core runners, the slowest a whole-corpus case was measured to
 * take, seconds of a core: a `--corpus` control's part of some 1,450 cases
 * took 12 min 3 s to 20 min 6 s across 15 shards, and one didn't finish in
 * its 20 min (rustc tests 45093581580 and 45106468975, #2375), 0.83 s a
 * case at the slowest; 1 s, with room. */
export const wholeCorpusCaseSeconds = 1;

/** How many parts a run of the whole corpus, `cases` of them, is cut in on
 * `cores`: one a core, as `pooledParts` measured a part's, and enough that
 * each, at `wholeCorpusCaseSeconds` a case, is under half its limit,
 * `limitMs`, which still ends a hang: a mutation's control and its mutant
 * judged against every case (`--corpus`, #2375). Strictly under: no part
 * of more cases than `casesUnderHalf`, as a part of `limitMs / 2` exactly,
 * 2,997 cases' 600 in 5, isn't under it (#2488). */
export function wholeCorpusParts(cores: number, cases: number, limitMs: number): number {
  return Math.max(pooledParts(cores), Math.ceil(cases / casesUnderHalf(limitMs)));
}

/** The most cases a part of `limitMs` runs, at `wholeCorpusCaseSeconds`
 * each, strictly under half its limit. */
function casesUnderHalf(limitMs: number): number {
  return Math.ceil(limitMs / 2 / (wholeCorpusCaseSeconds * 1000)) - 1;
}

/** How many jobs a `--corpus` dispatch's shared control is run in, each of
 * `cores`: enough that each job's share of the whole corpus, `cases` run
 * as the compiler is and with one that compiles nothing, at
 * `wholeCorpusCaseSeconds` a case, is under half its limit, `limitMs`, as
 * each of `wholeCorpusParts`' parts is. In one job it was 16 min on every
 * shard's way, as the shards wait for it (rustc tests 45155212621, #2375). */
export function controlParts(cores: number, cases: number, limitMs: number): number {
  return Math.max(1, Math.ceil((2 * cases) / cores / casesUnderHalf(limitMs)));
}

/** How many of the suite's parts of a file of cases, the corpus's and the
 * metamorphic sample's, `bun run test` runs at once on `cores` (its
 * pool, scripts/test.ts): one for each two cores while the rest of the
 * suite runs beside them, which keeps the others, and every core once it
 * has ended. Each part a share of `casePoolParts` small enough that none
 * is left alone at the end: with two parts a shard of all at once, CI's
 * shard 1 ran its two corpus parts alone on two of its four cores for 5.5
 * minutes after the rest ended (check 43700659375). */
export function casePoolWidth(cores: number, restRunning: boolean): number {
  return restRunning ? caseParts(cores) : pooledParts(cores);
}

/** How many parts of each file of cases a shard's pool runs on `cores`:
 * the corpus's two for each core, the metamorphic sample's, of some 20
 * cases each of 40 rewrites, one. */
export function casePoolParts(file: keyof typeof caseFiles, cores: number): number {
  return file === "corpus" ? 2 * pooledParts(cores) : pooledParts(cores);
}

/** The files of cases `bun run test` runs through its pool, apart from the
 * rest of the suite's `bun test --parallel`. */
export const caseFiles = { corpus: "test/corpus.test.ts", metamorphic: "test/metamorphic.test.ts" } as const;

/** Each part of the files of cases shard `index` of `count` runs on
 * `cores`, the metamorphic sample's first, as each part of it is longer. */
export function casePoolJobs(index: number, count: number, cores: number): { file: string; part: string }[] {
  return (["metamorphic", "corpus"] as const).flatMap((file) =>
    caseShardParts(index, count, casePoolParts(file, cores)).map((part) => ({ file: caseFiles[file], part })),
  );
}

/** The most memory, in GB, one job of each kind held at once, its process
 * and every one it started, sampled every 200 ms on a quiet Mac mini of 8
 * cores and 16 GB (2026-11-09, #1084), rounded up. A build of the
 * compiler's crate is the one that counts, rustc alone: 3.4 GB building it
 * whole, as a mutation's first build in its target is, or a batch's of many
 * files, 1.6 GB again after one file's change; `cargo test`'s 2.0 and
 * clippy's 1.8. A test file, or a part of the corpus or of a net, each a
 * compile at a time, holds 0.1 to 0.3, the largest 1.8, a crate of the
 * crate corpus 0.5 (2.1 GB, four at once); `check:fast --all` whole, its
 * pool held to the budget below, 5.0 GB. Measured again on the quiet M5
 * Pro, 18 cores and 48 GB (2026-11-24, the compiler grown by its crates'
 * split and the MIR analyses), and held: the largest one process of a
 * build of the compiler's crates in a fresh target, rustc, 3.2 GB (its
 * whole tree, cargo's and sccache's processes each counting the pages they
 * share, 3.9); of `cargo test` built and run 1.3, of clippy `--all-targets`
 * 0.9; a corpus part of 18, cold, 1.7 its whole tree, compiler.test 1.2;
 * the crate corpus whole 4.2 at 9 at once, 4.8 at 18. */
export const peakGB = { compilerBuild: 3.5, compilerCheck: 2, crate: 0.6, test: 0.3 };

/** The bytes free for a run as it starts, read once a process: on macOS
 * the kernel's own share, `memory_pressure`'s free percentage of the
 * memory, which counts what it can take back of the files' cache, 85% of
 * 16 GB on a quiet machine where `freemem()`'s pages never used were 27%;
 * elsewhere `freemem()`, Linux's `MemAvailable`. */
let available: number | undefined;
export function availableMemory(): number {
  if (available !== undefined) return available;
  const said = platform() === "darwin" ? spawnSync("memory_pressure", ["-Q"], { encoding: "utf8" }).stdout?.match(/free percentage: (\d+)%/) : null;
  available = said ? (Number(said[1]) / 100) * totalmem() : freemem();
  return available;
}

/** The GB the work a run starts at once may hold together: the machine's
 * memory, `total` bytes, less 6 GB, what the system, the agent and the apps
 * beside it keep, and no more than what's free as it starts, `free` bytes,
 * less 2 GB, where other apps hold more of it, a browser's or another
 * session's. On 16 GB, four builds of the compiler at once with a test on
 * each core, 16.4 GB, set off Claude Code's low-memory guard (#1084). */
export function memoryBudget(total = totalmem(), free = availableMemory()): number {
  return Math.max(peakGB.compilerBuild, Math.min(total / 2 ** 30 - 6, free / 2 ** 30 - 2));
}

/** The bytes one process of the work run at once may hold, a test's or
 * what it keeps running, a native run or a kept compiler (#2301): the
 * memory the machine's runs may hold together (`memoryBudget`) shared by
 * one on each core, as the most that run at once, at least 512 MB. */
export function testShareBytes(budgetGB = memoryBudget(), cores = allCores()): number {
  return Math.max(512 * 2 ** 20, Math.floor((budgetGB * 2 ** 30) / cores));
}

/** The machine's own cores, `availableParallelism()`, a container's share
 * of them where it has one, whoever is using them: what a load is a
 * multiple of (scripts/timing.ts' `loadScale`), what a test process's
 * memory share divides by (`testShareBytes`), and what a check cuts its
 * work by, so a part's name, `corpus 3/18`, and its usual stay the same
 * however busy the machine is. How many of them a run may use is
 * `machine().cores`. */
export function allCores(): number {
  return availableParallelism();
}

/** Where a run is told the cores it may use by the run that started it:
 * check:fast's pool gives each job the cores it counts the job holding
 * (`coresEnv`), so what the job starts at once, its tests, its parts, its
 * builds, sizes to its share, not to the whole machine's (#2684). Set by
 * the run that starts the work, never by hand: a run started by hand
 * measures the machine (`machine`). */
export const coresGiven = "RUST_JS_CORES";

/** What a run tells the work it starts of the `cores` it may use: rust-js's
 * own runners in `RUST_JS_CORES` (`machine`), and the tools it runs in
 * their own words, Cargo's builds in `CARGO_BUILD_JOBS` and Rust's test
 * harness in `RUST_TEST_THREADS`, each the machine's every core when not
 * told. In a check of a compiler change, clippy, `cargo test` and the
 * crates for WASI, each counted as two cores, each ran rustc on all 15
 * cores, and the mutations' job, counted as four, ran a test on every core
 * beside its builds: the load at 30 for six minutes, a job stopped at its
 * limit on a quiet machine (2026-12-04). */
export function coresEnv(cores: number): Record<string, string> {
  const n = String(Math.max(1, Math.ceil(cores - 1e-9)));
  return { [coresGiven]: n, CARGO_BUILD_JOBS: n, RUST_TEST_THREADS: n };
}

/** Each process's parent and the CPU seconds it has used, by its pid, of
 * `ps -Axo pid=,ppid=,time=`'s lines; its time `[[dd-]hh:]mm:ss.cc`. */
export type ProcessTimes = Map<number, { parent: number; cpu: number }>;
export function processTimes(ps: string): ProcessTimes {
  const times: ProcessTimes = new Map();
  for (const line of ps.split("\n")) {
    const row = line.trim().match(/^(\d+)\s+(\d+)\s+(?:(\d+)-)?([\d:.]+)$/);
    if (!row) continue;
    const seconds = row[4]!.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
    times.set(Number(row[1]), { parent: Number(row[2]), cpu: Number(row[3] ?? 0) * 86_400 + seconds });
  }
  return times;
}

/** The machine's processes at a moment, `at` ms. */
export type Reading = { at: number; processes: ProcessTimes };

/** How many cores the work outside rust-js's runs kept busy between two
 * readings: every process's CPU seconds over the time between, but those
 * of the trees of `ours`, the pids of this run and of the runs that hold
 * the machine's leases, whose shares the leases count already
 * (scripts/leases.ts' `sharers`), and the kernel's, pid 0, whose work is
 * every process's, the run's own I/O too. A process started between the
 * two counts all it used; one that ended between them, nothing, so short
 * work outside is counted short, never the run's own counted as another's.
 * The M5 Pro's NativeLink helper, up to 7 build actions for other Macs, its
 * 12 GiB Scala.js links among them, ran beside a check that took every
 * core, the load 42 to 57 on 18 and tests stopped at their limits (#2684). */
export function othersBusy(before: Reading, after: Reading, ours: number[]): number {
  const roots = new Set(ours);
  // Up its parents, to launchd's, pid 1, or to a root of ours.
  const isOurs = (pid: number): boolean => {
    for (let at = pid, steps = 0; at > 1 && steps < 64; steps++) {
      if (roots.has(at)) return true;
      at = after.processes.get(at)?.parent ?? before.processes.get(at)?.parent ?? 0;
    }
    return false;
  };
  let seconds = 0;
  for (const [pid, { cpu }] of after.processes) {
    if (pid === 0 || isOurs(pid)) continue;
    seconds += Math.max(0, cpu - (before.processes.get(pid)?.cpu ?? 0));
  }
  return seconds / Math.max(0.001, (after.at - before.at) / 1000);
}

/** The cores a run may use of the machine's `all`: those `given` it by
 * the run that started it (`coresGiven`); else the machine's less what
 * the work outside rust-js's runs keeps busy, `others()`, to the nearest
 * core, at least one, so a quiet machine's agent and system, a third of a
 * core, take none from it. A given count that isn't a whole number of
 * cores, at least one, is refused, never guessed at. */
export function usableCores(all: number, given: string | undefined, others: () => number): number {
  if (given !== undefined && given !== "") {
    const cores = Number(given);
    if (!Number.isInteger(cores) || cores < 1) throw new Error(`${coresGiven}=${given}: the cores a run's starter gives it are a whole number, at least 1`);
    return cores;
  }
  return Math.max(1, Math.round(all - others()));
}

/** What the work outside rust-js's runs keeps busy now, in cores, read
 * from `read()`'s readings of the machine's processes, `ours()` the roots
 * of the runs' trees (`othersBusy`): of the first ask, two readings
 * `first` ms apart; of a later one, the last reading and a new one, where
 * it's `every` ms old, else the last answer, so a pool that asks as each
 * job waits reads `ps`, some 20 ms, at most each `every` ms. */
export function othersWatch(read: () => Reading, ours: () => number[], now: () => number = Date.now, wait: (ms: number) => void = Bun.sleepSync, first = 250, every = 2000): () => number {
  let last: Reading | undefined;
  let answer = 0;
  return () => {
    if (last === undefined) {
      last = read();
      wait(first);
    } else if (now() - last.at < every) return answer;
    const next = read();
    answer = othersBusy(last, next, ours());
    last = next;
    return answer;
  };
}

/** The machine's processes now, by `ps`. */
function readProcesses(): Reading {
  const ps = spawnSync("ps", ["-Axo", "pid=,ppid=,time="], { encoding: "utf8" });
  return { at: Date.now(), processes: processTimes(ps.stdout ?? "") };
}

/** This process's and its run's lease holder's (`RUST_JS_LEASED`), and the
 * machine's live leases' holders: the roots of rust-js's runs' trees. */
function runRoots(): number[] {
  const held = existsSync(leaseStore) ? liveLeases().map((lease) => lease.pid) : [];
  return [process.pid, Number(process.env.RUST_JS_LEASED) || 0, ...held].filter((pid) => pid > 1);
}

const others = othersWatch(readProcesses, runRoots);

/** The machine a run sizes itself by: the cores it may use
 * (`usableCores`), and its memory, in GB, all of it and what's free
 * (`availableMemory`). Its cores: those its starter gave it; else, of a
 * run in the machine's lease (`RUST_JS_LEASED`, scripts/leases.ts), the
 * runs that size themselves by the machine (ADR 1146), the machine's less
 * what the work outside rust-js's runs keeps busy, measured as it's
 * asked, so asked again as a run goes they follow the work beside it, as
 * check:fast's pool asks before each job it starts; and of work in no
 * run, a test run by hand, light beside a run, or a CI runner's suite, the
 * machine's every core, `ps` unread. The one authority on how much of the
 * machine there is: every runner asks `atOnce` how many of a kind of job
 * to start together, or `machine()` itself, never the OS
 * (test/shards.test.ts holds it). */
export type Machine = { cores: number; totalGB: number; freeGB: number };
export function machine(): Machine {
  return { cores: usableCores(allCores(), process.env[coresGiven], process.env.RUST_JS_LEASED ? others : () => 0), totalGB: totalmem() / 2 ** 30, freeGB: availableMemory() / 2 ** 30 };
}

/** Each kind of job a runner starts many of, what it keeps busy and what
 * it holds at most (`peakGB`): a test file or a part of one, a compile at
 * a time, one core; a build of the compiler's crate, two; a crate's
 * native and JS Cargo builds and tests, the Crater's, two and some 2 GB
 * (2.1 GB of four at once, `peakGB`); a crate's `cargo check` and compile,
 * the crate corpus's, two and 0.6 GB; a test file's own compiles, two. */
export const jobKinds = {
  test: { cores: 1, gb: peakGB.test },
  compilerBuild: { cores: 2, gb: peakGB.compilerBuild },
  crateBuild: { cores: 2, gb: 2 },
  crateCheck: { cores: 2, gb: peakGB.crate },
  // A test file's own compiles, started together beside the pool's other
  // files: one for each two cores, so a file whose setup compiles many,
  // compiler.test.ts' examples, isn't the pool's tail, two on CI's four
  // (#2465).
  fileCompile: { cores: 2, gb: peakGB.test },
} as const;

/** How many jobs of `kind` a run starts at once on `on`: as many as its
 * cores keep busy and its memory budget (`memoryBudget`) holds, or `room`
 * GB of it where the run holds some apart, at least one. Fourteen tests
 * on 14 cores and 36 GB, eight on 8 and 16 GB, four on CI's four and 16
 * GB; seven of the compiler's builds on 14 cores, two on CI's. */
export function atOnce(kind: keyof typeof jobKinds, on: Machine = machine(), room = memoryBudget(on.totalGB * 2 ** 30, on.freeGB * 2 ** 30)): number {
  const job = jobKinds[kind];
  return Math.max(1, Math.min(Math.floor(on.cores / job.cores), Math.floor(room / job.gb)));
}

/** How many builds of the compiler's crate a run makes at once on `cores`,
 * each in a target of its own, as mutations' `--jobs` workers do: one for
 * each two cores, as a build keeps about two busy (`atOnce`), up to four,
 * and no more than the memory holds beside a test on each core. Past four
 * a build's own threads fill the cores: on 14 cores and 36 GB, seven builds
 * ran 656 mutations in 533 s where four ran 643 in 540 s, the load at 114
 * where it was 24 (2026-11-11); on 18 cores and 48 GB, nine ran 845
 * mutations in 443 s where four ran them in 417 s, the run's tests, not its
 * builds, holding the cores (2026-11-24). Two on CI's four cores and 16
 * GB, two on 8 cores and 16 GB, where the cores alone said four; one there
 * with 9 GB of it free. */
export const compilerBuildsMeasured = 4;
export function compilerBuilds(cores: number, total = totalmem(), free = availableMemory(), budget = memoryBudget(total, free)): number {
  const room = budget - cores * peakGB.test;
  return Math.min(compilerBuildsMeasured, atOnce("compilerBuild", { cores, totalGB: total / 2 ** 30, freeGB: free / 2 ** 30 }, room));
}

/** The builds a run makes at once of `asked`, its `--jobs`: as many as it
 * asks, never more than the memory holds (`compilerBuilds`), which an ask
 * lowers and never raises; with whether it was cut. `--jobs=12` on a Mac of
 * 16 GB and 12 cores, where the memory held one, built twelve at once,
 * some 42 GB, and the host stopped the run for its memory (2026-11-20). */
export function compilerBuildsAsked(
  asked: number | undefined,
  cores: number,
  total = totalmem(),
  free = availableMemory(),
  budget = memoryBudget(total, free),
): { builds: number; cut: boolean } {
  const held = compilerBuilds(cores, total, free, budget);
  if (asked === undefined || !(asked >= 1)) return { builds: held, cut: false };
  return { builds: Math.min(asked, held), cut: asked > held };
}

/** The parts, `i/n`, of a file of cases that shard `index` of `count`
 * runs, `perShard` of them at once: of `count` times as many in all, each
 * part in exactly one shard. */
export function caseShardParts(index: number, count: number, perShard: number): string[] {
  const parts = count * perShard;
  const all = Array.from({ length: parts }, (_, i) => i + 1);
  return all.filter((part) => (part - 1) % count === index - 1).map((part) => `${part}/${parts}`);
}

/** `--shard=2/4` among `args`: the shard and the count, or nothing. */
export function shardArg(args: string[]): { index: number; count: number } | undefined {
  const arg = args.find((a) => a.startsWith("--shard="));
  if (!arg) return undefined;
  const [index, count] = arg.slice("--shard=".length).split("/").map(Number);
  return { index, count };
}

/** Where the last run's shards' timings of each test file are kept, from
 * `target/`, for `bun run test` to balance this run's by: `bun
 * scripts/ci.ts test-timings` writes there what `plan` read of them, and
 * `bun run test` reads each file in it. */
export const shardTimings = "target/shard-timings";

/** How long `bun run test` lets a run of the suite take before it stops
 * it and fails (scripts/test.ts): 25 minutes, as a test worker on CI once
 * spun past its own timeout till the job was cancelled. Each of the
 * nightly's test shards is expected within 85% of it, its margin for a
 * slow runner, by the fewest shards that are: two were past it, three
 * within (#2680, test/shards.test.ts). */
export const SUITE_DEADLINE_SECONDS = 25 * 60;

/** The test files `bun run test` runs as its rest (`bun test --parallel`),
 * of `files`: every test file but the files of cases, which run in their
 * pool, and the browsers' (`browsers`), which run after both, and of a
 * push's, not `atNight`, the nightly's alone (`nightly`) left out too. The
 * files whose times its runs keep, and the nightly's `plan` reads
 * (scripts/ci.ts's `timingsRead`). */
export function restFiles(files: string[], atNight: boolean): string[] {
  const cases: readonly string[] = Object.values(caseFiles);
  return files
    .map((file) => (file.startsWith("test/") ? file : `test/${file}`))
    .filter((file) => file.endsWith(".test.ts") && !cases.includes(file) && !browsers.includes(file) && (atNight || !nightly.includes(file)))
    .sort();
}

/** `bun test`'s timings files, `own`, the checkout's, which it writes this
 * run's times to (`--update-timings`), and after it `planned`, the CI
 * runs' times `plan` read (`shardTimings`): it deals its `--parallel`
 * workers their files by them and starts the slowest first. Given the
 * checkout's alone, on CI a new checkout's, none, it started its files by
 * name, so the iterator matrix's 134 batches, one file of 530 to 800 s on
 * one core, started 600 to 1,092 s into its shard's run and ran past its
 * 25 minutes (#2680). Bun writes every time it read into `own`, the
 * plan's among them: what `timingsKept` keeps of it after. */
export function timingsArgs(own: string, planned: readonly string[]): string[] {
  return [own, ...planned].map((file) => `--timings=${file}`);
}

/** What `bun run test` keeps of its timings file after its runs, of
 * `before`, what it held before them, and `after`, what's there now: of
 * each file it ran, `ran`, bun's time, and of every other what it held
 * before, never a time bun wrote of the plan's (`timingsArgs`), which a
 * shard's timings would hand the next plan as its own, newer than the run
 * that took it. Where bun wrote none, a run stopped at its deadline, what
 * it held before, or nothing where it held nothing. */
export function timingsKept(before: string | undefined, after: string | undefined, ran: readonly string[]): string | undefined {
  if (after === undefined) return before;
  const wrote: { files?: Record<string, number> } = JSON.parse(after);
  const held: { files?: Record<string, number> } = before === undefined ? {} : JSON.parse(before);
  const measured = Object.entries(wrote.files ?? {}).filter(([file]) => ran.includes(file));
  return `${JSON.stringify({ ...wrote, files: { ...held.files, ...Object.fromEntries(measured) } }, null, 2)}\n`;
}

/** Where the suite's runs keep their JUnit reports (`junitReport`), which
 * check.yml uploads as each test shard's `junit-<shard>`. */
export const junitReports = "target/junit";

/** `bun test`'s arguments for a JUnit report of the run `name` in `dir`,
 * the directory made first: bun writes no report into one that isn't
 * there, saying so and passing, and no test shard kept one until it was
 * made (check 44493804830's 14 `JUnitReportFailed` a shard), so a red
 * check's `attribute` saw no failing test of the suite, and the nightly no
 * suite's times. check.yml's upload fails a shard that kept none. */
export function junitReport(dir: string, name: string): string[] {
  mkdirSync(dir, { recursive: true });
  return ["--reporter=junit", `--reporter-outfile=${join(dir, `${name.replace(/\W+/g, "-")}.xml`)}`];
}

/** The files that run a browser, beside a dev server, Vite's, Next.js's,
 * the playground's and the pilot's, or on a page of its own,
 * webapi-events', webapi-crypto's and jsx-text-browser's: `bun run test` runs them after the rest, on their own,
 * as with the corpus's compiles they starve each other, and a page or a
 * Fast Refresh waits past its test's timeout. `check:fast --all` runs them
 * beside its other jobs, as its pool keeps the load near the cores (ADR
 * 1093, amended). */
export const browsers = ["browser", "deep-chain-next", "jsx-text-browser", "next", "playground", "pilot", "vite", "webapi-crypto", "webapi-events"].map(
  (name) => `test/${name}.test.ts`,
);

/** Whether test file `file`, of the repository at `root`, drives a
 * browser: one of `browsers`, or one that, or a module of the tests' own it
 * imports, `./browser-waits`, imports Playwright, as each file whose row
 * runs in Chromium too does, none-given's. Read of the file, so no list of
 * its own. What needs one installed asks it, CI's mutations (ADR 0093). */
export function drivesBrowser(root: string, file: string): boolean {
  if (browsers.includes(file)) return true;
  const path = join(root, file);
  if (!existsSync(path)) return false;
  const source = readFileSync(path, "utf8");
  const playwright = (text: string) => /from "playwright"|from "@playwright\//.test(text);
  if (playwright(source)) return true;
  return [...source.matchAll(/from "(\.\/[^"]+)"/g)].some(([, local]) => {
    const imported = [`${local}.ts`, local].map((name) => join(dirname(path), name)).find((name) => existsSync(name) && name.endsWith(".ts"));
    return imported !== undefined && playwright(readFileSync(imported, "utf8"));
  });
}

/** What only the nightly's suite runs, `bun run test --nightly`, not each
 * push's (ADR 1030): what the nightly runs in full anyway, tidy's stages,
 * the iterator forms, the corpus compiled again (#866), generated programs
 * and the declarations' generated callers (ADR 1091); the release's
 * packaging, which qualification runs too; and React's releases and the
 * harness's own checks. Each is CPU a push's corpus waits on, guards no
 * mutation or a few, and failed none of the 80 red checks before it was
 * moved: a mutation that names one still runs it. Never what a change can
 * leave untrue unseen, as the guide's limitations and the bindings'
 * coverage ratchets, which plain `check:fast` and each push run (ADR 1030,
 * amended). And the iterator matrix, whose slice a check whose change is
 * the iterators' code runs (check.yml's `nets-iterators` job's `iterators` step,
 * scripts/iteratorSlice.ts, ADR 1090). */
export const nightly = [
  "tidy-stages",
  "getter-reads",
  "iterator-forms",
  "determinism",
  "mut-ref-matrix",
  "bounds-matrix",
  "memory-net",
  "none-matrix",
  "object-model",
  "iterator-matrix",
  "declarations-conformance",
  ...Array.from({ length: exportNetParts }, (_, i) => `export-net-${i + 1}`),
  "fuzz",
  "match-trees",
  "packages",
  "create",
  "npm-crates",
  "release",
  "stable",
  "crates-io",
  "registry-crates",
  "compat-versions",
  "react-versions",
  "editor-check",
  "harness",
  "history",
  "crate-snapshots",
  "tooling-tree-shaking",
].map((name) => `test/${name}.test.ts`);

/** The push suite's test files of `names`, the test folder's entries,
 * `test/<name>.test.ts` each: every one but the nightly's alone
 * (`nightly`), as `bun run test` runs them. What the test map records and
 * the selector selects of (scripts/select.ts). The folder is read by its
 * callers, not here, which every test imports. */
export function pushSuiteFiles(names: string[]): string[] {
  return names
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => `test/${name}`)
    .filter((file) => !nightly.includes(file))
    .sort();
}

/** A part of a test file that a setting of its environment selects, and
 * where it runs: `push`, by `by`, a workflow each push to `main` starts or
 * a script one runs, which sets it; or `nightly`, by the nightly alone,
 * with why. The corpus with std's iterator structs ran only at night, and a
 * regression only it showed reached `main` (#766). */
export type Part = { setting: string; value: string; runs: "push" | "nightly"; by: string; why?: string };

/** Each part a setting selects, of every setting a test file reads but
 * `harness`'s: test/ci.test.ts fails on a setting that's neither, and on a
 * part whose `by` doesn't set it. */
export const parts: Part[] = [
  { setting: "ITERATOR_TABLE", value: "matrix", runs: "push", by: "scripts/iteratorSlice.ts" },
  { setting: "ITERATOR_TABLE", value: "conformance", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Each adapter through each step std's writes, by each path (#2112).
  { setting: "ITERATOR_TABLE", value: "paths", runs: "push", by: "scripts/iteratorSlice.ts" },
  { setting: "ITERATOR_FORMS", value: "corpus", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of each change, what scripts/iteratorRows.ts picks: `/<regex>/`, the
  // rows it names, `pairs`, a sample of each adapter with each consumer, or
  // both (#818).
  { setting: "ITERATOR_MATRIX", value: "p.setting", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to the formatting code, the formatting grid's slice (#941);
  // the nightly's `format` runs every batch.
  { setting: "ITERATOR_TABLE", value: "format", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to the numbers' code, the numbers grid's slice (#940).
  { setting: "ITERATOR_TABLE", value: "numbers", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to how a future awaits and drops, the async table (#942).
  { setting: "ITERATOR_TABLE", value: "async", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to the iterators' code or the drops', the consumer net.
  { setting: "ITERATOR_TABLE", value: "consumers", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to std's collections', slices', strings' or cells' code, the std net (#1171).
  { setting: "ITERATOR_TABLE", value: "std", runs: "push", by: "scripts/iteratorSlice.ts" },
  // Of a change to the iterators' code, the runtime's among it, the twin
  // net: each table against std's own bodies, no native run (#1205).
  { setting: "ITERATOR_ORACLE", value: "std", runs: "push", by: "scripts/iteratorSlice.ts" },
  {
    setting: "ITERATOR_TABLE",
    value: "points",
    runs: "nightly",
    by: ".github/workflows/nightly.yml",
    why: "every case at each of its panic points, 105 batches: a push's gate is #818's to choose",
  },
  {
    setting: "ITERATOR_TABLE",
    value: "unwind",
    runs: "nightly",
    by: ".github/workflows/nightly.yml",
    why: "every operation beyond iterators at each of its panic points, 58 batches, about 5 CPU-minutes: a push's gate is #818's to choose",
  },
  { setting: "TIDY_STAGES", value: "programs", runs: "push", by: ".github/workflows/readability-passes.yml" },
  // Of a change to tidy or preparation, their variants alone; of one to
  // the facts MIR's intervals keep, theirs (#2112 B).
  { setting: "TIDY_VARIANTS", value: "readability", runs: "push", by: ".github/workflows/readability-passes.yml" },
  { setting: "TIDY_VARIANTS", value: "intervals", runs: "push", by: "scripts/iteratorSlice.ts" },
  { setting: "FUZZ_START", value: "1", runs: "push", by: ".github/workflows/readability-passes.yml" },
  { setting: "FUZZ_SEEDS", value: "6", runs: "push", by: ".github/workflows/readability-passes.yml" },
  { setting: "FUZZ_MIRI", value: "1", runs: "nightly", by: ".github/workflows/rustc-tests.yml", why: "each generated program run under Miri first, which needs the nightly toolchain's Miri, which the batch's job installs (#1085)" },
  { setting: "RUST_JS_REQUIRE_WASM", value: "1", runs: "push", by: ".github/workflows/check.yml" },
  // A run of the mutations that need the wasm, the wasm job's (#2346).
  { setting: "RUST_JS_REQUIRE_WASM", value: "1", runs: "push", by: "scripts/mutations.ts" },
  { setting: "RUST_JS_REQUIRE_MIRI", value: "1", runs: "nightly", by: ".github/workflows/rustc-tests.yml", why: "the reducer's tests that need Miri, which the fuzz job installs and no push's job has (#1104)" },
  { setting: "ITERATOR_MATRIX", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "every case, about 4 CPU-hours: a push runs its slice" },
  { setting: "TIDY_STAGES", value: "corpus", runs: "nightly", by: ".github/workflows/nightly.yml", why: "every corpus case after each of tidy's stages: a push of tidy runs nine" },
  {
    setting: "RUST_JS_WORKER_CASES",
    value: "all",
    runs: "nightly",
    by: ".github/workflows/nightly.yml",
    why: "every case that runs, its builds compiled alone and as the worker's jobs in both orders (ADR 1182): a push compiles a sample",
  },
  {
    setting: "DETERMINISM",
    value: "corpus",
    runs: "nightly",
    by: ".github/workflows/nightly.yml",
    why: "every corpus case compiled twice more, about 25 CPU-minutes: the corpus's own snapshots compare each push's one compile",
  },
  { setting: "MUT_REF_MATRIX", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "all 210 programs: check:fast runs twelve where a `&mut` changes" },
  { setting: "METAMORPHIC", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "every corpus case's every rewrite, some 12,000 programs of each build: a push runs one case in 128 (#939, #1008)" },
  { setting: "MEMORY_NET", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "400 seeds from the day's, each under Miri: a push runs the slice's 24 where the pointers' code changes (#1172)" },
  { setting: "NONE_MATRIX", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "all 580 programs: check:fast runs six where a `None`'s form changes" },
  { setting: "OBJECT_MODEL", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "every corpus case's library run with its values proxied, some 1,900: check:fast runs one case in 64 where the object model's owners or the readability passes change (#891)" },
  { setting: "NEIGHBOURS", value: "all", runs: "nightly", by: ".github/workflows/nightly.yml", why: "every group of the day's seed, some 120 crates of the corpus's cases: a push runs seed 0's first two and each listed pair (#853)" },
  { setting: "RUSTLANTIS_SEEDS", value: "1000", runs: "nightly", by: ".github/workflows/nightly.yml", why: "1,000 of Rustlantis's custom MIR programs from the day's seed, its generator built first: a push runs the net's list's own tests (ADR 1125)" },
  { setting: "RUST_JS_DISTRIBUTION", value: "dist", runs: "nightly", by: "scripts/qualify.ts", why: "a release's packaged binary, which only qualification builds" },
];

/** The settings test files read that select no part: the harness's own,
 * what a test sets for a child it runs, the printer of declarations its
 * compiles name (test/setup.ts), the temp root it gives every test process
 * (test/bounded.ts), Miri's sysroot, which a run asks for once
 * (test/miri.ts), a report's, decision coverage's counts, which the
 * compile cache never keeps a compile of (ADR 1124), and the share of kept
 * native runs built and run again, the nightly's, which its jobs' native
 * outcomes action sets (test/native-outcomes.ts). */
export const harness = [
  "BLESS",
  // Where Cargo keeps its registry, a native run's files named under it
  // as rust-js names them (test/bounded.ts's `cargoHome`, #2325).
  "CARGO_HOME",
  "BUN_TEST_WORKER_ID",
  "CHILD_LEFT_OUT",
  "FUZZ_REDUCE_BUDGET",
  "FUZZ_REPORT",
  // A job's summary on GitHub, where the neighbour shuffle reports a new
  // pair refused as a listed class refuses (#2729).
  "GITHUB_STEP_SUMMARY",
  "ITERATOR_MATRIX_REPORT",
  "MEMORY_NET_START",
  "METAMORPHIC_REWRITES",
  "METAMORPHIC_TALLY",
  "MIRI_SYSROOT",
  "NET_REDUCE",
  "NET_REDUCE_BUDGET",
  "NEIGHBOURS_SEED",
  "OBJECT_MODEL_TALLY",
  "PATH",
  "PILOT_API",
  "RUSTC_BOOTSTRAP",
  "RUSTLANTIS_START",
  "RUST_JS_APPS_SEED",
  "RUST_JS_CASES",
  // How long a command tooling runs goes before it's said to be unfinished
  // (test/setup.ts, #2441).
  "RUST_JS_COMMAND_NOTICE_MS",
  "RUST_JS_COMPILE_CACHE_MB",
  "RUST_JS_COMPILE_TIMEOUT",
  "RUST_JS_COMPILER",
  "RUST_JS_DECISIONS",
  "RUST_JS_DEV_TIMES",
  "RUST_JS_KEEP_FIXTURES",
  "RUST_JS_MUTANT",
  "RUST_JS_NATIVE_RECHECK",
  "RUST_JS_OUTCOME_VALUE",
  "RUST_JS_PHASE_TIMES",
  // A Cargo build's shadow, which a test gives the build it runs
  // (test/cargo.test.ts, ADR 1199): Cargo's wrapper carries it to each
  // crate as `--shadow`.
  "RUST_JS_SHADOW",
  "RUST_JS_SNAPSHOTS",
  "RUST_JS_SYSTEM_TMPDIR",
  "RUST_JS_TARGET",
  "RUST_JS_TEST_VALUE",
  "RUST_JS_TYPESCRIPT",
  "TMPDIR",
];
