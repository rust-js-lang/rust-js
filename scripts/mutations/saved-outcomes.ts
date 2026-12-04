// What CI's jobs keep of the native outcomes and the verified runs between
// runs (scripts/saved-outcomes.ts, .github/actions/native-outcomes, ADR
// 0567 amended): one archive, each store held to its owner's bound and
// restored as it was, and a save that failed failing its step (#2714).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "saved-outcomes-unpruned",
    breaks: "a job that runs no `bun run test`, the metamorphic net's, saves its stores whole each night, what's unused for a week never dropped, so they grow without bound, as the net's grew past what the cache's save could list (#2714)",
    file: "scripts/saved-outcomes.ts",
    find: "  for (const { dir, past } of stores) if (existsSync(dir)) removed += pruneKept(dir, { past, ...prune }).removed;\n",
    replace: "",
    tests: ["test/saved-outcomes.test.ts", "-t", "the stores are saved as one archive"],
  },
  {
    name: "saved-outcomes-use-forgotten",
    breaks: "a restored store's entries are each used as it's restored, so what's unused for a week is never dropped",
    file: "scripts/saved-outcomes.ts",
    find: '  tar(["-xf", archive], dirname(archive));',
    replace: '  tar(["-xmf", archive], dirname(archive));',
    tests: ["test/saved-outcomes.test.ts", "-t", "the stores are saved as one archive"],
  },
  {
    name: "saved-outcomes-archive-left",
    breaks: "a restored archive is left beside the stores it unpacked, their every entry on the disk twice",
    file: "scripts/saved-outcomes.ts",
    find: "  rmSync(archive, { force: true });\n  return stores.map(({ dir }) => entries(dir));",
    replace: "  return stores.map(({ dir }) => entries(dir));",
    tests: ["test/saved-outcomes.test.ts", "-t", "the stores are saved as one archive"],
  },
  {
    name: "saved-outcomes-save-trusted",
    breaks: "a save that failed, which the cache's action says as a warning alone, passes its step unseen, as the metamorphic net's did for 11 nights (#2714)",
    file: "scripts/saved-outcomes.ts",
    find: "    if (list(key).includes(key)) return true;",
    replace: "    return true;",
    tests: ["test/saved-outcomes.test.ts", "-t", "a save that failed fails its step"],
  },
  {
    name: "saved-outcomes-key-by-prefix",
    breaks: "a save that failed passes where the cache holds another key it begins, a later attempt's or run's",
    file: "scripts/saved-outcomes.ts",
    find: "    if (list(key).includes(key)) return true;",
    replace: "    if (list(key).some((listed) => listed.startsWith(key))) return true;",
    tests: ["test/saved-outcomes.test.ts", "-t", "a save that failed fails its step"],
  },
  {
    name: "saved-outcomes-asked-once",
    breaks: "a cache saved but listed a moment after is taken for a failed save, and fails its step",
    file: "scripts/saved-outcomes.ts",
    find: "  for (let i = 0; i < tries; i++) {\n    if (list(key)",
    replace: "  for (let i = 0; i < 1; i++) {\n    if (list(key)",
    tests: ["test/saved-outcomes.test.ts", "-t", "a save that failed fails its step"],
  },
];
