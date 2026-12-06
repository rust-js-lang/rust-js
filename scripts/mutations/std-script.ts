// Mutations of scripts/std.ts, std built and its sysroot linked, and which
// of std/'s files it writes (ADR 0093).
import type { Mutation } from "../mutations";

export const mutations: Mutation[] = [
  {
    name: "std-sysroot-linked-in-place",
    breaks: "std's sysroot is linked where it's read, not made whole beside it and moved in, so a run that finds it half linked reads it, or links into it as another does (`EEXIST`, #2459)",
    file: "scripts/std.ts",
    find: '  const making = mkdtempSync(join(dir, ".sysroot-"));\n',
    replace: "  const making = sysroot;\n",
    tests: ["test/std-sites.test.ts", "-t", "many runs at once"],
  },
  // Which of std/'s files are generated, the one rule (#2640).
  {
    name: "std-generated-catalogue-left-out",
    breaks: "std/'s generated files are its JS, maps, types and manifest alone, not its catalogue, which git then merges line by line into one no compiler wrote (#2640)",
    file: "scripts/std.ts",
    find: "export const stdGenerated = (file: string) => /^std\\/[^/]+\\.(?:js|js\\.map|d\\.ts|json)$/.test(file) && file !== \"std/package.json\";\n",
    replace: "export const stdGenerated = (file: string) => /^std\\/[^/]+\\.(?:js|js\\.map|d\\.ts)$/.test(file) || file === \"std/manifest.json\";\n",
    tests: ["test/push.test.ts", "-t", "std/'s generated files are what `bun run std` writes"],
  },
  {
    name: "std-unwritten-kept",
    breaks: "std/ made again keeps a generated file it no longer writes, a module std's crate dropped that a rebase's resolution as main's kept, which std-fresh then passes (#2640)",
    file: "scripts/std.ts",
    find: "  for (const file of stale) rmSync(join(std, basename(file)));\n",
    replace: "",
    tests: ["test/push.test.ts", "-t", "std/ made again holds what it writes alone"],
  },
  {
    name: "std-catalogue-unwritten",
    breaks: "what `bun run std` writes leaves out its catalogue, so std/ made again removes std/compiled-std.json, which every compile reads (#2640)",
    file: "scripts/std.ts",
    find: "\"manifest.json\", \"compiled-std.json\", ...manifest",
    replace: "\"manifest.json\", ...manifest",
    tests: ["test/push.test.ts", "-t", "std/ made again holds what it writes alone"],
  },
  // What std's bodies declare, no `Box` (#2750).
  {
    name: "boxes-declared-read-of-the-path",
    breaks: "a `Box` std's body declares is looked for in its path, not its signature, so a body that takes or gives one, as `Box::new` does, is never found, and a crate's `Box` held apart would cross to it unrefused (#2750)",
    file: "scripts/std.ts",
    find: "/\\bboxed::Box</.test(line.split(\"\\t\")[1] ?? \"\")",
    replace: "/\\bboxed::Box</.test(line.split(\"\\t\")[0] ?? \"\")",
    tests: ["test/compiled-std.test.ts", "-t", "no body std compiles declares a Box"],
  },
];
