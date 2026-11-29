// Mutations of the push's gate (scripts/judged.ts, #2485): the tree a run
// judged, what it judged on it, and those of the change it didn't.
import type { Mutation } from "../mutations";

const file = "scripts/judged.ts";
const tree = ["test/judged.test.ts", "-t", "a working tree's tree is its files as they are"];
const record = ["test/judged.test.ts", "-t", "what a run judged is recorded by its tree"];
const carry = ["test/judged.test.ts", "-t", "a rebase over commits that leave"];
const merged = ["test/judged.test.ts", "-t", "two shards' records merged give the push"];
const refused = ["test/judged.test.ts", "-t", "a record of another tree, a malformed"];
const survivors = ["test/judged.test.ts", "-t", "a shard's survivors stay unjudged past a merge"];
const recorded = ["test/judged.test.ts", "-t", "a run records its caught and, of its base, its latent apart"];
const latentBase = ["test/judged.test.ts", "-t", "a latent verdict is had at the base it was judged at alone"];
const whole = ["test/judged.test.ts", "-t", "a merge of several records is all or nothing"];
const missing = ["test/judged.test.ts", "-t", "a record that isn't there is refused by name"];

export const mutations: Mutation[] = [
  {
    name: "judged-numbering-touched-dropped",
    breaks: "a carry across a push's numbering counts none of the files it changed more of than names, so a verdict that reads one is carried (#2641)",
    file: "scripts/judged.ts",
    find: "  return [...new Set([...diff.split(\"\\n\").filter(Boolean), ...besides])];",
    replace: "  return [...new Set([...diff.split(\"\\n\").filter(Boolean)])];",
    tests: ["test/judged.test.ts", "-t", "a carry across a push's numbering"],
  },
  {
    name: "judged-tree-untracked-left-out",
    breaks: "a tree is git's tracked files alone, so a run that judged a test the change hasn't committed is said to have judged the tree without it, and the tree the push commits it to is taken as judged",
    file,
    find: '    git(root, ["add", "--pathspec-from-file=-", "--pathspec-file-nul"], env, sourceFilesOf(root).join("\\0"));\n',
    replace: "",
    tests: tree,
  },
  {
    name: "judged-tree-deleted-kept",
    breaks: "a tracked file the working tree deleted is kept in its tree, so a run with it gone is said to have judged the tree that has it",
    file,
    find: '    git(root, ["add", "--update"], env);\n',
    replace: "",
    tests: tree,
  },
  {
    name: "judged-of-any-tree",
    breaks: "a mutation judged on any tree is taken as judged on every one, so a push whose rule changed after its mutations were judged lands unjudged, as #2512 did",
    file,
    find: "  const entry = read(file).find((each) => each.tree === tree);\n  return new Set([...(entry?.caught ?? []),",
    replace: "  const entry = read(file).length > 0 ? { tree, ...joined(read(file)) } : undefined;\n  return new Set([...(entry?.caught ?? []),",
    tests: record,
  },
  {
    name: "judged-record-replaced",
    breaks: "a run's record of a tree replaces another run's of it, so what check:fast's job judged is lost to the push's next and judged again",
    file,
    find: "  const own = joined([...was.filter((entry) => entry.tree === tree), judging]);\n",
    replace: "  const own = joined([judging]);\n",
    tests: record,
  },
  {
    name: "judged-record-unbounded",
    breaks: "the record keeps every tree a run judged, growing a line each run",
    file,
    find: ".slice(0, judgedTrees);\n",
    replace: ";\n",
    tests: record,
  },
  {
    name: "unjudged-record-unread",
    breaks: "the change's mutations judged on its tree are judged again, every round of a push and every check, its record unread",
    file,
    find: "  return { names: run.map((m) => m.name).filter((name) => !judged.has(name)), wasm: elsewhere.map((m) => m.name) };\n",
    replace: "  return { names: run.map((m) => m.name), wasm: elsewhere.map((m) => m.name) };\n",
    tests: ["test/judged.test.ts", "-t", "the change's mutations not judged on its tree"],
  },
  {
    name: "judged-carried-past-its-test",
    breaks: "a rebase over a commit that changed a mutation's test carries its judging onto the rebased tree, so the push lands it unjudged by the test as it is",
    file,
    find: "  if (tests.some((test) => incoming.has(test))) return true;\n",
    replace: "",
    tests: carry,
  },
  {
    name: "judged-carried-past-its-list",
    breaks: "a rebase over a commit that changed a mutation's list, its `find` or its tests, carries the old entry's judging onto the rebased tree",
    file,
    find: "  if (incoming.has(m.file) || incoming.has(m.list)) return true;\n",
    replace: "  if (incoming.has(m.file)) return true;\n",
    tests: carry,
  },
  {
    name: "judged-carried-past-its-file",
    breaks: "a rebase over a commit that changed the code a mutation mutates carries its judging onto the rebased tree",
    file,
    find: "  if (incoming.has(m.file) || incoming.has(m.list)) return true;\n",
    replace: "  if (incoming.has(m.list)) return true;\n",
    tests: carry,
  },
  {
    name: "judged-carried-past-a-case",
    breaks: "a rebase over a commit that changed a corpus case carries the judging of a mutation the corpus judges onto the rebased tree",
    file,
    find: '  if (corpus && [...incoming].some((file) => file.startsWith("test/corpus/"))) return true;\n',
    replace: "",
    tests: carry,
  },
  {
    name: "judged-carried-past-rust",
    breaks: "a rebase over a commit that changed the compiler's Rust carries the judging of a mutation its unit tests hold onto the rebased tree",
    file,
    find: '  return m.unitTests !== undefined && [...incoming].some((file) => file.endsWith(".rs"));\n',
    replace: "  return false;\n",
    tests: carry,
  },
  // A record merged from another checkout's run, its shard's (#2638).
  {
    name: "judged-merge-of-any-tree",
    breaks: "a merge takes a record's newest tree whatever it is, so a shard's record of another tree, stale or another change's, is taken as judging the tree pushed",
    file,
    find: "  const entry = record.find((each) => each.tree === tree);\n",
    replace: "  const entry = record[0];\n",
    tests: refused,
  },
  {
    name: "judged-merge-takes-every-tree",
    breaks: "a merge adds what a record judged on any of its trees, so a mutation another tree's run caught, a survivor on this one, is taken as judged",
    file,
    find: "  const entry = record.find((each) => each.tree === tree);\n",
    replace: "  const entry = record.some((each) => each.tree === tree) ? { tree, ...joined(record) } : undefined;\n",
    tests: survivors,
  },
  {
    name: "judged-merge-unknown-names-kept",
    breaks: "a merge takes a record naming mutations no list of the tree has, which a record of the same tree can't, so a forged or corrupt one is merged",
    file,
    find: "  const unknown = [...entry.caught, ...entry.latent.flatMap((at) => at.names)].filter((name) => !known.has(name));\n",
    replace: "  const unknown: string[] = [];\n",
    tests: refused,
  },
  {
    name: "judged-merge-malformed-read-empty",
    breaks: "a merge reads a record that isn't one as having no trees, so a truncated or forged file is said to lack the tree, not to be no record",
    file,
    find: '  const record = parsed(recordText(from));\n',
    replace: "  const record: Entry[] | string = read(from);\n",
    tests: refused,
  },
  {
    name: "judged-merge-missing-unworded",
    breaks: "a merge of a record that isn't there throws node's raw ENOENT, naming neither the record missing nor that nothing was merged (#2638's follow-up)",
    file,
    find: "  const record = parsed(recordText(from));\n",
    replace: "  const record = parsed(readFileSync(from, \"utf8\"));\n",
    tests: missing,
  },
  {
    name: "judged-version-unchecked",
    breaks: "a record of another version is read as this one's, so a newer runner's verdicts, of another meaning, are merged and read",
    file,
    find: "  if (version !== judgedVersion) return `version ${JSON.stringify(version)}, not ${judgedVersion}`;\n",
    replace: "",
    tests: refused,
  },
  {
    name: "judged-merge-replaces",
    breaks: "a merge of several records takes the last one's alone, so the other shards' mutations are judged again by the push",
    file,
    find: "  recordJudged(tree, joined(entries), file);\n",
    replace: "  recordJudged(tree, joined(entries.slice(-1)), file);\n",
    tests: merged,
  },
  {
    name: "judged-merge-partial",
    breaks: "a merge of several records writes each as it reads it, so one refused leaves those before it merged",
    file,
    find: "  const entries = files.map((from) => entryFrom(from, tree, known));\n",
    replace: "  const entries = files.map((from) => {\n    const entry = entryFrom(from, tree, known);\n    recordJudged(tree, entry, file);\n    return entry;\n  });\n",
    tests: whole,
  },
  {
    name: "judged-by-dropped",
    breaks: "a tree's runs are lost as its record is joined, so what judged its mutations, here or a shard elsewhere, isn't said",
    file,
    find: "    by: [...new Set(judgings.flatMap((judging) => judging.by ?? []))].sort(),\n",
    replace: "    by: [],\n",
    tests: merged,
  },
  {
    name: "judged-latent-joined-as-caught",
    breaks: "a latent verdict is joined into the caught, so a survivor at one base is taken as caught at every base",
    file,
    find: "    caught: [...new Set(judgings.flatMap((judging) => judging.caught))].sort(),\n",
    replace: "    caught: [...new Set(judgings.flatMap((judging) => [...judging.caught, ...(judging.latent ?? []).flatMap((at) => at.names)]))].sort(),\n",
    tests: latentBase,
  },
  {
    name: "judged-latent-of-any-base",
    breaks: "a latent verdict is had at any base, so a shard given another base than the change's makes a survivor at the change's base pass",
    file,
    find: "(entry?.latent ?? []).filter((at) => at.base === base).flatMap((at) => at.names)",
    replace: "(entry?.latent ?? []).flatMap((at) => at.names)",
    tests: latentBase,
  },
  {
    name: "judged-latent-carried",
    breaks: "a rebase carries a latent verdict onto the rebased tree as caught, though it was of the base the rebase moved",
    file,
    find: "  const judged = judgedOn(from, file);\n",
    replace: "  const judged = new Set(read(file).filter((entry) => entry.tree === from).flatMap((entry) => [...entry.caught, ...entry.latent.flatMap((at) => at.names)]));\n",
    tests: latentBase,
  },
  {
    name: "judged-latent-recorded-caught",
    breaks: "a run records its latent mutations as caught, so a survivor at its base is taken as caught at any other",
    file,
    find: '  const caught = rows.filter(([, result]) => result === "caught").map(([name]) => name);\n',
    replace: '  const caught = rows.filter(([name, result]) => result === "caught" || latent.includes(name)).map(([name]) => name);\n',
    tests: recorded,
  },
  {
    name: "judged-survivor-recorded",
    breaks: "a run records every mutation it ran as judged, its survivors and those it couldn't judge too, so the push lands them",
    file,
    find: '  const caught = rows.filter(([, result]) => result === "caught").map(([name]) => name);\n',
    replace: "  const caught = rows.map(([name]) => name);\n",
    tests: recorded,
  },
];
