import { test, describe } from 'node:test';
import assert from 'node:assert';
import { computeClinch, remainingPoints, maxWeekPoints, TOTAL_WEEKS } from '../src/services/ClinchService.js';

const users = (totals) => Object.entries(totals).map(([userId, totalPoints]) => ({ userId: Number(userId), totalPoints }));

describe('computeClinch', () => {
  test('leader clinches when floor beats every other ceiling', () => {
    const { byUser, clinchedUserId } = computeClinch(users({ 1: 900, 2: 500 }), { 1: 136, 2: 136 });
    assert.strictEqual(clinchedUserId, 1);
    assert.strictEqual(byUser[1].clinched, true);
    assert.strictEqual(byUser[1].magicNumber, 0);
    assert.strictEqual(byUser[2].eliminated, true);
  });

  test('magic number is the swing still needed, +1 for strictness', () => {
    // floor 764 vs chaser ceiling 796 -> needs 33 more
    const { byUser, clinchedUserId } = computeClinch(users({ 1: 900, 2: 660 }), { 1: 136, 2: 136 });
    assert.strictEqual(clinchedUserId, null);
    assert.strictEqual(byUser[1].magicNumber, 33);
    assert.strictEqual(byUser[2].eliminated, false);
  });

  test('a tie never clinches and shares rank 1', () => {
    const { byUser, clinchedUserId } = computeClinch(users({ 1: 900, 2: 900 }), { 1: 0, 2: 0 });
    assert.strictEqual(clinchedUserId, null);
    assert.strictEqual(byUser[1].rank, 1);
    assert.strictEqual(byUser[2].rank, 1);
    assert.strictEqual(byUser[1].magicNumber, 1);
  });

  test('a solo member cannot clinch against nobody', () => {
    const { clinchedUserId } = computeClinch(users({ 1: 10 }), { 1: 0 });
    assert.strictEqual(clinchedUserId, null);
  });
});

describe('remainingPoints', () => {
  test('unknown weeks default to a 16-game max', () => {
    assert.strictEqual(remainingPoints([], []), TOTAL_WEEKS * maxWeekPoints(16));
  });

  test('finished weeks are banked, pending weeks subtract spent confidence', () => {
    const stats = [];
    for (let w = 1; w <= 17; w++) stats.push({ week: w, games: 16, done: 16 });
    stats.push({ week: 18, games: 14, done: 2 });
    const picks = [
      { week: 18, confidence_level: 14, status: 'FINAL' },
      { week: 18, confidence_level: 13, status: 'FINAL' },
      { week: 18, confidence_level: 12, status: 'SCHEDULED' },
      { week: 17, confidence_level: 16, status: 'FINAL' },
    ];
    assert.strictEqual(remainingPoints(stats, picks), maxWeekPoints(14) - 27);
  });
});
