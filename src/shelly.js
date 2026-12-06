// Hämtar status från Shelly-enheter (lokalt Gen1/Gen2+ eller via Shelly Cloud)
// och normaliserar till ett gemensamt format som infoskärmen och scenerna använder.

const TIMEOUT_MS = 5000;

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} från ${url}`);
  return res.json();
}

function authHeaders(device) {
  if (!device.username && !device.password) return {};
  const token = Buffer.from(`${device.username || 'admin'}:${device.password || ''}`).toString('base64');
  return { Authorization: `Basic ${token}` };
}

const round = (v, d = 1) => (typeof v === 'number' ? Math.round(v * 10 ** d) / 10 ** d : undefined);

// ---- Normalisering -------------------------------------------------------

/** Gen2/Gen3/Gen4: nycklar som "switch:0", "cover:0", "temperature:0" ... */
export function normalizeGen2(status, names = {}) {
  const channels = [];
  const sensors = {};
  for (const [key, v] of Object.entries(status || {})) {
    if (!v || typeof v !== 'object') continue;
    const [type] = key.split(':');
    const name = names[key];
    switch (type) {
      case 'switch':
        channels.push({ id: key, type: 'switch', name, on: !!v.output, power: round(v.apower), energy: round(v.aenergy?.total / 1000, 2) });
        break;
      case 'light':
      case 'rgb':
      case 'rgbw':
      case 'cct':
        channels.push({ id: key, type: 'light', name, on: !!v.output, brightness: v.brightness, power: round(v.apower) });
        break;
      case 'cover':
        channels.push({ id: key, type: 'cover', name, state: v.state, position: v.current_pos, power: round(v.apower) });
        break;
      case 'input':
        if (typeof v.state === 'boolean') channels.push({ id: key, type: 'input', name, on: v.state });
        break;
      case 'pm1':
      case 'em1':
        channels.push({ id: key, type: 'meter', name, power: round(v.act_power ?? v.apower) });
        break;
      case 'em':
        channels.push({ id: key, type: 'meter', name, power: round(v.total_act_power) });
        break;
      case 'temperature':
        if (typeof v.tC === 'number') sensors.temperature = round(v.tC);
        break;
      case 'humidity':
        if (typeof v.rh === 'number') sensors.humidity = round(v.rh, 0);
        break;
      case 'devicepower':
        if (typeof v.battery?.percent === 'number') sensors.battery = v.battery.percent;
        break;
      case 'illuminance':
        if (typeof v.lux === 'number') sensors.lux = v.lux;
        break;
      case 'window':
        if (typeof v.open === 'boolean') channels.push({ id: key, type: 'contact', name, open: v.open });
        break;
      default:
        break;
    }
  }
  return { channels, sensors };
}

/** Gen1: relays[], meters[], rollers[], lights[], tmp, hum, bat, sensor ... */
export function normalizeGen1(status, names = {}) {
  const channels = [];
  const sensors = {};
  const s = status || {};
  (s.relays || []).forEach((r, i) => {
    const id = `switch:${i}`;
    channels.push({ id, type: 'switch', name: names[id], on: !!r.ison, power: round(s.meters?.[i]?.power ?? s.emeters?.[i]?.power) });
  });
  (s.rollers || []).forEach((r, i) => {
    const id = `cover:${i}`;
    channels.push({ id, type: 'cover', name: names[id], state: r.state, position: r.current_pos, power: round(r.power) });
  });
  (s.lights || []).forEach((l, i) => {
    const id = `light:${i}`;
    channels.push({ id, type: 'light', name: names[id], on: !!l.ison, brightness: l.brightness ?? l.gain, power: round(s.meters?.[i]?.power) });
  });
  if (!s.relays && !s.lights && Array.isArray(s.emeters)) {
    s.emeters.forEach((m, i) => {
      const id = `meter:${i}`;
      channels.push({ id, type: 'meter', name: names[id], power: round(m.power) });
    });
  }
  if (s.sensor && typeof s.sensor.state === 'string' && s.sensor.state !== 'unknown') {
    channels.push({ id: 'contact:0', type: 'contact', name: names['contact:0'], open: s.sensor.state === 'open' });
  }
  const t = s.tmp?.tC ?? s.temperature;
  if (typeof t === 'number' && (s.tmp?.is_valid ?? true)) sensors.temperature = round(t);
  if (typeof s.hum?.value === 'number') sensors.humidity = round(s.hum.value, 0);
  if (typeof s.bat?.value === 'number') sensors.battery = s.bat.value;
  if (typeof s.lux?.value === 'number') sensors.lux = s.lux.value;
  return { channels, sensors };
}

export function normalize(status, gen, names) {
  return gen >= 2 ? normalizeGen2(status, names) : normalizeGen1(status, names);
}

function looksLikeGen2(status) {
  return Object.keys(status || {}).some((k) => k.includes(':'));
}

// ---- Hämtning ------------------------------------------------------------

/** Läser en enhet direkt i det lokala nätverket. */
export async function pollLocal(device) {
  const base = device.host.startsWith('http') ? device.host.replace(/\/$/, '') : `http://${device.host}`;
  const headers = authHeaders(device);
  let gen = device.gen;
  if (!gen) {
    const info = await fetchJson(`${base}/shelly`, { headers });
    gen = info.gen || 1;
    device.gen = gen; // cacha
  }
  const status = gen >= 2
    ? await fetchJson(`${base}/rpc/Shelly.GetStatus`, { headers })
    : await fetchJson(`${base}/status`, { headers });
  return { gen, ...normalize(status, gen, device.channels) };
}

/** Läser alla enheter på kontot via Shelly Cloud (ett anrop). */
export async function pollCloud(cloud) {
  const server = cloud.server.startsWith('http') ? cloud.server.replace(/\/$/, '') : `https://${cloud.server}`;
  const body = new URLSearchParams({ auth_key: cloud.authKey });
  const json = await fetchJson(`${server}/device/all_status`, { method: 'POST', body });
  if (!json.isok) throw new Error(`Shelly Cloud svarade med fel: ${JSON.stringify(json.errors || json)}`);
  return json.data?.devices_status || {};
}

export function normalizeCloudStatus(status, names) {
  const gen = looksLikeGen2(status) ? 2 : 1;
  const online = status?._dev_info?.online ?? status?.cloud?.connected ?? true;
  return { gen, online, ...normalize(status, gen, names) };
}

/** Hämtar enhetsnamn och rum-ID från Shelly Cloud. Returnerar [{ id, name, roomId }]. */
export async function listCloudDevices(cloud) {
  const server = cloud.server.startsWith('http') ? cloud.server.replace(/\/$/, '') : `https://${cloud.server}`;
  const json = await fetchJson(`${server}/interface/device/list`, { method: 'POST', body: new URLSearchParams({ auth_key: cloud.authKey }) });
  if (!json.isok) throw new Error(`Shelly Cloud: ${JSON.stringify(json.errors || json)}`);
  const raw = json.data?.devices ?? json.data ?? {};
  return Object.entries(Array.isArray(raw) ? Object.fromEntries(raw.map((d) => [d.id, d])) : raw)
    .map(([id, d]) => ({ id: d.id || id, name: d.name, roomId: d.room_id }));
}
