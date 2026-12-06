import test from 'node:test';
import assert from 'node:assert/strict';
import { SceneTracker, evaluateCondition } from '../src/scenes.js';

const dev = (on0, on1, pos = 100) => ({
  vr: { online: true, updated: 'x', channels: [{ id: 'switch:0', type: 'switch', on: on0, power: on0 ? 40 : 0 }, { id: 'switch:1', type: 'switch', on: on1 }] },
  g: { online: true, updated: 'x', channels: [{ id: 'cover:0', type: 'cover', position: pos }], sensors: { temperature: 20 } },
});

test('villkor med operatorer', () => {
  const d = dev(true, false, 3);
  assert.equal(evaluateCondition(d, { device: 'vr', key: 'switch:0' }), true);
  assert.equal(evaluateCondition(d, { device: 'vr', key: 'switch:0', field: 'power', gt: 30 }), true);
  assert.equal(evaluateCondition(d, { device: 'g', key: 'cover:0', lte: 5 }), true);
  assert.equal(evaluateCondition(d, { device: 'g', key: 'sensors', field: 'temperature', lt: 18 }), false);
  assert.equal(evaluateCondition(d, { device: 'saknas', key: 'switch:0' }), false);
});

test('ingen notis vid uppstart, sedan vid varje övergång', () => {
  const t = new SceneTracker([{ id: 'film', when: [{ device: 'vr', key: 'switch:0', equals: false }, { device: 'vr', key: 'switch:1', equals: true }] }]);
  assert.deepEqual(t.update(dev(false, true)), []); // första körningen: aktiv men tyst
  assert.equal(t.list()[0].active, true);
  assert.deepEqual(t.update(dev(false, true)), []);
  const off = t.update(dev(true, true));
  assert.equal(off.length, 1);
  assert.equal(off[0].active, false);
  assert.equal(t.update(dev(false, true))[0].active, true);
});

test('offline-enhet ger ingen falsk avaktivering', () => {
  const t = new SceneTracker([{ id: 's', when: [{ device: 'vr', key: 'switch:0' }] }]);
  t.update(dev(true, false));
  const d = dev(true, false);
  d.vr.online = false;
  assert.deepEqual(t.update(d), []);
  assert.equal(t.list()[0].active, true);
  assert.equal(t.update(dev(false, false))[0].active, false);
});

test('webhook-scener: dubbletter ignoreras, okända skapas', () => {
  const t = new SceneTracker([{ id: 'borta', name: 'Bortaläge' }]);
  assert.equal(t.set('borta', true).active, true);
  assert.equal(t.set('borta', true), null);
  assert.equal(t.set('borta', false).active, false);
  assert.equal(t.set('ny', true).scene.name, 'ny');
  assert.equal(t.list().length, 2);
});
