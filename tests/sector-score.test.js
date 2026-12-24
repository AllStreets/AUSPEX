import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import * as scoreMod from '../src/sector-score.js';

const { minMaxNormalizer, compositeScores } = scoreMod;
const row = (volume, breaking, urgency = 0, urgencyN = 0) => ({ volume, breaking, urgency, urgencyN });
const scores = rows => compositeScores(rows).map(r => r.score);

describe('minMaxNormalizer', () => {
  it('maps the minimum to 0, the maximum to 1 and the rest in proportion', () => {
    const n = minMaxNormalizer([10, 20, 50]);
    expect([n(10), n(20), n(50)]).toEqual([0, 0.25, 1]);
  });

  it('maps a constant series to 0', () => {
    expect(minMaxNormalizer([7, 7, 7])(7)).toBe(0);
  });
});

describe('composite with AI urgency', () => {
  // Each row after the first leads on exactly one term, so its score is that weight.
  const rows = [row(0, 0, 1, 1), row(10, 0, 1, 1), row(0, 4, 1, 1), row(0, 0, 9, 1)];

  it('weighs volume 50, breaking 25, urgency 25', () => {
    expect(scores(rows)).toEqual([2, 50, 25, 25]);
    expect(compositeScores(rows).every(r => r.live === 'live')).toBe(true);
  });

  it('switches the weights on when only one sector has an urgency', () => {
    expect(scores([row(10, 0), row(0, 0, 8, 3)])).toEqual([50, 25]);
  });
});

describe('composite without AI urgency', () => {
  it('weighs volume 70, breaking 30', () => {
    const out = compositeScores([row(0, 0), row(10, 0), row(0, 4)]);
    expect(out.map(r => r.score)).toEqual([2, 70, 30]);
    expect(out.every(r => r.live === 'derived')).toBe(true);
  });

  it('ignores an urgency value that no signal backs', () => {
    expect(scores([row(0, 0, 9, 0), row(10, 0)])).toEqual([2, 70]);
  });
});

describe('composite clamp', () => {
  it('keeps the top sector at 99 and the bottom at 2', () => {
    expect(scores([row(10, 4, 9, 5), row(0, 0, 1, 5)])).toEqual([99, 2]);
    expect(scores([row(10, 4), row(0, 0)])).toEqual([99, 2]);
  });

  it('scores an empty or identical feed at 2, not 0', () => {
    expect(scores([row(0, 0), row(0, 0)])).toEqual([2, 2]);
  });

  it('stays an integer within 2..99 across mixed inputs', () => {
    for (let i = 0; i < 200; i++) {
      const rows = Array.from({ length: 8 }, (_, j) =>
        row((i * 7 + j * 13) % 41, (i + j * 5) % 11, (i * 3 + j) % 10, (i + j) % 3));
      for (const s of scores(rows)) {
        expect(Number.isInteger(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(2);
        expect(s).toBeLessThanOrEqual(99);
      }
    }
  });
});

// The shipped browser script, loaded into a sandbox with a stub page.
function loadSectors(globals = {}) {
  const ctx = vm.createContext({ window: {}, console, ...globals });
  vm.runInContext(fs.readFileSync(new URL('../js/sectors.js', import.meta.url), 'utf8'), ctx);
  return ctx;
}
// The sandbox cannot run import(), so hand it the module the page would load.
function useScoreModule(ctx) {
  ctx.mod = scoreMod;
  vm.runInContext('_scScoreMod = mod', ctx);
}
const oilStory = { id: 1, title: 'Oil tariff shock', time: '1h', brk: true, src: 'Wire' };

describe('shipped heatmap', () => {
  it('shows a dash, not a made-up number, before the scoring module loads', () => {
    const html = loadSectors({ NEWS: [oilStory] }).svgHeatmap();
    expect(html.match(/<div class="sc-heat-tval">—<\/div>/g)).toHaveLength(8);
    expect(html).not.toMatch(/null|undefined|NaN/);
  });

  it('shows the module scores once it has loaded', () => {
    const ctx = loadSectors({ NEWS: [oilStory] });
    useScoreModule(ctx);
    const rows = ctx.scSectorMetrics();
    expect(rows).toHaveLength(8);
    expect(rows.find(r => r.id === 'trade').score).toBe(99);
    expect(ctx.svgHeatmap()).toContain('<div class="sc-heat-tval">99</div>');
  });
});

describe('per-signal urgency (1-10)', () => {
  // Runs the shipped signal list for one sector and returns what it renders.
  async function render({ ai, reply }) {
    const el = { innerHTML: '' };
    const ctx = loadSectors({
      NEWS: [oilStory, { id: 2, title: 'Wheat export update', time: '2h', src: 'Wire' }],
      document: { getElementById: id => id === 'signals-trade' ? el : null },
      aiEnabled: () => ai,
      callOpenAI: async () => reply,
    });
    await vm.runInContext("loadSectorSignals(SECTOR_CONFIG.find(c => c.id === 'trade'))", ctx);
    return {
      shown: [...el.innerHTML.matchAll(/(\d+)\/10/g)].map(m => +m[1]),
      feeding: Array.from(vm.runInContext('_scUrgencyBySector.trade', ctx)),
    };
  }

  // The wheat story matches more trade keywords, so it is listed first.
  it('without AI scores breaking signals 8 and others 5', async () => {
    expect(await render({ ai: false })).toEqual({ shown: [5, 8], feeding: [5, 8] });
  });

  it('with AI shows its scores, highest first, and feeds them to the composite', async () => {
    const reply = '[{"i":0,"score":3},{"i":1,"score":9}]';
    expect(await render({ ai: true, reply })).toEqual({ shown: [9, 3], feeding: [3, 9] });
  });

  it('keeps the 8 / 5 scores when the AI reply is unreadable', async () => {
    expect(await render({ ai: true, reply: 'no scores today' })).toEqual({ shown: [5, 8], feeding: [5, 8] });
  });
});
