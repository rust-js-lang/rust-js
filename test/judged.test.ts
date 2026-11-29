// The push's gate (#2485, scripts/judged.ts): what a mutation run judged is
// recorded by the exact tree it judged, its untracked files' too, and a push
// judges, or refuses, each mutation CI's check judges of the change that
// isn't on record for the tree it pushes.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, root } from "./support";
import { broughtPast, carriedPast, carryJudged, judgedOn, judgedTrees, judgedVersion, mergeJudged, recordJudged, touchedBy, treeOf, unjudged, verdictsOf } from "../scripts/judged";
import { askJudged } from "../scripts/push";

// A tree is the working tree's files as a mutant's workspace is made of
// them: a tracked file as it is, a deleted one gone, an untracked one git
// doesn't ignore, a test the change hasn't committed, there; an ignored
// one, a build's, not. The same files committed are the same tree, and the
// checkout's own index is left as it was.
test("a working tree's tree is its files as they are, its untracked files too, not its ignored", () => {
  const dir = fixture("tree-of");
  const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  git("init", "-q");
  writeFileSync(join(dir, ".gitignore"), "built/\n");
  writeFileSync(join(dir, "kept.ts"), "kept");
  writeFileSync(join(dir, "gone.ts"), "gone");
  git("add", ".");
  git("commit", "-qm", "files");
  const committed = treeOf(dir);
  expect(committed).toBe(git("rev-parse", "HEAD^{tree}"));
  mkdirSync(join(dir, "built"));
  writeFileSync(join(dir, "built", "out.js"), "built");
  expect(treeOf(dir)).toBe(committed);
  writeFileSync(join(dir, "new.test.ts"), "new");
  const untracked = treeOf(dir);
  expect(untracked).not.toBe(committed);
  writeFileSync(join(dir, "kept.ts"), "changed");
  const changed = treeOf(dir);
  expect(changed).not.toBe(untracked);
  rmSync(join(dir, "gone.ts"));
  const deleted = treeOf(dir);
  expect(deleted).not.toBe(changed);
  // Nothing staged in the checkout's own index.
  expect(git("diff", "--cached", "--name-only")).toBe("");
  git("add", "--all");
  git("commit", "-qm", "the change");
  expect(git("rev-parse", "HEAD^{tree}")).toBe(deleted);
});

// What was judged is had of the tree it was judged on alone, each run's
// beside the others' of that tree, and only the newest trees are kept.
test("what a run judged is recorded by its tree, the newest trees kept", () => {
  const file = join(fixture("judged-record"), "judged.json");
  expect([...judgedOn("t1", file)]).toEqual([]);
  recordJudged("t1", { caught: ["b", "a"] }, file);
  recordJudged("t2", { caught: ["c"] }, file);
  recordJudged("t1", { caught: ["d"] }, file);
  expect([[...judgedOn("t1", file)], [...judgedOn("t2", file)], [...judgedOn("t3", file)]]).toEqual([["a", "b", "d"], ["c"], []]);
  for (let i = 0; i < judgedTrees - 1; i++) recordJudged(`n${i}`, { caught: ["x"] }, file);
  expect([[...judgedOn("t1", file)], [...judgedOn("t2", file)]]).toEqual([["a", "b", "d"], []]);
});

// Of the change's mutations, CI's set, those on record for the tree are
// judged; those that read rust-js.wasm are CI's wasm job's, said apart.
test("the change's mutations not judged on its tree are those it doesn't record", () => {
  const named = (...names: string[]) => names.map((name) => ({ name }));
  expect(unjudged({ run: named("a", "b", "c"), elsewhere: named("w") }, new Set(["b", "w"]))).toEqual({ names: ["a", "c"], wasm: ["w"] });
});

// A rebase past a round carries the round's judging onto the rebased tree
// of each mutation whose own file, list and tests the commits it brought
// leave alone: worker-03 agent's 2c-1 push judged its same 351 mutations again
// in each of three rounds past a moved `main`, 442–445 s each, none of the
// incoming commits touching its files (2ab5bb3f9). One whose file, list,
// named test, corpus case or Rust unit tests they touch is judged again.
test("a rebase over commits that leave a judged mutation's file, list and tests alone carries it onto the rebased tree", () => {
  const file = join(fixture("judged-carry"), "judged.json");
  rmSync(file, { force: true });
  const among = [
    { name: "own", file: "crates/a.rs", list: "scripts/mutations/a.ts", tests: ["test/a.test.ts", "-t", "a"] },
    { name: "of-a-test", file: "crates/b.rs", list: "scripts/mutations/b.ts", tests: ["test/b.test.ts"] },
    { name: "of-a-list", file: "crates/c.rs", list: "scripts/mutations/c.ts", tests: ["test/c.test.ts"] },
    { name: "of-its-file", file: "crates/d.rs", list: "scripts/mutations/d.ts", tests: ["test/d.test.ts"] },
    { name: "of-a-case", file: "crates/e.rs", list: "scripts/mutations/e.ts", tests: ["test/corpus.test.ts", "-t", "x.rs"] },
    { name: "of-units", file: "crates/f.rs", list: "scripts/mutations/f.ts", unitTests: "f::tests" },
    { name: "unjudged", file: "crates/g.rs", list: "scripts/mutations/g.ts", tests: ["test/g.test.ts"] },
  ];
  recordJudged("checked", { caught: ["own", "of-a-test", "of-a-list", "of-its-file", "of-a-case", "of-units"] }, file);
  // Over a commit of another file alone: all it judged, carried.
  expect(carryJudged("checked", "past-docs", ["docs/x.md"], among, file)).toEqual({ carried: ["own", "of-a-test", "of-a-list", "of-its-file", "of-a-case", "of-units"], of: 6 });
  // Over one of each's test, list, file, corpus case and Rust: none of them.
  const brought = ["test/b.test.ts", "scripts/mutations/c.ts", "crates/d.rs", "test/corpus/y.rs", "src/z.rs"];
  expect(carryJudged("checked", "past-theirs", brought, among, file)).toEqual({ carried: ["own"], of: 6 });
  expect([...judgedOn("past-theirs", file)]).toEqual(["own"]);
  expect(touchedBy(among[0]!, new Set(["test/a.test.ts"]))).toBe(true);
});

// Across a push's numbering of a new decision (#2641), the files numbering
// changed more of than its names count as changed besides the rebase's
// commits, each once: a mutation that reads one is judged again, the rest
// carried, as numbering's names alone change no verdict.
test("a carry across a push's numbering counts the files it changed more of than names as changed", () => {
  expect(carriedPast("docs/x.md\ncrates/d.rs\n", ["crates/a.rs", "crates/d.rs"])).toEqual(["docs/x.md", "crates/d.rs", "crates/a.rs"]);
  expect(carriedPast("", [])).toEqual([]);
  expect(carriedPast("", ["crates/a.rs"])).toEqual(["crates/a.rs"]);
  const file = join(fixture("judged-carry-numbered"), "judged.json");
  rmSync(file, { force: true });
  const among = [
    { name: "of-a-numbered-file", file: "crates/a.rs", list: "scripts/mutations/a.ts", tests: ["test/a.test.ts"] },
    { name: "of-a-renamed-only", file: "crates/b.rs", list: "scripts/mutations/b.ts", tests: ["test/b.test.ts"] },
  ];
  recordJudged("drafted", { caught: ["of-a-numbered-file", "of-a-renamed-only"] }, file);
  expect(carryJudged("drafted", "numbered", carriedPast("", ["crates/a.rs"]), among, file)).toEqual({ carried: ["of-a-renamed-only"], of: 2 });
});

// A rebase past a commit that moved a list's lines alone, its entries each
// split onto lines of their own (#2642), leaves its mutations' verdicts as
// they were: carried, where one that changed a mutation of the list isn't.
test("a carry past a commit that moved a list's lines alone carries its mutations, one past a changed mutation doesn't", async () => {
  expect(carriedPast("scripts/mutations/c.ts\ndocs/x.md\n", [], new Set(["scripts/mutations/c.ts"]))).toEqual(["docs/x.md"]);
  expect(carriedPast("scripts/mutations/c.ts\n", ["scripts/mutations/c.ts"], new Set(["scripts/mutations/c.ts"]))).toEqual(["scripts/mutations/c.ts"]);
  const dir = fixture("judged-carry-split");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "scripts", "mutations"), { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
    if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`);
    return p.stdout.toString().trim();
  };
  const list = (replace: string, open: string) => `import type { Mutation } from "../mutations";\nexport const mutations: Mutation[] = [${open}{\n    name: "of-c",\n    breaks: "",\n    file: "crates/c.rs",\n    find: "a",\n    replace: "${replace}",\n    tests: ["test/c.test.ts"],\n  },\n];\n`;
  const commit = (text: string) => {
    writeFileSync(join(dir, "scripts", "mutations", "c.ts"), text);
    git("add", "-A");
    git("commit", "-q", "-m", "c");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const glued = commit(list("b", "  "));
  const split = commit(list("b", "\n  "));
  const changed = commit(list("c", "\n  "));
  expect(await broughtPast(dir, glued, split, [])).toEqual([]);
  expect(await broughtPast(dir, split, changed, [])).toEqual(["scripts/mutations/c.ts"]);
  const file = join(dir, "judged.json");
  const among = [{ name: "of-c", file: "crates/c.rs", list: "scripts/mutations/c.ts", tests: ["test/c.test.ts"] }];
  recordJudged("checked", { caught: ["of-c"] }, file);
  expect(carryJudged("checked", "past-split", await broughtPast(dir, glued, split, []), among, file)).toEqual({ carried: ["of-c"], of: 1 });
  expect(carryJudged("checked", "past-changed", await broughtPast(dir, glued, changed, []), among, file)).toEqual({ carried: [], of: 1 });
});

// push asks scripts/judged.ts of the mutations in a process of its own,
// loading no mutation list itself: a rebase's edit of one made it run again
// from the rebased tree, each of worker-03 agent's 2c-1 push's three (2ab5bb3f9).
test("push loads no mutation list itself", () => {
  const push = readFileSync(join(root, "scripts", "push.ts"), "utf8");
  expect(push.match(/import\(["']\.\/(?:mutations|judged)["']\)|from ["']\.\/(?:mutations|judged)["']/g)).toBeNull();
  expect(push).toContain('askJudged(["unjudged", base])');
  // As push asks it: the mutations' files, of the lists as they are.
  expect((askJudged(["files"], root) as string[]).includes("scripts/push.ts")).toBe(true);
});

// A run's record, another checkout's shard of the change's mutations, is
// merged into this checkout's by its tree (#2638): a run of 4,465 took
// 103 min in one checkout, and a shard's record had no way into another's.
// The merge of each shard's gives the push the verdict one run of them
// all gives, and says which runs judged them.
const merging = "1".repeat(40);
const known = new Set(["a", "b", "c", "d", "s"]);
const change = { run: [...known].map((name) => ({ name })), elsewhere: [] };
/** Records in a fixture of their own, none written yet. */
function records(name: string, ...files: string[]): string[] {
  const dir = fixture(name);
  return files.map((file) => {
    rmSync(join(dir, file), { force: true });
    return join(dir, file);
  });
}
const treesOf = (file: string) => (JSON.parse(readFileSync(file, "utf8")) as { trees: { tree: string; by: string[] }[] }).trees;

test("two shards' records merged give the push one unsharded run's verdict, each run that judged named", () => {
  const [one, two, whole, here] = records("judged-merge", "one.json", "two.json", "whole.json", "here.json");
  recordJudged(merging, { caught: ["b", "a"], latent: [{ base: "base", names: ["c"] }], by: ["machine-1 1/2"] }, one!);
  recordJudged(merging, { caught: ["d"], by: ["machine-2 2/2"] }, two!);
  recordJudged(merging, { caught: ["a", "b", "d"], latent: [{ base: "base", names: ["c"] }], by: ["machine-1"] }, whole!);
  expect(mergeJudged([one!, two!], merging, known, here!)).toEqual({ added: 4, judged: 4 });
  expect(unjudged(change, judgedOn(merging, here!, "base"))).toEqual(unjudged(change, judgedOn(merging, whole!, "base")));
  expect(unjudged(change, judgedOn(merging, here!, "base"))).toEqual({ names: ["s"], wasm: [] });
  expect(treesOf(here!).map((entry) => entry.by)).toEqual([["machine-1 1/2", "machine-2 2/2"]]);
});

// A record judged another tree is no verdict of this one: refused, naming
// both, as is a record that isn't one, of another version, or one naming a
// mutation no list of this tree has, which the same tree can't.
test("a record of another tree, a malformed or another version's, or one naming an unknown mutation is refused", () => {
  const [other, malformed, old, newer, forged, here] = records("judged-merge-refused", "other.json", "malformed.json", "old.json", "newer.json", "forged.json", "here.json");
  recordJudged("2".repeat(40), { caught: ["a"] }, other!);
  expect(() => mergeJudged([other!], merging, known, here!)).toThrow(`has no record of this checkout's tree ${merging}: its trees are ${"2".repeat(40)}`);
  writeFileSync(malformed!, "{ not json");
  expect(() => mergeJudged([malformed!], merging, known, here!)).toThrow("isn't a judged record");
  writeFileSync(old!, JSON.stringify([{ tree: merging, judged: ["a"] }]));
  expect(() => mergeJudged([old!], merging, known, here!)).toThrow("isn't a judged record");
  writeFileSync(newer!, JSON.stringify({ version: judgedVersion + 1, trees: [{ tree: merging, caught: ["a"], latent: [], by: [] }] }));
  expect(() => mergeJudged([newer!], merging, known, here!)).toThrow(`version ${judgedVersion + 1}`);
  recordJudged(merging, { caught: ["a", "forged"] }, forged!);
  expect(() => mergeJudged([forged!], merging, known, here!)).toThrow("names mutations no list of this tree has, forged");
  expect(existsSync(here!)).toBe(false);
});

// The record holds only what a run judged, caught or latent: a shard's
// survivor, and what it couldn't judge or didn't run, are on record as
// nothing, so the push judges them itself. A merge adds only what the
// record judged on this tree, never a name of its other trees.
test("a shard's survivors stay unjudged past a merge, which adds only what its record judged on this tree", () => {
  const [shard, here] = records("judged-merge-survivors", "shard.json", "here.json");
  recordJudged("3".repeat(40), { caught: ["s"] }, shard!);
  recordJudged(merging, { caught: ["a"] }, shard!);
  mergeJudged([shard!], merging, known, here!);
  expect(unjudged(change, judgedOn(merging, here!, "base")).names).toEqual(["b", "c", "d", "s"]);
});

// What a run records: each caught, and with `--base`, each latent, a
// survivor there too, apart with its base; never a survivor, nor one it
// couldn't judge.
test("a run records its caught and, of its base, its latent apart, never a survivor", () => {
  const rows: [string, string][] = [["a", "caught"], ["b", "SURVIVED: x"], ["c", "SURVIVED: y"], ["d", "INCONCLUSIVE: z"]];
  expect(verdictsOf(rows, ["c"], "b0")).toEqual({ caught: ["a"], latent: [{ base: "b0", names: ["c"] }] });
  expect(verdictsOf(rows, [], undefined)).toEqual({ caught: ["a"], latent: [] });
});

// Merged twice, or in another order, the record is the same.
test("a merge is idempotent and order-free", () => {
  const [one, two, here, there] = records("judged-merge-again", "one.json", "two.json", "here.json", "there.json");
  recordJudged(merging, { caught: ["b"], latent: [{ base: "base", names: ["c"] }], by: ["m 1/2"] }, one!);
  recordJudged(merging, { caught: ["a"], latent: [{ base: "base", names: ["d"] }], by: ["m 2/2"] }, two!);
  mergeJudged([one!, two!], merging, known, here!);
  const once = readFileSync(here!, "utf8");
  expect(mergeJudged([one!, two!], merging, known, here!)).toEqual({ added: 0, judged: 4 });
  expect(readFileSync(here!, "utf8")).toBe(once);
  mergeJudged([two!], merging, known, there!);
  mergeJudged([one!], merging, known, there!);
  expect(readFileSync(there!, "utf8")).toBe(once);
});

// A latent mutation survives at the base it was run again at too: a
// verdict of that base alone, merged or carried, so a run given another
// base can't make a survivor at the change's base pass.
test("a latent verdict is had at the base it was judged at alone, merged or carried", () => {
  const [shard, here] = records("judged-latent-base", "shard.json", "here.json");
  recordJudged(merging, { caught: ["a"], latent: [{ base: "b1", names: ["c"] }] }, shard!);
  mergeJudged([shard!], merging, known, here!);
  expect([...judgedOn(merging, here!, "b1")]).toEqual(["a", "c"]);
  expect([...judgedOn(merging, here!, "b2")]).toEqual(["a"]);
  expect([...judgedOn(merging, here!)]).toEqual(["a"]);
  const among = [...known].map((name) => ({ name, file: `crates/${name}.rs`, list: `scripts/mutations/${name}.ts` }));
  expect(carryJudged(merging, "4".repeat(40), ["docs/x.md"], among, here!)).toEqual({ carried: ["a"], of: 1 });
  expect([...judgedOn("4".repeat(40), here!, "b1")]).toEqual(["a"]);
});

// Of several records, one refused merges none.
test("a merge of several records is all or nothing", () => {
  const [good, bad, here] = records("judged-merge-whole", "good.json", "bad.json", "here.json");
  recordJudged(merging, { caught: ["a"] }, good!);
  writeFileSync(bad!, "[]");
  expect(() => mergeJudged([good!, bad!], merging, known, here!)).toThrow("isn't a judged record");
  expect(existsSync(here!)).toBe(false);
});

// A record named that isn't there is refused in words, naming it, and with
// a good one beside it merges none: the merge threw node's raw ENOENT
// (#2638's follow-up).
test("a record that isn't there is refused by name, nothing merged", () => {
  const [good, missing, here] = records("judged-merge-missing", "good.json", "missing.json", "here.json");
  recordJudged(merging, { caught: ["a"] }, good!);
  expect(() => mergeJudged([good!, missing!], merging, known, here!)).toThrow(`${missing} doesn't exist: no judged record (scripts/judged.ts) to merge; nothing merged`);
  expect(existsSync(here!)).toBe(false);
  const dir = fixture("judged-merge-missing-command");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  git("init", "-q");
  writeFileSync(join(dir, "kept.ts"), "kept");
  git("add", ".");
  git("commit", "-qm", "files");
  const merged = Bun.spawnSync([process.execPath, join(root, "scripts", "judged.ts"), "merge", missing!], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  expect(merged.exitCode).not.toBe(0);
  expect(merged.stderr.toString()).toContain(`${missing} doesn't exist`);
  expect(merged.stderr.toString()).not.toContain("ENOENT: no such file");
});

// `bun scripts/judged.ts merge <file>..` merges onto the checkout's tree as
// it is, `treeOf`, and refuses another's, naming both, exiting non-zero.
test("`bun scripts/judged.ts merge` refuses a record of another tree than the checkout's", () => {
  const dir = fixture("judged-merge-command");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  git("init", "-q");
  writeFileSync(join(dir, "kept.ts"), "kept");
  git("add", ".");
  git("commit", "-qm", "files");
  const record = join(dir, "record.json");
  recordJudged("5".repeat(40), { caught: [] }, record);
  const merged = Bun.spawnSync([process.execPath, join(root, "scripts", "judged.ts"), "merge", record], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  expect(merged.exitCode).not.toBe(0);
  expect(merged.stderr.toString()).toContain(`has no record of this checkout's tree ${treeOf(dir)}: its trees are ${"5".repeat(40)}`);
});
