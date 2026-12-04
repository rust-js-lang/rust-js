// A checked function Rust calls is split in two (#2403 step 2b(a), ADR
// 1193): its JS entry, `f`, checks what a JS caller gives it and calls its
// body, `f$`, which the crate's own Rust calls, and a consumer's through
// its library's contract, so Rust never pays for JS's checks. A function
// Rust gives as a value stays `f`, as JS may call it; one only JS calls
// stays one function; and TypeScript sees `f` alone.
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildReact, compiler, fixture, run, target } from "./support";

const js = ["--extern", `js=${join(target, "libjs.rmeta")}`, "-L", target];

const dep = `pub fn double(n: u32) -> u32 {
    n * 2
}

pub fn quadruple(n: u32) -> u32 {
    double(double(n))
}

// Only JS calls it in this crate, but a library's consumers may: split.
pub fn alone(n: u32) -> u32 {
    n + 1
}

pub fn as_value() -> fn(u32) -> u32 {
    double
}
`;

const app = `pub fn eight(n: u32) -> u32 {
    dep::double(dep::quadruple(n))
}

// A program's own function only JS calls: one function.
pub fn own(n: u32) -> u32 {
    n + 2
}

pub fn twice_own(n: u32) -> u32 {
    triple(n) + triple(n)
}

pub fn triple(n: u32) -> u32 {
    n * 3
}
`;

let dir: string;
let depJs: string;
let appJs: string;
let depDts: string;
let lib: Record<string, (...args: unknown[]) => unknown>;
let deps: Record<string, (...args: unknown[]) => unknown>;

beforeAll(buildReact, 600_000);

beforeAll(async () => {
  dir = fixture("boundary-split");
  mkdirSync(join(dir, "dep"), { recursive: true });
  mkdirSync(join(dir, "app"), { recursive: true });
  writeFileSync(join(dir, "dep.rs"), dep);
  run([compiler, "--declarations", join(dir, "dep.rs"), "-o", join(dir, "dep", "lib.js"), "--library", "--manifest", join(dir, "dep", "lib.manifest.json"),
    "--", "--crate-name", "dep", `--emit=metadata=${join(dir, "libdep.rmeta")}`, ...js]);
  writeFileSync(join(dir, "app.rs"), app);
  run([compiler, join(dir, "app.rs"), "-o", join(dir, "app", "lib.js"), "--dependency", join(dir, "dep", "lib.manifest.json"),
    "--", "--crate-name", "app", "--extern", `dep=${join(dir, "libdep.rmeta")}`, "-L", dir, ...js]);
  depJs = readFileSync(join(dir, "dep", "lib.js"), "utf8");
  appJs = readFileSync(join(dir, "app", "lib.js"), "utf8");
  depDts = readFileSync(join(dir, "dep", "lib.d.ts"), "utf8");
  deps = await import(join(dir, "dep", "lib.js"));
  lib = await import(join(dir, "app", "lib.js"));
}, 600_000);

const thrown = (call: () => unknown) => {
  try {
    call();
  } catch (error) {
    return `${(error as Error).name}: ${(error as Error).message}`;
  }
  return "nothing thrown";
};

test("a library's checked function is its entry, which checks, and its body, which Rust calls", () => {
  expect(depJs).toContain('export function double(n) {\n  $checkU32(n, "double(n)");\n  return double$(n);\n}');
  // Its body, past the checks its entry makes.
  expect(depJs).toContain("export function double$(n) {\n  return (n * 2) >>> 0;\n}");
  expect(depJs).toContain("return double$(double$(n));");
  expect(depJs).toContain("export function alone$(n) {");
  expect(deps.quadruple!(3)).toBe(12);
  expect(thrown(() => deps.double!(-1))).toBe("RangeError: rust-js: double(n): expected a u32, got -1");
});

test("a function Rust gives as a value is its entry, as JS may call it", () => {
  expect(depJs).toMatch(/export function asValue\(\) \{\n {2}return double;\n\}/);
  const given = deps.asValue!() as (n: unknown) => unknown;
  expect(thrown(() => given(-1))).toBe("RangeError: rust-js: double(n): expected a u32, got -1");
});

test("a consumer's direct call calls the body its library's contract names", () => {
  const manifest = JSON.parse(readFileSync(join(dir, "dep", "lib.manifest.json"), "utf8"));
  const double = manifest.library.items.find((item: { export: string }) => item.export === "double");
  expect(double.unchecked).toBe("double$");
  // Imported by its body's name, named as the module reads it.
  // Through the library's module, as `dep::double` names it, as its entry
  // is read (rd114).
  expect(appJs).toContain('import * as Dep from "../dep/lib.js";');
  expect(appJs).toContain("return Dep.double$(Dep.quadruple$(n));");
  expect(lib.eight!(2)).toBe(16);
});

// A library's split function imported by a `use` that renames it is its
// body under that name, `import { double$ as twice }`, as its entry's
// import would be: the port's `create_request as create_flight_request`
// lost its alias, `createRequest$ as createRequest$$1` beside the Fizz
// one. And one the `use` doesn't rename is its body named as its entry
// would be, so a local of the export's name is named as it was beside
// the entry, apart from the import, not the import apart from it.
test("a consumer's renaming use of a library's split function names its body's import as the use names it", async () => {
  const at = join(dir, "renamed");
  mkdirSync(join(at, "app"), { recursive: true });
  writeFileSync(
    join(at, "app.rs"),
    `use dep::{double as twice, quadruple};

fn double(n: u32) -> u32 {
    n + 100
}

pub fn mixed(n: u32) -> u32 {
    twice(n) + double(n) + quadruple(n)
}

pub fn shadowed(n: u32) -> u32 {
    let quadrupled = quadruple(n);
    let quadruple = quadrupled + 1;
    quadruple
}
`,
  );
  run([compiler, join(at, "app.rs"), "-o", join(at, "app", "lib.js"), "--dependency", join(dir, "dep", "lib.manifest.json"),
    "--", "--crate-name", "app", "--extern", `dep=${join(dir, "libdep.rmeta")}`, "-L", dir, ...js]);
  const renamed = readFileSync(join(at, "app", "lib.js"), "utf8");
  expect(renamed).toContain('import { double$ as twice, quadruple$ as quadruple } from "../../dep/lib.js";\n');
  expect(renamed).toContain("function double(n) {");
  expect(renamed).toContain("return (((twice(n) + double(n)) >>> 0) + quadruple(n)) >>> 0;");
  expect(renamed).toContain("const quadruple$1 = (quadrupled + 1) >>> 0;");
  const made = await import(join(at, "app", "lib.js"));
  expect(made.mixed(1)).toBe(2 + 101 + 4);
  expect(made.shadowed(1)).toBe(5);
});

test("a program's function only JS calls is one function; one Rust calls too is split, its body private", () => {
  expect(appJs).toMatch(/export function own\(n\) \{\n {2}\$checkU32\(n, "own\(n\)"\);\n {2}return/);
  expect(appJs).not.toContain("own$");
  expect(appJs).toContain("function triple$(n) {");
  expect(appJs).not.toContain("export function triple$");
  expect(appJs).toContain("triple$(n) + triple$(n)");
});

// A `--tested` program, `rust-js test`'s build of a crate's library for its
// integration tests, is the JS `rust-js build` makes (ADR 1076, #597): a
// function its own Rust calls is split, its body private, and its contract
// offers its consumers the entry alone (`Split::offered`). strsim's
// contract named `levenshtein$`, which its JS never exported, and its
// tests' module failed to load (#2672).
test("a tested program's split body is its own: its JS is rust-js build's, its contract offering the entry alone", () => {
  const at = fixture("boundary-split-tested");
  const source = join(at, "tested.rs");
  mkdirSync(join(at, "tested"), { recursive: true });
  mkdirSync(join(at, "built"), { recursive: true });
  writeFileSync(source, "pub fn triple(n: u32) -> u32 {\n    n * 3\n}\n\npub fn twice(n: u32) -> u32 {\n    triple(n) + triple(n)\n}\n");
  run([compiler, source, "-o", join(at, "tested", "lib.js"), "--tested", "--manifest", join(at, "tested", "lib.manifest.json"),
    "--", "--crate-name", "tested", ...js]);
  run([compiler, source, "-o", join(at, "built", "lib.js"), "--", "--crate-name", "tested", ...js]);
  const tested = readFileSync(join(at, "tested", "lib.js"), "utf8");
  expect(tested).toContain("function triple$(n) {");
  expect(tested).not.toContain("export function triple$");
  expect(tested).toBe(readFileSync(join(at, "built", "lib.js"), "utf8"));
  const manifest = JSON.parse(readFileSync(join(at, "tested", "lib.manifest.json"), "utf8"));
  const triple = manifest.library.items.find((item: { export: string }) => item.export === "triple");
  expect(triple).toBeDefined();
  expect(triple.unchecked).toBeUndefined();
});

test("TypeScript sees the entry alone", () => {
  expect(depDts).toContain("export function double(n: number): number;");
  expect(depDts).not.toContain("double$");
  expect(depDts).not.toContain("alone$");
});

// A split function's call is the body where Rust names it directly, even
// by a `use` that renames it, `close as close_flight`, which its import
// keeps: `import { close$ as closeFlight }`. Through another module that
// re-exports it, `plugins::read(..)`, it's that module's entry, as its
// file re-exports no body (rd137), so what Rust gives it is what Rust
// made, branded, which the entry's check takes (ADR 1196).
test("a split function's call through a renaming use is its body, and through a re-exporting module its entry", async () => {
  const at = fixture("boundary-split-paths");
  const files: Record<string, string> = {
    "lib.rs": `pub mod client;
pub mod markup;
pub mod plugins;
pub mod shared;

pub use client::close;
pub use shared::read;

pub fn run(n: u32) -> u32 {
    plugins::read(&shared::Token(n)) + markup::render(n)
}
`,
    "client.rs": "pub fn close(n: u32) -> u32 {\n    n + 1\n}\n",
    "markup.rs": "use crate::client::close as close_flight;\n\npub fn render(n: u32) -> u32 {\n    close_flight(n) * 10\n}\n",
    "plugins.rs": "pub use crate::shared::read;\n",
    "shared.rs": "pub struct Token(pub(crate) u32);\n\npub fn read(token: &Token) -> u32 {\n    token.0 + 1\n}\n",
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(join(at, file), text);
  run([compiler, join(at, "lib.rs"), "-o", join(at, "lib.js"), "--", "--crate-type=lib", "--edition=2024"]);
  const markup = readFileSync(join(at, "markup.js"), "utf8");
  expect(markup).toContain('import { close$ as closeFlight } from "./client.js";\n');
  expect(markup).toContain("return (closeFlight(n) * 10) >>> 0;");
  const root = readFileSync(join(at, "lib.js"), "utf8");
  expect(root).toContain('import * as Plugins from "./plugins.js";\n');
  expect(root).toMatch(/Plugins\.read\(\$brand\("lib#[0-9a-f]+::shared::Token", \[n\]\)\)/);
  const made = await import(join(at, "lib.js"));
  expect(made.run(2)).toBe(3 + 30);
  expect(thrown(() => made.read([2]))).toBe("TypeError: rust-js: read(token): expected a Token Rust made, got an array");
});

// A temporary named after the call that made it, `find` of `find(meta)`
// (ADR 0569), isn't named for a split function's entry whose body it holds,
// one its module imports as one of its own: React's ReactFiberRootScheduler
// read `const lanesToEventPriority = lanesToEventPriority$(nextLanes)`,
// taking the word the import's entry is named, where it read `const value`
// before the split.
test("a temporary of an imported split function's body isn't named for its entry", async () => {
  const at = fixture("boundary-split-temporary");
  writeFileSync(
    join(at, "lib.rs"),
    `pub mod lanes {
    pub fn find_pair(text: &str) -> Option<(usize, usize)> {
        let at = text.find(':')?;
        Some((at, text.len() - at - 1))
    }
}

pub mod scheduler {
    use crate::lanes::find_pair;

    pub fn second(text: &str) -> usize {
        let Some((_, rest)) = find_pair(text) else {
            return 0;
        };
        rest * 10
    }
}

pub use lanes::find_pair;
pub use scheduler::second;
`,
  );
  run([compiler, join(at, "lib.rs"), "-o", join(at, "lib.js"), "--", "--crate-type=lib", "--edition=2024"]);
  const scheduler = readFileSync(join(at, "scheduler.js"), "utf8");
  expect(scheduler).toContain('import { findPair$ as findPair } from "./lanes.js";\n');
  expect(scheduler).toContain("  const value = findPair(text);\n");
  const made = await import(join(at, "lib.js"));
  expect([made.second("ab:cde"), made.second("none")]).toEqual([30, 0]);
});


// A checker rust-js adds, a `const` placed nowhere in the Rust, never moves
// the module's own declarations past a `use`: React's
// ReactFizzConfigDOMLegacy declares `createRenderState` and its
// `doctypeChunk` before its `pub use ..::{..}`, whose `export {..} from` was
// printed before the first statement placed nowhere, the checker of what
// `createRenderState` takes, so both were after it. Each re-export is after
// the last statement written before it; one placed nowhere is beside the
// one before it (ADR 1063, amended), every module's.
test("a checker placed nowhere moves no declaration of the module's past its re-export", () => {
  const dir = fixture("boundary-checker-placed");
  writeFileSync(join(dir, "lib.rs"), `mod other {
    pub struct Resumable {
        pub id: u32,
    }

    pub fn chunk(text: &str) -> String {
        text.to_string()
    }

    pub fn twice(n: u32) -> u32 {
        n * 2
    }
}

use other::Resumable;

pub const PRIMARY: bool = false;

pub fn create(resumable: &Resumable, markup: bool) -> u32 {
    if markup { resumable.id } else { 0 }
}

thread_local! {
    // The chunk, empty on purpose.
    pub static CHUNK: String = other::chunk("");
}

pub use other::twice;

pub fn later(n: u32) -> u32 {
    n + create(&Resumable { id: 1 }, true) + CHUNK.with(|c| c.len() as u32)
}
`);
  run([compiler, join(dir, "lib.rs"), "-o", join(dir, "lib.js"), "--", "--crate-type=lib", "--crate-name=placed", "--edition=2024"]);
  const js = readFileSync(join(dir, "lib.js"), "utf8");
  const order = ["export const PRIMARY", "const checkResumable", "export function create(", "function create$(", "// The chunk, empty on purpose.\nexport const CHUNK", 'export { twice } from "./other.js";', "export function later("]
    .map((written) => js.indexOf(written));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
