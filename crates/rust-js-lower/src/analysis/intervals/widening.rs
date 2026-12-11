//! A loop head's widening: a bound still moving after a few visits widens
//! to the next constant the body compares an integer with, or a length its
//! collections reach, or past them all to its type's (ADR 1137). Split from
//! intervals.rs by concept, as a file is at most 1350 lines (#1334).

use super::*;

impl<'tcx> Walk<'_, 'tcx> {
    /// The constants the body compares an integer with, each one less and one
    /// more too, and its collections' most lengths, in order: where a
    /// widened bound stops before its type's
    /// (ADR 1137). A counter a loop breaks out of past 10, `count > 10`, which
    /// a `continue` brings back to the head as it was, widened to its type's
    /// is a fixed point no narrowing leaves, as the `continue` keeps it; to
    /// 10, the test keeps it there, and `count + 1` is JS's own.
    pub(super) fn thresholds(&self) -> Vec<i128> {
        let mut thresholds: Vec<i128> = (self.body.basic_blocks.iter())
            .flat_map(|data| &data.statements)
            .filter_map(|statement| match &statement.kind {
                StatementKind::Assign(assign) => match &assign.1 {
                    Rvalue::BinaryOp(
                        BinOp::Lt | BinOp::Le | BinOp::Gt | BinOp::Ge | BinOp::Eq | BinOp::Ne,
                        operands,
                    ) => Some(operands),
                    _ => None,
                },
                _ => None,
            })
            .flat_map(|operands| [&operands.0, &operands.1])
            .filter_map(|operand| match operand {
                Operand::Constant(c) if self.range(c.ty()).is_some() => self.constant(c),
                _ => None,
            })
            .flat_map(|c| [c - 1, c, c + 1])
            .collect();
        // And each of its collections' most length, and one less, the most
        // an index below it is: `r` of `while let Some(row) = rows.get(r)`,
        // which grows by the outer loop's turns, widened at an inner loop's
        // head to its type's, is a fixed point no narrowing leaves, as the
        // inner loop's back edge keeps it; to the most `get`'s `Some` puts
        // it below, `r + 1` is JS's own (#1742).
        thresholds.extend(
            (self.body.local_decls.iter())
                .filter_map(|decl| self.length_of_collection(decl.ty))
                .flat_map(|most| [most.hi - 1, most.hi]),
        );
        thresholds.sort_unstable();
        thresholds.dedup();
        thresholds
    }

    /// Each bound of `joined` that moved from `old`, to the next of
    /// `thresholds` past it, or its type's.
    pub(super) fn widen(&self, old: &State, joined: &mut State, thresholds: &[i128]) {
        let known: Vec<(Local, Interval)> = joined.intervals.known().collect();
        for (local, mut now) in known {
            let Some(was) = old.intervals[local] else {
                continue;
            };
            let Some(range) = self.range(self.body.local_decls[local].ty) else {
                continue;
            };
            if now.lo < was.lo {
                now.lo = (thresholds.iter().rev().copied())
                    .find(|&t| t <= now.lo && range.lo <= t)
                    .unwrap_or(range.lo);
            }
            if now.hi > was.hi {
                now.hi = (thresholds.iter().copied())
                    .find(|&t| now.hi <= t && t <= range.hi)
                    .unwrap_or(range.hi);
            }
            if joined.intervals[local] != Some(now) {
                joined.intervals.set(local, Some(now));
            }
        }
    }
}
