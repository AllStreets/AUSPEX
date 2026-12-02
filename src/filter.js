// src/filter.js — pure, no I/O, no globals
export function buildFilterPredicate(f = {}) {
  const { senses, minSeverity = 0, confirmedOnly = false, timeWindowHours } = f;
  // Time window is only applied when explicitly provided; otherwise no time bound.
  const cutoff = timeWindowHours == null ? null : Date.now() - timeWindowHours * 3600_000;
  return (event) => {
    if (senses?.length && !senses.includes(event.sense)) return false;
    if ((event.severity ?? 0) < minSeverity) return false;
    if (confirmedOnly && event.confidence !== 'confirmed') return false;
    if (cutoff != null && new Date(event.occurredAt).getTime() < cutoff) return false;
    return true;
  };
}
export function applyFilter(events, filterState) {
  return events.filter(buildFilterPredicate(filterState));
}
// Single source of truth for the live map key. The browser (js/analyst.js
// buildMapKey) calls this with SNAPSHOT_EVENTS and CITY_DATA, so the key
// cannot drift from what is on the globe.
// Rows: { section }, { icon, polarity }, { special }, { cityType }.
export function deriveMapKeyRows(events = [], cities = [], activeFilters = {}) {
  const rows = [];
  const visible = events.filter(buildFilterPredicate(activeFilters));
  const typeOf = (e) => e.icon || e.type;
  const typesOf = (list) => [...new Set(list.map(typeOf))].filter(Boolean).sort();
  const perils = visible.filter(e => e.polarity !== 'breakthrough');
  const breaks = visible.filter(e => e.polarity === 'breakthrough');
  if (perils.length) {
    rows.push({ section: 'DISASTER EVENTS' });
    typesOf(perils).forEach(t => rows.push({ icon: t, polarity: 'peril' }));
    if (perils.some(e => e.confidence === 'unconfirmed')) rows.push({ special: 'unconfirmed' });
    rows.push({ special: 'severe' });
  }
  if (breaks.length) {
    rows.push({ section: 'BREAKTHROUGHS' });
    typesOf(breaks).forEach(t => rows.push({ icon: t, polarity: 'breakthrough' }));
  }
  if (cities.length) {
    rows.push({ section: 'CITY LAYER' });
    const pop = {};
    cities.forEach(c => { pop[c.icon_type] = (pop[c.icon_type] || 0) + 1; });
    // Most common types lead; ties keep first-seen order.
    Object.keys(pop).sort((a, b) => pop[b] - pop[a]).forEach(t => rows.push({ cityType: t }));
  }
  return rows;
}
