import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

// sectors.js is a browser script; load it into a sandbox with a stub window.
const ctx = vm.createContext({ window: {}, console });
vm.runInContext(fs.readFileSync(new URL('../js/sectors.js', import.meta.url), 'utf8'), ctx);

describe('sectors estimate flag', () => {
  it('synthSpark no longer fabricates a series', () => {
    expect(ctx.synthSpark(100)).toBeNull();
  });

  it('kpiVal sets est for fallback values and carries no fake spark', () => {
    const k = ctx.kpiVal('$72.40', '+0.6%', 'up', ctx.synthSpark(72.4), true);
    expect(k.est).toBe(true);
    expect(k.spark).toBeNull();
  });

  it('sanitize strips sparks from est KPIs but keeps real ones', () => {
    const out = ctx.scSanitizeData({
      kpis: [
        { value: '1', est: true, spark: [1, 2, 3] },
        { value: '2', est: false, spark: [1, 2, 3] },
      ],
      charts: {},
    });
    expect(out.kpis[0].spark).toBeNull();
    expect(out.kpis[1].spark).toEqual([1, 2, 3]);
  });

  it('sanitize drops a trend with no real series and keeps a real one', () => {
    expect(ctx.scSanitizeData({ kpis: [], charts: { trend: { series: null, est: true } } }).charts.trend).toBeUndefined();
    expect(ctx.scSanitizeData({ kpis: [], charts: { trend: { series: [1, NaN, 3], est: true } } }).charts.trend).toBeUndefined();
    const kept = ctx.scSanitizeData({ kpis: [], charts: { trend: { series: [1, 2, 3], est: false } } });
    expect(kept.charts.trend.series).toEqual([1, 2, 3]);
  });
});
