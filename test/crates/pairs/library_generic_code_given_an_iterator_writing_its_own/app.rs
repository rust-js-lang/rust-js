pub struct Counter(pub u32);

impl Iterator for Counter {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn partition<B: Default + Extend<u32>, F: FnMut(&u32) -> bool>(self, _f: F) -> (B, B) {
        println!("own partition at {}", self.0);
        (B::default(), B::default())
    }
    fn position<P: FnMut(u32) -> bool>(&mut self, _p: P) -> Option<usize> {
        println!("own position at {}", self.0);
        Some(77)
    }
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("own find at {}", self.0);
        Some(88)
    }
}

impl DoubleEndedIterator for Counter {
    fn next_back(&mut self) -> Option<u32> {
        self.next()
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("own rfind at {}", self.0);
        Some(44)
    }
}

fn passed_on<I: Iterator<Item = u32>>(it: I) -> Option<usize> {
    dep::at_three(it)
}

pub fn main() {
    println!("{:?}", dep::halves(Counter(0)));
    println!("{:?}", dep::at_two(Counter(0)));
    println!("{:?}", dep::first_over_one(Counter(0)));
    println!("{:?}", dep::at_two_again(Counter(0)));
    println!("{:?}", passed_on(Counter(0)));
    println!("{:?}", dep::counted(Counter(0)));
    println!("{:?}", dep::last_over_one(Counter(0)));
    println!("{:?}", dep::last_over_one(0..4));
    println!("{:?}", dep::halves(0..4));
    println!("{:?}", dep::at_two(vec![5, 2].into_iter()));
}
