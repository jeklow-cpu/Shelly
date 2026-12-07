// Infoskärmens klient: tar emot live-uppdateringar via Server-Sent Events.
const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
if (params.has('tv') || (screen.width >= 1600 && !matchMedia('(pointer: fine)').matches)) document.documentElement.classList.add('tv');

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}

const TYPE_LABEL = { switch: 'Brytare', light: 'Lampa', cover: 'Gardin', input: 'Ingång', meter: 'Effekt', contact: 'Dörr/fönster' };
const COVER_STATE = { open: 'Öppen', closed: 'Stängd', opening: 'Öppnar…', closing: 'Stänger…', stopped: 'Stoppad', stop: 'Stoppad', calibrating: 'Kalibrerar' };
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
// Datum + tid i webbläsarens lokala tid, t.ex. "7 dec 21:53" (år läggs till om det inte är i år).
const fmtDateTime = (iso) => {
  const d = new Date(iso);
  const year = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${fmtTime(iso)}`;
};
// Bara tid om det gäller idag, annars datum + tid.
const fmtSince = (iso) => (new Date(iso).toDateString() === new Date().toDateString() ? fmtTime(iso) : fmtDateTime(iso));

function channelRow(ch, single) {
  const label = ch.name || (single ? TYPE_LABEL[ch.type] : `${TYPE_LABEL[ch.type] || ch.type} ${Number(ch.id.split(':')[1]) + 1}`);
  const val = el('span', { class: 'val' });
  if (typeof ch.power === 'number' && ch.type !== 'meter' && !(ch.type === 'cover' && !ch.power)) val.append(el('span', { class: 'power' }, `${ch.power} W`));
  switch (ch.type) {
    case 'switch': case 'input':
      val.append(el('span', { class: `pill ${ch.on ? 'on' : ''}` }, ch.on ? 'PÅ' : 'AV'));
      break;
    case 'light':
      if (ch.on && typeof ch.brightness === 'number') val.append(el('span', {}, `${ch.brightness}%`));
      val.append(el('span', { class: `pill ${ch.on ? 'on' : ''}` }, ch.on ? 'PÅ' : 'AV'));
      break;
    case 'cover':
      if (typeof ch.position === 'number') val.append(el('span', { class: 'bar', title: `${ch.position}%` }, el('i', { style: `width:${ch.position}%` })), `${ch.position}%`);
      else val.append(COVER_STATE[ch.state] || ch.state || '');
      break;
    case 'meter':
      val.append(el('strong', {}, `${ch.power ?? '–'} W`));
      break;
    case 'contact':
      val.append(el('span', { class: `pill ${ch.open ? 'open' : ''}` }, ch.open ? 'ÖPPEN' : 'STÄNGD'));
      break;
  }
  return el('div', { class: 'ch' }, el('span', { class: 'label' }, label), val);
}

function deviceCard(d) {
  const s = d.sensors || {};
  const sensors = [
    typeof s.temperature === 'number' && `🌡 ${s.temperature}°`,
    typeof s.humidity === 'number' && `💧 ${s.humidity}%`,
    typeof s.lux === 'number' && `☀ ${s.lux} lx`,
    typeof s.battery === 'number' && `🔋 ${s.battery}%`,
  ].filter(Boolean);
  const single = d.channels.length === 1;
  return el('article', { class: `device ${d.online ? '' : 'offline'}`, title: d.error },
    el('header', {}, el('span', { class: 'dname' }, d.name), el('span', { class: 'dot', title: d.online ? 'Online' : 'Offline' })),
    sensors.length > 0 && el('div', { class: 'sensors' }, sensors.map((t) => el('span', {}, t))),
    d.channels.map((ch) => channelRow(ch, single)),
    !d.online && el('div', { class: 'err' }, 'Svarar inte'),
  );
}

function render(data) {
  $('#title').textContent = data.title;
  document.title = `${data.title} – infoskärm`;
  const online = data.devices.filter((d) => d.online).length;
  const totalPower = data.devices.flatMap((d) => d.channels).filter((c) => c.type !== 'meter').reduce((sum, c) => sum + (c.power || 0), 0);
  const activeScenes = data.scenes.filter((s) => s.active).length;
  $('#summary').textContent = `${online}/${data.devices.length} enheter online · ${activeScenes} ${activeScenes === 1 ? 'aktiv scen' : 'aktiva scener'}${totalPower ? ` · ${Math.round(totalPower)} W` : ''}`;

  $('#scenes').replaceChildren(...(data.scenes.length ? data.scenes.map((s) =>
    el('div', { class: `scene ${s.active ? 'active' : ''}` },
      el('span', { class: 'icon' }, s.icon || (s.active ? '✨' : '○')),
      el('div', {}, el('div', { class: 'name' }, s.name), el('div', { class: 'st' }, s.active ? `Aktiv${s.since ? ` sedan ${fmtSince(s.since)}` : ''}` : 'Inaktiv')),
    )) : [el('p', { class: 'muted' }, 'Inga scener konfigurerade.')]));

  const rooms = new Map();
  for (const d of data.devices) {
    const r = d.room || '';
    if (!rooms.has(r)) rooms.set(r, []);
    rooms.get(r).push(d);
  }
  // Ett gemensamt kortrutnät: rumsnamnet står ovanför rummets första kort, så att rummen ligger tätt intill varandra.
  $('#rooms').replaceChildren(...[...rooms].flatMap(([room, devs]) => devs.map((d, i) =>
    el('div', { class: 'slot' }, el('h3', { class: i ? 'cont' : '' }, i || !room ? '\u00a0' : room), deviceCard(d)))));

  $('#events').replaceChildren(...(data.events.length ? data.events.slice(0, 12).map((e) =>
    el('li', {}, el('time', { datetime: e.time }, fmtDateTime(e.time)), el('span', {}, `${e.scene} ${e.active ? 'aktiverades' : 'avaktiverades'}`))) : [el('li', { class: 'muted' }, 'Inga händelser än.')]));
}

function tick() {
  const now = new Date();
  $('#time').textContent = now.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = now.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
}
tick();
setInterval(tick, 10_000);

function connect() {
  const es = new EventSource('/api/events');
  es.onmessage = (m) => { $('#conn').hidden = true; render(JSON.parse(m.data)); };
  es.onerror = () => { $('#conn').hidden = false; };
}
connect();

// Håll skärmen tänd (surfplatta/mobil som väggskärm).
async function keepAwake() {
  try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch { /* ignoreras */ }
}
keepAwake();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
