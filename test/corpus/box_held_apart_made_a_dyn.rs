//@ library-differs
// A box of a number a raw pointer may point at holds it apart, `{ value }`
// (#2717). Made a `dyn`, the box itself is the pair, `{ value, impl }`, so a
// `dyn`'s method, a downcast and a write through `downcast_mut` read and
// write what it holds, and a pointer to it taken before is still to it; a
// `Box<dyn Any>`'s `downcast()` gives that box back. An `Option`'s or a
// `Result`'s `as_deref()` reads what it holds, `as_deref_mut()` writes it.
// Each was `[object Object]` or a write lost, in a crate with a raw
// pointer to the type anywhere, even in a branch that never runs (#2747).
use std::any::Any;
use std::fmt::{Debug, Display};
use std::panic::{self, AssertUnwindSafe};

trait Shout {
    fn shout(&self) -> String;
    fn bump(&mut self);
}

impl Shout for u8 {
    fn shout(&self) -> String {
        format!("{self}!")
    }
    fn bump(&mut self) {
        *self += 1;
    }
}

impl Shout for u32 {
    fn shout(&self) -> String {
        format!("{self}!")
    }
    fn bump(&mut self) {
        *self *= 2;
    }
}

impl Shout for f64 {
    fn shout(&self) -> String {
        format!("{self}!")
    }
    fn bump(&mut self) {
        *self += 0.5;
    }
}

impl Shout for bool {
    fn shout(&self) -> String {
        format!("{self}!")
    }
    fn bump(&mut self) {
        *self = !*self;
    }
}

impl Shout for char {
    fn shout(&self) -> String {
        format!("{self}!")
    }
    fn bump(&mut self) {
        *self = 'z';
    }
}

fn shown(d: &dyn Display) -> String {
    format!("[{d}]")
}

fn boxed<T>(t: T) -> Box<T> {
    Box::new(t)
}

fn thrown<T: Any + Send>(value: T) -> Box<dyn Any + Send> {
    panic::catch_unwind(AssertUnwindSafe(|| -> u32 { panic::resume_unwind(Box::new(value)) })).expect_err("it unwound")
}

fn first(s: &mut &mut [u32]) -> u32 {
    let p: *mut &mut [u32] = s;
    unsafe { (*p)[0] }
}

fn main() {
    // The issue's: `ToString`, and `Any`'s downcasts with a write.
    let text: Box<dyn ToString> = Box::new(7u8);
    println!("to_string {}", text.to_string());
    let mut number: Box<dyn Any> = Box::new(7u8);
    if let Some(n) = number.downcast_mut::<u8>() {
        *n += 1;
    }
    println!("any {:?} {:?} {}", number.downcast_ref::<u8>(), number.downcast_ref::<u32>(), number.is::<u8>());
    match number.downcast::<u8>() {
        Ok(back) => println!("downcast {} {}", back, *back + 1),
        Err(_) => println!("not a u8"),
    }
    let other: Box<dyn Any> = Box::new(3.5f64);
    match other.downcast::<u8>() {
        Ok(_) => println!("a u8?"),
        Err(kept) => println!("kept {:?}", kept.downcast_ref::<f64>()),
    }

    // `Display` and `Debug`, and a trait of the crate's of each kind.
    let shown_box: Box<dyn Display> = Box::new(8u32);
    println!("display {} {}", shown_box, shown(&*shown_box));
    let debugged: Box<dyn Debug> = Box::new('c');
    println!("debug {debugged:?}");
    let mut all: Vec<Box<dyn Shout>> =
        vec![Box::new(1u8), Box::new(2u32), Box::new(1.5f64), Box::new(true), Box::new('a')];
    for each in all.iter_mut() {
        each.bump();
    }
    println!("{}", all.iter().map(|each| each.shout()).collect::<Vec<_>>().join(" "));

    // A box held in a variable first, and one generic code made.
    let named = Box::new(40u32);
    let from_variable: Box<dyn Shout> = named;
    println!("from a variable {}", from_variable.shout());
    let made: Box<dyn Display> = boxed(11u8);
    println!("made by generic code {made}");
    let mut inner = Box::new(5u8);
    {
        let lent: &mut dyn Shout = &mut *inner;
        lent.bump();
    }
    let read: &dyn Shout = &*inner;
    println!("through a reference {} {}", read.shout(), inner);

    // What it holds keeps its place: a pointer taken before the box was
    // made a `dyn` points at what the `dyn`'s method wrote.
    let held = Box::new(9u32);
    let before = &*held as *const u32;
    let mut whole: Box<dyn Shout> = held;
    whole.bump();
    let after = &*whole as *const dyn Shout as *const u32;
    println!("same place {} {} {}", before == after, unsafe { *after }, unsafe { *before });
    let mut anything: Vec<Box<dyn Any>> = vec![Box::new(1u8), Box::new(2u32)];
    for each in anything.iter_mut() {
        if let Some(n) = each.downcast_mut::<u8>() {
            *n = 100;
        }
    }
    let back: Box<u8> = anything.remove(0).downcast::<u8>().unwrap();
    let at = &*back as *const u8;
    println!("back {} {} {:?}", back, unsafe { *at }, anything[0].downcast_ref::<u32>());

    // A payload thrown and caught, changed, and taken back.
    let mut payload = thrown(12u8);
    if let Some(n) = payload.downcast_mut::<u8>() {
        *n += 1;
    }
    println!("payload {:?}", payload.downcast_ref::<u8>());
    match payload.downcast::<u8>() {
        Ok(n) => println!("payload taken {}", *n + 1),
        Err(_) => println!("no payload"),
    }

    // An `Option`'s and a `Result`'s `as_deref()` and `as_deref_mut()`.
    let maybe: Option<Box<u8>> = Some(Box::new(7));
    println!("as_deref {:?} {:?}", maybe.as_deref().copied(), maybe.as_deref());
    let mut written: Option<Box<u8>> = Some(Box::new(1));
    if let Some(n) = written.as_deref_mut() {
        *n += 4;
    }
    if let Some(b) = written.as_mut() {
        **b += 1;
    }
    println!("as_deref_mut {:?} {:?}", written, written.as_ref().map(|b| **b));
    let fine: Result<Box<u32>, ()> = Ok(Box::new(3));
    println!("result as_deref {:?}", fine.as_deref());

    // A box of a reference a raw pointer may point at: the reference.
    let mut storage = [1u32, 2, 3];
    let mut lent: Box<&mut [u32]> = Box::new(&mut storage);
    lent[1] = 20;
    let got = first(&mut *lent);
    println!("box of a reference {:?} {}", *lent, got);
    let leaked: Box<&'static mut [u32]> = Box::new(Box::leak(Box::new([4u32, 5])));
    let mut moved: Box<&mut [u32]> = Box::new(*leaked);
    moved[0] = 40;
    println!("moved {:?}", *moved);

    // Raw pointers to each type, in a branch that never runs.
    if std::hint::black_box(false) {
        let (a, b, c, d) = (0u8, 0u32, 0.0f64, (false, ' '));
        println!("{:?}", (&a as *const u8, &b as *const u32, &c as *const f64, &d.0 as *const bool, &d.1 as *const char));
    }
}
