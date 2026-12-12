import { expect, test } from "bun:test";
import { admission, assignments, bunTotals, bunCounts, observations } from "../scripts/forge";

test("a shard owns the same cases even when machines have different widths and histories", () => {
  const names = ["a.rs", "b.rs", "c.rs", "d.rs", "e.rs", "f.rs"];
  const first = assignments(names, 1, 2, 3, new Map([["e.rs", 5]]));
  const second = assignments(names, 2, 2, 1, new Map());
  expect(first.flat().sort()).toEqual(["a.rs", "c.rs", "e.rs"]);
  expect(second.flat()).toEqual(["b.rs", "d.rs", "f.rs"]);
  expect(() => assignments(["a.rs", "a.rs"], 1, 1, 2, new Map())).toThrow();
});

test("slow cases on one host go to different processes even if their names would put them together", () => {
  const names = ["a.rs", "b.rs", "c.rs", "d.rs"];
  const times = new Map(names.map((name, i) => [name, [10, 1, 9, 2][i]!]));
  expect(assignments(names, 1, 1, 2, times)).toEqual([["a.rs", "b.rs"], ["c.rs", "d.rs"]]);
});

test("a green process with missing, repeated, skipped or foreign cases is incomplete", () => {
  const row = '<testcase name="a.rs" time="1.5" />';
  const report = (body: string) => '<testsuites><testsuite file="test/corpus.test.ts">' + body + '</testsuite></testsuites>';
  expect(observations(report(row), ["a.rs"], false)).toEqual({ "a.rs": 1.5 });
  for (const body of ["", row + row, row.replace("a.rs", "b.rs"), row.replace("/>", "><skipped /></testcase>")]) {
    expect(() => observations(report(body), ["a.rs"], false)).toThrow();
  }
  expect(() => observations(report(row), ["a.rs"], true)).toThrow();
});

test("the cold deal and every warm schedule agree with an independent sorted oracle at fleet scale", () => {
  const cases = Array.from({ length: 3228 }, (_, i) => `case-${3228 - i}.rs`);
  const ordered = [...cases].sort();
  for (const count of [1, 3, 9]) {
    for (let i = 0; i < count; i++) {
      const times = new Map(cases.filter((_, j) => j % 3 !== 0).map((name, j) => [name, (i + j * 7) % 31 + 1]));
      const expected = ordered.filter((_, j) => j % count === i);
      for (const history of [new Map<string, number>(), times]) {
        const actual = assignments(cases, i + 1, count, 2 + i, history);
        expect(actual.flat().sort()).toEqual(expected);
      }
    }
  }
});

test("memory pressure limits running parts without dropping the last slot", () => {
  expect(admission(14, 3)).toEqual({ wanted: 14, active: 3 });
  expect(admission(14, 0).active).toBe(1);
  expect(admission(4, 20).active).toBe(4);
});

test("a check counts completed Bun summaries and leaves truncated jobs unknown", () => {
  expect(bunCounts(" 7 pass\n 3 skip\n 1 fail\n 12 expect() calls\nRan 11 tests across 2 files. [25ms]\n")).toEqual({ passed: 7, failed: 1, skipped: 3 });
  expect(bunCounts(" 7 pass\n")).toBeUndefined();
  expect(bunCounts(" 1 pass\n 0 fail\nRan 1 test across 1 file. [10ms]")).toEqual({ passed: 1, failed: 0, skipped: 0 });
});

test("a failed check keeps measured passes apart from skipped and incomplete jobs", () => {
  const spans = [
    { bun: true, counts: { passed: 3, failed: 1, skipped: 2 } },
    { bun: true },
    { bun: false },
  ];
  expect(bunTotals(spans)).toEqual({ jobs: 2, ran: 4, passed: 3, failed: 1, skipped: 2, jobs_without_counts: 1 });
  expect(bunTotals([{ bun: false }])).toBeUndefined();
});
