import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

// relief.js is a browser script. Load the shipped file into a sandbox with a
// stub DOM and the globals config.js/data.js would provide, so these tests run
// the same code the page does.
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const script = new vm.Script(read('../js/relief.js'), { filename: 'js/relief.js' });

// Tool id (as wired in index.html) → render function and the title it draws.
const TOOLS = {
  sitrep:       ['reliefSituationReport', 'Situation Report'],
  council:      ['reliefResponseCouncil', 'Response Council'],
  matrix:       ['reliefNeedsMatrix',     'Needs &amp; Gaps Matrix'],
  displacement: ['reliefDisplacement',    'Displacement Tracker'],
  famine:       ['reliefFamine',          'Famine &amp; Food-Security Watch'],
  access:       ['reliefAccess',          'Access &amp; Blackout'],
  recovery:     ['reliefRecovery',        'Recovery Timeline'],
  goodnews:     ['reliefGoodNews',        'Good News'],
  health:       ['reliefHealth',          'Health &amp; Outbreak Watch'],
  protection:   ['reliefProtection',      'Civilian Protection'],
};
const IDS = Object.keys(TOOLS);

// Each globe-drawing tool and the layer it owns.
const LAYERS = {
  displacement: 'reliefArcs',
  famine:       'reliefFamineMarkers',
  access:       'reliefAccessMarkers',
  health:       'reliefHealthMarkers',
};

function fakeElement(dataset = {}) {
  const classes = new Set();
  return {
    dataset, style: {}, textContent: '', innerHTML: '',
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
    querySelector: () => null,
    insertAdjacentElement() {},
  };
}

function loadBoard() {
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, fakeElement());
    return elements.get(id);
  };
  const buttons = IDS.map(tool => fakeElement({ tool }));
  const ctx = vm.createContext({
    window: {},
    document: {
      getElementById: el,
      querySelector: () => null,
      querySelectorAll: sel => (sel === '.rl-tool' ? buttons : []),
    },
    reliefAssets: [], _reliefGeoMap: {},
    reliefArcs: [], reliefFamineMarkers: [], reliefAccessMarkers: [], reliefHealthMarkers: [],
    NEWS: [], SNAPSHOT_EVENTS: [], REGION_DATA: [], COUNTRY_DATA: [],
    aiEnabled: () => false,
    callOpenAI: async () => { throw new Error('no model in tests'); },
    refreshArcs: vi.fn(),
    updateAllGlobeElements: vi.fn(),
  });
  script.runInContext(ctx);
  return { ctx, el, buttons };
}

// Replace every render function so a test sees only which one was dispatched.
function spyOnRenderers(ctx) {
  return Object.fromEntries(IDS.map(id => {
    const spy = vi.fn();
    ctx[TOOLS[id][0]] = spy;
    return [id, spy];
  }));
}

// Enough live data for all four globe layers to draw something.
function seedCrisis(ctx) {
  ctx.COUNTRY_DATA = [
    { name: 'Sudan', lat: 15.5, lng: 32.5, conflict_active: true },
    { name: 'Chad', lat: 12.1, lng: 15.0 },
    { name: 'Egypt', lat: 30.0, lng: 31.2 },
  ];
  ctx.NEWS = [{ id: 1, title: 'Cholera outbreak in Sudan', region: 'Sudan', lat: 15.5, lng: 32.5 }];
}

const SUDAN = { name: 'Sudan', iso2: 'SD', lat: 15.5, lng: 32.5 };
const CHAD = { name: 'Chad', iso2: 'TD', lat: 12.1, lng: 15.0 };

let ctx, el, buttons;
beforeEach(() => { ({ ctx, el, buttons } = loadBoard()); });

describe('reliefSelectTool dispatch', () => {
  it('covers exactly the tool buttons in index.html', () => {
    const wired = [...read('../index.html').matchAll(/reliefSelectTool\('([a-z]+)'\)/g)].map(m => m[1]);
    expect([...new Set(wired)].sort()).toEqual([...IDS].sort());
  });

  it.each(IDS)('%s calls its own render function and no other', id => {
    const spies = spyOnRenderers(ctx);
    ctx.reliefSelectTool(id);
    for (const other of IDS) expect(spies[other]).toHaveBeenCalledTimes(other === id ? 1 : 0);
    expect(buttons.filter(b => b.classList.contains('on')).map(b => b.dataset.tool)).toEqual([id]);
  });

  it.each(IDS)('%s draws its own panel', async id => {
    await ctx.reliefSelectTool(id);
    expect(el('rl-work-scroll').innerHTML).toContain(`<span class="rl-tool-title">${TOOLS[id][1]}</span>`);
  });

  it('ignores an unknown tool id', () => {
    const spies = spyOnRenderers(ctx);
    ctx.reliefSelectTool('nope');
    for (const id of IDS) expect(spies[id]).not.toHaveBeenCalled();
  });
});

describe('globe layers on tool switch', () => {
  beforeEach(() => seedCrisis(ctx));

  it.each(Object.entries(LAYERS))('leaving %s clears %s and refreshes the globe', async (tool, layer) => {
    await ctx.reliefSelectTool(tool);
    expect(ctx[layer].length).toBeGreaterThan(0);
    ctx.refreshArcs.mockClear();
    ctx.updateAllGlobeElements.mockClear();

    await ctx.reliefSelectTool('goodnews');   // draws nothing on the globe

    expect(ctx[layer]).toEqual([]);
    expect(ctx.refreshArcs).toHaveBeenCalled();
    expect(ctx.updateAllGlobeElements).toHaveBeenCalled();
  });

  it('switching tools goes through reliefClearGlobe; re-selecting the same one does not', () => {
    spyOnRenderers(ctx);
    const clear = vi.fn();
    ctx.reliefClearGlobe = clear;
    ctx.reliefSelectTool('famine');
    ctx.reliefSelectTool('famine');
    expect(clear).toHaveBeenCalledTimes(1);
    ctx.reliefSelectTool('access');
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('closing the board clears every layer', () => {
    for (const layer of Object.values(LAYERS)) ctx[layer] = [{}];
    ctx.closeRelief();
    for (const layer of Object.values(LAYERS)) expect(ctx[layer]).toEqual([]);
  });
});

describe('pin and unpin focus', () => {
  const focusName = () => el('rl-focus-name').textContent;

  it('pins a place as the focus, and pinning it again returns to global', () => {
    ctx.pinToRelief('country', SUDAN);
    expect(focusName()).toBe('SUDAN');
    expect(ctx.reliefIsGeoPinned('country', SUDAN)).toBe(true);

    ctx.pinToRelief('country', SUDAN);
    expect(focusName()).toBe('GLOBAL');
    expect(ctx.reliefIsGeoPinned('country', SUDAN)).toBe(false);
    expect(ctx._reliefGeoMap).toEqual({});
  });

  it('pins and unpins a story', () => {
    const story = { id: 7, title: 'Flooding', region: 'Bangladesh', lat: 23.7, lng: 90.4 };
    ctx.pinStoryToRelief(story);
    expect(ctx.reliefResolveFocus()).toMatchObject({ kind: 'story', name: 'Bangladesh', lat: 23.7 });
    ctx.pinStoryToRelief(story);
    expect(ctx.reliefIsStoryPinned(story)).toBe(false);
    expect(ctx.reliefResolveFocus().kind).toBe('global');
  });

  it('focuses the latest pin and falls back to the earlier one on removal', () => {
    ctx.pinToRelief('country', SUDAN);
    ctx.pinToRelief('country', CHAD);
    expect(focusName()).toBe('CHAD');
    ctx.reliefRemoveFocus(ctx.reliefAssets[1]);
    expect(focusName()).toBe('SUDAN');
  });

  it('clearing the focus empties the pool and the globe layers', () => {
    ctx.pinToRelief('country', SUDAN);
    ctx.reliefArcs = [{}];
    ctx.reliefClearFocus();
    expect(ctx.reliefAssets).toEqual([]);
    expect(ctx.reliefArcs).toEqual([]);
    expect(focusName()).toBe('GLOBAL');
  });

  it('unpinning with the board open clears the old layer before redrawing the same tool', () => {
    const spies = spyOnRenderers(ctx);
    ctx.pinToRelief('country', SUDAN);
    ctx.openRelief();
    ctx.reliefSelectTool('famine');
    ctx.reliefFamineMarkers = [{ lat: 15.5, lng: 32.5 }];
    let markersAtRedraw;
    spies.famine.mockImplementation(() => { markersAtRedraw = ctx.reliefFamineMarkers.length; });

    ctx.pinToRelief('country', SUDAN);

    expect(spies.famine).toHaveBeenCalledTimes(2);
    expect(markersAtRedraw).toBe(0);
  });
});

describe('_reliefStoryRelevance', () => {
  const focus = { name: 'Sudan', region: 'Sudan', lat: 15.5, lng: 32.5 };
  const score = (story, tokens = ['sudan'], hasCoords = true) =>
    ctx._reliefStoryRelevance(story, focus, tokens, hasCoords, 1400);
  const here = { lat: 15.5, lng: 32.5 };

  it('scores an unrelated story 0 even when it is new and breaking', () => {
    expect(score({ title: 'Markets rally', lat: 51.5, lng: -0.1, _pub: Date.now(), brk: true })).toBe(0);
  });

  it('adds 3 per focus token found in the title, summary or region', () => {
    expect(score({ title: 'Sudan talks' })).toBe(3);
    expect(score({ summary: 'Sudan' })).toBe(3);
    expect(score({ region: 'Sudan' })).toBe(3);
    expect(score({ title: 'Sudan and Darfur' }, ['sudan', 'darfur'])).toBe(6);
  });

  it('adds up to 4 for proximity, falling to nothing at the radius', () => {
    expect(score({ title: 'Flood', ...here })).toBeCloseTo(4);
    const near = score({ title: 'Flood', lat: 20.5, lng: 32.5 });   // about 556 km north
    expect(near).toBeGreaterThan(2);
    expect(near).toBeLessThan(3);
    expect(score({ title: 'Flood', lat: 30.0, lng: 32.5 })).toBe(0); // about 1600 km north
  });

  it('ignores proximity when the focus has no coordinates', () => {
    expect(score({ title: 'Flood', ...here }, ['sudan'], false)).toBe(0);
  });

  it('boosts a relevant story for recency and breaking', () => {
    const hoursAgo = h => Date.now() - h * 3600000;
    expect(score({ title: 'Sudan', _pub: hoursAgo(0) })).toBeCloseTo(4.5, 3);
    expect(score({ title: 'Sudan', _pub: hoursAgo(36) })).toBeCloseTo(3.75, 3);
    expect(score({ title: 'Sudan', _pub: hoursAgo(100) })).toBe(3);
    expect(score({ title: 'Sudan', brk: true })).toBe(3.5);
  });
});

describe('reliefBuildContext', () => {
  it('ranks relevant news first and counts only that as focus-relevant', async () => {
    ctx.NEWS = [
      { id: 1, title: 'Markets rally', _pub: Date.now() },
      { id: 2, title: 'Aid talks on Sudan' },
      { id: 3, title: 'Sudan flood', lat: 15.5, lng: 32.5 },
    ];
    const out = await ctx.reliefBuildContext({ kind: 'country', name: 'Sudan', region: 'Sudan', lat: 15.5, lng: 32.5 });
    expect(out.news.map(s => s.id)).toEqual([3, 2, 1]);
    expect(out.focusRelevantCount).toBe(2);
  });
});
