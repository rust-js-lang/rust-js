// Forge owns the corpus schedule inside a runner. Across runners the sorted
// deal is immutable. Timings can change placement only inside that deal.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dealtByGroup, junitReport, shard } from "./shard";
import { parseJunit } from "./testTimes";

// Constrain concurrency without moving a single case between hosts.
// A low-memory runner can still finish its precomputed manifest.
export function admission(wanted: number, slots: number) {
  return { wanted, active: Math.max(1, Math.min(wanted, slots)) };
}

export function assignments(names: string[], index: number, count: number, width: number, times: ReadonlyMap<string, number>) {
  if (new Set(names).size !== names.length || names.some((name) => !name.endsWith(".rs") || /[\r\n]/.test(name))) throw new Error("invalid or duplicate corpus case");
  if (!Number.isSafeInteger(width) || width < 1) throw new Error("invalid process count");
  const owned = shard(names, index, count);
  return dealtByGroup(owned, width, times, () => undefined).shards;
}

// A successful exit alone doesn't show that the expected cases actually ran.
// Bun reports the first-part controls as skipped in every other part.
export function observations(xml: string, expected: string[], first: boolean) {
  if (!xml.trimEnd().endsWith("</testsuites>") || /<(failure|error)\b/.test(xml)) throw new Error("failed or incomplete Forge report");
  if (first && xml.includes("<skipped")) throw new Error("first part skipped a test");
  const { files, tests } = parseJunit(xml.replace(/<testcase\s[^>]*>\s*<skipped\b[^>]*\/>\s*<\/testcase>/g, ""));
  if (files.length !== 1 || files[0]?.file !== "test/corpus.test.ts") throw new Error("unexpected suite in Forge report");
  const pending = new Set(expected);
  const seconds: Record<string, number> = {};
  let controls = false;
  for (const { name, seconds: time } of tests) {
    if (!name.endsWith(".rs")) {
      if (!first) throw new Error(`control outside first part: ${name}`);
      if (name === "the corpus has cases") controls = true;
      continue;
    }
    if (!pending.delete(name)) throw new Error(`unexpected or duplicate corpus result: ${name}`);
    seconds[name] = time;
  }
  if (pending.size) throw new Error(`missing ${pending.size} results including ${[...pending][0]}`);
  if (first && !controls) throw new Error("missing corpus controls");
  return seconds;
}

function history(path: string) {
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    return new Map(Object.entries<number>(data).filter(([, time]) => Number.isFinite(time) && time > 0));
  } catch {
    return new Map<string, number>();
  }
}

export function forge(root: string, names: string[], index: number, count: number, width: number, junit?: string) {
  const store = join(root, "target", "forge");
  const path = join(store, "seconds.json");
  const times = history(path);
  const batches = assignments(names, index, count, width, times);
  mkdirSync(store, { recursive: true });
  const dir = mkdtempSync(join(store, "run-"));
  const parts = batches.map((batch, i) => {
    const ordinal = i * count + index;
    const file = join(dir, String(ordinal));
    const name = `corpus-${ordinal}-of-${width * count}`;
    writeFileSync(file, batch.join("\n"));
    const args = junitReport(dir, name);
    return { batch, ordinal, name, args, stats: file + ".stats", part: `${ordinal}/${width * count}=${file}`, xml: join(dir, name + ".xml") };
  });
  return {
    parts,
    finish(ok: boolean) {
      const results: Record<string, number> = {};
      try {
        if (junit) {
          mkdirSync(junit, { recursive: true });
          for (const part of parts) if (existsSync(part.xml)) copyFileSync(part.xml, join(junit, part.name + ".xml"));
        }
        if (!ok) return;
        for (const part of parts) Object.assign(results, observations(readFileSync(part.xml, "utf8"), part.batch, part.ordinal === 1));
        const stats = { hit: 0, miss: 0, bypass: 0, damaged: 0 };
        for (const part of parts) {
          const one = JSON.parse(readFileSync(part.stats, "utf8"));
          for (const key of Object.keys(stats) as (keyof typeof stats)[]) stats[key] += one[key];
        }
        console.log(`Forge JS compiles: ${stats.hit} reused, ${stats.miss} missed, ${stats.bypass} bypassed, ${stats.damaged} damaged entries`);
        const next = join(dir, "seconds.json");
        writeFileSync(next, JSON.stringify({ ...Object.fromEntries(times), ...results }));
        renameSync(next, path);
        console.log(`Forge: verified ${Object.keys(results).length} corpus cases on shard ${index}/${count} in ${width} parts`);
        return { times: results, cache: stats };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

// A stopped process can leave an arbitrary prefix. Count only a final summary.
export function bunCounts(log: string) {
  const clean = Bun.stripANSI(log);
  const summary = /(?:^|\n) *(\d+) pass\n((?: *\d+ (?:skip|todo)\n)*) *(\d+) fail\n(?: *\d+ (?:errors?|expect\(\) calls)\n)*Ran \d+ tests? across \d+ files?\.[^\n]*\s*$/.exec(clean);
  if (!summary) return;
  const skipped = [...summary[2]!.matchAll(/(\d+) /g)].reduce((sum, match) => sum + Number(match[1]), 0);
  return { passed: Number(summary[1]), failed: Number(summary[3]), skipped };
}

export function junitCounts(path: string) {
  if (!existsSync(path)) return;
  const xml = readFileSync(path, "utf8");
  if (!xml.trimEnd().endsWith("</testsuites>")) return;
  const header = xml.match(/<testsuites\s[^>]*>/)?.[0];
  const count = (key: string) => Number(header?.match(new RegExp(key + '="(\\d+)"'))?.[1]);
  const failed = count("failures");
  const skipped = count("skipped");
  const passed = count("tests") - failed - skipped;
  if (Number.isSafeInteger(passed) && passed >= 0) return { passed, failed, skipped };
}

type Observation = { bun: boolean; counts?: ReturnType<typeof bunCounts> };

export function bunTotals(spans: Observation[]) {
  const total = { jobs: 0, ran: 0, passed: 0, failed: 0, skipped: 0, jobs_without_counts: 0 };
  for (const { bun, counts } of spans) {
    if (!bun) continue;
    total.jobs++;
    if (!counts) {
      total.jobs_without_counts++;
      continue;
    }
    total.ran += counts.passed + counts.failed;
    total.passed += counts.passed;
    total.failed += counts.failed;
    total.skipped += counts.skipped;
  }
  return total.jobs ? total : undefined;
}

// A direct Bun invocation uses the same history as the optional Forge CLI.
// Leave unobserved outcomes unknown and never let diagnostic I/O change a check.
export function recordRun(root: string, command: "check" | "suite", ok: boolean, profile: { spans: Observation[]; verified?: number | undefined; [key: string]: unknown }, output?: string) {
  try {
    if (output) {
      writeFileSync(output, JSON.stringify(profile), { flag: "wx" });
      return;
    }
    const seconds = performance.now() / 1000;
    const started_ms = Math.round(performance.timeOrigin);
    const id = String(started_ms) + "000000-" + process.pid;
    const commit = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root }).stdout.toString().trim();
    const dir = join(root, "target/forge/runs");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, id + ".json");
    const bun = bunTotals(profile.spans);
    const totals = { bun, verified_cases: profile.verified };
    const status = ok ? "passed" : "failed";
    writeFileSync(path + ".tmp", JSON.stringify({ schema: 1, id, command, commit, status, started_ms, seconds, pid: process.pid, profile, totals }), { flag: "wx" });
    renameSync(path + ".tmp", path);
    if (process.env.GITHUB_STEP_SUMMARY && bun) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
        "### Forge " + command + " · " + status + " in " + seconds.toFixed(2) + " s",
        "",
        bun.ran + " Bun tests ran, " + bun.passed + " passed, " + bun.failed + " failed. " +
        bun.skipped + " skipped registrations and " + bun.jobs_without_counts + " jobs without counts.",
        profile.verified === undefined ? "" : profile.verified + " corpus cases verified.",
        "",
      ].join("\n"));
    }
  } catch (e) {
    console.warn("Forge run metrics unavailable", e);
  }
}
