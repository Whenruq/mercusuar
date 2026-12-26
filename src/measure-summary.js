// Summary statistics for the recorded file verification path.
// Pure functions over real SDK snapshots. Nothing here invents a sample.

import { BlinkDebouncer } from './game.js';

export function summarizeSnapshots(snapshots, errors = [], validationCounts = {}) {
  const pulse = snapshots.map((s) => s.pulseRate).filter((v) => v != null);
  const breathing = snapshots.map((s) => s.breathingRate).filter((v) => v != null);
  const debouncer = new BlinkDebouncer();
  let blinkTriggers = 0;
  for (const s of snapshots) {
    if (debouncer.feed(s.blinking === true, s.timestampMs ?? 0)) blinkTriggers += 1;
  }
  const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
  return {
    samples: snapshots.length,
    pulseSamples: pulse.length,
    meanPulseRate: mean(pulse),
    breathingSamples: breathing.length,
    meanBreathingRate: mean(breathing),
    blinkTriggers,
    validationCounts,
    errors,
  };
}
