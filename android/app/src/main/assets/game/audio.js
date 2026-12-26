// Mercusuar procedural audio, WebAudio only. No audio files, no
// microphone: every sound is synthesized from noise buffers and
// oscillators, so it works offline inside the APK. Talking detection
// stays camera/SDK based; this module never requests mic permission.
//
// Sounds: ocean waves (low rumble + audible surf hiss, slow swells),
// sea wind (band-passed noise following weather + fog), rain patter,
// ship horn when a boat enters the lamp zone, a warmer short horn when
// a boat is guided home, thunder after lightning, and a soft two-tone
// chime the first time audio successfully starts (and on Suara toggle
// on) so the player knows sound is alive.
//
// v4 audibility fixes after Yusron heard nothing on his phone:
// 1. Resume robustness. The camera-permission dialog pauses the
//    activity, which suspended the AudioContext, and nothing resumed
//    it if the player only blinked. Now `wanted` tracks intent:
//    start() sets it, stop() (Berhenti) clears it, suspend() (pause /
//    page hidden) keeps it, and resumeIfWanted() runs on unpause,
//    visibility return, any pointerdown, and throttled from the
//    per-frame update while the context is not running.
// 2. Phone-speaker mix. v3 was mastered for headphones: master 0.55
//    into a hard compressor, waves/wind/rain/horn mostly below
//    500 Hz where small speakers reproduce almost nothing, and wind
//    and rain were brown noise pushed through band/high-pass filters
//    that strip nearly all of its energy. v4 raises the master,
//    softens the compressor, gives waves a mid surf layer, feeds
//    wind/rain/surf white noise, raises their gains, and adds
//    440/660 Hz harmonics to the horn.
(function () {
  var MASTER_LEVEL = 0.9;
  var ctx = null;
  var master = null;
  var wavesGain = null;
  var surfGain = null;
  var windGain = null;
  var windFilter = null;
  var rainGain = null;
  var muted = false;
  var wanted = false;      // player intent: sound should be playing
  var chimeDone = false;   // first-start chime already played
  var lastResumeTry = 0;

  // Brown-ish noise: soft low rumble for the wave body and thunder.
  function brownNoiseBuffer(seconds) {
    var buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    var last = 0;
    for (var i = 0; i < data.length; i += 1) {
      var white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  // White noise: keeps its energy through band/high-pass filters, so
  // surf hiss, wind, and rain are actually audible on a phone speaker.
  function whiteNoiseBuffer(seconds) {
    var buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < data.length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }
    return buffer;
  }

  function loopNoise(buffer, filterType, freq, q) {
    var source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    var gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master);
    source.start();
    return { filter: filter, gain: gain };
  }

  function swellLfo(freq, depth, target) {
    var lfo = ctx.createOscillator();
    lfo.frequency.value = freq;
    var depthGain = ctx.createGain();
    depthGain.gain.value = depth;
    lfo.connect(depthGain).connect(target);
    lfo.start();
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    var compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.ratio.value = 4;
    compressor.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_LEVEL;
    master.connect(compressor);

    var brown = brownNoiseBuffer(4);
    var white = whiteNoiseBuffer(4);
    // Waves, low layer: rumble swelling on a slow LFO, like surf on
    // the reef. Kept for body on headphones/bigger speakers.
    var waves = loopNoise(brown, 'lowpass', 420, 0.4);
    wavesGain = waves.gain;
    wavesGain.gain.value = 0.2;
    swellLfo(0.09, 0.08, wavesGain.gain);
    swellLfo(0.023, 90, waves.filter.frequency);
    // Waves, surf layer: mid hiss a phone speaker can reproduce,
    // swelling slightly out of phase with the rumble.
    var surf = loopNoise(white, 'bandpass', 800, 0.45);
    surfGain = surf.gain;
    surfGain.gain.value = 0.085;
    swellLfo(0.07, 0.035, surfGain.gain);
    swellLfo(0.031, 160, surf.filter.frequency);
    // Wind: band-passed white noise, level and pitch follow weather.
    var wind = loopNoise(white, 'bandpass', 650, 0.55);
    windGain = wind.gain;
    windFilter = wind.filter;
    windGain.gain.value = 0.05;
    // Rain patter: bright white noise, only during rain/storm/petir.
    var rain = loopNoise(white, 'highpass', 1800, 0.3);
    rainGain = rain.gain;
    rainGain.gain.value = 0;
  }

  // Resume if needed; returns a promise that resolves true when the
  // context is actually running. Never throws.
  function ensureRunning() {
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === 'running') return Promise.resolve(true);
    try {
      return ctx.resume().then(
        function () { return ctx.state === 'running'; },
        function () { return false; });
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  // Soft two-tone confirmation (660 -> 880 Hz) so the player hears
  // that sound is alive. Only on first successful start per session
  // and on Suara toggle-on; never on routine resumes.
  function chime() {
    if (!ctx || muted) return;
    ensureRunning().then(function (running) {
      if (!running || muted) return;
      try {
        var now = ctx.currentTime;
        [660, 880].forEach(function (freq, i) {
          var osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          var gain = ctx.createGain();
          var t0 = now + i * 0.16;
          gain.gain.setValueAtTime(0, t0);
          gain.gain.linearRampToValueAtTime(0.14, t0 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
          osc.connect(gain).connect(master);
          osc.start(t0);
          osc.stop(t0 + 0.45);
        });
      } catch (e) { /* decoration only */ }
    });
  }

  function horn(freqs, seconds, peak, cutoff) {
    if (!ctx || muted || !wanted) return;
    ensureRunning();
    var now = ctx.currentTime;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.09);
    gain.gain.setValueAtTime(peak, now + seconds * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    filter.connect(gain).connect(master);
    // Per-oscillator trim so adding harmonics does not just clip.
    var trim = 1 / Math.sqrt(freqs.length);
    freqs.forEach(function (freq) {
      var osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      var oscGain = ctx.createGain();
      oscGain.gain.value = trim;
      osc.connect(oscGain).connect(filter);
      osc.start(now);
      osc.stop(now + seconds + 0.05);
    });
  }

  window.MercusuarAudio = {
    // Explicit start: native Start tap, Suara toggle-on, lamp/sea tap.
    // opts.chime requests the first-start confirmation tone.
    start: function (opts) {
      try {
        wanted = true;
        if (!ctx) build();
        ensureRunning().then(function (running) {
          if (running && opts && opts.chime && !chimeDone && !muted) {
            chimeDone = true;
            chime();
          }
        });
      } catch (e) { /* audio is decoration; never break the game */ }
    },
    // Berhenti: silence until the next explicit start.
    stop: function () {
      wanted = false;
      if (ctx && ctx.state === 'running') {
        try { ctx.suspend(); } catch (e) { /* ignore */ }
      }
    },
    // Pause / page hidden: suspend but remember the intent, so the
    // return path can resume without needing a tap.
    suspend: function () {
      if (ctx && ctx.state === 'running') {
        try { ctx.suspend(); } catch (e) { /* ignore */ }
      }
    },
    // Unpause, visibility return, any pointerdown: resume only if the
    // player had sound going (never start ambience uninvited).
    resumeIfWanted: function () {
      if (wanted && ctx) ensureRunning();
    },
    setMuted: function (value) {
      var wasMuted = muted;
      muted = value === true;
      if (master) master.gain.value = muted ? 0 : MASTER_LEVEL;
      // Toggle back on while a session wants sound: confirm audibly.
      // (Native also calls start({chime:true}) right after, which
      // covers the not-yet-built / first-start case without doubling:
      // chimeDone is already true once a first chime has played.)
      if (wasMuted && !muted && ctx && wanted) chime();
    },
    // Per-frame ambience levels from game state (throttled by caller).
    update: function (state) {
      if (!ctx || !wanted) return;
      // Self-heal a context the system suspended under us (permission
      // dialog, audio-focus loss), at most about once per second.
      if (ctx.state !== 'running') {
        var nowMs = performance.now();
        if (nowMs - lastResumeTry > 1000) {
          lastResumeTry = nowMs;
          ensureRunning();
        }
        return;
      }
      var id = state.weather ? state.weather.id : 'cerah';
      var fog = state.fog == null ? 0.3 : state.fog;
      var windLevel = {
        cerah: 0.05, berkabut: 0.088, hujan: 0.15, salju: 0.11,
        petir: 0.2, badai: 0.34, tornado: 0.44,
      }[id] || 0.075;
      var windFreq = {
        cerah: 560, berkabut: 640, hujan: 780, salju: 700,
        petir: 920, badai: 1150, tornado: 1400,
      }[id] || 680;
      var rainLevel = { hujan: 0.1, badai: 0.16, petir: 0.08 }[id] || 0;
      var rough = state.sea ? state.sea.height : 0.3;
      var stormy = id === 'badai' || id === 'tornado';
      var t = ctx.currentTime;
      windGain.gain.setTargetAtTime(windLevel + fog * 0.03, t, 0.8);
      windFilter.frequency.setTargetAtTime(windFreq, t, 0.8);
      rainGain.gain.setTargetAtTime(rainLevel, t, 0.6);
      wavesGain.gain.setTargetAtTime(
        0.17 + rough * 0.12 + (stormy ? 0.08 : 0), t, 0.9);
      surfGain.gain.setTargetAtTime(
        0.06 + rough * 0.055 + (stormy ? 0.035 : 0), t, 0.9);
    },
    // Low ship horn + 440/660 harmonics so it cuts through a phone
    // speaker while staying warm.
    hornZone: function () {
      horn([164.8, 220, 329.6, 440, 659.3], 1.15, 0.25, 1400);
    },
    hornSaved: function () {
      horn([220, 277.2, 329.6, 440, 554.4], 0.7, 0.22, 1600);
    },
    thunder: function () {
      if (!ctx || muted || !wanted) return;
      ensureRunning();
      var now = ctx.currentTime;
      var source = ctx.createBufferSource();
      source.buffer = brownNoiseBuffer(2.4);
      var filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(55, now + 1.9);
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.55, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      source.connect(filter).connect(gain).connect(master);
      source.start(now);
      source.stop(now + 2.3);
    },
  };
})();
