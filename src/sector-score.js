// src/sector-score.js — pure, no I/O, no globals
// The SECTORS composite score. js/sectors.js loads this module for its heatmap.

// Min-max normaliser across a series → 0..1 (constant series → 0).
export function minMaxNormalizer(values) {
  const mn = Math.min(...values), span = Math.max(...values) - mn;
  return v => span > 0 ? (v - mn) / span : 0;
}

// rows: one per sector, { volume, breaking, urgency, urgencyN, ... }.
// Returns copies with `score` (integer 2..99) and `live` added. Each term is
// normalised across the rows given, so a score is relative to the other sectors.
export function compositeScores(rows) {
  const nVol = minMaxNormalizer(rows.map(r => r.volume));
  const nBrk = minMaxNormalizer(rows.map(r => r.breaking));
  const nUrg = minMaxNormalizer(rows.map(r => r.urgency));
  const anyUrg = rows.some(r => r.urgencyN > 0);
  // Weights: signal volume 50%, breaking 25%, urgency 25%. While no sector has
  // an urgency, its weight is split so volume is 70% and breaking 30%.
  const vw = anyUrg ? 0.50 : 0.70;
  const bw = anyUrg ? 0.25 : 0.30;
  const uw = anyUrg ? 0.25 : 0.00;
  return rows.map(r => {
    const composite = vw * nVol(r.volume) + bw * nBrk(r.breaking) + uw * nUrg(r.urgency);
    // Clamp to 2..99 — never a flat 0 (reads as broken) and never 100 (reads as fake).
    const score = Math.max(2, Math.min(99, Math.round(composite * 100)));
    return { ...r, score, live: anyUrg ? 'live' : 'derived' };
  });
}
