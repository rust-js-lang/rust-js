// A decision's number (scripts/adr.ts, #2641): which number a decision's
// file takes, and which a change adds that another takes, each rule
// dropped: two pushes that each took the next number both landed, 1209.
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "adr-added-sharing-main-own",
    breaks: "a number the change adds that main took meanwhile isn't named: only one each file of which the change adds is, so main's 1209 and the change's both land (#2641)",
    file: "scripts/adr.ts",
    find: "  return sharedNumbers(head).filter(([, files]) => files.some((name) => !mains.has(name)));",
    replace: "  return sharedNumbers(head).filter(([, files]) => files.every((name) => !mains.has(name)));",
    tests: ["test/adr.test.ts", "test/push.test.ts", "-t", "a number a change adds that another takes|a decision's number main took meanwhile"],
  },
  {
    name: "adr-shared-numbers-of-three",
    breaks: "two decisions of one number aren't said to share it, only three, so two 1209s land (#2641)",
    file: "scripts/adr.ts",
    find: "  return [...by].filter(([, files]) => files.length > 1).sort(([a], [b]) => a.localeCompare(b));",
    replace: "  return [...by].filter(([, files]) => files.length > 2).sort(([a], [b]) => a.localeCompare(b));",
    tests: ["test/adr.test.ts", "-t", "a number a change adds that another takes"],
  },
  {
    name: "adr-decision-number-any-digits",
    breaks: "a file of any digits is a decision's, `120-a.md` or `12090-a.md` a number of its own, so a number is said to be shared that isn't",
    file: "scripts/adr.ts",
    find: "  return /^(\\d{4})-[^/]*\\.md$/.exec(name)?.[1];",
    replace: "  return /^(\\d+)-[^/]*\\.md$/.exec(name)?.[1];",
    tests: ["test/adr.test.ts", "-t", "a number a change adds that another takes"],
  },
];
