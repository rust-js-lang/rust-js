//! A library's iterators that write their own `find` and `rfind`, which
//! std's adapters its consumer makes of them forward to (#2653).
pub struct C(pub u32);

impl Iterator for C {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("lib own find at {}", self.0);
        Some(88)
    }
}

impl DoubleEndedIterator for C {
    fn next_back(&mut self) -> Option<u32> {
        self.next()
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("lib own rfind at {}", self.0);
        Some(44)
    }
}

/// Writes `find` alone, and steps from its front alone.
pub struct F(pub u32);

impl Iterator for F {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("lib F's own find at {}", self.0);
        Some(77)
    }
}
