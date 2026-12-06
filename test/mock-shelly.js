// Simulerade Shelly-enheter (Gen1 och Gen2) för tester och demo.
import http from 'node:http';

export function startMockShelly({ gen = 2, status }) {
  const state = { status };
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/shelly') return res.end(JSON.stringify(gen >= 2 ? { gen, id: 'mock', model: 'SNSW-102P16EU' } : { type: 'SHSW-25' }));
    if (gen >= 2 && req.url.startsWith('/rpc/Shelly.GetStatus')) return res.end(JSON.stringify(state.status));
    if (gen === 1 && req.url.startsWith('/status')) return res.end(JSON.stringify(state.status));
    res.statusCode = 404;
    res.end('{}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ state, host: `127.0.0.1:${server.address().port}`, close: () => server.close() });
  }));
}

export const gen2Plus2PM = (a = true, b = false) => ({
  'switch:0': { id: 0, output: a, apower: a ? 42.37 : 0, aenergy: { total: 12345 }, temperature: { tC: 40 } },
  'switch:1': { id: 1, output: b, apower: b ? 8.1 : 0 },
  sys: { uptime: 100 },
});

export const gen1Shutter = (pos = 100) => ({
  rollers: [{ state: 'stop', current_pos: pos, power: 0 }],
  meters: [{ power: 0 }],
});

export const gen2HT = (t = 21.4, rh = 45, bat = 87) => ({
  'temperature:0': { id: 0, tC: t },
  'humidity:0': { id: 0, rh },
  'devicepower:0': { id: 0, battery: { V: 5.9, percent: bat } },
});
