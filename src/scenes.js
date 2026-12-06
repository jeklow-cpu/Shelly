// Scener: antingen definierade som villkor på enheternas status (upptäcks automatiskt),
// eller utlösta externt via webhook (t.ex. från en scen i Shelly-appen).

const OPS = {
  equals: (a, b) => a === b,
  not: (a, b) => a !== b,
  gt: (a, b) => typeof a === 'number' && a > b,
  gte: (a, b) => typeof a === 'number' && a >= b,
  lt: (a, b) => typeof a === 'number' && a < b,
  lte: (a, b) => typeof a === 'number' && a <= b,
};

/** Hämtar värdet för ett villkor. key = "switch:0" (fält "on" som standard) eller "sensors". */
function readValue(device, cond) {
  if (!device || !device.online) return undefined;
  if (cond.key === 'online') return device.online;
  if (cond.key === 'sensors') return device.sensors?.[cond.field];
  const ch = device.channels?.find((c) => c.id === cond.key);
  if (!ch) return undefined;
  return ch[cond.field || defaultField(ch.type)];
}

function defaultField(type) {
  if (type === 'cover') return 'position';
  if (type === 'contact') return 'open';
  if (type === 'meter') return 'power';
  return 'on';
}

export function evaluateCondition(devices, cond) {
  const value = readValue(devices[cond.device], cond);
  if (value === undefined) return false;
  const opName = Object.keys(OPS).find((op) => op in cond) || 'equals';
  const expected = opName in cond ? cond[opName] : true;
  return OPS[opName](value, expected);
}

export function evaluateScene(devices, scene) {
  const conds = scene.when || [];
  if (conds.length === 0) return null; // webhook-scen, styrs inte av villkor
  // Om någon enhet i villkoren är offline/okänd vet vi inte läget: behåll tidigare tillstånd.
  if (conds.some((c) => !devices[c.device]?.online || !devices[c.device]?.updated)) return undefined;
  const results = conds.map((c) => evaluateCondition(devices, c));
  return scene.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

export class SceneTracker {
  constructor(scenes = []) {
    this.scenes = scenes;
    this.state = new Map(); // id -> { active, since }
    this.initialized = false;
  }

  /** Utvärderar alla villkors-scener. Returnerar lista med övergångar (inga vid första körningen). */
  update(devices) {
    const transitions = [];
    for (const scene of this.scenes) {
      const active = evaluateScene(devices, scene);
      if (active === null || active === undefined) continue;
      const prev = this.state.get(scene.id);
      if (!prev || prev.active !== active) {
        this.state.set(scene.id, { active, since: new Date().toISOString() });
        if (prev && this.initialized) transitions.push({ scene, active, source: 'status' });
      }
    }
    this.initialized = true;
    return transitions;
  }

  /** Extern händelse (webhook). Returnerar övergången, eller null om tillståndet redan gällde. */
  set(id, active) {
    let scene = this.scenes.find((s) => s.id === id);
    if (!scene) {
      scene = { id, name: id, adHoc: true };
      this.scenes.push(scene);
    }
    const prev = this.state.get(id);
    if (prev && prev.active === active) return null;
    this.state.set(id, { active, since: new Date().toISOString() });
    return { scene, active, source: 'webhook' };
  }

  list() {
    return this.scenes.map((s) => ({
      id: s.id,
      name: s.name || s.id,
      icon: s.icon,
      mode: s.when?.length ? 'villkor' : 'webhook',
      active: this.state.get(s.id)?.active ?? false,
      since: this.state.get(s.id)?.since ?? null,
    }));
  }
}
