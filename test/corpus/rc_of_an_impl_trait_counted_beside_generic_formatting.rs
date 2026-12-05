//@ library-differs
// An `Rc<impl Fn>` whose closure holds a value with a destructor is
// counted, as the closure's `Rc` it hides is: its last clone drops it. Its
// `impl Trait` has no constructor to tell it from another type, so kept as
// itself it counted every `Rc` the crate makes, `Rc::new(7u32)` too, and
// not the `Rc<T>` of generic code its callers give one to, whose instances
// are seen and none of them counted: that code formatted the counted cell,
// `[object Object]` for `7` (#2728). Now it's counted as the type it hides,
// one representation for each `Rc`, whatever formats it: `{:?}` and `{}`
// of a `&Rc<T>`, an `Rc<T>`, a `&&Rc<T>`, a `Vec<Rc<T>>`, an
// `Option<Rc<T>>`, a `Weak<T>` upgraded, an `Arc<T>`, a nested generic
// call, a `&dyn Debug` made of one, and an `Rc<impl Debug>` counted
// itself; and generic code reading a field of an `Rc<Slot<V>>`, named
// `value` as a counted cell's is, read one level short before. Each
// function's type parameter is named apart, as one name is one pointee
// to what's counted (ADR 0852), so one row's counts don't reach another's.
use std::fmt::{Debug, Display};
use std::rc::{Rc, Weak};
use std::sync::Arc;

mod shown {
    use std::fmt::{Debug, Display};
    use std::rc::{Rc, Weak};
    use std::sync::Arc;

    pub struct Slot<T> {
        pub value: T,
    }

    pub trait Peek {
        fn peek<V: Copy>(&self, slot: &Rc<Slot<V>>) -> V;
        fn show<T: Debug>(&self, rc: &Rc<T>) -> String;
    }

    pub struct Peeker;

    impl Peek for Peeker {
        fn peek<V: Copy>(&self, slot: &Rc<Slot<V>>) -> V {
            slot.value
        }

        fn show<T: Debug>(&self, rc: &Rc<T>) -> String {
            format!("{rc:?}")
        }
    }

    pub fn displayed<D: Display>(rc: &Rc<D>) -> String {
        format!("{rc}")
    }

    pub fn owned<O: Debug>(rc: Rc<O>) -> String {
        format!("{rc:?}")
    }

    pub fn twice_lent<L: Debug>(rc: &&Rc<L>) -> String {
        format!("{rc:?}")
    }

    pub fn items<I: Debug>(rcs: &Vec<Rc<I>>) -> String {
        format!("{rcs:?}")
    }

    pub fn maybe<M: Debug>(rc: &Option<Rc<M>>) -> String {
        format!("{rc:?}")
    }

    pub fn upgraded<W: Debug>(weak: &Weak<W>) -> String {
        format!("{:?}", weak.upgrade())
    }

    pub fn shared<A: Debug>(arc: &Arc<A>) -> String {
        format!("{arc:?}")
    }

    pub fn nested<N: Debug>(rc: &Rc<N>) -> String {
        format!("<{}>", owned(rc.clone()))
    }

    pub fn as_dyn<Y: Debug>(rc: &Rc<Y>) -> String {
        let shown: &dyn Debug = rc;
        format!("{shown:?}")
    }

    pub fn pretty<P: Debug>(rc: &Rc<P>) -> String {
        format!("{rc:#?}")
    }

    pub fn counted<C: Debug>(rc: &Rc<C>) -> String {
        let shown: &dyn Debug = rc;
        format!("{rc:?} {shown:?}")
    }
}

mod counting {
    use std::fmt::Debug;
    use std::rc::Rc;
    use std::sync::Arc;

    pub struct Manifest(pub u32);

    impl Drop for Manifest {
        fn drop(&mut self) {
            println!("drop manifest {}", self.0);
        }
    }

    pub fn plain(value: Manifest) -> Rc<impl Fn(u32) -> u32> {
        Rc::new(move |x| {
            let held = &value;
            x + held.0
        })
    }

    // One whose closure holds nothing that drops, uncounted.
    pub fn quiet(k: u32) -> Rc<impl Fn(u32) -> u32> {
        Rc::new(move |x| x + k)
    }

    // An `impl Trait` that hides another.
    pub fn forwarded(value: Manifest) -> Rc<impl Fn(u32) -> u32> {
        plain(value)
    }

    pub fn labelled<B: Debug>(label: B, value: Manifest) -> Rc<impl Fn() -> String> {
        Rc::new(move || {
            let held = &value;
            format!("{label:?}+{}", held.0)
        })
    }

    pub fn atomic(value: Manifest) -> Arc<impl Fn(u32) -> u32> {
        Arc::new(move |x| {
            let held = &value;
            x * held.0
        })
    }

    #[derive(Debug)]
    pub struct Named {
        pub name: &'static str,
    }

    impl Drop for Named {
        fn drop(&mut self) {
            println!("drop named {}", self.name);
        }
    }

    pub fn named(name: &'static str) -> Rc<impl Debug> {
        Rc::new(Named { name })
    }
}

#[derive(Debug)]
struct Other {
    name: &'static str,
}

#[derive(Debug, Clone, Copy)]
struct Point {
    x: i32,
    y: i32,
}

struct Celsius(i32);

impl Display for Celsius {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}°C", self.0)
    }
}

fn main() {
    use shown::Peek;
    let peeker = shown::Peeker;
    // The issue's rows.
    println!("{}", peeker.show(&Rc::new(7u32)));
    println!("{}", peeker.show(&Rc::new((1u8, 2u8))));
    let other = Rc::new(Other { name: "x" });
    println!("{}", peeker.show(&other));
    println!("{}", peeker.show(&Rc::new(String::from("text"))));
    // A struct whose field is named as a counted cell's.
    println!("{}", peeker.peek(&Rc::new(shown::Slot { value: 41u32 })));
    println!("{:?}", peeker.peek(&Rc::new(shown::Slot { value: Point { x: 1, y: -2 } })));
    // Other formatting of an `Rc` generic code holds.
    println!("{}", shown::displayed(&Rc::new(12i64)));
    println!("{}", shown::displayed(&Rc::new(Celsius(-4))));
    println!("{}", shown::owned(Rc::new(Point { x: 3, y: 4 })));
    let lent = Rc::new([1u16, 2, 3]);
    println!("{}", shown::twice_lent(&&lent));
    println!("{}", shown::items(&vec![Rc::new(1i8), Rc::new(-1i8)]));
    println!("{}", shown::maybe(&Some(Rc::new('c'))));
    println!("{}", shown::maybe::<u8>(&None));
    let strong = Rc::new([5u8, 6]);
    let weak: Weak<[u8; 2]> = Rc::downgrade(&strong);
    println!("{}", shown::upgraded(&weak));
    drop(strong);
    println!("{}", shown::upgraded(&weak));
    println!("{}", shown::shared(&Arc::new(9.5f64)));
    println!("{}", shown::nested(&Rc::new(Some(true))));
    println!("{}", shown::as_dyn(&Rc::new(Other { name: "dyn" })));
    println!("{}", shown::pretty(&Rc::new(Point { x: 7, y: 8 })));
    println!("{}", ToString::to_string(&Rc::new(3u8)));
    println!("{:?}", Rc::new(Other { name: "concrete" }));

    // What's counted: each `impl Trait`'s `Rc`, its last clone dropping
    // what it holds.
    let p = counting::plain(counting::Manifest(1));
    let q = p.clone();
    println!("{} {} {}", p(1), q(2), Rc::strong_count(&p));
    drop(p);
    println!("dropped p");
    drop(q);
    println!("dropped q");
    let quiet = counting::quiet(5);
    let again = Rc::clone(&quiet);
    println!("{} {}", quiet(1), again(2));
    let f = counting::forwarded(counting::Manifest(4));
    let g = f.clone();
    println!("{} {}", g(10), Rc::strong_count(&f));
    drop(f);
    println!("dropped f");
    drop(g);
    let l = counting::labelled(Point { x: 0, y: 1 }, counting::Manifest(2));
    let m = Rc::clone(&l);
    println!("{} {}", l(), Rc::strong_count(&m));
    drop(l);
    drop(m);
    let a = counting::atomic(counting::Manifest(3));
    let b = Arc::clone(&a);
    println!("{} {}", a(4), Arc::strong_count(&b));
    drop(a);
    drop(b);
    let n = counting::named("n");
    let n2 = n.clone();
    println!("{}", shown::counted(&n2));
    println!("{n:?} {}", Rc::strong_count(&n));
    drop(n);
    println!("dropped n");
    drop(n2);
    println!("end");
}
