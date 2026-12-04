//@ tested
// A program whose integration tests use it, built as `rust-js test` builds
// strsim's, `--tested`: a function with a checked parameter its own Rust
// calls is split in two (ADR 1193), as strsim's `levenshtein` is, called
// by its `normalized_levenshtein`; one only its consumers call isn't.
pub fn distance(a: &str, b: &str) -> usize {
    a.chars().zip(b.chars()).filter(|(x, y)| x != y).count() + a.len().abs_diff(b.len())
}

pub fn normalized(a: &str, b: &str) -> f64 {
    if a.is_empty() && b.is_empty() {
        return 1.0;
    }
    1.0 - distance(a, b) as f64 / a.len().max(b.len()) as f64
}

pub fn length(a: &str) -> usize {
    a.chars().count()
}
