// Two items of one crate that rustc's `type_name` prints alike are two
// types, each with its own `TypeId` (ADR 0331, amended, #2648): a struct in
// each of two blocks of a function, one in each of two `const _` blocks,
// and `mod f`'s `S` beside `fn f`'s. Their keys were one name, so each
// pair was one type in JS.
use std::any::{TypeId, type_name};

struct Shapes;

const _: () = {
    pub struct T;

    impl Shapes {
        pub fn first() -> TypeId {
            TypeId::of::<T>()
        }
    }
};

const _: () = {
    pub struct T;

    impl Shapes {
        pub fn second() -> TypeId {
            TypeId::of::<T>()
        }
    }
};

mod f {
    pub struct S;
}

fn f() -> (TypeId, &'static str) {
    struct S;
    (TypeId::of::<S>(), type_name::<S>())
}

fn blocks() -> (TypeId, TypeId) {
    let first = {
        struct S;
        TypeId::of::<S>()
    };
    let second = {
        struct S;
        TypeId::of::<S>()
    };
    (first, second)
}

fn main() {
    let (first, second) = blocks();
    println!("blocks: {}", first == second);
    println!("const _: {}", Shapes::first() == Shapes::second());
    let (in_fn, name) = f();
    println!("{name} and {}: {}", type_name::<f::S>(), in_fn == TypeId::of::<f::S>());
    println!("itself: {}", TypeId::of::<f::S>() == TypeId::of::<f::S>());
}
