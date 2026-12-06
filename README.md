# Shelly infoskärm

En responsiv infoskärm som visar status på dina Shelly-enheter i realtid, och skickar en
push-notis till telefonen när en scen aktiveras eller avaktiveras.

| TV (1920×1080) | Surfplatta | Telefon |
|---|---|---|
| ![TV](docs/tv.png) | ![Surfplatta](docs/surfplatta.png) | ![Telefon](docs/telefon.png) |

**Funktioner**

- Brytare, lampor (med ljusstyrka), gardiner/rullgardiner (position), dörr/fönster-sensorer,
  temperatur, luftfuktighet, batteri, ljus och effektmätare. Grupperat per rum.
- Fungerar på telefon, surfplatta, datorskärm och TV. Lägg till `?tv` i adressen för
  extra stor text, t.ex. `http://192.168.1.10:8080/?tv`.
- Live-uppdateringar (Server-Sent Events), klocka, och håller skärmen tänd på surfplattor.
- Push-notiser via [ntfy](https://ntfy.sh) (gratis, standard) eller Pushover.
- Stöd för Shelly Gen1 och Gen2/Gen3/Gen4 lokalt, samt Shelly Cloud.
- Inga beroenden utöver Node.js 20+.

## Kom igång

```bash
cp config.example.json config.json   # fyll i dina enheter
npm start                             # öppna http://<datorns-ip>:8080
```

Vill du bara se hur det ser ut? Kör `npm run demo` (simulerade enheter).

Med Docker (t.ex. på en Raspberry Pi eller NAS):

```bash
docker compose up -d
```

## Push-notiser till telefonen (ntfy)

1. Installera appen **ntfy** (App Store / Google Play).
2. Välj ett unikt, svårgissat ämnesnamn, t.ex. `hemmet-k3j9x2`, och prenumerera på det i appen.
3. Sätt samma namn i `config.json` under `notify.ntfy.topic` (eller miljövariabeln `NTFY_TOPIC`).
4. Testa: `curl -X POST "http://localhost:8080/api/test-notification?token=<webhookToken>"`

## Enheter

Varje enhet i `devices` läses antingen **lokalt** (`host`: IP-adressen) eller via
**Shelly Cloud** (`cloudId`: enhetens ID). Lokalt är snabbast och fungerar utan internet.

```json
{ "id": "vardagsrum", "name": "Vardagsrum", "room": "Nedervåning", "host": "192.168.1.50",
  "channels": { "switch:0": "Taklampa", "switch:1": "Fönsterlampa" } }
```

- `channels` ger egna namn åt kanalerna (`switch:0`, `light:0`, `cover:0`, `input:0` …).
- Generationen känns av automatiskt. Gen1 med lösenord: lägg till `username`/`password`.
  (Gen2+ med lösenordsskydd stöds inte än; använd Cloud för dem.)
- **Shelly Cloud:** med `cloud.authKey` hämtas alla enheter på kontot automatiskt (namn och rum),
  så `devices` kan vara tom. Shelly-nyckeln ger inte rumsnamn, så ange dem i `rooms`
  (`{ "1": "Kök" }`). Hämta *Server* och *Authorization cloud key* i Shelly-appen under
  Användarinställningar → Authorization cloud key, och fyll i `cloud.server` och `cloud.authKey`.

## Scener

Shelly-appens egna scener går inte att läsa av via API:t, så infoskärmen kan upptäcka
en scen på två sätt:

**1. Villkor (automatiskt).** Scenen räknas som aktiv när enheterna har ett visst tillstånd.
Ändras det skickas en notis. Ingen notis skickas vid uppstart.

```json
{ "id": "filmkvall", "name": "Filmkväll", "icon": "🎬",
  "when": [
    { "device": "vardagsrum", "key": "switch:0", "equals": false },
    { "device": "vardagsrum", "key": "switch:1", "equals": true }
  ] }
```

- `key` är en kanal (`switch:0` osv.), `sensors` (med `field`: `temperature`, `humidity`,
  `battery`, `lux`) eller `online`.
- `field` väljer värde (standard: `on`, för gardiner `position`, för sensorer `open`).
  Andra fält: `power`, `brightness`.
- Jämförelser: `equals`, `not`, `gt`, `gte`, `lt`, `lte`.
- `"match": "any"` gör scenen aktiv om något av villkoren stämmer (standard: alla).
- `messageOn` / `messageOff` ger egen notistext, `"notify": false` stänger av notisen.

**2. Webhook.** Allt som kan anropa en webbadress (en Shelly-enhets *Actions*/*Webhooks*,
Home Assistant, en genväg i telefonen …) kan rapportera en scen:

```
http://<server>:8080/api/scene/borta/on?token=<webhookToken>
http://<server>:8080/api/scene/borta/off?token=<webhookToken>
```

Scener utan `when` styrs bara av webhooks. Okända scen-ID:n läggs till automatiskt.

## Visa på olika skärmar

- **TV:** öppna adressen i TV:ns webbläsare, eller på en Chromecast/Fire TV med en
  webbläsare/kioskapp. Använd `?tv`.
- **Surfplatta på väggen:** lägg till på hemskärmen ("Lägg till på hemskärmen") så öppnas
  den i helskärm. Skärmen hålls tänd medan sidan är öppen.
- **Telefon:** fungerar direkt; tryck på notisen för att öppna skärmen (sätt `notify.ntfy.clickUrl`).

## API

| Väg | Beskrivning |
|---|---|
| `GET /api/status` | All status som JSON |
| `GET /api/events` | Live-ström (Server-Sent Events) |
| `GET/POST /api/scene/<id>/on\|off` | Rapportera scen (webhook) |
| `POST /api/test-notification` | Skicka en testnotis |

## Utveckling

```bash
npm test
```
