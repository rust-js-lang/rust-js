//@ library-differs
// A box of a number a raw pointer may point at holds it apart, `{ value }`
// (#2717). std's `Hash` of a `Box<T>` writes what it holds, `T`'s hash, so
// each hash of one reads its `value`: hashed itself, behind a reference, in
// a derived `Hash`'s field, a tuple's, an `Option`'s, a `Vec`'s, as a map's
// key, and by generic code given a `Hasher` or the box as a `T: Hash`. Each
// gave the box to `write_u8`, "Cannot convert [object Object] to a BigInt".
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};

#[derive(Hash, PartialEq, Eq, Debug)]
struct Keyed {
    id: Box<u8>,
    weight: Box<u32>,
}

struct Many;

impl Hash for Many {
    fn hash<H: Hasher>(&self, state: &mut H) {
        Box::new(7u8).hash(state);
    }
}

fn hashed<T: Hash + ?Sized>(value: &T) -> u64 {
    let mut h = DefaultHasher::new();
    value.hash(&mut h);
    h.finish()
}

fn main() {
    let b = Box::new(5u8);
    println!("{}", hashed(&b) == hashed(&5u8));
    println!("{}", hashed(&&b) == hashed(&5u8));
    println!("{}", hashed(&Many) == hashed(&7u8));
    let k = Keyed { id: Box::new(1), weight: Box::new(2) };
    println!("{}", hashed(&k) == hashed(&(1u8, 2u32)));
    println!("{}", hashed(&(Box::new(3u8), 4u32)) == hashed(&(3u8, 4u32)));
    println!("{}", hashed(&Some(Box::new(9u32))) == hashed(&Some(9u32)));
    println!("{}", hashed(&vec![Box::new(1u8), Box::new(2u8)]) == hashed(&vec![1u8, 2u8]));

    let mut h = DefaultHasher::new();
    b.hash(&mut h);
    let mut plain = DefaultHasher::new();
    5u8.hash(&mut plain);
    println!("{}", h.finish() == plain.finish());

    let mut by_key: HashMap<Box<u32>, &str> = HashMap::new();
    by_key.insert(Box::new(1), "one");
    by_key.insert(Box::new(2), "two");
    println!("{:?} {:?}", by_key.get(&Box::new(2)), by_key.get(&Box::new(3)));
    let set: HashSet<Keyed> = [Keyed { id: Box::new(1), weight: Box::new(2) }].into_iter().collect();
    println!("{}", set.contains(&k));

    // The raw pointers that hold each box apart, in a branch that never runs.
    if hashed(&b) == 0 {
        let x = 0u8;
        let y = 0u32;
        println!("{} {}", &x as *const u8 as usize, &y as *const u32 as usize);
    }
}
