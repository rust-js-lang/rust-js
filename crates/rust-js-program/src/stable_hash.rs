//! A hash of texts that's the same wherever it's computed, of no path,
//! session or platform: what an identity a crate's JS carries hashes.

/// The hash of a list of texts that's the same wherever it's computed,
/// FNV-1a's, of each part's length and bytes, so no two lists of parts hash
/// as one by their joins: a crate's identity's (`crate_identity`) and a
/// `TypeId`'s key's of an item (ADR 0331, amended, #2648).
pub fn parts_hash<'a>(parts: impl IntoIterator<Item = &'a str>) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut write = |bytes: &[u8]| {
        for byte in bytes {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    };
    for part in parts {
        write(&(part.len() as u64).to_le_bytes());
        write(part.as_bytes());
    }
    hash
}
