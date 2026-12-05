# Known limitations

What rust-js doesn't do yet. It never writes JS that runs differently from
Rust by accident: what it can't compile as Rust runs, it refuses, with an
error that names it, `rust-js does not support .. yet`
([ADR 0006](../decisions/0006-errors-and-unsupported-features.md)). This page
lists what's refused. How a program that compiles behaves is
[the semantics](semantics.md), area by area, and where it deliberately
differs from native Rust, [its one list](semantics.md#differences-from-native-rust-in-one-list).

A refusal an open issue covers names it, `(#N)`, at the end of what it
says isn't supported, before `yet`, beside a decision it names, `(ADR
1114, #1283)`: ``rust-js does not support calling `std::hint::spin_loop`
(#1285) yet``; and the line here says it too, so
whoever meets one finds what's left to do. The words are the refusal's
own, as its owner writes them; the issue goes with the fix that lifts it.

Many of these will go; this page goes with them. Each item that's refused
at compile time ends with an example, which `test/limitations.test.ts`
compiles: one that compiles fails the test, so the page is kept true. A
change that lifts a refusal removes its line here; one that adds a refusal
a person can meet adds one.

One error guards rust-js itself rather than a feature: each compile checks
its own drop elaboration against rustc's, and a drop it would make
otherwise than rustc's, a value dropped that Rust never drops there or the
reverse, is refused with the place and both answers, ``rust-js: this drop
in `main` is elaborated otherwise than rustc's drop elaboration``; so is
one it can't find among rustc's drops to compare, ``rust-js: this drop in
`main` can't be compared with rustc's drop elaboration``. Each is
checked on the way a panic unwinds too, where a panic in JS can reach,
and said so, ``rust-js: this drop in `main`, as a panic unwinds, is
elaborated otherwise than rustc's drop elaboration``. No program is
known to meet any of them; one that does is a rust-js bug to report
([ADR 0364](../decisions/0364-mir-lowering.md), #2112).

Where to see more:

- **rustc's own run-pass tests**: each in scope that fails is in
  [`test/rustc-known-failures.txt`](../../test/rustc-known-failures.txt), with
  its first error ([ADR 0089](../decisions/0089-rustc-tests.md)). Most need
  addressable memory, below.
- **Crates from crates.io**: how they compile, and what's refused, in
  [Crates from crates.io](libraries/crates-io.md); which compile and run,
  and what stops the rest, in [the crate corpus](../crate-corpus.md).
- **React and JSX**: [their own pages](README.md#react).

## Memory and unsafe code

JS has no addressable memory: a value is an object or a number, not bytes
at an address. rust-js gives raw pointers, `transmute` and the like the
meaning Rust's have where it can model them: a raw pointer to a local or
into an array, its `add`, `offset_from` and `byte_offset_from`, a slice's
`as_ptr_range`, `ptr::swap_nonoverlapping`, `ptr::swap`, `ptr::replace`
and `ptr::copy` of what overlaps, each source read whole before it's
written, as std's are, and of more than one `[T; N]` through a pointer
to part of an array cast to an array's type, which `add` steps by its
array, a `transmute` between types of
numbers alone (`u16` to `[u8; 2]`, a struct of two `u32`s to a `u64`),
`slice::from_raw_parts` of an array's pointer, its items read as the
pointer's type, and `from_raw_parts_mut`'s, written where their bytes are,
a slice's pointer cast to an array's, `ptr::read(input as *const _ as
*const [u8; 16])` and its `ptr::write`, the slice's first items read or
written where they are (#1402),
a `u32` array's bytes written through a `&mut [u8]` (#1257), an allocation of `std::alloc::alloc`'s used as its bytes
([ADR 0417](../decisions/0417-an-allocation-is-an-array-of-slots.md)). A
field's address is in the allocation its object is stored in, however the
pointer reached it, through a reference, a call, an iterator: a crate that
asks an address records where its objects are stored where a reference to
them is made, and an array's item stays at its index times its size when
generic code, which doesn't know that size, borrows the array again (#2677);
generic code that can't see each type its callers give, an impl's own type
parameter, is told by its caller where its object is in a slot, and a
pointer it makes to a value that's an `Rc`, a `Box` or a reference, whose
JS is what it points to, not the slot holding it, is refused, as it is
where the type is known (#2697)
([ADR 0562](../decisions/0562-a-pointer-is-a-place-and-an-address.md), amended). What a `RefCell`, a
`Cell`, a `Mutex` or an `RwLock` lends, an `Option`'s payload and a
variant's field are inside it, at the offset rustc lays them out at, past
a borrow flag, a lock's state or a tag; a pointer to an `Option` of a
struct, or a `RefCell` of one, which JS holds as the struct, made of a
reference to it, is the struct's address less that offset (#1114). A `#[repr(transparent)]`
struct is its field, so a `transmute` between them, by value or through
either reference, is the value itself
([ADR 0584](../decisions/0584-a-transparent-struct-is-its-field.md)). What
reads memory by where it is, it refuses:

- A raw address of an immutable `static`: `static N: u32 = 7; let p = &raw const N; println!("{}", unsafe { *p });`
- A `&mut` to a `static mut`, which Rust 2024 denies too (`static_mut_refs`); a pointer to it, `&mut *addr_of_mut!(N)`, compiles: `static mut N: u32 = 0; #[allow(static_mut_refs)] let r = unsafe { &mut N }; *r += 1;`
- A `transmute` of an enum, whose bytes a niche or a tag lays out: `#[repr(u8)] enum Size { One = 1 } let n: u8 = unsafe { std::mem::transmute::<Option<Size>, u8>(None) }; let _ = (n, Size::One);`
- A `static` of a reference to another `static`'s array or item; one to a literal or a `const` compiles: `static NAMES: [&str; 2] = ["x", "y"]; static REF: &[&str] = &NAMES; println!("{}", REF.join(""));`
- A shared reference to a number given to generic code that may let it out as a raw pointer, which would be of a copy ([1114](../decisions/1114-a-reference-a-pointer-may-leave-with-is-its-places-pointer.md)): `fn ptr_from_ref<T: ?Sized>(r: &T) -> *const T { r } let n = 5u32; let p = ptr_from_ref(&n); println!("{}", unsafe { *p });`
- `==` or `{:?}` of raw pointers in generic code to a type that holds a type parameter, `NonNull<Node<T>>`, whose size rust-js can't give: `struct Node<T>(T); fn same<T>(a: *const Node<T>, b: *const Node<T>) -> bool { a == b } let n = Node(1); println!("{}", same(&n, &n));`
- In a crate that asks an address, a pointer made of a reference in generic code, `r as *const T`, where the crate gives `T` both an `Option` of a struct, which JS holds as the struct, past its tag, and a type that isn't held so: one JS can't be both. Make it where the type is known (#1114): `#[repr(C)] struct P(u8, u32); fn at<T>(r: &T) -> usize { r as *const T as usize } let p = P(1, 2); let o = Some(P(3, 4)); println!("{} {}", at(&p), at(&o));`
- In a crate that asks an address of the type it lends, std's function that lends a value from its receiver's own storage where JS keeps it in a `$some` box, a `OnceCell` or a `Peekable` of an `Option` of an object (#1513); or in a library that asks no address. Generic code whose instances keep the lent value at different offsets is given its offset by each caller ([1131](../decisions/1131-where-std-lends-from-is-its-callers-fact.md)). An object lent, `OnceCell::get`, `Peekable::peek`, `Result::as_ref` and their `&mut` forms, is recorded as stored in the receiver (#1475), and a `&mut` to a number is a handle on its place there (#1474). Otherwise, take what it holds by value, keep it in a `RefCell`, an `Option` or a struct's field, or reach it by a pattern, `if let Ok(x) = &r`: `#[repr(C)] struct P(u8, u32); let c = std::cell::OnceCell::new(); let _ = c.set(Some(P(1, 2))); println!("{}", c.get().unwrap() as *const Option<P> as usize);`
- A `&mut` of a `&mut` of an object, a `&mut &mut [u8]`, given to generic code (#1632): `fn fill<W: std::io::Write>(mut w: W) { let _ = w.write(&[9]); } let mut buf = [0u8; 2]; let mut s: &mut [u8] = &mut buf; fill(&mut s);`
- A value of std's type whose own address is taken, moved, a `Vec` or a `HashMap`: JS holds it in a form of its own, a `Vec`'s header and items one object, so a copy would be another's items and the same object the same address ([1132](../decisions/1132-a-move-of-an-addressed-local-copies-it.md), #1551). Take the address of what it holds, or of a struct that holds it: `let v = vec![1u8, 2]; let at = &raw const v as usize; let k = v; println!("{}", at == &raw const k as usize);`
- The address through a `&mut dyn` of a number, a place JS can't share, where the `&mut` it's made of is one a function was given, or one read out of a field or an item, which records no place, `d as *mut dyn T as *mut i32 as usize` of `let d: &mut dyn T = r;` of a parameter `r: &mut i32`: refused as the program runs, as what it's made of is known only then; reads and writes through it are right (#1527).
- In a crate that asks an address, a raw pointer to what a guard `Ref::map` or `RefMut::map` gave lends, of a number, where its closure's result is no reborrow of fields of what it's given, `|v| &v[0]`: JS holds it apart from its cell, a place on no record (#2650). Refused where the map and the pointer are in one body, and as the program runs where the guard reaches the pointer through a parameter. A closure of fields, `|p| &p.inner.b`, gives the guard its place. Reach it so, or take the pointer through the cell's own guard, `&raw const c.borrow()[0]`: `let c = std::cell::RefCell::new(vec![1u32, 2]); let m = std::cell::Ref::map(c.borrow(), |v| &v[0]); println!("{}", &*m as *const u32 as usize);`
- A raw pointer to what `Option::as_mut()` lends where JS keeps the payload in a `$some` box, an `Option` of an `Option` of an object, or where the `Option` isn't a local, which JS holds in a cell made at each call, a place on no record, so two pointers to one place would differ (#1513); of an `Option` local of an unboxed payload it's a handle on the local's place (#1502). Of a crate's own function that returns its `&mut` parameter, reborrowed through raw-pointer casts that keep its place, httparse's `deinit_slice_mut`, given a parameter given its place's pointer, it's that pointer (ADR 1114, #1513). Take the pointer of the `Option` itself, or match on it, `if let Some(x) = &mut o`: `let mut o = Some(Some((1u8, 2u32))); let at = &raw const *o.as_mut().unwrap(); println!("{}", at == &raw const *o.as_mut().unwrap());`
- An `Rc` of a `fn` pointer or item cloned, or upgraded from a `Weak`, before it's made an `Rc<dyn Fn>`, where the crate reads a `dyn Fn`'s address: each would be a function of its own, two of one allocation. Cloned by any route: written, `held.clone()`, named as a value, `map(Rc::clone)`, or through a bound, `held.to_owned()`, generic code given it, `dup(&held)`, or a `dyn` made of it whose impl clones it; generic code's clone of other types beside it leaves it be ([ADR 0959](../decisions/0959-ptr-eq-of-a-closure-made-with-its-rc.md), amended): `fn double(x: u32) -> u32 { x * 2 } let held: std::rc::Rc<fn(u32) -> u32> = std::rc::Rc::new(double); let a: std::rc::Rc<dyn Fn(u32) -> u32> = held.clone(); let b: std::rc::Rc<dyn Fn(u32) -> u32> = held; println!("{}", std::ptr::addr_eq(&*a, &*b));`

And refused when it runs, as a panic that says so, since which it is
depends on what the program does:

- A `TypeId`'s hash shown, which rust-js doesn't keep. Only an assertion
  that fails shows one: `assert_eq!` of two compiles. A pointer's address
  is shown, a number of rust-js's own ([ADR 0562](../decisions/0562-a-pointer-is-a-place-and-an-address.md)).
- Reading through a pointer with no place, an integer made a pointer, or
  the address of a value JS holds as itself, a number reached through a
  `&`; a pointer made of a reference to an `Option` that holds `None`,
  which JS holds as `undefined`, no place (#1114).
- A union's field read while it holds one whose bytes JS has none of, a
  `&str`'s or a `String`'s; plain data's bytes read as another type's
  ([ADR 0562](../decisions/0562-a-pointer-is-a-place-and-an-address.md)).
- A pointer to what has no bytes, a `String`, read as bytes; a pointer
  stepped outside an array or into what JS holds as a copy.
- An allocation of `alloc`'s used as its bytes and as another type's
  items both, or cast to another type's pointer past its first byte
  ([ADR 0417](../decisions/0417-an-allocation-is-an-array-of-slots.md)).
- A closure that holds a value with a destructor and only borrows it, called by `&` and also by value, `FnOnce`'s `call_once`, which drops it after the call: its body can't drop what it took at its end, as its first call would, so it's "called by `FnOnce`, which drops none of it"; called by value alone, given to an `F: FnOnce` or moved into a struct, a tuple, an array or an `Option` that generic code takes apart and calls, it compiles ([ADR 0470](../decisions/0470-a-function-given-by-value-is-dropped-where-its-taker-drops-it.md), #2600): `struct D; impl Drop for D { fn drop(&mut self) {} } fn once<F: FnOnce()>(f: F) { f() } let d = D; let f = move || { let _ = &d; }; f(); once(f);`

## Types

- A struct whose last field is a `dyn Debug`: `struct W<T: ?Sized> { n: u32, v: T } let w: Box<W<dyn std::fmt::Debug>> = Box::new(W { n: 1, v: 5u8 }); println!("{:?}", &w.v);`
- A struct whose last field is a `dyn`, behind a `Mutex`, which holds its value apart from the struct's `impl` (#375): `trait N { fn n(&self) -> u32; } struct A; impl N for A { fn n(&self) -> u32 { 1 } } struct W<T: ?Sized> { k: u32, v: T } let m = std::sync::Mutex::new(W { k: 0, v: A }); let d: &std::sync::Mutex<W<dyn N>> = &m; println!("{}", d.lock().unwrap().v.n());`
- A `RefCell` of a `dyn` of the crate's trait given to generic code as a cell of a type parameter, which its pair isn't: `trait N { fn n(&self) -> u32; } struct A; impl N for A { fn n(&self) -> u32 { 1 } } fn get<T: ?Sized + N>(c: &std::cell::RefCell<T>) -> u32 { c.borrow().n() } let c: &std::cell::RefCell<dyn N> = &std::cell::RefCell::new(A); println!("{}", get(c));`
- The `TypeId` of a type made of a type parameter, a closure's in generic code: `fn make<T: 'static>(t: T) -> std::any::TypeId { fn id<C: 'static>(_: &C) -> std::any::TypeId { std::any::TypeId::of::<C>() } let c = move || drop(t); id(&c) } println!("{:?}", make(1u8) == make(2u8));`
- `mem::discriminant` of a type only a caller knows, a type parameter's, whose variant generic code can't tell from its value alone (#1014, #1040): `fn same<T>(a: &T, b: &T) -> bool { std::mem::discriminant(a) == std::mem::discriminant(b) } println!("{}", same(&Some(1), &None));`
- `size_of_val` of a value without one size, a `dyn`'s: `let b: Box<dyn std::fmt::Debug> = Box::new(5u64); println!("{}", std::mem::size_of_val(&*b));`
- A map or set in generic code keyed by an enum made of a type parameter, `Option<T>`, whose class rust-js can't make of what its caller gives; a `T` itself is its caller's, a tuple's is its parts', an array's its item's, and a struct's its fields' where it derives what finds it, else its own impls' ([ADR 0466](../decisions/0466-a-generic-maps-class-is-its-callers.md), amended, #1346, #1360, #1371): `fn distinct<T: std::hash::Hash + Eq>(keys: Vec<Option<T>>) -> usize { keys.into_iter().collect::<std::collections::HashSet<_>>().len() } println!("{}", distinct(vec![Some(1), None]));`
- A `&mut` to an object given for a type parameter inside what generic code takes or gives, an `Option` or a field's part, which it has as a box and its caller as the object; a struct's field that holds it whole, regex-syntax's `ParserI<'s, P> { parser: P }` of a `&mut Parser`, holds generic code's box wherever the struct is (#1405), but a `&mut` to that field given to a function, `repoint(&mut slot.at, q)`, which would be to the box (#1421): `fn some<D>(d: Option<D>) -> Option<D> { d } let mut v = vec![1]; if let Some(r) = some(Some(&mut v)) { r.push(2); }`
- A `&mut` to an object given for a type parameter that's a closure's parameter: `fn apply<D, F: Fn(D) -> usize>(d: D, f: F) -> usize { f(d) } let mut v = vec![1]; println!("{}", apply(&mut v, |w: &mut Vec<i32>| w.len()));`
- A `&mut` to a boxed function, `&mut Box<dyn FnMut>`, given for a function-bound `F` that generic code also bounds by another trait, whose impl would be given the function where it writes through the box's place (#2720); or given through a trait whose entry gives back the `&mut F` generic code calls, `&mut dyn Lend<F>` or `G: Lend<F>`, where an entry of the trait also takes an `F` or gives one otherwise, or another of its bounds or associated items names it, or `F` is inside another of its arguments, `Lend<Option<F>>`, or the `dyn` is held otherwise than behind a reference, `Box<dyn Lend<F>>`: what's given back would have to be both the function it calls and the place a write through it changes (#2706). Of a trait whose entries only give back a `&mut F`, it compiles, the function read through: `trait Slot<T> { fn slot(&mut self) -> &mut T; fn put(&mut self, t: T); } impl<T> Slot<T> for T { fn slot(&mut self) -> &mut T { self } fn put(&mut self, t: T) { *self = t; } } fn call<F: FnMut(u32) -> u32>(f: &mut dyn Slot<F>) -> u32 { f.slot()(1) } let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10); let mut lent = &mut boxed; println!("{}", call(&mut lent));`
- A `&mut` to a boxed function, `&mut Box<dyn FnMut>`, given for a function-bound `F` that another of generic code's bounds names as its associated type, `S: Sink<Item = F>`, whose impl would be given the function where it writes through the box's place (#2723); or inside another type of what generic code takes, where generic code may call it and can't be given the function read through: `F` also given back or in another parameter, or bound by another trait, or the `&mut` held otherwise than by value in a tuple, an array, a `Vec`, an `Option`, a `Box` or a struct, behind a reference, `&mut Vec<F>`, `&mut Holder<F>`, or as an iterator's items, `impl IntoIterator<Item = F>` (#2721). Taken by value of an `F` only called, `Option<F>`, `(F, u32)`, `Vec<F>`, it compiles, each read through; kept and never called, `fn first<F: FnMut()>(v: Vec<F>) -> Option<F>`, too: `fn call_each<F: FnMut(u32) -> u32>(fs: &mut Vec<F>) -> u32 { fs.iter_mut().map(|f| f(1)).sum() } let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10); println!("{}", call_each(&mut vec![&mut boxed]));`
- A `&mut` to a plain closure or an iterator in a generic struct's field, which the struct holds in its field's box (#1405), where generic code bound by a function trait or `Iterator` may call or step it and it can't be given it read through: the struct behind a reference, `&mut Holder<F>`, an impl's `&mut self` method among them, or in an enum's variant or a struct that holds itself, a list's link, or `F` also given back, in another parameter or bound by another trait, `IntoIterator` among them; and a `&mut` to a collection in such a field for an `I: IntoIterator`, whose box generic code can't step (#2724). Taken by value, `run(Holder { f: &mut c, n: 3 })` of a `fn run<F: FnMut(u32) -> u32>(h: Holder<F>)`, it compiles, read through: `struct Holder<F> { f: F, n: u32 } impl<F: FnMut(u32) -> u32> Holder<F> { fn call(&mut self) -> u32 { (self.f)(self.n) } } let mut c = |x: u32| x + 1; let mut h = Holder { f: &mut c, n: 3 }; println!("{}", h.call());`
- A downcast of a `dyn Error` to a type whose `Error` impl is generic, whose dictionary keeps no `type_id` ([ADR 0331](../decisions/0331-dyn-any.md), amended): `#[derive(Debug)] struct W<E>(E); impl<E: std::fmt::Debug> std::fmt::Display for W<E> { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "{:?}", self.0) } } impl<E: std::fmt::Debug> std::error::Error for W<E> {} let e: Box<dyn std::error::Error> = Box::new(W(1u8)); println!("{}", e.is::<W<u8>>());`
- std's `From` of an `Option` or a `Vec<u8>` given to generic code bound by it, `impl Into<Option<u32>>`'s: `fn limit(l: impl Into<Option<u32>>) -> Option<u32> { l.into() } println!("{:?}", limit(5));`
- A `&mut` to an object of a type parameter's inside what generic code takes or gives, `Option<&mut T>` (#1421), though not a struct's field of a `&'a mut T`, which holds generic code's box wherever the struct is (#1405), nor a `PhantomData<&'a mut T>`, which holds no value: `struct P { x: i32 } struct Stack<T> { items: Vec<T> } impl<T> Stack<T> { fn top(&mut self) -> Option<&mut T> { self.items.last_mut() } } let mut s = Stack { items: vec![P { x: 1 }] }; if let Some(p) = s.top() { p.x += 1; }`
- A `&mut` to an object inside the type a generic impl is for, `Rc<&mut Loud>` given to generic code that reaches an impl over `&mut T` through `Rc<T>`'s, which reads it as generic code's box where the `Rc` holds the object (#2532, until [Campaign 6](https://github.com/rust-js-lang/rust-js/issues/2539) holds it as the object at any depth); give the generic code the `&mut` itself, `shown(&loud)` of a `loud: &mut Loud`, which it's given as its box: `use std::rc::Rc; struct Loud(u32); trait Show { fn show(&self) -> u32; } impl Show for Loud { fn show(&self) -> u32 { self.0 } } impl<T: Show> Show for Rc<T> { fn show(&self) -> u32 { (**self).show() } } impl<T: Show> Show for &mut T { fn show(&self) -> u32 { (**self).show() } } fn shown<T: Show>(x: &T) -> u32 { x.show() } let mut l = Loud(4); println!("{}", shown(&Rc::new(&mut l)));`
- A `&mut` to an object of a type parameter's inside what a method of a trait it's bound by takes or gives, which generic code, or a generic impl, calls through its dictionary, but within an `Option` or a tuple, which its impl's entry adapts: `Vec<&mut Self>` (#682, #685): `struct P { x: i32 } trait Pick { fn pick(&mut self, o: Vec<&mut Self>); } impl Pick for P { fn pick(&mut self, o: Vec<&mut Self>) { for o in o { o.x += 1; } } } fn go<S: Pick>(a: &mut S, b: &mut S) { a.pick(vec![b]) } let (mut a, mut b) = (P { x: 1 }, P { x: 2 }); go(&mut a, &mut b); println!("{}", b.x);`
- A clone of an `Rc<RefCell<dyn Trait>>` put where its type is written, a `Vec`'s item or a field: `use std::{cell::RefCell, rc::Rc}; trait Obs { fn hear(&self) -> u32; } struct A; impl Obs for A { fn hear(&self) -> u32 { 1 } } let e: Rc<RefCell<dyn Obs>> = Rc::new(RefCell::new(A)); let v: Vec<Rc<RefCell<dyn Obs>>> = vec![e.clone()]; println!("{}", v[0].borrow().hear());`
- A `Weak<RefCell<dyn Trait>>` of a counted `Rc`: `use std::{cell::RefCell, rc::{Rc, Weak}}; trait Obs { fn hear(&self) -> u32; } struct A; impl Obs for A { fn hear(&self) -> u32 { 1 } } let a = Rc::new(RefCell::new(A)); let w = Rc::downgrade(&a) as Weak<RefCell<dyn Obs>>; println!("{:?}", w.upgrade().map(|o| o.borrow().hear()));`
- Copying a `Copy` closure that changes what it captured, or what holds it, a tuple or a struct, where the crate never clones it; once it's cloned, or given to a `Copy` bound, each copy is its clone: `let mut n = 0; let mut bump = move || { n += 1; n }; let mut copy = bump; println!("{} {}", bump(), copy());`
- A lookup of a hash map or set whose keys are found by their own `Hash` and `Eq` by what a counted `Rc` key's `Borrow` gives, its value, which in JS is no key but the counts' object, `{ value, strong }` ([ADR 1120](../decisions/1120-a-hash-key-found-by-its-own-hash-and-eq.md), #1433); an `Rc` nothing counts, a `Box`, a `Vec` and a `String` are looked up by their `Borrow`'s value as std looks them up (#1288): `let k = std::rc::Rc::new(1u32); let s: std::collections::HashSet<std::rc::Rc<u32>> = [k.clone()].into(); println!("{} {}", s.contains(&1), std::rc::Rc::strong_count(&k));`
- Changing an `Option` through the `&mut` a call gives, `get_or_insert` or `insert` of `last_mut().unwrap()` or an entry's `or_insert`, which a binding of the `&mut` compiles: `let mut v = vec![None]; *v.last_mut().unwrap().get_or_insert(1) += 1; println!("{v:?}");`
- `Option<&T>` from a `&Option<T>`, `(&Some(7)).into()`: `let o: Option<&i32> = (&Some(7)).into(); println!("{o:?}");`
- A `RefCell`'s guard cloned, `Ref::clone`: `let c = std::cell::RefCell::new(1); let a = c.borrow(); let b = std::cell::Ref::clone(&a); println!("{} {}", *a, *b);`
- A `RefCell`'s guard given by `&mut` to generic code's `&mut T`, which may write it whole: Rust's write makes the variable the other cell's guard, where the JS of a guard is its cell's own object, which generic code's box would write in place (#2475); a `mem::swap` of two guards in the body that holds them compiles: `fn put<T>(slot: &mut T, v: T) { *slot = v; } let x = std::cell::RefCell::new(1); let y = std::cell::RefCell::new(2); let mut g = x.borrow_mut(); put(&mut g, y.borrow_mut()); println!("{}", *g);`
- A `RefCell`'s guard written whole by a closure that captures its variable by reference, `|| state = other`: its variable's release is decided by the guard it was first given, so the other cell's was never released (#2475); written where the variable is, `state = other;`, or in a `move` closure, it compiles: `let a = std::cell::RefCell::new(1); let b = std::cell::RefCell::new(2); let mut g = a.borrow_mut(); let h = b.borrow_mut(); let swap = || g = h; swap(); println!("{}", *g);`
- A `Cow<[RefCell<_>]>`'s `into_owned` or `to_mut`, and a slice's `join` of `RefCell`s: where std's code of each raises a borrowed cell's clone isn't known, a `join`'s two lines, its parts' and its separator's; `cow.to_vec()` and a `Vec` extended by `extend_from_slice` of each part are the same clones, whose lines it knows (#2627): `let parts = vec![vec![std::cell::RefCell::new(1)], vec![std::cell::RefCell::new(2)]]; println!("{:?}", parts.join(&std::cell::RefCell::new(0)));`
- Ordering `RefCell`s, `<` or `cmp`; `==` compiles: `let a = std::cell::RefCell::new(1); println!("{}", a < std::cell::RefCell::new(2));`
- A flattened state's cell borrowed where another borrow of it may meet it, and a `replace_with` whose function may borrow it: it's its class's own keys, which count no borrows; borrow it for a moment (ADR 1044, #687): `#[cfg_attr(rust_js, rust_js::tag = "status")] enum S { #[cfg_attr(rust_js, rust_js::name = "a")] A, #[cfg_attr(rust_js, rust_js::name = "b")] B { n: u32 } } #[cfg_attr(rust_js, rust_js::class)] struct T { #[cfg_attr(rust_js, rust_js::flatten)] state: std::cell::RefCell<S> } #[cfg_attr(rust_js, rust_js::class)] impl T { fn new(state: S) -> Self { T { state: std::cell::RefCell::new(state) } } } fn reset(t: &T, now: bool) { if now { *t.state.borrow_mut() = S::A; } } let t = T::new(S::B { n: 1 }); let held = t.state.borrow(); reset(&t, false); println!("{}", matches!(*held, S::B { .. }));`
- A flattened reference whose parent's object, a copy of what it refers to, a program could tell from its referent: a `&mut`, whose writes through the parent the referent wouldn't see; a referent with a `Cell` or `RefCell` of its own; one the crate changes in place or compares the address of, `ptr::eq` or a raw pointer; or the reference lent whole, `&report.item`; hold the struct itself, or read what's needed through the reference ([0204](../decisions/0204-flattened-props.md), amended, #1819). And a flattened JS object, a `&js::Dict` or a `Copy` handle, by reference, by value or given to a type parameter, which anything holding it may write after its parent's object copied its keys: copy it where it's made, `js::object::spread(..)`, as JS's `{ ...files }` does (#1822): `struct Item { hits: std::cell::Cell<u32> } struct Report<'a> { #[cfg_attr(rust_js, rust_js::flatten)] item: &'a Item, severity: u32 } let item = Item { hits: std::cell::Cell::new(0) }; let report = Report { item: &item, severity: 1 }; item.hits.set(5); println!("{} {}", report.item.hits.get(), report.severity);`
- A `OnceCell` made by `From`: `let c = std::cell::OnceCell::from(5); println!("{:?}", c.get());`
- `RefCell::into_inner` of a value with a destructor: `struct D(u32); impl Drop for D { fn drop(&mut self) {} } let c = std::cell::RefCell::new(D(1)); println!("{}", c.into_inner().0);`
- An `Rc` that's counted, `Rc::strong_count`, given on as an `Rc<dyn Trait>`: `trait Obs { fn n(&self) -> u32; } struct L; impl Obs for L { fn n(&self) -> u32 { 1 } } let l = std::rc::Rc::new(L); let v: Vec<std::rc::Rc<dyn Obs>> = vec![l.clone()]; println!("{} {}", v[0].n(), std::rc::Rc::strong_count(&l));`
- An `Into` of the crate's, not a `From`, given where any `Into` goes: `struct B; impl Into<String> for B { fn into(self) -> String { "B".into() } } fn takes(s: impl Into<String>) -> String { s.into() } println!("{}", takes(B));`
- A map key of an associated type: `trait E { type Id: std::hash::Hash + Eq; fn id(&self) -> Self::Id; } struct U; impl E for U { type Id = u32; fn id(&self) -> u32 { 1 } } fn index<T: E>(xs: Vec<T>) -> usize { xs.into_iter().map(|x| (x.id(), x)).collect::<std::collections::HashMap<_, _>>().len() } println!("{}", index(vec![U]));`
- `Rc::make_mut` of an `Rc` a `&mut self` holds: `struct C { cur: std::rc::Rc<Vec<i32>> } impl C { fn push(&mut self, x: i32) { std::rc::Rc::make_mut(&mut self.cur).push(x); } } let mut c = C { cur: std::rc::Rc::new(vec![1]) }; c.push(2); println!("{:?}", c.cur);`
- An `Rc<dyn Iterator>` of a value with a destructor; a `Box<dyn Iterator>` of one compiles ([ADR 0521](../decisions/0521-a-dyn-fn-carries-its-drop.md), amended): `struct D; impl Drop for D { fn drop(&mut self) {} } impl Iterator for D { type Item = u32; fn next(&mut self) -> Option<u32> { None } } let it: std::rc::Rc<dyn Iterator<Item = u32>> = std::rc::Rc::new(D); println!("{}", std::rc::Rc::strong_count(&it));`
- A derived `Default` of a struct holding a map keyed by a type parameter, made in generic code, which isn't given its keys' class; a written `impl Default` is: `#[derive(Default)] struct Node<K> { children: std::collections::HashMap<K, u8> } fn make<K: Default + Eq + std::hash::Hash>() -> Node<K> { Node::default() } println!("{}", make::<u32>().children.len());`
- A module's export whose JS name is `then`, a `pub fn`, `static` or `thread_local!` of a module or a `pub use` of one, which makes the module a thenable that `import()` of it calls as `then(resolve, reject)`; give it another JS name, `#[cfg_attr(rust_js, rust_js::name = "thenChunk")]` ([ADR 1106](../decisions/1106-a-module-exports-nothing-named-then.md)). A method named `then`, its type's, and a function the module keeps to itself are no export of it.
- A field whose JS name is `__proto__`, `Object.prototype`'s accessor, which would set or read the object's prototype where the field isn't its own; give it another JS name, `#[cfg_attr(rust_js, rust_js::name = "proto")]` ([ADR 1084](../decisions/1084-a-field-named-proto-is-refused.md)): `struct Linked { __proto__: Option<u32> } let l = Linked { __proto__: None }; println!("{}", l.__proto__.is_none());`

## Modules

- A `pub use m::*;` of a module that holds a module or a class with JS, whose namespace or constructor it would re-export: `pub use` each of its names that has JS by its name ([ADR 0874](../decisions/0874-a-modules-pub-uses-are-re-exported-as-written.md), amended).
- A `pub use` of another rust-js crate's module, whose namespace no file of this crate's is: `pub use` each of its items by its name.
- Another module's write of a module's variable, a thread-local of a value or a `static mut`, whole, of a field or an item, or a pointer taken to it, which JS lets only its own module set: write a `pub fn` in its module that sets it ([ADR 0096](../decisions/0096-statics.md), amended): `mod counter { pub static mut LINES: usize = 0; } unsafe { counter::LINES = 3; }`
- An exported `static mut` its module gives a pointer to on, `add(&raw mut TOTAL)`, which a JS module importing it would read as its box: read and write it by its name, or through a pointer only where it's taken ([ADR 0096](../decisions/0096-statics.md), amended): `mod total { pub static mut TOTAL: u32 = 0; fn add(t: *mut u32) { unsafe { *t += 1 } } pub fn bump() { add(&raw mut TOTAL) } } total::bump();`
- An exported thread-local whose module needs its cell, which a JS module importing it would read in place of what it holds: it hands on the cell or the `&mut` of what it holds, or borrows it in a `with`; a local of its name in a function that never reads it, a parameter or a temporary named by its call, isn't that (#1555). Use what `with_borrow_mut` gives in its closure ([ADR 0270](../decisions/0270-module-variables.md), amended): `mod depth { use std::cell::RefCell; thread_local! { pub static DEPTH: RefCell<Option<u32>> = const { RefCell::new(None) }; } fn fill(d: &mut Option<u32>) { d.get_or_insert(3); } pub fn deepen() { DEPTH.with_borrow_mut(|d| fill(d)); } } depth::deepen(); println!("{:?}", depth::DEPTH.with_borrow(|d| *d));`
- A `pub` thread-local whose initializer prints, may panic, reads state a function that may run later sets, or changes state one reads, which JS's importers would read made as its module loads, where Rust makes it at its first use: make it `pub(crate)`, made where it's first used, and export a `pub fn` that reads it ([ADR 1006](../decisions/1006-a-pub-thread-local-is-made-as-its-module-loads.md), amended, #554): `use std::cell::Cell; thread_local! { static LEN: Cell<u32> = const { Cell::new(1) }; pub static N: u32 = LEN.get() * 2; } LEN.set(5); println!("{}", N.with(|n| *n));`
- A `pub` thread-local, made as its module loads, whose initializer runs or reads code of a module in an import cycle with its own, reads itself, or calls a `dyn Fn` or a fn pointer that may be any function, which may not be made yet then (a `dyn Fn` its call was given a function or a closure, coerced there, is followed to it, and a closure it clones isn't run by its clone, rd542): move what it runs out of the cycle, or call what it runs by its name, and make one that reads itself of what it reads instead ([ADR 1006](../decisions/1006-a-pub-thread-local-is-made-as-its-module-loads.md)): `thread_local! { pub static N: u32 = twice(); } fn twice() -> u32 { N.with(|n| *n) * 2 } println!("{}", N.with(|n| *n));`
- A CSS Module, `#[rust_js::css_module]`, whose file uses ICSS's `:export { .. }` or `:import(..) { .. }`, or `@value`, whose names some bundlers export and Lightning CSS doesn't list, so the binding's keys can't be checked against every bundler's: refused at the binding (#1617).
- Two exports of one module with one JS name, of which an importer reads one by that name: give one another with `#[rust_js::name]` ([ADR 0922](../decisions/0922-an-export-is-named-first.md)): `mod order { pub fn sort_index() -> u32 { 1 } #[rust_js::name = "sortIndex"] pub fn index_for_sorting() -> u32 { 2 } } println!("{}", order::sort_index() + order::index_for_sorting());`
- An impl's dictionary made where its module loads, which the crate's
  own code reads, in an import cycle with a module that runs code where it
  loads, a `thread_local!` made by a binding's call or a global's read, or
  `js::on_load!`, that may reach the dictionary before it's made; a
  constant there, made of numbers, runs none. Move the impl or that code
  out of the cycle
  ([ADR 0592](../decisions/0592-a-dictionary-is-its-modules-const.md), amended).

- A function JS may call only through a deep import of a crate's module, `import { f } from "lib/src/inner.js"`, that no hand-written JS of the program or its workspace imports, and that the crate's root doesn't give JS: its parameters aren't checked, as JS a library is never compiled against reaches into any package's internals. What JS may call through the root, its own items and its `pub use`s, and each module a hand-written JS file imports is checked ([ADR 1192](../decisions/1192-a-value-js-gives-is-checked-shallow-first.md), amended, #2403).
- A parameter of a struct no other crate can make, one of whose fields or type arguments has no check of its own, a unit struct's (`Pred<Eq>` of `pub struct Eq;`) or a `PhantomData<T>`'s: it isn't checked, nor its brand, so JS's own value of its shape reaches the body (#2605). One of `()`, a number or a struct with a check of its own is checked by its brand and its fields ([ADR 1196](../decisions/1196-a-type-no-other-crate-can-make-is-branded-where-rust-makes-it.md)).
- A program of two crates of one identity, their names, versions and sources the same, as two vendored copies of one package would be: refused, naming both, as their types' brands would be one and one's value would pass for the other's. Depend on one of them, or give one another version ([ADR 1196](../decisions/1196-a-type-no-other-crate-can-make-is-branded-where-rust-makes-it.md), amended).

## Iterators and collections

- An iterator JS holds as no object, a fieldless enum's string say, inside what generic code that holds it as an iterator takes or gives: a `Vec<I>`, an `Option<I>`, a tuple behind a reference, a field of the crate's struct that its `Iterator` impl doesn't hold in a place (a `Vec<I>` field say), a library struct's public field, or a `dyn` trait of it. A tuple of them taken or given by value, and a library struct whose fields only its own code reads, itertools' `IntoChunks<I>`, compile. Generic code holds such an iterator in a place of its own, `{ value }`, as its own steps take one, where its caller holds it as it is inside those; a field `a: I` of the crate's iterator `Both<I, J>`, whose `Iterator` impl holds `I` so, is that place wherever the type is, and compiles ([0061](../decisions/0061-generic-iterators.md), amended, #2255). Given by value, as a `&mut`, or inside std's adapters, `Take<I>`, it compiles: `#[derive(Clone, Copy, Debug)] enum Light { Red, Green } impl Iterator for Light { type Item = u8; fn next(&mut self) -> Option<u8> { *self = Light::Green; Some(1) } } fn both<I: Iterator>(a: I, b: I) -> Vec<I> { vec![a, b] } println!("{:?}", both(Light::Red, Light::Green));`
- Such an iterator given generic code that holds it in a place of its own and is also given values of it as another iterator's items, `S: Iterator<Item = I>`, which come as their caller holds them (#2534; making each item a place is #2535). An iterator of a field, `struct Counter { n: u8 }`, compiles: `#[derive(Clone, Copy, Debug)] enum Light { Red, Green } impl Iterator for Light { type Item = u8; fn next(&mut self) -> Option<u8> { *self = Light::Green; Some(1) } } fn item_or<S: Iterator<Item = I>, I: Iterator>(mut s: S, or: I) -> I { s.next().unwrap_or(or) } println!("{:?}", item_or([Light::Green].into_iter(), Light::Red));`
- Such an iterator as another iterator's items, which generic code steps through a bound of its items, `S::Item: Iterator`: they come as their caller holds them, where the bound's `next` writes a place (#2541; making each item a place is #2535). The crate's iterator of a field, a range and std's iterators compile, stepped by the bound's dictionary: `#[derive(Clone, Copy, Debug)] enum Light { Red, Green } impl Iterator for Light { type Item = u8; fn next(&mut self) -> Option<u8> { *self = Light::Green; Some(1) } } fn heads<S>(s: S) -> Vec<Option<<S::Item as Iterator>::Item>> where S: Iterator, S::Item: Iterator { s.map(|mut i| i.next()).collect() } println!("{:?}", heads([Light::Red, Light::Green].into_iter()));`
- Write results, `fmt::Result` or `io::Result<()>`, as the items of an iterator given to generic code that reads them as `Result`s of its type parameters, `I: Iterator<Item = Result<T, E>>`, or one inside them, `Item = Option<Result<T, E>>`: generic code reads `{ TAG }` where its caller holds `undefined` or the error ([ADR 1201](../decisions/1201-campaign-6-s-stopgap-refusals-say-so-by-the-refusal-api.md), #2560; tagging each item where it crosses is #2566). Items generic code holds as a type parameter's, `I: Iterator<Item = T>`, and std's own collect of them compile: `fn oks<T, E, I: Iterator<Item = Result<T, E>>>(it: I) -> usize { it.filter(|r| r.is_ok()).count() } let v: Vec<std::fmt::Result> = vec![Ok(()), Err(std::fmt::Error)]; println!("{}", oks(v.into_iter()));`
- In the default build, generic code's adapter made only of its type parameters, a `chain()` of two `I`s, stepped from its back where its parameters aren't bound by `Clone`, beside another generic function that clones such an adapter of its own, where the first's callers aren't all seen, a `pub` function's or a library's, or where a caller gives both the same types: it may be an instance that's cloned apart, which it can't make without `Clone` ([ADR 0525](../decisions/0525-a-cloned-map-is-made-again.md), amended): `pub fn last<I: DoubleEndedIterator<Item = i32>>(a: I, b: I) -> Option<i32> { a.chain(b).map(|x| x + 1).next_back() } fn cycled<J: Iterator<Item = i32> + Clone>(a: J, b: J) -> Vec<i32> { a.chain(b).cycle().take(5).collect() }`. Where its callers are all seen and give it other types than the clone's, it compiles.
- In the default build, a `rev()` of a `cloned()` of the crate's iterator that writes its own `nth_back`: `Refs(&items).cloned().rev().nth(1)` (#2132).
- A clone of a `copied()` of an iterator dropped as it's closed: the crate's own with a destructor, or one generic code is given its drop of, `$closing(it, drop)` ([ADR 0525](../decisions/0525-a-cloned-map-is-made-again.md), amended): `#[derive(Clone)] struct Loud(u32); impl Iterator for Loud { type Item = &'static u32; fn next(&mut self) -> Option<&'static u32> { None } } impl Drop for Loud { fn drop(&mut self) { println!("drop"); } } let c = Loud(0).copied(); let d = c.clone(); println!("{}", d.count());`
- `eq()` of two `TrustedLen` iterators whose lengths rust-js can't count before stepping them, where stepping them runs code, a map's, as std's `eq` asks their lengths first and steps neither of unequal ones ([ADR 0998](../decisions/0998-eq-of-uncounted-trusted-len-iterators-is-refused.md)): `let v = vec![1u32, 2, 3]; let w = vec![1u32]; println!("{}", v.iter().map(|x| { println!("a"); *x }).eq(w.iter().map(|x| *x)));`
- Giving generic code that compares it by `eq()` a `TrustedLen` iterator JS can't count before stepping it, where stepping it runs code, a map's, or its items have a destructor: std's asks its length first; an array, a `Vec`, an array's iterator or a range is counted, and one with no end its type knows, `0..`, `repeat(x)` or a map of one, compiles, compared as std's hint of no upper bound (#2168) (#386, #1182, [ADR 1014](../decisions/1014-generic-eq-of-trusted-len-is-refused-at-its-caller.md), amended): `fn same<I: Iterator<Item = u32>>(a: I, b: I) -> bool { a.eq(b) } let v = vec![1u32, 2]; let f = |x: &u32| { println!("a"); *x }; println!("{}", same(v.iter().map(f), v[..1].iter().map(f)));`
- Giving generic code a zip it folds, collects or steps, of sides std stops at the shorter of, where a step of its first side runs code, a library's generic code too, and a zip of an item its closure steps (#2542): its JS steps it as `next()` does, its first side once more ([ADR 1014](../decisions/1014-generic-eq-of-trusted-len-is-refused-at-its-caller.md)): `fn pairs<A: Iterator<Item = u32>, B: Iterator<Item = u32>>(a: A, b: B) -> Vec<(u32, u32)> { a.zip(b).collect() } let v = vec![1u32, 2, 3]; println!("{:?}", pairs(v.iter().map(|x| { println!("a"); *x }), v[..2].iter().copied()));`
- Looking a key up by what the crate's own `Borrow` gives: `use std::borrow::Borrow; use std::collections::HashMap; #[derive(PartialEq, Eq, Hash)] struct K(String); impl Borrow<str> for K { fn borrow(&self) -> &str { &self.0 } } let mut m = HashMap::new(); m.insert(K("a".into()), 1); println!("{:?}", m.get("a"));`
- `next_back()` of a lazy `lines()`, `split_whitespace()`, `split_terminator()` or `rsplit()`, whose `.rev()` compiles: `let mut l = "a\nb".lines(); println!("{:?}", l.next_back());`
- `VecDeque::remove` in generic code given an `Option` for its item, whose `None` the result's could look like: `fn take<T>(q: &mut std::collections::VecDeque<T>, i: usize) -> Option<T> { q.remove(i) } let mut q = std::collections::VecDeque::from(vec![None, Some(2)]); println!("{:?}", take(&mut q, 0));`
- `size_hint()` of an adapter (a `cloned()` or a `copied()` and what's made of one, #1998; a `filter`'s, a `filter_map`'s and a `take`'s are std's of their source's, [0170](../decisions/0170-size-hint.md), amended, and a `skip_while`'s, a `take_while`'s, a `map_while`'s and a `scan`'s, the runtime's own, #1169) of a slice's, a collection's or a type parameter's iterator, and of what's made of a `str`'s `chars` in place, `s.chars().map(f)`, whose `chars()` itself hints as std's ([1117](../decisions/1117-a-strings-chars-are-lazy.md)); of an adapter of the crate's iterator or a range it's std's ([1092](../decisions/1092-the-iterator-protocol-is-one-contract.md)), and of one of `repeat_n`, `repeat`, `repeat_with`, `successors`, `from_fn`, `once` or `once_with` too ([0170](../decisions/0170-size-hint.md), amended, #1357, #1375): `let v = [1, 2, 3]; println!("{:?}", v.iter().cloned().size_hint());`
- `size_hint()` of a `dyn Iterator` in a crate that takes one from a library or a binding, a typed array's `values()` say, which it can't see made knowing its hint (#1562); and, in a crate that asks a `dyn Iterator`'s hint, a value made one whose hint isn't std's as it's made, a `filter` or a `skip(n)` of a string's `chars()` ([0140](../decisions/0140-iterator-trait-objects.md), amended, #1563), where a `map` of one, of its `char_indices()` or of its `rev()` keeps std's hint, as the crate makes each `chars()` the runtime's `$chars`. A `dyn Iterator` of a slice's or a collection's items, a range, an adapter of those, a `chain`, a `zip`, a `flat_map`, or the crate's own iterator gives std's: `let v = vec![1, 2, 3]; let it: Box<dyn Iterator<Item = &u32>> = Box::new(v.iter().filter(|x| **x > 1)); println!("{:?}", it.size_hint());` prints `(0, Some(3))`.
- A `&mut` from `flatten()` of an `iter_mut()`: `let mut g = vec![vec![1u64], vec![2]]; for x in g.iter_mut().flatten() { *x += 1; } println!("{g:?}");`
- `slice::from_mut` of an object, whose place `s[0] = other` would replace (#1336); of a number or text it compiles, a one-item view: `let mut v = vec![1]; std::slice::from_mut(&mut v)[0] = vec![2]; println!("{v:?}");`
- `collect()` into a `Vec` of what has no end only as what it holds says: a `cycle()` chained with what has an end, a `cycle()` of what's partly filtered, or a `step_by(n)` of what has no end. std's hint makes these panic `capacity overflow` or not as they run (#433, [ADR 0940](../decisions/0940-collect-asks-room-of-its-hint.md), amended): `let v = [1, 2]; let c = v.iter().cycle(); let all: Vec<&i32> = c.chain([3].iter()).collect(); println!("{}", all.len());`
- In a crate that reads no `Vec`'s capacity, a call that gives generic code's `extend()` (`C: Extend<T>`) a `Vec`, a `VecDeque` or a `BinaryHeap` and an iterator whose `size_hint()` is the crate's own, where both are known: std asks that hint as the collection fills, as its capacity says, which such a crate doesn't keep; collect the iterator first and give that, or extend a collection made there. A caller of the caller that knows them is refused where they're its own type parameters ([1097](../decisions/1097-when-a-collect-asks-its-hint-is-hint-asks.md), the user's decision): `struct L(u32); impl Iterator for L { type Item = u32; fn next(&mut self) -> Option<u32> { if self.0 == 0 { None } else { self.0 -= 1; Some(self.0) } } fn size_hint(&self) -> (usize, Option<usize>) { println!("hint"); (0, None) } } fn fill<C: Extend<u32>>(c: &mut C) { c.extend(L(2)); } let mut v = Vec::new(); fill(&mut v); println!("{}", v.len());`
- In a crate that reads a `Vec`'s capacity, a `Vec` grown by an iterator that isn't `TrustedLen` and whose JS hint hasn't std's lower bound, by which std grows it: an adapter of a string's `chars()` or `char_indices()`, `chars().skip(n)`, whose JS adapters of the runtime's `$chars` keep no hint, where `chars()` itself hints as std's ([1117](../decisions/1117-a-strings-chars-are-lazy.md), #1200, #1316), and a slice's `split(..)`, which JS counts ([0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md), amended, #1180), a `chain` of one among them. A B-tree set's `difference(..)` and `union(..)` and a hash set's `union(..)`, whose lower bound std's merge gives as it's stepped, compile, made as std steps them (#1219). A `take(n)` of a `cycle()` of a `zip` with a string's `chars()` part, whose JS keeps no hint, is refused too (#1572); of a zip of arrays' items it compiles; of a `map`, `a.iter().map(f).cycle().take(5)`, it compiles, each adapter made in place over an array's items made knowing its hint (#1572). An exact-sized one collected alone, `b.iter().skip(1)`, compiles, given knowing its length, and so does a `chain` or a `zip` of them, `b.iter().skip(1).chain(rest)`, each part made knowing its hint (#1216), and so does one whose hint `size_hint()` finds std's where it's made, a `take(n)` of `successors` or a `rev()` of a `flat_map` (#1316), and so does one grown by `successors`, `once_with` or `repeat_n` itself, alone or in a `chain` ([0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md), amended, #2226), and a `flat_map` or a `flatten`, held as std's struct, whose hint is std's ([0899](../decisions/0899-a-flatten-held-is-stds.md), #1528): `let v: Vec<char> = "héllo".chars().skip(1).collect(); println!("{}", v.capacity());`
- In a crate that reads a `Vec`'s capacity, a bound's `extend()` (`C: Extend<T>`) of a `Vec<T>` whose items are a type parameter's, whose size std grows it by and its dictionary isn't given; call the `Vec`'s own `extend` (#1180): `fn fill<C: Extend<T>, T>(c: &mut C, x: T) { c.extend(Some(x)); } fn f<T>(x: T) -> usize { let mut v = Vec::new(); fill(&mut v, x); v.capacity() } println!("{}", f(1u8));`
- In a crate that reads a `Vec`'s capacity, a `collect()` std makes in place of a chain a function gives whose result isn't its parameter's iterator, as it is or adapted, or a `Vec` parameter's `into_iter()`: one that returns another `Vec`'s iterator, `fn fresh(_: I) -> vec::IntoIter<u32> { made.into_iter() }`, or one that reaches itself again. JS's own iterator helpers keep no link to the `Vec` they step, so its capacity isn't known, and `capacity()` of it is refused, never another number: where it's compiled, where the body that collects it reads it of a `let` not `mut` (#1926), else where it runs, naming #1180. The differential build rust-js tests itself with, which compiles std's own iterator structs (`--std-iterators`, a test hook, not a way to build; [0908](../decisions/0908-one-meaning-per-iterator.md)), links each adapter to its source, and there it has std's capacity. A crate's function whose result is its parameter's iterator, `fn evens(v: Vec<u32>) -> impl Iterator<Item = u32> { v.into_iter().filter(..) }` then `evens(v).map(f).collect()`, has std's capacity in both builds, its MIR followed to the argument's `Vec` (#1934; [0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md)). Collect where the `Vec` is a variable of the body, `v.into_iter().filter(..).map(f).collect()`.
- In a crate that reads a `Vec`'s capacity, the capacity of a `String`'s bytes, `s.into_bytes()`, `s.into_boxed_bytes()` or `Vec::from(s)`, is refused where it's asked, naming #1261, as a `String`'s own `capacity()` is refused: a JS string is an immutable value with no capacity to carry, where std's is its growth's. Won't be lifted: carrying one would change how every string is held, for a capacity read (#1261, closed; [0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md)).
- In a crate that reads a `Vec`'s capacity, the `capacity()` of a `Vec` std collects in place where a macro writes its `collect()`s at one place, its repetition's, of different source `Vec`s: MIR tells its calls by where they're written alone, so neither source is the call's, and its capacity is refused, where it's compiled where the body reads it of a `let` not `mut`, else where it runs. The collects themselves compile, as does one each expansion writes of its own source; collect each outside the macro, `let v = a.into_iter().map(f).collect::<Vec<_>>();` (#1789, [1151](../decisions/1151-a-fact-of-a-call-is-of-its-node.md)): `macro_rules! each { ($($n:ident = $v:expr),*) => { $(let $n = $v.into_iter().map(|x: u32| x + 1).collect::<Vec<u32>>(); println!("{}", $n.capacity());)* }; } let mut a = Vec::with_capacity(10); a.push(1u32); let b = vec![2u32]; each!(x = a, y = b);`
- `collect()` into a `Box<str>`: `let b: Box<str> = ['a', 'b'].into_iter().collect(); println!("{b}");`
- A map's `into_keys()` of values with a destructor, or its `into_values()` of keys with one, which Rust drops as it steps each entry (#432, [ADR 0422](../decisions/0422-an-iterator-holding-a-value-is-closed-to-drop-it.md), amended): `struct D; impl Drop for D { fn drop(&mut self) {} } let mut m = std::collections::HashMap::new(); m.insert(1, D); println!("{}", m.into_keys().count());`
- An iterator whose own `find` or `rfind` asks a fact of what it's given, `size_of::<P>()`, inside std's `chain()`, `fuse()` or `rev()`, which forward them to what they hold as they're given, which rust-js's forms of them don't pass on; and a call of std's provided method whose default runs another the iterator writes, `is_sorted_by()` of one that writes `all` (#2653); `is_sorted()` of one that writes `is_sorted_by` runs it. Refused where the adapter is made, or the method called. A `chain()`'s, a `fuse()`'s and a `rev()`'s `find` and `rfind` of an iterator that writes them otherwise run its own, called there, held, in a field, inside another adapter or by generic code given the adapter: `struct C(u32); impl Iterator for C { type Item = u32; fn next(&mut self) -> Option<u32> { self.0 += 1; (self.0 <= 3).then_some(self.0) } fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> { Some(std::mem::size_of::<P>() as u32) } } println!("{:?}", C(0).chain(C(0)).find(|x| *x > 1));`
- `rposition` of a `skip()` or a `take()`, or of a `map()` of a range or of the crate's iterator, which rust-js can't count yet: `let v = vec![1, 2, 3]; println!("{:?}", v.iter().skip(1).rposition(|&x| x == 2));`

## Numbers and text


## Formatting

- `{}`, `{:?}` and `parse()` of `core::net`'s addresses, `Ipv4Addr` and the rest, whose std bodies aren't compiled yet (#1644): `let a = std::net::Ipv4Addr::new(1, 2, 3, 4); println!("{a}");`
- A writer's `Formatter` made a `&mut dyn` of a trait, `bracketed(f, n)` of `fn bracketed(f: &mut dyn GetMut<fmt::Formatter<'_>>, n: i32)`, whose calls through it aren't followed (#1684).
- A library's derived `Debug` of a generic struct with a `PhantomData<T>` field, shown by its consumer, which would show `T`'s name, `type_name::<T>()`, that its generic code compiled in the library is given no fact of (#1657).
- An impl whose method gives a write's result, `fmt::Result` or `io::Result<()>`, where its trait's signature gives a type parameter or an associated type, `fn make(&self) -> Self::Out`, given to generic code or made a `dyn` of: generic code holds `M::Out` as a value, where the method throws its error ([ADR 1201](../decisions/1201-campaign-6-s-stopgap-refusals-say-so-by-the-refusal-api.md), #2559; giving the entry's result as a value is #2565). The impl used where its type is known compiles, and so does a trait's `Result<(), Self::E>`: `trait Make { type Out; fn make(&self) -> Self::Out; } fn made<M: Make>(m: &M) -> M::Out { m.make() } struct Bad; impl Make for Bad { type Out = std::fmt::Result; fn make(&self) -> std::fmt::Result { Err(std::fmt::Error) } } println!("{:?}", made(&Bad));`
- A `Formatter`'s flags asked by a `Display` of the crate's: `struct X; impl std::fmt::Display for X { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { write!(f, "{}", f.sign_minus()) } } println!("{:-}", X);`
- A `ToString` of the crate's with no `Display`: `struct A; impl ToString for A { fn to_string(&self) -> String { "A".into() } } println!("{}", A.to_string());`
- `{:?}` of one item of a collection of a `dyn` whose trait has `Debug` as a supertrait, `v[0]`, which is made where it's shown; the whole collection's compiles: `trait Ev: std::fmt::Debug {} #[derive(Debug)] struct C; impl Ev for C {} let v: Vec<Box<dyn Ev>> = vec![Box::new(C)]; println!("{:?}", v[0]);`

- An `fmt::Arguments` a function is given as a parameter, given on to generic code that writes it into a writer a piece at a time, `own(w, &args)` where `own` writes its `T` into its `W` (#1793); one the body makes, `own(w, &format_args!("a{}", n))`, compiles: `use std::fmt::Write; struct Log(Vec<String>); impl Write for Log { fn write_str(&mut self, s: &str) -> std::fmt::Result { self.0.push(s.into()); Ok(()) } } fn own<W: Write, T: std::fmt::Display>(w: &mut W, t: &T) -> std::fmt::Result { write!(w, "[{}]", t) } fn relay(w: &mut Log, args: std::fmt::Arguments<'_>) -> std::fmt::Result { own(w, &args) } let mut log = Log(Vec::new()); let n = 1; relay(&mut log, format_args!("a{}", n)).unwrap(); println!("{:?}", log.0);`
- An `fmt::Arguments` given to generic code that writes it into a writer a piece at a time, of a function named as a value, `let f = own::<Log, _>; f(w, &args)` (#1793); called by its name, `own(w, &args)`, it compiles: `use std::fmt::Write; struct Log(Vec<String>); impl Write for Log { fn write_str(&mut self, s: &str) -> std::fmt::Result { self.0.push(s.into()); Ok(()) } } fn own<W: Write, T: std::fmt::Display>(w: &mut W, t: &T) -> std::fmt::Result { write!(w, "[{}]", t) } let mut log = Log(Vec::new()); let n = 1; let args = format_args!("a{}", n); let f = own::<Log, _>; f(&mut log, &args).unwrap(); println!("{:?}", log.0);`

## Hashing

std's hashers and a crate's own hash as native Rust's
([ADR 0463](../decisions/0463-hashing-is-stds.md)); a `HashMap` or a `HashSet`
keys by value and never hashes ([ADR 0121](../decisions/0121-value-keys.md)).
std's wrappers and enums, `Reverse`, `Wrapping`, `ManuallyDrop`, a `Pin` of
std's pointer, a `Cow`, `Bound`, `Poll` and `ControlFlow`, hash as std's
impls write them, a crate's own `Hash` inside called as std calls it (ADR
0463, amended; #1289).

- A `BuildHasher` method generic code calls of its type parameter (#1482): `fn h<S: std::hash::BuildHasher>(s: &S) -> u64 { s.hash_one(5u32) } println!("{}", h(&std::hash::RandomState::new()));`
- `{:?}` of a std hasher: `println!("{:?}", std::hash::DefaultHasher::new());`

## Panics, processes and I/O

- `panic::set_hook`: `std::panic::set_hook(Box::new(|_| {}));`
- `process::abort`: `std::process::abort();`
- Standard input: `let mut s = String::new(); let _ = std::io::stdin().read_line(&mut s);`
- The file system past a file's reads and writes, its metadata and directories (#1418): `let _ = std::fs::rename("x", "y");`
- `{:?}` of a `Metadata` (#1418): `let m = std::fs::metadata("x").unwrap(); println!("{m:?}");`
- A `VecDeque<u8>`'s `read` and `fill_buf`, which read its front slice alone (#1302): `use std::io::Read; let mut d = std::collections::VecDeque::from(vec![1u8]); let _ = d.read(&mut [0u8; 1]);`
- A `VecDeque<u8>` as generic code's reader (#1302): `fn first<R: std::io::Read>(mut r: R) -> u8 { let mut b = [0u8]; r.read_exact(&mut b).unwrap(); b[0] } let _ = first(std::collections::VecDeque::from(vec![1u8]));`
- A crate reader's `read_to_string` into a `String` not provably `String::new()` with nothing done to it, whose capacity a JS string doesn't carry (#1261): `use std::io::Read; struct R; impl Read for R { fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> { Ok(0) } } let mut s = String::from("x"); let _ = R.read_to_string(&mut s);`
- `{:?}` of a `BufReader` (#1418): `let r = std::io::BufReader::new(&b"x"[..]); println!("{r:?}");`
- `{:?}` of a `str`'s search, `split` and its kin, `matches` and `match_indices`, which shows std's searcher's state, that its JS, the pieces it finds, doesn't keep until std's search is compiled (#2004, [ADR 0060](../decisions/0060-debug.md), amended); given to generic code bound by `Debug` that never shows it, it compiles: `let s = "a b".split(' '); println!("{s:?}");`
- `get_mut` of a `BufReader` of a `&mut` to an object, a reader: `let mut c = std::io::Cursor::new(vec![1u8]); let mut r = std::io::BufReader::new(&mut c); r.get_mut().set_position(0);`
- `panic::take_hook`: `let h = std::panic::take_hook(); drop(h);`
- In a binary, which writes where a panic was raised, a `#[track_caller]` function made a value where the body doesn't say how it's called, which says the location its panic names (#2335): a local called two ways, a `Box<dyn Fn>` or a `Box<dyn FnMut>`, a `&mut dyn`, or a value returned, captured or stored in what's given on whole; the error says what to write, the value given straight to what calls it, or a closure, `|x| Option::unwrap(x)`, whose line is the location, as in Rust. A library keeps compiling it, at its caller's line, its manifest listing it, and a binary that links that library is refused, naming it: `let f = Option::unwrap; let a: Vec<i32> = vec![Some(1)].into_iter().map(f).collect(); let b = Some(Some(2)).map(f);`

## Async, threads and time

There's one thread ([the semantics](semantics.md#async-threads-and-time), [ADR 1126](../decisions/1126-a-program-has-one-thread.md)).

- Spawning a thread: `let h = std::thread::spawn(|| 1); println!("{}", h.join().unwrap());`
- Sleeping: `std::thread::sleep(std::time::Duration::from_millis(1));`
- `future::poll_fn`: `let f = std::future::poll_fn(|_| std::task::Poll::Ready(1)); let _ = f;`
- A future of the crate's held while code that may be seen runs, then awaited, which runs as it's made in JS (#965, [ADR 0029](../decisions/0029-async-await.md), amended): `async fn greet() { println!("hi"); } async fn later() { let f = greet(); println!("first"); f.await; }`
- A future of the crate's dropped unawaited, whose body may be seen: `async fn greet() { println!("hi"); } async fn never() { let f = greet(); drop(f); }`
- A future of the crate's, whose body may be seen, given to a function of the crate's or another's that may await it later, which rust-js can't follow (give it to `js::promise` or `js::spawn`, or await it where it's made): `async fn greet() { println!("hi"); } async fn later<F: std::future::Future>(f: F) { println!("first"); f.await; } async fn outer() { later(greet()).await; }`
- An `IntoFuture` of the crate's given to generic code bound by `IntoFuture`, which awaits it as a promise: `struct F; impl std::future::IntoFuture for F { type Output = u32; type IntoFuture = std::future::Ready<u32>; fn into_future(self) -> Self::IntoFuture { std::future::ready(1) } } async fn g<T: std::future::IntoFuture<Output = u32>>(t: T) -> u32 { t.await } let _ = g(F);`
- A closure that holds a value with a destructor and only borrows it, given by value to a binding's type parameter that no `Fn` bound, nor a union's `Function` member, says is called once, as `js::set_timeout`'s handler is, or given to one from a variable, not where it's made ([ADR 1020](../decisions/1020-a-timer-is-the-js-crates-global.md)): `struct D; impl Drop for D { fn drop(&mut self) {} } #[cfg_attr(rust_js, rust_js::link_name = "setTimeout")] fn later<F: 'static>(f: F) { unreachable!() } let d = D; later(move || { let _ = &d; });`
- A `Wake` of the crate's: `struct W; impl std::task::Wake for W { fn wake(self: std::sync::Arc<Self>) {} } let w = std::task::Waker::from(std::sync::Arc::new(W)); drop(w);`

## serde

serde_json's common attributes work ([the semantics](semantics.md#the-javascript-boundary)).
Refused, each held by `test/diagnostics.test.ts`, which compiles them with
serde: reading a `BinaryHeap`; a map keyed by anything but text, a `bool`
or an integer, a struct, an enum, a tuple, a newtype, an `Option`, a `Vec`
or a type parameter (#1625); an
internally tagged newtype variant of a type parameter, of a payload whose
`Serialize` is hand-written or goes through `#[serde(into)]`, or whose field
has its own writer (`serialize_with`), each #1568; `with`, `serialize_with` or
`deserialize_with` on a variant of no field or of more (#1556); a width
for a `Value`;
`Value::pointer`, `pointer_mut` and `take`, assigning to a `Value`'s key,
and collecting into one; `Map::clear` and `map::Entry::or_insert`;
`to_vec`, `to_writer`, `from_slice`, `from_reader` and streams of values,
serde_json's own `Deserializer` but `from_str`'s, which a type's
`deserialize` and serde_path_to_error read, its `end` among them (#1626); an
`Error`'s `line`, `column`, `is_syntax` and `classify` (#1627);
`#[serde(field_identifier)]`, `#[serde(variant_identifier)]` and
`#[serde(crate = ..)]` (#1628); `#[serde(remote = ..)]` (#1615);
reading a value whose drop can be seen, a `Drop` of the crate's that does
something, its own or a part's, as a read that fails part-way doesn't drop
what it had read yet (#1552).

## React and JSX

- A component is a function; a namespace of them, `<AlertDialog.Root>`, is
  a module of them.

## Platforms and builds

- Releases are for macOS on Apple silicon ([the changelog](../../CHANGELOG.md)).
- What a crate compiles of another crate's itself, a generic function it
  gives a value to copy or drop that it takes nothing for, an impl that
  crate's JS hasn't, a destructor among them, a function that copies
  what the crate changes in place, one whose `Rc` of what it's given the
  crate counts otherwise (#1234), or one whose JS may give one function
  where Rust makes two, which the crate compares, is refused where it reads its
  library's private `static` or thread-local, or calls or reads a binding
  its library names by a path relative to its own file, or sets its
  library's module variable, `export let`, which JS can't assign; a
  binding's `static` of a global, React's `__DEV__`, it reads as its
  library does
  ([ADR 0914](../decisions/0914-a-librarys-generic-function-is-its-programs.md)).
- A crate that would share what a library it uses represents otherwise
  is refused: counting an `Rc` of a type the library hands it and counts
  none of, its own or one its generic function makes of what the crate
  gives it, which the crate compiles its own of instead (#1234)
  ([ADR 0852](../decisions/0852-each-types-rcs-are-counted-apart.md)), or
  making a `dyn Fn` that may hold a value with a destructor where the
  library holds a `dyn Fn` whose drop nothing
  ([ADR 0626](../decisions/0626-what-a-library-hands-a-crate.md)); the
  refusal names the `dyn Fn` and what it holds, and of callbacks' cell,
  the call whose return doesn't own them
  ([ADR 0317, amended](../decisions/0317-once-cells.md#amendment-a-callback-a-public-field-holds-isnt-the-returns-alone-rd553)).
- What else isn't built yet is in [the architecture's "Not yet"](../architecture.md#not-yet)
  and [the roadmap](../../ROADMAP.md).
