//@ native: wasm32
// What a cell lends stays where it is when generic code an impl's dictionary
// calls walks what holds the cell: an impl's own type parameter, `A` of
// `impl<A, B> Walk for (A, B)`, may be any type its callers give, so its one
// JS can't say whether a field of it holds its object by value, a struct's,
// past its start, an `Option`'s payload past its tag, or holds a pointer to
// one, an `Rc`'s, a `Box`'s, a reference's, whose object is an allocation of
// its own. It took the object for one held at the field's start, so an
// `Rc`'s cell was recorded as stored in the tuple, and what it lends was
// `100` past the cell where wasm32 gives `4` (#2697). Its caller, which
// knows the type, says where, `AWithin`. Run natively on wasm32, whose
// `usize` is rust-js's: a borrow flag is a `usize`.
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

#[repr(C)]
#[derive(Debug)]
struct P {
    a: u8,
    b: u32,
}

struct Pair<A, B> {
    first: A,
    second: B,
}

trait Walk {
    fn walk(&self) -> u32;
}

impl Walk for u8 {
    fn walk(&self) -> u32 {
        u32::from(*self)
    }
}

impl Walk for P {
    fn walk(&self) -> u32 {
        self.b
    }
}

impl<T: Walk> Walk for RefCell<T> {
    fn walk(&self) -> u32 {
        self.try_borrow().map_or(0, |held| held.walk())
    }
}

impl<T: Walk> Walk for Mutex<T> {
    fn walk(&self) -> u32 {
        self.lock().map_or(0, |held| held.walk())
    }
}

impl<T: Walk> Walk for Option<T> {
    fn walk(&self) -> u32 {
        self.as_ref().map_or(0, Walk::walk)
    }
}

impl<T: Walk + ?Sized> Walk for Rc<T> {
    fn walk(&self) -> u32 {
        (**self).walk()
    }
}

impl<T: Walk + ?Sized> Walk for Arc<T> {
    fn walk(&self) -> u32 {
        (**self).walk()
    }
}

impl<T: Walk + ?Sized> Walk for Box<T> {
    fn walk(&self) -> u32 {
        (**self).walk()
    }
}

impl<T: Walk + ?Sized> Walk for &T {
    fn walk(&self) -> u32 {
        (**self).walk()
    }
}

impl<T: Walk> Walk for Vec<T> {
    fn walk(&self) -> u32 {
        self.iter().map(Walk::walk).sum()
    }
}

impl<T: Walk, const N: usize> Walk for [T; N] {
    fn walk(&self) -> u32 {
        self.iter().map(Walk::walk).sum()
    }
}

impl<A: Walk, B: Walk> Walk for (A, B) {
    fn walk(&self) -> u32 {
        self.0.walk() + self.1.walk()
    }
}

impl<A: Walk, B: Walk> Walk for Pair<A, B> {
    fn walk(&self) -> u32 {
        self.first.walk() + self.second.walk()
    }
}

/// Where a tuple's first field is, through a reference to it: a struct's
/// own address, an `Option`'s at its tag, before its payload.
trait First {
    fn first(&self) -> usize;
}

impl<A, B> First for (A, B) {
    fn first(&self) -> usize {
        address(&self.0)
    }
}

fn address<T>(r: &T) -> usize {
    r as *const T as usize
}

/// A tuple walked by a generic function, which gives the tuple's
/// dictionary its own caller's `TWithin`.
fn walk_held<T: Walk>(held: &(T, u8)) -> u32 {
    held.walk()
}

/// A tuple of an `Option` of its own type parameter, whose dictionary it
/// gives where the payload is in it, of each instance its callers give.
fn walk_some<T: Walk>(held: &(Option<T>, u8)) -> u32 {
    held.walk()
}

fn lent(cell: &RefCell<P>) -> usize {
    &*cell.borrow() as *const P as usize - cell as *const RefCell<P> as usize
}

fn main() {
    // An `Rc`'s cell in a tuple, the metamorphic net's `observe-borrows`
    // probe's walk of `address_of_what_a_cell_lends`: `100` for `4`.
    let kept = (Rc::new(RefCell::new(P { a: 27, b: 28 })), 2u8);
    println!("walked {}", kept.walk());
    let rc_cell = &*kept.0 as *const RefCell<P> as usize;
    println!(
        "in an rc {} {}",
        &*kept.0.borrow() as *const P as usize - rc_cell,
        kept.1
    );

    // A `Box`'s, and a cell a reference in a tuple refers to, a local.
    let boxed = (Box::new(RefCell::new(P { a: 1, b: 2 })), 3u8);
    println!("walked {}", boxed.walk());
    println!("in a box {}", lent(&boxed.0));
    let cell = RefCell::new(P { a: 3, b: 4 });
    let by_ref = (&cell, 4u8);
    println!("walked {}", by_ref.walk());
    println!("through a reference {}", lent(by_ref.0));

    // An `Rc` in a generic struct's field, and a lock's in an `Arc`.
    let pair = Pair {
        first: Rc::new(RefCell::new(P { a: 5, b: 6 })),
        second: 5u8,
    };
    println!("walked {}", pair.walk());
    println!("in a field's rc {}", lent(&pair.first));
    let locked = (Arc::new(Mutex::new(P { a: 7, b: 8 })), 6u8);
    println!("walked {}", locked.walk());
    let m = &*locked.0;
    println!(
        "in an arc {}",
        &*m.lock().unwrap() as *const P as usize - m as *const Mutex<P> as usize
    );

    // `Rc`s a `Vec`'s and an array's items are, which generic code walks.
    let v = vec![
        Rc::new(RefCell::new(P { a: 9, b: 10 })),
        Rc::new(RefCell::new(P { a: 11, b: 12 })),
    ];
    println!("walked {}", v.walk());
    println!("in a vec's rc {} {}", lent(&v[0]), lent(&v[1]));
    let items = [Rc::new(RefCell::new(P { a: 13, b: 14 }))];
    println!("walked {}", items.walk());
    println!("in an array's rc {}", lent(&items[0]));

    // Asked before the walk and after it, the same.
    let again = (Rc::new(RefCell::new(P { a: 15, b: 16 })), 8u8);
    let before = lent(&again.0);
    println!("walked {}", again.walk());
    println!("before and after {} {}", before, lent(&again.0));

    // Walked by a generic function, which gives the tuple's dictionary
    // what its own caller says.
    let relayed = (Rc::new(RefCell::new(P { a: 21, b: 22 })), 11u8);
    println!("walked {}", walk_held(&relayed));
    println!("relayed {}", lent(&relayed.0));

    // A struct held by value, and an `Option`'s payload, past its tag, each
    // in the tuple: the payload borrowed before the walk is past the tag
    // after it, `0` where its record was generic code's; and where generic
    // code makes a pointer of a reference to the field, the struct's own
    // address and the `Option`'s, its payload's less its tag.
    let held = (P { a: 17, b: 18 }, 9u8);
    println!("walked {}", held.walk());
    println!("a struct held {}", held.first() - &raw const held as usize);
    let some = (Some(P { a: 19, b: 20 }), 10u8);
    let payload = some.0.as_ref().unwrap();
    println!("walked {}", some.walk());
    let at = &raw const some as usize;
    println!(
        "an option held {} {}",
        payload as *const P as usize - at,
        some.first() - at
    );
    let some = (Some(P { a: 25, b: 26 }), 13u8);
    let payload = some.0.as_ref().unwrap();
    println!("walked {}", walk_some(&some));
    println!(
        "an option a generic function walks {}",
        payload as *const P as usize - &raw const some as usize
    );
}
