// Mutations of the metamorphic net's harness for its observe rewrites
// (#2481, ADR 1104 amended): the rewrites the nightly's alone, and a rewrite
// whose every variant is refused failing; and a list of several cases in
// one process refused, naming parts.ts (#2618); and a case whose variants
// run past their limits ending at the net's own deadline, saying where each
// JS run was (#2679); and a wasm32 case's failure kept to reduce saying its
// target (#2678). The rewriter's own Rust,
// `scripts/metamorph`, is no source the runner mutates; its tests hold it.
import type { Mutation } from "../mutations";

export const mutations: Mutation[] = [
  {
    name: "nightly-only-rewrites-sampled",
    breaks: "a push's sample runs the nightly's own rewrites, new nets whose known lists are the nightly's",
    file: "test/metamorphic.test.ts",
    find: '(named === undefined ? which === "all" || !nightlyOnly.includes(rewrite) : named.includes(rewrite))',
    replace: '(named === undefined ? true : named.includes(rewrite))',
    tests: ["test/metamorphic.test.ts", "-t", "a push's sample runs no nightly-only rewrite"],
  },
  {
    name: "every-variant-refused-unsaid",
    breaks: "a rewrite whose every variant rust-js refuses passes, though it judged nothing, as `observe-borrows`' first sweep passed 804 of 804",
    file: "test/metamorphic.test.ts",
    find: "compiled === 0 && new Set(refused.map(refusedCase)).size >= allRefusedAt",
    replace: "compiled < 0 && new Set(refused.map(refusedCase)).size >= allRefusedAt",
    tests: ["test/metamorphic.test.ts", "-t", "every variant rust-js refuses judged nothing"],
  },
  {
    name: "judged-nothing-by-variants",
    breaks: "a rewrite judged nothing where every variant of a few cases is refused, by its variants, so one case's six, `opaque`'s, a part's whole sample of it, fail the push's sample by its chance (the nightly of 2026-11-25)",
    file: "test/metamorphic.test.ts",
    find: "const refusedCase = (refusal: string) => refusal.slice(refusal.indexOf(\" \") + 1, refusal.indexOf(\": \"));\n",
    replace: "const refusedCase = (refusal: string) => refusal;\n",
    tests: ["test/metamorphic.test.ts", "-t", "a rewrite whose every variant rust-js refuses judged nothing"],
  },
  {
    name: "metamorphic-one-process-list-runs",
    breaks: "the metamorphic net runs a list of many cases in one process, one after another, 11 cases 6 min on 12 cores, where parts.ts runs them at once (#2618)",
    file: "test/metamorphic.test.ts",
    find: "if (refusedList !== undefined) throw new Error(refusedList);\n",
    replace: "",
    tests: ["test/metamorphic.test.ts", "-t", "a list of more than one case in one process is refused"],
  },
  {
    name: "metamorphic-one-process-list-of-many-unsaid",
    breaks: "a list of many cases in one process is said fine, as one of one is",
    file: "test/metamorphic.test.ts",
    find: "split < 0 || count < 2 ||",
    replace: "split < 0 || count < 1e9 ||",
    tests: ["test/metamorphic.test.ts", "-t", "a list of more than one case in one process is refused"],
  },
  {
    name: "stopped-js-run-native-again",
    breaks: "a JS run the harness stopped past its limit, no answer, has native run again for it, up to 128 times a build, which held btree_nodes_unwinds' observe variants past bun's 900 s (#2679)",
    file: "test/metamorphic.test.ts",
    find: 'if (again === undefined || typeof ran.outcome === "string") return false;',
    replace: "if (again === undefined) return false;",
    tests: ["test/metamorphic.test.ts", "-t", "a JS run stopped past its limit runs native no more"],
  },
  {
    name: "native-again-past-the-deadline",
    breaks: "native is run again past the net's deadline, every try, as long as each run takes",
    file: "test/metamorphic.test.ts",
    find: "i < (hashed ? hashOrderTries : nativeTries) && Date.now() < by; i++",
    replace: "i < (hashed ? hashOrderTries : nativeTries); i++",
    tests: ["test/metamorphic.test.ts", "-t", "a JS run stopped past its limit runs native no more"],
  },
  {
    name: "net-deadline-unheeded",
    breaks: "a case past the net's deadline judges each rewrite left, each variant to its limit, till bun's timeout stops it unsaid (#2679)",
    file: "test/metamorphic.test.ts",
    find: "    if (Date.now() >= by) {\n      problems.push(`${name}: the net's deadline passed",
    replace: "    if (Date.now() >= Infinity) {\n      problems.push(`${name}: the net's deadline passed",
    tests: ["test/metamorphic.test.ts", "-t", "a case past the net's deadline judges no more of its rewrites"],
  },
  {
    name: "net-deadline-rewrites-left-unsaid",
    breaks: "a case past the net's deadline stops without saying which rewrites it left unjudged",
    file: "test/metamorphic.test.ts",
    find: "${rewrites.length - i} of its ${rewrites.length} rewrites unjudged: ${rewrites.slice(i).join(\", \")}",
    replace: "${rewrites.length - i} of its ${rewrites.length} rewrites unjudged",
    tests: ["test/metamorphic.test.ts", "-t", "a case past the net's deadline judges no more of its rewrites"],
  },
  {
    name: "stderr-start-alone",
    breaks: "a failure says the JS's stderr's first 300 characters alone, the first of a hundred caught panics, cut off before its place (#2679)",
    file: "test/metamorphic.test.ts",
    find: "const said = stderr.length <= 600 ? JSON.stringify(stderr) : `${JSON.stringify(stderr.slice(0, 200))} … ${JSON.stringify(stderr.slice(-400))}`;",
    replace: "const said = JSON.stringify(stderr.slice(0, 300));",
    tests: ["test/metamorphic.test.ts", "-t", "a failure says the JS's stderr's start, its end and its last panic"],
  },
  {
    name: "stderr-last-panic-unsaid",
    breaks: "a failure doesn't say the JS's last whole panic, where a run stopped past its limit was, its stderr's end cut in the panic it was writing",
    file: "test/metamorphic.test.ts",
    find: "${last === undefined ? \"\" : `\\n  its last panic: at ${last[1]}: ${JSON.stringify(last[2])}`}",
    replace: "",
    tests: ["test/metamorphic.test.ts", "-t", "a failure says the JS's stderr's start, its end and its last panic"],
  },
  {
    name: "metamorphic-reduces-on-the-host",
    breaks: "the metamorphic net keeps a wasm32 case's failing variant as one judged on the host, and it's reduced to its first `usize` line",
    file: "test/metamorphic.test.ts",
    find: "reduction: toReduce(found.program, build, edition, native) });\n",
    replace: 'reduction: toReduce(found.program, build, edition, "host") });\n',
    tests: ["test/metamorphic.test.ts", "-t", "a failure of a case run on wasm32 is kept to reduce saying its target"],
  },
];
