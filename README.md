# Mercusuar

A hands free 3D lighthouse game driven by live Presage SmartSpectra signals, rendered with the Babylon.js game engine.

You are the lighthouse keeper on the Semarang coast. Boats cross a dark sea toward a reef. Your breathing controls the fog, slow and steady breathing thins it while fast breathing thickens it. A blink flashes the lamp, and a boat inside the beam while the fog is thin enough is guided home for points. Your pulse sets the sea state against the first pulse the SDK measures in the session, from glassy to rough. Talking pauses new boats, because a keeper mid sentence should not be punished with traffic.

Mercusuar is the Indonesian word for lighthouse.

Built for the Presage SmartSpectra SDK Challenge, Round Two. Entered for Best Game or Interactive Experience and Best Accessibility or Wellbeing Use.

**Demo:** [demo/mercusuar-demo.mp4](demo/mercusuar-demo.mp4), 77 seconds on a real phone, live breathing, pulse, and blink readouts, fog thinning as breathing slows, storm, lightning, and waterspout weather.

**Proven path:** the Android app in [`android/`](android/), using the official SmartSpectra Android SDK `com.presagetech:smartspectra:3.5.0`. Install the debug APK you build from that project, paste your own free API key from physiology.presagetech.com on the phone, tick consent, and press Start. No key is bundled. The Node and browser version below is the earlier build with the same game rules, kept for reference; the live proof comes from Android.

## Why it plays differently

Most camera vitals demos show numbers and ask you to calm down. Mercusuar turns four live signals into separate game systems that argue with each other. Breathing gates what you can see. Blinking is your only verb, and it works hands free. Pulse changes the water you are watching. Nothing moves until a real breathing signal arrives, so the game cannot be played on invented numbers, and the page says so while it waits.

## The 3D scene

The game world is a real time 3D scene built with Babylon.js 9.40.0, pinned exactly in `package.json` and served by this server from `node_modules` at `/vendor/babylon.js`, gzipped to about 2 MB. No CDN is contacted at runtime, so judges run the same engine build from the repo. Babylon.js is a full game engine under the Apache 2.0 license, with WebGL2 rendering, particles, and a scene graph, which is why it carries the game instead of a 2D canvas.

`public/scene3d.js` renders only game state. Night sea with displaced waves, a striped lighthouse on rocks with two rotating volumetric style light beams, exponential fog whose density is the breathing signal, sail boats with lanterns that bob and pitch with the sea state, reef spray particles, stars, moon, and the Semarang town lights on the far shore. A blink flares the beam and the spotlight. Guided boats turn and sail home. Before a live signal arrives the sea is empty and an overlay says the fog is waiting.

Phone performance is budgeted, not hoped for. Render resolution caps at 1.5 times CSS pixels and steps down automatically if the frame rate stays under 24. The sea is one 64 by 40 vertex grid, particles stay under 500, there are three lights, no shadow maps, and no post processing. Dragging orbits the camera within limits, and reduce motion stills the sway, the beam sweep, and the spray.

## How the SDK is integrated

There is no browser build of the SmartSpectra SDK. The official platforms are Android, iOS, Node.js and Electron, C++, and .NET. So Mercusuar splits the work honestly:

1. The browser asks for explicit camera consent, then captures small JPEG frames at 15 frames per second with `getUserMedia`. This works in desktop Chrome on localhost and in Android Chrome over HTTPS.
2. Frames travel over a WebSocket to the Node server in `src/server.js`.
3. The server decodes each frame in memory and pushes it into `@smartspectra/node-sdk` through the documented custom input path, `useCustomInput()` plus `sendFrame()` with `PixelFormat.kRGBA` and monotonic microsecond timestamps.
4. The SDK is created with the breathing, cardio, and face metric bundles and `enableTelemetry: false`.
5. Every `metrics` event is decoded with `decodeMetrics()`. `src/snapshot.js` reads breathing rate, chest and abdomen traces, pulse rate, HRV RMSSD, blinking, and talking using the field names from the official Node.js metrics guide. Fields the SDK did not produce stay null and render as "not measured yet".
6. Snapshots stream back to the page about ten times per second and drive the game rules in `src/game.js`, which are pure functions covered by tests.

A second path verifies the SDK without a live camera. `scripts/measure-file.mjs` runs the documented `useFile()` input on a recorded video and prints a JSON summary: sample count, mean pulse, mean breathing rate, debounced blink triggers, validation code counts, and errors. Add `--verbose` for one JSON snapshot per line. Without a key it stops with a clear message and no result.

## Setup

Requirements: Node.js 20 or newer. The Node SDK supports macOS Apple Silicon, Linux x64 and ARM64 with glibc 2.35 or newer, and Windows x64. Note that `npm install` downloads the native runtime for every supported platform, a few hundred megabytes in total. That is expected SDK behavior, documented by Presage.

```bash
git clone <this repository>
cd mercusuar
npm install
npm test
```

Get a free API key:

1. Register at https://physiology.presagetech.com
2. Copy the API key from the developer portal.
3. Challenge participants can redeem the promo code from the challenge page for two free months of Premium. The account returns to Free afterwards with no charge.

Run it:

```bash
SMARTSPECTRA_API_KEY=your_key_here npm start
```

Open http://localhost:8080, tick the consent box, and press Start. Sit where your face and chest are visible in decent light. SDK validation codes are translated into plain guidance on the page, closer, further, centre your face, more light, announced through a live region. Unknown codes are shown with their raw value, never guessed.

Without a key the server still runs and the page explains setup, but the shift refuses to start. That refusal is deliberate. Mercusuar never fakes a signal.

Verify on a recorded clip instead:

```bash
SMARTSPECTRA_API_KEY=your_key_here npm run measure-file -- path/to/face-video.mp4
```

## Playing

- A shift lasts 90 seconds, and the clock only runs while a live breathing signal exists.
- Boats enter from the left and drift toward the reef on the right. Fog slows them but also hides them.
- Blink, tap the button, or press space to flash the lamp. Blinks pass a 900 millisecond rising edge debounce, so natural blinking and a held closed eye cannot retrigger the lamp. A boat inside the lit zone is guided home when fog is at or below 65 percent. Fog eases toward each measured breathing rate instead of jumping on one noisy sample.
- Points reward clear fog and late rescues, so calm breathing literally pays.
- Talking pauses new boats. Stop talking and traffic resumes.

## Accessibility and wellbeing

- Hands free play after Start. Blinking is a full input method, not a novelty.
- The tap button and space bar remain available, and the game names which input you used.
- Reduce motion, large text, and optional sound cues are built in. Sound is off by default.
- The lamp fades gently instead of strobing, and every status change is announced in text through a live region.
- No score is tied to having a "good" body. The pulse baseline is your own first measured pulse, and breathing targets are wide.

## Consent and data handling

- The camera opens only after the consent checkbox is ticked and Start is pressed. The server also rejects any session that arrives without consent, so the gate is enforced on both sides.
- Frames go only to the Mercusuar server the player connected to. They are decoded in memory, handed to the SDK, and discarded. Nothing is written to disk, recorded, or shared by this app.
- SDK telemetry is disabled with `enableTelemetry: false`. Per Presage documentation, telemetry would otherwise send session summaries and device readiness reports, never raw video or measured vitals. The SDK still contacts Presage to validate the API key and subscription.
- The API key lives only in the server environment. It is never sent to the browser and never logged.
- Stop and wipe session, or the W key, closes the camera, destroys the SDK session, wipes the numbers from the page, and revokes consent, so a new shift needs a fresh tick. Closing the tab tears the session down on the server.
- No accounts, no analytics, no third party AI service. The optional SmartSpectra LLM Insights feature is not used.
- Mercusuar is a game for general wellbeing and play. It makes no diagnosis or treatment claims and is not medical monitoring. SmartSpectra SDK metrics are for general wellness and informational purposes.

## Project layout

- `src/server.js` HTTP server, WebSocket frame intake, SDK session lifecycle
- `src/snapshot.js` decoded metrics payload to game snapshot
- `src/validation.js` SDK validation codes to plain language guidance
- `src/measure-summary.js` recorded file summary statistics
- `src/game.js` pure game rules, shared by the page and the tests
- `public/` the page, styles, signal client, and the Babylon.js 3D scene in `scene3d.js`
- `scripts/measure-file.mjs` recorded video verification through `useFile()`
- `test/game.test.js` rule and snapshot tests

## License

MIT. Babylon.js is Apache 2.0. The SmartSpectra SDK itself is provided by Presage under its own terms.
