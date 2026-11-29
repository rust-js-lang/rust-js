// What the mutation runs judged, by the exact tree each judged (#2485, the
// lead's push gate): `bun run push` lands a change only where each mutation
// CI's check judges of it (`changedSince`, the one selection) was judged on
// the tree it pushes, caught, or a survivor at the change's base too,
// latent, as CI's `--base` rules. #2512 landed with its rule changed twice
// during its push, its 13 mutations never run again on the tree pushed, and
// #2408's survivors reached `main` so. check:fast's job judges them; the
// record lets a round whose tree was judged already, a push again after a
// refusal, or one whose author judged them, skip them; and one whose
// mutations were judged in shards in other checkouts, each shard's record
// merged into this one's by its tree (`mergeJudged`, #2638).
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { sourceFilesOf } from "./source-mutations";
import { whoRuns } from "./devTimes";

/** `git` in `root`, its output trimmed, or an error naming the command. */
function git(root: string, args: string[], env: Record<string, string> = {}, input?: string): string {
  const p = spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, ...env }, input, maxBuffer: 64 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(`git ${args.join(" ")} failed in ${root}:\n${p.stderr}`);
  return p.stdout.trim();
}

/** The tree `root`'s working tree is, as git would write it: the files a
 * mutant's workspace is made of (`sourceFilesOf`), each tracked file as it
 * is, a deleted one gone, and each untracked one git doesn't ignore, a test
 * the change hasn't committed; `HEAD`'s tree where nothing differs. Written
 * by an index of its own, the checkout's left as it is. */
export function treeOf(root: string): string {
  const scratch = mkdtempSync(join(tmpdir(), "tree-of-"));
  try {
    const env = { GIT_INDEX_FILE: join(scratch, "index") };
    // The checkout's, so `add` hashes only what changed since it was written.
    copyFileSync(resolve(root, git(root, ["rev-parse", "--git-path", "index"])), env.GIT_INDEX_FILE);
    // What's tracked as it is, a deleted file gone; then what isn't.
    git(root, ["add", "--update"], env);
    git(root, ["add", "--pathspec-from-file=-", "--pathspec-file-nul"], env, sourceFilesOf(root).join("\0"));
    return git(root, ["write-tree"], env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** How many trees the record keeps, the newest: a push's rounds, and the
 * runs of a change before it. */
export const judgedTrees = 16;

/** The record's format, its file's `version`: one of another is read as
 * none here, each of its mutations judged again, and refused by a merge. */
export const judgedVersion = 2;

/** What runs judged on a tree: each mutation caught; each latent, a
 * survivor at the base it was run again at too, by that base, a verdict of
 * that base alone; and the runs that judged them (`judgedBy`). */
export type Judging = { caught: string[]; latent?: { base: string; names: string[] }[]; by?: string[] };

type Entry = { tree: string } & Required<Judging>;

/** `text` as a record's trees, or what's wrong with it. */
function parsed(text: string): Entry[] | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return `not JSON: ${(error as Error).message}`;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "not an object of its `version` and `trees`";
  const { version, trees } = value as { version?: unknown; trees?: unknown };
  if (version !== judgedVersion) return `version ${JSON.stringify(version)}, not ${judgedVersion}`;
  if (!Array.isArray(trees)) return "no list of `trees`";
  const names = (list: unknown) => Array.isArray(list) && list.every((name) => typeof name === "string");
  const latent = (list: unknown) => Array.isArray(list) && list.every((at) => typeof at?.base === "string" && names(at.names));
  const bad = trees.findIndex((entry) => typeof entry?.tree !== "string" || !names(entry.caught) || !latent(entry.latent) || !names(entry.by));
  if (bad >= 0) return `its tree ${bad + 1} isn't a tree, its caught, its latent by base and its runs`;
  return trees as Entry[];
}

/** `file`'s trees; none where it's missing or isn't a record of this
 * version, so its mutations are judged again. */
function read(file: string): Entry[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const trees = parsed(text);
  return typeof trees === "string" ? [] : trees;
}

/** `judgings` as one, each list a set, sorted: what a tree's runs judged
 * together. */
function joined(judgings: Judging[]): Required<Judging> {
  const latent = new Map<string, Set<string>>();
  for (const { base, names } of judgings.flatMap((judging) => judging.latent ?? [])) latent.set(base, new Set([...(latent.get(base) ?? []), ...names]));
  return {
    caught: [...new Set(judgings.flatMap((judging) => judging.caught))].sort(),
    latent: [...latent.keys()].sort().map((base) => ({ base, names: [...latent.get(base)!].sort() })),
    by: [...new Set(judgings.flatMap((judging) => judging.by ?? []))].sort(),
  };
}

/** The mutations judged on `tree`, as `file` records them: each caught,
 * and each latent at `base`, none at another base or of none given. */
export function judgedOn(tree: string, file: string, base?: string): Set<string> {
  const entry = read(file).find((each) => each.tree === tree);
  return new Set([...(entry?.caught ?? []), ...(entry?.latent ?? []).filter((at) => at.base === base).flatMap((at) => at.names)]);
}

/** `judging` recorded on `tree`, beside what was, in `file`: that tree's
 * entry first, the oldest dropped past `judgedTrees`. */
export function recordJudged(tree: string, judging: Judging, file: string) {
  const was = read(file);
  const own = joined([...was.filter((entry) => entry.tree === tree), judging]);
  const now = [{ tree, ...own }, ...was.filter((entry) => entry.tree !== tree)].slice(0, judgedTrees);
  mkdirSync(dirname(file), { recursive: true });
  const writing = `${file}.${process.pid}`;
  writeFileSync(writing, JSON.stringify({ version: judgedVersion, trees: now }) + "\n");
  renameSync(writing, file);
}

/** What a run of `rows`, each mutation's name and result, records judged:
 * each caught, and of a run given `base`, each of `latent`, those that
 * survived there too, apart by it; never a survivor, nor one inconclusive
 * or unrun. */
export function verdictsOf(rows: readonly (readonly [string, string])[], latent: readonly string[], base: string | undefined): Required<Pick<Judging, "caught" | "latent">> {
  const caught = rows.filter(([, result]) => result === "caught").map(([name]) => name);
  const there = rows.filter(([name, result]) => result !== "caught" && latent.includes(name)).map(([name]) => name);
  return { caught, latent: base === undefined || there.length === 0 ? [] : [{ base, names: there }] };
}

/** Which run a record names as judging what it did: the machine its
 * sessions name (`whoRuns`), and its shard, `<i>/<n>`, where it's one. */
export function judgedBy(env: Record<string, string | undefined>, shard: { index: number; count: number } | undefined): string {
  const who = whoRuns(env);
  return `${"machine" in who ? who.machine : "a machine unnamed"}${shard ? ` ${shard.index}/${shard.count}` : ""}`;
}

/** `from`'s record of `tree`, refused where it isn't there or can't be
 * read, isn't a record of this version, has none of `tree`, or names a
 * mutation `known`, this tree's lists, doesn't have, which a record of the
 * same tree can't. */
function entryFrom(from: string, tree: string, known: ReadonlySet<string>): Entry {
  const record = parsed(recordText(from));
  if (typeof record === "string") throw new Error(`${from} isn't a judged record (scripts/judged.ts): ${record}; nothing merged`);
  const entry = record.find((each) => each.tree === tree);
  if (entry === undefined) throw new Error(`${from} has no record of this checkout's tree ${tree}: its trees are ${record.map((each) => each.tree).join(", ") || "none"}. A record merges only onto the tree its runs judged; nothing merged`);
  const unknown = [...entry.caught, ...entry.latent.flatMap((at) => at.names)].filter((name) => !known.has(name));
  if (unknown.length > 0) throw new Error(`${from} names mutations no list of this tree has, ${[...new Set(unknown)].join(", ")}: a record of this tree judges its mutations alone; nothing merged`);
  return entry;
}

/** `from`'s text, refused in words where it isn't there or can't be read,
 * naming it: node's raw ENOENT said neither what was missing nor that
 * nothing was merged (#2638's follow-up). */
function recordText(from: string): string {
  try {
    return readFileSync(from, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new Error(`${from} doesn't exist: no judged record (scripts/judged.ts) to merge; nothing merged`);
    throw new Error(`${from} can't be read (${code ?? String(error)}): no judged record (scripts/judged.ts) to merge; nothing merged`);
  }
}

/** What each of `files`, other checkouts' records, judged on `tree`,
 * recorded judged on it in `file`, beside what was (#2638): a change's
 * mutations run in shards elsewhere, `--shard=<i>/<n>`, each shard's
 * record merged here, the push's verdict that of one run of them all.
 * Each is refused, and none merged, where one isn't a record of this
 * version, has none of `tree`, or names a mutation `known` hasn't
 * (`entryFrom`); each latent verdict kept at its base. How many it added
 * to the tree's, of how many judged there now. */
export function mergeJudged(files: string[], tree: string, known: ReadonlySet<string>, file: string): { added: number; judged: number } {
  const entries = files.map((from) => entryFrom(from, tree, known));
  const names = (judging: Judging | undefined) => new Set([...(judging?.caught ?? []), ...(judging?.latent ?? []).flatMap((at) => at.names.map((name) => `${at.base}\0${name}`))]);
  const was = names(read(file).find((entry) => entry.tree === tree)).size;
  recordJudged(tree, joined(entries), file);
  const now = names(read(file).find((entry) => entry.tree === tree)).size;
  return { added: now - was, judged: now };
}

/** Of `chosen`, the change's mutations as `wasmSplit` parts them, those
 * not judged on its tree, `judged`; and those that read rust-js.wasm,
 * which CI's wasm job judges, apart. */
export function unjudged({ run, elsewhere }: { run: { name: string }[]; elsewhere: { name: string }[] }, judged: Set<string>): { names: string[]; wasm: string[] } {
  return { names: run.map((m) => m.name).filter((name) => !judged.has(name)), wasm: elsewhere.map((m) => m.name) };
}

/** Of the mutations CI's check judges of the change since `base` in
 * `root` (`changedSince`), those not judged on its tree as it is, a
 * latent one at `base` (`unjudged`); and the runs that judged it. */
export async function unjudgedSince(root: string, base: string): Promise<{ tree: string; by: string[]; names: string[]; wasm: string[] }> {
  const { changedSince, judgedFile, wasmSplit } = await import("./mutations");
  const tree = treeOf(root);
  const by = read(judgedFile).find((entry) => entry.tree === tree)?.by ?? [];
  return { tree, by, ...unjudged(wasmSplit(await changedSince(base), false), judgedOn(tree, judgedFile, base)) };
}

/** What a judged mutation's verdict is of, besides the compiler: its own
 * file, the list it's in, and the test files it names, each corpus case
 * besides where it names the corpus's or is judged by its snapshots, and
 * each Rust source where it's held by the compiler's unit tests. */
export type Judgeable = { name: string; file: string; list: string; tests?: string[]; unitTests?: string; snapshots?: boolean };

/** Whether `incoming`, the files a rebase's commits changed, touch what
 * `m`'s verdict is of (`Judgeable`). */
export function touchedBy(m: Judgeable, incoming: ReadonlySet<string>): boolean {
  if (incoming.has(m.file) || incoming.has(m.list)) return true;
  const tests = (m.tests ?? []).filter((arg) => /^test\/.+\.tsx?$/.test(arg));
  if (tests.some((test) => incoming.has(test))) return true;
  const corpus = m.snapshots === true || tests.includes("test/corpus.test.ts");
  if (corpus && [...incoming].some((file) => file.startsWith("test/corpus/"))) return true;
  return m.unitTests !== undefined && [...incoming].some((file) => file.endsWith(".rs"));
}

/** Of `from`, a round's tree, the mutations `file` records judged there
 * that `incoming`, the files the commits a rebase brought changed, leave
 * alone (`touchedBy`), recorded judged on `to`, the rebased tree, as the
 * round's check is carried on past a rebase (#2484): a rebase then makes a
 * push judge again only what the commits it brought could change, not its
 * whole set. CI's check judges the pushed commit's whole set again, so a
 * carry it disagrees with turns CI red; it never lands a change unjudged.
 * Only what was caught: a latent verdict is of its base alone, which the
 * rebase moved. What it carried, of how many judged there. */
export function carryJudged(from: string, to: string, incoming: string[], among: Judgeable[], file: string): { carried: string[]; of: number } {
  const judged = judgedOn(from, file);
  const brought = new Set(incoming);
  const carried = among.filter((m) => judged.has(m.name) && !touchedBy(m, brought)).map((m) => m.name);
  if (carried.length > 0) recordJudged(to, { caught: carried, by: read(file).find((entry) => entry.tree === from)?.by }, file);
  return { carried, of: judged.size };
}

/** The files a carry counts as changed under a round's verdicts, of
 * `diff`, `git diff --name-only`'s of the commits a rebase brought, and
 * `besides`, those a push's numbering changed more of than its names
 * (scripts/adr.ts' `Numbering`), each once (#2641); a mutation list of
 * `diff` whose mutations the commits left as they were, `unchanged`
 * (scripts/mutations.ts' `listsUnchanged`), not counted (#2642). */
export function carriedPast(diff: string, besides: string[], unchanged: ReadonlySet<string> = new Set()): string[] {
  return [...new Set([...diff.split("\n").filter((file) => file !== "" && !unchanged.has(file)), ...besides])];
}

/** What a carry from `from` to `to` in `root` counts as changed
 * (`carriedPast`): the files the commits between them changed, but a
 * mutation list whose mutations they left as they were, as a push's
 * type-check tells one (scripts/mutations.ts' `listsUnchanged`), and each
 * of `besides`. */
export async function broughtPast(root: string, from: string, to: string, besides: string[]): Promise<string[]> {
  const { listsUnchanged } = await import("./mutations");
  const diff = git(root, ["diff", "--name-only", from, to]);
  return carriedPast(diff, besides, await listsUnchanged(diff.split("\n").filter(Boolean), from, to, root));
}

/** What `bun run push` asks of the mutations, in a process of its own, so
 * push loads no mutation list: a rebase that edits one, as other agents'
 * commits do, made push run again from the rebased tree (`staleModules`),
 * its lists as they were before it (#2578's follow-up, the lead's ask).
 * Each answer is a line of JSON.
 *
 *   bun scripts/judged.ts files                    each mutation's file
 *   bun scripts/judged.ts unjudged <base>          `unjudgedSince`
 *   bun scripts/judged.ts carry <checked> <from> <to> [<file>..]
 *                                                  `carryJudged` of the tree
 *                                                  of the commit a round
 *                                                  checked onto this one's,
 *                                                  past what `from..to`
 *                                                  brought and each `file`
 *                                                  besides: what a push's
 *                                                  numbering changed more
 *                                                  of than its names (#2641),
 *                                                  a list whose mutations it
 *                                                  left as they were not
 *                                                  counted (#2642)
 *   bun scripts/judged.ts merge <file>..           `mergeJudged`: each record,
 *                                                  another checkout's shard's
 *                                                  `target/mutants/judged.json`,
 *                                                  merged onto this one's tree
 *                                                  as it is (#2638) */
if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const root = process.cwd();
  const answer = async (): Promise<unknown> => {
    const { lists, judgedFile } = await import("./mutations");
    if (command === "files" && args.length === 0) return [...new Set(lists.flatMap((list) => list.mutations.map((m) => m.file)))];
    if (command === "unjudged" && args.length === 1) return await unjudgedSince(root, args[0]!);
    if (command === "carry" && args.length >= 3) {
      const [checked, from, to, ...besides] = args as [string, string, string, ...string[]];
      const among = lists.flatMap(({ path, mutations }) => mutations.map((m) => ({ ...m, list: `scripts/mutations/${path}` })));
      const incoming = await broughtPast(root, from, to, besides);
      return carryJudged(git(root, ["rev-parse", `${checked}^{tree}`]), treeOf(root), incoming, among, judgedFile);
    }
    if (command === "merge" && args.length > 0) {
      const known = new Set(lists.flatMap((list) => list.mutations.map((m) => m.name)));
      return mergeJudged(args.map((from) => resolve(root, from)), treeOf(root), known, judgedFile);
    }
    throw new Error(`bun scripts/judged.ts files | unjudged <base> | carry <checked> <from> <to> [<file>..] | merge <file>.., not ${[command, ...args].join(" ")}`);
  };
  console.log(JSON.stringify(await answer()));
}
