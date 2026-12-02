import { describe, it, expect } from 'vitest';
import { classifyAura, AURA_WINDOW_MS } from '../src/aura-state.js';

const NOW = Date.parse('2026-06-17T12:00:00Z');
const ago = (ms) => new Date(NOW - ms).toISOString();
const HOUR = 3600_000;
const ev = (o = {}) => ({ occurredAt: ago(HOUR), severity: 0.1, confidence: 'reported', ...o });
const many = (n, o) => Array.from({ length: n }, () => ev(o));

describe('classifyAura: calm', () => {
  it('no events is calm', () => expect(classifyAura([], NOW)).toBe('calm'));
  it('non-array input is calm', () => expect(classifyAura(undefined, NOW)).toBe('calm'));
  it('7 low-severity events stay calm', () => expect(classifyAura(many(7), NOW)).toBe('calm'));
  it('severity 0.44 stays calm', () => expect(classifyAura([ev({ severity: 0.44 })], NOW)).toBe('calm'));
  it('ignores null entries', () => expect(classifyAura([null, ev()], NOW)).toBe('calm'));
});

describe('classifyAura: active', () => {
  it('8 events in 24h is active', () => expect(classifyAura(many(8), NOW)).toBe('active'));
  it('severity 0.45 is active', () => expect(classifyAura([ev({ severity: 0.45 })], NOW)).toBe('active'));
  it('unconfirmed severity 0.9 is active, not alert', () =>
    expect(classifyAura([ev({ severity: 0.9, confidence: 'reported' })], NOW)).toBe('active'));
  it('confirmed severity 0.69 is active', () =>
    expect(classifyAura([ev({ severity: 0.69, confidence: 'confirmed' })], NOW)).toBe('active'));
});

describe('classifyAura: alert', () => {
  it('confirmed severity 0.7 is alert', () =>
    expect(classifyAura([ev({ severity: 0.7, confidence: 'confirmed' })], NOW)).toBe('alert'));
  it('alert wins over a busy window', () =>
    expect(classifyAura([...many(10), ev({ severity: 0.95, confidence: 'confirmed' })], NOW)).toBe('alert'));
});

describe('classifyAura: 24h window', () => {
  it('event older than 24h is ignored', () =>
    expect(classifyAura([ev({ occurredAt: ago(AURA_WINDOW_MS + 1), severity: 0.9, confidence: 'confirmed' })], NOW)).toBe('calm'));
  it('event just inside 24h counts', () =>
    expect(classifyAura([ev({ occurredAt: ago(AURA_WINDOW_MS), severity: 0.9, confidence: 'confirmed' })], NOW)).toBe('alert'));
  it('future-dated event is ignored', () =>
    expect(classifyAura([ev({ occurredAt: ago(-HOUR), severity: 0.9, confidence: 'confirmed' })], NOW)).toBe('calm'));
  it('undated events count as now', () =>
    expect(classifyAura([{ severity: 0.8, confidence: 'confirmed' }], NOW)).toBe('alert'));
  it('falls back to detectedAt', () =>
    expect(classifyAura([{ detectedAt: ago(HOUR), severity: 0.8, confidence: 'confirmed' }], NOW)).toBe('alert'));
});
