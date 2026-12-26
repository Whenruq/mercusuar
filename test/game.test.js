import test from 'node:test';
import assert from 'node:assert/strict';
import { MercusuarGame, fogFromBreathingRate, seaFromPulse } from '../src/game.js';
import { extractSnapshot } from '../src/snapshot.js';

test('fog follows breathing rate and stays null without a signal', () => {
  assert.equal(fogFromBreathingRate(null), null);
  assert.ok(fogFromBreathingRate(8) < 0.3);
  assert.ok(fogFromBreathingRate(20) > 0.8);
});

test('sea follows pulse drift from the first measured baseline', () => {
  assert.equal(seaFromPulse(null, 70), null);
  assert.equal(seaFromPulse(70, 70).label, 'calm');
  assert.equal(seaFromPulse(90, 70).label, 'rough');
});

test('nothing moves and no boat can be guided before a live signal', () => {
  const game = new MercusuarGame({ random: () => 0.5 });
  game.tick(10);
  assert.equal(game.state().boats.length, 0);
  assert.equal(game.state().timeLeft, 90);
  assert.equal(game.flashLamp('tap').guided, 0);
});

test('slow breathing clears fog and a blink guides a boat in the beam', () => {
  const game = new MercusuarGame({ random: () => 0.5 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: false, talking: false }, 0);
  game.boats.push({ id: 1, progress: 0.7, speed: 0.05 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: true, talking: false }, 5000);
  assert.equal(game.guided, 1);
  assert.ok(game.score > 0);
});

test('fast breathing keeps fog too thick for the lamp', () => {
  const game = new MercusuarGame({ random: () => 0.5 });
  game.applySignal({ breathingRate: 21, pulseRate: 95, blinking: false, talking: false }, 0);
  game.boats.push({ id: 1, progress: 0.7, speed: 0.05 });
  assert.equal(game.flashLamp('tap').reason, 'fog');
  assert.equal(game.guided, 0);
});

test('snapshot extraction keeps missing SDK fields null', () => {
  const snap = extractSnapshot({
    breathing: { rate: [{ value: 9.5 }], upperTrace: [{ value: 0.2 }] },
    cardio: { pulseRate: [{ value: 71 }], hrv: [{ rmssd: 42 }] },
    face: { blinking: [{ detected: true }], talking: [{ detected: false }] },
  });
  assert.equal(snap.breathingRate, 9.5);
  assert.equal(snap.pulseRate, 71);
  assert.equal(snap.hrvRmssd, 42);
  assert.equal(snap.blinking, true);
  const empty = extractSnapshot({});
  assert.equal(empty.breathingRate, null);
  assert.equal(empty.pulseRate, null);
  assert.equal(extractSnapshot(Buffer.from([1, 2, 3])), null);
});

import { fogDensity, boatX, waveAmplitude, LAMP_ZONE_X } from '../public/scene3d.js';

test('3D fog density follows the breathing fog value and waits thick without a signal', () => {
  assert.ok(fogDensity(null) > fogDensity(0.1));
  assert.ok(fogDensity(0.95) > fogDensity(0.35));
  assert.ok(fogDensity(0.05) < 0.01);
});

test('3D boat positions map progress onto the channel and the lit zone matches the rules', () => {
  assert.equal(boatX(0), -6);
  assert.equal(boatX(1), 30);
  assert.equal(LAMP_ZONE_X.min, boatX(0.55));
  assert.equal(LAMP_ZONE_X.max, boatX(0.92));
});

test('3D wave amplitude follows sea state and stays gentle without a pulse', () => {
  assert.ok(waveAmplitude({ label: 'rough', height: 0.9 }) > waveAmplitude({ label: 'calm', height: 0.3 }));
  assert.ok(waveAmplitude(null) < waveAmplitude({ label: 'rough', height: 0.9 }));
});

import { BlinkDebouncer, BLINK_DEBOUNCE_MS } from '../src/game.js';
import { validationGuidance, isValidationOk } from '../src/validation.js';
import { summarizeSnapshots } from '../src/measure-summary.js';

test('blink debounce fires once per deliberate blink inside the cooldown', () => {
  const d = new BlinkDebouncer();
  assert.equal(BLINK_DEBOUNCE_MS, 900);
  assert.equal(d.feed(true, 1000), true); // deliberate blink
  assert.equal(d.feed(true, 1100), false); // eye still closed, no retrigger
  assert.equal(d.feed(false, 1200), false);
  assert.equal(d.feed(true, 1500), false); // natural blink inside cooldown
  assert.equal(d.feed(false, 1600), false);
  assert.equal(d.feed(true, 2000), true); // after cooldown, fires again
  d.reset();
  assert.equal(d.feed(true, 2100), true);
});

test('game lamp follows the debounced blink, tap stays an honest alternative', () => {
  const game = new MercusuarGame({ random: () => 0.5 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: false, talking: false }, 0);
  game.boats.push({ id: 1, progress: 0.7, speed: 0.05 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: true, talking: false }, 1000);
  assert.equal(game.guided, 1);
  game.boats.push({ id: 2, progress: 0.7, speed: 0.05 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: false, talking: false }, 1100);
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: true, talking: false }, 1300);
  assert.equal(game.guided, 1); // second blink inside 900 ms does not fire
  assert.equal(game.flashLamp('tap').guided, 1); // tap still works, labelled
});

test('validation guidance maps documented SDK codes and stays honest on unknown ones', () => {
  assert.match(validationGuidance(0), /looks good/i);
  assert.equal(isValidationOk(0), true);
  assert.match(validationGuidance(1), /No face found/);
  assert.match(validationGuidance(5), /Too dark/);
  assert.match(validationGuidance(13), /too close/);
  assert.match(validationGuidance(14), /too far/);
  assert.match(validationGuidance(99), /code 99/);
  assert.equal(isValidationOk(5), false);
});

test('measure summary counts samples, means, and debounced blink triggers', () => {
  const summary = summarizeSnapshots([
    { timestampMs: 0, pulseRate: 60, breathingRate: 12, blinking: false },
    { timestampMs: 100, pulseRate: 66, breathingRate: 14, blinking: true },
    { timestampMs: 200, pulseRate: null, breathingRate: null, blinking: true },
    { timestampMs: 300, pulseRate: 72, breathingRate: 16, blinking: false },
    { timestampMs: 1500, pulseRate: null, breathingRate: null, blinking: true },
  ], [], { 0: 4, 5: 1 });
  assert.equal(summary.samples, 5);
  assert.equal(summary.meanPulseRate, 66);
  assert.equal(summary.meanBreathingRate, 14);
  assert.equal(summary.blinkTriggers, 2);
  assert.deepEqual(summary.validationCounts, { 0: 4, 5: 1 });
  const empty = summarizeSnapshots([]);
  assert.equal(empty.samples, 0);
  assert.equal(empty.meanPulseRate, null);
});

test('fog eases toward the measured target instead of jumping', () => {
  const game = new MercusuarGame({ random: () => 0.5 });
  game.applySignal({ breathingRate: 8, pulseRate: 68, blinking: false, talking: false }, 0);
  const clear = game.fog;
  game.applySignal({ breathingRate: 21, pulseRate: 68, blinking: false, talking: false }, 1000);
  assert.equal(game.fog, clear); // no jump on one fast sample
  game.tick(0.5);
  assert.ok(game.fog > clear && game.fog < game.fogTarget);
});
