//@ library-differs
// The tuple-struct form of `store_get_mut.rs`, litemap's map over a generic
// store, `LiteMap<K, V, S>(pub S, pub PhantomData<(K, V)>)`: a public
// method's `value: V` checked as any value, as the named-field form's is,
// though no checker of the tuple struct is made, its `PhantomData` one no
// check is of yet (#2645). Public, as a library's: JS may call each.
use std::marker::PhantomData;
use std::mem;

pub trait StoreMut<K, V> {
    fn lm_get_mut(&mut self, i: usize) -> Option<(&K, &mut V)>;
}

impl<K, V> StoreMut<K, V> for Vec<(K, V)> {
    fn lm_get_mut(&mut self, i: usize) -> Option<(&K, &mut V)> {
        self.get_mut(i).map(|(k, v)| (&*k, v))
    }
}

pub struct LiteMap<K, V, S>(pub S, pub PhantomData<(K, V)>);

impl<K, V, S: StoreMut<K, V>> LiteMap<K, V, S> {
    pub fn get_mut(&mut self, i: usize) -> Option<&mut V> {
        Some(self.0.lm_get_mut(i)?.1)
    }

    pub fn first_mut(&mut self) -> &mut V {
        self.0.lm_get_mut(0).unwrap().1
    }

    pub fn insert_at(&mut self, i: usize, value: V) -> V {
        mem::replace(self.0.lm_get_mut(i).unwrap().1, value)
    }

    pub fn replace_first(&mut self, value: V) -> V {
        mem::replace(self.first_mut(), value)
    }
}

/// Its type parameter's marker alone in a tuple struct, the field after it
/// a number: a generic method's `T`, and a plain one's `u32` checked.
pub struct Tagged<T>(pub PhantomData<T>, pub u32);

impl<T: Clone> Tagged<T> {
    pub fn twice(&self, value: T) -> (T, T) {
        (value.clone(), value)
    }

    pub fn plus(&self, n: u32) -> u32 {
        self.1 + n
    }
}

/// A generic function of the crate's, after both: its `T` any value.
pub fn keep<T>(value: T) -> T {
    value
}

/// A named-field generic struct, after both, checked by its own checker.
pub struct Slot<A> {
    pub item: A,
    pub count: u32,
}

pub fn count_of(slot: &Slot<u32>) -> u32 {
    slot.item + slot.count
}

struct Noisy(u32);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

fn odd(items: Vec<Noisy>) -> Vec<u32> {
    items
        .into_iter()
        .filter_map(|n| if n.0 % 2 == 1 { Some(n.0) } else { None })
        .collect()
}

fn main() {
    let mut map = LiteMap(vec![(1, 10u32), (2, 20)], PhantomData);
    if let Some(v) = map.get_mut(1) {
        *v += 5;
    }
    *map.first_mut() += 1;
    let old = map.insert_at(0, 99);
    let missing = map.get_mut(7).is_none();
    println!("{}", map.replace_first(7));
    println!("{:?} {old} {missing}", map.0);
    let mut names = LiteMap(vec![("a", String::from("x"))], PhantomData);
    names.first_mut().push('!');
    let was = names.insert_at(0, String::from("y"));
    println!("{:?} {was}", names.0);
    println!("{:?}", odd(vec![Noisy(1), Noisy(2), Noisy(3)]));
    let tagged: Tagged<String> = Tagged(PhantomData, 4);
    println!("{:?} {}", tagged.twice(String::from("t")), tagged.plus(3));
    println!("{} {:?}", keep(5u8), keep((1, "two")));
    println!("{}", count_of(&Slot { item: 2, count: 3 }));
}
