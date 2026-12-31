const LOOKAHEAD_MIN = 15;

// Planned visits that should start now: everything missed earlier today plus those starting in the
// next few minutes, minus the ones already started. `plan` is sorted by time.
export function dueVisits(plan, { hour, minute }, done) {
  const until = hour === 23 ? 24 * 60 : hour * 60 + minute + LOOKAHEAD_MIN;
  return plan.filter((v) => !done.has(v.id) && v.hour * 60 + v.minute <= until);
}
