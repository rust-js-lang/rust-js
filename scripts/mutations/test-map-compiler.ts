// The test map's stand-in compiler, which counts each compile for the test
// it ran for (scripts/testMapCompiler.ts, ADR 1101).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "test-map-worker-counted-as-one",
    breaks:
      "the stand-in asked to be the worker runs the counting build's worker for every job of a test process, which counts them all as one compile, its file's, as it ends, ended unended with the process: every corpus case ran no compiler, `null`, and every compiler change ran all of them (#2683)",
    file: "scripts/testMapCompiler.ts",
    find: "process.exitCode = args.length === 1 && args[0] === \"--worker\" ? await worker() : await compile();\n",
    replace: "process.exitCode = args.length === 1 && args[0] === \"--worker\" && false ? await worker() : await compile();\n",
    tests: ["test/test-map-compiler.test.ts", "-t", "a case's compiles are its own"],
  },
  {
    name: "test-map-worker-job-its-files",
    breaks: "each job of the worker is counted apart, but as its test file's, never its case's, so each case of the corpus still ran no compiler (#2683)",
    file: "scripts/testMapCompiler.ts",
    find: "    const { code, answer } = await counted(unitOf(input), async (profile) => {\n",
    replace: "    const { code, answer } = await counted(unitOf(undefined), async (profile) => {\n",
    tests: ["test/test-map-compiler.test.ts", "-t", "a case's compiles are its own"],
  },
  {
    name: "test-map-worker-answered-before-counted",
    breaks: "a job is answered before its counts are kept, so a test process that ends at its last answer ends the stand-in with the job unended, its case run on every change (#2683)",
    file: "scripts/testMapCompiler.ts",
    find: "  const ran = await run(join(dir, \"raw\", `${id}-%p.profraw`));\n",
    replace: "  const ran = await run(join(dir, \"raw\", `${id}-%p.profraw`));\n  if ((ran as { answer?: string }).answer !== undefined) process.stdout.write((ran as { answer: string }).answer);\n  await Bun.sleep(200);\n",
    tests: ["test/test-map-compiler.test.ts", "-t", "a case's compiles are its own"],
  },
  {
    name: "test-map-worker-ended-unsaid",
    breaks: "the counting build's worker that ended without an answer leaves the stand-in waiting for the next job, where the harness, told its worker ended, compiles the job's builds apart (#2683)",
    file: "scripts/testMapCompiler.ts",
    find: "    if (answer === undefined) process.exit(code === 0 ? 1 : code);\n",
    replace: "    if (answer === undefined) continue;\n",
    tests: ["test/test-map-compiler.test.ts", "-t", "a case's compiles are its own"],
  },
];
