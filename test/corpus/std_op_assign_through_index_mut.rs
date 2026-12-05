//@ run-fail: index out of bounds: the len is 1 but the index is 5
// std's `op=` of a `Wrapping` or a `Saturating` a call gives the `&mut` of,
// `v[i] += Wrapping(6)`'s `IndexMut::index_mut`, `*v.get_mut(i).unwrap()`'s
// and a map's: the object it's given written in place, held where a call
// reaches it, so the call runs once and before the right side; and of a
// part of one, `v[i].w += ..`, the part written whole, what holds it held
// (#2711), where the program was refused. Every `op=`, by its own type, its
// number and `&`, at every width; a `Vec`'s, a nested one's, a
// `VecDeque`'s, a `Box<[_]>`'s, a `HashMap`'s and a `BTreeMap`'s, through a
// `&mut Vec` parameter and a closure; the right side's effects in order,
// and an index past the end that panics before it runs; and a copy taken
// before, which keeps what it was: each copy row's type is its own, so no
// other row's write decides its copy.
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::num::{Saturating, Wrapping};

#[derive(Clone, Copy, Debug)]
struct S {
    w: Wrapping<u8>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Kept {
    w: Wrapping<u16>,
    s: Saturating<i8>,
}

fn next(count: &mut u32) -> Wrapping<u32> {
    *count += 1;
    println!("right side {count}");
    Wrapping(*count)
}

fn bump(v: &mut Vec<Wrapping<u8>>, i: usize) {
    v[i] += Wrapping(200);
}

fn main() {
    // The issue's.
    let mut v = vec![Wrapping(5u32), Wrapping(1)];
    let i = 1;
    v[i] += Wrapping(6);
    println!("{v:?}");

    // Each `op=`, past each end of its range.
    let mut w = vec![Wrapping(0u8); 2];
    w[i] -= Wrapping(1);
    w[0] += Wrapping(255);
    w[i] *= Wrapping(3);
    w[i] /= Wrapping(7);
    w[i] %= Wrapping(5);
    w[i] <<= 3;
    w[i] >>= 1;
    w[i] &= Wrapping(0b1110);
    w[i] |= Wrapping(0b0001);
    w[i] ^= Wrapping(0b1000);
    println!("{w:?}");
    let mut wide = vec![Wrapping(u16::MAX), Wrapping(0)];
    wide[i - 1] += Wrapping(2);
    let mut words = vec![Wrapping(i32::MIN)];
    words[0] /= Wrapping(-1);
    let mut longs = vec![Wrapping(u64::MAX)];
    longs[0] *= Wrapping(3);
    let mut sizes = vec![Wrapping(7usize)];
    sizes[0] += Wrapping(3);
    println!("{wide:?} {words:?} {longs:?} {sizes:?}");

    // A `Saturating`'s, by its number and by `&`.
    let mut s = vec![Saturating(250u8), Saturating(3)];
    s[0] += Saturating(10);
    s[i] -= Saturating(5);
    let mut t = vec![Saturating(i32::MIN + 1)];
    t[0] *= Saturating(2);
    let mut by = vec![Wrapping(200u8)];
    by[0] += 100;
    by[0] *= &Wrapping(3);
    println!("{s:?} {t:?} {by:?}");

    // A nested `Vec`'s, a `VecDeque`'s, a `Box<[_]>`'s, `get_mut`'s and
    // `last_mut`'s.
    let mut grid = vec![vec![Wrapping(1u8)], vec![Wrapping(2u8), Wrapping(200)]];
    grid[1][1] += Wrapping(100);
    grid[i - 1][0] -= Wrapping(2);
    let mut queue: VecDeque<Wrapping<u32>> = VecDeque::from(vec![Wrapping(1), Wrapping(u32::MAX)]);
    queue[1] += Wrapping(2);
    let mut boxed: Box<[Saturating<u8>]> = vec![Saturating(1), Saturating(254)].into_boxed_slice();
    boxed[1] += Saturating(9);
    let mut got = vec![Wrapping(9u8), Wrapping(255)];
    *got.get_mut(i).unwrap() += Wrapping(2);
    *got.last_mut().unwrap() *= Wrapping(3);
    println!("{grid:?} {queue:?} {boxed:?} {got:?}");

    // A map's.
    let mut counts: HashMap<&str, Wrapping<u8>> = HashMap::new();
    for word in ["a", "b", "a", "a"] {
        *counts.entry(word).or_insert(Wrapping(254)) += Wrapping(1);
    }
    *counts.get_mut("b").unwrap() -= Wrapping(1);
    let mut sorted: BTreeMap<u8, Saturating<u8>> = BTreeMap::new();
    sorted.insert(1, Saturating(250));
    *sorted.get_mut(&1).unwrap() += Saturating(10);
    let mut keys: Vec<_> = counts.into_iter().collect();
    keys.sort();
    println!("{keys:?} {sorted:?}");

    // A part of an item, through a `&mut Vec` parameter, and a closure's.
    let mut parts = vec![S { w: Wrapping(1), n: 2 }, S { w: Wrapping(250), n: 3 }];
    parts[i].w += Wrapping(10);
    let mut pairs = vec![(Wrapping(1u8), 'a'), (Wrapping(255u8), 'b')];
    pairs[i].0 += Wrapping(1);
    let mut lent = vec![Wrapping(100u8), Wrapping(1)];
    bump(&mut lent, 0);
    let mut captured = vec![Wrapping(1u32), Wrapping(2)];
    let mut add = |at: usize, by: u32| captured[at] += Wrapping(by);
    add(1, u32::MAX);
    add(0, 1);
    println!("{parts:?} {pairs:?} {lent:?} {captured:?}");

    // The right side's effects run after the index, each once, in order.
    let mut count = 0;
    let mut ordered = vec![Wrapping(10u32), Wrapping(20)];
    ordered[i] += next(&mut count);
    ordered[i - 1] *= next(&mut count);
    println!("{ordered:?}");

    // A copy taken before keeps what it was: an item's, and an item's whose
    // part is written.
    let mut items = vec![Wrapping(1i64), Wrapping(i64::MAX)];
    let item = items[1];
    items[1] += Wrapping(1);
    let mut held = vec![Kept { w: Wrapping(1), s: Saturating(120) }; 2];
    let first = held[i];
    held[i].w -= Wrapping(2);
    held[i].s += Saturating(10);
    let second = held[i];
    held[i].w += Wrapping(2);
    println!("{item} {items:?} {first:?} {second:?} {held:?}");

    // An index past the end panics before the right side runs.
    let past = 5;
    let mut short = vec![Wrapping(1u32)];
    short[past] += next(&mut count);
    println!("never {short:?}");
}
