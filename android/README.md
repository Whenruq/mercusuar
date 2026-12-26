# Mercusuar Android

## v4 (versionCode 4, versionName 1.3) — audio audibility fix

Yusron installed v3: visuals/HUD good, but no sound heard. Two causes,
both fixed audio-only (gameplay/HUD/weather/SDK untouched):

1. Suspended context never resumed. The camera-permission dialog
   pauses the activity right after the Start tap; the page's
   visibilitychange/setPaused path called `audio.stop()`
   (ctx.suspend()) and the return path never called start again, so
   blink-only play stayed silent forever. v4 tracks intent (`wanted`):
   explicit start sets it, Berhenti clears it, pause/hidden only
   suspends, and resume runs on unpause, visibility return, any
   pointerdown, and throttled (~1/s) from the per-frame update while
   the context is not running.
2. Mix mastered below phone-speaker range. Master 0.55 into a
   threshold -18 / ratio 8 compressor; waves/wind/rain/horn mostly
   under 500 Hz; wind and rain were brown noise through band/high-pass
   filters that strip nearly all its energy. v4: master 0.9,
   compressor threshold -12 / ratio 4; waves gain a bandpass ~800 Hz
   surf-hiss layer (white noise) over the low rumble; wind and rain
   fed white noise with gains roughly 2-2.5x (wind cerah 0.02 -> 0.05,
   badai 0.16 -> 0.34; rain hujan 0.05 -> 0.10, badai 0.085 -> 0.16);
   horn peak 0.11 -> 0.25 (saved 0.10 -> 0.22) with added 440/660 Hz
   harmonics and per-oscillator trim; thunder peak 0.5 -> 0.55.
   A soft two-tone chime (660 -> 880 Hz) plays on the first
   successful start per session and on Suara toggle-on, so sound
   being alive is audible confirmation, not a guess.

Signing: same persistent keystore as v3 (see SIGNING-NOTE.md), signer
cert verified identical to v3, so v4 installs as an overlay update:
no uninstall, saved key preserved.

Native Android build of Mercusuar for the Presage SmartSpectra SDK
Challenge. The official SmartSpectra Android SDK runs on the phone and
talks to Presage directly; the game itself is the existing Babylon.js
scene in a WebView, driven only by real SDK signals. Breathing controls the fog, a
blink flashes the lamp, pulse sets the sea state, talking pauses new
boats. Before the first real breathing signal the sea is empty and the
90 second clock does not run. Nothing is faked.

## v3 (versionCode 3, versionName 1.2) — white boats, slim HUD, zoom, audio, weather

Second phone test: live signals worked (Napas 20.7/mnt, Denyut 61 bpm,
Kedip, Bicara, score 192), but at 87% kabut the boats rendered as flat
white slabs, the lighthouse was nearly invisible, and the signal panel,
score boxes, and guidance text covered over half the screen. Yusron
asked for zoom, an explanation of the sensors, ocean/wind/horn audio,
and weather challenges (storm, rain, lightning, snow, tornado).

Root cause of the white slabs: the mist sheets and foam rings used
`StandardMaterial` with `disableLighting` and the default WHITE
`diffuseColor`, so each plane rendered white at material alpha whatever
its texture said. Fix: every emissive/opacity material now sets
`diffuseColor` black with a dark tint; mist sheets moved behind the boat
lane, lowered, and capped at low alpha; scene fog colour darkened to
blue-grey and density capped (max 0.0069); boats, lighthouse, sails,
lanterns, and the yellow zone are fog-exempt with sane non-white base
colours (brown hull, cream sail, red/white tower) so even a texture
upload failure cannot render plain white. Boats scaled up. Verified in
headless previews at kabut 25/87/100% plus badai and tornado:
`preview-v3-fog25.png`, `preview-v3-fog87.png`, `preview-v3-fog100.png`,
`preview-v3-badai.png`, `preview-v3-tornado.png` (SwiftShader, simulated
state in the preview harness only, never in the APK).

v3 changes:

- HUD slim-down: top bar one row (title no longer wraps, status chip,
  compact Cara main / Ulang / Suara on-off), signal readouts default to
  one chip row "Napas · Denyut · Kedip · Bicara" with tap-to-expand
  detail panel, score/time/boats/kabut/laut/cuaca as one slim strip,
  guidance as a fading toast, weather banner toast, camera preview
  72dp wide with tap-to-hide and a "Kamera" chip to restore. The two
  big bottom buttons stay exactly as reachable as v2; their caption
  line was removed.
- Zoom: pinch with two fingers, + / − floating buttons, double-tap to
  reset. Eased camera radius within limits; HUD and buttons unaffected;
  a pinch never triggers the lamp tap.
- Procedural WebAudio, no files, no microphone: ocean waves (filtered
  noise swells), sea wind following weather and fog, rain patter, ship
  horn when a boat enters the lamp zone, warmer short horn when guided
  home, thunder delayed after lightning. Starts from the Start tap
  (first lamp/sea tap resumes if the WebView held it suspended), stops
  on Berhenti/pause, mute toggle in the top bar, compressor-limited
  modest volume.
- Weather challenges rotating during the shift (only while a live
  signal runs the clock; no signal still means no boats, no clock):
  cerah, berkabut, hujan (rain particles, poin x1,5), badai (bigger
  waves, faster boats, x2), petir (lightning flash + delayed thunder,
  x2), salju (snow, slower boats, x1,5), tornado air (rotating
  waterspout far from the lane, fastest boats, x3). Banner announces
  each change; weather never makes boats invisible; particle counts
  capped.
- Cara main updated: zoom, weather, audio, and a plain-Indonesian
  sensor explanation (pulse from tiny face colour changes, breathing
  from chest movement, blink from eyelids, talking from mouth movement;
  poor light/position/movement can empty or skew readings; not a
  medical device).
- Signing: the v2 debug keystore could not be found on this VM, so v3
  uses one new persistent keystore outside the repo (see
  SIGNING-NOTE.md). This one last time, uninstall v2 before installing
  v3; later updates overlay.

## v2 (versionCode 2, versionName 1.1) — real-phone feedback fixes

First phone test feedback: the three bottom boxes were unclear, could
not be pressed, and sat too low / cut off on the phone screen; how to
play was not obvious; visuals looked plain. Root cause of the layout
bug: v1 drew the bottom panel to the physical screen edge in a
full-screen frame with no WindowInsets handling, so on gesture-nav
phones the buttons fell under the navigation/gesture bar.

v2 changes:

- Column layout with WindowInsets padding (status bar top, nav bar
  bottom): top bar, game WebView taking leftover height (weight 1),
  bottom control bar as a real layout child. Controls can never be
  pushed off-screen; setup card scrolls inside the game area.
- Bottom area is now ONE big amber primary button "Nyalakan lampu"
  (64dp) plus "Berhenti" (renamed from "Berhenti + hapus"; it never
  deleted the key), with a caption explaining when to press it.
  "Ulang shift" moved to a small top-bar button.
- Signal readouts (Napas/Denyut/Kedip/Bicara) moved to a compact
  top-left panel captioned "SINYAL TUBUHMU · bukan tombol", visually
  distinct from buttons. HUD score chips moved to the bottom of the
  game area; all HUD layers are pointer-events none.
- "Cara main" tutorial overlay on first launch, reopenable from the
  top bar: 4 short Indonesian steps (sit back face+chest visible;
  slow breathing thins fog; blink or press the yellow button when a
  boat is in the yellow zone; talking pauses new boats, pulse drives
  waves). Guidance line always states the next action.
- Realistic-leaning visuals, still procedural and offline: weathered
  red/white lighthouse texture with salt streaks, lit stairwell
  windows, stone plinth, gallery railing; wet-rock PBR texture with
  foam collars; PBR sea with mottled albedo, moon glitter path;
  gradient sky dome, cratered moon with halo, warm town-light bokeh;
  banded volumetric beam shader with lens glow; layered mist sheets
  whose opacity follows breathing fog; detailed boats (planked hull,
  cabin with lit window, triangular seamed sails, lantern halo, foam
  wake). ACES tone mapping, exposure 1.22. Adaptive DPR tiers,
  delta-time, signal lerp, particle caps unchanged. Responsive
  portrait camera by aspect ratio.
- Headless Chromium screenshot of the scene (SwiftShader, simulated
  signal injected only in the local preview copy, never in the APK):
  `preview-v2.png`. Not emulator- or device-tested; layout math was
  checked for 640/720/800dp-tall screens (top bar ~88dp + bottom bar
  ~124dp + insets, game area takes the rest, buttons always visible).

Why Android instead of the Node server in `../src/server.js`: the native
Node SDK TLS-pins its auth session, so it cannot authenticate from the
build VM through the credential surrogate interception
(`PEER_FAILED_VERIFICATION`, proven 2026-12-25). On the phone there is no
interception and the player types their own key in the app.

## What is in the APK

- `com.presagetech:smartspectra:3.5.0` from Maven Central, minSdk 28,
  compileSdk 36.1, arm64-v8a native library only.
- Babylon.js 9.40.0 (the exact build pinned in `../package.json`,
  `node_modules/babylonjs/babylon.js`, Apache 2.0, license in
  `app/src/main/assets/game/vendor/LICENSE-BABYLON.txt`) bundled in
  assets. No CDN, no network fetch for the game. Scene and rules are
  adapted copies of `../public/scene3d.js` and `../src/game.js` under
  `app/src/main/assets/game/` (classic scripts, Indonesian messages);
  the web version is untouched. Served to the WebView through
  `WebViewAssetLoader` at `https://appassets.androidplatform.net/assets/`
  so asset loading avoids file:// restrictions.
- Permissions: `CAMERA` and `INTERNET` only. No analytics.
- SDK telemetry disabled (`enableTelemetry = false`),
  `imageOutputEnabled = false`, front camera, requested metrics are the
  breathing and cardio bundles plus `BLINKING`, `TALKING`, `EXPRESSIONS`.

## Key and privacy

- No API key is bundled in source or APK. The player pastes their own
  SmartSpectra key into the password field on the phone.
- The key is stored only in the app's private preferences
  (`MODE_PRIVATE` sandbox storage) so repeat demo takes do not need
  re-pasting. "Forget saved key" wipes it. It is sent only to Presage by
  the SDK itself to validate the subscription, and never reaches the
  WebView game page.
- The camera opens only after the consent checkbox is ticked and Start is
  pressed, and Android's own camera permission is granted. Frames are
  processed on device by the SDK; this app does not store or record them.
- The game page receives only a small snapshot about ten times per
  second: breathing rate, pulse rate, blinking, talking. Readouts show an
  em dash until the SDK produces real values.
- Stop + wipe ends the SDK session, clears the numbers, resets the game,
  and revokes consent. Leaving the app does the same.
- A wellbeing game, not medical monitoring.

## Smoothness measures

- Delta-time animation throughout; no frame-count dependence.
- Signal smoothing with exponential lerp on fog density, sea amplitude,
  and lamp flare (fast attack, gentle decay, no strobing), so one noisy
  sample never makes the scene jump. The game rules also ease fog toward
  each measured breathing rate.
- Adaptive quality: Babylon hardware scaling caps effective DPR at 1.5,
  stepping down to 1.25 / 1.0 if FPS stays under 24, back up after
  sustained headroom. Antialiasing on.
- Portrait framing tuned for phones: lighthouse prominent on the left,
  reef on the right, lamp zone centre-right, fog density range capped so
  the scene never washes out to blank grey, strong sea/sky/rock contrast,
  moon, stars, and Semarang town lights as thin instances (one draw
  call), reef spray capped at 140 particles, one displaced sea grid
  (64 x 40) with cached vertex array (no per-frame allocation),
  hemisphere + directional + one spotlight (3 lights), no shadow maps,
  no post-processing, static world matrices frozen where safe.
- HUD DOM writes throttled to 10 Hz and only on change; large
  high-contrast Indonesian HUD and bilingual signal labels
  (Napas/Breathing, Denyut/Pulse, Kedip/Blink, Bicara/Talking) readable
  at arm's length. Rendering pauses when the activity pauses; the screen
  stays awake during a session.

FPS on the actual demo phone is unproven until it runs there; the
adaptive tiers are the safety net, not a guarantee.

## Build

Toolchain used on the build VM (no Java was preinstalled): Amazon
Corretto JDK 17, Android platform 36.1 + build-tools 36.1.0 unpacked
under `~/workspace/tools/android-toolchain/`, Gradle 9.9.4, AGP 9.5.3 with its built-in Kotlin 2.2.10 support
(no separate Kotlin Android plugin; the standalone plugin's Gradle
internal-API accessor did not match any Gradle tried on that VM:
8.14.3, 9.2.1, or 9.9.4). RAM on that VM is very tight, so `gradle.properties` caps
the build JVM (`-Xmx512m`, serial GC, one worker, Kotlin in-process) and
the build runs `--no-daemon` with `GRADLE_OPTS` matching
`org.gradle.jvmargs` exactly, which keeps Gradle in-process; the daemon
fork/client loopback socket is blocked in that VM. Java TCP egress is
also blocked there (only curl/python through the proxy work), so
dependencies were pre-fetched with curl into a local Maven layout at
`~/workspace/tools/android-toolchain/local-maven` and Gradle builds
`--offline` against it via the `MERCUSUAR_LOCAL_MAVEN` env var read in
`settings.gradle.kts`; `android.aapt2FromMavenOverride` points at the
build-tools aapt2 for the same reason. On a normal machine plain
`./gradlew :app:assembleDebug` with a local `local.properties`
(`sdk.dir=...`) and normal network is enough; delete the aapt2 override
line if your SDK path differs.

```bash
export JAVA_HOME=<jdk17>
export ANDROID_HOME=<android-sdk>
export MERCUSUAR_LOCAL_MAVEN=<local-maven-dir>   # build VM only
export GRADLE_OPTS="-Xms64m -Xmx512m -XX:MaxMetaspaceSize=320m -XX:+UseSerialGC -Dfile.encoding=UTF-8"
gradle --no-daemon :app:assembleDebug --offline  # drop --offline on a normal machine
# APK: app/build/outputs/apk/debug/app-debug.apk
```

## Cara install dan main (langkah di HP)

1. Hapus dulu Mercusuar v2 dari HP (tanda tangan v3 beda, sekali ini saja; kunci tersimpan ikut terhapus, tempel ulang kunci yang sama). Lalu salin `mercusuar-debug-v3.apk` ke HP lalu buka file-nya. Izinkan
   "install dari sumber ini" / aplikasi tidak dikenal untuk file manager
   kamu saat Android bertanya. Ini build debug untuk sideload.
2. Buka Mercusuar. Kamu akan melihat laut malam 3D di belakang kartu
   setup, status "Diam" di atas.
3. Tempel kunci API SmartSpectra dari physiology.presagetech.com ke
   kolom kata sandi (tombol "Lihat" untuk mengecek isi kolom), centang
   kotak persetujuan, lalu tekan "Simpan kunci + mulai kamera".
4. Izinkan akses kamera. Kartu setup hilang; pratinjau kameramu muncul
   di kanan atas, panel sinyal (Napas, Denyut, Kedip, Bicara — itu
   bacaan, bukan tombol) di kiri atas, dan di bawah cuma dua tombol
   besar: kuning "Nyalakan lampu" dan "Berhenti". "Ulang shift" dan
   "Cara main" ada di bilah atas.
5. Sandarkan HP, duduk agak mundur sampai wajah dan dada atas terlihat
   dengan cahaya cukup. Status berubah "Menyiapkan" lalu "Berjalan".
   Panduan di atas memberi tahu kalau harus lebih dekat, menengahkan
   wajah, menambah cahaya, dan sebagainya.
6. Angka tetap "—" sampai SDK mengukur nilai asli, biasanya beberapa
   detik. Begitu napas terbaca, pesan menunggu hilang, kabut mengikuti
   napasmu, kapal mulai menyeberang, dan hitungan shift 90 detik jalan.
   Bernapas pelan untuk menipiskan kabut, berkedip untuk menyalakan
   lampu saat kapal ada di zona sorotan, atau ketuk laut / tombol
   "Nyalakan lampu" sebagai cara lain. Bicara menghentikan kapal baru.
7. "Berhenti" mengakhiri sesi dan kembali ke kartu setup dengan
   centang persetujuan kosong. Kunci tersimpan tetap di HP untuk take
   berikutnya, kecuali kamu tekan "Hapus kunci tersimpan".

Cara main singkat: (1) sandarkan HP, wajah + dada atas terlihat,
cahaya cukup; (2) napas pelan teratur menipiskan kabut; (3) kapal
masuk zona sorot kuning → kedipkan mata atau tekan tombol kuning
"Nyalakan lampu" untuk menyelamatkannya; (4) bicara menghentikan
kapal baru, denyut mengatur ombak. Shift 90 detik.

Permissions in the built APK: CAMERA and INTERNET, plus the
app-defined signature permission
`com.mercusuar.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` that
AndroidX declares for protected dynamic receivers. The
ACCESS_NETWORK_STATE permission AndroidX/media3 would add is removed
in the manifest. No other permissions.

## Honest status

Built and verified as an APK package on the build VM (badging,
permissions, ABIs, size, hash, no bundled secrets). Live SmartSpectra
signals, camera preview behaviour, and FPS are **not** proven until the
app runs on a real phone with a real key; that first run is the test.
If startup fails with an authentication error, the app shows the SDK
error on the setup card; check the key was copied completely and the
account has SmartSpectra access, plus the phone has internet for the
SDK's key validation.
