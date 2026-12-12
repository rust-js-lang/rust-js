import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "forge-all-hosts-take-first",
    breaks: "all machines take the first runner's share, duplicating some cases and omitting others",
    file: "scripts/forge.ts",
    find: "const owned = shard(names, index, count);",
    replace: "const owned = shard(names, 1, count);",
    tests: ["test/forge.test.ts", "-t", "a shard owns the same cases"],
  },
  {
    name: "forge-forgets-costs",
    breaks: "a host balances by count even when its slowest cases all run on one process",
    file: "scripts/forge.ts",
    find: "dealtByGroup(owned, width, times,",
    replace: "dealtByGroup(owned, width, new Map(),",
    tests: ["test/forge.test.ts", "-t", "slow cases on one host"],
  },
  {
    name: "forge-missing-passes",
    breaks: "a process exits successfully without a required case and its shard passes",
    file: "scripts/forge.ts",
    find: "if (pending.size) throw",
    replace: "if (false) throw",
    tests: ["test/forge.test.ts", "-t", "a green process"],
  },
];
