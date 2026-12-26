import { MercusuarGame } from '/game.js';
import { createScene } from '/scene3d.js';

const $ = (id) => document.getElementById(id);
const game = new MercusuarGame();
let ws = null;
let stream = null;
let frameTimer = null;
let lastTick = performance.now();
let audio = null;

const capture = document.createElement('canvas');
capture.width = 480;
capture.height = 270;
const captureCtx = capture.getContext('2d');

fetch('/api/status')
  .then((r) => r.json())
  .then((status) => {
    if (!status.sdkKeyConfigured) {
      $('setup-note').textContent = 'This server has no SmartSpectra API key yet, so the shift cannot start. Register free at physiology.presagetech.com and restart the server with SMARTSPECTRA_API_KEY set. Until then the sea stays empty on purpose. Mercusuar does not fake a signal.';
    }
  })
  .catch(() => {});

$('consent').addEventListener('change', (e) => { $('start').disabled = !e.target.checked; });
$('reduced-motion').addEventListener('change', () => {});
$('large-text').addEventListener('change', (e) => document.body.classList.toggle('large-text', e.target.checked));

function beep(freq) {
  if (!$('sound').checked) return;
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.35);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.36);
}

function fmt(value, unit, digits = 0) {
  return value == null ? 'not measured yet' : `${value.toFixed(digits)} ${unit}`;
}

function showSignal(s) {
  $('sig-breathing').textContent = fmt(s.breathingRate, 'breaths/min', 1);
  $('sig-pulse').textContent = fmt(s.pulseRate, 'beats/min');
  $('sig-hrv').textContent = fmt(s.hrvRmssd, 'ms');
  $('sig-blink').textContent = s.blinking == null ? 'not measured yet' : (s.blinking ? 'blink detected' : 'eyes open');
  $('sig-talking').textContent = s.talking == null ? 'not measured yet' : (s.talking ? 'talking, new boats pause' : 'quiet');
}

function wipeSignals() {
  for (const id of ['sig-breathing', 'sig-pulse', 'sig-hrv', 'sig-blink', 'sig-talking']) {
    $(id).textContent = 'not measured yet';
  }
  $('validation').textContent = '';
}

async function start() {
  $('start').disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 } },
      audio: false,
    });
  } catch (err) {
    $('setup-note').textContent = `Camera did not open: ${err.message}. Check the browser camera permission and try again.`;
    $('start').disabled = !$('consent').checked;
    return;
  }
  $('preview').srcObject = stream;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/signal`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(JSON.stringify({ type: 'start', consent: true }));
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'started') {
      $('setup-note').textContent = 'SmartSpectra session running. Sit where your face and chest are visible, then breathe slowly.';
      $('stop').disabled = false;
      $('flash').disabled = false;
      $('restart').disabled = false;
      frameTimer = setInterval(sendFrame, 1000 / 15);
    }
    if (msg.type === 'signal') {
      showSignal(msg.snapshot);
      const before = game.guided;
      game.applySignal(msg.snapshot, performance.now());
      if (game.guided > before) beep(880);
    }
    if (msg.type === 'validation') {
      const text = msg.guidance || (msg.hint ? `SDK guidance: ${msg.hint}` : '');
      if ($('validation').textContent !== text) $('validation').textContent = text;
      $('validation').classList.toggle('ok', msg.ok === true);
    }
    if (msg.type === 'error' || msg.type === 'sdk-error') {
      $('setup-note').textContent = msg.message;
      stop(false);
    }
  };
  ws.onclose = () => { if (frameTimer) stop(false); };
}

function sendFrame() {
  if (!ws || ws.readyState !== WebSocket.OPEN || $('preview').readyState < 2) return;
  captureCtx.drawImage($('preview'), 0, 0, capture.width, capture.height);
  capture.toBlob(async (blob) => {
    if (blob && ws && ws.readyState === WebSocket.OPEN) ws.send(await blob.arrayBuffer());
  }, 'image/jpeg', 0.72);
}

function stop(notifyServer = true, wipe = false) {
  if (frameTimer) clearInterval(frameTimer);
  frameTimer = null;
  if (ws && notifyServer && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: wipe ? 'wipe' : 'stop' }));
  }
  if (ws) ws.close();
  ws = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $('preview').srcObject = null;
  game.reset();
  wipeSignals();
  $('stop').disabled = true;
  $('flash').disabled = true;
  $('restart').disabled = true;
  if (wipe) {
    // Consent is revoked too: the next shift needs a fresh tick and Start.
    $('consent').checked = false;
    $('start').disabled = true;
    $('setup-note').textContent = 'Session wiped. Camera closed, SDK session destroyed, numbers cleared, and consent revoked. Tick the box again to start a new shift.';
  } else {
    $('start').disabled = !$('consent').checked;
    $('setup-note').textContent = 'Session stopped. Camera closed and numbers wiped.';
  }
}

$('start').addEventListener('click', start);
$('stop').addEventListener('click', () => stop(true, true));
$('restart').addEventListener('click', () => { game.reset(); });
$('flash').addEventListener('click', () => {
  const result = game.flashLamp('tap');
  if (result.guided) beep(660);
});
document.addEventListener('keydown', (e) => {
  if (e.target !== document.body) return;
  if (e.code === 'Space' && !$('flash').disabled) {
    e.preventDefault();
    $('flash').click();
  }
  if ((e.key === 'w' || e.key === 'W') && !$('stop').disabled) {
    stop(true, true); // W wipes the session and revokes consent
  }
});

const scene3d = createScene($('sea'), { reducedMotion: () => $('reduced-motion').checked });

function loop(now) {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  game.tick(dt);
  const s = game.state();
  $('waiting').hidden = s.fog != null;
  $('hud-time').textContent = `${s.timeLeft}s`;
  $('hud-score').textContent = String(s.score);
  $('hud-guided').textContent = String(s.guided);
  $('hud-fog').textContent = s.fog == null ? 'no signal' : `${Math.round(s.fog * 100)}%`;
  $('hud-sea').textContent = s.sea ? s.sea.label : 'no signal';
  $('message').textContent = s.message;
  scene3d.update(s, dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
