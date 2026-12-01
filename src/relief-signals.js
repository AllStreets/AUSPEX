// src/relief-signals.js — pure, no I/O, no globals.
// Canonical signal-classification helpers for the RELIEF board's data tools
// (Tool 3 Needs & Gaps Matrix, Tool 5 Famine Watch, Tool 6 Access & Blackout,
// Tool 9 Health & Outbreak Watch, Tool 10 Civilian Protection). The browser
// bundle (js/relief.js) mirrors these thresholds inline; this module is the
// tested source of truth so the scoring stays honest and deterministic.

// Health & Outbreak Watch — map a composite signal score to a 1-4 phase.
//   1 WATCH · 2 CONCERN · 3 OUTBREAK · 4 EMERGENCY
export function healthScoreToPhase(score) {
  const s = Number(score) || 0;
  if (s >= 3.2) return 4;
  if (s >= 2.0) return 3;
  if (s >= 1.0) return 2;
  return 1;
}

export const HEALTH_PHASE_LABEL = { 1: 'WATCH', 2: 'CONCERN', 3: 'OUTBREAK', 4: 'EMERGENCY' };

// Health keywords (disease / health-emergency signals) and acute lifters.
export const HEALTH_KEYWORDS = [
  'outbreak', 'epidemic', 'pandemic', 'cholera', 'measles', 'ebola', 'marburg',
  'dengue', 'malaria', 'polio', 'mpox', 'monkeypox', 'diphtheria', 'typhoid',
  'meningitis', 'yellow fever', 'lassa', 'avian flu', 'bird flu', 'h5n1',
  'contaminated water', 'waterborne', 'disease', 'infection', 'virus', 'cases surge',
  'malnutrition', 'malnourish', 'famine deaths', 'hospital overwhelmed', 'vaccine shortage',
];
export const HEALTH_ACUTE = ['deaths', 'dead', 'killed', 'surge', 'spreading', 'overwhelmed', 'declared', 'emergency', 'thousands', 'children'];

// Does a text contain any health-emergency signal?
export function hasHealthSignal(text) {
  const t = String(text || '').toLowerCase();
  return HEALTH_KEYWORDS.some(k => t.includes(k));
}

// Score one story's health contribution (deterministic; matches js/relief.js).
export function healthStoryPoints(text, breaking = false) {
  const t = String(text || '').toLowerCase();
  if (!HEALTH_KEYWORDS.some(k => t.includes(k))) return 0;
  let pts = 1.0;
  if (HEALTH_ACUTE.some(k => t.includes(k))) pts += 0.8;
  if (breaking) pts += 0.4;
  return pts;
}

// A region string is a usable PLACE label only if it does not look like a source
// domain / URL. Some archived stories carry the publisher domain in the region
// field (e.g. "Abcnews.com") — surfacing a website as an affected area is a data
// mismatch, so the Health & Outbreak tool rejects those. (js/relief.js mirrors
// this as _rlValidPlace.)
export function isPlaceName(name) {
  const n = String(name || '').trim();
  if (n.length < 2) return false;
  if (/\.(com|org|net|co|io|gov|edu|news|tv|info|uk|us)\b/i.test(n)) return false;
  if (/https?:|www\.|@|\//.test(n)) return false;
  return true;
}

// Civilian Protection — the canonical concern taxonomy and its keywords.
// Keywords are deliberately specific to humanitarian protection: bare words like
// "blockade" (matches a naval blockade), "disappear" ("jobs disappear"), "fled"
// or "refugee" (matches sports/business copy) caused false positives in live
// testing, so each entry requires a civilian-harm phrasing.
export const PROTECTION_SIGNALS = [
  { id: 'casualties',   label: 'Civilian casualties',           kw: ['civilian casualt', 'civilians killed', 'civilian deaths', 'civilians dead', 'killed civilians', 'civilian toll'] },
  { id: 'health_ed',    label: 'Attacks on hospitals/schools',  kw: ['hospital hit', 'attack on hospital', 'hospital struck', 'hospital bombed', 'school hit', 'attack on school', 'school struck', 'clinic struck', 'medical facility hit', 'attack on medical'] },
  { id: 'siege',        label: 'Siege / blockade of aid',       kw: ['under siege', 'besieged', 'aid blocked', 'aid denied', 'aid convoy blocked', 'humanitarian blockade', 'starvation as a weapon', 'blockade of aid', 'denied humanitarian access'] },
  { id: 'displacement', label: 'Forced displacement',           kw: ['forcibly displaced', 'forced displacement', 'mass displacement', 'forced to flee', 'expelled from their', 'ethnic cleansing', 'driven from their homes'] },
  { id: 'detention',    label: 'Detention / disappearance',     kw: ['arbitrary detention', 'arbitrarily detained', 'mass detention', 'forced disappearance', 'forcibly disappeared', 'enforced disappearance', 'abducted civilians', 'hostages held', 'taken hostage'] },
  { id: 'rights',       label: 'Human-rights violations',       kw: ['human rights violation', 'human rights abuse', 'war crime', 'atrocit', 'torture', 'extrajudicial', 'crimes against humanity', 'genocide', 'summary execution'] },
  { id: 'gbv_child',    label: 'GBV / child protection',        kw: ['gender-based violence', 'sexual violence', 'rape as a weapon', 'child soldier', 'children recruited', 'human trafficking', 'child abduction'] },
];

// ─── Tool 03 — Needs & Gaps Matrix scoring ───────────────────────────────────
export const MATRIX_SECTORS = [
  { id: 'food',       label: 'Food',        kw: ['food', 'famine', 'hunger', 'starv', 'crop', 'harvest', 'nutrition', 'malnutrition'] },
  { id: 'wash',       label: 'Water/WASH',  kw: ['water', 'wash', 'sanitation', 'cholera', 'hygiene', 'drought', 'well', 'sewage'] },
  { id: 'shelter',    label: 'Shelter',     kw: ['shelter', 'displaced', 'refugee', 'camp', 'homeless', 'tent', 'housing', 'idp'] },
  { id: 'health',     label: 'Health',      kw: ['health', 'hospital', 'medical', 'disease', 'outbreak', 'wounded', 'injur', 'clinic', 'epidemic'] },
  { id: 'protection', label: 'Protection',  kw: ['protection', 'civilian', 'children', 'violence', 'abuse', 'detention', 'human rights', 'trafficking', 'gbv'] },
  { id: 'logistics',  label: 'Logistics',   kw: ['access', 'aid', 'corridor', 'convoy', 'blockade', 'siege', 'road', 'airport', 'port', 'supply', 'border'] },
];
export const MATRIX_COVER_WORDS = ['aid', 'relief', 'humanitarian', 'response', 'deliver', 'evacuat', 'rescue', 'corridor', 'assist', 'ngo', 'red cross', 'un '];

// Region threat level → base severity multiplier (no region = 0.3).
export function matrixBaseThreat(threatLevel, hasRegion = true) {
  if (!hasRegion) return 0.3;
  const mul = { critical: 1.0, high: 0.8, elevated: 0.55 };
  return mul[threatLevel] || 0.4;
}

// Does a story's title/summary hit any of the keywords?
export function storyMatches(story, kws) {
  const t = `${story?.title || ''} ${story?.summary || ''}`.toLowerCase();
  return kws.some(k => t.includes(k));
}

// Does a sensed event touch this sector? (keywords, plus hazard types for health/shelter)
export function eventTouchesSector(ev, sec) {
  const t = `${ev?.title || ''} ${ev?.brief || ''} ${ev?.type || ''}`.toLowerCase();
  return sec.kw.some(k => t.includes(k))
    || (sec.id === 'health' && /quake|flood|storm|cyclone/.test(t))
    || (sec.id === 'shelter' && /flood|storm|cyclone|quake|fire/.test(t));
}

// Severity 0-100: news density (≤54) + event severity (≤30) + region threat (≤26).
export function matrixSeverity(newsHitCount, eventSevSum, baseThreat) {
  let s = Math.min(newsHitCount, 6) * 9;
  s += Math.min(eventSevSum * 40, 30);
  s += baseThreat * 26;
  return Math.round(Math.min(100, s));
}

// Coverage 0-100 from response-language hits; 0 when there is no severity.
export function matrixCoverage(coverHitCount, severity) {
  if (severity === 0) return 0;
  return Math.round(Math.min(100, coverHitCount * 22 + 8));
}

// Gap = severity not met by coverage.
export function matrixGap(severity, coverage) {
  return Math.max(0, Math.round(severity * (1 - coverage / 100)));
}

// Score every sector from { news, events, regionRec } (pure).
export function scoreNeedsMatrix({ news = [], events = [], regionRec = null } = {}) {
  const baseThreat = matrixBaseThreat(regionRec && regionRec.threat_level, !!regionRec);
  return MATRIX_SECTORS.map(sec => {
    const newsHits = news.filter(s => storyMatches(s, sec.kw));
    const eventHits = events.filter(e => eventTouchesSector(e, sec));
    const eventSevSum = eventHits.reduce((a, e) => a + (e.severity ?? 0), 0);
    const severity = matrixSeverity(newsHits.length, eventSevSum, baseThreat);
    const coverHits = news.filter(s => storyMatches(s, sec.kw) && storyMatches(s, MATRIX_COVER_WORDS));
    const coverage = matrixCoverage(coverHits.length, severity);
    return { ...sec, severity, coverage, gap: matrixGap(severity, coverage), newsHits, eventHits };
  });
}

// ─── Tool 05 — Famine & Food-Security Watch ──────────────────────────────────
export const FOOD_KEYWORDS = ['famine', 'hunger', 'starv', 'drought', 'crop failure', 'crop fail', 'food crisis', 'food insecurity', 'malnutrition', 'malnourish', 'harvest fail', 'food shortage'];
export const IPC_LABEL = { 1: 'MINIMAL', 2: 'STRESSED', 3: 'CRISIS', 4: 'EMERGENCY', 5: 'FAMINE' };

// Composite score → IPC-style phase 1-5.
export function famineScoreToPhase(score) {
  const s = Number(score) || 0;
  return s >= 4.0 ? 5 : s >= 2.8 ? 4 : s >= 1.8 ? 3 : s >= 0.9 ? 2 : 1;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Classify at-risk areas (pure; inputs are the platform's data arrays).
export function classifyFamine({ regions = [], countries = [], events = [], news = [] } = {}) {
  const areas = [];
  const pushArea = (name, lat, lng, base) => {
    if (typeof lat !== 'number') return null;
    let a = areas.find(x => x.name === name);
    if (!a) { a = { name, lat, lng, score: 0, drivers: new Set() }; areas.push(a); }
    a.score += base;
    return a;
  };

  countries.filter(c => c.conflict_active && typeof c.lat === 'number').forEach(c => {
    pushArea(c.name, c.lat, c.lng, 1.4)?.drivers.add('Active conflict');
  });
  regions.filter(r => (r.threat_level === 'critical' || r.threat_level === 'high') && typeof r.lat === 'number').forEach(r => {
    pushArea(r.name, r.lat, r.lng, 0.9)?.drivers.add('Regional instability');
  });

  events.filter(e => e.type === 'drought' && typeof e.lat === 'number').forEach(e => {
    let near = null, nd = Infinity;
    for (const a of areas) { const d = haversineKm(e.lat, e.lng, a.lat, a.lng); if (d < nd) { nd = d; near = a; } }
    if (near && nd < 900) { near.score += 1.6 + (e.severity ?? 0); near.drivers.add('Drought'); }
    else {
      const nm = e.brief && e.brief.length < 40 ? e.brief : (e.title || 'Drought zone');
      pushArea(nm, e.lat, e.lng, 1.6 + (e.severity ?? 0))?.drivers.add('Drought');
    }
  });

  areas.forEach(a => {
    const toks = a.name.toLowerCase().split(/[\s,\/]+/).filter(w => w.length > 3);
    const hits = news.filter(s => {
      const t = `${s.title || ''} ${s.summary || ''} ${s.region || ''}`.toLowerCase();
      return FOOD_KEYWORDS.some(k => t.includes(k)) && toks.some(tk => t.includes(tk));
    });
    a.newsHits = hits;
    if (hits.length) { a.score += Math.min(hits.length, 5) * 0.5; a.drivers.add('Food-insecurity news signals'); }
  });

  areas.forEach(a => { a.phase = famineScoreToPhase(a.score); a.drivers = [...a.drivers]; });

  return areas
    .filter(a => a.phase >= 2)
    .sort((a, b) => b.score - a.score || b.phase - a.phase)
    .slice(0, 10);
}

// ─── Tool 06 — Access & Blackout ─────────────────────────────────────────────
// Zones are 'sealed' | 'constrained'; sealed first, max 14.
export function classifyAccess({ anomalies = [], regions = [], countries = [] } = {}) {
  const zones = [];
  const seen = new Set();

  anomalies.forEach(a => {
    if (typeof a.lat !== 'number') return;
    const status = a.severity === 'HIGH' ? 'sealed' : 'constrained';
    const name = a.region || 'Unknown zone';
    if (seen.has(name)) return; seen.add(name);
    zones.push({ name, lat: a.lat, lng: a.lng, status, why: `Information blackout — ${a.reason || 'no coverage detected'}. Aid access cannot be confirmed.` });
  });

  regions.filter(r => (r.threat_level === 'critical' || r.threat_level === 'high') && typeof r.lat === 'number').forEach(r => {
    if (seen.has(r.name)) return; seen.add(r.name);
    const status = r.threat_level === 'critical' ? 'sealed' : 'constrained';
    zones.push({ name: r.name, lat: r.lat, lng: r.lng, status, why: `${r.threat_level === 'critical' ? 'Critical' : 'High'} conflict zone${r.description ? ' — ' + r.description : ''}. Movement is contested; access is ${status === 'sealed' ? 'frequently denied' : 'constrained'}.` });
  });

  countries.filter(c => c.conflict_active && typeof c.lat === 'number').forEach(c => {
    if (seen.has(c.name)) return; seen.add(c.name);
    zones.push({ name: c.name, lat: c.lat, lng: c.lng, status: 'constrained', why: 'Active armed conflict — humanitarian access negotiated and intermittent across front lines.' });
  });

  const rank = { sealed: 0, constrained: 1, open: 2 };
  return zones.sort((a, b) => rank[a.status] - rank[b.status]).slice(0, 14);
}

// Classify a story's text into the protection-concern ids it matches.
export function classifyProtection(text) {
  const t = String(text || '').toLowerCase();
  return PROTECTION_SIGNALS.filter(sig => sig.kw.some(k => t.includes(k))).map(sig => sig.id);
}
