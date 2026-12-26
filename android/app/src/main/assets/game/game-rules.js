// Mercusuar game rules, Android copy of src/game.js (classic script,
// Indonesian messages). Rules unchanged: no signal, no movement.
// Mercusuar game rules. Pure logic, no signal source in here.
// Every input below must come from a real SmartSpectra metrics snapshot
// (or from the clearly labelled tap and keyboard alternative for the lamp).
// This module never invents a pulse, a breath, or a blink.

const SHIFT_SECONDS = 90;
const LAMP_ZONE = { min: 0.55, max: 0.92 }; // boat progress window
const FOG_CLEAR_MAX = 0.65; // lamp only guides boats below this fog

function fogFromBreathingRate(rate) {
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return null;
  if (rate <= 12) return Math.max(0.05, 0.35 - (12 - rate) * 0.03);
  if (rate >= 22) return 0.95;
  return 0.35 + ((rate - 12) / 10) * 0.6;
}

// Rising edge blink debounce. A deliberate blink fires once; natural
// blinking and a held closed eye cannot retrigger the lamp inside the
// cooldown. Pattern adapted from published SmartSpectra prototypes,
// implemented here for Mercusuar.
const BLINK_DEBOUNCE_MS = 900;

// Weather challenges layered on the breathing-fog core. Weather rotates
// during a shift only while a live signal runs the clock, so the honest
// rule stands: no signal, no boats, no clock, no weather change. Weather
// never hides boats completely; it trades visibility/speed for points.
const WEATHERS = {
  cerah:   { id: 'cerah',   label: 'Cerah',        mult: 1,   boatSpeed: 1.0,
             banner: 'Cuaca cerah. Laut tenang, poin normal.' },
  berkabut:{ id: 'berkabut',label: 'Berkabut',     mult: 1,   boatSpeed: 0.95,
             banner: 'Kabut laut datang. Napas pelan menipiskannya.' },
  hujan:   { id: 'hujan',   label: 'Hujan',        mult: 1.5, boatSpeed: 1.05,
             banner: 'Hujan turun. Pandangan berkurang, poin x1,5.' },
  badai:   { id: 'badai',   label: 'Badai',        mult: 2,   boatSpeed: 1.25,
             banner: 'Badai datang! Ombak besar, kapal lebih cepat, poin x2.' },
  petir:   { id: 'petir',   label: 'Petir',        mult: 2,   boatSpeed: 1.1,
             banner: 'Petir menyambar. Kilat membantu melihat, poin x2.' },
  salju:   { id: 'salju',   label: 'Salju',        mult: 1.5, boatSpeed: 0.8,
             banner: 'Salju turun. Kapal melambat, poin x1,5.' },
  tornado: { id: 'tornado', label: 'Tornado air',  mult: 3,   boatSpeed: 1.35,
             banner: 'Tornado air di kejauhan! Kapal tercepat, poin x3.' },
};
const WEATHER_POOL = ['berkabut', 'hujan', 'cerah', 'badai', 'petir',
  'hujan', 'salju', 'berkabut', 'tornado', 'badai'];

class BlinkDebouncer {
  constructor(cooldownMs = BLINK_DEBOUNCE_MS) {
    this.cooldownMs = cooldownMs;
    this.wasBlinking = false;
    this.lastTriggerAt = -Infinity;
  }

  // Returns true exactly once per deliberate blink.
  feed(blinking, nowMs) {
    const rising = blinking === true && !this.wasBlinking;
    this.wasBlinking = blinking === true;
    if (!rising) return false;
    if (nowMs - this.lastTriggerAt < this.cooldownMs) return false;
    this.lastTriggerAt = nowMs;
    return true;
  }

  reset() {
    this.wasBlinking = false;
    this.lastTriggerAt = -Infinity;
  }
}

function seaFromPulse(pulse, baseline) {
  if (pulse == null || !Number.isFinite(pulse) || pulse <= 0) return null;
  if (baseline == null) return { label: 'calm', height: 0.3 };
  const drift = pulse - baseline;
  if (drift >= 15) return { label: 'rough', height: 0.9 };
  if (drift >= 7) return { label: 'choppy', height: 0.6 };
  if (drift <= -7) return { label: 'glassy', height: 0.15 };
  return { label: 'calm', height: 0.3 };
}

class MercusuarGame {
  constructor({ random = Math.random } = {}) {
    this.random = random;
    this.reset();
  }

  reset() {
    this.timeLeft = SHIFT_SECONDS;
    this.score = 0;
    this.guided = 0;
    this.missed = 0;
    this.boats = [];
    this.nextBoatIn = 2;
    this.fog = null; // null means no live breathing signal yet
    this.fogTarget = null; // eased toward in tick, so fog never jumps
    this.sea = null;
    this.pulseBaseline = null;
    this.lamp = 0; // 0 dark, 1 fully lit, decays over time
    this.blinkDebouncer = new BlinkDebouncer();
    this.talking = false;
    this.finished = false;
    this.weather = WEATHERS.cerah;
    this.nextWeatherIn = 18; // first challenge lands mid-shift
    this.events = []; // drained by the page for audio/banner cues
    this.message = 'Menunggu sinyal asli. Kapal diam dulu sampai napasmu terbaca.';
  }

  // Feed one real SmartSpectra snapshot. Missing fields stay missing.
  applySignal(snapshot, nowMs) {
    if (!snapshot) return;
    const fog = fogFromBreathingRate(snapshot.breathingRate);
    if (fog != null) {
      this.fogTarget = fog;
      if (this.fog == null) this.fog = fog; // first live signal lands at once
    }
    if (snapshot.pulseRate != null && this.pulseBaseline == null) {
      this.pulseBaseline = snapshot.pulseRate;
    }
    const sea = seaFromPulse(snapshot.pulseRate, this.pulseBaseline);
    if (sea) this.sea = sea;
    this.talking = snapshot.talking === true;
    if (this.blinkDebouncer.feed(snapshot.blinking === true, nowMs)) {
      this.flashLamp('blink');
    }
  }

  flashLamp(source) {
    if (this.finished) return { guided: 0, reason: 'shift over' };
    this.lamp = 1;
    if (this.fog == null) {
      this.message = 'Lampu menyala, tapi sinyal napas belum ada, jadi kabut menyembunyikan semua kapal.';
      return { guided: 0, reason: 'no signal' };
    }
    if (this.fog > FOG_CLEAR_MAX) {
      this.message = 'Kabut terlalu tebal. Pelankan napasmu, kabutnya akan menipis.';
      return { guided: 0, reason: 'fog' };
    }
    const target = this.boats
      .filter((b) => b.progress >= LAMP_ZONE.min && b.progress <= LAMP_ZONE.max)
      .sort((a, b) => b.progress - a.progress)[0];
    if (!target) {
      this.message = source === 'blink'
        ? 'Lampu menyala. Belum ada kapal di zona cahaya, tunggu kapal masuk sorotan.'
        : 'Lampu menyala. Belum ada kapal di zona cahaya.';
      return { guided: 0, reason: 'no boat in zone' };
    }
    target.guided = true;
    this.boats = this.boats.filter((b) => b !== target);
    this.guided += 1;
    const base = Math.round(100 * (1 - this.fog) + 50 * target.progress);
    const points = Math.round(base * this.weather.mult);
    this.score += points;
    this.events.push({ type: 'horn-saved' });
    this.message = this.weather.mult > 1
      ? `Kapal pulang dengan selamat. Tambah ${points} poin (${this.weather.label} x${String(this.weather.mult).replace('.', ',')}).`
      : `Kapal pulang dengan selamat. Tambah ${points} poin.`;
    return { guided: 1, points };
  }

  tick(dtSeconds) {
    if (this.finished) return;
    this.lamp = Math.max(0, this.lamp - dtSeconds * 1.4);
    if (this.fog == null) return; // fair start: nothing moves without a signal
    if (this.fogTarget != null) {
      // Ease fog toward the measured target over about a second and a half,
      // so one noisy breathing sample cannot slam the view shut or open.
      const step = Math.min(1, dtSeconds / 1.5);
      this.fog += (this.fogTarget - this.fog) * step;
    }
    this.timeLeft = Math.max(0, this.timeLeft - dtSeconds);
    if (this.timeLeft === 0) {
      this.finished = true;
      this.message = `Shift selesai. Kamu memandu ${this.guided} kapal pulang, skor ${this.score}.`;
      return;
    }
    if (!this.talking) {
      this.nextBoatIn -= dtSeconds;
      if (this.nextBoatIn <= 0) {
        this.boats.push({ id: Math.floor(this.random() * 1e9), progress: 0, speed: 0.045 + this.random() * 0.03 });
        this.nextBoatIn = 6 + this.random() * 5;
      }
    }
    // Weather rotation, only while the shift clock runs (live signal).
    this.nextWeatherIn -= dtSeconds;
    if (this.nextWeatherIn <= 0) {
      let next = this.weather.id;
      while (next === this.weather.id) {
        next = WEATHER_POOL[Math.floor(this.random() * WEATHER_POOL.length)];
      }
      this.weather = WEATHERS[next];
      this.nextWeatherIn = 16 + this.random() * 8;
      this.events.push({ type: 'weather', id: next, banner: this.weather.banner });
      this.message = this.weather.banner;
    }
    const speedScale = (this.fog > FOG_CLEAR_MAX ? 0.45 : 1) * this.weather.boatSpeed;
    for (const boat of this.boats) {
      boat.progress += boat.speed * speedScale * dtSeconds;
      if (!boat.horned && boat.progress >= LAMP_ZONE.min) {
        boat.horned = true; // ship horn: boat entered the lamp zone
        this.events.push({ type: 'horn-zone' });
      }
    }
    const wrecked = this.boats.filter((b) => b.progress > 1);
    if (wrecked.length > 0) {
      this.missed += wrecked.length;
      this.boats = this.boats.filter((b) => b.progress <= 1);
      this.message = 'Satu kapal lolos melewati karang. Awasi kapal berikutnya yang masuk sorotan.';
    }
  }

  state() {
    return {
      timeLeft: Math.ceil(this.timeLeft),
      score: this.score,
      guided: this.guided,
      missed: this.missed,
      boats: this.boats.map((b) => ({ id: b.id, progress: b.progress })),
      fog: this.fog,
      sea: this.sea,
      lamp: this.lamp,
      talking: this.talking,
      finished: this.finished,
      weather: { id: this.weather.id, label: this.weather.label, mult: this.weather.mult },
      events: this.events.splice(0, this.events.length),
      message: this.message,
    };
  }
}
