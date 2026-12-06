// Skickar push-notiser. Standard är ntfy (gratis app för iOS/Android), Pushover stöds också.

export function sceneMessage(scene, active) {
  const name = scene.name || scene.id;
  const custom = active ? scene.messageOn : scene.messageOff;
  return {
    title: `${name} ${active ? 'aktiverad' : 'avaktiverad'}`,
    body: custom || `Scenen "${name}" ${active ? 'aktiverades' : 'avaktiverades'} ${new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}.`,
    tags: active ? ['white_check_mark', 'house'] : ['zzz', 'house'],
    priority: scene.priority,
  };
}

async function sendNtfy(cfg, msg) {
  const server = (cfg.server || 'https://ntfy.sh').replace(/\/$/, '');
  const headers = {
    // ntfy läser rubriker som latin1; RFC 2047-kodning ger korrekt å/ä/ö.
    Title: `=?UTF-8?B?${Buffer.from(msg.title).toString('base64')}?=`,
    Tags: msg.tags.join(','),
  };
  if (msg.priority || cfg.priority) headers.Priority = String(msg.priority || cfg.priority);
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  if (cfg.clickUrl) headers.Click = cfg.clickUrl;
  const res = await fetch(`${server}/${encodeURIComponent(cfg.topic)}`, {
    method: 'POST',
    headers,
    body: msg.body,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`ntfy svarade ${res.status}`);
}

async function sendPushover(cfg, msg) {
  const res = await fetch('https://api.pushover.net/1/messages.json', {
    method: 'POST',
    body: new URLSearchParams({ token: cfg.appToken, user: cfg.userKey, title: msg.title, message: msg.body }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Pushover svarade ${res.status}`);
}

export async function notify(config, msg, log = console) {
  const tasks = [];
  if (config?.ntfy?.topic) tasks.push(['ntfy', sendNtfy(config.ntfy, msg)]);
  if (config?.pushover?.appToken && config?.pushover?.userKey) tasks.push(['pushover', sendPushover(config.pushover, msg)]);
  if (tasks.length === 0) {
    log.warn?.(`[notis] Ingen pushtjänst konfigurerad: ${msg.title}`);
    return;
  }
  for (const [name, p] of tasks) {
    try {
      await p;
      log.info?.(`[notis] ${name}: ${msg.title}`);
    } catch (err) {
      log.error?.(`[notis] ${name} misslyckades: ${err.message}`);
    }
  }
}
