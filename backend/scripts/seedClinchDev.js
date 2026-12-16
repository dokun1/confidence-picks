#!/usr/bin/env node
/**
 * Seeds a group in a chosen clinch state so the leaderboard UX can be seen
 * locally: you as admin, three fake members, a fake 2020 season.
 *
 *   node scripts/seedClinchDev.js --admin=you@example.com --scenario=close
 *   node scripts/seedClinchDev.js --admin=you@example.com --scenario=clinched
 *   node scripts/seedClinchDev.js --admin=you@example.com --scenario=tied
 *   node scripts/seedClinchDev.js --clean
 *
 * Scenarios (weeks 1-17 FINAL, week 18 SCHEDULED, 16 games a week):
 *   close     leader 33 pts from clinching
 *   clinched  leader has clinched; payout banner shows for the admin
 *   tied      two members level, nobody clinches
 *
 * Season 2020 keeps the fake games out of every real week's slate. Refuses to
 * run against production; every row is prefixed `clinch-seed-`.
 */
import pool from '../src/config/database.js';
import { Group } from '../src/models/Group.js';

const PREFIX = 'clinch-seed';
const SEASON = 2020;
const GAMES_PER_WEEK = 16;
const WEEK_MAX = (GAMES_PER_WEEK * (GAMES_PER_WEEK + 1)) / 2; // 136

const SCENARIOS = {
  close: { Robert: 900, Leigh: 660, Stephane: 500 },
  clinched: { Robert: 900, Leigh: 500, Stephane: 400 },
  tied: { Robert: 900, Leigh: 900, Stephane: 500 },
};

const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1];

function assertNotProduction() {
  const host = (u) => (u.match(/@([^/]+)/) || [])[1] || '';
  const current = process.env.DATABASE_URL || '';
  const prod = process.env.PROD_DATABASE_URL || '';
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed: NODE_ENV=production');
  if (prod && host(current) && host(current) === host(prod)) {
    throw new Error(`Refusing to seed: DATABASE_URL points at the production host (${host(prod)})`);
  }
}

async function clean() {
  await pool.query(`DELETE FROM groups WHERE identifier=$1`, [`${PREFIX}-group`]);
  await pool.query(`DELETE FROM users WHERE email LIKE $1`, [`${PREFIX}-%@local.test`]);
  await pool.query(`DELETE FROM games WHERE espn_id LIKE $1`, [`${PREFIX}-%`]);
  console.log('Removed seed group, fake members and games.');
}

/** Spread `total` over weeks 1-17 as full 136-point weeks plus one partial week. */
function weeklyPlan(total) {
  const plan = [];
  let left = total;
  for (let w = 1; w <= 17; w++) {
    const pts = Math.min(left, WEEK_MAX);
    plan.push(pts);
    left -= pts;
  }
  if (left > 0) throw new Error(`total ${total} exceeds 17 weeks`);
  return plan;
}

/** Distinct confidences in 1..16 summing to `sum` (greedy from the top; any sum ≤ 136 works). */
function confidences(sum) {
  const out = [];
  for (let c = GAMES_PER_WEEK; c >= 1 && sum > 0; c--) {
    if (c <= sum) { out.push(c); sum -= c; }
  }
  return out;
}

async function seed() {
  const adminEmail = arg('admin');
  const scenario = SCENARIOS[arg('scenario') || 'close'];
  if (!adminEmail) throw new Error('Pass --admin=<email you log in with locally>');
  if (!scenario) throw new Error(`--scenario must be one of ${Object.keys(SCENARIOS).join(', ')}`);

  // Login upserts on email (User.createOrUpdate), so a row created here is
  // claimed by the first local Google sign-in with this address.
  const { rows: admin } = await pool.query(
    `INSERT INTO users (email, name, provider) VALUES ($1, 'Clinch Seed Admin', 'google')
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
    [adminEmail]
  );
  const adminId = admin[0].id;

  await clean();

  // Games: 17 FINAL weeks (home wins 20-10) and a SCHEDULED week 18.
  const gameIds = {}; // week -> [game ids]
  for (let w = 1; w <= 18; w++) {
    gameIds[w] = [];
    for (let g = 1; g <= GAMES_PER_WEEK; g++) {
      const espn = `${PREFIX}-${w}-${g}`;
      const final = w <= 17;
      const { rows } = await pool.query(
        `INSERT INTO games (espn_id, home_team, away_team, game_date, status, home_score, away_score, week, season, season_type, league)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2, 'nfl') RETURNING id`,
        [espn,
         JSON.stringify({ id: `${espn}-h`, abbreviation: `H${g}`, displayName: `Home ${g}` }),
         JSON.stringify({ id: `${espn}-a`, abbreviation: `A${g}`, displayName: `Away ${g}` }),
         final ? new Date('2020-10-01') : new Date(Date.now() + 7 * 86400e3),
         final ? 'FINAL' : 'SCHEDULED', final ? 20 : 0, final ? 10 : 0, w, SEASON]
      );
      gameIds[w].push({ id: rows[0].id, homeId: `${espn}-h` });
    }
  }

  await Group.ensureDuesSchema?.();
  const { rows: g } = await pool.query(
    `INSERT INTO groups (name, identifier, description, is_public, pool_type, created_by,
       dues_enabled, dues_payment_method, dues_amount_cents, dues_venmo_handle, dues_payout_notes, dues_collector_user_id)
     VALUES ('Clinch Seed Pool', $1, 'Scratch group for clinch UX', false, 'nfl_weekly', $2,
       true, 'venmo', 2000, 'clinch-seed', 'Winner takes all, paid the Monday after Week 18.', $2)
     RETURNING id`,
    [`${PREFIX}-group`, adminId]
  );
  const groupId = g[0].id;
  await pool.query(
    `INSERT INTO group_memberships (group_id, user_id, role, dues_paid_at) VALUES ($1, $2, 'admin', NOW())`,
    [groupId, adminId]
  );

  for (const [name, total] of Object.entries(scenario)) {
    const { rows: u } = await pool.query(
      `INSERT INTO users (email, name, provider, google_id) VALUES ($1, $2, 'google', $3) RETURNING id`,
      [`${PREFIX}-${name.toLowerCase()}@local.test`, name, `${PREFIX}-${name.toLowerCase()}`]
    );
    const userId = u[0].id;
    await pool.query(
      `INSERT INTO group_memberships (group_id, user_id, role, dues_paid_at) VALUES ($1, $2, 'member', NOW())`,
      [groupId, userId]
    );
    for (const [i, pts] of weeklyPlan(total).entries()) {
      const week = i + 1;
      for (const [slot, conf] of confidences(pts).entries()) {
        const game = gameIds[week][slot];
        await pool.query(
          `INSERT INTO user_picks (user_id, group_id, game_id, picked_team_id, confidence_level, week, season, season_type)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 2)`,
          [userId, groupId, game.id, game.homeId, conf, week, SEASON]
        );
      }
    }
  }

  console.log(`\nSeeded "${arg('scenario') || 'close'}" into group ${PREFIX}-group (id ${groupId}).`);
  console.log(`Open http://localhost:5173/group-details?group=${PREFIX}-group and pick the 2020 season on the Leaderboard tab.`);
}

try {
  assertNotProduction();
  if (process.argv.includes('--clean')) await clean();
  else await seed();
} finally {
  await pool.end();
}
