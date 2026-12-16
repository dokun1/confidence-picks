import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LeaderboardTab from './LeaderboardTab';
import type { ScoreboardResponse } from '../../lib/picksService';

// The "current" season is 2026 (offseason) while the group's pick data lives in
// 2025 — the regression scenario: the leaderboard must default to the season
// with data so old groups keep their scores visible.
vi.mock('../../lib/nflSeasonUtils.js', () => ({
  getCurrentNFLSeason: vi.fn(() => 2026),
  isNFLSeasonUnderway: vi.fn(() => true),
}));
vi.mock('../../lib/picksService.js', () => ({
  getPickSeasons: vi.fn(),
  getScoreboard: vi.fn(),
}));

import { getPickSeasons, getScoreboard } from '../../lib/picksService.js';
import { isNFLSeasonUnderway } from '../../lib/nflSeasonUtils.js';
const mockGetPickSeasons = vi.mocked(getPickSeasons);
const mockGetScoreboard = vi.mocked(getScoreboard);

const identifier = 'sunday-squad';

function scoreboard(): ScoreboardResponse {
  return {
    season: 2025,
    seasonType: 2,
    weeks: [1, 2],
    users: [
      // Out of order on purpose: the tab sorts by totalPoints descending.
      { userId: 2, name: 'Bob', pictureUrl: null, weekly: [{ week: 1, points: 3 }, { week: 2, points: 4 }], totalPoints: 7 },
      { userId: 1, name: 'Alice', pictureUrl: null, weekly: [{ week: 1, points: 10 }, { week: 2, points: 5 }], totalPoints: 15 },
    ],
  };
}

describe('LeaderboardTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPickSeasons.mockResolvedValue({ seasons: [2025] });
    mockGetScoreboard.mockResolvedValue(scoreboard());
  });

  it('shows a loading state before the fetch resolves', async () => {
    render(<LeaderboardTab identifier={identifier} />);
    expect(screen.getByText('Loading leaderboard…')).toBeInTheDocument();
    await screen.findAllByText('Alice');
  });

  it('defaults to the current season once it is under way, keeping prior seasons selectable', async () => {
    // A new season is a fresh slate: members should land on it in week 1 rather
    // than on last season's final standings, which are one dropdown click away.
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findAllByText('Alice');
    expect(mockGetScoreboard).toHaveBeenCalledWith(identifier, { season: 2026, seasonType: 2 });
    const seasonSelect = screen.getByLabelText('Select season') as HTMLSelectElement;
    expect(seasonSelect.value).toBe('2026');
    expect(Array.from(seasonSelect.options).map((o) => o.value)).toEqual(['2026', '2025']);
  });

  it('falls back to the latest season with data during the offseason', async () => {
    // March-August: the current season exists on the calendar but has no games.
    // Landing there is what used to make old groups look wiped.
    vi.mocked(isNFLSeasonUnderway).mockReturnValueOnce(false);
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findAllByText('Alice');
    expect(mockGetScoreboard).toHaveBeenCalledWith(identifier, { season: 2025, seasonType: 2 });
    const seasonSelect = screen.getByLabelText('Select season') as HTMLSelectElement;
    expect(seasonSelect.value).toBe('2025');
  });

  it('renders standings sorted by total points with a weekly breakdown', async () => {
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findAllByText('Alice');

    // Ranked list: Alice (15) above Bob (7). Names render in both the list and
    // the weekly table, so compare positions within the list only.
    const list = screen.getByRole('list');
    const items = Array.from(list.querySelectorAll('li')).map((li) => li.textContent ?? '');
    expect(items[0]).toContain('Alice');
    expect(items[0]).toContain('15');
    expect(items[1]).toContain('Bob');
    expect(items[1]).toContain('7');

    // Weekly breakdown table: one column per week with data plus the total.
    expect(screen.getByRole('columnheader', { name: 'W1' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'W2' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Total' })).toBeInTheDocument();
  });

  it('refetches the scoreboard when the season selector changes', async () => {
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findAllByText('Alice');
    expect(mockGetScoreboard).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Select season'), { target: { value: '2026' } });
    await waitFor(() =>
      expect(mockGetScoreboard).toHaveBeenCalledWith(identifier, { season: 2026, seasonType: 2 }),
    );
  });

  it('refetches when Refresh is clicked', async () => {
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findAllByText('Alice');
    expect(mockGetScoreboard).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(mockGetScoreboard).toHaveBeenCalledTimes(2));
  });

  it('shows an empty state when the season has no scored weeks', async () => {
    mockGetPickSeasons.mockResolvedValue({ seasons: [] });
    mockGetScoreboard.mockResolvedValue({ season: 2026, seasonType: 2, weeks: [], users: [] });
    render(<LeaderboardTab identifier={identifier} />);
    expect(await screen.findByText(/No points yet for the 2026 season/i)).toBeInTheDocument();
  });

  it('shows the error message when the scoreboard fetch fails', async () => {
    mockGetScoreboard.mockRejectedValue(new Error('Failed to load scoreboard'));
    render(<LeaderboardTab identifier={identifier} />);
    expect(await screen.findByText('Failed to load scoreboard')).toBeInTheDocument();
  });

  it('shows the countdown under the leader, and the clinch + payout banners once clinched', async () => {
    const board = scoreboard();
    board.users[1] = { ...board.users[1], rank: 1, magicNumber: 33, clinched: false };
    mockGetScoreboard.mockResolvedValue(board);
    const group = { duesEnabled: true, duesAmountCents: 2000, duesPayoutNotes: 'Winner takes all.', name: 'Sunday Squad' } as never;

    const { unmount } = render(<LeaderboardTab identifier={identifier} group={group} isOwner paidMemberCount={3} />);
    expect(await screen.findByText('33 pts from clinching')).toBeInTheDocument();
    expect(screen.queryByText(/has clinched/)).not.toBeInTheDocument();
    unmount();

    board.users[1] = { ...board.users[1], magicNumber: 0, clinched: true };
    board.clinchedUserId = 1;
    mockGetScoreboard.mockResolvedValue(board);
    render(<LeaderboardTab identifier={identifier} group={group} isOwner paidMemberCount={3} />);
    expect(await screen.findByText(/Alice has clinched Sunday Squad/)).toBeInTheDocument();
    expect(screen.getByText(/Time to pay out Alice\. Pot: 3 paid × \$20\.00 = \$60\.00\. Payout notes: Winner takes all\./)).toBeInTheDocument();
  });

  it('hides the payout reminder from non-admins', async () => {
    const board = scoreboard();
    board.users[1] = { ...board.users[1], rank: 1, magicNumber: 0, clinched: true };
    mockGetScoreboard.mockResolvedValue(board);
    render(<LeaderboardTab identifier={identifier} group={{ duesEnabled: true, name: 'Sunday Squad' } as never} isOwner={false} />);
    expect(await screen.findByText(/Alice has clinched/)).toBeInTheDocument();
    expect(screen.queryByText(/Time to pay out/)).not.toBeInTheDocument();
  });

  it('explains the countdown with the real floor and ceiling when the info button is clicked', async () => {
    const board = scoreboard();
    board.users[1] = { ...board.users[1], rank: 1, magicNumber: 33, clinched: false, floor: 764 };
    board.users[0] = { ...board.users[0], rank: 2, ceiling: 796 };
    mockGetScoreboard.mockResolvedValue(board);
    render(<LeaderboardTab identifier={identifier} />);
    await screen.findByText('33 pts from clinching');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    screen.getByRole('button', { name: 'How clinching works' }).click();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Alice no lower than 764 and Bob as high as 796');
  });
});
