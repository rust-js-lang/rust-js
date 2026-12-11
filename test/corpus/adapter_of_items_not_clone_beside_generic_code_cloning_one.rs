// Generic code that clones a `Map<I, F>`, its `I` any iterator bound by
// `Clone`, makes the crate's maps of a type it may be cloned apart (ADR
// 0525). A map of a `vec::IntoIter` of items that aren't `Clone` is never
// one, so it's made as any other is, closed to drop what its source still
// holds: a fallible collect that stops at a `None` drops the items left,
// `Loud(3)`, which the map made cloned apart never dropped.
#[derive(Debug)]
struct Bag(Vec<i32>);

impl FromIterator<i32> for Bag {
    fn from_iter<I: IntoIterator<Item = i32>>(it: I) -> Self {
        let mut held = Vec::new();
        for x in it {
            held.push(x);
        }
        println!("bag made");
        Bag(held)
    }
}

#[derive(Debug)]
struct Loud(i32);

impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop Loud {}", self.0);
    }
}

// Public, so what its `I` is no caller here says alone: any type, as a
// library's export is to its consumers.
pub fn cycled<I, F>(items: I, f: F) -> Vec<i32>
where
    I: Iterator<Item = i32> + Clone,
    F: FnMut(i32) -> i32 + Clone,
{
    items.map(f).cycle().take(5).collect()
}

fn main() {
    let left: Option<Bag> = vec![(Some(8), Loud(1)), (None, Loud(2)), (Some(9), Loud(3))]
        .into_iter()
        .map(|(x, _l)| x)
        .collect();
    println!("{left:?}");

    let all: Option<Bag> = vec![(Some(1), Loud(4)), (Some(2), Loud(5))]
        .into_iter()
        .map(|(x, _l)| x)
        .collect();
    println!("{all:?}");

    let first: Vec<i32> = vec![(1, Loud(6)), (2, Loud(7)), (3, Loud(8))]
        .into_iter()
        .map(|(x, _l)| x)
        .take(1)
        .collect();
    println!("{first:?}");

    println!("{:?}", cycled(vec![1, 2].into_iter(), |x| x * 10));

}
