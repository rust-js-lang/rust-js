// Architectural dependencies are executable rules, not only a diagram.
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { root } from "./support";
import { underLoad } from "../scripts/timing";
import { type CompilerCrate, compilerCrates, compilerRustFiles, crateOf, modulePath } from "../scripts/compiler-crates";

const read = (path: string) => readFileSync(join(root, path), "utf8");
// In name order, as macOS lists them and Linux, CI's, doesn't: a test that
// names the files it finds names them in one order everywhere.
// A directory's source files: none of an install's or a build's, which no
// checkout tracks, `examples/pilot/node_modules/`'s copies of the binding
// crates a local install had left (#1174).
const files = (directory: string): string[] => readdirSync(join(root, directory), { withFileTypes: true })
  .filter(entry => !(entry.isDirectory() && (entry.name === "node_modules" || entry.name === "target")))
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  .flatMap(entry => entry.isDirectory() ? files(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]);

// Every source module is in a layer, so a module added later is checked
// by the rules of its layer, not left out of a list (found in review).
//
//   driver ──► front end (rustc) ──► owned output ──► printing (oxc, TypeScript)
const layers = {
  driver: ["src/main.rs", "src/command.rs", "src/cargo.rs", "src/clippy.rs", "src/std_sysroot.rs", "src/source_format.rs", "src/source_format/",
    "src/phase_times.rs", "src/worker.rs"],
  front: ["crates/rust-js-lower/src/", "crates/rust-js-mir/src/", "src/pipeline.rs", "src/pipeline/", "crates/rust-js-jsx/src/"],
  owned: ["crates/rust-js-program/src/", "crates/rust-js-emit/src/output.rs", "crates/rust-js-emit/src/output/", "crates/rust-js-emit/src/publish.rs",
    "crates/rust-js-emit/src/hooks.rs"],
  printing: ["crates/rust-js-emit/src/lib.rs", "crates/rust-js-emit/src/to_oxc.rs", "crates/rust-js-emit/src/to_oxc/", "crates/rust-js-emit/src/format.rs", "crates/rust-js-emit/src/format/", "crates/rust-js-emit/src/typescript.rs", "crates/rust-js-emit/src/prettier.rs", "crates/rust-js-emit/src/node_session.rs"],
};
const layerOf = (file: string) =>
  Object.entries(layers).find(([, paths]) => paths.some(p => p.endsWith("/") ? file.startsWith(p) : file === p))?.[0];
const sources = compilerRustFiles();

test("every source module is in a layer", () => {
  expect(sources.filter(file => !layerOf(file))).toEqual([]);
  expect(sources.length).toBeGreaterThan(40);
});

// The layers each layer's modules may use, crate-wide: a module of the
// crate is its layer's, `crate::js` owned output's. Found in review: the
// checks below forbid chosen APIs, so an owned module using lowering
// broke none. Printing's own modules are named where an owned one starts
// it: `output.rs` prints each module it plans, its JS by oxc and its
// declarations by TypeScript (ADR 0207), and has the app's Prettier lay
// them out, the map moved to its layout (ADR 0381); `hooks.rs` formats
// what a hook returns.
const allowed: Record<string, string[]> = {
  driver: ["driver", "front", "owned", "printing"],
  front: ["front", "owned"],
  owned: ["owned"],
  printing: ["printing", "owned"],
};
const orchestration: Record<string, string[]> = {
  "crates/rust-js-emit/src/output.rs": ["crates/rust-js-emit/src/to_oxc.rs", "crates/rust-js-emit/src/typescript.rs", "crates/rust-js-emit/src/prettier.rs", "crates/rust-js-emit/src/format.rs"],
  "crates/rust-js-emit/src/output/local_js.rs": ["crates/rust-js-emit/src/to_oxc.rs"],
  "crates/rust-js-emit/src/hooks.rs": ["crates/rust-js-emit/src/format.rs"],
};
// A top-level module of `crate`'s, as the file it is: `crates/rust-js-program/src/js.rs`, or a
// folder's, `crates/rust-js-lower/src/`.
// A name of no module is an item of the crate's root, its `main.rs`'s or
// `lib.rs`'s: the driver's `finish_build`, which its worker calls (#2301).
// The lowering's two crates are a module each, its root, as `lower` was one
// before #2299's cut: what's inside each is the lowering's own; and JSX's,
// as `jsx_syntax` was (#2294).
const wholeCrates = new Set(["rust-js-lower", "rust-js-mir", "rust-js-jsx"]);
const moduleFile = (crate: CompilerCrate, name: string) =>
  wholeCrates.has(crate.package)
    ? crate.rootFile
    : sources.includes(`${crate.src}/${name}.rs`)
    ? `${crate.src}/${name}.rs`
    : sources.some(path => path.startsWith(`${crate.src}/${name}/`))
      ? `${crate.src}/${name}/`
      : crate.rootFile;
// The first names after a path's base: `x` of `x::y`, or each of a
// group's, `{js::{self, Expr}, program}`'s `js` and `program`.
const firstNames = (rest: string): string[] => {
  if (!rest.startsWith("{")) return [rest.match(/^[a-z_]\w*/)?.[0]].filter((n): n is string => !!n);
  const items: string[] = [];
  let depth = 0, item = "";
  for (const c of rest) {
    if (c === "{" && depth++ === 0) continue;
    if (c === "}" && --depth === 0) break;
    if (c === "," && depth === 1) {
      items.push(item);
      item = "";
      continue;
    }
    item += c;
  }
  items.push(item);
  return items.map(item => item.trim().match(/^[a-z_]\w*/)?.[0]).filter((n): n is string => !!n && n !== "self");
};
// What a file names when it takes the crate's root whole, `use crate::*;`
// or `use crate as root;`: every module, then, by a name the paths below
// can't follow (found in review). Only the driver may.
const WHOLE = "the crate's root, whole";
// The crate's top-level modules a file names, as the files they are: by
// `crate::`, or by `super::` up to the crate's root, `super::lower` in a
// top-level file, each `super` first leaving an inline `mod tests { .. }`;
// or `WHOLE`; and another crate's of the compiler's, by its name,
// `rust_js_program::js` (ADR 1181). Not in a comment, a string or a `char`.
const usedModules = (file: string, text: string): string[] => {
  const code = text
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)'/g, "' '")
    .replace(/\/\/.*$/gm, "");
  const own = modulePath(file);
  const crate = crateOf(file)!;
  const names = new Set<string>();
  const inline: number[] = [];
  let depth = 0;
  for (const m of code.matchAll(/\bmod\s+\w+\s*\{|\{|\}|\b(crate|super)((?:::super)*)(::|\s+as\b)/g)) {
    if (m[0].startsWith("mod")) inline.push(depth++);
    else if (m[0] === "{") depth++;
    else if (m[0] === "}") {
      if (inline.at(-1) === --depth) inline.pop();
    } else {
      // How far up the file's own module it climbs: `crate` to the root.
      const supers = 1 + (m[2].match(/super/g)?.length ?? 0) - inline.length;
      const up = m[1] === "crate" ? own.length : Math.max(supers, 0);
      const base = own.slice(0, own.length - up);
      const rest = code.slice(m.index! + m[0].length);
      // The root, whole: aliased, globbed, or `self` of a group of it.
      const group = rest.startsWith("{") ? rest.slice(1, rest.indexOf("}")) : "";
      const whole = m[3] !== "::" || rest.startsWith("*") || /(^|,)\s*(\*|self\b)/.test(group);
      if (base.length === 0 && whole) names.add(WHOLE);
      for (const name of base.length > 0 ? [base[0]] : firstNames(rest)) names.add(name);
    }
  }
  // Its own module's items are no other module's; a lowering crate's are its own.
  names.delete(own[0]);
  if (wholeCrates.has(crate.package)) names.clear();
  const used = [...names].map(name => (name === WHOLE ? name : moduleFile(crate, name)));
  // Another crate of the compiler's by its name, never the binary from a
  // workspace crate, which none depends on: `rust_js::` there is a tool
  // attribute's, `#[rust_js::nullable]`.
  for (const other of compilerCrates().filter(other => other !== crate && (crate.dir === "" || other.dir !== ""))) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w:])${other.name}::`, "g"))) {
      used.push(...firstNames(code.slice(m.index! + m[0].length)).map(name => moduleFile(other, name)));
    }
  }
  return [...new Set(used)].sort();
};
// The checker finds a module however a file names it (found in review:
// `super::lower` in a top-level file was missed).
test("the layer check finds a module however a file names it", () => {
  const cases: [string, string, string[]][] = [
    ["src/cargo.rs", "use rust_js_lower::analysis::Body;", ["crates/rust-js-lower/src/lib.rs"]],
    ["src/cargo.rs", "use super::pipeline::Body;", ["src/pipeline.rs"]],
    ["src/cargo.rs", "use crate::{pipeline::{self, Body}, command, source_format};", ["src/command.rs", "src/pipeline.rs", "src/source_format.rs"]],
    ["src/pipeline/settle.rs", "use super::super::command::Plan;", ["src/command.rs"]],
    ["src/pipeline/settle.rs", "use super::driver::start_session;", []],
    ["src/command.rs", 'mod tests {\n    use super::*;\n    fn f() { let s = "{"; let c = \'}\'; }\n}\nuse super::pipeline::Body;', ["src/pipeline.rs"]],
    ["src/cargo.rs", '// crate::pipeline, in a comment\nfn f() { let s = "super::pipeline"; }', []],
    ["src/main.rs", "use crate::cargo; mod tests { use super::pipeline; }", ["src/cargo.rs", "src/pipeline.rs"]],
    ["src/cargo.rs", "use crate::*;\nfn sneak(_: pipeline::Body) {}", [WHOLE]],
    ["src/cargo.rs", "use super::*;", [WHOLE]],
    ["src/cargo.rs", "use crate as root;\nfn sneak(_: root::pipeline::Body) {}", [WHOLE]],
    ["src/cargo.rs", "use crate::{self as root, command};", ["src/command.rs", WHOLE]],
    ["src/command.rs", "mod tests {\n    use super::*;\n}", []],
    // A lowering crate's own paths are its own (#2299).
    ["crates/rust-js-lower/src/drops/types.rs", "use super::super::traits::Route;", []],
    ["crates/rust-js-lower/src/drops/types.rs", "use super::*;", []],
    ["crates/rust-js-lower/src/drops/types.rs", "use rust_js_program::{collections::IndexMap, lines};", ["crates/rust-js-program/src/collections.rs", "crates/rust-js-program/src/lines.rs"]],
    ["crates/rust-js-mir/src/drops.rs", "use rust_js_lower::drops::Drops;", ["crates/rust-js-lower/src/lib.rs"]],
    ["crates/rust-js-program/src/decisions.rs", "use crate::collections::IndexMap;", ["crates/rust-js-program/src/collections.rs"]],
    ["src/worker.rs", "use crate::{finish_build, pipeline, command};", ["src/command.rs", "src/main.rs", "src/pipeline.rs"]],
  ];
  for (const [file, text, expected] of cases) expect(usedModules(file, text), text).toEqual(expected);
});
test("each module uses only the layers its layer may", () => {
  const strays: string[] = [];
  for (const file of sources) {
    const layer = layerOf(file)!;
    for (const used of usedModules(file, read(file))) {
      if (used === WHOLE) {
        if (layer !== "driver") strays.push(`${file} takes ${WHOLE}: name each module it uses`);
        continue;
      }
      const usedLayer = layerOf(used.endsWith("/") ? `${used}mod.rs` : used) ?? layerOf(used.replace(/\/$/, ".rs"));
      if (!usedLayer) strays.push(`${file} uses ${used}, which is in no layer`);
      else if (!allowed[layer].includes(usedLayer) && !orchestration[file]?.includes(used)) {
        strays.push(`${file} (${layer}) uses ${used} (${usedLayer})`);
      }
    }
  }
  expect(strays).toEqual([]);
});

// No modules use each other in a cycle, within a layer too: each is
// understood by what it uses (found in review: hooks and libraries asked
// artifact planning, which runs hooks and writes libraries' manifests, for
// its path and fingerprint helpers). Within the front end, `lower/`'s
// modules are one: they're its parts. A type used without its module's
// path, as a field's, isn't seen here.
test("modules don't use each other in a cycle", () => {
  const key = (file: string) => {
    const [name] = modulePath(file);
    return name ? moduleFile(crateOf(file)!, name) : file;
  };
  const edges = new Map<string, Set<string>>();
  for (const file of sources) {
    const from = key(file);
    const to = edges.get(from) ?? new Set<string>();
    for (const used of usedModules(file, read(file))) if (used !== from) to.add(used);
    edges.set(from, to);
  }
  const cycles: string[] = [];
  const state = new Map<string, "open" | "done">();
  const visit = (node: string, path: string[]) => {
    if (state.get(node) === "done") return;
    if (state.get(node) === "open") {
      cycles.push([...path.slice(path.indexOf(node)), node].join(" -> "));
      return;
    }
    state.set(node, "open");
    for (const next of edges.get(node) ?? []) visit(next, [...path, node]);
    state.set(node, "done");
  };
  for (const node of edges.keys()) visit(node, []);
  expect(cycles).toEqual([]);
});

// Any mention of a rustc crate, `use rustc_middle as m;` too, whose
// paths, `m::ty`, name no `rustc_` (found in the third architecture audit).
// The front end runs before linking, preparation and publication: of the
// owned output it uses the tree, names, the program, libraries and the
// reachability graph, never a later phase (the second review: tidy called
// preparation's `constants`, and MIR's lowering its `unsuffixed_params`).
test("the front end uses no phase after it", () => {
  // Owned output's and printing's phases, by their crates' paths; `crate::`
  // reaches none of them from the front end now, and `rust_js_mir::hooks`
  // is MIR's lowering's own (#2299).
  const later = /\b(?:rust_js_program|rust_js_emit)::(prepare|link|output|publish|manifest|settings|hooks|paths)\b|\bcrate::(prepare|link|output|publish|manifest|settings|paths)\b/;
  const strays = [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline"), ...files("crates/rust-js-jsx/src")]
    .filter(file => later.test(read(file)));
  expect(strays).toEqual([]);
});

test("owned compiler output and downstream phases do not depend on rustc", () => {
  // But rustc-hash, a crate of its own that rustc's crates use too, the
  // hasher of the compiler's maps (ADR 1098).
  for (const file of sources.filter(file => layerOf(file) === "owned" || layerOf(file) === "printing")) {
    expect(read(file), file).not.toMatch(/\brustc_(?!hash::)\w+/);
  }
});

// What a module imports of the package is found in its tree before it's
// printed (ADR 0103), not in the printed text, where a string can spell a
// helper's name (found in review).
test("runtime imports are chosen before printing", () => {
  // The printer is given them, chosen where the module is prepared.
  expect(read("crates/rust-js-emit/src/to_oxc.rs")).not.toMatch(/imported_helpers|read_vars|read_helpers/);
  expect(read("crates/rust-js-emit/src/output.rs")).toContain("imported_helpers(helper_sources, &js_module.read_helpers())");
  expect(read("crates/rust-js-program/src/runtime.rs")).not.toMatch(/fn imported_helpers\([^)]*code: &str/);
});

// Each runtime helper is one lowering asks for, or another helper needs: a
// helper nothing asks for is JS the package ships for nothing (the third
// architecture audit: `$sliceEnd`'s, since THIR's lowering went).
test("each runtime helper is asked for, or needed by another", () => {
  const runtime = read("crates/rust-js-program/src/runtime.rs");
  const list = runtime.slice(runtime.indexOf("helpers! {"), runtime.indexOf("}", runtime.indexOf("helpers! {")));
  const helpers = [...list.matchAll(/^\s+([A-Z]\w*),/gm)].map(m => m[1]);
  expect(helpers.length).toBeGreaterThan(200);
  // Asked for by being written, by a name it exports (ADR 0103), or read
  // by another helper's JS.
  const files = new Map([...runtime.matchAll(/Helper::(\w+) => include_str!\("runtime\/([\w.]+)"\)/g)].map(m => [m[1], m[2]]));
  const source = (helper: string) => read(`crates/rust-js-program/src/runtime/${files.get(helper)}`);
  const declared = (helper: string) => [...source(helper).matchAll(/^(?:async function\*? |function\*? |class |const |let )(\$\w+)/gm)].map(m => m[1]);
  const writing = sources.filter(file => file !== "crates/rust-js-program/src/runtime.rs").map(read).join("\n");
  const readBy = (helper: string, name: string) => helpers.some(other => other !== helper && new RegExp(`(?<![\\w.$"'])\\$${name.slice(1)}\\b(?!\\s*:)`).test(source(other)));
  const unasked = helpers.filter(name => !declared(name).some(own => writing.includes(`"${own}"`) || readBy(name, own)));
  expect(unasked).toEqual([]);
  // It reads every source and each helper's JS, 1 s alone: past 5 s beside check:fast's other jobs.
}, underLoad(30_000));

// A helper is written as the runtime's, `Expr::helper("$cmp")`, which
// checks the runtime has it and is asked for by being written (ADR 0103),
// not as a variable of its name, `Expr::var("$cmp")`, which checks nothing.
test("a helper is written as the runtime's", () => {
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")]) {
    expect(read(file), file).not.toMatch(/Expr::var\((?:if [^{\n]*\{ )?"\$/);
  }
});

// A `$` name the compiler writes is one the runtime declares: a helper it
// asks for, compares against, `callee.helper_name() == Some("$iter")`, or
// spells, so a misspelled one is found here and not by a comparison that
// never matches (the second architecture review). Each other `$` name is
// listed with what it is, spelled once.
test("each `$` name the compiler writes is the runtime's", () => {
  const runtime = files("crates/rust-js-program/src/runtime").filter(file => file.endsWith(".js")).map(read).join("\n");
  const declared = new Set([...runtime.matchAll(/^(?:export )?(?:async function\*? |function\*? |class |const |let )(\$\w+)/gm)].map(m => m[1]));
  const others = new Map([
    ["$someNone", "crates/rust-js-lower/src/std_types/option.rs"], // a `Some` of `None`'s box's field (ADR 0051)
    ["$drop", "crates/rust-js-program/src/js.rs"], // a `dyn`'s dictionary's destructor
    ["$steps", "crates/rust-js-mir/src/rvalues/aggregate.rs"], // a compiled std iterator's `next` and `size_hint`, `$stdIterator`'s, its clone's too (ADR 0561)
    ["$knows", "crates/rust-js-mir/src/rvalues/aggregate.rs"], // what a use gave a compiled std iterator, `$knowing`'s, its clone's too (ADR 0561, #1976)
    ["$tested", "crates/rust-js-program/src/prepare.rs"], // a variable marked as a test reads it, never printed
    ["$subject", "crates/rust-js-mir/src/hints.rs"], // what a variant's test is of, as a `switch`'s constant has it, never printed (ADR 0668)
    ["$circleShape", "crates/rust-js-program/src/names.rs"], // a dictionary's cache, in a unit test
  ]);
  const unknown: string[] = [];
  for (const file of sources.filter(file => file !== "crates/rust-js-program/src/runtime.rs")) {
    for (const [, name] of read(file).matchAll(/"(\$[a-zA-Z]\w*)"/g)) {
      if (!declared.has(name) && others.get(name) !== file) unknown.push(`${file}: ${name}`);
    }
  }
  expect(unknown).toEqual([]);
});

// Printing lays out what it's given: what a helper means, the same place
// `$index(v, i)` names, or a statement's readable form, `s += t`, is
// decided before it (the third architecture audit: the printer decided
// both).
test("printing names no runtime helper", () => {
  for (const file of sources.filter(file => layerOf(file) === "printing")) {
    expect(read(file), file).not.toMatch(/"\$[a-zA-Z]/);
  }
});

test("oxc APIs stay behind the printing and formatting adapters", () => {
  for (const file of sources.filter(file => layerOf(file) !== "printing")) {
    expect(read(file), file).not.toMatch(/\boxc_\w+/);
  }
});

// What a CSS Module exports is one function's, `exported_keys`, so another
// parser can stand behind it (ADR 1133).
test("Lightning CSS stays behind the one function that lists a CSS Module's keys", () => {
  expect(sources.filter(file => /\blightningcss::/.test(read(file)))).toEqual(["crates/rust-js-program/src/css_modules.rs"]);
});

// Files are written by the publisher, and by the driver, which stages a
// build and writes a report it's asked for, and keeps the `core` std's
// bodies are lowered of (`std_sysroot.rs`, #424): no other module, by any of
// std's ways to (found in the third architecture audit: the rule was of
// lowering and artifact planning alone, and of four of the ways). And a
// unit test's bless, `BLESS=1 cargo test contract_table`, which writes the
// table of the library contract's page it holds the page to: the
// compiler's tests', no build of it (crates/rust-js-program/src/library/scopes.rs, `cfg(test)`).
test("only the publisher and the driver write files", () => {
  const writes = /\bfs::(?:write|rename|remove_\w+|create_dir\w*|copy|hard_link)\b|\bFile::(?:create|options)\b|\bOpenOptions\b/;
  // And `rust-js fmt`, which writes the Rust it formats (ADR 1166); and
  // the unit tests that bless a table made of an owner, `BLESS=1 cargo
  // test`: the library contract's and the in-place forms' (ADR 1176).
  // And the worker, which redirects a build's output to its files (#2301).
  const writers = ["crates/rust-js-emit/src/publish.rs", "src/main.rs", "src/worker.rs", "src/std_sysroot.rs", "crates/rust-js-program/src/library/scopes.rs", "src/source_format.rs", "crates/rust-js-lower/src/iterators/in_place_forms.rs"];
  // Its code alone: a lowering of std's files names them in its comments
  // and in the paths it recognizes, `"std::fs::write"` (#1156).
  const code = (file: string) => read(file).replace(/\/\/.*$/gm, "").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  expect(sources.filter(file => !writers.includes(file) && writes.test(code(file)))).toEqual([]);
  for (const file of writers) expect(read(file), file).toMatch(writes);
});

test("library recognition cannot access function emission state", () => {
  for (const file of ["crates/rust-js-lower/src/recognition.rs", ...files("crates/rust-js-lower/src/recognition")]) {
    expect(read(file), file).not.toMatch(/\b(?:FnCx|ExprId|Stmt)\b|\bRefCell\s*<|crate::js|runtime::/);
    // HIR visitors accumulate local query results; classification methods
    // must not mutate their shared recognition context.
    expect(read(file), file).not.toMatch(/\bfn\s+(?!visit_)\w+\s*\([^)]*&mut\s+self/);
  }
  expect(read("crates/rust-js-lower/src/recognition.rs")).toContain("pub struct Recognition");
});

// Which of a body's string offsets are places in JS's units is a question
// of its MIR (ADR 0642): it reads the body and answers, and writes no JS.
test("a body's string offsets are found without emitting", () => {
  const source = read("crates/rust-js-mir/src/offsets.rs");
  expect(source).not.toMatch(/crate::js|\bjs::|\bExpr\b|\bStmt\b|runtime::|\bState\b/);
  // It reads the function's context, and changes only what it finds.
  const asked = source.split(/\nimpl/).filter((block) => /^<'mcx, 'a, 'tcx> MirCx</.test(block)).map((block) => block.split("\n}\n")[0]);
  expect(asked.length).toBeGreaterThan(0);
  for (const block of asked) expect(block).not.toMatch(/&mut\s+self/);
});

test("body queries cannot access emission state", () => {
  const source = ["crates/rust-js-lower/src/body_queries.rs", "crates/rust-js-lower/src/body_queries/in_place.rs"].map(read).join("\n");
  expect(source).not.toMatch(/\b(?:FnCx|Dependencies|Evaluation)\b|\bRefCell\s*<|crate::js|runtime::/);
  expect(source).not.toMatch(/\bfn\s+\w+\s*\([^)]*&mut\s+self/);
});

// What a body does with its values that have destructors is found before
// it's lowered (ADR 0098): the walk reads the function's context, and
// neither writes JS nor changes what lowering keeps.
test("the destructors' facts are found without emitting", () => {
  // Both walks are given a `DropQuery`: types, the crate's facts, which
  // type parameters have drops and the bounds of the dictionaries given,
  // not the function being lowered (found in review: they were given all
  // of `FnCx`, and one built JS to ask whether a dictionary was given).
  for (const file of ["crates/rust-js-lower/src/drops/facts.rs", "crates/rust-js-lower/src/drops/types.rs"]) {
    expect(read(file), file).not.toMatch(/crate::js|runtime::|\bFnCx\b|\bdrop_state\b|\bevidence_for\b|\bitem_drop\(|\bdrop_function\b/);
  }
  // A JS `Expr` too: the facts' `Expr` is the THIR's.
  expect(read("crates/rust-js-lower/src/drops/types.rs")).not.toMatch(/\bExpr\b/);
});

// Tidying a body lowered from its MIR (ADR 0364) rewrites JS as JS, from
// what lowering's `Hints` say of it: it asks neither rustc nor the function
// being lowered, so it's understood from the JS alone (the third
// architecture audit).
test("tidying asks neither rustc nor the function being lowered", () => {
  for (const file of ["crates/rust-js-mir/src/tidy.rs", ...files("crates/rust-js-mir/src/tidy")]) {
    expect(read(file), file).not.toMatch(/\brustc_\w+|\bTyCtxt\b|\btcx\b|\bFnCx\b|\bDefId\b/);
  }
});

// A tree's walks are written once, `js/walk.rs`, and made twice: to read it,
// `each_list` and `each_expr`, and to change it, `statement_lists` and
// `each_expr_mut`. What only reads a tree walks it as it is: twenty
// analyses copied a tree to walk it with the walk that changes one.
test("what reads a tree walks it without copying it", () => {
  const copying = /(?:statement_lists|each_expr_mut)\(&mut (?:vec!\[)?[\w.\[\]]+\.(?:clone|to_vec)\(\)/;
  const offenders = compilerRustFiles().filter((file) => file.endsWith(".rs") && copying.test(read(file)));
  expect(offenders).toEqual([]);
});

// Tidy's passes are one list, `stages::STAGES`, in stages that each say what
// they leave a body with (ADR 0659): `tidy` runs the list and checks it, and
// calls no pass itself, so the order, and why, are read in one place. A pass
// is a `fn`, which captures nothing: what it reads of the body, it works out
// as the body is when it runs, never a fact an earlier pass left.
test("tidy runs its passes from one list", () => {
  const tidy = read("crates/rust-js-mir/src/tidy.rs");
  const body = tidy.slice(tidy.indexOf("pub(super) fn tidy("), tidy.indexOf("\n}\n", tidy.indexOf("pub(super) fn tidy(")));
  expect(body).toContain("stages::STAGES");
  expect(body).not.toMatch(/statement_lists|bottom_up|each_expr_mut|declarations\(/);
  expect(read("crates/rust-js-mir/src/tidy/stages.rs")).toContain("pub(super) run: fn(&mut Vec<Stmt>, &Hints),");
});

// A JS form rust-js writes for one concept is written by the module that
// owns it, which the rest ask: a generic iterator as a JS iterator, a
// stepped one's `$iter`, and the box of a `Some` that looks like `None`.
// Each was written in two to five modules (the second architecture audit).
//
// Whether a value is a JS iterator or an array is iterators.rs's question,
// `is_js_iterator`, asked of the JS lowering from MIR makes (ADR 0364): it,
// `Iterator.from`, and a range's `$iterator`, written and taken apart, were
// in mir/iter.rs and tidy.rs too (the third architecture audit).
const idioms: [string, RegExp, string[]][] = [
  ["Iterator.from", /Expr::var\("Iterator"\),\s*"from"|\.is\("Iterator"\)/, ["crates/rust-js-lower/src/iterators.rs", "crates/rust-js-lower/src/iterators/eager.rs", "crates/rust-js-lower/src/iterators/in_place.rs", "crates/rust-js-lower/src/iterators/stepping.rs"]],
  ["$iterator", /"\$iterator"|Helper::Iterator\b/, ["crates/rust-js-lower/src/iterators.rs", "crates/rust-js-lower/src/iterators/in_place.rs", "crates/rust-js-lower/src/iterators/value.rs"]],
  ["$iter", /"\$iter"|Helper::Iter\b/, ["crates/rust-js-lower/src/iterators.rs", "crates/rust-js-lower/src/iterators/in_place.rs"]],
  ["$lent", /"\$lent"|Helper::Lent\b/, ["crates/rust-js-lower/src/iterators/in_place.rs", "crates/rust-js-lower/src/iterators/value.rs"]],
  ["$someNone", /\$someNone/, ["crates/rust-js-lower/src/std_types/option.rs"]],
  // What a box, a cell or a handle holds, and a `dyn` pair's dictionary
  // (ADRs 0099, 0049): the JS tree's names of the fields, `js::HELD` and
  // `js::DICTIONARY`, wherever they're written or read.
  ["the held `value` field", /Expr::member\([^;]*?,\s*"value"\)|Field\("value"\.into\(\)|== "value"|HELD: &str = "value"/, ["crates/rust-js-program/src/js.rs"]],
  ["the dictionary's `impl` field", /"impl"/, ["crates/rust-js-program/src/js.rs"]],
  // A std type's helpers, read and written where the type is lowered: a
  // pass of tidy's over them is the type's module's (the second review).
  ["a map's entry", /"\$orInsert"|"\$mutGet"/, ["crates/rust-js-lower/src/std_types/map.rs", "crates/rust-js-lower/src/std_types/map_entries.rs", "crates/rust-js-mir/src/entries.rs", "crates/rust-js-lower/src/mut_refs.rs"]],
  ["a range made as stepped", /"\$lazyRange"/, ["crates/rust-js-lower/src/std_types/range.rs"]],
  ["a cell's borrow", /"\$borrow(Mut)?"|"\$unborrow"/, ["crates/rust-js-lower/src/std_types/cell.rs", "crates/rust-js-lower/src/std_impls.rs", "crates/rust-js-lower/src/std_impls/clones.rs", "crates/rust-js-lower/src/drops/parts.rs"]],
  // A variant without fields as a body writes it, a numbered enum's by its
  // module's `const` (ADR 0722, amended), is `FnCx::unit_variant`'s: its
  // value, `bindings::unit_variant`, asked there alone, as a body's would
  // be the number where the name is written.
  ["a variant without fields as its value", /bindings::unit_variant\(/, ["crates/rust-js-lower/src/representation.rs", "crates/rust-js-lower/src/representation/consts.rs"]],
];
test("a JS form of a concept is written by the concept's owner", () => {
  const strays: string[] = [];
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")]) {
    const text = read(file);
    for (const [idiom, pattern, allowed] of idioms) {
      if (!allowed.includes(file) && pattern.test(text)) strays.push(`${idiom} in ${file}`);
    }
  }
  expect(strays).toEqual([]);
});

// A lowering decision is made of the program's facts, MIR's or an owner's,
// never read back from the JS made so far (AGENTS.md): whether `*r = v`
// writes a place or replaces the object was moved from MIR's `refs` to
// `target.kind` being a member or an index (4bfa4dea9), and a `&mut` read
// from where one is kept, `result._0`, `holder.account`, is one too, so the
// write replaced the slot and not the pointee (#466, P0). Each test in
// lowering, outside tidy (whose passes rewrite JS by its shape, ADR 0659),
// of whether a JS expression is a member or an index, its parts unread,
// `js::ExprKind::Member(..)`, is listed by its function with what it asks:
// a question of the JS itself (its grammar, what it evaluates, whether it
// reads the same again), or the JS form of a place a fact has decided.
// One marked "a fact's to ask" decides alone and is to move to a fact. A
// new one asks the fact's owner (docs/architecture.md) instead, or says
// here why the JS's shape is its question (ADR 1067).
const shapeTests: Record<string, [number, string]> = {
  "crates/rust-js-lower/src/jsx.rs jsx_values": [1, "JS's grammar: a JSX tag is a name or a member expression"],
  "crates/rust-js-lower/src/passed_on.rs passed_on": [2, "JS's call: a member's callee is called with its object as `this`, and a namespace's member is its import's binding"],
  "crates/rust-js-lower/src/pointers.rs read_only_pointer_to": [2, "whether the JS names a place to read again, else a cell of the value"],
  "crates/rust-js-lower/src/pointers.rs pointer_to": [1, "a pointer to a property is its object and key, not `$ptrTo`"],
  "crates/rust-js-lower/src/std_types/cell.rs cell_call_here": [2, "a fact's to ask: a quiet `RefCell`'s object replaced in a field where the cell is the field's place, which a field holding a `&RefCell` is shaped as too"],
  "crates/rust-js-lower/src/std_types/map_entries.rs first": [3, "JS's evaluation: what a statement evaluates first"],
  "crates/rust-js-lower/src/iterators/mir_steps/backs.rs closed_rev": [1, "JS's evaluation: a variable's or a field's read evaluates nothing, so the receiver is read as it is"],
  "crates/rust-js-lower/src/iterators/mir_steps/backs.rs rev_items": [2, "JS's evaluation: a variable's or a field's read, a tuple struct's `held[0]` too (#1013), evaluates nothing, so the receiver is read as it is"],
  "crates/rust-js-lower/src/iterators/mir_steps/backs.rs reversed_inward": [1, "JS's call: a function value given as it is reads no index"],
  "crates/rust-js-mir/src/places.rs mir_place": [1, "MIR's projection and `lasting` decide; the shape is that field's read"],
  "crates/rust-js-mir/src/entries.rs read_once_tried": [3, "whether the JS reads the same again: a property's read may be a getter's"],
  "crates/rust-js-mir/src/writer.rs text_place": [2, "JS's assignment: text written back, a formatter's or a string's, needs a target JS can assign"],
  "crates/rust-js-mir/src/assign.rs mir_store": [4, "`place_reference` decides `*r = v`'s place (#466); and a fact's to ask: a temporary `&mut` kept as the JS place it was read from"],
  "crates/rust-js-mir/src/assign/boxed_args.rs boxed_args": [2, "JS's evaluation: a property place's object named once, so the place a call writes back is fixed (ADR 0099)"],
  "crates/rust-js-mir/src/temporaries.rs flush": [2, "JS's evaluation: a property place's object named before a later argument changes it (#280)"],
  "crates/rust-js-mir/src/temporaries.rs reads_same_anywhere": [2, "whether the JS reads the same anywhere: a property's read may be a getter's"],
  "crates/rust-js-lower/src/held.rs reached_where_made": [1, "JS's evaluation: what a kept place is reached through, named where it's made (#968, #988)"],
};
/** Each function's tests of a JS member's or index's shape, its parts
 * unread: `js::ExprKind::Member(..)`, or bare `ExprKind::Index(_, _)` where
 * the file imports `js`'s. */
const shapeTestsOf = (text: string): Map<string, number> => {
  const bare = /use crate::js::\{[^}]*\bExprKind\b/.test(text);
  const counts = new Map<string, number>();
  let fn = "";
  for (const line of text.split("\n")) {
    fn = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:unsafe\s+)?fn\s+(\w+)/)?.[1] ?? fn;
    if (/^\s*\/\//.test(line)) continue;
    const found = [...line.matchAll(/\b(js::)?ExprKind::(?:Member|OptionalMember|Index)\((?:\.\.|_, _)\)/g)].filter((m) => m[1] || bare).length;
    if (found) counts.set(fn, (counts.get(fn) ?? 0) + found);
  }
  return counts;
};
test("a lowering decision isn't read back from the JS's shape", () => {
  expect([...shapeTestsOf("fn f() {\n    if matches!(t.kind, js::ExprKind::Member(..) | js::ExprKind::Index(_, _)) {}\n    // js::ExprKind::Member(..)\n    let js::ExprKind::Member(of, key) = e.kind;\n}")]).toEqual([["f", 2]]);
  const found: Record<string, number> = {};
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter((f) => f.endsWith(".rs") && !f.startsWith("crates/rust-js-mir/src/tidy"))) {
    for (const [fn, n] of shapeTestsOf(read(file))) found[`${file} ${fn}`] = n;
  }
  expect(found).toEqual(Object.fromEntries(Object.entries(shapeTests).map(([at, [n]]) => [at, n])));
});

// An enum's JS, `{ TAG: "Circle", _0: radius }`, is spelled by `js.rs`
// alone, `js::TAG` and `js::positional(i)`, and a `Result`'s, `{ TAG:
// "Ok", _0: value }`, is made, tested and read by `js::result` alone:
// lowering, which makes and reads them, and preparation, which reads a
// `$try`'s `match` back into a `try`, both ask (the fourth review:
// preparation recognized a `Result`'s tag and payload on its own, and
// fifteen of lowering's reads spelled them).
test("an enum's JS is `js`'s, and a `Result`'s `js::result`'s", () => {
  // Its code, not the comments that show the JS it makes.
  const code = (file: string) => read(file).split("\n").filter(line => !/^\s*\/\//.test(line)).join("\n");
  const askers = [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline"), "crates/rust-js-program/src/prepare.rs", ...files("crates/rust-js-program/src/prepare")];
  for (const [owner, spelled] of [
    ["crates/rust-js-program/src/js.rs", /"TAG"|format!\("_\{i\}"\)/],
    ["crates/rust-js-program/src/js/result.rs", /"(?:Ok|Err)"/],
  ] as const) {
    expect(code(owner), owner).toMatch(spelled);
    expect(askers.filter(file => spelled.test(code(file))), owner).toEqual([]);
  }
  // A variant's field read or written by its own spelling, `x._0`.
  const positional = /Expr::member\([^;]*?,\s*"_\d+"\)|Field\("_\d+"|field == "_\d+"/;
  expect(askers.filter(file => positional.test(code(file)))).toEqual([]);
});

// A rule of an owner is of what its owner has: one of a JS form that's gone,
// or spelled so it's never found, holds whatever the others do (the third
// audit). Its state's owners' are architecture-state.test.ts'.
test("each owner's rule finds what its owner has", () => {
  const unfound = idioms.filter(([, pattern, allowed]) => !allowed.some(file => pattern.test(read(file))));
  expect(unfound.map(([what]) => what)).toEqual([]);
});

// The table of owners' checks are test/architecture-owners.test.ts' (ADR 1175).

// Each decision is in the index, once, and one superseded or replaced,
// wholly or in part, says so there: 64 weren't in it, and five didn't say
// so (the third architecture audit). Git merges the index by keeping both
// sides' lines (.gitattributes), so a line two changes each edited is in it
// twice until one's removed.
test("each decision is in the index once, a superseded one marked", () => {
  const index = read("docs/decisions/README.md");
  const decisions = readdirSync(join(root, "docs/decisions")).filter(name => /^\d{4}-.*\.md$/.test(name));
  expect(decisions.length).toBeGreaterThan(300);
  const links = (name: string) => index.split(`](${name})`).length - 1;
  expect(decisions.filter(name => links(name) !== 1).map(name => `${name}: ${links(name)}`)).toEqual([]);
  const superseded = decisions.filter(name => /superseded|replaced by/i.test(read(`docs/decisions/${name}`).match(/^Status:.*$/m)?.[0] ?? ""));
  const line = (name: string) => index.split("\n").find(l => l.includes(`](${name})`)) ?? "";
  expect(superseded.length).toBeGreaterThan(4);
  expect(superseded.filter(name => !/\*\([^)]*(?:superseded|replaced)[^)]*\)\*/.test(line(name)))).toEqual([]);
});

// No two decisions share a number: two changes each taking the next one
// land as two files git sees no conflict in (0774 was taken twice, 1209
// too, #2641), and a reference to it would name either. `bun run push`
// refuses a change that adds one past its rebase (`numberRefusal`), by
// scripts/adr.ts' rule, which this asks too.
test("no two decisions share a number", () => {
  const { sharedNumbers } = require("../scripts/adr.ts") as typeof import("../scripts/adr.ts");
  const decisions = readdirSync(join(root, "docs/decisions"));
  expect(decisions.length).toBeGreaterThan(300);
  expect(sharedNumbers(decisions)).toEqual([]);
});

// Each module of the front end is in the architecture, by its name or its
// folder's, so what it's for is written where a reader looks first:
// `calls.rs` was in no table (the second review).
test("each module of the front end is in the architecture", () => {
  const doc = read("docs/architecture.md");
  const named = (name: string) => doc.includes("`" + name + "`");
  const missing = [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(file => {
    // As the doc names it, from the lowering's root: `mir/` and `pipeline/`
    // as they were before #2299's cut.
    const rel = file.startsWith("crates/rust-js-mir/src/")
      ? (file.endsWith("/lib.rs") ? "mir.rs" : `mir/${file.slice("crates/rust-js-mir/src/".length)}`)
      : file.startsWith("src/")
        ? file.slice("src/".length)
        : file.slice("crates/rust-js-lower/src/".length);
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/") + 1) : null;
    return !(named(rel) || named(file) || (dir !== null && (named(dir) || named(`crates/rust-js-lower/src/${dir}`))));
  });
  expect(missing).toEqual([]);
});

// Each decision says its status, and one an Amends or a Supersedes names
// says what amended it: seventeen didn't, and 0075 had no status (the
// second review), so reading one alone missed what changed it.
test("each decision has a status, and one amended names what amended it", () => {
  const decisions = readdirSync(join(root, "docs/decisions")).filter(name => /^\d{4}-.*\.md$/.test(name));
  const text = (name: string) => read(`docs/decisions/${name}`);
  expect(decisions.filter(name => !/^Status:/m.test(text(name)))).toEqual([]);
  const byNumber = new Map(decisions.map(name => [name.slice(0, 4), name]));
  const unlinked: string[] = [];
  for (const name of decisions) {
    const status = text(name).match(/^Status:[\s\S]*?(?:\n\n|$)/m)?.[0] ?? "";
    for (const [, target] of status.matchAll(/(?:Amends|Supersedes|amends|supersedes)\s+\[?(\d{4})/g)) {
      const amended = byNumber.get(target);
      if (amended && !text(amended).includes(name.slice(0, 4))) unlinked.push(`${target} by ${name.slice(0, 4)}`);
    }
  }
  expect(unlinked).toEqual([]);
});

// A question recognition answers is asked of it, or through shortcuts.rs,
// where each shortcut is one line, so where it's answered is plain. They
// were in ten modules once, each looking like that module's own.
test("shortcuts to recognition are in shortcuts.rs, and only shorten", () => {
  const forward = /^ {4}(?:pub\([^)]*\) )?fn (\w+)(?:<[^>]*>)?\([^{]*\{\n\s+self\.recognition\(\)\.\w+\([^;{}]*\)\n {4}\}\n/gm;
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(f => f !== "crates/rust-js-lower/src/shortcuts.rs" && !f.includes("/recognition"))) {
    const found = [...read(file).matchAll(forward)].map(m => m[1]);
    expect([file, found]).toEqual([file, []]);
  }
  const shortcuts = read("crates/rust-js-lower/src/shortcuts.rs");
  const functions = [...shortcuts.matchAll(/^ {4}(?:pub\([^)]*\) )?fn /gm)].length;
  expect([...shortcuts.matchAll(forward)].length).toBe(functions);
});

// Which std collections a JS array is, `VEC_LIKE`, is one list's: the
// analysis of what a change makes apart kept one of its own, without
// `LinkedList`, so its clone was the same array.
test("the std collections a JS array is are one list's", () => {
  const listed = /StdItem::VecDeque,\s*StdItem::BinaryHeap/;
  const writers = [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(file => listed.test(read(file)));
  expect(writers).toEqual(["crates/rust-js-lower/src/recognition/types.rs"]);
});

// Which operator a std trait is, `Add`'s `+`, is one list's, `value_operator`'s
// and `assign_operator`'s, which the rest ask: recognition wrote both
// lists again, the second answer to the same question.
test("an operator trait's operator is one list's", () => {
  const listed = /\(LangItem::\w+, (?:Ok\()?BinOp::\w+/;
  const writers = [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(file => listed.test(read(file)));
  expect(writers).toEqual(["crates/rust-js-lower/src/recognition/traits.rs"]);
});

// Recognition is what the rest asks: it asks neither the destructors'
// analysis nor the effects one, which ask it.
test("recognition depends on neither destructors nor effects", () => {
  for (const file of ["crates/rust-js-lower/src/recognition.rs", ...files("crates/rust-js-lower/src/recognition")]) {
    expect(read(file), file).not.toMatch(/\b(?:super|crate|rust_js_lower)::(?:drops|effects)\b/);
  }
});

test("library identity checks and method tables stay in recognition", () => {
  for (const file of [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(file => !file.includes("/recognition") && !file.endsWith("/library.rs") && !file.endsWith("/library/exports.rs"))) {
    // The scalar linkage adapter owns canonical crate names, not library
    // intrinsics: its contract's writer too, `library/exports.rs`.
    expect(read(file), file).not.toMatch(/\.crate_name\s*\(|fn classify(?:_\w+)?\s*\(/);
  }
  for (const file of ["crates/rust-js-lower/src/calls.rs", "crates/rust-js-lower/src/ordering.rs", "crates/rust-js-lower/src/traits.rs", ...files("crates/rust-js-lower/src/traits")]) {
    expect(read(file), file).not.toMatch(/match\s+(?:self\.tcx\.item_name\(\w+\)|name)\.as_str\(\)/);
  }
});

// std's crates are known by `std_crate`, by the lang item each defines, not
// by their names, which a program's crate may have, a workspace's `core`:
// fifty checks of `crate_name(..) == sym::core` took it for std's (#455,
// ADR 1054). Only `std_path` reads `core::` in a std item's path, to make it
// std's.
test("std's crates are known by std_crate, not by their names", () => {
  const named = /\bsym::(?:core|alloc|std)\b|"(?:core|alloc|std)"\s*(?:\||\]|,)|==\s*"(?:core|alloc|std)"/;
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline"), "crates/rust-js-program/src/library.rs"]) {
    const text = read(file).replace(/\npub\(super\) fn std_path\([\s\S]*?\n\}\n/, "\n");
    expect(text, file).not.toMatch(named);
  }
});

// Only recognition spells std's names: the rest ask it, `is_std_type(ty,
// StdItem::Result)`, `std_item(tcx, StdItem::Ord)`. Fourteen modules had 58
// checks of their own, by diagnostic item, path or method name (the second
// architecture audit).
const identity: [string, RegExp][] = [
  ["a diagnostic item", /\b(?:is|get)_diagnostic_item\s*\(/],
  ["a std type's name", /Symbol::intern\("[A-Z][A-Za-z]+"\)/],
  ["a path compared", /def_path_str\([^)]*\)(?:\.as_str\(\))?\s*(?:==|\.starts_with|\.contains)/],
  ["a method's name compared", /item_name\([^)]*\)(?:\.as_str\(\))?\s*(?:==|\.starts_with|\.ends_with|\.contains)|match\s+(?:self\.)?tcx\.item_name\([^)]*\)\.as_str\(\)/],
  ["a std type by its name", /\bis_std_adt\s*\(/],
  // A std item's own name, `sym::Target` of `Deref`'s, or std's layout,
  // `sym::value` of a `Cell`'s field (the third architecture audit); a
  // binding's attribute's, `link_name`, is the crate's, and the cfg a test
  // build sets, `test`, rustc's (ADR 1076).
  ["a std name by rustc's symbol", /\bsym::(?!name\b|link_name\b|test\b)\w+/],
];
// A std type is known one way, by its `StdItem`, `is_std_type(ty,
// StdItem::Mutex)`, not also by a diagnostic item's name, `Symbol::intern(
// "Mutex")`, which no list checks (the second architecture review: both
// were, five lists of cells among them).
test("a std type is known by its StdItem", () => {
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")]) {
    expect(read(file), file).not.toMatch(/fn is_std_adt|is_diagnostic_item\(Symbol::intern\("[A-Z]\w*"\), adt/);
  }
});

// A JS name that's a Rust keyword is its raw identifier in every binding,
// generated or written by hand, `r#type`, which rust-js gives JS as `type`:
// not `type_` and a `rust_js::name` beside it (ADR 0376). Only the four
// keywords Rust has no raw identifier of take a `_`, `self_`. And the
// generators name a JS name one way, scripts/rust-names.ts's.
test("a binding's keyword name is its raw identifier", () => {
  const { KEYWORDS } = require("../scripts/rust-names.ts") as { KEYWORDS: Set<string> };
  const escaped = [...KEYWORDS].filter((k) => !["self", "Self", "super", "crate"].includes(k));
  const pattern = new RegExp(`\\b(?:${escaped.join("|")})_\\b`);
  const crates = ["builtins/src", "webapi/src", "react/src", "node/src", "next/src"].flatMap(files).filter((f) => f.endsWith(".rs"));
  expect(crates.length).toBeGreaterThan(10);
  expect(crates.filter((file) => pattern.test(read(file)))).toEqual([]);
  const generators = ["react/generate.ts", "react/attributes.ts", "react/literals.ts", "react/names.ts", "webapi/generate.ts", "builtins/errors.ts", "builtins/intl.ts", "builtins/typed_arrays.ts"];
  expect(generators.filter((file) => /KEYWORDS|`r#\$\{|replace\(\/\(\[a-z0-9\]\)\(\[A-Z\]\)/.test(read(file)))).toEqual([]);
});

// A binding's body never runs, so rustc's check of its variables skips it,
// a binding crate's too, a method's, a trait's or one a macro writes (ADR
// 0440, amended, rd330): no binding, test or example writes
// `#[allow(unused_variables)]` for one. A binding crate's root says once
// that a plain rustc, which runs no rust-js, may see one unread,
// `#![cfg_attr(not(rust_js), allow(unused_variables))]`, the one form.
test("a binding is written with no allow of unused variables", () => {
  const sources = ["builtins/src", "webapi/src", "react/src", "node/src", "next/src", "examples", "test"]
    .flatMap(files)
    .filter((f) => /\.(rs|ts)$/.test(f) && f !== "test/architecture.test.ts");
  const generators = ["react/generate.ts", "react/attributes.ts", "react/literals.ts", "webapi/generate.ts", "builtins/errors.ts", "builtins/intl.ts", "builtins/typed_arrays.ts"];
  const root = "#![cfg_attr(not(rust_js), allow(unused_variables))]";
  const allowed = [...sources, ...generators].filter((file) => /allow\((?:[^)]*, )?unused_variables/.test(read(file).replaceAll(root, "")));
  // One test's function that's no binding, whose unread `let` is the case.
  expect(allowed).toEqual(["test/lowering-names.test.ts"]);
  const roots = ["builtins/src/lib.rs", "webapi/src/lib.rs", "react/src/lib.rs", "node/src/lib.rs", "next/src/lib.rs", "webapi/generate.ts"];
  expect(roots.filter((file) => read(file).split(root).length !== 2)).toEqual([]);
});

// A binding's optional argument is an `Option` of the one function that
// binds its JS name (ADR 0443): no second binding of that name, in one impl
// or module, whose parameters begin with another's and go on, as
// `push_state` and `push_state_with_url` did, `slice` and `slice_to_end`.
// What TypeScript declares apart, `drawImage(image, dx, dy)` and its
// nine-argument signature, differs in a parameter, not only in more.
type Binding = { file: string; line: number; name: string; link: string; scope: string; params: string[]; result: string };
const parameters = (list: string) => {
  const out: string[] = [];
  let depth = 0, current = "", previous = "";
  for (const c of list) {
    if ("(<[{".includes(c)) depth++;
    if (")]}".includes(c) || (c === ">" && previous !== "-")) depth--;
    if (c === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += c;
    previous = c;
  }
  if (current.trim()) out.push(current.trim());
  return out;
};
const bindingsOf = (file: string, text: string): Binding[] => {
  const lines = text.split("\n");
  const found: Binding[] = [];
  let scope = "";
  for (let i = 0; i < lines.length; i++) {
    const opened = lines[i].match(/^(\s*)(?:pub )?(?:mod|impl(?:<[^>]*>)?|trait) ([^{]*)\{/);
    if (opened && !lines[i].includes("fn ")) scope = `${opened[1].length}:${opened[2].trim()}`;
    const fn = lines[i].match(/^\s*(?:pub )?fn (\w+)/);
    if (!fn) continue;
    let link = "", cfg = "";
    for (let j = i - 1; j >= 0 && /^\s*(\/\/|#\[)/.test(lines[j]); j--) {
      link ||= lines[j].match(/link_name = "([^"]*)"/)?.[1] ?? "";
      if (lines[j].includes("#[cfg(")) cfg += lines[j].trim();
    }
    if (!link) continue;
    let signature = "";
    for (let k = i; !signature.trimEnd().endsWith("{"); k++) signature += `${lines[k]}\n`;
    const open = signature.indexOf("(", signature.indexOf("fn "));
    let close = open;
    for (let depth = 0; close < signature.length; close++) {
      if (signature[close] === "(") depth++;
      if (signature[close] === ")" && --depth === 0) break;
    }
    const result = signature.slice(close + 1).replace(/\{\s*$/, "").trim();
    found.push({ file, line: i + 1, name: fn[1], link, scope: scope + cfg, params: parameters(signature.slice(open + 1, close)), result });
  }
  return found;
};
const secondForms = (bindings: Binding[]) =>
  bindings.flatMap((longer) => bindings
    .filter((shorter) => shorter !== longer && shorter.file === longer.file && shorter.link === longer.link && shorter.scope === longer.scope
      && shorter.result === longer.result && shorter.params.length < longer.params.length
      && shorter.params.every((param, i) => param === longer.params[i]))
    .map((shorter) => `${longer.file}:${longer.line} \`${longer.name}\` is \`${shorter.name}\` with more: give \`${shorter.name}\` each as an \`Option\``));

test("a binding's optional argument is an Option of its one function", () => {
  const crates = ["builtins/src", "webapi/src", "react/src", "node/src", "next/src"].flatMap(files).filter((f) => f.endsWith(".rs"));
  const bindings = crates.flatMap((file) => bindingsOf(file, read(file)));
  expect(bindings.length).toBeGreaterThan(5000);
  expect(secondForms(bindings)).toEqual([]);
  // The rule finds one, and leaves a signature TypeScript declares apart.
  const planted = `impl History {
    #[cfg_attr(rust_js, rust_js::link_name = "pushState")]
    pub fn push_state(&self, data: D, unused: &str) {
        unreachable!()
    }

    #[cfg_attr(rust_js, rust_js::link_name = "pushState")]
    pub fn push_state_with_url(&self, data: D, unused: &str, url: &str) {
        unreachable!()
    }

    #[cfg_attr(rust_js, rust_js::link_name = "drawImage")]
    pub fn draw_image(&self, image: &Image, dx: f64, dy: f64) {
        unreachable!()
    }

    #[cfg_attr(rust_js, rust_js::link_name = "drawImage")]
    pub fn draw_image_with_sw(&self, image: &Image, sx: f64, sy: f64, sw: f64) {
        unreachable!()
    }
}
`;
  expect(secondForms(bindingsOf("planted.rs", planted))).toEqual([
    "planted.rs:8 `push_state_with_url` is `push_state` with more: give `push_state` each as an `Option`",
  ]);
  // It reads every binding crate, 1 s alone: past 5 s beside check:fast's other jobs.
}, underLoad(30_000));

// \`JSON.stringify(value)\` is \`json::stringify(value)\`, one way: not
// \`stringify_with(value, None, 0)\`, of neither a replacer nor an
// indentation, which wrote \`JSON.stringify(value, null, 0)\` (ADR 0102,
// amended).
test("JSON of no replacer and no indentation is stringify's", () => {
  // Each decision is as it was decided, a later one amending it.
  const sources = ["builtins", "webapi/src", "react/src", "node/src", "next/src", "test", "examples", "docs/guide"]
    .flatMap(files)
    .filter((f) => /\.(rs|ts|md)$/.test(f) && !f.includes("/node_modules/") && f !== "test/architecture.test.ts");
  const neither = /stringify_with\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*?),\s*None,\s*0\s*\)/g;
  const found = (file: string, text: string) =>
    [...text.matchAll(neither)].map((m) => `${file}: \`${m[0].replace(/\s+/g, " ")}\` is \`json::stringify(${m[1].trim()})\``);
  expect(sources.length).toBeGreaterThan(400);
  expect(sources.flatMap((file) => found(file, read(file)))).toEqual([]);
  expect(found("planted.rs", "json::stringify_with(js::unknown(&[a, b]), None, 0)")).toEqual([
    "planted.rs: `stringify_with(js::unknown(&[a, b]), None, 0)` is `json::stringify(js::unknown(&[a, b]))`",
  ]);
  expect(found("planted.rs", "json::stringify_with(value, None, 2)")).toEqual([]);
});

test("only recognition spells std's names", () => {
  const strays: string[] = [];
  for (const file of [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter(f => !f.includes("/recognition") && !f.endsWith("/shortcuts.rs"))) {
    const text = read(file);
    for (const [what, pattern] of identity) if (pattern.test(text)) strays.push(`${what} in ${file}`);
  }
  expect(strays).toEqual([]);
});

// Each std item recognition knows by its diagnostic item is one std gives,
// or `is_std_def` knows it otherwise, by its lang item or its name: a
// `StdItem::PhantomData` of `PhantomData`, a lang item of no diagnostic
// item, was never matched, and a `PhantomData`'s `Hash` was refused (#514).
test("each std item is known by what std gives it", () => {
  const source = read("crates/rust-js-lower/src/recognition/std_items.rs");
  const names = source.match(/ fn name\(self\) -> Symbol \{[\s\S]*?\n {4}\}\n/)?.[0] ?? "";
  const otherwise = source.match(/ fn is_std_def\([\s\S]*?\n {8}_ => tcx\.is_diagnostic_item/)?.[0] ?? "";
  expect(otherwise).not.toBe("");
  const sysroot = Bun.spawnSync(["rustc", "--print", "sysroot"], { cwd: root }).stdout.toString().trim();
  const library = join(sysroot, "lib/rustlib/src/rust/library");
  const grep = Bun.spawnSync(["grep", "-rhoE", "--include=*.rs", 'rustc_diagnostic_item = "[A-Za-z_]+"', library]);
  const given = new Set([...grep.stdout.toString().matchAll(/"(\w+)"/g)].map((m) => m[1]));
  expect(given.has("Vec")).toBe(true);
  const items = [...names.matchAll(/StdItem::(\w+) => (?:Symbol::intern\("(\w+)"\)|sym::(\w+))/g)];
  expect(items.length).toBeGreaterThan(50);
  const unknown = items
    .filter(([, item, interned, symbol]) => !given.has(interned ?? symbol) && !otherwise.includes(`StdItem::${item}`))
    .map(([, item]) => item);
  expect(unknown).toEqual([]);
  // Its grep reads std's 77 MB of source: a second warm, past bun's 5 s
  // cold or beside other worktrees' builds.
}, underLoad(30_000));

// An app's Rust is compiled one way, `rust-js build`, its own process
// beside the app's own dev server or build (ADR 0412): no host's plugin,
// no config that compiles, no second command that compiles the app, and
// the compiler is what `rust-js build` runs, not the app's command. Of the
// two other commands, `rust-js clippy` lints and writes no JS (ADR 0888),
// and `rust-js test` compiles its tests, out of source, in a target of its
// own, and runs them (ADR 0916).
test("an app's Rust is compiled one way, rust-js build", () => {
  const workspaces: string[] = JSON.parse(read("package.json")).workspaces;
  expect(workspaces.filter((dir) => /plugin/.test(dir))).toEqual([]);
  const build = JSON.parse(read("tooling/package.json"));
  expect(Object.keys(build.bin).sort()).toEqual(["rust-js", "rust-js-check"]);
  // No API to build with but the command: nothing exported, nothing imported.
  expect(build.exports).toBeUndefined();
  const tracked = Bun.spawnSync(["git", "ls-files"], { cwd: root }).stdout.toString().trim().split("\n");
  const importers = tracked.filter((file) => /\.(ts|js|mjs|tsx|jsx)$/.test(file) && file !== "test/architecture.test.ts")
    .filter((file) => read(file).includes("@rust-js/build/"));
  expect(importers).toEqual([]);
  expect(read("scripts/package-compiler.ts")).not.toContain("bin:");
  const cli = read("tooling/cli.js");
  expect(cli).toContain('if (command !== "build" && command !== "clippy" && command !== "test" && command !== "bindings" && command !== "fmt")');
  // And `rust-js bindings`, which prints a CSS Module's binding once (ADR
  // 1133), and `rust-js fmt`, which formats the Rust and compiles none
  // (ADR 1166).
  expect(cli).toContain("printBindings(");
  expect(cli).toContain("formatApp(");
  expect(cli).toContain("clippyApp(");
  expect(cli).toContain("testApp(");
  expect(read("tooling/build.js")).toContain('builder.inTarget("test"');
  expect(cli).not.toContain("spawn");
  // The build's one entry, which the CLI is a parse of.
  expect(cli).toContain("buildApp(");
  expect(read("tooling/cargo.js")).toContain("parseManifest(readFileSync(manifest");
});

// Which crates rust-js compiles has one answer, the tooling's, from Cargo's
// metadata (ADR 0414): each package of a path, but a binding crate, which
// says so in its own `Cargo.toml`, as host-boundaries.test.ts holds of
// rust-js's. No list of names, and no wrapper of the workspace's members
// alone, which a crate from npm isn't one of.
test("the crates rust-js compiles are the ones the tooling names, a binding crate saying it's one", () => {
  expect(read("src/cargo.rs")).not.toContain("rust-js-react");
  // Nor a planner of Cargo's graph of its own, ADR 0085's, beside Cargo's.
  expect(read("tooling/cargo.js")).not.toContain("planCargoLibraries");
  expect(read("src/cargo.rs")).toContain("RUST_JS_CRATES");
  const tracked = Bun.spawnSync(["git", "ls-files"], { cwd: root }).stdout.toString().trim().split("\n");
  const wrappers = tracked.filter((file) => /\.(ts|js|rs)$/.test(file) && file !== "test/architecture.test.ts")
    .filter((file) => read(file).includes("RUSTC_WORKSPACE_WRAPPER"));
  expect(wrappers).toEqual([]);
});

// Whether an item is rust-js's, the crate's own or a library's, has one
// answer, `Foreign::compiled_by_rust_js`: `id.is_local()` alone is the
// compiling crate's, which a library's own compile and its consumer's
// answer apart (the `is_local()` audit, ADR 0914, amended), and an inline
// `is_local() || in_library(..)` is a second copy of the owner's rule.
test("whether an item is rust-js's is compiled_by_rust_js alone", () => {
  const copies = [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter((file) => file.endsWith(".rs") && file !== "crates/rust-js-lower/src/library.rs")
    .filter((file) => /is_local\(\)\s*\|\|\s*[\w.()]*in_library\(/.test(read(file)));
  expect(copies).toEqual([]);
});

// Whether a type is a raw pointer, a `NonNull`, which is its pointer, or a
// pattern type of one, has one answer, `pointers::raw_pointee` (ADR 0407):
// no other module matches rustc's raw pointer itself. Its casts, split from
// it by concept, take apart a cast's two pointer types.
test("a raw pointer is one by raw_pointee alone", () => {
  const owner = ["crates/rust-js-lower/src/pointers.rs", "crates/rust-js-lower/src/pointers/casts.rs"];
  const matching = [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter((file) => file.endsWith(".rs") && !owner.includes(file))
    .filter((file) => /ty::RawPtr\b/.test(read(file)));
  expect(matching).toEqual([]);
});

test("native and WASI compiler dependency versions agree", () => {
  // Each `serde*` and `oxc_*` dependency as it's resolved, a workspace's
  // `x.workspace = true` its `[workspace.dependencies]`' (ADR 1181).
  type Manifest = { dependencies: Record<string, unknown>; workspace?: { dependencies?: Record<string, unknown> } };
  const dependencies = (path: string) => {
    const manifest = Bun.TOML.parse(read(path)) as Manifest;
    return new Map(Object.entries(manifest.dependencies).filter(([name]) => /^(?:serde|oxc_)/.test(name)).map(([name, spec]) => {
      const inherited = typeof spec === "object" && spec !== null && (spec as { workspace?: boolean }).workspace === true;
      return [name, inherited ? manifest.workspace!.dependencies![name] : spec];
    }));
  };
  expect(dependencies("wasm/Cargo.toml")).toEqual(dependencies("Cargo.toml"));
});

// Each of rustc's crates the compiler links, `extern crate rustc_*` in
// src/main.rs, is a dependency of its WASI build too, which builds them
// from rustc's source: `rustc_mir_transform`, added for drop glue's shim
// (#887), broke the playground's build for two days unseen.
test("the WASI build depends on each of rustc's crates the compiler links", () => {
  const linked = [...read("src/main.rs").matchAll(/^extern crate (rustc_\w+);/gm)].map((m) => m[1]);
  const section = read("wasm/Cargo.toml").split("[dependencies]\n")[1].split(/\n\[/)[0];
  const depended = new Set([...section.matchAll(/^(rustc_\w+)\s*=/gm)].map((m) => m[1]));
  expect(linked.length).toBeGreaterThan(10);
  expect(linked.filter((name) => !depended.has(name))).toEqual([]);
});

test("crate analysis cannot emit functions or invoke linking", () => {
  for (const path of ["crates/rust-js-lower/src/analysis.rs", ...files("crates/rust-js-lower/src/analysis")]) {
    expect([path, read(path)]).not.toEqual([path, expect.stringMatching(/\b(?:FnCx|CrateFacts|LoweredModule|LoweredFn)\b|\blink::|\.lower_(?:fn|codec|dictionary)\(/)]);
  }
});

test("lowering returns symbolic output and leaves linking to the driver", () => {
  expect(read("src/pipeline.rs")).not.toMatch(/crate::link|link::|runtime::resolve/);
  expect(read("src/pipeline.rs")).toMatch(/Option<(Box<)?Unlinked>/);
  expect(read("src/main.rs")).toContain("link::link(unlinked)");
});

// A refusal is said one way, by `refusal.rs` (ADR 0390): eleven places
// wrote "rust-js does not support .. yet" themselves, so a refusal of
// addressable memory couldn't say so wherever it was made.
// Whether a type is known only by its bounds, a type parameter or an
// associated type of one, is `recognition::known_by_bounds`'s question:
// written in place at nine sites, one missed associated types (ADR 0533).
test("a type known by its bounds is one by known_by_bounds alone", () => {
  const asking = [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter((file) => file.endsWith(".rs"))
    .flatMap((file) => read(file).split("\n").filter((line) => /matches!\(.*ty::Param\(_\) \| ty::Alias\(\.\.\)/.test(line)).map((line) => `${file}: ${line.trim()}`));
  expect(asking).toEqual(["crates/rust-js-lower/src/recognition/traits.rs: matches!(ty.kind(), ty::Param(_) | ty::Alias(..))"]);
});

// A whole body's facts, each a reading of its THIR, are its `BodyFacts`,
// collected once before it's lowered: a call lowering one looks its
// answer up, and never reads the body again for it, as four did, each
// call building a set of the whole body (#191, ADR 0791). So
// `body_queries` gives no whole body's set or map but through `BodyFacts`.
test("a whole body's facts are its BodyFacts, read once", () => {
  const source = read("crates/rust-js-lower/src/body_queries.rs");
  const signature = /^(pub(?:\([^)]*\))? )?fn (\w+)<'tcx>\([^)]*thir: &Thir<'tcx>[^)]*\)\s*->\s*\(?Index(?:Set|Map)/gm;
  const queries = [...source.matchAll(signature)];
  expect(queries.length).toBeGreaterThan(5);
  expect(queries.filter((query) => query[1]).map((query) => query[2])).toEqual([]);
});

// A std call's kind is chosen of what it reads alone: each kind's handler
// takes `&self` and `&State` and gives the lowering of a call it takes,
// so none can change what's lowered before the one that takes it is
// chosen, and it's the one (#191, ADR 0791). A speculative handler given
// `&mut` access, which a decline had to be checked against, can't return.
test("a std call's kind is chosen of what it reads alone", () => {
  const source = ["crates/rust-js-mir/src/std_calls.rs", ...files("crates/rust-js-mir/src/std_calls")].map(read).join("\n");
  const selecting = [...source.matchAll(/fn (mir_\w+_call)<'c>\(\s*&self,\s*_?state: &State<'_, 'tcx>,\s*call: StdCall<'c, 'tcx>,?\s*\) -> Option<StdLowering<'c, 'a, 'tcx>>/g)];
  expect(selecting.map((m) => m[1]).sort()).toEqual(["mir_fmt_call", "mir_iter_std_call", "mir_map_call", "mir_place_call", "mir_text_call", "mir_value_call", "mir_vec_call"]);
  const mutable = [...source.matchAll(/fn (\w+)(?:<[^>]*>)?\(\s*&mut self,[^)]*\bStdCall\b/g)].map((m) => m[1]);
  expect(mutable).toEqual([]);
});

// What a function's JS takes and gives is its `JsSignature`, lowering's
// (ADR 1091): every declaration path prints it, and none decides on its
// own which Rust parameters a function takes, what it takes after them or
// which a caller may leave out. Five paths each said it of their own, and
// a rule reached two of them (#549, #559, #560).
test("a declared function's parameters are its JsSignature's alone", () => {
  const declarations = ["crates/rust-js-lower/src/declarations.rs", ...files("crates/rust-js-lower/src/declarations").filter((file) => file.endsWith(".rs"))];
  const owners = /\b(?:takes_location|takes_caller_location|const_params|own_const_params|traits::bounds|own_bounds|evidence_slots|facts_asked|type_facts|caller_locations|drops_taken|nullable_params|takes_rest|nullable_result|caller_location_ty|receiver_as_this|classes::receiver)\b/;
  const removed = /\bparams\b[^;]*\.(?:remove|skip|drain|split_off)\(|\["params"\][^;]*\.(?:skip|as_array_mut)\(/;
  const deciding = declarations.flatMap((file) =>
    read(file).split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .filter((line) => owners.test(line) || removed.test(line))
      .map((line) => `${file}: ${line.trim()}`));
  expect(deciding).toEqual([]);
  // The one each path prints from.
  const functions = read("crates/rust-js-lower/src/declarations/functions.rs");
  expect(functions.match(/\(self\.representation\.signature\)\(/g)?.length).toBe(2);
});

// What a module exports an item of its own as, its default, the name its
// `pub use` gives it, or its name, is `default_exports::exported_as`'s,
// which a module of its crate, another crate through its library's
// manifest, a `pub use` re-exporting it and a `js::import!` of it all ask
// (ADRs 0596 and 0773, amended). Its crate imported a block form's `export
// default function noop() {}` as its default while the library's manifest
// listed it by its name, so another crate's `import { noop }` found
// nothing.
test("what a module exports an item as is exported_as's alone", () => {
  const lowering = [...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")].filter((file) => file.endsWith(".rs") && file !== "crates/rust-js-lower/src/default_exports.rs");
  expect(lowering.filter((file) => /Symbol::intern\("export_default"\)/.test(read(file)))).toEqual([]);
  // Of the rest, what's a module's default asks it for whether a module
  // has one and the binding it holds; the module's own made, its
  // `module_default`, once, with what it re-exports (rd116).
  const asking = lowering.filter((file) => /default_exports::default_exports\(/.test(read(file)));
  expect(asking.sort()).toEqual(["crates/rust-js-lower/src/analysis.rs", "crates/rust-js-lower/src/bindings/held.rs"]);
  const made = lowering.filter((file) => /default_exports::module_default\(/.test(read(file)));
  expect(made).toEqual(["src/pipeline.rs"]);
  expect(read("crates/rust-js-lower/src/library/exports.rs")).toContain(".then(|| crate::default_exports::exported_as(tcx, id, info.exported()))");
  // A module's `pub use`s of its own items by other names are found
  // there alone, `aliases`; the module's JS lists them, and exports them
  // by no other.
  expect(lowering.filter((file) => /default_exports::own_aliases\(/.test(read(file)))).toEqual([]);
  const aliasing = lowering.filter((file) => /default_exports::aliases\(/.test(read(file)));
  expect(aliasing).toEqual(["src/pipeline.rs"]);
});

// Whether an arrow is only the function it passes its arguments on to,
// `(x) => f(x)`, `() => { f(); }`, is `passed_on.rs`'s, by where it's given
// (ADR 0605, amended): an array method's callback (ADR 0279), an event's
// handler and an optional one passed on (ADR 0198), a binding's `FnOnce`
// callback (ADR 0262's exception), and the arrows rust-js makes of a
// function as a value. Its shape is `js::passes_on`'s, which a function
// declaration's alias asks too (ADR 0610), as preparation can't ask
// lowering, and a class's prototype method that's the function it passes
// on, read as it's linked, `X.prototype.m = f;` (`js::Class::forwarded`,
// rd715), whose function lowering names by symbols the link resolves. Besides `iterators::passed_on`, nine functions checked the
// shape, each its own way: jsx's optional handler, a dictionary's `fmt`,
// a binding's, a trait method's and any function's value, an impl's
// dictionary entry, a function's drops, `js::called_alone` and
// preparation's; and jsx asked THIR whether the call was Rust's, where an
// array method read MIR's fact. What each
// closure passes its call on to is one MIR fact, `forwarded_to`'s, made
// where the closure is.
test("an arrow that passes on what it's given is passed_on's alone", () => {
  const sources = compilerRustFiles();
  // A call's arguments matched to parameters by name, one by one.
  const byName = /\.zip\([^;]{0,200}?\.(?:all|map)\(\|\(\w+, \w+\)\|[^;]{0,120}?(?:ExprKind::Var\(\w+\)\)? if \w+(?: == \w+|\.is\(\w+\))|is_var\(|passed\()/;
  expect(sources.filter((file) => byName.test(read(file)))).toEqual(["crates/rust-js-program/src/js/stmt_walk.rs"]);
  // A handler tested to be there, then called: of a function that takes an
  // arrow apart, from its `fn` to the next.
  const functions = (file: string) => read(file).split(/\n(?=\s*(?:pub(?:\([^)]*\))?\s+)?fn \w+)/);
  const optional = (f: string) => /ExprKind::Arrow\(/.test(f) && /null_test\([^]*StmtKind::If\(|StmtKind::If\([^]*null_test\(/.test(f);
  expect(sources.filter((file) => functions(file).some(optional))).toEqual(["crates/rust-js-lower/src/passed_on.rs"]);
  const owned = /fn (passed_on\(f: &Expr|passes_on|passed_handler|called_alone|called_by_name|calls_rust|closure_calls_rust|forwarded_to)\b/;
  expect(sources.filter((file) => owned.test(read(file)))).toEqual(["crates/rust-js-program/src/js/stmt_walk.rs", "crates/rust-js-lower/src/passed_on.rs"]);
  expect(sources.filter((file) => /\bpasses_on\(/.test(read(file).replace(/fn passes_on/g, ""))).sort()).toEqual(["crates/rust-js-lower/src/passed_on.rs", "crates/rust-js-program/src/js.rs", "crates/rust-js-program/src/prepare/forwarding.rs"]);
  // Who asks, each by its position, and where the closure's fact is made:
  // once, where MIR makes the closure.
  const asking = sources.filter((file) => file !== "crates/rust-js-lower/src/passed_on.rs" && /\bpassed_on\(/.test(read(file).replace(/fn passed_on\(/g, "")));
  expect(asking.sort()).toEqual([
    "crates/rust-js-lower/src/binding_calls.rs",
    "crates/rust-js-lower/src/display.rs",
    "crates/rust-js-lower/src/drops/uses.rs",
    "crates/rust-js-lower/src/items.rs",
    "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    "crates/rust-js-lower/src/iterators/dictionaries.rs",
    "crates/rust-js-lower/src/jsx.rs",
    "crates/rust-js-lower/src/lib.rs",
    "crates/rust-js-lower/src/traits/evidence.rs",
    "crates/rust-js-lower/src/traits/impls.rs",
    "crates/rust-js-mir/src/calls.rs",
    "crates/rust-js-mir/src/dispatch.rs",
    "crates/rust-js-mir/src/rvalues.rs",
    "crates/rust-js-mir/src/rvalues/aggregate.rs",
    "crates/rust-js-mir/src/std_calls/written_into.rs",
    "crates/rust-js-mir/src/tidy/stages.rs",
    "crates/rust-js-mir/src/tidy/values.rs",
  ]);
  expect(sources.filter((file) => /\.forwarded_to\(/.test(read(file)))).toEqual(["crates/rust-js-mir/src/closures.rs"]);
});

test("only refusal.rs words a refusal", () => {
  const wording = sources.filter(file => file !== "crates/rust-js-lower/src/refusal.rs" && read(file).includes("rust-js does not support"));
  expect(wording).toEqual([]);
});

// The readability baseline counts the snapshots' JS, so its bless runs after
// theirs are written: `bun test` runs its files in name order, not the
// order given, so the one way is a second `bun test` (ADR 0565).
test("the readability baseline is blessed after the snapshots", () => {
  const bless: string = JSON.parse(read("package.json")).scripts.bless;
  const [snapshots, readability] = bless.split(" && ");
  expect(snapshots).toMatch(/^BLESS=1 bun test (test\/[\w-]+\.test\.ts ?)+$/);
  expect(snapshots).not.toContain("readability");
  expect(readability).toBe("BLESS=1 bun test test/readability.test.ts");
});

// Bun's version is written once, `package.json`'s `packageManager`: each
// workflow's setup reads it there, `@types/bun` is the same, and the suite
// runs on it. It was written in eleven places, ten workflow steps and the
// types.
test("Bun's version is package.json's packageManager alone", () => {
  const pkg = JSON.parse(read("package.json"));
  const version = /^bun@(\d+\.\d+\.\d+)$/.exec(pkg.packageManager)?.[1];
  expect(version).toBeDefined();
  expect(pkg.devDependencies["@types/bun"]).toBe(version);
  expect(Bun.version).toBe(version!);
  const workflows = [...files(".github/workflows"), ...files(".github/actions")].filter(file => /\.ya?ml$/.test(file));
  const steps = workflows.flatMap(file => [...read(file).matchAll(/uses: oven-sh\/setup-bun@\S+\n(\s+)with:\n((?:\1  .*\n)*)/g)].map(m => ({ file, with: m[2] })));
  expect(steps.length).toBeGreaterThan(9);
  expect(steps.filter(step => !step.with.includes("bun-version-file: package.json") || step.with.includes("bun-version:"))).toEqual([]);
  expect(workflows.filter(file => read(file).includes("oven-sh/setup-bun")).length).toBe(new Set(steps.map(step => step.file)).size);
});

// Where a test's build writes is `target`, support.ts's, which a mutation's
// run gives one of its own: a path spelled under `target/` reads a copy
// another run left, and failed every mutation of the tests that did.
test("tests find what they build through target", () => {
  const spelled = readdirSync(join(root, "test"))
    .filter((file) => file.endsWith(".test.ts") && file !== "architecture.test.ts")
    // A string of a path, not a comment's word for the folder.
    .filter((file) => read(`test/${file}`).split("\n").some((line) => !/^\s*\/\//.test(line) && /["'`]target\//.test(line)));
  expect(spelled).toEqual([]);
});

// A compiler file is at most scripts/file-sizes.ts's LARGE lines, so each
// can be read and changed on its own (ADR 0572). Thirteen were over it when
// the cap came, each split by concept since; a file that would go over is
// split the same way, by what it holds, never to meet the number.
test("a compiler file is at most the cap", () => {
  const { COMPILER, LARGE, fileSizes } = require("../scripts/file-sizes.ts") as {
    COMPILER: string[];
    LARGE: number;
    fileSizes: (paths: string[]) => [string, number][];
  };
  const sizes = fileSizes(COMPILER);
  expect(sizes.length).toBeGreaterThan(400);
  expect(sizes.filter(([, lines]) => lines > LARGE)).toEqual([]);
});

// A test file is at most the cap too, so a test is found, read and moved
// as one of a concept's (ADR 0572, amended). Three were over it when the
// cap came, each split by concept since; one that would go over is split
// the same way, by what its tests hold.
test("a test file is at most the cap", () => {
  const { TESTS, LARGE, fileSizes } = require("../scripts/file-sizes.ts") as {
    TESTS: string[];
    LARGE: number;
    fileSizes: (paths: string[]) => [string, number][];
  };
  const sizes = fileSizes(TESTS);
  expect(sizes.length).toBeGreaterThan(100);
  expect(sizes.filter(([, lines]) => lines > LARGE)).toEqual([]);
});

// A file over 1,350 lines, the compiler's or a test's, doesn't grow since
// where the change left main: it's split by concept first, in a commit of
// its own (the user's rule, #1334). 23 files sat at 1,480 to 1,500 lines,
// squeezed under the cap, an import moved or lines joined to fit. One over
// it that doesn't grow is left as it is, so whoever next adds to it splits
// it. A checkout of main itself, CI's, measures nothing: the push's check
// on the Mac, `check:fast --all`, is where a change is measured. Where a
// file looks grown and `origin/main` is behind origin's, it may be others'
// commits the branch was rebased onto: it says to fetch first.
test("a file near the cap doesn't grow: it's split by concept first", () => {
  const { COMPILER, TESTS, nearCapReport } = require("../scripts/file-sizes.ts") as typeof import("../scripts/file-sizes.ts");
  expect(nearCapReport([...COMPILER, ...TESTS])).toEqual([]);
});

// A cache of rustc's ids is a session's (ADR 1111): a `DefId`, a
// `CrateNum`, a `Symbol` or a `Ty` names an item of one rustc session, so a
// `thread_local!` or a `static` holding them would answer a second session
// in the process with the first's items. Each lives in the lowering
// session's `Caches` (`crates/rust-js-lower/src/session.rs`), the one scoped slot, filled
// as a session starts and dropped as it ends.
test("no thread-local or static holds rustc's ids but the lowering session's caches", () => {
  const ids = /\b(DefId|LocalDefId|DefIndex|CrateNum|HirId|Symbol|Ty<)/;
  const found: string[] = [];
  for (const path of sources.filter((path) => path !== "crates/rust-js-lower/src/session.rs")) {
    const text = read(path);
    // Each `static` of a `thread_local!`, and each item `static`, with its type.
    for (const [declared] of text.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?static\s+[A-Z_][A-Z0-9_]*\s*:[^=;]*/gm)) {
      if (ids.test(declared)) found.push(`${path}: ${declared.trim()}: a rustc session's ids, which belong in lower::session's Caches`);
    }
  }
  expect(found).toEqual([]);
  // And the session's slot is emptied by its guard alone.
  const session = read("crates/rust-js-lower/src/session.rs");
  expect(session.match(/\.take\(\)/g)?.length).toBe(1);
  expect(session).toContain("impl Drop for Session");
});

// Trait selection is asked one way, `traits.rs`' `select`, which takes a
// part of a type inside a binder, a `dyn Fn(&u32)`'s `(&u32,)`, as
// codegen's regions are, erased: each of the lowering's 25 own calls of
// rustc's selection was a place a bound region could reach it (#1111,
// #1224).
test("trait selection is asked through `traits::select` alone", () => {
  const callers = [...[...files("crates/rust-js-lower/src").filter((f) => f !== "crates/rust-js-lower/src/lib.rs"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline")], "crates/rust-js-lower/src/lib.rs"].filter(
    (file) => file !== "crates/rust-js-lower/src/traits.rs" && /\.codegen_select_candidate\(/.test(read(file)),
  );
  expect(callers).toEqual([]);
});

// `Expr::substitute` gives `None` where a closure inside reads a name it
// replaces, and a caller that falls back to the expression unchanged may
// leave a name no longer declared, or a placeholder never declared: a
// dictionary's shared `seek` did (#1489). Each caller refuses, asserts that
// it can't, or takes another form; none falls back (#1525).
test("no caller of substitute falls back to the expression unrenamed", () => {
  const falls = /\.substitute(?:_in_callbacks)?\([^;]*?\)\)?\s*\.unwrap_or(?:_else)?\(/s;
  const rust = (dir: string) => files(dir).filter((file) => file.endsWith(".rs"));
  expect([...rust("crates/rust-js-lower/src"), ...rust("crates/rust-js-mir/src"), "src/pipeline.rs", ...rust("src/pipeline"), ...rust("crates/rust-js-program/src/js"), ...rust("crates/rust-js-program/src/prepare")].filter((file) => falls.test(read(file)))).toEqual([]);
  // The test sees the fallback written as it was.
  expect(falls.test("(target.substitute(&|v| (v == name).then(|| held.clone()))).unwrap_or(target)")).toBe(true);
});


// A template's interpolation runs nothing (ADR 1138): what may run code
// where it's shown is called, a class's `p.toString()`, as the crate's
// writer is, and a binding's JS value of any shape `$shown(v)`, whose
// `toString` may run anything and which a minifier keeps in place. The one
// maker of a bare \`${v}\` of a value, `shown_text`, is called only where `v`
// is text, a number or a `bool`: `binding_text`'s `js::shown` value of one
// (`Known::Plain`), and an untagged enum's value, whose variants each hold
// a string, an integer, a `bool` or a `char` (`writes_each_value`).
test("a bare template value is made only of text, a number or a bool", () => {
  const callers = [...files("crates/rust-js-lower/src"), ...files("crates/rust-js-mir/src"), "src/pipeline.rs", ...files("src/pipeline").filter((file) => file.endsWith(".rs"))].flatMap((file) =>
    read(file)
      .split("\n")
      .filter((line) => /\bshown_text\(/.test(line) && !/fn shown_text\(/.test(line) && !/is_shown_text\(/.test(line))
      .map((line) => `${file}: ${line.trim()}`),
  );
  expect(callers.sort()).toEqual([
    "crates/rust-js-lower/src/display.rs: true => shown_text(value),",
    "crates/rust-js-lower/src/display/written.rs: return Ok(shown_text(value));",
    "crates/rust-js-lower/src/format_spec.rs: return Ok(super::display::shown_text(value));",
  ]);
  // Each beside the question that makes it plain.
  const display = read("crates/rust-js-lower/src/display.rs");
  expect(display).toMatch(/match value\.facts\.has\(js::Known::Plain\) \{\n\s*true => shown_text\(value\),/);
  for (const file of ["crates/rust-js-lower/src/display/written.rs", "crates/rust-js-lower/src/format_spec.rs"]) {
    expect(read(file)).toMatch(/self\.displays_its_value\(ty\)\s*\{\n(?:\s*\/\/.*\n)*\s*return Ok\((?:super::display::)?shown_text\(value\)\);/);
  }
  expect(read("crates/rust-js-lower/src/untagged/displayed.rs")).toContain("if !(self.is_string_like(shown) || shown.is_integral() || shown.is_bool()) {");
});

// Whether an iterator has its own method, not `$Steps.prototype`'s default,
// is asked in one place, `$ownMethod` (crates/rust-js-program/src/runtime/steps.js, #2000): 13
// readings in seven files had each asked `Object.hasOwn` of a step's name.
test("the runtime asks whether an iterator has its own method by `$ownMethod` alone", () => {
  const steps = /Object\.hasOwn\([^,]+, "(next|back|advanceBy|advanceBackBy|nth|nthBack|fold|rfold|tryFold|tryRfold|sizeHint|len|last|count)"\)/;
  const asking = readdirSync(join(root, "crates/rust-js-program/src/runtime"))
    .filter((name) => name.endsWith(".js"))
    .filter((name) => steps.test(read(`crates/rust-js-program/src/runtime/${name}`)));
  expect(asking).toEqual([]);
  expect(read("crates/rust-js-program/src/runtime/steps.js")).toContain("function $ownMethod(it, step) {\n  return Object.hasOwn(it, step);\n}");
});

// A guarded command is spawned one way, its options spread whole into the
// spawn, `Bun.spawn({ ...guarded(cmd), cwd, env })`: its guard pipe's end
// is the command's fd 3, and a watcher given none kills the command as it
// starts. And only test/child.ts writes the watcher (#2637).
test("a guarded command is spawned as `Bun.spawn({ ...guarded(cmd), cwd, env })`, its watcher test/child.ts' alone", () => {
  const sources = ["scripts", "test", "tooling"]
    .flatMap(files)
    .filter((file) => /\.(ts|js|mjs)$/.test(file) && !file.startsWith("test/corpus/") && !file.startsWith("scripts/mutations/"));
  // Each call, a spread's too, not a method's of another name, `lib.guarded(`.
  const calls = (text: string) => text.match(/(?:^|[^\w$.]|\.\.\.)guarded\(/gm)?.length ?? 0;
  const spread = (text: string) => text.match(/Bun\.spawn(?:Sync)?\(\{\s*\.\.\.guarded\(/g)?.length ?? 0;
  const users = sources.filter((file) => file === "test/child.ts" || /import \{[^}]*\bguarded\b[^}]*\} from "(\.\/|\.\.\/test\/)child"/.test(read(file)));
  expect(users.length).toBeGreaterThanOrEqual(3);
  expect(users.filter((file) => calls(read(file)) !== spread(read(file)))).toEqual([]);
  expect(sources.filter((file) => !["test/child.ts", "test/architecture.test.ts"].includes(file) && read(file).includes("kill -9 -$$"))).toEqual([]);
});
