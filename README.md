# Mercusuar

A 3D lighthouse game for Android driven by live Presage SmartSpectra signals, rendered with the Babylon.js game engine. After you press Start, the shift plays hands free.

You are the lighthouse keeper on the Semarang coast. Boats cross a dark sea toward a reef. Your breathing controls the fog, slow and steady breathing thins it while fast breathing thickens it. A blink flashes the lamp, and a boat inside the beam while the fog is thin enough is guided home for points. Your pulse sets the sea state against the first pulse the SDK measures in the session, from glassy to rough. Talking pauses new boats, because a keeper mid sentence should not be punished with traffic.

Mercusuar is the Indonesian word for lighthouse.

Built for the Presage SmartSpectra SDK Challenge, Round Two. Entered for Best Game or Interactive Experience and Best Accessibility or Wellbeing Use.

**Demo:** [demo/mercusuar-demo.mp4](demo/mercusuar-demo.mp4), 77 seconds on a real phone, live breathing, pulse, and blink readouts, fog thinning as breathing slows, storm, lightning, and waterspout weather.

## Proven path: Android

The live proof comes from the Android app in [`android/`](android/), using the official SmartSpectra Android SDK `com.presagetech:smartspectra:3.5.0` on a phone with Android 9 or newer. The SDK runs on the phone and contacts Presage directly to validate your API key and subscription.

1. Open the `android/` folder in Android Studio, let it sync, and run the app on your phone, or build the debug APK from the same project and install it.
2. Paste your own free API key from https://physiology.presagetech.com into the password field on the phone. No key is bundled in the source or the APK.
3. Tick the consent box and press Start, then grant Android's camera permission.
4. Sit where your face and upper chest are visible in decent light. The readouts stay as dashes until the SDK produces real values.

Your key is stored only in the app's private storage on that phone so repeat sessions do not need re-pasting, and a Forget saved key button wipes it. The key never reaches the game page.

## Why it plays differently

Most camera vitals demos show numbers and ask you to calm down. Mercusuar turns four live signals into separate game systems that argue with each other. Breathing gates what you can see. Blinking is your only verb, and it works hands free after Start. Pulse changes the water you are watching. Talking holds the traffic. Nothing moves until a real breathing signal arrives, so the game cannot be played on invented numbers, and the screen says so while it waits.

## The 3D scene

The game world is a real time 3D scene built with Babylon.js 9.40.0, pinned exactly and bundled in the app, so the game runs the exact engine that was tested with no CDN in the loop. Babylon.js is a full game engine under the Apache 2.0 license, with WebGL2 rendering, particles, and a scene graph, which is why it carries the game instead of a 2D canvas.

The scene renders only game state. Night sea with displaced waves, a striped lighthouse on rocks with two rotating volumetric style light beams, exponential fog whose density is the breathing signal, sail boats with lanterns that bob and pitch with the sea state, reef spray particles, stars, moon, and the Semarang town lights on the far shore. Weather moves through the shift, clear, fog, rain, storm, lightning, snow, and a distant waterspout, each trading visibility or boat speed for a higher points multiplier. Ocean, wind, rain, ship horn, and thunder are procedural audio with a mute toggle, no audio files and no microphone. A blink flares the beam and the spotlight. Guided boats turn and sail home. Before a live signal arrives the sea is empty and an overlay says the fog is waiting.

Phone performance is budgeted, not hoped for. Render resolution caps at 1.5 times CSS pixels and steps down automatically if the frame rate sags. Particle counts are capped, and there are no shadow maps and no post processing. Pinch or use the zoom buttons to frame the boats, and reduce motion stills the sway, the beam sweep, and the spray.

## How the SDK is integrated

The Android app requests the breathing and cardio metric bundles plus blinking, talking, and expressions, with SDK telemetry switched off (`enableTelemetry = false`) and image output disabled (`imageOutputEnabled = false`). The native side reads four signals for the game, breathing rate, pulse rate, blinking, and talking, and passes a small snapshot to the Babylon.js game about ten times a second. Fields the SDK has not produced yet stay missing and show as dashes. They are never filled in with a plausible number.

Blinks pass a 900 millisecond rising edge debounce, so natural blinking and a held closed eye cannot retrigger the lamp. Fog eases toward each measured breathing rate instead of jumping on one noisy sample. SDK validation status becomes plain guidance on screen, closer, further, centre your face, more light, so the player knows what to fix instead of staring at a frozen number. The game rules are pure functions with 14 tests, including one that proves no boat can move or score before a live signal exists.

## Playing

- A shift lasts 90 seconds, and the clock only runs while a live breathing signal exists.
- Boats enter from the left and drift toward the reef on the right. Fog slows them but also hides them.
- Blink to flash the lamp, or tap the large lamp button as an honest alternative. The game names which input you used. A boat inside the lit zone is guided home when fog is at or below 65 percent.
- Points reward clear fog, late rescues, and harder weather, so calm breathing literally pays.
- Talking pauses new boats. Stop talking and traffic resumes.

## Accessibility and wellbeing

- Setup needs a tap and your own API key, but after Start the shift itself plays hands free. Blinking is a full input method, not a novelty.
- A large lamp button and tapping the sea stay available for people who prefer touch.
- The HUD is one slim strip, the signal readouts are labelled as readouts rather than buttons, and a short tutorial explains how to play and what the camera is measuring.
- Reduce motion, guidance text, and a sound mute toggle are built in.
- The lamp flares and fades gently instead of strobing, and status changes are shown in text.
- No score is tied to having a "good" body. The pulse baseline is your own first measured pulse, and breathing targets are wide.

## Consent and data handling

- The camera opens only after the consent checkbox is ticked, Start is pressed, and Android's own camera permission is granted.
- The app itself does not store or record camera frames. Frames are processed on the phone by the SmartSpectra SDK, and the game page receives only the small signal snapshot described above.
- SDK telemetry is disabled with `enableTelemetry = false`, and image output is disabled with `imageOutputEnabled = false`. The SDK still contacts Presage to validate the API key and subscription, which is how the SDK authenticates, so this app does not claim to share nothing with anyone.
- Your key is pasted on the phone and stored only in the app's private storage on that phone. A Forget saved key button wipes it. The key is never bundled in the APK and never reaches the game page.
- Pressing Stop ends the SDK session, clears the numbers, resets the game, and unticks consent, so a new shift needs a fresh tick. Leaving the app ends the session too.
- No accounts, no analytics, no third party AI service. The optional SmartSpectra LLM Insights feature is not used.
- Mercusuar is a game for general wellbeing and play. It makes no diagnosis or treatment claims and is not medical monitoring. SmartSpectra SDK metrics are for general wellness and informational purposes.

## Earlier Node and browser version

The repository also keeps the earlier Node and browser version built first, with the same game rules and a recorded video measurement path. It is kept for reference and is not presented as the live path. The live signal proof in the demo comes from the Android app, where the SDK runs on the phone and talks to Presage directly. Its code lives in `src/`, `public/`, and `scripts/`, and the shared rule tests run with `npm test` on Node.js 20 or newer.

## Project layout

- `android/` the proven Android app, SmartSpectra SDK 3.5.0 on the phone, Babylon.js game in a WebView
- `demo/mercusuar-demo.mp4` the 77 second live demo recorded on a real phone
- `src/game.js` pure game rules, shared by the page and the tests
- `test/game.test.js` rule and snapshot tests, 14 tests
- `src/`, `public/`, `scripts/` the earlier Node and browser version, kept for reference

## License

MIT. Babylon.js is Apache 2.0. The SmartSpectra SDK itself is provided by Presage under its own terms.
