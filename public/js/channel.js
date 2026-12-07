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

function waitForConnect(client) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 6000);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function connectBrokers(connect, fromId) {
  const attempts = BROKERS.map((url, index) => {
    const client = connect(url, {
      clientId: `${fromId}_${index}`,
      clean: true,
      connectTimeout: 6000,
      reconnectPeriod: 1500,
    });
    return waitForConnect(client).catch((err) => {
      try { client.end(true); } catch { /* already closed */ }
      return err;
    });
  });
  const settled = await Promise.all(attempts);
  const clients = settled.filter((item) => item && typeof item.publish === 'function');
  if (!clients.length) throw new Error('No live link');
  return clients;
}

export async function joinHostedRoom(room) {
  const mqttMod = await import('https://esm.run/mqtt');
  const fromId = `lumen_${Math.random().toString(36).slice(2, 10)}`;
  const clients = await connectBrokers(mqttConnect(mqttMod), fromId);
  const topic = `lumen/kobs/${room}`;
  const handlers = new Set();
  const peerHandlers = new Set();
  const seen = new Set();
  let online = false;
  let lastOther = 0;
  let seq = 0;

  const subscriptions = await Promise.allSettled(clients.map((client) => new Promise((resolve, reject) => {
    client.subscribe(topic, (err) => (err ? reject(err) : resolve()));
  })));
  if (!subscriptions.some((result) => result.status === 'fulfilled')) {
    clients.forEach((client) => {
      try { client.end(true); } catch { /* already closed */ }
    });
    throw new Error('No live link');
  }

  const onPacket = (payload) => {
    let msg;
    try {
      const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || msg.from === fromId) return;
    if (msg.n != null) {
      const key = `${msg.from}:${msg.n}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (seen.size > 400) {
        seen.clear();
        seen.add(key);
      }
    }
    lastOther = Date.now();
    if (!online) {
      online = true;
      peerHandlers.forEach((fn) => fn({ online: true }));
    }
    if (msg.type !== 'hello') handlers.forEach((fn) => fn(msg));
  };

  clients.forEach((client) => {
    client.on('error', () => {});
    client.on('message', (_topic, payload) => onPacket(payload));
  });

  const publish = (message) => {
    const body = JSON.stringify({ ...message, from: fromId, n: ++seq });
    clients.forEach((client) => {
      if (client.connected) client.publish(topic, body);
    });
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
    clients.forEach((client) => {
      try { client.end(true); } catch { /* closed */ }
    });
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
