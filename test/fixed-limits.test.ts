// Every wall-clock limit the suite and the scripts give what they run, a
// child's, a test's or a hook's, is as long as the machine's load makes it,
// `underLoad(ms)` (scripts/timing.ts), the one owner of a limit under load
// (#2719). Fixed ones failed pushes whose change was fine, each a few
// seconds alone, under check:fast's own load of about three times the
// cores: a mutation's control's compile at 60 s, intervals-shadow's serde
// compile at 110 s. Those the suite had then are listed, a count a file,
// test/fixtures/fixed-limits.tsv: a file gives no more, and the list
// shrinks as they're made load-aware (DEVELOPMENT.md's slow spots).
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fixedLimits } from "./limits";
import { root } from "./support";

const listFile = join(root, "test", "fixtures", "fixed-limits.tsv");

/** The suite's and the scripts' sources, by their paths from the root:
 * each folder named whole, so a change to any file in it runs this test
 * (scripts/testMap.ts' `readsOf`). */
const sources = () =>
  [join(root, "test"), join(root, "scripts")]
    .flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".ts")).map((name) => relative(root, join(dir, name))))
    .sort();

/** The list's fixed limits a file, by its path. */
const listed = (text = readFileSync(listFile, "utf8")) =>
  new Map(
    text
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.startsWith("#"))
      .map((line) => {
        const [file, count] = line.split("\t");
        return [file!, Number(count)] as const;
      }),
  );

test("no file gives a fixed wall-clock limit past its list's count, and the list counts none that's gone", () => {
  const list = listed();
  const found = new Map(sources().map((file) => [file, fixedLimits(readFileSync(join(root, file), "utf8"))] as const));
  const over = [...found]
    .filter(([file, limits]) => limits.length > (list.get(file) ?? 0))
    .map(([file, limits]) => `${file}: ${limits.length} fixed where ${list.get(file) ?? 0} are listed: ${limits.map(({ line, call, limit }) => `${line}: ${call}(…, ${limit})`).join("; ")}`);
  expect(over, "give a limit as `underLoad(ms)` (scripts/timing.ts), as long as the machine's load makes it (#2719)").toEqual([]);
  const gone = [...list].filter(([file, count]) => (found.get(file)?.length ?? 0) < count).map(([file, count]) => `${file}: ${found.get(file)?.length ?? 0} fixed where ${count} are listed`);
  expect(gone, "lower its count in test/fixtures/fixed-limits.tsv to what's left").toEqual([]);
});

test("a limit is fixed where it's a number or a const of one, of a child's run, a test or a hook, never where the load makes it", () => {
  const src = `import { ownPeak, runSync } from "./child";
import { beforeAll, test } from "bun:test";
import { underLoad } from "../scripts/timing";
const long = 10 * 60_000;
beforeAll(() => {}, 600_000);
test("a", () => { const r = /\\)+/; runSync(["a", "(b"], root, 60_000, { x: "}" }); ownPeak(cmd, root, underLoad(110_000)); }, long);
test("b", () => { run(cmd, root, 5_000); }, underLoad(60_000));
// runSync(cmd, root, 1_000)
`;
  expect(fixedLimits(src).map(({ line, call, limit }) => `${line} ${call} ${limit}`)).toEqual(["5 beforeAll 600_000", "6 test long, 10 * 60_000", "6 runSync 60_000"]);
});
