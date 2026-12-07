import express from 'express';
import http from 'http';
import https from 'https';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import selfsigned from 'selfsigned';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTTP_PORT = Number(process.env.PORT) || 3000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const CERT_DIR = path.join(__dirname, 'certs');

const desks = new Set();
const phones = new Set();
let activePhone = null;
let lastTelemetry = 0;
let sensorsOn = false;
let httpsReady = false;

function lanIPv4s() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      const v4 = net.family === 'IPv4' || net.family === 4;
      if (v4 && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

function preferredIp(ips) {
  return (
    ips.find((ip) => ip.startsWith('192.168.')) ||
    ips.find((ip) => ip.startsWith('10.')) ||
    ips.find((ip) => /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) ||
    ips[0] ||
    '127.0.0.1'
  );
}

function presence() {
  const streaming = sensorsOn && Date.now() - lastTelemetry < 1200;
  return { type: 'presence', online: phones.size > 0, streaming };
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(group, msg) {
  const data = JSON.stringify(msg);
  for (const ws of group) {
    if (ws.readyState === 1) ws.send(data);
  }
}

function attach(wss) {
  wss.on('connection', (ws) => {
    ws.role = null;

    ws.on('message', (buf) => {
      if (buf.length > 20000) return;
      let msg;
      try {
        msg = JSON.parse(buf.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'hello') {
        if (msg.role === 'desk') {
          ws.role = 'desk';
          desks.add(ws);
          send(ws, presence());
        } else if (msg.role === 'phone') {
          ws.role = 'phone';
          phones.add(ws);
          activePhone = ws;
          broadcast(desks, presence());
        }
        return;
      }

      if (ws.role === 'phone' && ws === activePhone) {
        if (msg.type === 'telemetry') {
          lastTelemetry = Date.now();
          sensorsOn = true;
          broadcast(desks, msg);
        } else if (msg.type === 'calibrated') {
          broadcast(desks, msg);
        } else if (msg.type === 'sensors') {
          sensorsOn = Boolean(msg.active);
          if (!sensorsOn) lastTelemetry = 0;
          broadcast(desks, msg);
          broadcast(desks, presence());
        }
        return;
      }

      if (ws.role === 'desk' && msg.type === 'rezero' && activePhone) {
        send(activePhone, { type: 'rezero' });
      }
      if (ws.role === 'desk' && msg.type === 'mode' && activePhone) {
        send(activePhone, { type: 'mode', mode: msg.mode });
      }
    });

    ws.on('close', () => {
      desks.delete(ws);
      if (phones.delete(ws)) {
        if (activePhone === ws) {
          activePhone = [...phones].at(-1) || null;
          if (!activePhone) {
            sensorsOn = false;
            lastTelemetry = 0;
          }
        }
        broadcast(desks, presence());
      }
    });
  });
}

function loadOrCreateCert(ips) {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const certPath = path.join(CERT_DIR, 'cert.pem');
  const keyPath = path.join(CERT_DIR, 'key.pem');
  const metaPath = path.join(CERT_DIR, 'meta.json');
  const id = [...ips, '127.0.0.1'].sort().join(',');

  if (fs.existsSync(certPath) && fs.existsSync(keyPath) && fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta.id === id) {
        return {
          cert: fs.readFileSync(certPath),
          key: fs.readFileSync(keyPath),
        };
      }
    } catch {
      /* regenerate */
    }
  }

  console.log('Creating a local certificate so your phone can use motion sensors…');
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    ...ips.map((ip) => ({ type: 7, ip })),
  ];
  const pems = selfsigned.generate([{ name: 'commonName', value: 'lumen.local' }], {
    keySize: 2048,
    days: 825,
    algorithm: 'sha256',
    extensions: [
      { name: 'basicConstraints', cA: true },
      {
        name: 'keyUsage',
        digitalSignature: true,
        keyEncipherment: true,
      },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames },
    ],
  });
  fs.writeFileSync(certPath, pems.cert);
  fs.writeFileSync(keyPath, pems.private);
  fs.writeFileSync(metaPath, JSON.stringify({ id }));
  return { cert: pems.cert, key: pems.private };
}

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/session', async (_req, res) => {
  const ips = lanIPv4s();
  const ip = preferredIp(ips);
  const phoneUrl = `https://${ip}:${HTTPS_PORT}/phone`;
  let qr = '';
  try {
    qr = await QRCode.toDataURL(phoneUrl, {
      margin: 1,
      width: 360,
      color: { dark: '#06241e', light: '#ffffff' },
    });
  } catch {
    qr = '';
  }
  res.json({
    phoneUrl,
    computerUrl: `http://localhost:${HTTP_PORT}`,
    qr,
    https: httpsReady,
    lan: ip !== '127.0.0.1',
  });
});

app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three')));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/phone', (req, res, next) => {
  if (req.originalUrl.startsWith('/phone/')) return next();
  res.redirect(302, '/phone/');
});

const httpServer = http.createServer(app);
attach(new WebSocketServer({ server: httpServer }));

httpServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${HTTP_PORT} is already in use. Stop the other process or set PORT.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  const ips = lanIPv4s();
  const ip = preferredIp(ips);
  console.log('');
  console.log('LUMEN motion link');
  console.log(`  Computer   http://localhost:${HTTP_PORT}`);
  console.log(`  Phone      https://${ip}:${HTTPS_PORT}/phone`);
  console.log('');
  console.log('Open the computer link in this browser.');
  console.log('On your phone, scan the code on that page. Accept the certificate once.');
  console.log('Keep both devices on the same Wi-Fi.');
  console.log('');
});

try {
  const ips = lanIPv4s();
  const creds = loadOrCreateCert(ips);
  const httpsServer = https.createServer(creds, app);
  attach(new WebSocketServer({ server: httpsServer }));
  httpsServer.on('error', (err) => {
    console.error('HTTPS server failed:', err.message);
  });
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    httpsReady = true;
  });
} catch (err) {
  console.error('Could not start HTTPS. Phone motion sensors need it.');
  console.error(err.message);
}
