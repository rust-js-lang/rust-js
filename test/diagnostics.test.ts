import { beforeAll, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync } from "./child";
import { buildSerde } from "./serde-crate";
import { buildCompiler, buildReact, compiler, fixture, root, run, target } from "./support";

beforeAll(buildCompiler, 600_000);

for (const [name, source, message, crate] of [
  ["type error", 'pub fn f() -> i32 { "wrong" }', "mismatched types"],
  // A library that asks no address holds what its generic code lends from
  // std's storage as no handle on its place, so a raw pointer it makes of
  // one, for a consumer that may ask its address, is refused where it's
  // made, never an address made up (#1474).
  ["a raw pointer to a &mut lent from std's storage, asking no address", "pub fn once_ptr<T>(c: &mut std::cell::OnceCell<T>) -> *mut T { match c.get_mut() { Some(x) => x as *mut T, None => std::ptr::null_mut() } }", "a raw pointer to what a `&mut` refers to, which JS holds in a box of a copy"],
  // What a guard `Ref::map` or `RefMut::map` gave lends of a number, JS
  // holds apart from its cell: of a closure whose result is no reborrow of
  // fields of what it's given, `|v| &v[0]`, no place it carries, so a
  // pointer to it made in the body that maps it, in a crate that asks an
  // address, is refused (#2650).
  ["a raw pointer to what a Ref::map guard lends", "use std::cell::{Ref, RefCell};\npub fn f(c: &RefCell<Vec<u32>>) -> usize { let m = Ref::map(c.borrow(), |v| &v[0]); &*m as *const u32 as usize }", "a raw pointer to what a guard `Ref::map` or `RefMut::map` gave lends, in a crate that asks an address, which JS holds apart from its cell, a place on no record (#2650)"],
  ["a raw pointer to what a RefMut::map guard lends", "use std::cell::{RefCell, RefMut};\npub fn f(c: &RefCell<Vec<u32>>) -> usize { let mut m = RefMut::map(c.borrow_mut(), |v| &mut v[0]); &mut *m as *mut u32 as usize }", "a raw pointer to what a guard `Ref::map` or `RefMut::map` gave lends, in a crate that asks an address, which JS holds apart from its cell, a place on no record (#2650)"],
  // A box held apart, in a crate with a raw pointer to what it holds,
  // given to a body `@rust-js/std` compiled, `Peekable`'s, which may hold
  // it as its value: refused, as a library's export is; std's own `map`,
  // a JS iterator's, is no crossing (#2717, #2750).
  ["a Box held apart given to a body @rust-js/std compiled", "pub fn f() -> bool { let x = 1u8; let p = &x as *const u8; let v = vec![Some(Box::new(1u8))]; let mut it = v.iter().peekable(); it.peek().is_some() && !p.is_null() }", "a `std::boxed::Box<u8>` crossing to another crate's JS, std's body `@rust-js/std` compiled"],
  // A pointer made of what `Option::as_mut()` lends, a cell made at each
  // call: two pointers to one place would differ, so it's refused (#1497,
  // #1502).
  // Of an `Option` reached through another's `as_mut`, no local's own place,
  // whose handle would be made again at each call: refused, never two
  // pointers to one place that differ (#1502, #1513).
  ["a raw pointer to what Option::as_mut lends through another's", "pub fn f() -> bool { let mut alone = Some(Some(10u32)); let one = &raw mut *(*alone.as_mut().unwrap()).as_mut().unwrap(); let two = &raw mut *(*alone.as_mut().unwrap()).as_mut().unwrap(); one as usize == two as usize }", "which JS holds in a cell made at each call, a place on no record (#1513)"],
  ["a raw pointer to what Option::as_mut lends", "pub fn f(o: &mut Option<Option<(u8, u32)>>) -> bool { let at = &raw const *o.as_mut().unwrap(); at == &raw const *o.as_mut().unwrap() }", "a raw pointer to what a `&mut` a call lends refers to, `o.as_mut()`'s, which JS holds in a cell made at each call, a place on no record (#1513)"],
  // A `Vec` whose own address is taken, moved: JS holds its header and
  // items as one object, so a copy would be another's items and the same
  // object the same address (#1551).
  ["a HashMap whose address is taken, moved", "use std::collections::HashMap;\npub fn f() -> bool { let m = HashMap::<u8, u8>::new(); let at = &raw const m as usize; let k = m; at == &raw const k as usize }", "a value of std's type whose address is taken, moved, which JS holds in a form of its own, a `Vec` as one object with its items: a copy would be another's, and the same object has the same address (#1551)"],
  ["a Vec whose address is taken, moved", "pub fn f() -> bool { let v = vec![1u8, 2]; let at = &raw const v as usize; let k = v; at == &raw const k as usize }", "a value of std's type whose address is taken, moved, which JS holds in a form of its own, a `Vec` as one object with its items: a copy would be another's, and the same object has the same address (#1551)"],
  // An object std lends from inside its receiver in a `$some` box, a
  // `OnceCell` of an `Option` of a struct's, in a crate that asks that
  // type's address, is no record's: refused (#1513), where one held as the
  // object is recorded as stored in its slot (#1475).
  ["a get_mut of a boxed object lent beside its address", "use std::cell::OnceCell;\n#[repr(C)] pub struct P(u8, u32);\npub fn f(o: &mut OnceCell<Option<P>>, p: P) -> usize { let at = &raw const p as usize; if let Some(q) = o.get_mut().unwrap() { q.0 += 1; } at }", "`std::cell::OnceCell::<T>::get_mut` in a crate that asks an address (#1513)"],
  // A std iterator adapter's `Debug`, the std package's compiled body, of
  // parts whose `Debug` may print and stop part-way, where a `catch_unwind`
  // may catch the panic: the line keeps what the parts before it wrote,
  // `Rev { iter: `, which its JS, making its text whole, can't (#1633).
  ["a Rev's Debug of what may print and panic where it may be caught", "use std::fmt;\npub struct Loud(pub u8);\nimpl fmt::Debug for Loud { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { print!(\"!\"); assert!(self.0 < 3); write!(f, \"L\") } }\npub fn f(v: std::iter::Rev<std::vec::IntoIter<Loud>>) -> bool { std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || println!(\"{:?}\", v))).is_err() }", "`{:?}` of a `std::iter::Rev<std::vec::IntoIter<Loud>>` whose part `Loud`'s `Debug` may stop part-way where a `catch_unwind` may catch it, as Rust's stdout keeps what the parts before it wrote, where its compiled `Debug` makes its text whole (#1633)"],
  // Which writers may stop part-way, past what never unwinds but through
  // what it shows (#1496): a builder's `entries`, which steps an iterator;
  // an `fmt::Write` of the crate's; a `dyn Debug` read from a field; and a
  // helper the writer calls that shows what may stop.
  ["borrow error", 'pub fn f() -> i32 { let mut x = 1; let r = &x; x = 2; *r }', "borrowed"],
  ["unsupported type", 'pub fn f(x: *const str) -> *const str { x }', "does not support addressable memory yet: values of type `*const str`"],
  // A `const { .. }` block's type is its value's, not its placeholder's.
  ["a const block of a static's dyn", 'trait T { fn get(&self) -> u32; }\nstruct A(u32);\nimpl T for A { fn get(&self) -> u32 { self.0 } }\nstatic S: A = A(1);\npub fn f() -> u32 { let x = [const { &S as &dyn T }; 1]; x[0].get() }', "does not support constants of type `&dyn T`"],
  // ADR 0122: an `f32`'s bits aren't yet: a NaN's payload is JS's to keep or not.
  // ADR 0390: addressable memory, which JavaScript has none of, says so.
  // ADR 0408: plain data is its numbers; a reference's bytes are an address.
  ["a transmute of a reference", "pub fn f(x: &u32) -> usize { unsafe { std::mem::transmute(x) } }", "does not support addressable memory yet: a `transmute` of `&u32` as `usize`, which aren't numbers alone"],
  // A type only a caller knows, whose variant no test of the value tells
  // (#1014): the constant `0` it was said the same of every one.
  ["a discriminant in generic code", "pub fn same<T>(a: &T, b: &T) -> bool { std::mem::discriminant(a) == std::mem::discriminant(b) }", "does not support `mem::discriminant` of a type only a caller knows"],
  // Whether arguments made in another function were made with a value to
  // format, which makes their `as_str()` `None`, nothing here says (#1091).
  ["as_str() of arguments made elsewhere", "pub fn f(a: std::fmt::Arguments<'_>) -> Option<&'static str> { a.as_str() }", "`as_str()` of a `fmt::Arguments` made in another function"],
  ["a zeroed std struct", "pub fn f() -> std::time::Duration { unsafe { std::mem::zeroed() } }", "does not support a zeroed `std::time::Duration`, which may be no value of it"],
  ["a zeroed std wrapper", "pub fn f() -> std::num::Wrapping<u32> { unsafe { std::mem::zeroed() } }", "does not support a zeroed `std::num::Wrapping<u32>`, which may be no value of it"],
  // ADR 0407: a raw pointer is a handle on its place; what reads memory by where it is isn't JS's.
  // Its address is a number of rust-js's own (ADR 0562).
  ["a pointer to text", "pub fn f(s: &str) -> *const str { s as *const str }", "does not support addressable memory yet: values of type `*const str`"],
  ["an IntoFuture of the crate's given to generic code", "use std::future::{IntoFuture, Ready, ready};\npub struct F;\nimpl IntoFuture for F { type Output = u32; type IntoFuture = Ready<u32>; fn into_future(self) -> Ready<u32> { ready(1) } }\nasync fn g<T: IntoFuture<Output = u32>>(t: T) -> u32 { t.await }\npub async fn h() -> u32 { g(F).await }", "does not support `F` where any `IntoFuture` goes yet: its `IntoFuture` is the crate's own"],
  ["a held cloned() of items that need a clone, folded from its back", "pub struct D(pub u32);\nimpl Clone for D { fn clone(&self) -> D { D(self.0) } }\nimpl Drop for D { fn drop(&mut self) {} }\npub fn f(items: &[D], g: D) -> u32 { items.iter().cloned().rfold(0, move |a, x| { let _g = &g; a + x.0 }) }", "does not support a `std::iter::Cloned<std::slice::Iter<'_, D>>` as a `DoubleEndedIterator`"],
  ["a ManuallyDrop of what's refused", "pub fn f(x: std::mem::ManuallyDrop<*const str>) -> std::mem::ManuallyDrop<*const str> { x }", "does not support addressable memory yet: values of type `*const str`"],
  // A struct's pointer as a field's that rustc doesn't lay at its offset 0 (ADR 0562).
  ["a struct's pointer as a later field's", "#[repr(C)] pub struct R { name: String, n: u32 }\npub fn f(p: *const R) -> u32 { unsafe { *(p as *const u32) } }", "does not support addressable memory yet: a pointer read as another type's"],
  ["a pointer into a subslice's copy", "pub fn f() -> bool { let x = [1u8, 2, 3]; let [_, ref y @ ..] = x; let p = &y[0] as *const u8; p.is_null() }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["a pointer to a constant", "const C: &u8 = &1;\npub fn f() -> bool { let p = C as *const u8; p.is_null() }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["a pointer through a &mut", "pub fn f(r: &mut u32) { let p: *mut u32 = r; unsafe { *p += 1 } }", "does not support addressable memory yet: a raw pointer to what a `&mut` refers to, which JS holds in a box of a copy: a function whose signature has a raw pointer in its result or another parameter is given its place's pointer (ADR 1114, #1283)"],
  // A refusal an open issue, or a decision, covers names it (guide
  // limitations.md): another thread's start, of the one thread a program
  // has (ADR 1126).
  ["a thread's spawn", "pub fn f() -> u32 { std::thread::spawn(|| 5).join().unwrap() }", "does not support calling `std::thread::spawn` (ADR 1126) yet"],
  // A box's, held apart where a pointer may point at it, is a place of its
  // own since #2717 (test/corpus/address_of_what_a_box_of_a_number_holds.rs).
  ["a pointer to a value an option holds", "pub fn f(x: Option<u32>) -> bool { let p: *const u32 = x.as_ref().unwrap(); p.is_null() }", "does not support addressable memory yet: a raw pointer to this place"],
  // A `pub use` of what has JS but no module of rust-js's to be re-exported
  // from, and of a module's every name, refused, not left out (ADR 0240, amended).
  // Each of a glob's names is re-exported (rd153); a module among them,
  // whose namespace it would be, refused.
  ["a pub use of every name of a module, of a class", "mod m {\n    #[rust_js::class]\n    pub struct C {\n        pub n: u32,\n    }\n    #[rust_js::class]\n    impl C {\n        pub fn new(n: u32) -> C { C { n } }\n    }\n}\npub use m::*;\npub fn f() -> u32 { m::C::new(1).n }", "does not support a `pub use` of every name of a module, of its class `C` yet: `pub use` each of its names that has JS by its name"],
  ["fields that are one JS property", 'pub struct P { pub first: u32, #[rust_js::name = "first"] pub other: u32 }\npub fn f(p: &P) -> u32 { p.first + p.other }', "both `first` in JS"],
  // A field whose JS name is `__proto__` would set or read its object's
  // prototype where it isn't the object's own (rd754): of each kind.
  ["a struct's field named __proto__", "pub struct P { pub __proto__: Option<u32> }\npub fn f(p: &P) -> bool { p.__proto__.is_none() }", "a field whose JS name is `__proto__`, `__proto__` of `P`, sets or reads its object's prototype"],
  ["a field given the JS name __proto__", 'pub struct P { #[rust_js::name = "__proto__"] pub linked: u32 }\npub fn f(p: &P) -> u32 { p.linked }', "a field whose JS name is `__proto__`, `linked` of `P`"],
  ["a variant's field named __proto__", "pub enum E { A { __proto__: u32 }, B(u32) }\npub fn f(e: &E) -> u32 { match e { E::A { __proto__ } | E::B(__proto__) => *__proto__ } }", "a field whose JS name is `__proto__`, `__proto__` of `E::A`"],
  ["a union's field named __proto__", "pub union U { pub __proto__: u32, pub other: i32 }\npub fn f(u: &U) -> u32 { unsafe { u.__proto__ } }", "a field whose JS name is `__proto__`, `__proto__` of `U`"],
  ["a class's field named __proto__", "#[rust_js::class]\npub struct C { __proto__: Option<u32> }\n#[rust_js::class]\nimpl C {\n    pub fn new() -> Self { C { __proto__: None } }\n    pub fn get(&self) -> Option<u32> { self.__proto__ }\n}", "a field whose JS name is `__proto__`, `__proto__` of `C`"],
  ["an ES class's field named __proto__", "#[rust_js::class(es)]\npub struct C { __proto__: u32 }\n#[rust_js::class]\nimpl C {\n    pub fn new() -> Self { C { __proto__: 1 } }\n    pub fn get(&self) -> u32 { self.__proto__ }\n}", "a field whose JS name is `__proto__`, `__proto__` of `C`"],
  // A module that exports `then` is a thenable, which `import()` of it
  // calls (#1068, ADR 1106): of each way a module exports a name.
  ["a function exported as then", "pub fn then(n: u32) -> u32 { n + 1 }", "`then` is exported as `then` in JS, which makes its module a thenable"],
  ["a function given the JS name then", '#[rust_js::name = "then"]\npub fn chained(n: u32) -> u32 { n + 1 }', "`chained` is exported as `then` in JS"],
  ["a static exported as then", "#[allow(non_upper_case_globals)]\npub static then: u32 = 1;", "`then` is exported as `then` in JS"],
  ["a module's own function by a pub use as then", "pub fn own(n: u32) -> u32 { n + 1 }\npub use self::own as then;", "`own`, by its `pub use`, is exported as `then` in JS"],
  ["another module's function by a pub use as then", "mod inner { pub fn step(n: u32) -> u32 { n * 2 } }\npub use inner::step as then;", "a `pub use` of `step` is exported as `then` in JS"],
  // A binding's nullable parameter is one of its own, an `Option` (ADR 0275).
  ["a nullable parameter that isn't an Option", '#[rust_js::link_name = "f"]\n#[rust_js::nullable(n)]\npub fn f(n: u32) {}', "names no parameter of this function that's an `Option`"],
  // A `pub` thread-local is made as its module loads, as JS's importers
  // read an `export const`; one whose initializer runs or reads what may
  // not be made yet then is refused (ADR 0037, amended; React port gap rd51).
  ["a pub thread-local of a module in an import cycle", "pub mod a {\n    thread_local! {\n        pub static NAME: String = Some(()).map(|()| crate::b::named()).unwrap_or_default();\n    }\n    pub fn base() -> &'static str {\n        \"a\"\n    }\n}\npub mod b {\n    pub fn named() -> String {\n        crate::a::base().to_owned()\n    }\n}", "does not support a `pub` thread-local whose initializer runs or reads `b` as its module loads, in an import cycle with `a` yet: it's made as its module loads, as JS's `export const` is, and that module may not have loaded yet"],
  ["a pub thread-local that reads itself", "thread_local! {\n    pub static N: u32 = M.with(|m| *m);\n    static M: u32 = twice();\n}\nfn twice() -> u32 {\n    N.with(|n| *n) * 2\n}", "does not support a `pub` thread-local whose initializer reads itself yet: it's made as its module loads, as JS's `export const` is, so it would read itself before it's made"],
  ["a pub thread-local that reads itself through another's initializer", "thread_local! {\n    pub static N: u32 = twice();\n    static M: u32 = N.with(|n| *n) + 1;\n}\nfn twice() -> u32 {\n    M.with(|m| *m) * 2\n}", "does not support a `pub` thread-local whose initializer reads itself yet"],
  ["a pub thread-local that reads one of a dyn Fn's call", "thread_local! {\n    pub static N: u32 = M.with(|m| *m);\n    static M: u32 = call(&|| 3);\n}\nfn call(f: &dyn Fn() -> u32) -> u32 {\n    let fs = [f];\n    fs[0]()\n}", "does not support a `pub` thread-local whose initializer may run what rust-js can't follow yet"],
  ["a pub thread-local of a dyn Fn's call", "thread_local! {\n    pub static N: u32 = call(&|| 3);\n}\nfn call(f: &dyn Fn() -> u32) -> u32 {\n    let fs = [f];\n    fs[0]()\n}", "does not support a `pub` thread-local whose initializer may run what rust-js can't follow yet"],
  // A `dyn Fn` is what its call gave it (rd542): a closure of it that reads the thread-local is its reading itself.
  ["a pub thread-local whose dyn Fn reads it", "thread_local! {\n    pub static N: u32 = call(&|| N.with(|n| *n));\n}\nfn call(f: &dyn Fn() -> u32) -> u32 {\n    f()\n}", "does not support a `pub` thread-local whose initializer reads itself"],
  ["a pub thread-local of a dyn Fn std calls", "thread_local! {\n    pub static N: u32 = call(&|x| x + 1);\n}\nfn call(f: &dyn Fn(u32) -> u32) -> u32 {\n    Some(3).map(f).unwrap_or(0)\n}", "does not support a `pub` thread-local whose initializer may run what rust-js can't follow yet"],
  // A clone of a closure runs the clones of what it captured (rd542): one of the crate's that reads the thread-local is its reading itself.
  ["a pub thread-local whose closure's clone reads it", "pub struct Tag;\nimpl Clone for Tag {\n    fn clone(&self) -> Self {\n        N.with(|_| ());\n        Tag\n    }\n}\nthread_local! {\n    pub static N: Box<dyn Fn() -> u32> = made();\n}\nfn made() -> Box<dyn Fn() -> u32> {\n    let tag = Tag;\n    let f = move || {\n        let _ = &tag;\n        1\n    };\n    Box::new(f.clone())\n}", "does not support a `pub` thread-local whose initializer reads itself"],
  // And one made then would show, where Rust makes it at its first use: its
  // initializer prints, may panic, reads what a function may change after
  // the modules load, or changes what one may read (#554, ADR 1006, amended).
  ["a pub thread-local whose initializer prints", 'thread_local! {\n    pub static N: u32 = noisy();\n}\nfn noisy() -> u32 {\n    println!("made");\n    3\n}', "does not support a `pub` thread-local whose initializer prints, in `noisy` yet: JS's importers read it as an `export const`, made as its module loads, where Rust makes it at its first use: make it `pub(crate)`, made where it's first used, and export a `pub fn` that reads it"],
  ["a pub thread-local whose initializer may panic", 'thread_local! {\n    pub static N: u32 = checked(2);\n}\nfn checked(n: u32) -> u32 {\n    if n == 0 {\n        panic!("none");\n    }\n    n\n}', "does not support a `pub` thread-local whose initializer may panic, in `checked` yet"],
  ["a pub thread-local that reads what a function changes", "use std::cell::Cell;\nthread_local! {\n    static LEN: Cell<u32> = const { Cell::new(1) };\n    pub static N: u32 = LEN.get() * 2;\n}\npub fn grow() {\n    LEN.set(5);\n}", "does not support a `pub` thread-local whose initializer reads `LEN`, which `grow` may change after the modules load yet"],
  ["a pub thread-local that changes what a function reads", "use std::cell::Cell;\nthread_local! {\n    static COUNT: Cell<u32> = const { Cell::new(0) };\n    pub static N: u32 = next();\n}\nfn next() -> u32 {\n    COUNT.set(COUNT.get() + 1);\n    COUNT.get()\n}\npub fn count() -> u32 {\n    COUNT.get()\n}", "does not support a `pub` thread-local whose initializer changes `COUNT`, which `count` may read after the modules load yet"],
  ["a pub thread-local of a dyn Fn lent mutably", "thread_local! {\n    pub static N: u32 = call(&|| 3);\n}\nfn call(f: &dyn Fn() -> u32) -> u32 {\n    let mut g = f;\n    let r = &mut g;\n    *r = &|| 4;\n    g()\n}", "does not support a `pub` thread-local whose initializer may run what rust-js can't follow yet"],
  // A `Cell` or a `RefCell` of one is (ADRs 0772, 0863); of a number isn't.
  ["a nullable field that isn't an Option", "pub struct Task {\n    #[rust_js::nullable]\n    pub callback: std::cell::RefCell<u32>,\n}", "is of a field that's an `Option`"],
  // #849: a `Vec`'s `extend` by the crate's own hint asks it as the `Vec`
  // fills, which its capacity decides: kept as std grows it in a crate that
  // does so (#1180); generic code's of a crate that doesn't, refused at the
  // call that gives it the `Vec`.
  ["generic code's extend of a Vec its caller gives", "struct Loud(u32);\nimpl Iterator for Loud {\n    type Item = u32;\n    fn next(&mut self) -> Option<u32> { if self.0 == 0 { None } else { self.0 -= 1; Some(self.0) } }\n    fn size_hint(&self) -> (usize, Option<usize>) { println!(\"hint\"); (0, None) }\n}\nfn fill<C: Extend<u32>>(c: &mut C) {\n    c.extend(Loud(3));\n}\npub fn f() -> usize {\n    let mut v = Vec::new();\n    fill(&mut v);\n    v.len()\n}", "a call giving generic code a `Vec`, a `VecDeque` or a `BinaryHeap` to `extend`"],
  ["generic code's extend relayed to the caller that knows its types", "struct Loud(u32);\nimpl Iterator for Loud {\n    type Item = u32;\n    fn next(&mut self) -> Option<u32> { if self.0 == 0 { None } else { self.0 -= 1; Some(self.0) } }\n    fn size_hint(&self) -> (usize, Option<usize>) { println!(\"hint\"); (0, None) }\n}\nfn fill<C: Extend<u32>, I: IntoIterator<Item = u32>>(c: &mut C, i: I) {\n    c.extend(i);\n}\nfn outer<I: IntoIterator<Item = u32>>(i: I) -> usize {\n    let mut v = Vec::new();\n    fill(&mut v, i);\n    v.len()\n}\npub fn f() -> usize {\n    outer(Loud(3))\n}", "a call giving generic code a `Vec`, a `VecDeque` or a `BinaryHeap` to `extend`"],
  ["generic code's extend in a closure of a Vec its caller gives", "struct Loud(u32);\nimpl Iterator for Loud {\n    type Item = u32;\n    fn next(&mut self) -> Option<u32> { if self.0 == 0 { None } else { self.0 -= 1; Some(self.0) } }\n    fn size_hint(&self) -> (usize, Option<usize>) { println!(\"hint\"); (0, None) }\n}\nfn fill<C: Extend<u32>>(c: &mut C) {\n    (0..1).for_each(|_| c.extend(Loud(3)));\n}\npub fn f() -> usize {\n    let mut v = Vec::new();\n    fill(&mut v);\n    v.len()\n}", "a call giving generic code a `Vec`, a `VecDeque` or a `BinaryHeap` to `extend`"],
  // #1180: in a crate that reads a capacity, a `Vec` grown by an iterator
  // whose JS hint hasn't std's lower bound, a string's `chars()`'s, by which
  // std grows it; and a bound's `extend` of a `Vec<T>` whose items' size is
  // a type parameter's, which its dictionary isn't given.
  // Of a `skip(n)` of a string's `chars()`, JS's own `drop(n)` of `$chars`,
  // which keeps no hint, where `chars()` itself is std's (#1316).
  ["a Vec collected of chars where a capacity is read", "pub fn f(s: &str) -> usize {\n    let v: Vec<char> = s.chars().skip(1).collect();\n    v.capacity()\n}", "whose lower bound JS's doesn't have"],
  // A slice's split by a predicate of std's, the array of its pieces, whose
  // hint's lower bound is 1 where JS counts (a string's is std's, #1180's
  // (3)); one by a predicate that runs code is std's `Split`, its hint std's
  // (#1501).
  // A slice's split is std's now, its lower bound at most 1 (#1892); a
  // string's `chars()` stepped by `step_by(n)` isn't, which JS's own adapter
  // knows no hint of.
  // A slice's `chunk_by(..)` of a function that runs no code, the array of
  // its chunks, which JS counts, isn't taken for std's lower bound.
  ["a Vec collected of a slice's chunk_by where a capacity is read", "pub fn f(v: &[u8]) -> usize {\n    let w: Vec<&[u8]> = v.chunk_by(u8::eq).collect();\n    w.capacity()\n}", "whose lower bound JS's doesn't have"],
  ["a Vec collected of a string's chars stepped by step_by where a capacity is read", "pub fn f(s: &str) -> usize {\n    let w: Vec<char> = s.chars().step_by(2).collect();\n    w.capacity()\n}", "whose lower bound JS's doesn't have"],
  // A chain's part that's neither exact-sized nor std's lower bound in JS, a
  // string's `chars()` skipped, which JS's own adapters know no hint of
  // (#1200, #1216).
  ["a Vec collected of a chain of a skip where a capacity is read", "pub fn f(s: &str) -> usize {\n    let v: Vec<char> = s.chars().skip(1).chain(\"ab\".chars()).collect();\n    v.capacity()\n}", "whose lower bound JS's doesn't have"],
  // An `unzip()`'s sides, reserved its source's lower bound, as a collect
  // grows by it (#2405).
  ["a Vec unzipped of chars where a capacity is read", "pub fn f(s: &str) -> usize {\n    let (a, _b): (Vec<char>, Vec<u32>) = s.chars().skip(1).map(|c| (c, c as u32)).unzip();\n    a.capacity()\n}", "whose lower bound JS's doesn't have"],
  ["a bound's extend of a Vec of a type parameter's items where a capacity is read", "fn fill<C: Extend<T>, T>(c: &mut C, x: T) {\n    c.extend(Some(x));\n}\npub fn f<T>(x: T) -> usize {\n    let mut v = Vec::new();\n    fill(&mut v, x);\n    v.capacity()\n}", "whose items' size std grows it by, a type parameter's"],
  // #470: a nullable `Option<Option<T>>` field is set whole.
  ["a &mut of a nullable Option of an Option", "pub struct Init {\n    #[rust_js::nullable]\n    pub mid: Option<Option<u32>>,\n}\npub fn f(init: &mut Init) { if let Some(mid) = &mut init.mid { *mid = None; } }", "set the field whole, `s.field = Some(None)`"],
  // An `Option` field's `None` is left out where it's made already (ADR 0810).
  ["an optional field that isn't nullable", "pub struct Context {\n    #[rust_js::optional]\n    pub renderer: Option<u32>,\n}", "`#[rust_js::optional]` is of a cell, a `Cell<Option<T>>`"],
  ["a lazy parameter that isn't there", '#[rust_js::link_name = "f"]\n#[rust_js::lazy(init)]\npub fn f(initial: impl FnOnce() -> u32) {}', "`#[rust_js::lazy(init)]` names no parameter of this function"],
  ["a nullable parameter that isn't there", '#[rust_js::link_name = "f"]\n#[rust_js::nullable(m)]\npub fn f(n: Option<u32>) {}', "`#[rust_js::nullable(m)]` names no parameter"],
  // A discriminated union's variants are named fields beside its tag (ADR 0284).
  ["a tagged enum's tuple variant", '#[rust_js::tag = "kind"]\npub enum E { A(u32) }\npub fn f() -> E { E::A(1) }', "has a tuple variant, whose fields have no names"],
  // Only its tag may be `true` or `false`: another enum's variant is its name, a string.
  ["a boolean name of an enum's variant", 'pub enum E { #[rust_js::name = true] A, B }\npub fn f() -> E { E::A }', "`#[rust_js::name]` is a string"],
  ["a number name of a tagged enum's variant", '#[rust_js::tag = "kind"]\npub enum E { #[rust_js::name = 1] A { n: u32 }, B { n: u32 } }\npub fn f() -> E { E::A { n: 1 } }', "`#[rust_js::name]` is a string"],
  // Its `otherwise` is any other object, which a derive would take for one of its own.
  ["an otherwise variant not last", '#[rust_js::tag = "kind"]\npub enum E { #[rust_js::otherwise] O(&\'static js::JsObject), A { n: u32 } }\npub fn f() -> E { E::A { n: 1 } }', "`otherwise` variant is its last", "js"],
  ["a derive of an open union", '#[rust_js::tag = "kind"]\n#[derive(Clone)]\npub enum E { A { n: u32 }, #[rust_js::otherwise] O(&\'static js::JsObject) }\npub fn f(e: &E) -> E { e.clone() }', "deriving `Clone` of a discriminated union with an `otherwise` variant yet: it would take the object it holds", "js"],
  ["#[thread_local] static", "#![feature(thread_local)]\n#[thread_local] static N: std::cell::Cell<u32> = std::cell::Cell::new(0);\npub fn f() -> u32 { N.get() }", "does not support `#[thread_local]` statics"],
  // One to another's number is that number (ADR 0096); to another's object,
  // whose copy `ptr::eq` would tell apart, isn't yet.
  ["static holding a reference to another's object", "pub struct P { pub x: u32 }\nstatic A: P = P { x: 1 };\nstatic B: &P = &A;\npub fn f() -> u32 { B.x }", "does not support statics of type `&'static P`"],
  // `B::from_iter(items)` is `items.collect()` of an array or an iterator (ADR 0160); an `Option`'s isn't yet.
  ["from_iter of an Option", "pub fn f(o: Option<u32>) -> Vec<u32> { Vec::from_iter(o) }", "calling `std::iter::FromIterator::from_iter`"],
  // `try_fold` into a `fmt::Result`, whose `Err` is thrown (ADR 0539).
  ["try_fold into a fmt::Result", "pub struct S(pub Vec<u32>);\nimpl std::fmt::Display for S { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { self.0.iter().try_fold((), |(), x| write!(f, \"{x}\")) } }", "`try_fold` into a `fmt::Result`"],
  // A std trait's dictionary has what it's given, a `dyn Error`'s `source` (ADR 0141), and none of what else std provides.
  ["a provided method of a dyn io::Write", "pub fn f(w: &mut dyn std::io::Write) -> usize { w.write_vectored(&[]).unwrap() }", "`write_vectored` of a"],
  // A placeholder's options are given to what shows the value (ADR 0058), but a
  // `&dyn Debug` is the string it shows already, and serde_json's `fmt`s are rust-js's.
  // `ptr::eq` of a Rust value: an unchanged copy is one JS object, and a
  // number is its value, so a place's address isn't JS's (ADR 0285).
  // Text's `as_ptr()` is a copy's: compared, it'd be another's (ADR 0407).
  ["text's pointer compared", "pub fn f(a: &str, b: &str) -> bool { a.as_ptr() == b.as_ptr() }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  // Text's bytes, lent, `$utf8Bytes(s)`, are the same array of two
  // `String`s of the same text: their address isn't Rust's (#1183).
  ["text's bytes compared by ptr::eq", "pub fn f(s: &str) -> bool { std::ptr::eq(s.as_bytes(), s.as_bytes()) }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes' pointers compared", "pub fn f(a: &str, p: *const u8) -> bool { let x = a.as_bytes(); let y = x; y.as_ptr() == p }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes' pointer returned", "pub fn f(s: &str) -> *const u8 { unsafe { s.as_bytes().as_ptr().add(1) } }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes' pointer kept", "pub struct P(pub *const u8);\npub fn f(s: &str) -> P { P(s.as_bytes().as_ptr()) }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes' pointer stored in a field", "pub struct P(pub *const u8);\npub fn f(s: &str) -> P { let mut p = P(std::ptr::null()); p.0 = s.as_bytes().as_ptr(); p }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes written through", "pub fn f(s: &str) { unsafe { *(s.as_bytes().as_ptr() as *mut u8) = 1 } }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  ["text's bytes copied into", "pub fn f(s: &str, from: &[u8]) { unsafe { std::ptr::copy(from.as_ptr(), s.as_bytes().as_ptr().cast_mut(), 1) } }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  // A range's pointers, kept in it, aren't followed: refused (#1256).
  ["text's bytes' pointer range", "pub fn f(a: &str, b: &str) -> bool { a.as_bytes().as_ptr_range().start == b.as_bytes().as_ptr_range().start }", "does not support addressable memory yet: a pointer into what JS may hold a copy of"],
  // A crate's own `Future` is never lowered: no JS promise is one (ADR 0425).
  ["an await of a crate's future", "use std::{future::Future, pin::Pin, task::{Context, Poll}};\npub struct S(u32);\nimpl Future for S { type Output = u32; fn poll(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<u32> { Poll::Ready(self.0) } }\npub async fn f() -> u32 { S(1).await }", "rust-js does not support `S` as a promise yet: its `Future` is the crate's own"],
  ["a crate's future given as an F: Future", "use std::{future::Future, pin::Pin, task::{Context, Poll}};\npub struct S(u32);\nimpl Future for S { type Output = u32; fn poll(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<u32> { Poll::Ready(self.0) } }\nasync fn g<F: Future<Output = u32>>(f: F) -> u32 { f.await }\npub async fn f() -> u32 { g(S(1)).await }", "rust-js does not support `S` as a promise yet"],
  ["a pinned crate's future awaited", "use std::{future::Future, pin::Pin, task::{Context, Poll}};\npub struct S(u32);\nimpl Future for S { type Output = u32; fn poll(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<u32> { Poll::Ready(self.0) } }\npub async fn f() -> u32 { let mut s = S(1); Pin::new(&mut s).await }", "rust-js does not support `S` as a promise yet"],
  ["a crate's future as a dyn Future", "use std::{future::Future, pin::Pin, task::{Context, Poll}};\npub struct S(u32);\nimpl Future for S { type Output = u32; fn poll(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<u32> { Poll::Ready(self.0) } }\npub fn f() -> Pin<Box<dyn Future<Output = u32>>> { Box::pin(S(1)) }", "rust-js does not support `S` as a promise yet"],
  // Generic code over a `T: ?Sized` resolves a blanket impl's method where rustc calls a `dyn`'s own (ADR 0145).
  ["a type's fact of a dyn given to generic code", "trait Trait { fn foo(&self) -> &'static str; }\nimpl<T: ?Sized> Trait for T { fn foo(&self) -> &'static str { std::any::type_name::<T>() } }\nfn bar<T: ?Sized>() -> fn(&T) -> &'static str { Trait::foo }\npub fn f() -> &'static str { bar::<dyn Trait>()(&1i32) }", "a type's fact of `dyn Trait` given to generic code"],
  // A C-variadic function's last parameter gathers the rest, which nothing can come after (ADR 0428).
  ["a C-variadic function given a dictionary", "pub unsafe extern \"C\" fn shown<T: std::fmt::Display>(x: T, mut rest: ...) -> String { format!(\"{x} {}\", unsafe { rest.next_arg::<i32>() }) }\npub fn f() -> String { unsafe { shown(1u8, 2) } }", "a C-variadic function given a dictionary, a fact or a drop"],
  // An iterator's own `fold` that asks a fact of its own `B`, which the runtime's fold gives no type of; one of its impl's is given (#475).
  ["an iterator's own fold asking of its own type parameter", "struct Count(u32);\nimpl Iterator for Count {\n    type Item = u32;\n    fn next(&mut self) -> Option<u32> { if self.0 == 0 { None } else { self.0 -= 1; Some(self.0) } }\n    fn fold<B, F: FnMut(B, u32) -> B>(mut self, init: B, mut f: F) -> B { let mut acc = init; let _ = std::mem::size_of::<B>(); while let Some(x) = self.next() { acc = f(acc, x); } acc }\n}\npub fn f() -> u32 { Count(3).sum() }", "an iterator's own `fold` given a dictionary of its own type parameter"],
  // A reader of the crate's own's `read_to_string` reads of its `String`'s
  // capacity, which a JS string doesn't carry: one not provably
  // `String::new()` with nothing done to it is refused (#1297, #1261).
  ["a crate reader read into a String with text", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut s = String::from(\">\"); S.read_to_string(&mut s).unwrap(); s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a String with capacity", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut s = String::with_capacity(64); S.read_to_string(&mut s).unwrap(); s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a cleared String", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut s = String::new(); s.push('x'); s.clear(); S.read_to_string(&mut s).unwrap(); s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a String in a loop", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut s = String::new(); for _ in 0..2 { S.read_to_string(&mut s).unwrap(); } s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a String parameter", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f(mut s: String) -> String { S.read_to_string(&mut s).unwrap(); s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a String written through its reference", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut s = String::new(); let t = &mut s; t.push('x'); S.read_to_string(t).unwrap(); s }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a held String written before", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut h = (String::new(), 1); h.0.push('x'); S.read_to_string(&mut h.0).unwrap(); h.0 }", "into a `String` not provably fresh-empty"],
  ["a crate reader read into a held String made of one written", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f() -> String { let mut t = String::new(); t.push('x'); let mut h = (t, 1); S.read_to_string(&mut h.0).unwrap(); h.0 }", "into a `String` not provably fresh-empty"],
  ["a Take of a crate reader read into a String given", "use std::io::{self, Read};\npub struct S;\nimpl Read for S { fn read(&mut self, _: &mut [u8]) -> io::Result<usize> { Ok(0) } }\npub fn f(s: &mut String) { S.take(2).read_to_string(s).unwrap(); }", "into a `String` not provably fresh-empty"],
  // A `VecDeque<u8>`'s `read` and `fill_buf` read its front slice alone,
  // which a JS array has none of; nor is it generic code's reader, whose
  // dictionary would hold them (#1302).
  ["a VecDeque's read", "use std::io::Read;\npub fn f(d: &mut std::collections::VecDeque<u8>) -> usize { let mut b = [0u8; 2]; d.read(&mut b).unwrap() }", "a `VecDeque<u8>`'s `read`, which reads its front slice alone (#1302)"],
  ["a VecDeque's fill_buf", "use std::io::BufRead;\npub fn f(d: &mut std::collections::VecDeque<u8>) -> usize { d.fill_buf().unwrap().len() }", "a `VecDeque<u8>`'s `fill_buf`, which reads its front slice alone (#1302)"],
  ["a VecDeque given to generic code as a reader", "use std::io::BufRead;\nfn line<R: BufRead>(mut r: R) -> String { let mut s = String::new(); r.read_line(&mut s).unwrap(); s }\npub fn f(d: std::collections::VecDeque<u8>) -> String { line(d) }", "a `VecDeque<u8>` as generic code's `io::BufRead`, whose `read` and `fill_buf` read its front slice alone (#1302)"],
  // A `&mut` to an object is the object, whose place a one-item slice's
  // `s[0] = other` would replace (#1336).
  ["slice::from_mut of an object", "pub fn f() -> usize { let mut v = vec![1u8]; std::slice::from_mut(&mut v).len() }", "`slice::from_mut` of a `std::vec::Vec<u8>`, an object, whose place `s[0] = other` would replace (#1336)"],
  // Each refusal of an open issue names it: a value made a `dyn Iterator`
  // whose hint isn't std's as it's made, in a crate that asks one's
  // (#1563), and generic code's `BuildHasher` methods (#1482).
  ["a dyn Iterator of chars whose size_hint is asked", "pub fn f(s: &str) -> (usize, Option<usize>) { let mut x = s.chars().filter(|c| c.is_alphabetic()).map(|c| c as u32); let it: &mut dyn Iterator<Item = u32> = &mut x; it.size_hint() }", "made a `dyn Iterator` in a crate that asks a `dyn Iterator`'s `size_hint()`, as its hint isn't std's as it's made (#1563)"],
  ["a BuildHasher's method in generic code", "use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};\nfn built<B: BuildHasher>(b: &B) -> B::Hasher { b.build_hasher() }\npub fn f() -> DefaultHasher { built(&BuildHasherDefault::<DefaultHasher>::default()) }", "calling `std::hash::BuildHasher::build_hasher` (#1482)"],
  // A `BufReader`'s `{:?}` shows its buffer's fill, which is refused for now
  // (#1418).
  ["a BufReader's Debug", "use std::io::{BufReader, Cursor};\npub fn f() -> String { format!(\"{:?}\", BufReader::new(Cursor::new(vec![1u8]))) }", "which shows its inner and how much of its buffer is filled (#1418)"],
  // An `OpenOptions`' and a `Metadata`'s `{:?}` show what the OS says of
  // them, refused for now; a `File`'s is std's (#1397, #1418).
  ["a Metadata's Debug", "pub fn f(m: std::fs::Metadata) -> String { format!(\"{m:?}\") }", "`{:?}` of a `std::fs::Metadata`, which shows what the OS says of it (#1418)"],
  // A `str`'s search, `split` and its kin: std's `{:?}` shows its
  // searcher's state, which its JS, the pieces it finds, doesn't keep
  // until std's search is compiled (ADR 0060, amended, #2004).
  ["a str split's Debug", "pub fn f() -> String { format!(\"{:?}\", \"a b\".split(' ')) }", "`{:?}` of a `std::str::Split<'_, char>`, which shows std's searcher's state (#2004)"],
  ["a str matches' Debug", "pub fn f() -> String { format!(\"{:?}\", \"a b\".matches(\"a\")) }", "`{:?}` of a `std::str::Matches<'_, &str>`, which shows std's searcher's state (#2004)"],
  // A slice's `chunks_mut`, whose derived `Debug` std writes of the raw
  // slice pointer it holds, which rust-js doesn't show yet (#2293).
  ["a ChunksMut's Debug", "pub fn f(v: &mut [u8]) -> String { format!(\"{:?}\", v.chunks_mut(2)) }", "`{:?}` of a slice's `ChunksMut` yet: std's `Debug` of it shows the raw slice pointer it holds, `Pointer { addr, metadata }`, and `{:?}` of a pointer to a slice, which is the slice, isn't supported (ADR 0407, #2293)"],
  ["an OpenOptions' Debug", "pub fn f() -> String { format!(\"{:?}\", std::fs::OpenOptions::new()) }", "`{:?}` of a `std::fs::OpenOptions`, which shows what the OS says of it (#1418)"],
  // A write's result held inside what generic code has as a `Result` of its
  // type parameters, a `Vec<Result<T, E>>`'s items, `{ TAG }` there, where
  // the caller's is `undefined` or its error (#2568, split from #1416).
  ["a write's result inside generic code's Vec of Results", "use std::io::Write;\nfn first_ok<T, E>(rs: Vec<Result<T, E>>) -> Option<T> { rs.into_iter().find_map(Result::ok) }\npub fn f() -> bool { let mut v = Vec::new(); first_ok(vec![writeln!(v, \"x\")]).is_some() }", "a write's result, `std::result::Result<(), std::io::Error>`, held inside what generic code has as a `Result` of its type parameters"],
  ["a write's result read as a Result through a bound", "use std::fmt::{Debug, Write};\ntrait Get<T> { fn get(&self) -> &T; }\nimpl<T> Get<T> for T { fn get(&self) -> &T { self } }\nfn shown<T: Debug, E: Debug>(r: &impl Get<Result<T, E>>) -> String { format!(\"{:?}\", r.get()) }\npub fn f() -> String { let mut s = String::new(); shown(&write!(s, \"x\")) }", "which a bound reads as a `Result` of type parameters"],
  // One of a `&mut` to an object holds generic code's box of it (#1374); a
  // `&mut` to that `&mut`, its `get_mut`, is refused.
  ["get_mut of a BufReader of a &mut to an object", "use std::io::{BufReader, Cursor};\npub fn f() { let mut c = Cursor::new(vec![1u8]); let mut r = BufReader::new(&mut c); r.get_mut().set_position(0); }", "a `&mut &mut std::io::Cursor<std::vec::Vec<u8>>` from `std::io::BufReader::<R>::get_mut` used as a value"],
  ["ptr::eq of a number", "pub fn f(a: &u32, b: &u32) -> bool { std::ptr::eq(a, b) }", "does not support addressable memory yet: a raw pointer to this place"],
  ["ptr::eq of a number's pointer, copied", "pub fn f(a: &u32, b: *const u32) -> bool { let p = a as *const u32; let q = p; std::ptr::eq(q, b) }", "does not support addressable memory yet: a raw pointer to this place"],
  // A JS error is the string JS shows of it, `String(error)` (ADR 0271).
  ["a width for a JsError", 'pub fn f(e: &js::JsError) -> String { format!("{:>9?}", e) }', "options for a", "js"],
  ["a width for a serde_json Value", 'pub fn f(v: &serde_json::Value) -> String { format!("{:>9}", v) }', "options for a", "serde"],
  // A static's initializer is code where rustc's value can't say it (ADR 0096),
  // but not one reading another static, nor of a value that can change in place.
  ["a static of a function read from another static", 'pub fn f() {}\nstatic A: fn() = f;\npub static B: &fn() = &A;\npub fn g() { B() }', "statics of type"],
  // A union is the field it holds (ADR 0406); a `&mut` to one would change which unsaid.
  ["a &mut to a union's field", 'pub union U { pub a: u32, pub b: u32 }\npub fn f(u: &mut U) { let r = unsafe { &mut u.a }; *r = 2; }', "does not support a `&mut` to a union's field"],
  // A counted `Rc`'s is its cell given the `impl` in place (ADR 0320); a `Weak`'s not yet.
  ["a Weak of a RefCell of a dyn", 'use std::{cell::RefCell, rc::{Rc, Weak}};\npub trait T { fn f(&self) -> i32; }\nimpl T for i32 { fn f(&self) -> i32 { *self } }\npub fn w() -> bool { let a = Rc::new(RefCell::new(1)); let b: Weak<RefCell<dyn T>> = Rc::downgrade(&a) as Weak<_>; b.upgrade().is_some() }', "does not support a counted `std::rc::Weak<std::cell::RefCell<dyn T>>`"],
  // A cell made a `dyn` of two traits has one `impl`, both's methods (ADR 0397).
  // ADR 0409: a struct of a `dyn` last field, behind a reference; what owns one would drop it through its `impl`.
  ["a raw pointer to a struct of a dyn last field", 'pub struct Fat<U: ?Sized> { a: i32, last: U }\npub fn g() -> i32 { let f = Fat { a: 1, last: 2u8 }; let p: *const Fat<dyn Send> = &f; unsafe { (*p).a } }', "a `Fat<dyn std::marker::Send>`, whose last field is a `dyn`"],
  ["a RefCell made a dyn of two traits of one method name", 'use std::{cell::RefCell, rc::Rc};\npub trait A { fn f(&self) -> i32; }\npub trait B { fn f(&self) -> i32; }\npub struct S;\nimpl A for S { fn f(&self) -> i32 { 1 } }\nimpl B for S { fn f(&self) -> i32 { 2 } }\npub fn g() -> i32 { let s = Rc::new(RefCell::new(S)); let a: Rc<RefCell<dyn A>> = s.clone(); let b: Rc<RefCell<dyn B>> = s; a.borrow().f() + b.borrow().f() }', "may be a `dyn B` too: its one `impl` can't hold two methods of one name"],
  ["a generic RefCell made a dyn of two traits of one method name", 'use std::{cell::RefCell, rc::Rc};\npub trait A { fn f(&self) -> i32; }\npub trait B { fn f(&self) -> i32; }\npub fn g<S: A + B + \'static>(s: Rc<RefCell<S>>) -> i32 { let a: Rc<RefCell<dyn A>> = s.clone(); let b: Rc<RefCell<dyn B>> = s; a.borrow().f() + b.borrow().f() }', "may be a `dyn B` too: its one `impl` can't hold two methods of one name"],
  ["a RefCell of a dyn upcast", 'use std::{cell::RefCell, rc::Rc};\npub trait A { fn f(&self) -> i32; }\npub trait B: A {}\nimpl A for i32 { fn f(&self) -> i32 { *self } }\nimpl B for i32 {}\npub fn g() -> i32 { let s: Rc<RefCell<dyn B>> = Rc::new(RefCell::new(1)); let a: Rc<RefCell<dyn A>> = s; a.borrow().f() }', "does not support a `std::rc::Rc<std::cell::RefCell<dyn B>>` as a `std::rc::Rc<std::cell::RefCell<dyn A>>`"],
  // A constant's each use is a copy (ADR 0031); a static's one value isn't.
  ["a static of a Vec of functions", 'pub fn f() {}\npub static V: Vec<fn()> = Vec::new();\npub fn g() -> usize { V.len() }', "statics of type"],
  // ADR 0121: a key found by its value is one a derived `Eq` compares.
  // A hash map whose keys are found by their own `Hash` and `Eq` hashes a key of their type alone (ADR 1120).
  ["a hashed set's lookup by what its counted key's Borrow gives", 'pub fn f(k: &std::rc::Rc<u32>, s: &std::collections::HashSet<std::rc::Rc<u32>>) -> (bool, usize) { (s.contains(&1), std::rc::Rc::strong_count(k)) }', "of a `std::rc::Rc<u32>` key by a `u32`, what its `Borrow` gives, where the map finds its keys by their own `Hash` and `Eq` and the key isn't that value in JS, a counted `Rc`'s `{ value, strong }` (#1433)"],
  ["parse to a type without FromStr support", 'pub fn f(s: &str) -> bool { s.parse::<std::net::IpAddr>().is_ok() }', "does not support"],
  // A string's byte offsets are counted (ADR 0138), but not yet of a closure's matches.
  // `*p` of a `P: DerefMut` is its dictionary's (ADR 0394), std's of a pointer
  // whose target is a cell or the same JS value: not a `LazyCell`'s, made when read.
  ["a LazyCell given as a DerefMut", 'fn f<P: std::ops::DerefMut<Target = u32>>(mut p: P) { *p = 1; }\npub fn g() { f(std::cell::LazyCell::new(|| 1u32)) }', "implementation evidence for `<std::cell::LazyCell"],
  ["an Rc made a raw pointer", 'pub fn f(r: std::rc::Rc<u32>) -> *const u32 { std::rc::Rc::into_raw(r) }', "does not support"],
  ["a pointer of the crate's own to a dyn", "#![feature(derive_coerce_pointee)]\nuse std::ops::Deref;\n#[derive(std::marker::CoercePointee)] #[repr(transparent)] pub struct Ptr<'a, #[pointee] T: ?Sized> { ptr: &'a T }\nimpl<T: ?Sized> Deref for Ptr<'_, T> { type Target = T; fn deref(&self) -> &T { self.ptr } }\npub trait Get { fn get(&self) -> u32; }\npub struct V(u32);\nimpl Get for V { fn get(&self) -> u32 { self.0 } }\npub fn f() -> u32 { let v = V(10); let p: Ptr<dyn Get> = Ptr { ptr: &v }; p.get() }", "does not support unsizing a `Ptr<'_, dyn Get>`"],
  // An enum key made of a type parameter, `Option<T>`: refused, where a
  // tuple's class is its parts' composed and a struct's its fields' or its
  // own impls' (#1346, #1360).
  ["a set keyed by an enum of a type parameter", "use std::collections::HashSet;\nuse std::hash::Hash;\npub fn count<T: Hash + Eq>(keys: Vec<Option<T>>) -> usize {\n    keys.into_iter().collect::<HashSet<_>>().len()\n}", "a map or a set keyed by `std::option::Option<T>`, made of a type parameter, in generic code"],
  // A `dyn` of std's traits has no dictionary to carry a drop (ADR 0098).
  ["an Rc<dyn> of a value with a destructor", 'pub struct D;\nimpl Drop for D { fn drop(&mut self) {} }\nimpl Iterator for D { type Item = u32; fn next(&mut self) -> Option<u32> { None } }\npub fn f() { let _: std::rc::Rc<dyn Iterator<Item = u32>> = std::rc::Rc::new(D); }', "a `dyn` of a value with a destructor"],
  // A std call given an iterator whose destructors rust-js can't follow would drop what it skips silently.
  // A generic iterator folded or looped over is one its callers give no destructor of (ADR 0190).
      // A `Cell` drops the value it's set over, which JS wouldn't (ADR 0320).
  ["a LazyCell of a value with a destructor", 'pub struct D(pub u32);\nimpl Drop for D { fn drop(&mut self) {} }\npub fn f() { let c = std::cell::LazyCell::new(|| D(1)); std::mem::forget(c) }', "a std type holding a value with a destructor, `std::cell::LazyCell<D"],
  // A function called by `&` and then given where it's called once: its body can't drop what it took at its end, as its first call would (ADR 0470, #2600).
  ["an Fn called and given on where it's called once", 'pub struct D(pub u32);\nimpl Drop for D { fn drop(&mut self) {} }\nfn once<G: FnOnce() -> u32>(g: G) -> u32 { g() }\nfn relay<F: Fn() -> u32>(f: F) -> u32 { f() + once(f) }\npub fn f(d: D) -> u32 { relay(move || { let r = &d; r.0 }) }', "a closure that holds a value with a destructor, called by `FnOnce`, which drops none of it"],
  // A caller gives a type parameter's sort, not one of a type that holds one (ADR 0471).
  ["an unstable sort of items that hold a type parameter", 'pub fn f<T: Ord>(mut v: Vec<(T, u8)>) -> Vec<(T, u8)> { v.sort_unstable(); v }', "an unstable sort of items that hold a type parameter"],
  // `xor` of two `Some`s drops both, which it doesn't give back (ADR 0098).
  // An `OsString` collected of others is them joined, not pushed in turn as a `PathBuf`'s (#1420): not one yet.
  ["a collect of OsStrings into an OsString", 'pub fn f(v: Vec<std::ffi::OsString>) -> std::ffi::OsString { v.into_iter().collect() }', "`collect` into a `std::ffi::OsString`"],
  // An impl whose associated type is its type around its parameter's, zerocopy's `KnownLayout` of a `MaybeUninit<T>`,
  // asks its makers a layout one wider each round; past a depth it asks none, and is refused, not followed forever (#1430).
  ["a layout of a type an impl nests in itself without end", 'pub trait Shape { type Uninit: Shape; }\nimpl Shape for u16 { type Uninit = u16; }\npub struct Maybe<T>(pub T, pub u8);\nimpl<T: Shape> Shape for Maybe<T> { type Uninit = Maybe<T::Uninit>; }\nfn size<T: Shape>() -> usize { std::mem::size_of::<T::Uninit>() }\npub fn f() -> usize { size::<Maybe<u16>>() }', "`size_of` of a type parameter"],
  // A size of a type parameter is its caller's (ADR 0145), but `size_of_val` of an unsized one is the value's.
  ["size_of_val of an unsized type parameter", 'pub fn f<T: ?Sized>(x: &T) -> usize { std::mem::size_of_val(x) }\npub fn g() -> usize { f("ab") }', "`size_of` of a type parameter"],
  // `collect()` into a `Result` or an `Option` is of an array (ADR 0036).
  // std's `eq` of two `TrustedLen` iterators asks their lengths first; of maps held in MIR's
  // temporaries, which rust-js can't count before stepping them, refused, as their closures
  // would run where Rust's don't (ADR 0998, #386).
  // A trait method's `impl Trait` of a type parameter of its own not bound by
  // `Copy`, which may hold a destructor of every instance's own: its drop
  // isn't one function its dictionary can carry, so generic code holding
  // one where a type may have a destructor is refused (#1575).
  ["an impl Trait of a method's own generic held", "pub struct Loud;\nimpl Drop for Loud { fn drop(&mut self) {} }\npub trait Source { fn holding<U>(t: U) -> impl Iterator<Item = u32>; }\npub fn held<S: Source>() -> Option<u32> { let _l = Loud; let mut it = S::holding(String::new()); it.next() }", "a value of an associated type, where a type may have a destructor"],
  ["eq of two maps of unequal lengths", 'pub fn f(v: &[u32], w: &[u32]) -> bool { v.iter().map(|x| { println!("a"); *x }).eq(w.iter().map(|x| { println!("b"); *x })) }', "`eq` of two iterators std asks the lengths of first, whose lengths rust-js can't count before stepping them"],
  // Generic code's `eq` asks its caller whether it compares lengths first, `LengthFirst`; std of two
  // `TrustedLen` iterators does, so a caller's maps, which JS can't count, are refused, through a
  // generic caller too, as the map that runs code there (#386, #1182).
  ["eq in generic code of two maps", 'fn same<I: Iterator<Item = u32>>(a: I, b: I) -> bool { a.eq(b) }\nfn passed<I: Iterator<Item = u32>>(a: I, b: I) -> bool { same(a, b) }\npub fn f(v: &[u32], w: &[u32]) -> bool { let g = |x: &u32| { println!("a"); *x }; passed(v.iter().map(g), w.iter().map(g)) }', "a `TrustedLen` whose length std compares first, which JS can't count before stepping it"],
  // Of sides generic code builds itself, `a.map(f)`, whose `TrustedLen` its
  // caller's types decide (#386; a side given as it is, above, is #1182's).
  ["eq in generic code of maps it builds", 'fn same<I: Iterator<Item = u32>>(a: I, b: I) -> bool { a.map(|x| x + 1).eq(b.map(|x| x + 1)) }\npub fn f(v: &[u32], w: &[u32]) -> bool { same(v.iter().copied(), w.iter().copied()) }', "giving generic code two iterators it compares by `eq`, which std asks the lengths of first"],
  // So is a zip it folds, which std stops at the shorter side of without stepping its first again.
  ["a zip of a map collected in generic code", 'fn pairs<A: Iterator<Item = u32>, B: Iterator<Item = u32>>(a: A, b: B) -> Vec<(u32, u32)> { a.zip(b).collect() }\npub fn f(v: &[u32], w: &[u32]) -> Vec<(u32, u32)> { pairs(v.iter().map(|x| { println!("a"); *x }), w.iter().copied()) }', "giving generic code a zip it folds or steps, which std stops at its shorter side"],
  // And one it steps by `next()`, of sides std reads by index, whose `next()` stops there too.
  // A `repeat()` of the crate's clones zipped and collected in generic code, its `IntoIter` side a
  // projection where the caller's types are made (#1162).
  // A zip of an item, which generic code steps in a closure of its own,
  // `s.map(|i| i.zip(..).count())`: the closure's ask is its function's,
  // which its callers call (#2542).
  ["a zip of an item in a closure of generic code", 'fn zipped_each<S: Iterator>(s: S) -> Vec<usize> where S::Item: Iterator { s.map(|i| i.zip(0..2).count()).collect() }\npub fn f(v: &[u32]) -> Vec<usize> { zipped_each([v.iter().map(|x| { println!("a"); *x })].into_iter()) }', "giving generic code a zip it folds or steps, which std stops at its shorter side"],
  ["a zip of a repeat of the crate's clones collected in generic code", 'pub struct C(u32);\nimpl Clone for C { fn clone(&self) -> C { C(self.0 + 1) } }\nfn pairs<I: Iterator<Item = C>, J: IntoIterator<Item = C>>(it: I, arg: J) -> usize { it.zip(arg).count() }\npub fn f() -> usize { pairs(std::iter::repeat(C(7)), vec![C(1), C(2)]) }', "a zip it folds or steps, which std stops at its shorter side"],
  // Generic code's `eq` of a side its caller gives, `LengthFirst`: refused where the caller gives a
  // `TrustedLen` JS can't count before stepping it, whose steps run code (#1182).
  ["eq in generic code of a TrustedLen map whose closure runs", 'fn equal<I: IntoIterator, J: IntoIterator>(a: I, b: J) -> bool where I::Item: PartialEq<J::Item> { a.into_iter().eq(b) }\npub fn f(v: &[u32]) -> bool { equal(v.iter().map(|x| { println!("{x}"); *x }), vec![1u32]) }', "a `TrustedLen` whose length std compares first, which JS can't count before stepping it"],
  // Of a side made of a type parameter's, `a.map(f)`, its callers' call refused (ADR 1014).
  ["eq of a map of a type parameter's iterator in generic code", 'pub struct L(u32);\nimpl Drop for L { fn drop(&mut self) { println!("drop {}", self.0); } }\nimpl PartialEq for L { fn eq(&self, o: &L) -> bool { self.0 == o.0 } }\nfn equal<I: IntoIterator<Item = L>>(a: I, b: Vec<L>) -> bool { a.into_iter().map(|l| l).eq(b) }\npub fn f() -> bool { equal(vec![L(1), L(2)], vec![L(3), L(4), L(5)]) }', "two iterators it compares by `eq`, which std asks the lengths of first"],
  ["a zip of a map stepped in generic code", 'fn first<A: Iterator<Item = u32>, B: Iterator<Item = u32>>(a: A, b: B) -> u32 { let mut n = 0; for (x, y) in a.zip(b) { n += x * y; } n }\npub fn f(v: &[u32], w: &[u32]) -> u32 { first(v.iter().map(|x| { println!("a"); *x }), w.iter().copied()) }', "giving generic code a zip it folds or steps, which std stops at its shorter side"],
  // A function with a destructor an iterator keeps, `from_fn`'s, that nothing closes to drop it (ADR 0991).
  ["a function with a destructor from_fn keeps", 'pub struct D(pub u32);\nimpl Drop for D { fn drop(&mut self) {} }\npub fn f(d: D) -> usize { std::iter::from_fn(move || { let _g = &d; None::<u32> }).count() }', "a function that holds a value with a destructor, kept by what it's given to"],
  // A refused `len()` names its adapter's type, not its closures', which name where they're written.
  ["len of a reversed fuse of a map", "pub fn f(v: &[u32]) -> usize { v.iter().map(|x| x + 1).fuse().rev().len() }", "`len()` of a lazy or generic `std::iter::Rev`, from its MIR"],
  // A compiled struct's hint is what it holds' (ADR 0561): of a filter_map made here, a JS
  // iterator's, which knows nothing of its length, refused, not `(0, None)` where Rust gives
  // `(0, Some(3))` (#382). Not a `filter`'s, std's compiled `Filter` since its family's flip.
  ["size_hint of a copied of a type parameter's", "pub fn f<'a, I: Iterator<Item = &'a u32>>(it: I) -> (usize, Option<usize>) { it.copied().size_hint() }", "`size_hint()` of a `std::iter::Copied<I>`"],
  // A `&mut` of a `&mut` of an object given to generic code (#1632), a
  // `core::net` address's text (#1644), a writer's `Formatter` made a
  // `&mut dyn` (#1684), and a `Default` std's 1.100 stabilized (#1656):
  // each refused naming its issue.
  ["a &mut &mut [u8] given to generic code", "fn fill<W: std::io::Write>(mut w: W) { let _ = w.write(&[9]); }\npub fn f() -> u8 { let mut buf = [0u8; 2]; let mut s: &mut [u8] = &mut buf; fill(&mut s); buf[0] }", "given to generic code (#1632)"],
  ["Display of an Ipv4Addr", "pub fn f(a: std::net::Ipv4Addr) -> String { format!(\"{a}\") }", "`{}` of a `std::net::Ipv4Addr` (#1644)"],
  ["Debug of an Ipv4Addr", "pub fn f(a: std::net::Ipv4Addr) -> String { format!(\"{a:?}\") }", "`{:?}` of a `std::net::Ipv4Addr` (#1644)"],
  ["parse to an Ipv4Addr", "pub fn f(s: &str) -> bool { s.parse::<std::net::Ipv4Addr>().is_ok() }", "`parse` to a `std::net::Ipv4Addr` (#1644)"],
  ["a writer's Formatter made a &mut dyn", "use std::fmt;\npub trait GetMut<T: ?Sized> { fn get_mut(&mut self) -> &mut T; }\nimpl<T: ?Sized> GetMut<T> for T { fn get_mut(&mut self) -> &mut T { self } }\nfn bracketed(f: &mut dyn GetMut<fmt::Formatter<'_>>, n: i32) -> fmt::Result { let f: &mut fmt::Formatter<'_> = GetMut::get_mut(f); write!(f, \"<{}>\", n) }\npub struct B(pub i32);\nimpl fmt::Display for B { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { bracketed(f, self.0) } }", "this `Formatter` made a `&mut dyn` (#1684)"],
  ["Default of a Once, new in 1.100", "pub fn f() -> bool { let o: std::sync::Once = Default::default(); o.is_completed() }", "`Default` of `std::sync::Once` (#1656)"],
  ["the size hint of a peekable map of a string's chars made here", "pub fn f(s: &str) -> (usize, Option<usize>) { s.chars().map(|c| c).peekable().size_hint() }", "`size_hint()` of a `std::iter::Peekable<std::iter::Map<std::str::Chars"],
  ["a pub thread-local whose initializer reads what a private module's pub fn, which JS may call after load, changes (#2025)", "mod prefixes {\n    use std::cell::RefCell;\n    use std::collections::HashMap;\n    thread_local! { static PREFIXED: RefCell<HashMap<String, String>> = RefCell::new(HashMap::new()); }\n    pub fn prefixed(name: &str) -> String {\n        if let Some(p) = PREFIXED.with_borrow(|c| c.get(name).cloned()) { return p; }\n        let p = \"webkit\".to_owned() + name;\n        PREFIXED.with_borrow_mut(|c| c.insert(name.to_owned(), p.clone()));\n        p\n    }\n}\nmod event_names {\n    use super::prefixes::prefixed;\n    thread_local! { pub static ANIMATION_END: String = prefixed(\"animationend\"); }\n}\npub fn end() -> String { event_names::ANIMATION_END.with(Clone::clone) }", "or, as JS may call `prefixes::prefixed` then, its module exporting it, make that `pub(crate)` where JS shouldn't"],
  // A builder's steps are a chain's (ADR 0136): one a loop steps is no chain.
  ["a map's key looked up through the crate's Borrow", "use std::borrow::Borrow;\n#[derive(PartialEq, Eq, Hash)]\npub struct Name(pub String);\nimpl Borrow<str> for Name { fn borrow(&self) -> &str { &self.0 } }\npub fn f(m: &std::collections::HashMap<Name, i32>) -> Option<&i32> { m.get(\"a\") }", "`std::collections::HashMap::<K, V, S, A>::get` of a `Name` as what its own `Borrow` gives"],
  ["items joined through the crate's Borrow", "use std::borrow::Borrow;\n#[derive(PartialEq, Eq, Hash)]\npub struct Name(pub String);\nimpl Borrow<str> for Name { fn borrow(&self) -> &str { &self.0 } }\npub fn f(v: &[Name]) -> String { v.join(\",\") }", "`std::slice::<impl [T]>::join` of a `Name` as what its own `Borrow` gives"],
  // Of what's made of a string's `chars()`, whose hint is of its bytes, not of how many it has,
  // which its JS counted: `(5, Some(5))` where Rust gives `(2, Some(6))` (#733).
  ["size_hint of a map of a string's chars", "pub fn f(s: &str) -> (usize, Option<usize>) { s.chars().map(|c| c as u32).size_hint() }", "of a string's `char`s"],
  // An adapter of what generic code is given, whose JS may be JS's own adapter of an array's
  // iterator, which knows no hint: `(0, None)` where Rust gives `(0, Some(3))` (#733).
  // A path's components are an array of them (ADR 0716), which keeps no path of what's left.
  ["what's left of a path's components", "use std::path::Path;\npub fn f(a: &Path) -> &Path { let mut c = a.components(); c.next(); c.as_path() }", "calling `std::path::Components::<'a>::as_path`"],
  ["a user impl of a std trait", 'pub struct C;\nimpl std::net::ToSocketAddrs for C { type Iter = std::vec::IntoIter<std::net::SocketAddr>; fn to_socket_addrs(&self) -> std::io::Result<Self::Iter> { Ok(Vec::new().into_iter()) } }', "user implementations of `std::net::ToSocketAddrs`"],
  ["comparing another crate's struct", 'pub fn f(a: std::net::Ipv4Addr, b: std::net::Ipv4Addr) -> bool { a < b }', "does not support"],
  // Generic code given no `Clone` of its source can't clone the filter it makes (ADR 0525); a
  // map it gives back is std's struct, whose compiled `Clone` its caller's dictionaries give (ADR 0871).
  // Of generic code whose callers aren't all seen, its own chain may be any instance, one
  // another generic function's clone makes apart among them (#1119).
  ["a pub generic chain stepped from its back beside another's cloned", "pub fn chained<I: DoubleEndedIterator<Item = i32>>(a: I, b: I) -> Option<i32> { a.chain(b).map(|x| x + 1).next_back() }\npub fn cycled<J: Iterator<Item = i32> + Clone>(a: J, b: J) -> Vec<i32> { a.chain(b).cycle().take(5).collect() }", "made where `I` isn't bound by `Clone`"],
  ["a new closure assigned through a &mut to one", 'pub fn replace<F: FnMut()>(f: &mut F, g: F) { *f = g; }', "assigning a whole value through a `&mut`"],
  // A `&mut` to an object within a struct's field, an `Option<&mut T>`,
  // where generic code has the box and its caller the object; one the
  // field holds whole is generic code's box everywhere (#1405).
  ["a generic &mut T to an object in a struct's Option", "pub struct C { pub n: i32 }\npub struct H<'a, T> { pub r: Option<&'a mut T> }\nfn touch<'a, T>(h: H<'a, T>) -> bool { h.r.is_some() }\npub fn f(c: &mut C) -> bool { touch(H { r: Some(c) }) }", "a `&mut C` inside a generic function's parameters or result (#1421)"],
  // A `&mut` to a field that holds generic code's box of an object, which
  // would be to the box (#1405).
  ["a &mut to a field held as generic code's box", "pub struct Slot<'a, T> { pub at: &'a mut T }\npub struct P { pub x: i32 }\nfn repoint<'a, T>(r: &mut &'a mut T, q: &'a mut T) { *r = q; }\npub fn f(p: &mut P, q: &mut P) { let mut s = Slot { at: p }; repoint(&mut s.at, q); s.at.x = 2; }", "a `&mut` to a field that holds a `&mut` generic code has as its box, `&mut slot.at` of `struct Slot<'a, T> { at: &'a mut T }` (#1421)"],
  // A closure's parameter that holds a `&mut` to an object, `F: FnOnce(Vec<&mut T>)`, past its own `&mut` (ADR 0454).
  ["a Vec of generic &mut Ts to objects given to a closure", "pub struct C { pub n: i32 }\nfn first<T, F: FnOnce(Vec<&mut T>)>(t: &mut T, f: F) { f(vec![t]) }\npub fn f(c: &mut C) { first(c, |v| { for x in v { x.n += 1; } }) }", "a `&mut C` inside a generic function's parameters or result"],
  ["generic &mut Ts to objects returned in a Vec", "pub struct C { pub n: i32 }\nfn to_vec<T>(a: &mut T) -> Vec<&mut T> { vec![a] }\npub fn f(c: &mut C) -> usize { to_vec(c).len() }", "a `&mut C` inside a generic function's parameters or result"],
  ["a generic &mut T to an object in an Option", "pub struct C { pub n: i32 }\nfn set<T>(o: Option<&mut T>, v: T) { if let Some(r) = o { *r = v; } }\npub fn f(c: &mut C) { set(Some(c), C { n: 7 }); }", "a `&mut C` inside a generic function's parameters or result"],
  // What generic code gives a bound trait's method through its dictionary within what it takes
  // but an `Option` or a tuple, `Vec<&mut Self>`, which an impl's entry doesn't make its own (#682,
  // #686); one within those it does, `Option<&mut Self>` (nested_mut_self_through_a_dictionary.rs).
  ["a generic &mut S to an object in a Vec a trait's method takes", "pub struct C { pub n: i32 }\npub trait Pick { fn pick(&mut self, o: Vec<&mut Self>); }\nimpl Pick for C { fn pick(&mut self, o: Vec<&mut Self>) { for o in o { o.n += 1; } } }\nfn go<S: Pick>(s: &mut S, t: &mut S) { s.pick(vec![t]) }\npub fn f(a: &mut C, b: &mut C) { go(a, b) }", "a `&mut C` inside a generic function's parameters or result"],
  ["a generic &mut S to an object in an Option's &mut a trait's method takes", "pub struct C { pub n: i32 }\npub trait Both { fn both(&self, o: &mut Option<&mut Self>); }\nimpl Both for C { fn both(&self, o: &mut Option<&mut Self>) { if let Some(o) = o { o.n += 1; } } }\nfn go<S: Both>(s: &S, t: &mut S) { s.both(&mut Some(t)) }\npub fn f(a: &C, b: &mut C) { go(a, b) }", "a `&mut C` inside a generic function's parameters or result"],
  // And what a generic impl gives one, through its type parameter's dictionary, where the impl's
  // dictionary is made: for generic code, and for a `dyn` (#685).
  ["a generic impl's &mut T to an object in a Vec a trait's method takes, given to generic code", "pub struct C { pub n: i32 }\npub trait Pick { fn pick(&mut self, o: Vec<&mut Self>); }\nimpl Pick for C { fn pick(&mut self, o: Vec<&mut Self>) { for o in o { o.n += 1; } } }\npub trait Wrap { fn wrap(&mut self); }\npub struct H<T> { a: T, b: T }\nimpl<T: Pick> Wrap for H<T> { fn wrap(&mut self) { self.a.pick(vec![&mut self.b]) } }\nfn go<W: Wrap>(w: &mut W) { w.wrap() }\npub fn f(h: &mut H<C>) { go(h) }", "a `&mut C` inside what a generic impl gives a method of a trait it's bound by"],
  ["a generic impl's &mut T to an object in a Vec a trait's method takes, made a dyn", "pub struct C { pub n: i32 }\npub trait Pick { fn pick(&mut self, o: Vec<&mut Self>); }\nimpl Pick for C { fn pick(&mut self, o: Vec<&mut Self>) { for o in o { o.n += 1; } } }\npub trait Wrap { fn wrap(&mut self); }\npub struct H<T> { a: T, b: T }\nimpl<T: Pick> Wrap for H<T> { fn wrap(&mut self) { self.a.pick(vec![&mut self.b]) } }\npub fn f(h: &mut H<C>) { let d: &mut dyn Wrap = h; d.wrap() }", "a `&mut C` inside what a generic impl gives a method of a trait it's bound by"],
  // A `&mut` to an object within the type a generic impl is for, `Rc<&mut Loud>`, whose generic
  // code reads it as its box, where the `Rc` holds the object (#2532), until Campaign 6's crossing
  // owner holds it as the object (#2539); the `&mut` itself given at the top is its box, `$cellOf`.
  ["a &mut to an object in an Rc, given to generic code by an impl over &mut T", "use std::rc::Rc;\npub struct Loud(pub u32);\npub trait Show { fn show(&self) -> u32; }\nimpl Show for Loud { fn show(&self) -> u32 { self.0 } }\nimpl<T: ?Sized + Show> Show for Rc<T> { fn show(&self) -> u32 { (**self).show() } }\nimpl<T: ?Sized + Show> Show for &mut T { fn show(&self) -> u32 { (**self).show() } }\nfn shown<T: Show>(x: &T) -> u32 { x.show() }\npub fn f(loud: &mut Loud) -> u32 { shown(&Rc::new(loud)) }", "a `&mut Loud` inside `std::rc::Rc<&mut Loud>` given to generic code by its `Show` impl (#2532, #2539)"],
  ["a &mut to an object in a Box, given to generic code by an impl over &mut T", "pub struct Loud(pub u32);\npub trait Show { fn show(&self) -> u32; }\nimpl Show for Loud { fn show(&self) -> u32 { self.0 } }\nimpl<T: ?Sized + Show> Show for Box<T> { fn show(&self) -> u32 { (**self).show() } }\nimpl<T: ?Sized + Show> Show for &mut T { fn show(&self) -> u32 { (**self).show() } }\nfn shown<T: Show>(x: &T) -> u32 { x.show() }\npub fn f(loud: &mut Loud) -> u32 { shown(&Box::new(loud)) }", "give the generic code the `&mut Loud` itself"],
  // A generic associated type of lifetimes is an associated type (ADR 0146); one of a type with a bound isn't.
  ["a generic associated type of a type with a bound", "pub trait Wrap { type Of<T>: Clone; fn wrap<T: Clone>(t: T) -> Self::Of<T>; }", "generic associated types with bounds"],
  // A `rev()` of the crate's iterator made in place, which a variable holds, has no form to be
  // made again knowing its back past what's made of it (#257).
  ["a held rev of the crate's iterator stepped from its back past a skip", "pub struct C(i32, i32);\nimpl Iterator for C { type Item = i32; fn next(&mut self) -> Option<i32> { (self.0 < self.1).then(|| { self.0 += 1; self.0 }) } fn size_hint(&self) -> (usize, Option<usize>) { let n = (self.1 - self.0).max(0) as usize; (n, Some(n)) } }\nimpl DoubleEndedIterator for C { fn next_back(&mut self) -> Option<i32> { (self.0 < self.1).then(|| { self.1 -= 1; self.1 + 1 }) } }\nimpl ExactSizeIterator for C {}\npub fn f() -> Option<i32> { let r = C(0, 9).rev(); r.skip(3).rev().last() }", "a variable holds, stepped from its back past what's made of it"],
  ["an extern declaration of the crate's own no_mangle function", "pub mod export { #[unsafe(no_mangle)] pub extern \"C\" fn twice(t: i32) -> i32 { t * 2 } }\nunsafe extern \"C\" { fn twice(t: i32) -> i32; }\npub fn f() -> i32 { unsafe { twice(3) } }", "not in an `extern` block"],
  ["a generic constant", "#![feature(generic_const_items)]\n#![allow(incomplete_features)]\npub trait Sizes { const SIZE<T>: usize; }", "generic constants"],
  // A std item Rust 1.100 stabilized, which rust-js doesn't lower yet: its tracker (ADR 0109, amended).
  ["a std function new in 1.100", "pub fn f() -> u32 { let c = std::cell::UnsafeCell::new(3u32); unsafe { c.replace(4) } }", "(#1656)"],
  [
    "an impl of a std trait new in 1.100",
    "use std::alloc::{AllocError, Allocator, Global, Layout};\nuse std::ptr::NonNull;\npub struct A;\nunsafe impl Allocator for A {\n    fn allocate(&self, layout: Layout) -> Result<NonNull<[u8]>, AllocError> {\n        Global.allocate(layout)\n    }\n    unsafe fn deallocate(&self, ptr: NonNull<u8>, layout: Layout) {\n        unsafe { Global.deallocate(ptr, layout) }\n    }\n}",
    "user implementations of `std::alloc::Allocator` (#1656)",
  ],
  // A value of a `dyn` of such a trait is that trait's tracker too, as rustc's
  // allocator/dyn-compatible.rs has one.
  ["a dyn of a std trait new in 1.100", "use std::alloc::{Allocator, Global, Layout};\npub fn f() -> bool { let a: &dyn Allocator = &Global; a.allocate(Layout::new::<u8>()).is_ok() }", "of type `dyn std::alloc::Allocator` (#1656)"],
  // 1.100's, of `gca_min_const_items`, which `min_generic_const_args`' `type const` became.
  ["a type constant, refused not crashed", "#![feature(gca_min_const_items)]\n#![allow(incomplete_features)]\nuse std::gca;\npub trait Foo { #[rustc_always_gca] const N: usize; }\npub struct Bar;\nimpl Foo for Bar { const N: usize = gca!(3); }", "type constants"],
  ["a generic const expression", "#![feature(generic_const_exprs)]\n#![allow(incomplete_features)]\nfn count<const N: usize>() -> usize { N }\nfn one_more<const N: usize>() -> usize where [(); N + 1]: { count::<{ N + 1 }>() }\npub fn f() -> usize { one_more::<2>() }", "this const argument"],
  ["an externally implementable item", "#![feature(extern_item_impls)]\n#[eii(hello)]\nstatic HELLO: u64;\n#[hello]\nstatic HELLO_IMPL: u64 = 5;\npub fn f() -> u64 { HELLO }", "externally implementable items"],
  ["malformed import", '#[rust_js::import("./style.css")]\nconst _: () = ();\npub fn f() {}', "write it"],
  ["malformed binding", '#[rust_js::link_name(123)] pub fn f() {}', "a binding needs"],
  ["handwritten JSX binding", '#[rust_js::link_name = "<div>"] fn div(a: i32, b: i32) -> i32 { unreachable!() }\npub fn f() -> i32 { div(1, 2) }', "element builders are compiler-only"],
  // An untagged enum (ADR 0214): JS tells a variant by its payload's kind, so each holds one
  // value of a kind of its own.
  ["an untagged enum's variants of one kind", '#[rust_js::untagged] pub enum E { A(String), B(&\'static str) }\npub fn f(e: E) -> u32 { match e { E::A(_) => 1, E::B(_) => 2 } }', "which JS can't tell apart"],
  // Only made, they may share a kind; a `match` that tells them apart can't
  // be, nor an impl.
  ["an untagged enum's variants of one kind, matched", '#[rust_js::untagged] pub enum E { A(&\'static str), B(char) }\npub fn f(e: E) -> u32 { match e { E::A(_) => 1, E::B(_) => 2 } }', "which JS can't tell apart"],
  ["an untagged enum's variants of one kind, cloned", '#[rust_js::untagged] #[derive(Clone)] pub enum E { A(String), B(&\'static str) }\npub fn f(s: String) -> E { E::A(s) }', "which JS can't tell apart"],
  // A variadic binding's rest arguments are its last parameter, a slice (ADR 0221).
  ["a variadic binding of no slice", '#[rust_js::link_name = "Math.max"]\n#[rust_js::variadic]\nfn max(a: f64, b: f64) -> f64 { unreachable!() }\npub fn f() -> f64 { max(1.0, 2.0) }', "isn't rest arguments"],
  // A JS function is bound one way, an ordinary function with
  // `#[rust_js::link_name]` (ADR 0373): one in an `extern` block is
  // refused, its error saying the one way.
  // A JS type is one form, a struct of a `JsObject` (ADR 0373): an `extern`
  // type, of a nightly feature, is refused, its error saying the one form.
  ["an extern type", '#![feature(extern_types)]\nunsafe extern "Rust" {\n    type Url;\n}\npub fn f(_: &Url) {}', "not an `extern` type"],
  ["a function in an extern block", 'unsafe extern "Rust" {\n    #[link_name = "Math.max"]\n    pub safe fn max(a: f64, b: f64) -> f64;\n}\npub fn f() -> f64 { 1.0 }', 'not in an `extern` block'],
  ["an untagged enum's otherwise variant before another", '#[rust_js::untagged] pub enum E { #[rust_js::otherwise] A(String), B(u32) }\npub fn f(e: E) -> u32 { match e { E::A(_) => 0, E::B(n) => n } }', "is its last"],
  // One of no value is its name's string (ADR 0214); one of two isn't one.
  ["an untagged enum's variant of two values", '#[rust_js::untagged] pub enum E { A(u32), B(u32, u32) }\npub fn f(e: E) -> u32 { match e { E::A(n) => n, E::B(a, _) => a } }', "holds one value"],
  // One of a `RefCell` of an array is the array, an `Rc` what it points at
  // (ADR 0214, amended): not where the crate has it as a box.
  ["an untagged enum's variant of a RefCell the crate boxes", '#[rust_js::untagged] pub enum E { A(std::cell::RefCell<Vec<f64>>), B(f64) }\npub fn boxed<T>(v: T) -> std::cell::RefCell<T> { std::cell::RefCell::new(v) }\npub fn f() -> E { E::A(boxed(vec![1.0])) }\npub fn g(e: &E) -> usize { match e { E::A(a) => a.borrow().len(), E::B(_) => 0 } }', "in this crate it's `{ value }`"],
  ["an untagged enum's variant of an Rc the crate counts", '#[rust_js::untagged] pub enum E { A(std::rc::Rc<Vec<f64>>), B(f64) }\npub fn f(e: &E) -> usize { match e { E::A(a) => std::rc::Rc::strong_count(a), E::B(_) => 0 } }', "in this crate it's counted"],
  ["an untagged enum's variant of an Option", '#[rust_js::untagged] pub enum E { A(Option<u32>), B(String) }\npub fn f(e: &E) -> u32 { match e { E::A(_) => 1, E::B(_) => 2 } }', "from another variant's value"],
  // `JsError`, whatever JS threw, may be of any kind, and an `instanceof
  // JsError` throws (#391).
  // #555: `instanceof Date` is `false` of another realm's date.
  ["an untagged enum of two classes told apart", "#[rust_js::untagged] pub enum E<'a> { A(&'a js::Date), B(&'a js::RegExp) }\npub fn f(e: E) -> u32 { match e { E::A(_) => 1, E::B(_) => 2 } }", "JS can't tell `E::A`, a `Date`, from `E`'s other variants in every realm: `instanceof Date` is `false`", "js"],
  ["a JS object type's test of a member of no number", '#[rust_js::types = "Node"]\n#[rust_js::test(nodeType = "x")]\npub struct N(std::marker::PhantomData<js::JsObject>);', "names the member that tells it apart and each number", "js"],
  ["an untagged enum's variant of what JS threw", "#[rust_js::untagged] pub enum E<'a> { A(&'a js::JsError), B(f64) }\npub fn f(e: E) -> u32 { match e { E::A(_) => 1, E::B(_) => 2 } }", "JS can't tell a `&'a js::JsError` from another variant's value", "js"],
  // A generic `Error` impl's dictionary has no `type_id` (ADR 0331, amended).
  ["a dyn Error's downcast to a generic impl's type", '#[derive(Debug)] pub struct W<E>(E);\nimpl<E: std::fmt::Debug> std::fmt::Display for W<E> { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "{:?}", self.0) } }\nimpl<E: std::fmt::Debug> std::error::Error for W<E> {}\npub fn f(e: &(dyn std::error::Error + \'static)) -> bool { e.is::<W<u8>>() }', "whose `Error` impl is generic"],
  // A read of what runs code when it's dropped, which the runtime reader's
  // frames don't drop where a read fails part-way, as serde_json's `?`
  // does (#1552): from text, from a `Value`, and of a visitor's element.
  ["reading what runs code when it's dropped", '#[derive(serde::Deserialize)]\n#[serde(from = \"i32\")]\npub struct Loud(pub i32);\nimpl From<i32> for Loud { fn from(n: i32) -> Loud { Loud(n) } }\nimpl Drop for Loud { fn drop(&mut self) { println!(\"drop {}\", self.0); } }\n#[derive(serde::Deserialize)]\npub struct S { pub a: Loud, pub b: Loud }\npub fn f(s: &str) -> bool { serde_json::from_str::<S>(s).is_ok() }', "reading a `S` from JSON, which runs code when it's dropped: a read that fails part-way drops what it had read, which serde_json drops (#1552)", "serde"],
  ["reading a Value as what runs code when it's dropped", '#[derive(serde::Deserialize)]\n#[serde(from = \"i32\")]\npub struct Loud(pub i32);\nimpl From<i32> for Loud { fn from(n: i32) -> Loud { Loud(n) } }\nimpl Drop for Loud { fn drop(&mut self) { println!(\"drop {}\", self.0); } }\npub fn f(v: serde_json::Value) -> bool { serde_json::from_value::<Vec<Loud>>(v).is_ok() }', "reading a `std::vec::Vec<Loud>` from JSON, which runs code when it's dropped", "serde"],
  ["a visitor's element that runs code when it's dropped", '#[derive(serde::Deserialize)]\n#[serde(from = \"i32\")]\npub struct Loud(pub i32);\nimpl From<i32> for Loud { fn from(n: i32) -> Loud { Loud(n) } }\nimpl Drop for Loud { fn drop(&mut self) { println!(\"drop {}\", self.0); } }\npub struct V;\nimpl<\'de> serde::de::Visitor<\'de> for V { type Value = usize; fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(\"a list\") } fn visit_seq<A: serde::de::SeqAccess<\'de>>(self, mut seq: A) -> Result<usize, A::Error> { let mut n = 0; while let Some(_) = seq.next_element::<Vec<Loud>>()? { n += 1; } Ok(n) } }\npub struct C(pub usize);\nimpl<\'de> serde::Deserialize<\'de> for C { fn deserialize<D: serde::Deserializer<\'de>>(d: D) -> Result<C, D::Error> { d.deserialize_seq(V).map(C) } }\npub fn f(s: &str) -> bool { serde_json::from_str::<C>(s).is_ok() }', "reading a `std::vec::Vec<Loud>` from JSON, which runs code when it's dropped", "serde"],
  // A method of serde_json's named as one of its free functions is no
  // `serde_json::from_str` (#1541), and `#[serde(remote = ..)]`'s inherent
  // functions no codec reads: each refused, where the compiler panicked.
  ["serde_json's reader's end", 'pub fn f() -> bool { serde_json::Deserializer::from_str("[1,2]").end().is_ok() }', "calling `serde_json::Deserializer::<R>::end` (#1626)", "serde"],
  ["a remote type's stand-in", '#[derive(serde::Serialize)] #[serde(remote = "Remote")] pub struct Def { a: i32 }\npub struct Remote { pub a: i32 }\n#[derive(serde::Serialize)] pub struct Holder { #[serde(with = "Def")] pub r: Remote }\npub fn f(h: &Holder) -> String { serde_json::to_string(h).unwrap() }', "`#[serde(remote = ..)]` (#1615)", "serde"],
  ["reading a BinaryHeap", 'pub fn f(s: &str) -> bool { serde_json::from_str::<std::collections::BinaryHeap<u32>>(s).is_ok() }', "deserializing", "serde"],
  ["unsupported Value method", 'pub fn f(v: &mut serde_json::Value) { v.sort_all_objects() }', "`Value::sort_all_objects`", "serde"],
  // A variant's own writer is given all its fields, a newtype's its one,
  // which is used; of a variant of no field or more, refused, never ignored;
  // and of an internally tagged newtype, serde's tagged serializer, which
  // isn't made (#1536).
  ["a tuple variant's own writer", 'pub fn w<S: serde::Serializer>(a: &u32, b: &u32, s: S) -> Result<S::Ok, S::Error> { s.serialize_u32(a + b) }\n#[derive(serde::Serialize)] pub enum E { #[serde(serialize_with = "w")] A(u32, u32) }\npub fn f(e: &E) -> String { serde_json::to_string(e).unwrap() }', "on a variant that isn't a newtype", "serde"],
  ["an internally tagged newtype variant's own writer", 'pub fn w<S: serde::Serializer>(a: &u32, s: S) -> Result<S::Ok, S::Error> { s.serialize_u32(*a) }\n#[derive(serde::Serialize)] #[serde(tag = "t")] pub enum E { A(#[serde(serialize_with = "w")] u32) }\npub fn f(e: &E) -> String { serde_json::to_string(e).unwrap() }', "internally tagged newtype variant with its own writer", "serde"],
  ["a tuple variant's own reader", 'pub fn r<\'de, D: serde::Deserializer<\'de>>(d: D) -> Result<(u32, u32), D::Error> { serde::Deserialize::deserialize(d) }\n#[derive(serde::Deserialize)] pub enum E { #[serde(deserialize_with = "r")] A(u32, u32) }\npub fn f(s: &str) -> bool { serde_json::from_str::<E>(s).is_ok() }', "on a variant that isn't a newtype", "serde"],
  ["an internally tagged newtype struct's field's own writer", 'pub fn w<S: serde::Serializer>(a: &u32, s: S) -> Result<S::Ok, S::Error> { s.serialize_u32(*a) }\n#[derive(serde::Serialize)] pub struct N(#[serde(serialize_with = "w")] u32);\n#[derive(serde::Serialize)] #[serde(tag = "t")] pub enum E { A(N) }\npub fn f(e: &E) -> String { serde_json::to_string(e).unwrap() }', "whose field has its own writer", "serde"],
  // An internally tagged newtype variant's payload is written beside the tag
  // only where serde's derive writes its fields: one written by hand, or
  // through `#[serde(into)]`, is given serde's tagged serializer, which
  // isn't made; it was written as its Rust fields, `source` for `wire` (#1548).
  ["an internally tagged payload written by hand", 'use serde::ser::SerializeStruct;\npub struct Payload { source: u32 }\nimpl serde::Serialize for Payload { fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { let mut st = s.serialize_struct("Payload", 1)?; st.serialize_field("wire", &self.source)?; st.end() } }\n#[derive(serde::Serialize)] #[serde(tag = "kind")] pub enum Message { Data(Payload) }\npub fn f() -> String { serde_json::to_string(&Message::Data(Payload { source: 7 })).unwrap() }', "isn't written by serde's derive of its fields", "serde"],
  ["an internally tagged payload written through into", '#[derive(serde::Serialize)] pub struct Wire { pub wire: u32 }\n#[derive(Clone, serde::Serialize)] #[serde(into = "Wire")] pub struct Payload { pub source: u32 }\nimpl From<Payload> for Wire { fn from(p: Payload) -> Wire { Wire { wire: p.source } } }\n#[derive(serde::Serialize)] #[serde(tag = "kind")] pub enum Message { Data(Payload) }\npub fn f() -> String { serde_json::to_string(&Message::Data(Payload { source: 7 })).unwrap() }', "isn't written by serde's derive of its fields", "serde"],
  // A crate's own serde data format is refused (#1567), so serde's backend
  // traits' associated types, `<D as Deserializer>::Error`, are serde_json's
  // alone, which `of_serde_backend` says drop nothing (#1554): it asks the
  // same `implementable`, so lifting these makes them asked again.
  ["a crate's own serde Deserializer", "pub struct Seven;\nimpl<'de> serde::Deserializer<'de> for Seven { type Error = serde::de::value::Error; fn deserialize_any<V: serde::de::Visitor<'de>>(self, v: V) -> Result<V::Value, Self::Error> { v.visit_i32(7) } serde::forward_to_deserialize_any! { bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf option unit unit_struct newtype_struct seq tuple tuple_struct map struct enum identifier ignored_any } }\npub fn f() -> i32 { serde::Deserialize::deserialize(Seven).unwrap() }", "user implementations of `serde::Deserializer`", "serde"],
  ["a crate's own serde de::Error", "#[derive(Debug)] pub struct E;\nimpl std::fmt::Display for E { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(\"e\") } }\nimpl std::error::Error for E {}\nimpl serde::de::Error for E { fn custom<T: std::fmt::Display>(_: T) -> Self { E } }\npub fn f() -> String { <E as serde::de::Error>::custom(1).to_string() }", "user implementations of `serde::de::Error`", "serde"],
  ["a crate's own serde SeqAccess", "pub struct S;\nimpl<'de> serde::de::SeqAccess<'de> for S { type Error = serde::de::value::Error; fn next_element_seed<T: serde::de::DeserializeSeed<'de>>(&mut self, _: T) -> Result<Option<T::Value>, Self::Error> { Ok(None) } }\npub fn f() -> bool { serde::de::SeqAccess::next_element::<u32>(&mut S).is_ok() }", "user implementations of `serde::de::SeqAccess`", "serde"],
  ["a crate's own serde MapAccess", "pub struct M;\nimpl<'de> serde::de::MapAccess<'de> for M { type Error = serde::de::value::Error; fn next_key_seed<K: serde::de::DeserializeSeed<'de>>(&mut self, _: K) -> Result<Option<K::Value>, Self::Error> { Ok(None) } fn next_value_seed<V: serde::de::DeserializeSeed<'de>>(&mut self, _: V) -> Result<V::Value, Self::Error> { Err(serde::de::Error::custom(\"none\")) } }\npub fn f() -> bool { serde::de::MapAccess::next_key::<u32>(&mut M).is_ok() }", "user implementations of `serde::de::MapAccess`", "serde"],
  ["a crate's own serde SerializeSeq", "pub struct Q;\nimpl serde::ser::SerializeSeq for Q { type Ok = (); type Error = serde::de::value::Error; fn serialize_element<T: serde::Serialize + ?Sized>(&mut self, _: &T) -> Result<(), Self::Error> { Ok(()) } fn end(self) -> Result<(), Self::Error> { Ok(()) } }\npub fn f() -> bool { serde::ser::SerializeSeq::end(Q).is_ok() }", "user implementations of `serde::ser::SerializeSeq`", "serde"],
  // A JSON object's keys are strings: serde_json refuses a struct's (ADR 0121).
  ["a map keyed by a struct in JSON", '#[derive(PartialEq, Eq, Hash, serde::Serialize)] pub struct P { pub x: u32 }\npub fn f(m: &std::collections::HashMap<P, u32>) -> String { serde_json::to_string(m).unwrap() }', "a map key of", "serde"],
  // What else of serde_json's isn't written yet (#171).
  ["an Error's line", 'pub fn f(s: &str) -> usize { serde_json::from_str::<serde_json::Value>(s).map_err(|e| e.line()).err().unwrap_or(0) }', "`serde_json::Error::line`", "serde"],
  ["an Error's column", 'pub fn f(s: &str) -> usize { serde_json::from_str::<serde_json::Value>(s).map_err(|e| e.column()).err().unwrap_or(0) }', "`serde_json::Error::column`", "serde"],
  ["an Error's is_syntax", 'pub fn f(s: &str) -> bool { serde_json::from_str::<serde_json::Value>(s).is_err_and(|e| e.is_syntax()) }', "`serde_json::Error::is_syntax`", "serde"],
  ["an Error's classify", 'pub fn f(s: &str) -> bool { serde_json::from_str::<serde_json::Value>(s).is_err_and(|e| e.classify() == serde_json::error::Category::Eof) }', "`serde_json::Error::classify`", "serde"],
  ["to_vec", 'pub fn f(v: &serde_json::Value) -> Vec<u8> { serde_json::to_vec(v).unwrap() }', "`serde_json::to_vec`", "serde"],
  ["Map::clear", 'pub fn f(m: &mut serde_json::Map<String, serde_json::Value>) { m.clear() }', "::clear`", "serde"],
  ["collecting into a Value", 'pub fn f(v: Vec<u32>) -> serde_json::Value { v.into_iter().collect() }', "`collect` into a `serde_json::Value`", "serde"],
  ["a map keyed by an enum in JSON", '#[derive(PartialEq, Eq, PartialOrd, Ord, serde::Serialize)] pub enum K { A }\npub fn f(m: &std::collections::BTreeMap<K, u32>) -> String { serde_json::to_string(m).unwrap() }', "a map key of", "serde"],
  // A map keyed by a tuple, or read keyed by one, which serde_json writes
  // through its key serializer or refuses as it runs: refused, naming #1625.
  // serde_json's byte and io entry points and streams (#1626), its
  // `Error`'s position and kind (#1627), and serde's identifier enums and
  // crate path (#1628), each refused naming its issue.
  ["serde_json's to_vec", 'pub fn f(v: u32) -> Vec<u8> { serde_json::to_vec(&v).unwrap() }', "calling `serde_json::to_vec` (#1626)", "serde"],
  ["serde_json's stream of values", 'pub fn f(s: &str) -> usize { serde_json::Deserializer::from_str(s).into_iter::<u32>().count() }', "(#1626)", "serde"],
  ["serde_json's Error's line", 'pub fn f(s: &str) -> usize { serde_json::from_str::<u32>(s).err().map_or(0, |e| e.line()) }', "calling `serde_json::Error::line` (#1627)", "serde"],
  ["serde's field_identifier", '#[derive(serde::Deserialize)] #[serde(field_identifier, rename_all = "lowercase")] pub enum F { A, B }\npub fn f(s: &str) -> bool { serde_json::from_str::<F>(s).is_ok() }', "`#[serde(field_identifier)]` (#1628)", "serde"],
  ["a map keyed by a tuple in JSON", 'pub fn f(m: &std::collections::BTreeMap<(i32, i32), u32>) -> String { serde_json::to_string(m).unwrap() }', "a map key of `(i32, i32)` in JSON (#1625)", "serde"],
  ["a map read keyed by a tuple in JSON", 'pub fn f(s: &str) -> usize { serde_json::from_str::<std::collections::BTreeMap<(i32, i32), u32>>(s).map_or(0, |m| m.len()) }', "a map key of `(i32, i32)` in JSON (#1625)", "serde"],
  // A map's is written since #1540; a type parameter's isn't, as its type
  // can't say whether it's an `Option`, which serde refuses there (#1568).
  ["an internally tagged newtype variant of a type parameter", '#[derive(serde::Serialize)] #[serde(tag = "t")] pub enum E<T> { M(T) }\npub fn f(e: &E<u32>) -> String { serde_json::to_string(e).unwrap() }', "an internally tagged newtype variant of a type parameter (#1568)", "serde"],
  // std's adapters that forward a provided method to what they hold,
  // `Chain::find` each side's `find`, run an iterator's own, which their
  // forms carry, but an own one that asks a fact of what it's given, which
  // the forms that pass a call on as it's given, `$lazyChain`'s, don't
  // pass on; and std's default that calls another the iterator writes,
  // `max_by`'s `reduce`, where rust-js runs std's: refused where it's
  // made or called. `is_sorted`'s `is_sorted_by` is that call, and
  // `is_sorted_by`'s `all` past its first item (#2653, #2738).
  ["a chain of an iterator whose own find asks a fact of what it's given", 'pub struct C(u32);\nimpl Iterator for C { type Item = u32; fn next(&mut self) -> Option<u32> { self.0 += 1; (self.0 <= 3).then_some(self.0) } fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> { Some(std::mem::size_of::<P>() as u32) } }\npub fn f() -> Option<u32> { C(0).chain(0..3).find(|x| *x > 1) }', "a `std::iter::Chain<C, std::ops::Range<u32>>`, whose `<std::iter::Chain<A, B> as std::iter::Iterator>::find` runs what it holds' own, where an iterator's own `find` or `rfind` asks a fact of what it's given, which rust-js's `std::iter::Chain<C, std::ops::Range<u32>>` doesn't pass on (#2653)"],
  ["generic code given a chain of an iterator whose own find asks a fact of what it's given", 'pub struct C(u32);\nimpl Iterator for C { type Item = u32; fn next(&mut self) -> Option<u32> { self.0 += 1; (self.0 <= 3).then_some(self.0) } fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> { Some(std::mem::size_of::<P>() as u32) } }\nfn fnd<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> { it.find(|x| *x > 1) }\npub fn f() -> Option<u32> { fnd(C(0).chain(0..3)) }', "a `std::iter::Chain<C, std::ops::Range<u32>>`, whose `<std::iter::Chain<A, B> as std::iter::Iterator>::find` runs what it holds' own, where an iterator's own `find` or `rfind` asks a fact of what it's given, which rust-js's `std::iter::Chain<C, std::ops::Range<u32>>` doesn't pass on (#2653)"],
  ["std's max_by of an iterator that writes its own reduce", 'pub struct C(u32);\nimpl Iterator for C { type Item = u32; fn next(&mut self) -> Option<u32> { self.0 += 1; (self.0 <= 3).then_some(self.0) } fn reduce<F: FnMut(u32, u32) -> u32>(self, _f: F) -> Option<u32> { None } }\npub fn f() -> Option<u32> { C(0).max_by(|a, b| a.cmp(b)) }', "a call of std's `std::iter::Iterator::max_by` of `C`, which runs an iterator's own provided method, where rust-js runs std's default (#2653)"],
] as [string, string, string, string?][]) {
  test(`${name} reports a source location and preserves existing output`, () => {
    const dir = fixture("diagnostic");
    const input = join(dir, "lib.rs"), output = join(dir, "lib.js"), manifest = join(dir, "manifest.json");
    writeFileSync(input, source);
    // Of `"std"`, the build of std's iterator structs (ADR 0908).
    const crates = crate === "js" ? (buildReact(), ["--extern", `js=${join(target, "libjs.rmeta")}`, "-L", target]) : crate && crate !== "std" ? buildSerde() : [];
    const build = crate === "std" ? ["--std-iterators"] : [];
    const args = [compiler, input, "-o", output, "--manifest", manifest, ...build, ...(crates.length ? ["--", ...crates] : [])];
    rmSync(output, { force: true });
    rmSync(output + ".map", { force: true });
    rmSync(manifest, { force: true });
    // A compile that doesn't end is a failure, not the test's timeout: a
    // layout asked one wider each round, without end (#1430).
    const rejected = Bun.spawnSync(args, { timeout: 45_000 });
    expect(rejected.exitCode).not.toBe(0);
    expect(rejected.stderr.toString()).toContain(message);
    expect(rejected.stderr.toString()).toContain("lib.rs:");
    // Each of rust-js's says it's rust-js's, as what reads a compile's
    // errors tells a refusal from a crash by it (`compileFailure`): an
    // untagged enum's too, which the metamorphic net took for crashes
    // (#939). rustc's own, `error[E0308]`, are rustc's.
    const said = rejected.stderr.toString().split("\n").filter((line) => line.startsWith("error: ") && !line.startsWith("error: aborting"));
    expect(said.filter((line) => !line.startsWith("error: rust-js"))).toEqual([]);
    expect(existsSync(output)).toBe(false);
    expect(existsSync(manifest)).toBe(false);
    writeFileSync(output, "last successful build");
    writeFileSync(output + ".map", "previous map");
    expect(Bun.spawnSync(args).exitCode).not.toBe(0);
    expect(readFileSync(output, "utf8")).toBe("last successful build");
    expect(readFileSync(output + ".map", "utf8")).toBe("previous map");
  });
}

// rust-js is a stable release's rustc (ADR 0109): a crate's own
// `#![feature]` is refused, as that release refuses it, unless
// `RUSTC_BOOTSTRAP=1`, as for rustc. rust-js has no feature of its own to
// turn on (ADR 0110), so one it once used is refused too.
test("a crate's own #![feature] is refused, as on a stable release", () => {
  const dir = fixture("stable-feature");
  const compile = (source: string, bootstrap?: string) => {
    const input = join(dir, "lib.rs");
    writeFileSync(input, source);
    const { RUSTC_BOOTSTRAP: _, ...env } = process.env;
    return Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")], { env: bootstrap ? { ...env, RUSTC_BOOTSTRAP: bootstrap } : env });
  };
  const never = "#![feature(never_type)]\npub fn f() -> u32 { 1 }\n";
  const refused = compile(never);
  expect(refused.exitCode).not.toBe(0);
  expect(refused.stderr.toString()).toContain("error[E0554]: `#![feature]` may not be used on the stable release channel");
  expect(refused.stderr.toString()).toContain("lib.rs:1:1");
  expect(compile(never, "1").exitCode).toBe(0);
  expect(compile("#![feature(register_tool)]\n#![register_tool(rust_js)]\npub fn f() -> u32 { 1 }\n").exitCode).not.toBe(0);
  expect(compile("pub fn f() -> u32 { 1 }\n").exitCode).toBe(0);
});

// rust-js's syntax is stable Rust's (ADR 0110): what it turns on for itself
// isn't a program's to use. Each of these is refused as stable 1.100.0
// refuses it, which its rustc confirms; `rust_js`'s attributes are rust-js's.
test("a program can use no unstable feature rust-js's syntax once used", () => {
  const dir = fixture("stable-syntax");
  const { RUSTC_BOOTSTRAP: _, ...env } = process.env;
  const input = join(dir, "lib.rs");
  const verdicts = (source: string) => {
    writeFileSync(input, source);
    const js = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")], { env });
    const rustc = Bun.spawnSync(["rustc", "--edition=2024", "--crate-type=lib", "--emit=metadata", input, "-o", join(dir, "lib.rmeta")], { env, cwd: root });
    const first = (text: string) => text.split("\n").find((line) => line.startsWith("error")) ?? "";
    return { rustJs: js.exitCode === 0, rustc: rustc.exitCode === 0, stderr: js.stderr.toString(), same: first(js.stderr.toString()) === first(rustc.stderr.toString()) };
  };
  for (const [feature, source] of [
    ["stmt_expr_attributes", "pub fn f() -> u32 { let x = #[allow(unused)] 5; x }\n"],
    ["decl_macro", "macro m() {}\npub fn f() {}\n"],
    ["register_tool", "#![register_tool(foo)]\npub fn f() {}\n"],
    ["custom_inner_attributes", "mod m {\n    #![rustfmt::skip]\n}\npub fn f() {}\n"],
  ]) {
    const v = verdicts(source);
    expect([feature, v.rustc]).toEqual([feature, false]);
    expect([feature, v.rustJs]).toEqual([feature, false]);
    // The same error, rustc's own: a stable release names no feature to turn on.
    expect([feature, v.same]).toEqual([feature, true]);
  }
  // A binding's attribute is rust-js's own tool's, which a program needs no
  // feature to write.
  const binding = verdicts('#[rust_js::link_name = "Date.now"]\npub fn now() -> f64 {\n    unreachable!()\n}\n');
  expect([binding.rustJs, binding.stderr]).toEqual([true, ""]);
});

// A binding crate rustc builds, as webapi's is: its function in an `extern`
// block is refused where a program rust-js compiles calls it, its error
// saying the one form (ADR 0373).
test("another crate's function in an extern block is refused where it's called", () => {
  const dir = fixture("extern-fn-dep");
  writeFileSync(join(dir, "dep.rs"), 'unsafe extern "Rust" {\n    #[link_name = "Math.max"]\n    pub safe fn max(a: f64, b: f64) -> f64;\n}\n');
  run([compiler, "--rustc", "--edition=2024", "--crate-type=lib", "--crate-name=dep", "--emit=metadata", "--target=wasm32-unknown-unknown",
    join(dir, "dep.rs"), "-o", join(dir, "libdep.rmeta")]);
  const compile = (rust: string) => {
    writeFileSync(join(dir, "lib.rs"), rust);
    const out = runSync([compiler, join(dir, "lib.rs"), "-o", join(dir, "lib.js"), "--", "--extern", `dep=${join(dir, "libdep.rmeta")}`, "-L", dir], dir, 60_000);
    return [out.code, out.stderr.includes("not in an `extern` block")];
  };
  // Called, and given as a value.
  expect(compile("pub fn f() -> f64 {\n    dep::max(1.0, 2.0)\n}\n")).toEqual([1, true]);
  expect(compile("pub fn f() -> Vec<f64> {\n    [1.0, 2.0].map(|x| x * 2.0).into_iter().zip([3.0, 1.0]).map(|(a, b)| (dep::max as fn(f64, f64) -> f64)(a, b)).collect()\n}\n")).toEqual([1, true]);
});

// The crate `--rustc` compiles, a binding crate's, writes no JS: a `From`
// into an untagged enum of its that does more than make its variant of its
// argument is refused where it's written. One of a callback it boxes as a
// `Box<dyn Fn>`, react's `Ref::Callback(Box::new(callback))`, is the
// function, as JS has it.
test("a binding crate's From into an untagged enum that does more is refused", () => {
  const dir = fixture("webapi-untagged-from-binding");
  const compiled = (source: string) => {
    writeFileSync(join(dir, "lib.rs"), source);
    return runSync([compiler, "--rustc", "--edition=2024", "--crate-type=lib", "--crate-name=dep", "--emit=metadata", "--target=wasm32-unknown-unknown", `--out-dir=${dir}`, join(dir, "lib.rs")], root, 60_000);
  };
  const refused = compiled(`#[cfg_attr(rust_js, rust_js::untagged)]
pub enum Detail {
    Text(String),
    Number(u32),
}

impl From<&str> for Detail {
    fn from(value: &str) -> Self {
        Self::Text(value.to_owned())
    }
}

impl From<String> for Detail {
    fn from(value: String) -> Self {
        Self::Text(value)
    }
}
`);
  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain("rust-js: a `From` into the untagged enum `Detail` of a crate rust-js writes no JS of, a binding crate's, is its variant of its argument");
  expect(refused.stderr.match(/untagged enum `Detail` of a crate/g)?.length).toBe(1);
  const boxed = compiled(`#[cfg_attr(rust_js, rust_js::untagged)]
pub enum Handler {
    Name(String),
    Callback(Box<dyn Fn(u32)>),
}

impl<F: Fn(u32) + 'static> From<F> for Handler {
    fn from(callback: F) -> Self {
        Handler::Callback(Box::new(callback))
    }
}
`);
  expect(boxed.stderr).toBe("");
  expect(boxed.code).toBe(0);
});

// A copied default's THIR is in its trait's terms, and what its patterns
// A library's generic `eq` of two `IntoIterator`s its consumers give: each side's `LengthFirst` its
// consumer's, so it compiles, as itertools' `equal` does (#1182). Of a map of one, which its
// consumers may make `TrustedLen` and no caller of it is seen to refuse, refused; of a filter,
// which isn't `TrustedLen`, it compiles.
test("a library's eq of what its consumers give compiles, of a map of it is refused, of a filter compiles", () => {
  const dir = fixture("library-generic-eq");
  const input = join(dir, "lib.rs");
  const build = (source: string) => {
    writeFileSync(input, source);
    const out = runSync([compiler, input, "-o", join(dir, "lib.js"), "--library", "--manifest", join(dir, "lib.manifest.json")], dir, 60_000);
    return out.stderr.split("\n").filter((line) => line.startsWith("error: rust-js"));
  };
  const given = build(
    "pub fn equal<I: IntoIterator, J: IntoIterator>(a: I, b: J) -> bool\nwhere\n    I::Item: PartialEq<J::Item>,\n{\n    a.into_iter().eq(b)\n}\n",
  );
  expect(given).toEqual([]);
  const refused = build(
    "pub fn equal<I: IntoIterator, J: IntoIterator>(a: I, b: J) -> bool\nwhere\n    I::Item: PartialEq<J::Item>,\n{\n    a.into_iter().map(|x| x).eq(b)\n}\n",
  );
  expect(refused.some((line) => line.includes("whose length std asks first") && line.includes("#1182"))).toBe(true);
  const filtered = build(
    "pub fn equal<I: IntoIterator, J: IntoIterator>(a: I, b: J) -> bool\nwhere\n    I::Item: PartialEq<J::Item>,\n{\n    a.into_iter().filter(|_| true).eq(b)\n}\n",
  );
  expect(filtered).toEqual([]);
});

// move is asked what it drops in its impl's (#828): a library's `[_, b]` of
// its `Self::Item`s, whose consumers' items may drop, moves a part a way
// MIR's lowering doesn't follow, and is refused, as a generic function's is.
test("a library's copied default moving part of its items compiles, as a generic function's does", () => {
  const dir = fixture("copied-default-pattern");
  const input = join(dir, "lib.rs");
  writeFileSync(
    input,
    "pub trait Ext: Iterator {\n    fn second(self) -> Option<Self::Item>\n    where\n        Self: Sized,\n    {\n        let pair: [Self::Item; 2] = Vec::from_iter(self).try_into().ok()?;\n        let [_, b] = pair;\n        Some(b)\n    }\n}\n\nimpl<T: Iterator + ?Sized> Ext for T {}\n",
  );
  const out = runSync([compiler, input, "-o", join(dir, "lib.js"), "--library", "--manifest", join(dir, "lib.manifest.json")], dir, 60_000);
  const errors = out.stderr.split("\n").filter((line) => line.startsWith("error: rust-js"));
  expect([out.code === 0, errors], out.stderr).toEqual([true, []]);
});

// Custom MIR (`#![feature(custom_mir)]`, Rustlantis's programs) may use a
// local before any write of it whole, which Rust refuses (E0381): a write
// of a part of it, `_2.1 = ..`, or a pointer to it, `&raw mut _1`. Its JS
// read a name it never declared; it's refused (#1382), and so is a read
// past its storage's end. One written whole first, then a part, compiles
// and runs, a parameter written as the body starts, and a `()` read before
// any write, which no write changes.
const customMir = (body: string, ret = "i32") => `#![feature(custom_mir, core_intrinsics)]
#![allow(internal_features)]
use core::intrinsics::mir::*;
#[custom_mir(dialect = "runtime", phase = "initial")]
pub fn f(x: i32) -> ${ret} {
    mir! {
        let _2: (i32, i32);
        let _3: i32;
        let _4: *mut i32;
        let _5: ();
        let _6: ();
        {
${body}
            Return()
        }
    }
}
pub fn main() {
    println!("{:?}", f(5));
}
`;
for (const [name, body] of [
  ["a part written first", "            _2.1 = x;\n            RET = x;"],
  ["a pointer to what nothing wrote", "            _4 = &raw mut _3;\n            (*_4) = x;\n            RET = _3;"],
  ["a read past its storage's end", "            _3 = x;\n            StorageDead(_3);\n            RET = _3;"],
]) {
  test(`custom MIR's use of a local before any write of it whole is refused: ${name}`, () => {
    const dir = fixture("custom-mir-unwritten");
    const input = join(dir, "lib.rs");
    writeFileSync(input, customMir(body));
    const compiled = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")], { env: { ...process.env, RUSTC_BOOTSTRAP: "1" } });
    expect(compiled.exitCode).not.toBe(0);
    expect(compiled.stderr.toString()).toContain(
      "rust-js does not support a use of a local before any write of it whole yet: only custom MIR writes it, as Rust refuses it (E0381), and its JS would read a name it never declared (#1382)",
    );
    expect(compiled.stderr.toString()).toContain("lib.rs:");
  });
}

test("custom MIR that writes a local whole before a part of it compiles and runs", () => {
  const dir = fixture("custom-mir-written");
  const input = join(dir, "lib.rs");
  writeFileSync(input, customMir("            _6 = _5;\n            _2 = (1_i32, 2_i32);\n            _2.1 = x;\n            RET = _2;", "(i32, i32)"));
  run([compiler, input, "-o", join(dir, "lib.js")], 120_000, { RUSTC_BOOTSTRAP: "1" });
  const ran = Bun.spawnSync(["node", "--input-type=module", "-e", `const m = await import(${JSON.stringify(join(dir, "lib.js"))}); m.main();`]);
  expect(ran.stdout.toString()).toBe("(1, 5)\n");
});

// Custom MIR may jump into a loop other than at its start, which Rust's
// loops never are: an irreducible graph, which the structuring of Ramsey's
// "Beyond Relooper" can't write as JS's loops; it's refused, where tidy
// broke its contracts (found probing #1383).
test("custom MIR's jump into a loop other than at its start is refused", () => {
  const dir = fixture("custom-mir-irreducible");
  const input = join(dir, "lib.rs");
  writeFileSync(input, "#![feature(custom_mir, core_intrinsics)]\n#![allow(internal_features)]\nuse core::intrinsics::mir::*;\n#[custom_mir(dialect = \"runtime\", phase = \"initial\")]\npub fn f(x: i32) -> i32 {\n    mir! {\n        let _2: i32;\n        let _3: bool;\n        {\n            _2 = 0_i32;\n            match x { 0 => bb1, _ => bb2 }\n        }\n        bb1 = {\n            _2 = _2 + 1_i32;\n            Goto(bb2)\n        }\n        bb2 = {\n            _2 = _2 + 2_i32;\n            _3 = _2 > 9_i32;\n            match _3 { true => bb3, _ => bb1 }\n        }\n        bb3 = {\n            RET = _2;\n            Return()\n        }\n    }\n}\npub fn main() {\n    println!(\"{} {}\", f(0), f(1));\n}\n");
  const compiled = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")], { env: { ...process.env, RUSTC_BOOTSTRAP: "1" } });
  expect(compiled.exitCode).not.toBe(0);
  expect(compiled.stderr.toString()).toContain(
    "rust-js does not support a jump into a loop other than at its start yet: only custom MIR writes it, as Rust's loops are entered at their start alone, and JS's loops have no other way in (#1383)",
  );
  expect(compiled.stderr.toString()).not.toContain("panicked");
});

// The intrinsics a number's or a pointer's method is, called as
// themselves, `core_intrinsics`' and Rustlantis's custom MIR's: each as
// its method, `bswap` `swap_bytes`, `fmaf64` `mul_add` rounded once,
// `arith_offset` `wrapping_offset`, as native Rust prints them (#1384).
test("intrinsics called as themselves run as their methods", () => {
  const dir = fixture("intrinsics-as-methods");
  const input = join(dir, "lib.rs");
  writeFileSync(input, "#![feature(core_intrinsics)]\n#![allow(internal_features)]\nuse core::intrinsics;\n\npub fn main() {\n    let x: u32 = 0x12345678;\n    let w: u64 = 0x0102030405060708;\n    let big: u128 = 1;\n    let s: i16 = -2;\n    println!(\"{:x} {:x} {}\", intrinsics::bswap(x), intrinsics::bswap(w), intrinsics::bswap(big));\n    println!(\"{} {}\", intrinsics::bitreverse(s), intrinsics::bitreverse(1u8));\n    println!(\"{} {} {}\", intrinsics::ctpop(x), intrinsics::ctlz(1u64), intrinsics::cttz(0x80u16));\n    println!(\"{:x} {:x}\", intrinsics::rotate_left(x, 8), intrinsics::rotate_right(x, 4));\n    println!(\"{:e} {:e}\", unsafe { intrinsics::fmaf64(0.1, 10.0, -1.0) }, unsafe { intrinsics::fmaf32(0.1, 10.0, -1.0) });\n    println!(\"{} {}\", unsafe { intrinsics::fmaf32(1.000244140625, 1.000244140625, 8.673617379884035e-19) }, 1.000244140625f32 * 1.000244140625 + 8.673617379884035e-19);\n    let v = [10u8, 20, 30, 40];\n    let p = unsafe { intrinsics::arith_offset(v.as_ptr(), 3) };\n    println!(\"{}\", unsafe { *intrinsics::arith_offset(p, -1) });\n}\n");
  run([compiler, input, "-o", join(dir, "lib.js")], 120_000, { RUSTC_BOOTSTRAP: "1" });
  const ran = Bun.spawnSync(["node", "--input-type=module", "-e", `const m = await import(${JSON.stringify(join(dir, "lib.js"))}); m.main();`]);
  expect(ran.stdout.toString()).toBe("78563412 807060504030201 1329227995784915872903807060280344576\n32767 128\n13 63 7\n34567812 81234567\n5.551115123125783e-17 1.4901161e-8\n1.0004884 1.0004883\n30\n");
});

// Custom MIR may copy a `Copy` enum and change either after, by a write
// to its variant's field, `(_2 as A).0 = 9`, which Rust can't write of an
// enum, and give a variable as the function's result then change it: each
// copy is apart, as Rust's, where JS shared one object (#1396). Its THIR
// is the `mir!` macro's calls, so what it changes in place is read from
// its MIR; and what a function gives is copied where custom MIR writes
// the variable after.
test("custom MIR's copy of a Copy enum it changes after is apart", () => {
  const dir = fixture("custom-mir-copied-enum");
  const input = join(dir, "lib.rs");
  writeFileSync(input, "#![feature(custom_mir, core_intrinsics)]\n#![allow(internal_features)]\nuse core::intrinsics::mir::*;\n\n#[derive(Debug, Clone, Copy)]\npub enum E {\n    A { x: i8, y: i64 },\n    B(u8),\n}\n\n#[custom_mir(dialect = \"runtime\", phase = \"initial\")]\npub fn f(n: i8) -> E {\n    mir! {\n        let _2: E;\n        let _5: E;\n        {\n            _2 = E::A { x: n, y: 2_i64 };\n            _5 = _2;\n            place!(Field::<i8>(Variant(_2, 0), 0)) = 9_i8;\n            RET = _5;\n            place!(Field::<i8>(Variant(_5, 0), 0)) = 7_i8;\n            Return()\n        }\n    }\n}\n\npub fn main() {\n    println!(\"{:?}\", f(1));\n}\n");
  run([compiler, input, "-o", join(dir, "lib.js")], 120_000, { RUSTC_BOOTSTRAP: "1" });
  const ran = Bun.spawnSync(["node", "--input-type=module", "-e", `const m = await import(${JSON.stringify(join(dir, "lib.js"))}); m.main();`]);
  expect(ran.stdout.toString()).toBe("A { x: 1, y: 2 }\n");
});

// A type's name too long for its error's line is printed in the error
// whole, as rustc's `--verbose` has it: rustc writes it to a file beside
// what it compiles to, `lib.long-type-<hash>.txt`, and a file compiled by
// rust-js alone has no such place, so it was written wherever the compiler
// ran, a checkout's root (#1466, ADR 1118, amended). A closure's name holds
// its file's whole path, long in any fixture.
test("a long type's name is printed in its error, and no file of it is written where the compiler runs", () => {
  const dir = fixture("a-long-type-name-is-printed-in-its-error-and-written-to-no-file");
  const input = join(dir, "lib.rs");
  writeFileSync(input, "pub fn f() -> u32 { let g = || 1u32; g }\n");
  const rejected = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")], { cwd: dir, timeout: 45_000 });
  expect(rejected.exitCode).not.toBe(0);
  const stderr = rejected.stderr.toString();
  expect(stderr).toContain(`found closure \`{closure@${input}:1:29: 1:31}\``);
  expect(stderr).not.toContain("has been written to");
  expect(readdirSync(dir).sort()).toEqual(["lib.rs"]);
});

// A write in place of a `Copy` type whose copies are left out is refused as
// rust-js's own error, never a wrong answer (#1665): with no program
// reaching it once the mutation set is filled, a compile forgets `Pair` of
// that set, `--without-mutated`, as ADRs 1127 and 1128 forget a fact or a
// recogniser, so the guard is held by itself, not by a gap.
test("a write in place of a type whose copies are left out is refused, naming #1665", () => {
  const dir = fixture("copies-left-out");
  const input = join(root, "test/corpus/copy_written_whole_by_generic_code_is_its_own.rs");
  const out = runSync([compiler, "--without-mutated", "Pair", input, "-o", join(dir, "case.js"), "--", "--edition=2024"], dir, 60_000);
  const errors = out.stderr.split("\n").filter((line) => line.startsWith("error: rust-js"));
  expect(errors, out.stderr).toEqual([
    "error: rust-js does not support writing a `Pair` in place, `$cellOf` yet: rust-js leaves out its copies, as it doesn't know the type is changed in place: an internal error (#1665)",
  ]);
});

// A fold of generic code's `Box<I>` by a closure that holds a destructor:
// std's default `fold` drops its `f` before the box, which the box's
// consumer closing it first would turn around, so the box of a type
// parameter is its type parameter's, dropped after by its own drop, and
// that's refused where a destructor is given, as it is of the type
// parameter itself (#2219, ADR 1177).
test("generic code's Box<I> folded by a closure that holds a destructor is refused, not dropped out of order", () => {
  const dir = fixture("boxed-param-fold-holding");
  const input = join(dir, "lib.rs");
  writeFileSync(input, "struct D(u32);\nimpl Drop for D {\n    fn drop(&mut self) {\n        println!(\"drop {}\", self.0);\n    }\n}\nstruct Own(u32);\nimpl Iterator for Own {\n    type Item = D;\n    fn next(&mut self) -> Option<D> {\n        self.0 = self.0.checked_sub(1)?;\n        Some(D(self.0))\n    }\n    fn size_hint(&self) -> (usize, Option<usize>) {\n        (self.0 as usize, Some(self.0 as usize))\n    }\n}\nimpl DoubleEndedIterator for Own {\n    fn next_back(&mut self) -> Option<D> {\n        self.next()\n    }\n}\nimpl ExactSizeIterator for Own {}\nimpl Drop for Own {\n    fn drop(&mut self) {\n        println!(\"drop Own\");\n    }\n}\nfn folded<I: DoubleEndedIterator<Item = D> + ExactSizeIterator>(it: Box<I>) -> u32 {\n    let held = D(91);\n    it.fold(0, move |n, x| {\n        let _held = &held;\n        n + x.0\n    })\n}\npub fn main() {\n    println!(\"{}\", folded(Box::new(Own(3))));\n}\n");
  const compiled = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")]);
  expect(compiled.exitCode).not.toBe(0);
  expect(compiled.stderr.toString()).toContain("rust-js does not support giving `folded`'s `I` a type with a destructor, where it takes none yet");
  expect(compiled.stderr.toString()).not.toContain("panicked");
});

// The same through a trait's method (#2276): a default copied into impls of
// no, one and two type parameters, which records its requirement as the
// default numbers its parameters (`declared_param`), and an impl's own
// method, each checked where a call resolves to it, and a call generic code
// makes through the trait checked against every impl's, as any may run.
test("a trait's method that takes no destructor is refused where it's given one, as a function's is", () => {
  const prelude = "struct D(u32);\nimpl Drop for D {\n    fn drop(&mut self) {\n        println!(\"drop {}\", self.0);\n    }\n}\nstruct Own(u32);\nimpl Iterator for Own {\n    type Item = D;\n    fn next(&mut self) -> Option<D> {\n        self.0 = self.0.checked_sub(1)?;\n        Some(D(self.0))\n    }\n    fn size_hint(&self) -> (usize, Option<usize>) {\n        (self.0 as usize, Some(self.0 as usize))\n    }\n}\nimpl DoubleEndedIterator for Own {\n    fn next_back(&mut self) -> Option<D> {\n        self.next()\n    }\n}\nimpl ExactSizeIterator for Own {}\nimpl Drop for Own {\n    fn drop(&mut self) {\n        println!(\"drop Own\");\n    }\n}\nfn folded<I: DoubleEndedIterator<Item = D> + ExactSizeIterator>(it: Box<I>) -> u32 {\n    let held = D(91);\n    it.fold(0, move |n, x| {\n        let _held = &held;\n        n + x.0\n    })\n}\n";
  const viaDefault = "trait Via {\n    fn via<U, I: DoubleEndedIterator<Item = D> + ExactSizeIterator>(&self, _u: U, it: Box<I>) -> u32 {\n        folded(it)\n    }\n}\n";
  const viaOwn = "trait Via {\n    fn via<U, I: DoubleEndedIterator<Item = D> + ExactSizeIterator>(&self, _u: U, it: Box<I>) -> u32;\n}\nstruct Y;\nimpl Via for Y {\n    fn via<U, I: DoubleEndedIterator<Item = D> + ExactSizeIterator>(&self, _u: U, it: Box<I>) -> u32 {\n        folded(it) + 1\n    }\n}\n";
  const through = "fn through<T: Via>(t: &T) -> u32 {\n    t.via(D(7), Box::new(Own(3)))\n}\n";
  const cases: [string, string, string][] = [
    ["no-params", viaDefault + "struct Z;\nimpl Via for Z {}\npub fn main() {\n    println!(\"{}\", Z.via(D(7), Box::new(Own(3))));\n}\n", "`Via::via`'s `I`"],
    ["one-param", viaDefault + "struct One<A>(A);\nimpl<A> Via for One<A> {}\npub fn main() {\n    println!(\"{}\", One(1u8).via(D(7), Box::new(Own(3))));\n}\n", "`Via::via`'s `I`"],
    ["two-params", viaDefault + "struct Two<A, B>(A, B);\nimpl<A, B> Via for Two<A, B> {}\npub fn main() {\n    println!(\"{}\", Two(1u8, 2u8).via(D(7), Box::new(Own(3))));\n}\n", "`Via::via`'s `I`"],
    ["generic-default", viaDefault + "struct Z;\nimpl Via for Z {}\n" + through + "pub fn main() {\n    println!(\"{}\", through(&Z));\n}\n", "`Via::via`'s `I`"],
    ["own-method", viaOwn + "pub fn main() {\n    println!(\"{}\", Y.via(D(7), Box::new(Own(3))));\n}\n", "`<Y as Via>::via`'s `I`"],
    ["generic-own-method", viaOwn + through + "pub fn main() {\n    println!(\"{}\", through(&Y));\n}\n", "`Via::via`'s `I`"],
  ];
  for (const [name, source, what] of cases) {
    const dir = fixture(`trait-method-takes-no-drops-${name}`);
    const input = join(dir, "lib.rs");
    writeFileSync(input, prelude + source);
    const compiled = Bun.spawnSync([compiler, input, "-o", join(dir, "lib.js")]);
    expect([name, compiled.exitCode === 0]).toEqual([name, false]);
    expect([name, compiled.stderr.toString()]).toEqual([name, expect.stringContaining(`rust-js does not support giving ${what} a type with a destructor, where it takes none yet`)]);
  }
});

// An iterator JS holds as no object, a fieldless enum's string, given to
// generic code that holds an iterator as the value itself (ADR 0061), is
// given it in a place of its own, `{ value: x }` (#2255). Inside what
// crosses, where what holds it holds it otherwise, a `Vec<I>` generic code
// makes or a struct of the crate's its caller builds, it's refused, never
// a wrong answer. Given by value, a unit struct's too, and as a `&mut`,
// compile.
test("a non-object iterator held otherwise inside what crosses into generic code is refused, naming #2255", () => {
  const dir = fixture("placed-iterator");
  const light = `#[derive(Clone, Copy, Debug)]
enum Light {
    Red,
    Green,
}
impl Iterator for Light {
    type Item = u8;
    fn next(&mut self) -> Option<u8> {
        *self = match self {
            Light::Red => Light::Green,
            Light::Green => Light::Red,
        };
        Some(1)
    }
}
#[derive(Clone, Copy, Debug)]
struct Unit;
impl Iterator for Unit {
    type Item = u8;
    fn next(&mut self) -> Option<u8> {
        Some(0)
    }
}
fn both<I: Iterator>(a: I, b: I) -> Vec<I> {
    vec![a, b]
}
struct Wrap<I> {
    inner: I,
}
impl<I: Iterator> Wrap<I> {
    fn step(&mut self) -> Option<I::Item> {
        self.inner.next()
    }
}
fn restored<I: Iterator + Clone>(it: &mut I) -> Option<I::Item> {
    let old = it.clone();
    let item = it.next();
    *it = old;
    item
}
`;
  const refused = (name: string, body: string) => {
    const input = join(dir, `${name}.rs`);
    writeFileSync(input, `${light}pub fn main() {\n${body}\n}\n`);
    const out = runSync([compiler, input, "-o", join(dir, `${name}.js`)], dir, 60_000);
    return out.stderr.split("\n").filter((line) => line.startsWith("error: rust-js"));
  };
  expect(refused("vec", "    println!(\"{:?}\", both(Light::Red, Light::Green));")).toEqual([
    "error: rust-js does not support a `Light` inside a `std::vec::Vec<I>` of generic code's, which holds it in a place of its own, `{ value }`, where its caller holds it as it is (#2255) yet",
  ]);
  expect(refused("struct", "    let mut w = Wrap { inner: Light::Red };\n    println!(\"{:?}\", w.step());")).toEqual([
    "error: rust-js does not support a `Light` inside a `&mut Wrap<I>` of generic code's, which holds it in a place of its own, `{ value }`, where its caller holds it as it is (#2255) yet",
  ]);
  const compiles = [
    "    let mut l = Light::Red;",
    "    let v: Vec<u8> = Light::Green.take(2).collect();",
    "    println!(\"{v:?} {:?} {:?} {l:?}\", restored(&mut l), l.nth(1));",
    "    let w: Vec<u8> = Unit.take(2).collect();",
    "    println!(\"{w:?}\");",
  ].join("\n");
  expect(refused("compiles", compiles)).toEqual([]);
  expect(existsSync(join(dir, "compiles.js"))).toBe(true);
});
