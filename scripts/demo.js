// Startar infoskärmen mot simulerade enheter så att du kan se hur den ser ut utan riktiga Shelly.
import { createApp } from '../src/server.js';
import { startMockShelly, gen2Plus2PM, gen1Shutter, gen2HT } from '../test/mock-shelly.js';

const living = await startMockShelly({ gen: 2, status: gen2Plus2PM(true, false) });
const kitchen = await startMockShelly({ gen: 2, status: { 'light:0': { output: true, brightness: 70, apower: 11.2 } } });
const shutter = await startMockShelly({ gen: 1, status: gen1Shutter(60) });
const ht = await startMockShelly({ gen: 2, status: gen2HT() });
const door = await startMockShelly({ gen: 1, status: { sensor: { state: 'close' }, bat: { value: 92 }, tmp: { tC: 19.5, is_valid: true } } });
const em = await startMockShelly({ gen: 2, status: { 'em:0': { total_act_power: 1834.6 } } });

const config = {
  title: 'Hemmet',
  pollIntervalSeconds: 2,
  devices: [
    { id: 'vardagsrum', name: 'Vardagsrum', room: 'Nedervåning', host: living.host, channels: { 'switch:0': 'Taklampa', 'switch:1': 'Fönsterlampa' } },
    { id: 'kok', name: 'Köksbelysning', room: 'Nedervåning', host: kitchen.host },
    { id: 'ytterdorr', name: 'Ytterdörr', room: 'Nedervåning', host: door.host },
    { id: 'gardin', name: 'Sovrumsgardin', room: 'Övervåning', host: shutter.host },
    { id: 'ht', name: 'Badrum', room: 'Övervåning', host: ht.host },
    { id: 'elmatare', name: 'Elmätare', room: 'Teknik', host: em.host },
    { id: 'garage', name: 'Garage', room: 'Teknik', host: '127.0.0.1:1' },
  ],
  scenes: [
    { id: 'filmkvall', name: 'Filmkväll', icon: '🎬', when: [{ device: 'vardagsrum', key: 'switch:0', equals: false }, { device: 'vardagsrum', key: 'switch:1', equals: true }] },
    { id: 'natt', name: 'Natt', icon: '🌙', when: [{ device: 'gardin', key: 'cover:0', lte: 5 }] },
    { id: 'morgon', name: 'Morgon', icon: '☀️', when: [{ device: 'kok', key: 'light:0', equals: true }] },
    { id: 'borta', name: 'Bortaläge', icon: '🧳' },
  ],
};

const app = createApp(config);
const port = Number(process.env.PORT || 8080);
app.server.listen(port, () => console.log(`Demo: http://localhost:${port}  (växlar filmkväll var 10:e sekund)`));
app.start();

let film = false;
setInterval(() => {
  film = !film;
  living.state.status = gen2Plus2PM(!film, film);
}, 10_000);
