// Mercusuar server.
//
// The browser captures camera frames only after explicit consent, sends
// small JPEG frames to this server over a WebSocket, and this process feeds
// them to the Presage SmartSpectra Node.js SDK through its custom input API
// (useCustomInput + sendFrame). Frames are decoded in memory, handed to the
// SDK, and discarded. Nothing is written to disk, nothing is stored, and
// SDK telemetry is disabled. The API key stays in this process and is read
// from the SMARTSPECTRA_API_KEY environment variable. It is never sent to
// the browser and never logged.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { gzipSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { extractSnapshot, hasAnySignal } from './snapshot.js';
import { validationGuidance, isValidationOk } from './validation.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = join(root, 'public');
const gameModule = join(root, 'src', 'game.js');
// Babylon.js 9.40.0 UMD build, pinned in package.json and served locally so
// the game runs from this repo with no CDN. Gzipped once at startup, about
// 2 MB on the wire for a phone.
const babylonBundle = join(root, 'node_modules', 'babylonjs', 'babylon.js');
let babylonGzip = null;
const PORT = Number(process.env.PORT || 8080);
const API_KEY = process.env.SMARTSPECTRA_API_KEY || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/status') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ sdkKeyConfigured: API_KEY.length > 0, telemetry: 'off', storage: 'none' }));
    return;
  }
  if (url.pathname === '/vendor/babylon.js') {
    try {
      if (!babylonGzip) babylonGzip = gzipSync(await readFile(babylonBundle));
      const acceptsGzip = /gzip/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
        ...(acceptsGzip ? { 'content-encoding': 'gzip' } : {}),
      });
      res.end(acceptsGzip ? babylonGzip : await readFile(babylonBundle));
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Babylon.js bundle missing. Run npm install.');
    }
    return;
  }
  const file = url.pathname === '/'
    ? join(publicDir, 'index.html')
    : url.pathname === '/game.js'
      ? gameModule
      : join(publicDir, normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
});

async function createSdkSession(send) {
  const sdkModule = await import('@smartspectra/node-sdk');
  const { SmartSpectraSDK, PixelFormat, breathingMetrics, cardioMetrics, faceMetrics, decodeMetrics } = sdkModule;
  const sdk = new SmartSpectraSDK({
    apiKey: API_KEY,
    requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
    enableTelemetry: false,
  });
  let lastSentAt = 0;
  sdk.on('metrics', (buf, timestampUs) => {
    const now = Date.now();
    if (now - lastSentAt < 100) return;
    lastSentAt = now;
    const snapshot = extractSnapshot(decodeMetrics(buf));
    if (hasAnySignal(snapshot)) send({ type: 'signal', snapshot, timestampUs: Number(timestampUs) });
  });
  let lastValidationCode = null;
  sdk.on('validationStatus', (code, timestampUs, hint) => {
    if (code === lastValidationCode) return; // guidance repeats; page hears changes
    lastValidationCode = code;
    send({
      type: 'validation',
      code,
      ok: isValidationOk(code),
      hint: hint || '',
      guidance: validationGuidance(code, hint || ''),
    });
  });
  sdk.on('processingStatus', (status) => send({ type: 'processing', status }));
  sdk.on('error', (code, message, retryable) => {
    send({ type: 'sdk-error', code, message: String(message || 'SmartSpectra error'), retryable: Boolean(retryable) });
  });
  sdk.useCustomInput();
  sdk.start();
  return { sdk, PixelFormat };
}

const wss = new WebSocketServer({ server, path: '/signal' });

wss.on('connection', (ws) => {
  let session = null;
  let starting = false;
  const send = (obj) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
  };

  async function teardown() {
    if (!session) return;
    const current = session;
    session = null;
    try { await current.sdk.stopAsync(); } catch { /* already stopped */ }
    try { await current.sdk.destroy(); } catch { /* already destroyed */ }
  }

  ws.on('message', async (data, isBinary) => {
    if (isBinary) {
      if (!session) return;
      try {
        const frame = jpeg.decode(data, { useTArray: true, formatAsRGBA: true });
        if (!frame || !frame.data) return;
        const timestampUs = Number(process.hrtime.bigint() / 1000n);
        session.sdk.sendFrame(
          Buffer.from(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength),
          frame.width,
          frame.height,
          frame.width * 4,
          session.PixelFormat.kRGBA,
          timestampUs,
        );
      } catch (err) {
        send({ type: 'frame-error', message: 'A camera frame could not be decoded and was dropped.' });
      }
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.type === 'start') {
      if (msg.consent !== true) {
        send({ type: 'error', code: 'consent_required', message: 'Camera consent is required before any frame is accepted.' });
        return;
      }
      if (!API_KEY) {
        send({
          type: 'error',
          code: 'no_api_key',
          message: 'No SmartSpectra API key is configured on this server yet. Register free at physiology.presagetech.com, then start the server with SMARTSPECTRA_API_KEY set. No signal will be faked in the meantime.',
        });
        return;
      }
      if (session || starting) return;
      starting = true;
      try {
        session = await createSdkSession(send);
        send({ type: 'started' });
      } catch (err) {
        send({ type: 'error', code: 'sdk_start_failed', message: String(err?.message || err) });
      } finally {
        starting = false;
      }
    }
    if (msg.type === 'stop' || msg.type === 'wipe') {
      // Wipe is the explicit privacy exit: SDK destroyed, nothing buffered
      // on this server survives, consent must be given again to restart.
      await teardown();
      send({ type: msg.type === 'wipe' ? 'wiped' : 'stopped' });
    }
  });

  ws.on('close', () => { teardown(); });
  ws.on('error', () => { teardown(); });
});

server.listen(PORT, () => {
  console.log(`Mercusuar listening on http://localhost:${PORT}`);
  console.log(API_KEY
    ? 'SmartSpectra API key configured. Telemetry off. Frames are processed in memory and discarded.'
    : 'No SMARTSPECTRA_API_KEY set. The page will explain setup and will not fake a signal.');
});
