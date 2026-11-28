// A `TypeId`'s key across crates (ADR 0331, amended): each crate's JS keys
// a type as every other crate's does, and two types apart where Rust
// does. Split from crates.test.ts by concept (#1334).

import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { printed } from "./crates";
import { buildCompiler, compiler, fixture, programFlags, run } from "./support";

beforeAll(buildCompiler, 600_000);

// A `TypeId`'s key carries the crate of each of its type's parts, one an
// occurrence, in order, each crate's whole stable id (#2646): two crates
// named `sealed`, a program's two versions of one, each of whose `X`s
// prints `sealed::X`. Its key listed each crate once, so `(v1::X, v2::X,
// v1::X)` and `(v1::X, v2::X, v2::X)` were one type in JS, and natively
// two.
test("two types whose parts differ only in which of two crates of one name each is from have two TypeIds", () => {
  const dir = fixture("crates-type-ids-by-occurrence");
  writeFileSync(join(dir, "sealed.rs"), "pub struct X;\n\npub struct Y;\n");
  writeFileSync(join(dir, "app.rs"), `use std::any::TypeId;

fn same<A: 'static, B: 'static>() -> bool {
    TypeId::of::<A>() == TypeId::of::<B>()
}

pub fn main() {
    println!("{}", same::<v1::X, v2::X>());
    println!("{}", same::<(v1::X, v2::X, v1::X), (v1::X, v2::X, v2::X)>());
    println!("{}", same::<(v1::X, v2::Y, v1::Y), (v1::X, v2::Y, v2::Y)>());
    println!("{}", same::<Vec<(v1::X, v2::X, v1::X)>, Vec<(v1::X, v2::X, v2::X)>>());
    println!("{}", same::<(v1::X, v2::X, v1::X), (v1::X, v2::X, v1::X)>());
}
`);
  const versions = ["one", "two"];
  const externs = (built: (version: string) => string) => versions.flatMap((version, i) => ["--extern", `v${i + 1}=${built(version)}`]);
  // Natively, each version an rlib of its own `-C metadata`.
  const rlib = (version: string) => join(dir, "native", version, "libsealed.rlib");
  for (const version of versions) {
    mkdirSync(join(dir, "native", version), { recursive: true });
    run(["rustc", ...programFlags("2024"), "--crate-type=rlib", "--crate-name=sealed", `-Cmetadata=${version}`, join(dir, "sealed.rs"), "-o", rlib(version)]);
  }
  const main = join(dir, "native", "main.rs");
  writeFileSync(main, "fn main() {\n    app::main();\n}\n");
  run(["rustc", ...programFlags("2024"), "--crate-type=rlib", "--crate-name=app", join(dir, "app.rs"), "-o", join(dir, "native", "libapp.rlib"), ...externs(rlib)]);
  run(["rustc", ...programFlags("2024"), main, "-o", join(dir, "native", "program"), "--extern", `app=${join(dir, "native", "libapp.rlib")}`,
    ...versions.flatMap((version) => ["-L", `dependency=${join(dir, "native", version)}`])]);
  const native = run([join(dir, "native", "program")]);
  expect(native).toBe("false\nfalse\nfalse\nfalse\ntrue\n");
  // In JS, each version a library of its own.
  const lib = (version: string) => join(dir, "js", version);
  for (const version of versions) {
    run([compiler, join(dir, "sealed.rs"), "-o", join(lib(version), "lib.js"), "--library", "--manifest", join(lib(version), "lib.manifest.json"),
      "--", "--edition=2024", "--crate-type=lib", "--crate-name=sealed", `-Cmetadata=${version}`, `--emit=metadata=${join(lib(version), "libsealed.rmeta")}`]);
  }
  const app = join(dir, "js", "app", "lib.js");
  run([compiler, join(dir, "app.rs"), "-o", app, ...versions.flatMap((version) => ["--dependency", join(lib(version), "lib.manifest.json")]),
    "--", "--edition=2024", "--crate-name=app", ...externs((version) => join(lib(version), "libsealed.rmeta")),
    ...versions.flatMap((version) => ["-L", `dependency=${lib(version)}`])]);
  expect(printed(app)).toBe(native);
}, 300_000);
