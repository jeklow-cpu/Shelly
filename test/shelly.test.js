import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGen1, normalizeGen2, normalizeCloudStatus } from '../src/shelly.js';
import { gen2Plus2PM, gen1Shutter, gen2HT } from './mock-shelly.js';

test('Gen2: brytare med effekt och namn', () => {
  const { channels } = normalizeGen2(gen2Plus2PM(true, false), { 'switch:0': 'Taklampa' });
  assert.equal(channels.length, 2);
  assert.deepEqual(channels[0], { id: 'switch:0', type: 'switch', name: 'Taklampa', on: true, power: 42.4, energy: 12.35 });
  assert.equal(channels[1].on, false);
});

test('Gen2: sensorer (H&T)', () => {
  const { channels, sensors } = normalizeGen2(gen2HT(21.44, 45.2, 87));
  assert.equal(channels.length, 0);
  assert.deepEqual(sensors, { temperature: 21.4, humidity: 45, battery: 87 });
});

test('Gen1: rullgardin och dörrsensor', () => {
  assert.deepEqual(normalizeGen1(gen1Shutter(30)).channels[0], { id: 'cover:0', type: 'cover', name: undefined, state: 'stop', position: 30, power: 0 });
  const door = normalizeGen1({ sensor: { state: 'open' }, bat: { value: 90 } });
  assert.equal(door.channels[0].open, true);
  assert.equal(door.sensors.battery, 90);
});

test('Cloud: känner igen generation och online', () => {
  const s = normalizeCloudStatus({ ...gen2Plus2PM(), cloud: { connected: true } });
  assert.equal(s.gen, 2);
  assert.equal(s.online, true);
  const g1 = normalizeCloudStatus({ relays: [{ ison: true }], _dev_info: { online: false } });
  assert.equal(g1.gen, 1);
  assert.equal(g1.online, false);
});
