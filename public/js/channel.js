const BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
];

export function isHosted() {
  return location.hostname.endsWith('github.io');
}

export function projectBase() {
  let path = location.pathname;
  path = path.replace(/index\.html$/, '');
  path = path.replace(/phone\/?$/, '');
  if (!path.endsWith('/')) path += '/';
  return path;
}

export function roomCode() {
  const fromUrl = new URLSearchParams(location.search).get('room');
  if (fromUrl) return fromUrl.toUpperCase();
  let stored = sessionStorage.getItem('lumen-room');
  if (!stored) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    stored = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    sessionStorage.setItem('lumen-room', stored);
  }
  return stored;
}

export function hostedPhoneUrl(room) {
  return `${location.origin}${projectBase()}phone/?room=${encodeURIComponent(room)}`;
}

function mqttConnect(mqttMod) {
  return mqttMod.connect || mqttMod.default?.connect || mqttMod.default;
}

async function connectBroker(connect) {
  let lastError = new Error('No live link');
  for (const url of BROKERS) {
    const client = connect(url, {
      clientId: `lumen_${Math.random().toString(36).slice(2, 10)}`,
      clean: true,
      connectTimeout: 6000,
      reconnectPeriod: 1500,
    });
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 6000);
        client.once('connect', () => {
          clearTimeout(timer);
          resolve();
        });
        client.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      return client;
    } catch (err) {
      lastError = err;
      try { client.end(true); } catch { /* already closed */ }
    }
  }
  throw lastError;
}

export async function joinHostedRoom(room) {
  const mqttMod = await import('https://esm.run/mqtt');
  const client = await connectBroker(mqttConnect(mqttMod));
  const clientId = client.options?.clientId || `lumen_${Math.random().toString(36).slice(2, 8)}`;
  const topic = `lumen/kobs/${room}`;
  const handlers = new Set();
  const peerHandlers = new Set();
  let online = false;
  let lastOther = 0;

  await new Promise((resolve, reject) => {
    client.subscribe(topic, (err) => (err ? reject(err) : resolve()));
  });

  client.on('message', (_topic, payload) => {
    let msg;
    try {
      const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || msg.from === clientId) return;
    lastOther = Date.now();
    if (!online) {
      online = true;
      peerHandlers.forEach((fn) => fn({ online: true }));
    }
    if (msg.type !== 'hello') handlers.forEach((fn) => fn(msg));
  });

  const publish = (message) => {
    if (!client.connected) return;
    client.publish(topic, JSON.stringify({ ...message, from: clientId }));
  };

  publish({ type: 'hello' });
  const beat = setInterval(() => publish({ type: 'hello' }), 1000);
  const watch = setInterval(() => {
    if (online && Date.now() - lastOther > 3000) {
      online = false;
      peerHandlers.forEach((fn) => fn({ online: false }));
    }
  }, 500);

  window.addEventListener('pagehide', () => {
    clearInterval(beat);
    clearInterval(watch);
    try { client.end(true); } catch { /* closed */ }
  });

  return {
    send(message) {
      publish(message);
    },
    onMessage(handler) {
      handlers.add(handler);
    },
    onPeer(handler) {
      peerHandlers.add(handler);
      if (online) handler({ online: true });
    },
  };
}
