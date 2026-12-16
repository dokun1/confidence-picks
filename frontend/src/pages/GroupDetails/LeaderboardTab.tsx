import { useCallback, useEffect, useState } from 'react';
import Avatar from '../../designsystem/components/Avatar';
import Button from '../../designsystem/components/Button';
import Spinner from '../../designsystem/components/Spinner';
import EmptyState from '../../designsystem/components/EmptyState';
import Banner from '../../designsystem/components/Banner';
import { getScoreboard } from '../../lib/picksService.js';
import type { ScoreboardUser } from '../../lib/picksService';
import type { GroupDetail } from '../../lib/groupsService';
import { formatCents } from '../../lib/paymentLinks';
import { useSeasonOptions } from './useSeasonOptions';

// Regular season; mirrors PicksTab's constant.
const SEASON_TYPE = 2;

export interface LeaderboardTabProps {
  /** Group identifier, used to fetch the scoreboard for the selected season. */
  identifier: string;
  /** Group payload, for the clinch celebration and the admin payout reminder. */
  group?: GroupDetail;
  /** Viewer is the group admin: shows the payout reminder once clinched. */
  isOwner?: boolean;
  /** Members marked paid, so the payout reminder can size the pot. */
  paidMemberCount?: number;
}

/**
 * NFL leaderboard tab, ported from the Svelte GroupDetailsPage leaderboard card
 * (commit 98a5782^). Owns its own fetch like WorldCupLeaderboardTab: resolves
 * the group's seasons (defaulting to the newest one with pick data so old
 * groups keep their scores visible during the offseason), fetches the
 * scoreboard for the selected season, and renders the ranked standings plus a
 * per-week points breakdown.
 */
export default function LeaderboardTab({ identifier, group, isOwner = false, paidMemberCount = 0 }: LeaderboardTabProps) {
  const { options, season, setSeason, resolved } = useSeasonOptions(identifier);
  const [users, setUsers] = useState<ScoreboardUser[]>([]);
  const [weeks, setWeeks] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clinchHelpOpen, setClinchHelpOpen] = useState(false);

  const load = useCallback(async () => {
    if (season == null) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getScoreboard(identifier, { season, seasonType: SEASON_TYPE });
      const sorted = (Array.isArray(data?.users) ? data.users : [])
        .slice()
        .sort((a, b) => b.totalPoints - a.totalPoints);
      setUsers(sorted);
      setWeeks(Array.isArray(data?.weeks) ? data.weeks : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leaderboard');
    } finally {
      setLoading(false);
    }
  }, [identifier, season]);

  useEffect(() => {
    load();
  }, [load]);

  const winner = users.find((u) => u.clinched);
  const leader = users[0];
  const runnerUp = users[1];
  const potCents = group?.duesAmountCents != null ? group.duesAmountCents * paidMemberCount : null;

  if (!resolved || (loading && users.length === 0 && !error)) {
    return (
      <div className="py-lg">
        <Spinner size="sm" label="Loading leaderboard…" />
      </div>
    );
  }

  return (
    <div className="space-y-md">
      {winner && (
        <Banner variant="success">
          🏆 {winner.name} has clinched {group?.name ?? 'the pool'} for {season}! 🎉
        </Banner>
      )}
      {winner && isOwner && group?.duesEnabled && (
        <Banner variant="warning">
          Time to pay out {winner.name}.
          {potCents != null ? ` Pot: ${paidMemberCount} paid × ${formatCents(group.duesAmountCents)} = ${formatCents(potCents)}.` : ''}
          {group.duesPayoutNotes ? ` Payout notes: ${group.duesPayoutNotes}` : ''}
        </Banner>
      )}

      {/* Season selector + refresh */}
      <div className="flex flex-wrap items-center gap-sm">
        <select
          aria-label="Select season"
          value={season ?? ''}
          onChange={(e) => setSeason(Number(e.target.value))}
          className="px-sm py-xs border border-secondary-200 dark:border-secondary-700 rounded bg-neutral-0 dark:bg-secondary-800 text-content"
        >
          {options.map((s) => (
            <option key={s} value={s}>
              {s} Season
            </option>
          ))}
        </select>
        <Button variant="tertiary" size="sm" onClick={load} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-error-600 dark:text-error-400">{error}</p>
      ) : users.length === 0 || weeks.length === 0 ? (
        <EmptyState
          icon={
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M16 11V3H8v8M4 21h16M6 21V11h12v10M9 7h6"
              />
            </svg>
          }
          title="Nothing scored yet"
          description={`No points yet for the ${season} season — make your picks to climb the leaderboard.`}
        />
      ) : (
        <>
          {/* Ranked standings, mirroring the Svelte leaderboard card. */}
          <ul className="divide-y divide-secondary-200 dark:divide-secondary-700 rounded-lg border border-secondary-200 dark:border-secondary-700 bg-neutral-0 dark:bg-secondary-800">
            {users.map((u, i) => (
              <li key={u.userId} className="flex items-center gap-sm px-md py-sm">
                <div className="w-6 text-right pr-1 text-sm font-medium tabular-nums text-content">
                  {u.rank ?? i + 1}
                </div>
                <Avatar name={u.name} pictureUrl={u.pictureUrl ?? ''} variant="md" />
                <div className="flex-1 min-w-0">
                  <div className="truncate text-sm text-content">
                    {u.name}
                    {u.clinched && <span className="ml-xs" title="Clinched">🏆</span>}
                  </div>
                  {u === leader && !u.clinched && u.magicNumber != null && (
                    <div className="relative flex items-center gap-xs text-xs text-secondary-500 dark:text-secondary-400">
                      <span>{u.magicNumber} pts from clinching</span>
                      <button
                        type="button"
                        aria-label="How clinching works"
                        aria-expanded={clinchHelpOpen}
                        className="flex items-center justify-center rounded-full w-5 h-5 hover:text-content hover:bg-surface transition-colors"
                        onClick={() => setClinchHelpOpen((o) => !o)}
                      >
                        ℹ️
                      </button>
                      {clinchHelpOpen && runnerUp && (
                        <div
                          role="tooltip"
                          className="absolute top-full left-0 mt-xs z-30 w-80 rounded-md border border-border bg-neutral-0 dark:bg-secondary-800 p-sm shadow-lg text-sm text-content"
                        >
                          <p className="font-semibold text-secondary-900 dark:text-neutral-0 mb-xxs">
                            How clinching works
                          </p>
                          <p className="text-content-muted">
                            A clinch is a guarantee, so it assumes the worst: {u.name} gets every
                            remaining pick wrong and {runnerUp.name} gets every one right. That puts{' '}
                            {u.name} no lower than {u.floor} and {runnerUp.name} as high as{' '}
                            {runnerUp.ceiling}. The title is locked once that floor passes that
                            ceiling. Every point {u.name} gains or {runnerUp.name} drops closes the gap.
                            Because a wrong pick costs its confidence, a week can swing a lot, so most
                            pools can only clinch in the final week.
                          </p>
                          <button
                            type="button"
                            className="mt-xs text-xs font-medium text-primary-600 hover:underline dark:text-primary-400"
                            onClick={() => setClinchHelpOpen(false)}
                          >
                            Got it
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-sm font-semibold tabular-nums text-content">
                  {u.totalPoints}
                </div>
              </li>
            ))}
          </ul>

          {/* Weekly breakdown, ported from the Svelte PicksPanel scoreboard table. */}
          <div className="overflow-x-auto rounded-lg border border-secondary-200 dark:border-secondary-700">
            <table className="min-w-full text-sm bg-neutral-0 dark:bg-secondary-900">
              <thead>
                <tr className="text-left bg-secondary-50 dark:bg-secondary-800">
                  <th scope="col" className="px-sm py-xs font-semibold text-secondary-500 dark:text-secondary-400">
                    Member
                  </th>
                  {weeks.map((w) => (
                    <th
                      key={w}
                      scope="col"
                      className="px-sm py-xs text-center font-semibold text-secondary-500 dark:text-secondary-400"
                    >
                      W{w}
                    </th>
                  ))}
                  <th scope="col" className="px-sm py-xs text-center font-semibold text-secondary-500 dark:text-secondary-400">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.userId} className="border-t border-secondary-200 dark:border-secondary-700">
                    <th scope="row" className="px-sm py-xs text-left font-medium whitespace-nowrap text-content">
                      {u.name}
                    </th>
                    {weeks.map((w) => (
                      <td key={w} className="px-sm py-xs text-center tabular-nums text-content">
                        {u.weekly.find((x) => x.week === w)?.points ?? 0}
                      </td>
                    ))}
                    <td className="px-sm py-xs text-center font-semibold tabular-nums text-content">
                      {u.totalPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
