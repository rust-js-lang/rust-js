// The decisions, docs/decisions: each in the index once, a superseded
// one marked; no two of one number; each with a status, one amended
// naming what amended it; none unnumbered on the tree (#2641). Moved from test/architecture.test.ts unchanged
// as it neared the file cap (ADR 0572, #2641).
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./support";

const read = (path: string) => readFileSync(join(root, path), "utf8");

// Each decision is in the index, once, and one superseded or replaced,
// wholly or in part, says so there: 64 weren't in it, and five didn't say
// so (the third architecture audit). The index is a ledger
// (scripts/ledgers.ts), each decision's line an entry, so a line two
// changes each edited stops their merge as a conflict.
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

// No decision on the tree is unnumbered: `bun run push` gives each new
// one, written as docs/decisions/0000-<slug>.md, its number as it lands,
// every name of it with it, so one here, a file or a name, was pushed by
// `git push`, and main turns red at once, each named with what to do
// (#2641). scripts/adr.ts' rule, which push's numbering asks too.
test("no decision on the tree is unnumbered", () => {
  const { unnumberedIn, unnumberedRefusals } = require("../scripts/adr.ts") as typeof import("../scripts/adr.ts");
  const named = spawnSync("git", ["grep", "-l", "-I", "-E", "0000-[a-z]"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const files = named.map((path) => ({ path, text: read(path) })).filter(({ text }) => unnumberedIn(text).length > 0);
  expect(unnumberedRefusals(files, readdirSync(join(root, "docs/decisions")))).toEqual([]);
});

// What that refuses, planted: a file of one and a name of one, each. On a
// branch, the test above fails on its own new decisions until push numbers
// them; this holds the rule apart from the tree.
test("an unnumbered decision's file and name are each refused", () => {
  const { unnumberedRefusals } = require("../scripts/adr.ts") as typeof import("../scripts/adr.ts");
  const name = ["0000", "planted"].join("-");
  expect(unnumberedRefusals([{ path: "planted.rs", text: `// (ADR ${name})\n` }], [`${name}.md`, "1211-x.md"])).toEqual([
    `docs/decisions/${name}.md: an unnumbered decision's: \`bun run push\` gives it its number as it lands, where a \`git push\` of it doesn't`,
    `planted.rs:1: \`${name}\` is an unnumbered decision's: \`bun run push\` gives it its number as it lands, where a \`git push\` of it doesn't`,
  ]);
});
