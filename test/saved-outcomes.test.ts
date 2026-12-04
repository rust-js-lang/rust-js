// What CI's jobs keep between runs of the native outcomes and the verified
// runs (scripts/saved-outcomes.ts, ADR 0567 amended): one archive of the
// stores, each held to its owner's bound first, restored as it was; and a
// save that failed fails its step (#2714).

import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { pack, unpack, wasSaved, type Saved } from "../scripts/saved-outcomes";
import { underLoad } from "../scripts/timing";
import { fixture, root } from "./support";

/** Each file and directory under `dir`, its path from there, when it was
 * last used to the second, and a file's text. */
function snapshot(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      const text = entry.isFile() ? readFileSync(path, "utf8") : "/";
      return `${relative(dir, path)}\t${Math.floor(statSync(path).mtimeMs / 1000)}\t${text}`;
    })
    .sort();
}

const day = 24 * 60 * 60;

// The metamorphic net's verified runs, an entry each, grew past 120,000 in
// one directory, where actions/cache's save lists what it's given by
// @actions/glob, which spread the directory's every entry into one call and
// threw "Maximum call stack size exceeded": a warning, nothing saved, each
// night from 11-24. As one archive it's one file, and it's restored as it
// was, each entry's time of last use with it, which its store's bound reads;
// what's unused for a week is dropped before it's saved, as a job that runs
// no `bun run test` never prunes it. A store of the net's size, 130,000
// entries, round-trips the same, but took 66-92 s on the M5 Pro's APFS,
// 400,000 files made, archived, read and removed, past the push's mutation
// job with three mutants of it: what's archived is the stores' directories
// whole, whatever they hold, so a few thousand entries say as much.
test("the stores are saved as one archive and restored as they were", () => {
  const at = fixture("saved-outcomes");
  rmSync(at, { recursive: true, force: true });
  const saved: Saved = {
    stores: [
      { dir: join(at, "native-outcomes"), past: 256 * 2 ** 20 },
      { dir: join(at, "verified-runs"), past: 512 * 2 ** 20 },
    ],
    archive: join(at, "native-outcomes.tar"),
  };
  const [outcomes, verified] = saved.stores.map(({ dir }) => dir) as [string, string];
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 500; i++) {
    const build = join(outcomes, i.toString(16).padStart(32, "0"), "b".repeat(32));
    mkdirSync(build, { recursive: true });
    writeFileSync(join(build, "inputs.json"), `{"program":${i}}`);
    writeFileSync(join(build, "run.json"), `{"stdout":"${i}\\n"}`);
    utimesSync(build, now - i, now - i);
  }
  const runs = 5_000;
  mkdirSync(verified);
  for (let i = 0; i < runs; i++) {
    const key = join(verified, i.toString(16).padStart(32, "0"));
    mkdirSync(key);
    writeFileSync(join(key, "passed"), "rewrite case build\n");
    if (i % 10 === 0) utimesSync(join(key, "passed"), now - i / 10, now - i / 10);
  }
  // Unused for a week: dropped as it's saved.
  const old = join(outcomes, "f".repeat(32), "b".repeat(32));
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "run.json"), "{}");
  utimesSync(old, now - 8 * day, now - 8 * day);
  mkdirSync(join(verified, "e".repeat(32)));
  writeFileSync(join(verified, "e".repeat(32), "passed"), "old\n");
  utimesSync(join(verified, "e".repeat(32), "passed"), now - 8 * day, now - 8 * day);

  const packed = pack(saved, { now, free: () => Number.MAX_SAFE_INTEGER, since: (now - day) * 1000 });
  expect(packed.entries).toEqual([500, runs]);
  expect(packed.removed).toBe(2);
  expect(readdirSync(at).sort()).toEqual(["native-outcomes", "native-outcomes.tar", "verified-runs"]);
  const before = saved.stores.map(({ dir }) => snapshot(dir));

  for (const { dir } of saved.stores) renameSync(dir, `${dir}.before`);
  expect(unpack(saved)).toEqual([500, runs]);
  expect(existsSync(saved.archive)).toBe(false);
  // Each store's every line as it was: the first few that aren't said,
  // not a diff of thousands.
  const after = saved.stores.map(({ dir }) => snapshot(dir));
  expect(after.map((lines) => lines.length)).toEqual(before.map((lines) => lines.length));
  const was = before.map((lines) => new Set(lines));
  expect(after.flatMap((lines, i) => lines.filter((line) => !was[i]!.has(line)).slice(0, 5))).toEqual([]);
  rmSync(at, { recursive: true, force: true });
}, underLoad(60_000));

// A cache missed restores no archive: nothing's unpacked, and each run is
// made again. A job that kept nothing saves its stores empty, as tar makes
// no archive of nothing.
test("a missed restore unpacks nothing, and a job that kept nothing saves its stores empty", () => {
  const at = fixture("saved-outcomes-missed");
  rmSync(at, { recursive: true, force: true });
  mkdirSync(at, { recursive: true });
  const saved: Saved = { stores: [{ dir: join(at, "native-outcomes"), past: 0 }, { dir: join(at, "verified-runs"), past: 0 }], archive: join(at, "native-outcomes.tar") };
  expect(unpack(saved)).toBeUndefined();
  expect(pack(saved).entries).toEqual([0, 0]);
  for (const { dir } of saved.stores) rmSync(dir, { recursive: true });
  expect(unpack(saved)).toEqual([0, 0]);
  rmSync(at, { recursive: true, force: true });
});

// actions/cache's save says a failure only as a warning, and its step
// passes: the metamorphic net's failed unseen for 11 nights (#2714). The
// step after it asks the Actions cache for the key, and fails, saying so
// in the job's summary, where it isn't there.
test("a save that failed fails its step, and says so in the job's summary", async () => {
  let asked = 0;
  const others = (key: string) => (asked++, [`${key}0`, "native-outcomes-Linux-test-1-of-2-1-1"]);
  expect(await wasSaved("native-outcomes-Linux-metamorphic-0-1-1", others, 3, 0)).toBe(false);
  expect(asked).toBe(3);
  // One listed a moment after it's saved is saved.
  let tries = 0;
  const late = (key: string) => (tries++ < 1 ? [] : [key]);
  expect(await wasSaved("native-outcomes-Linux-metamorphic-0-1-1", late, 3, 0)).toBe(true);

  const at = fixture("saved-outcomes-report");
  rmSync(at, { recursive: true, force: true });
  mkdirSync(join(at, "bin"), { recursive: true });
  // GitHub's CLI, standing in: lists the keys given in `LISTED`.
  writeFileSync(join(at, "bin", "gh"), '#!/bin/sh\nprintf "%s\\n" $LISTED\n');
  chmodSync(join(at, "bin", "gh"), 0o755);
  const summary = join(at, "summary.md");
  const key = "native-outcomes-Linux-metamorphic-0-47380804861-1";
  const run = (listed: string) =>
    Bun.spawnSync([process.execPath, join(root, "scripts", "saved-outcomes.ts"), "saved", key], {
      env: { ...process.env, PATH: `${join(at, "bin")}:${process.env.PATH}`, LISTED: listed, GITHUB_STEP_SUMMARY: summary },
      stdout: "pipe",
      stderr: "pipe",
    });
  const failed = run("native-outcomes-Linux-metamorphic-0-45324499668-1");
  expect(failed.exitCode).toBe(1);
  expect(failed.stdout.toString()).toContain(`::error title=Native outcomes not saved::Native outcomes not saved: no cache of \`${key}\``);
  expect(readFileSync(summary, "utf8")).toContain(`**Native outcomes not saved: no cache of \`${key}\``);
  rmSync(summary);
  const passed = run(key);
  expect(passed.exitCode).toBe(0);
  expect(existsSync(summary)).toBe(false);
  rmSync(at, { recursive: true, force: true });
}, underLoad(60_000));
