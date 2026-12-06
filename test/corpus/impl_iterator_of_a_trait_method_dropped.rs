// A trait's method that gives `impl DoubleEndedIterator`, which an impl
// gives as the crate's own iterator, with a destructor: generic code has its
// value as the JS iterator the impl's dictionary makes of it, as it has no
// associated type of its own to hold it by, and drops it by the dictionary's
// drop of what it was made of, never that JS iterator as the struct, `drop
// at undefined`, after a consumer that doesn't close it, as one that does
// closes it (#978, the twin of associated_iterator_dropped.rs).
struct Countdown(u32);

impl Iterator for Countdown {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        if self.0 == 0 {
            None
        } else {
            self.0 -= 1;
            Some(self.0)
        }
    }
}

impl DoubleEndedIterator for Countdown {
    fn next_back(&mut self) -> Option<u32> {
        println!("from the back");
        self.next().map(|x| x + 10)
    }
}

impl Drop for Countdown {
    fn drop(&mut self) {
        println!("drop at {}", self.0);
    }
}

trait Source {
    fn items(&self) -> impl DoubleEndedIterator<Item = u32>;
}

struct Counted(u32);

impl Source for Counted {
    fn items(&self) -> impl DoubleEndedIterator<Item = u32> {
        Countdown(self.0)
    }
}

fn first<S: Source>(source: &S) -> Option<u32> {
    let mut items = source.items();
    items.next()
}

fn last<S: Source>(source: &S) -> Option<u32> {
    source.items().next_back()
}

fn all<S: Source>(source: &S) -> Vec<u32> {
    source.items().collect()
}

fn backwards<S: Source>(source: &S) -> Vec<u32> {
    source.items().rev().collect()
}

fn main() {
    println!("{:?}", first(&Counted(3)));
    println!("{:?}", last(&Counted(3)));
    println!("{:?}", all(&Counted(2)));
    println!("{:?}", backwards(&Counted(2)));
}
