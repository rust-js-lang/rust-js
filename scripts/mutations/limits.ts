// Mutations of test/limits.ts: the fixed wall-clock limits a file gives,
// which test/fixed-limits.test.ts holds the suite to (#2719).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "fixed-limit-const-unread",
    breaks: "a limit given as a `const` of a number isn't found fixed",
    file: "test/limits.ts",
    find: "if (limit === undefined || !(number.test(limit) || consts.has(limit))) continue;",
    replace: "if (limit === undefined || !number.test(limit)) continue;",
    tests: ["test/fixed-limits.test.ts", "-t", "never where the load makes it"],
  },
  {
    name: "fixed-limit-regex-read-as-code",
    breaks: "a regex literal's parens are read as the code's, so a call's limit after one is never found",
    file: "test/limits.ts",
    find: "    if (c === \"/\" && (last === \"\" || \"(,=:[!&|?{};+-*%<>~^\".includes(last))) {",
    replace: "    if (false) {",
    tests: ["test/fixed-limits.test.ts", "-t", "never where the load makes it"],
  },
  {
    name: "fixed-limit-hooks-unasked",
    breaks: "a test's or a hook's own fixed limit isn't found, only a child's",
    file: "test/limits.ts",
    find: "  const bun = named(/^bun:test$/);",
    replace: "  const bun = new Set<string>();",
    tests: ["test/fixed-limits.test.ts", "-t", "never where the load makes it"],
  },
  {
    name: "fixed-limit-load-aware-found",
    breaks: "a limit the load makes, `underLoad(ms)`, is found fixed too",
    file: "test/limits.ts",
    find: "const number = /^[\\d_]+(?:\\s*[*+]\\s*[\\d_]+)*$/;",
    replace: "const number = /^[\\w_()]+(?:\\s*[*+]\\s*[\\d_]+)*$/;",
    tests: ["test/fixed-limits.test.ts", "-t", "never where the load makes it"],
  },
];
