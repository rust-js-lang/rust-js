// The nightly's audit of the test selector (scripts/selector-audit.ts, ADR
// 1101, amended): an audit that finds no miss leaves a skipped test's
// failure unfiled.
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "select-audit-blind",
    breaks: "the nightly's audit finds no miss: a test no push's selection ran fails at night unfiled",
    file: "scripts/selector-audit.ts",
    find: "    return !ran;",
    replace: "    return false;",
    tests: ["test/select.test.ts", "-t", "a selector's miss"],
  },
  {
    name: "shadow-verdict-blind",
    breaks: "a check's shard keeps no shadow's misses of its failures, so a rule's switch counts 0 missed over checks that missed (ADR 1210)",
    file: "scripts/selector-audit.ts",
    find: "  const missed = Object.fromEntries(shadows.map(([rule, shadow]) => [rule, shadowMissed({ ...shadow, forms: shadow.forms ?? [] }, ran)]));",
    replace: "  const missed = Object.fromEntries(shadows.map(([rule]) => [rule, [] as string[]]));",
    tests: ["test/select.test.ts", "-t", "keep each shadow's misses"],
  },
  {
    name: "shadow-misses-unverdicted-counted",
    breaks: "a check that kept no verdict counts as one with none missed, so checks from before the step, or expired, fill the switch's 30 (ADR 1210)",
    file: "scripts/selector-audit.ts",
    find: "    if (shards === undefined || shards.length === 0) {",
    replace: "    if (shards === undefined) {",
    tests: ["test/select.test.ts", "-t", "keep each shadow's misses"],
  },
  {
    name: "narrowing-unjudged-counted-sound",
    breaks: "a check whose first shard kept no narrowing counts as sound, so checks that never judged theirs fill the edges' switch (ADR 1210)",
    file: "scripts/selector-audit.ts",
    find: "          sound = false;\n          line += \", its narrowing not judged\";",
    replace: "          line += \", its narrowing not judged\";",
    tests: ["test/select.test.ts", "-t", "keep each shadow"],
  },
];
