// The decisions, docs/decisions: each in the index once, a superseded
// one marked; no two of one number; each with a status, one amended
// naming what amended it. Moved from test/architecture.test.ts unchanged
// as it neared the file cap (ADR 0572, #2641).
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./support";

const read = (path: string) => readFileSync(join(root, path), "utf8");

// Each decision is in the index, once, and one superseded or replaced,
// wholly or in part, says so there: 64 weren't in it, and five didn't say
// so (the third architecture audit). Git merges the index by keeping both
// sides' lines (.gitattributes), so a line two changes each edited is in it
// twice until one's removed.
test("each decision is in the index once, a superseded one marked", () => {
  const index = read("docs/decisions/README.md");
  const decisions = readdirSync(join(root, "docs/decisions")).filter(name => /^\d{4}-.*\.md$/.test(name));
  expect(decisions.length).toBeGreaterThan(300);
  const links = (name: string) => index.split(`](${name})`).length - 1;
  expect(decisions.filter(name => links(name) !== 1).map(name => `${name}: ${links(name)}`)).toEqual([]);
  const superseded = decisions.filter(name => /superseded|replaced by/i.test(read(`docs/decisions/${name}`).match(/^Status:.*$/m)?.[0] ?? ""));
  const line = (name: string) => index.split("\n").find(l => l.includes(`](${name})`)) ?? "";
  expect(superseded.length).toBeGreaterThan(4);
  expect(superseded.filter(name => !/\*\([^)]*(?:superseded|replaced)[^)]*\)\*/.test(line(name)))).toEqual([]);
});

// No two decisions share a number: two changes each taking the next one
// land as two files git sees no conflict in (0774 was taken twice, 1209
// too, #2641), and a reference to it would name either. `bun run push`
// refuses a change that adds one past its rebase (`numberRefusal`), by
// scripts/adr.ts' rule, which this asks too.
test("no two decisions share a number", () => {
  const { sharedNumbers } = require("../scripts/adr.ts") as typeof import("../scripts/adr.ts");
  const decisions = readdirSync(join(root, "docs/decisions"));
  expect(decisions.length).toBeGreaterThan(300);
  expect(sharedNumbers(decisions)).toEqual([]);
});

// Each decision says its status, and one an Amends or a Supersedes names
// says what amended it: seventeen didn't, and 0075 had no status (the
// second review), so reading one alone missed what changed it.
test("each decision has a status, and one amended names what amended it", () => {
  const decisions = readdirSync(join(root, "docs/decisions")).filter(name => /^\d{4}-.*\.md$/.test(name));
  const text = (name: string) => read(`docs/decisions/${name}`);
  expect(decisions.filter(name => !/^Status:/m.test(text(name)))).toEqual([]);
  const byNumber = new Map(decisions.map(name => [name.slice(0, 4), name]));
  const unlinked: string[] = [];
  for (const name of decisions) {
    const status = text(name).match(/^Status:[\s\S]*?(?:\n\n|$)/m)?.[0] ?? "";
    for (const [, target] of status.matchAll(/(?:Amends|Supersedes|amends|supersedes)\s+\[?(\d{4})/g)) {
      const amended = byNumber.get(target);
      if (amended && !text(amended).includes(name.slice(0, 4))) unlinked.push(`${target} by ${name.slice(0, 4)}`);
    }
  }
  expect(unlinked).toEqual([]);
});
