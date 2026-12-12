// Forge owns the corpus schedule inside a runner. Across runners the sorted
// deal is immutable. Timings can change placement only inside that deal.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dealtByGroup, junitReport, shard } from "./shard";
import { parseJunit } from "./testTimes";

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
    return { batch, ordinal, name, args, part: `${ordinal}/${width * count}=${file}`, xml: join(dir, name + ".xml") };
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
        const next = join(dir, "seconds.json");
        writeFileSync(next, JSON.stringify({ ...Object.fromEntries(times), ...results }));
        renameSync(next, path);
        console.log(`Forge: verified ${Object.keys(results).length} corpus cases on shard ${index}/${count} in ${width} parts`);
        return results;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
