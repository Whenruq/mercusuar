// Mercusuar Android page logic. Signals come only from the native
// SmartSpectra SDK through window.MercusuarNative.onSignal(). The page
// never invents a number: before the first real breathing signal the sea
// is empty, the clock does not run, and the waiting card says so.
// v3: slim HUD strip, guidance toast that fades, weather banner, pinch /
// button / double-tap zoom, procedural audio cues from game events.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var game = new MercusuarGame();
  var scene3d = createScene($('sea'), { reducedMotion: function () { return false; } });
  var audio = window.MercusuarAudio;
  var paused = false;
  var lastTick = performance.now();
  var hudTimer = 0;
  var hudCache = {};
  var messageShownAt = 0;
  var bannerUntil = 0;

  function setText(id, value) {
    if (hudCache[id] !== value) {
      hudCache[id] = value;
      $(id).textContent = value;
    }
  }

  window.MercusuarNative = {
    onSignal: function (snapshot) {
      game.applySignal(snapshot, performance.now());
    },
    flash: function () {
      if (audio) audio.start(); // lamp tap is a user gesture too
      game.flashLamp('tap');
    },
    restart: function () { game.reset(); },
    reset: function () { game.reset(); },
    setPaused: function (value) {
      paused = value === true;
      // Pause suspends but keeps the intent; unpause resumes. The
      // camera-permission dialog pauses the activity right after the
      // Start tap, and v3 never resumed, so blink-only play was silent.
      if (paused && audio) audio.suspend();
      if (!paused) {
        if (audio) audio.resumeIfWanted();
        lastTick = performance.now();
        requestAnimationFrame(loop);
      }
    },
    audioStart: function () { if (audio) audio.start({ chime: true }); },
    audioStop: function () { if (audio) audio.stop(); },
    setAudioMuted: function (value) { if (audio) audio.setMuted(value === true); },
  };

  // Tap the sea to flash the lamp (alternative to blinking). A drag or a
  // pinch is not a tap. Double-tap resets the zoom instead.
  var canvas = $('sea');
  var activePointers = new Set();
  var pointerDown = null;
  var lastTapAt = 0;
  var lastTapX = 0;
  var lastTapY = 0;
  canvas.addEventListener('pointerdown', function (e) {
    activePointers.add(e.pointerId);
    if (activePointers.size === 1) {
      pointerDown = { x: e.clientX, y: e.clientY, t: performance.now() };
    } else {
      pointerDown = null; // second finger: pinch, never a lamp tap
    }
  });
  canvas.addEventListener('pointerup', function (e) {
    activePointers.delete(e.pointerId);
    if (!pointerDown) return;
    var moved = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
    var held = performance.now() - pointerDown.t;
    pointerDown = null;
    if (moved >= 14 || held >= 350) return;
    var now = performance.now();
    if (now - lastTapAt < 380 &&
        Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 60) {
      scene3d.resetZoom();
      lastTapAt = 0;
      showMessage('Zoom kembali ke tampilan awal.');
      return;
    }
    lastTapAt = now;
    lastTapX = e.clientX;
    lastTapY = e.clientY;
    if (audio) audio.start();
    game.flashLamp('tap');
  });
  canvas.addEventListener('pointercancel', function (e) {
    activePointers.delete(e.pointerId);
    pointerDown = null;
  });
  $('zoom-in').addEventListener('click', function () { scene3d.zoomBy(0.78); });
  $('zoom-out').addEventListener('click', function () { scene3d.zoomBy(1.28); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      paused = true;
      if (audio) audio.suspend();
    } else {
      if (audio) audio.resumeIfWanted();
      if (paused) window.MercusuarNative.setPaused(false);
    }
  });
  // Any touch anywhere is a chance to revive a context the system
  // suspended (audio-focus loss, permission dialog). No-op unless a
  // session already wanted sound.
  document.addEventListener('pointerdown', function () {
    if (audio) audio.resumeIfWanted();
  }, { passive: true });

  function showMessage(text) {
    setText('message', text);
    $('message').classList.remove('faded');
    messageShownAt = performance.now();
  }

  function handleEvents(events) {
    for (var i = 0; i < events.length; i += 1) {
      var ev = events[i];
      if (ev.type === 'horn-zone' && audio) audio.hornZone();
      if (ev.type === 'horn-saved' && audio) audio.hornSaved();
      if (ev.type === 'weather') {
        var banner = $('weather-banner');
        banner.textContent = ev.banner;
        banner.hidden = false;
        banner.style.opacity = '1';
        bannerUntil = performance.now() + 4200;
      }
    }
  }

  function loop(now) {
    if (paused) return;
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, Math.max(0.0001, (now - lastTick) / 1000));
    lastTick = now;
    game.tick(dt);
    var s = game.state();
    if (s.events && s.events.length) handleEvents(s.events);
    hudTimer += dt;
    if (hudTimer > 0.1) {
      hudTimer = 0;
      setText('hud-time', s.timeLeft + ' dtk');
      setText('hud-score', String(s.score));
      setText('hud-guided', String(s.guided));
      setText('hud-fog', s.fog == null ? '—' : Math.round(s.fog * 100) + '%');
      setText('hud-sea', s.sea ? seaLabel(s.sea.label) : '—');
      setText('hud-weather', s.weather
        ? s.weather.label + (s.weather.mult > 1
          ? ' x' + String(s.weather.mult).replace('.', ',') : '')
        : 'Cerah');
      if (hudCache.message !== s.message) showMessage(s.message);
      // Guidance toast fades after 4.5 s so boats stay visible; the
      // finished-shift summary stays up.
      if (!s.finished && now - messageShownAt > 4500) {
        $('message').classList.add('faded');
      }
      if (bannerUntil && now > bannerUntil) {
        $('weather-banner').style.opacity = '0';
        bannerUntil = 0;
        setTimeout(function () { $('weather-banner').hidden = true; }, 550);
      }
      $('waiting').hidden = s.fog != null;
      if (audio) audio.update(s);
    }
    scene3d.update(s, dt);
  }

  function seaLabel(label) {
    if (label === 'glassy') return 'sangat tenang';
    if (label === 'calm') return 'tenang';
    if (label === 'choppy') return 'berombak';
    if (label === 'rough') return 'kasar';
    return label;
  }

  requestAnimationFrame(loop);
})();
