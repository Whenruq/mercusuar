// Measure a recorded video file with the SmartSpectra SDK useFile input.
// Usage: set the SmartSpectra key in the environment, then run with a video path.
// Prints a JSON summary: sample count, mean pulse, mean breathing rate,
// debounced blink triggers, validation code counts, and errors.
// Add --verbose to also print one JSON snapshot per line as they arrive.
// This is the honest way to verify the SDK on a recorded face clip before
// a live demo. Without a key it stops with a clear message, never a result.

import { existsSync } from 'node:fs';
import { extractSnapshot, hasAnySignal } from '../src/snapshot.js';
import { summarizeSnapshots } from '../src/measure-summary.js';
import { validationGuidance } from '../src/validation.js';

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run measure-file -- path/to/face-video.mp4 [--verbose]');
  process.exit(2);
}
if (!existsSync(file)) {
  console.error(`File not found: ${file}`);
  process.exit(2);
}
if (!process.env.SMARTSPECTRA_API_KEY) {
  console.error('SMARTSPECTRA_API_KEY is not set, so no measurement was made. Register free at physiology.presagetech.com, then rerun with the key in the server environment. Mercusuar does not fake a signal.');
  process.exit(2);
}

const { SmartSpectraSDK, breathingMetrics, cardioMetrics, faceMetrics, decodeMetrics } =
  await import('@smartspectra/node-sdk');

const snapshots = [];
const errors = [];
const validationCounts = {};

const sdk = new SmartSpectraSDK({
  apiKey: process.env.SMARTSPECTRA_API_KEY,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
  enableTelemetry: false,
});
sdk.on('metrics', (buf, timestampUs) => {
  const snapshot = extractSnapshot(decodeMetrics(buf));
  if (hasAnySignal(snapshot)) {
    const stamped = { timestampMs: Number(timestampUs) / 1000, ...snapshot };
    snapshots.push(stamped);
    if (verbose) console.log(JSON.stringify(stamped));
  }
});
sdk.on('validationStatus', (code, timestampUs, hint) => {
  validationCounts[code] = (validationCounts[code] || 0) + 1;
  if (verbose) {
    console.error(JSON.stringify({ validation: code, guidance: validationGuidance(code, hint || '') }));
  }
});
sdk.on('error', (code, message) => {
  errors.push({ code, message: String(message || '') });
});
sdk.useFile(file);
sdk.start();
sdk.waitUntilComplete();
await sdk.destroy();

console.log(JSON.stringify(summarizeSnapshots(snapshots, errors, validationCounts), null, 2));
if (errors.length > 0) process.exitCode = 1;
