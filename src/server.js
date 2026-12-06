// Shelly infoskärm: pollar enheter, serverar webbsidan, skickar push vid scenbyten.
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pollLocal, pollCloud, normalizeCloudStatus, listCloudDevices } from './shelly.js';
import { SceneTracker } from './scenes.js';
import { notify, sceneMessage } from './notify.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

export function loadConfig(file = process.env.SHELLY_CONFIG || path.join(__dirname, '..', 'config.json')) {
  if (!fs.existsSync(file)) throw new Error(`Hittar ingen konfiguration (${file}). Kopiera config.example.json till config.json.`);
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Hemligheter kan också komma från miljövariabler.
  if (process.env.NTFY_TOPIC) cfg.notify = { ...cfg.notify, ntfy: { ...cfg.notify?.ntfy, topic: process.env.NTFY_TOPIC } };
  if (process.env.SHELLY_CLOUD_AUTH_KEY) cfg.cloud = { ...cfg.cloud, authKey: process.env.SHELLY_CLOUD_AUTH_KEY };
  if (process.env.WEBHOOK_TOKEN) cfg.webhookToken = process.env.WEBHOOK_TOKEN;
  // "auto": klicklänken i notisen pekar på den här datorns IP-adress i hemnätverket.
  if (cfg.notify?.ntfy?.clickUrl === 'auto') {
    const ip = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
    cfg.notify.ntfy.clickUrl = ip ? `http://${ip}:${process.env.PORT || cfg.port || 8080}` : undefined;
  }
  return cfg;
}

export function createApp(config, { log = console } = {}) {
  const devices = {}; // id -> normaliserad status
  const events = []; // senaste händelser, nyast först
  const clients = new Set();
  const tracker = new SceneTracker(structuredClone(config.scenes || []));
  const deviceCfgs = (config.devices || []).map((d) => ({ ...d, id: d.id || d.host }));
  let timer;
  let lastDiscovery = 0;

  // Hämtar automatiskt alla enheter från Shelly Cloud (namn + rum) som inte redan finns i config.devices.
  async function discoverCloud() {
    if (!config.cloud?.authKey || config.cloud.autoDiscover === false) return;
    if (Date.now() - lastDiscovery < 10 * 60 * 1000) return;
    lastDiscovery = Date.now();
    try {
      for (const cd of await listCloudDevices(config.cloud)) {
        const existing = deviceCfgs.find((d) => d.id === cd.id || d.cloudId === cd.id);
        if (existing) continue;
        const room = config.rooms?.[cd.roomId] ?? (cd.roomId !== undefined ? `Rum ${cd.roomId}` : '');
        const d = { id: cd.id, cloudId: cd.id, name: cd.name || cd.id, room };
        deviceCfgs.push(d);
        devices[d.id] = { id: d.id, name: d.name, room, online: false, channels: [], sensors: {}, updated: null };
      }
    } catch (err) {
      log.error?.(`[cloud] Kunde inte hämta enhetslistan: ${err.message}`);
    }
  }

  for (const d of deviceCfgs) {
    devices[d.id] = { id: d.id, name: d.name || d.id, room: d.room || '', online: false, channels: [], sensors: {}, updated: null };
  }

  const snapshot = () => ({
    title: config.title || 'Hemmet',
    devices: Object.values(devices),
    scenes: tracker.list(),
    events: events.slice(0, 30),
    time: new Date().toISOString(),
  });

  function broadcast() {
    const data = `data: ${JSON.stringify(snapshot())}\n\n`;
    for (const res of clients) res.write(data);
  }

  async function handleTransition(t) {
    const ev = { time: new Date().toISOString(), scene: t.scene.name || t.scene.id, active: t.active, source: t.source };
    events.unshift(ev);
    events.length = Math.min(events.length, 100);
    log.info?.(`[scen] ${ev.scene} -> ${t.active ? 'på' : 'av'} (${t.source})`);
    if (t.scene.notify !== false) await notify(config.notify, sceneMessage(t.scene, t.active), log);
  }

  async function pollOnce() {
    await discoverCloud();
    const now = new Date().toISOString();
    const cloudDevices = deviceCfgs.filter((d) => d.cloudId || (!d.host && config.cloud?.authKey));
    const localDevices = deviceCfgs.filter((d) => d.host && !d.cloudId);

    await Promise.all(localDevices.map(async (d) => {
      try {
        const s = await pollLocal(d);
        Object.assign(devices[d.id], s, { online: true, updated: now, error: undefined });
      } catch (err) {
        Object.assign(devices[d.id], { online: false, error: err.message });
      }
    }));

    if (cloudDevices.length && config.cloud?.authKey) {
      try {
        const all = await pollCloud(config.cloud);
        for (const d of cloudDevices) {
          const raw = all[d.cloudId || d.id];
          if (!raw) Object.assign(devices[d.id], { online: false, error: 'Saknas i Shelly Cloud' });
          else Object.assign(devices[d.id], normalizeCloudStatus(raw, d.channels), { updated: now, error: undefined });
        }
      } catch (err) {
        for (const d of cloudDevices) Object.assign(devices[d.id], { online: false, error: err.message });
      }
    }

    for (const t of tracker.update(devices)) await handleTransition(t);
    broadcast();
  }

  function sendJson(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (p === '/api/status') return sendJson(res, 200, snapshot());

    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    // Webhook: /api/scene/<id>/on|off  (GET eller POST) – kan anropas från Shelly-appens scener eller enhetsåtgärder.
    const m = p.match(/^\/api\/scene\/([^/]+)\/(on|off|aktiverad|avaktiverad)$/);
    if (m) {
      if (config.webhookToken && url.searchParams.get('token') !== config.webhookToken) return sendJson(res, 401, { ok: false, error: 'Fel token' });
      const active = m[2] === 'on' || m[2] === 'aktiverad';
      const t = tracker.set(decodeURIComponent(m[1]), active);
      if (t) await handleTransition(t);
      broadcast();
      return sendJson(res, 200, { ok: true, changed: !!t });
    }

    if (p === '/api/test-notification' && req.method === 'POST') {
      if (config.webhookToken && url.searchParams.get('token') !== config.webhookToken) return sendJson(res, 401, { ok: false, error: 'Fel token' });
      await notify(config.notify, { title: 'Testnotis från infoskärmen', body: 'Det fungerar! 🎉', tags: ['bell'] }, log);
      return sendJson(res, 200, { ok: true });
    }

    // Statiska filer
    const file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
    if (!file.startsWith(PUBLIC)) return sendJson(res, 403, { error: 'forbidden' });
    fs.readFile(file, (err, data) => {
      if (err) return sendJson(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  }

  const server = http.createServer((req, res) => {
    handler(req, res).catch((err) => {
      log.error?.(err);
      if (!res.headersSent) sendJson(res, 500, { error: err.message });
    });
  });

  return {
    server,
    pollOnce,
    tracker,
    devices,
    start() {
      const interval = (config.pollIntervalSeconds || 5) * 1000;
      const loop = async () => {
        try { await pollOnce(); } catch (err) { log.error?.(err); }
        timer = setTimeout(loop, interval);
      };
      loop();
    },
    stop() {
      clearTimeout(timer);
      for (const c of clients) c.end();
      server.close();
    },
  };
}

const isMain = (() => {
  try {
    const norm = (f) => fs.realpathSync.native(path.resolve(f)).toLowerCase();
    return !!process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isMain) {
  const config = loadConfig();
  const app = createApp(config);
  const port = Number(process.env.PORT || config.port || 8080);
  app.server.listen(port, () => console.log(`Infoskärmen körs på http://localhost:${port}`));
  app.start();
}
