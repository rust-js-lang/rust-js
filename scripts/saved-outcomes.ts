// What CI's jobs keep between runs of native programs' runs and the
// corpus's verified runs (.github/actions/native-outcomes, ADR 0567,
// amended): the two stores test/kept.ts owns, as one archive, not as their
// directories (#2714).
//
//   bun scripts/saved-outcomes.ts unpack        # in CI, after the restore: the archive's stores in place, the archive gone
//   bun scripts/saved-outcomes.ts pack          # in CI, before main's save: each store held to its owner's bound, then archived
//   bun scripts/saved-outcomes.ts saved <key>   # in CI, after main's save: fails, and says so in the job's summary, where no cache of `key` was saved
//
// Each store is a directory of an entry each program or run, flat: the
// metamorphic net's grew past 120,000, where actions/cache's save, which
// lists what it's given by @actions/glob, spreads a directory's every entry
// into one call, `stack.push(...childItems)`, and threw "Maximum call stack
// size exceeded", which it prints as a warning and saves nothing. So each
// night from 11-24 restored 11-24's store and built and ran again every
// native program newer. One file is listed as one, however many it holds.

import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { machineStore } from "../test/bounded";
import { keptStores, machineVerifiedRuns, nativeOutcomes, pruneKept } from "../test/kept";

/** The stores CI keeps, each with what its owner keeps past its working
 * set, and the archive they're saved as, beside them. */
export type Saved = { stores: { dir: string; past: number }[]; archive: string };

const pastOf = (dir: string) => keptStores.find((store) => store.dir === dir)?.past ?? Number.POSITIVE_INFINITY;

export const saved: Saved = {
  stores: [nativeOutcomes, machineVerifiedRuns].map((dir) => ({ dir, past: pastOf(dir) })),
  archive: join(machineStore, "native-outcomes.tar"),
};

/** `tar`, of the archive's directory, which each store is in. Without
 * macOS's `._` files of what a file's extended attributes say. */
function tar(args: string[], at: string) {
  const ran = Bun.spawnSync(["tar", ...args], { cwd: at, env: { ...process.env, COPYFILE_DISABLE: "1" }, stdout: "pipe", stderr: "pipe" });
  if (ran.exitCode !== 0) throw new Error(`tar ${args.join(" ")} failed: ${ran.stderr.toString().trim()}`);
}

/** A store's entries, each program's or each run's: its names but its
 * index's, `.kept` and `.walked.json`. */
const entries = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith(".")).length : 0);

export type Packed = { entries: number[]; removed: number; bytes: number };

/** Each store held to its owner's bound (`pruneKept`: what's unused for
 * a week, then past its cap), as a job that runs no `bun run test`, the
 * metamorphic net's, never prunes them; then archived whole, its index
 * and each entry's time of last use with it, which that bound reads. */
export function pack({ stores, archive }: Saved = saved, prune: Parameters<typeof pruneKept>[1] = {}): Packed {
  const at = dirname(archive);
  let removed = 0;
  for (const { dir, past } of stores) if (existsSync(dir)) removed += pruneKept(dir, { past, ...prune }).removed;
  rmSync(archive, { force: true });
  // A store a job never wrote is archived empty: tar makes no archive of
  // nothing.
  for (const { dir } of stores) mkdirSync(dir, { recursive: true });
  tar(["-cf", archive, ...stores.map(({ dir }) => relative(at, dir))], at);
  return { entries: stores.map(({ dir }) => entries(dir)), removed, bytes: statSync(archive).size };
}

/** The archive restored, its stores in place, and the archive gone; none,
 * a cache missed, nothing. Each store's entries after it. */
export function unpack({ stores, archive }: Saved = saved): number[] | undefined {
  if (!existsSync(archive)) return undefined;
  tar(["-xf", archive], dirname(archive));
  rmSync(archive, { force: true });
  return stores.map(({ dir }) => entries(dir));
}

/** The keys of the Actions cache's entries `key` begins, by GitHub's CLI. */
function listed(key: string): string[] {
  const ran = Bun.spawnSync(["gh", "cache", "list", "--key", key, "--limit", "100", "--json", "key", "--jq", ".[].key"], { stdout: "pipe", stderr: "pipe" });
  if (ran.exitCode !== 0) throw new Error(`gh cache list failed: ${ran.stderr.toString().trim()}`);
  return ran.stdout.toString().split("\n").filter(Boolean);
}

/** Whether the Actions cache holds `key`: asked `tries` times, `pause` ms
 * apart, as a cache just saved may be listed a moment after. A save that
 * failed says only a warning, and its step passes (#2714). */
export async function wasSaved(key: string, list = listed, tries = 3, pause = 2_000): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (list(key).includes(key)) return true;
    if (i < tries - 1) await Bun.sleep(pause);
  }
  return false;
}

/** A line of the job's summary, where it has one. */
function summary(line: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

const names = () => saved.stores.map(({ dir }) => relative(machineStore, dir));
const said = (counts: number[]) => counts.map((count, i) => `${count.toLocaleString("en")} in ${names()[i]}`).join(", ");

if (import.meta.main) {
  const [command, key] = process.argv.slice(2);
  if (command === "unpack") {
    const counts = unpack();
    console.log(counts === undefined ? "No native outcomes restored: each is built and run" : `Native outcomes restored: ${said(counts)}`);
  } else if (command === "pack") {
    const packed = pack();
    const line = `Native outcomes saved: ${said(packed.entries)}, ${packed.removed.toLocaleString("en")} unused for a week or past a cap removed; ${(packed.bytes / 2 ** 20).toFixed(1)} MiB as ${relative(dirname(machineStore), saved.archive)}`;
    console.log(line);
    summary(line);
  } else if (command === "saved" && key) {
    if (!(await wasSaved(key))) {
      const line = `Native outcomes not saved: no cache of \`${key}\` after the save; the next run restores an older one, and builds and runs again what's newer (#2714)`;
      console.log(`::error title=Native outcomes not saved::${line}`);
      summary(`**${line}**`);
      process.exit(1);
    }
    console.log(`Native outcomes saved as ${key}`);
  } else {
    console.error("usage: bun scripts/saved-outcomes.ts unpack | pack | saved <key>");
    process.exit(2);
  }
}
