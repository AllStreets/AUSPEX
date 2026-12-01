// src/aura-state.js — pure, no I/O, no globals
// Canonical aura classification. js/aura.js mirrors this (it is a classic
// script and cannot import). IF YOU EDIT THIS, EDIT js/aura.js TO MATCH.
export const AURA_WINDOW_MS = 24 * 60 * 60 * 1000; // last 24h
export const ALERT_SEVERITY = 0.7;
export const ACTIVE_SEVERITY = 0.45;
export const ACTIVE_EVENT_COUNT = 8;

// Parse an event timestamp; fall back to `now` so undated events still count.
export function auraEventTime(ev, now = Date.now()) {
  const t = ev && (ev.occurredAt || ev.detectedAt || ev.time);
  const ms = t ? Date.parse(t) : NaN;
  return Number.isFinite(ms) ? ms : now;
}

// events -> 'calm' | 'active' | 'alert'
export function classifyAura(events, now = Date.now()) {
  if (!Array.isArray(events) || !events.length) return 'calm';
  let inWindow = 0;
  let maxSev = 0;
  let alert = false;
  for (const ev of events) {
    if (!ev) continue;
    const age = now - auraEventTime(ev, now);
    if (age < 0 || age > AURA_WINDOW_MS) continue;
    inWindow++;
    const sev = Number(ev.severity) || 0;
    if (sev > maxSev) maxSev = sev;
    if (sev >= ALERT_SEVERITY && ev.confidence === 'confirmed') alert = true;
  }
  if (alert) return 'alert';
  if (inWindow >= ACTIVE_EVENT_COUNT || maxSev >= ACTIVE_SEVERITY) return 'active';
  return 'calm';
}
