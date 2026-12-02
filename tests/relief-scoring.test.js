import { describe, it, expect } from 'vitest';
import {
  matrixBaseThreat, matrixSeverity, matrixCoverage, matrixGap, scoreNeedsMatrix,
  famineScoreToPhase, classifyFamine, classifyAccess, haversineKm,
} from '../src/relief-signals.js';

describe('needs matrix scoring', () => {
  it('maps threat level to a base multiplier', () => {
    expect(matrixBaseThreat('critical')).toBe(1.0);
    expect(matrixBaseThreat('high')).toBe(0.8);
    expect(matrixBaseThreat('elevated')).toBe(0.55);
    expect(matrixBaseThreat('unknown')).toBe(0.4);
    expect(matrixBaseThreat(undefined, false)).toBe(0.3);
  });
  it('caps each severity component and the total', () => {
    expect(matrixSeverity(0, 0, 0)).toBe(0);
    expect(matrixSeverity(2, 0, 0)).toBe(18);
    expect(matrixSeverity(99, 0, 0)).toBe(54);
    expect(matrixSeverity(0, 99, 0)).toBe(30);
    expect(matrixSeverity(0, 0, 1)).toBe(26);
    expect(matrixSeverity(99, 99, 1)).toBe(100);
  });
  it('coverage is zero without severity and grows with response language', () => {
    expect(matrixCoverage(5, 0)).toBe(0);
    expect(matrixCoverage(0, 10)).toBe(8);
    expect(matrixCoverage(2, 10)).toBe(52);
    expect(matrixCoverage(10, 10)).toBe(100);
  });
  it('gap is severity not met by coverage', () => {
    expect(matrixGap(80, 0)).toBe(80);
    expect(matrixGap(80, 50)).toBe(40);
    expect(matrixGap(80, 100)).toBe(0);
  });
  it('scores sectors from news, events and region threat', () => {
    const rows = scoreNeedsMatrix({
      news: [
        { title: 'Famine spreads', summary: 'hunger worsens' },
        { title: 'Aid delivered to hunger zone', summary: '' },
      ],
      events: [{ title: 'Flood', type: 'flood', severity: 0.5 }],
      regionRec: { threat_level: 'critical' },
    });
    expect(rows).toHaveLength(6);
    const food = rows.find(r => r.id === 'food');
    expect(food.newsHits).toHaveLength(2);
    // 2*9 + 0 + 26 = 44; coverage 1 hit → 30; gap round(44*0.7)=31
    expect(food.severity).toBe(44);
    expect(food.coverage).toBe(30);
    expect(food.gap).toBe(31);
    // floods lift health and shelter via hazard types
    expect(rows.find(r => r.id === 'health').eventHits).toHaveLength(1);
    expect(rows.find(r => r.id === 'shelter').eventHits).toHaveLength(1);
    expect(rows.find(r => r.id === 'wash').eventHits).toHaveLength(0);
  });
  it('is deterministic and region-less input gets the low base', () => {
    const a = scoreNeedsMatrix({});
    expect(a).toEqual(scoreNeedsMatrix({}));
    expect(a.every(r => r.severity === 8 && r.coverage === 8)).toBe(true);
  });
});

describe('famine classification', () => {
  it('maps score to IPC phase at the thresholds', () => {
    expect(famineScoreToPhase(0)).toBe(1);
    expect(famineScoreToPhase(0.89)).toBe(1);
    expect(famineScoreToPhase(0.9)).toBe(2);
    expect(famineScoreToPhase(1.8)).toBe(3);
    expect(famineScoreToPhase(2.8)).toBe(4);
    expect(famineScoreToPhase(4.0)).toBe(5);
    expect(famineScoreToPhase('x')).toBe(1);
  });
  it('scores conflict countries and regions, sorted by score', () => {
    const out = classifyFamine({
      countries: [{ name: 'Sudan', lat: 15, lng: 30, conflict_active: true }],
      regions: [
        { name: 'Sahel', lat: 14, lng: 0, threat_level: 'high' },
        { name: 'Calm', lat: 0, lng: 0, threat_level: 'low' },
      ],
    });
    expect(out.map(a => a.name)).toEqual(['Sudan', 'Sahel']);
    expect(out[0].phase).toBe(2);
    expect(out[0].drivers).toEqual(['Active conflict']);
    expect(out[1].phase).toBe(2);
  });
  it('attributes drought to a nearby area or creates a new one', () => {
    const out = classifyFamine({
      countries: [{ name: 'Somalia', lat: 5, lng: 46, conflict_active: true }],
      events: [
        { type: 'drought', lat: 5.5, lng: 46.5, severity: 0.5 },
        { type: 'drought', lat: -20, lng: 20, brief: 'Kalahari', severity: 0 },
      ],
    });
    const som = out.find(a => a.name === 'Somalia');
    expect(som.score).toBeCloseTo(1.4 + 2.1);
    expect(som.phase).toBe(4);
    expect(som.drivers).toContain('Drought');
    expect(out.find(a => a.name === 'Kalahari').phase).toBe(2);
  });
  it('adds capped news signals matched on area name', () => {
    const news = Array.from({ length: 9 }, () => ({ title: 'Hunger in Sudan', summary: '' }));
    const out = classifyFamine({
      countries: [{ name: 'Sudan', lat: 15, lng: 30, conflict_active: true }],
      news,
    });
    expect(out[0].score).toBeCloseTo(1.4 + 2.5);
    expect(out[0].phase).toBe(4);
    expect(out[0].drivers).toContain('Food-insecurity news signals');
  });
  it('ignores entries without coordinates and limits to 10', () => {
    const countries = Array.from({ length: 15 }, (_, i) => ({ name: 'C' + i, lat: i, lng: i, conflict_active: true }));
    countries.push({ name: 'NoCoords', conflict_active: true });
    const out = classifyFamine({ countries });
    expect(out).toHaveLength(10);
    expect(out.find(a => a.name === 'NoCoords')).toBeUndefined();
  });
});

describe('access classification', () => {
  it('maps blackout severity, conflict level and active conflict to status', () => {
    const out = classifyAccess({
      anomalies: [
        { region: 'Dark A', lat: 1, lng: 1, severity: 'HIGH', reason: 'no stories' },
        { region: 'Dark B', lat: 2, lng: 2, severity: 'ELEVATED' },
        { region: 'NoLat', severity: 'HIGH' },
      ],
      regions: [
        { name: 'Crit', lat: 3, lng: 3, threat_level: 'critical', description: 'war' },
        { name: 'Hi', lat: 4, lng: 4, threat_level: 'high' },
        { name: 'Lo', lat: 5, lng: 5, threat_level: 'elevated' },
      ],
      countries: [{ name: 'Ctry', lat: 6, lng: 6, conflict_active: true }],
    });
    const by = n => out.find(z => z.name === n);
    expect(by('Dark A').status).toBe('sealed');
    expect(by('Dark A').why).toContain('no stories');
    expect(by('Dark B').status).toBe('constrained');
    expect(by('Dark B').why).toContain('no coverage detected');
    expect(by('Crit').status).toBe('sealed');
    expect(by('Crit').why).toContain('— war');
    expect(by('Hi').status).toBe('constrained');
    expect(by('Lo')).toBeUndefined();
    expect(by('NoLat')).toBeUndefined();
    expect(by('Ctry').status).toBe('constrained');
  });
  it('lists sealed zones first', () => {
    const out = classifyAccess({
      anomalies: [{ region: 'B', lat: 1, lng: 1, severity: 'ELEVATED' }],
      regions: [{ name: 'A', lat: 2, lng: 2, threat_level: 'critical' }],
    });
    expect(out.map(z => z.status)).toEqual(['sealed', 'constrained']);
  });
  it('dedupes by name (first source wins) and caps at 14', () => {
    const dup = classifyAccess({
      anomalies: [{ region: 'X', lat: 1, lng: 1, severity: 'ELEVATED' }],
      regions: [{ name: 'X', lat: 1, lng: 1, threat_level: 'critical' }],
      countries: [{ name: 'X', lat: 1, lng: 1, conflict_active: true }],
    });
    expect(dup).toHaveLength(1);
    expect(dup[0].status).toBe('constrained');
    const many = classifyAccess({
      countries: Array.from({ length: 20 }, (_, i) => ({ name: 'C' + i, lat: i, lng: i, conflict_active: true })),
    });
    expect(many).toHaveLength(14);
  });
});

describe('haversineKm', () => {
  it('is zero for identical points and ~111 km per degree of latitude', () => {
    expect(haversineKm(10, 10, 10, 10)).toBe(0);
    expect(haversineKm(0, 0, 1, 0)).toBeGreaterThan(110);
    expect(haversineKm(0, 0, 1, 0)).toBeLessThan(112);
  });
});
