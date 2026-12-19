import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TropheoEmbed } from '../packages/embed/dist/test-bundle.mjs';

const HEADERS_VB = ['PTS', 'K', 'ACE', 'BLK', 'AST', 'D', 'E'];

function makeContainer() {
  const content = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const subtitle = { textContent: '' };
  const tabBar = { addEventListener() {} };
  return {
    content,
    subtitle,
    innerHTML: '',
    querySelector(sel) {
      if (sel === '[data-leaderboard-content]') return content;
      if (sel === '[data-subtitle]') return subtitle;
      if (sel === '[data-tab-bar]') return tabBar;
      return null;
    },
    querySelectorAll: () => [],
  };
}

function entries(mode, pts) {
  return pts.map((p, i) => ({
    gamesPlayed: 2,
    organizationId: 'o' + i,
    athlete: mode === 'athletes' ? { name: `Player${p}` } : undefined,
    roster: mode === 'teams' ? { name: `Team${p}` } : undefined,
    totals: { pts: p, k: p, ace: 1, blk: 2, ast: 3, d: 4, e: 5 },
    derived: {},
  }));
}

/** Runs renderStats with stubbed fetch; returns urls, subtitle and parsed table. */
async function run(sport, config, pts = [3, 9, 5]) {
  const urls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    const u = String(url);
    const body = u.includes('/api/widgets/standings/')
      ? { event: { id: 'ev1', name: 'Ev', eventRole: 'TOURNAMENT', sport } }
      : {
          event: { id: 'ev1', name: 'Ev' },
          data: entries(u.includes('/teams?') ? 'teams' : 'athletes', pts),
          statsEnabled: true,
        };
    return { ok: true, json: async () => body };
  };
  try {
    const container = makeContainer();
    const embed = new TropheoEmbed({ apiKey: 'k', baseUrl: 'https://api.test' });
    await embed.renderStats({ eventId: 'ev1', container, ...config });
    const html = container.content.innerHTML;
    const headers = [...html.matchAll(/data-sort-key="([^"]+)"[^>]*>([^<↓↑]*)/g)].map((m) =>
      m[2].trim()
    );
    const names = [...html.matchAll(/<span style="font-weight: 500[^>]*>([^<]+)<\/span>/g)].map(
      (m) => m[1]
    );
    const lbUrl = urls.find((u) => u.includes('/leaderboard/'));
    return {
      urls,
      lb: lbUrl ? new URL(lbUrl) : null,
      subtitle: container.subtitle.textContent,
      shell: container.innerHTML,
      headers,
      names,
      html,
    };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('volleyball auto-detect from event.sport', async () => {
  const r = await run('volleyball', {});
  assert.equal(r.lb.pathname, '/api/widgets/leaderboard/athletes');
  const p = r.lb.searchParams;
  assert.equal(p.get('scopeEventId'), 'ev1');
  assert.equal(p.get('scopeType'), 'TOURNAMENT');
  assert.equal(p.get('sport'), 'volleyball');
  assert.equal(p.get('facet'), 'volleyball');
  assert.equal(p.get('sort'), 'pts');
  assert.equal(p.get('limit'), '50');
  assert.equal(p.get('minGames'), '1');
  assert.deepEqual(r.headers, HEADERS_VB);
  assert.match(r.html, />GP<\/th>/);
  assert.ok(r.subtitle.includes('Volleyball'), r.subtitle);
  assert.deepEqual(r.names, ['Player9', 'Player5', 'Player3']);
});

test('volleyball has no facet tabs', async () => {
  const r = await run('volleyball', {});
  assert.equal(r.shell.includes('data-facet'), false);
  assert.match(r.shell, /data-mode="teams"/);
});

test('volleyball teams mode', async () => {
  const r = await run('volleyball', { mode: 'teams' });
  assert.equal(r.lb.pathname, '/api/widgets/leaderboard/teams');
  assert.equal(r.lb.searchParams.get('sport'), 'volleyball');
  assert.equal(r.lb.searchParams.get('facet'), 'volleyball');
  assert.equal(r.lb.searchParams.get('sort'), 'pts');
  assert.deepEqual(r.headers, HEADERS_VB);
  assert.deepEqual(r.names, ['Team9', 'Team5', 'Team3']);
});

test('explicit facet volleyball without sport', async () => {
  const r = await run('basketball', { facet: 'volleyball' });
  assert.equal(r.lb.searchParams.get('facet'), 'volleyball');
  assert.equal(r.lb.searchParams.get('sort'), 'pts');
  assert.deepEqual(r.headers, HEADERS_VB);
  assert.ok(r.subtitle.includes('Volleyball'));
});

test('explicit sort / sport override defaults', async () => {
  const r = await run('volleyball', { sort: 'k', sport: 'volleyball' });
  assert.equal(r.lb.searchParams.get('sort'), 'k');
  assert.equal(r.lb.searchParams.get('sport'), 'volleyball');
  const r2 = await run('volleyball', { sport: 'soccer' });
  assert.equal(r2.lb.searchParams.get('sport'), 'soccer');
  assert.equal(r2.lb.searchParams.get('facet'), 'soccer');
});

const PARITY = [
  ['basketball', 'basketball', 'pts', ['PTS', 'REB', 'AST', 'STL', 'BLK', '3PM', 'TO'], 'Basketball'],
  ['baseball', 'batting', 'h', ['AVG', 'H', 'HR', 'RBI', 'BB', 'SO', 'OPS'], 'Batting'],
  ['softball', 'batting', 'h', ['AVG', 'H', 'HR', 'RBI', 'BB', 'SO', 'OPS'], 'Batting'],
  ['soccer', 'soccer', 'g', ['G', 'A', 'SH', 'SOT', 'SH%', 'YC', 'RC'], 'Soccer'],
  ['curling', 'basketball', 'pts', ['PTS', 'REB', 'AST', 'STL', 'BLK', '3PM', 'TO'], 'Basketball'],
];
for (const [sport, facet, sort, headers, label] of PARITY) {
  test(`parity: ${sport}`, async () => {
    const r = await run(sport, {});
    assert.equal(r.lb.searchParams.get('facet'), facet);
    assert.equal(r.lb.searchParams.get('sort'), sort);
    assert.deepEqual(r.headers, headers);
    assert.ok(r.subtitle.endsWith(label), r.subtitle);
  });
}
