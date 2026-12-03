//@ library-differs
// A `TypeId` is its type's key, a string (ADR 0331), which nothing changes
// in place, so a copy of one is the string itself, in a crate that lends a
// generic array mutably too. Its copies were written as copies of std's
// struct, `{ ...id, data: id.data.slice() }`, as std lays a `TypeId` out as
// an array, and threw reading `slice` of a string (#2676): a `TypeId`
// copied, one out of a tuple a function gives back, one in a struct of the
// crate's and an array of them, and one written through a `&mut`.
use std::any::TypeId;
use std::ops::{Deref, DerefMut};

struct Stack<T, const CAP: usize> {
    xs: [T; CAP],
}

impl<T, const CAP: usize> Deref for Stack<T, CAP> {
    type Target = [T];
    fn deref(&self) -> &[T] {
        &self.xs
    }
}

impl<T, const CAP: usize> DerefMut for Stack<T, CAP> {
    fn deref_mut(&mut self) -> &mut [T] {
        &mut self.xs
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
struct Tagged {
    id: TypeId,
    n: u32,
}

fn ids() -> (TypeId, TypeId) {
    (TypeId::of::<u8>(), TypeId::of::<String>())
}

fn replace(slot: &mut TypeId, with: TypeId) {
    *slot = with;
}

fn main() {
    let mut stack = Stack { xs: [3, 1, 2] };
    stack.sort();
    println!("{:?}", &stack[..]);

    let id = TypeId::of::<u8>();
    let copy = id;
    println!("{}", copy == id);

    let (byte, text) = ids();
    let kept = byte;
    println!("{} {} {}", kept == id, text == TypeId::of::<String>(), kept == text);

    let tagged = Tagged { id, n: 1 };
    let mut other = tagged;
    other.n = 2;
    println!("{} {} {}", other.id == tagged.id, other.n, tagged.n);

    let all = [id, text];
    let mut again = all;
    again[0] = text;
    println!("{} {}", all[0] == id, again[0] == text);

    let mut slot = id;
    let before = slot;
    replace(&mut slot, text);
    println!("{} {}", slot == text, before == id);
}
