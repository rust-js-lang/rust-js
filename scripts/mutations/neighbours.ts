// The neighbour shuffle's rule for what fails its job (test/neighbours.ts'
// `judged`, #2729): a new pair refused as a listed class refuses is
// reported under its issue, and a wrong answer, a crash, or a refusal of no
// listed class fails it. Each night's seed met 16 to 20 new pairs of the
// same few listed classes, so the job was red every night.
import type { Mutation } from "../mutations";

const tests = ["test/neighbours.test.ts", "-t", "listed class|a wrong answer, a crash"];

export const mutations: Mutation[] = [
  {
    name: "neighbour-class-unreported",
    breaks: "a new pair refused as a listed class refuses fails the job, as before #2729, so the job is red every night on pairs no line can list ahead of the seed that meets them",
    file: "test/neighbours.ts",
    find: '  return of ? { verdict: "reported", issue: of.issue } : { verdict: "failed" };',
    replace: '  return { verdict: "failed" };',
    tests,
  },
  {
    name: "neighbour-crash-reported",
    breaks: "a crash whose words a listed class's pattern matches is reported and the job passes, though rust-js panicked",
    file: "test/neighbours.ts",
    find: '  const refused = found.compiled?.startsWith("rejected: ") ? found.compiled : undefined;',
    replace: "  const refused = found.compiled;",
    tests,
  },
  {
    name: "neighbour-any-refusal-reported",
    breaks: "a new pair refused for a reason no listed class names is reported under the first class and the job passes, so a new class of refusal goes unfiled",
    file: "test/neighbours.ts",
    find: "  const of = refused === undefined ? undefined : classes.find((c) => c.said.test(refused));",
    replace: "  const of = refused === undefined ? undefined : classes[0];",
    tests,
  },
];
