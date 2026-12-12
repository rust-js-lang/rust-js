import { expect, test } from "bun:test";
import { assignments, observations } from "../scripts/forge";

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
