// Season clinch math for an NFL confidence pool. Pure: no DB, no dates.
//
// A week with N games is worth N(N+1)/2 at most, and a wrong pick costs its
// confidence, so a member's season total can still move by their `remaining`
// in either direction. The leader has clinched when their floor beats every
// other member's ceiling. Ties never clinch (strict inequality): the pool's
// tiebreak is only free text in the payout notes, so the admin owns that call.

export const TOTAL_WEEKS = 18;
// shortcut: used for weeks not yet ingested from ESPN; overstating swing can
// only delay a clinch, never fake one. Replace with a schedule fetch if the
// countdown feels too slow in Weeks 16-17.
export const DEFAULT_WEEK_GAMES = 16;

export function maxWeekPoints(games) {
  return (games * (games + 1)) / 2;
}

/**
 * @param {Array<{userId:number,totalPoints:number}>} users
 * @param {Record<number, number>} remainingByUser  max points each member can
 *   still gain (and lose) this season
 * @returns per-user {rank, ceiling, floor, magicNumber, clinched, eliminated}
 *   keyed by userId, plus clinchedUserId (or null)
 */
export function computeClinch(users, remainingByUser) {
  const rows = users.map((u) => {
    const remaining = remainingByUser[u.userId] ?? 0;
    return { userId: u.userId, total: u.totalPoints, ceiling: u.totalPoints + remaining, floor: u.totalPoints - remaining };
  });

  const byUser = {};
  let clinchedUserId = null;
  for (const r of rows) {
    const others = rows.filter((o) => o.userId !== r.userId);
    const bestOtherCeiling = Math.max(-Infinity, ...others.map((o) => o.ceiling));
    const bestOtherFloor = Math.max(-Infinity, ...others.map((o) => o.floor));
    const clinched = others.length > 0 && r.floor > bestOtherCeiling;
    if (clinched) clinchedUserId = r.userId;
    byUser[r.userId] = {
      rank: 1 + rows.filter((o) => o.total > r.total).length,
      ceiling: r.ceiling,
      floor: r.floor,
      // Points of combined swing (leader gains, chaser drops) still needed.
      magicNumber: others.length ? Math.max(0, bestOtherCeiling - r.floor + 1) : 0,
      clinched,
      eliminated: r.ceiling < bestOtherFloor,
    };
  }
  return { byUser, clinchedUserId };
}

/**
 * How many points a member can still gain this season: for every unfinished
 * week, that week's max minus the confidence already spent on FINAL games.
 * Weeks with no games row default to DEFAULT_WEEK_GAMES.
 *
 * @param {Array<{week:number, games:number, done:number}>} weekStats
 * @param {Array<{week:number, confidence_level:number, status:string}>} userPicks
 */
export function remainingPoints(weekStats, userPicks) {
  const stats = new Map(weekStats.map((w) => [w.week, w]));
  let remaining = 0;
  for (let week = 1; week <= TOTAL_WEEKS; week++) {
    const s = stats.get(week);
    const games = s?.games ?? DEFAULT_WEEK_GAMES;
    if (s && s.done >= games) continue; // fully played: banked in totalPoints
    const spent = userPicks
      .filter((p) => p.week === week && p.status === 'FINAL' && p.confidence_level != null)
      .reduce((sum, p) => sum + p.confidence_level, 0);
    remaining += maxWeekPoints(games) - spent;
  }
  return remaining;
}
