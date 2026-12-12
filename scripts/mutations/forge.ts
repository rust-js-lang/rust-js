import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "forge-skips-pass",
    breaks: "a skipped test counts as passing",
    file: "scripts/forge.ts",
    find: "passed: Number(summary[1]),",
    replace: "passed: Number(summary[1]) + skipped,",
    tests: ["test/forge.test.ts", "-t", "a check counts"],
  },
  {
    name: "forge-ignores-memory",
    breaks: "the pool starts all the jobs its cores allow when memory only holds some of them",
    file: "scripts/forge.ts",
    find: "Math.max(1, Math.min(wanted, slots))",
    replace: "wanted",
    tests: ["test/forge.test.ts", "-t", "memory pressure limits"],
  },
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
