// Mercusuar game rules. Pure logic, no signal source in here.
// Every input below must come from a real SmartSpectra metrics snapshot
// (or from the clearly labelled tap and keyboard alternative for the lamp).
// This module never invents a pulse, a breath, or a blink.

export const SHIFT_SECONDS = 90;
export const LAMP_ZONE = { min: 0.55, max: 0.92 }; // boat progress window
export const FOG_CLEAR_MAX = 0.65; // lamp only guides boats below this fog

export function fogFromBreathingRate(rate) {
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return null;
  if (rate <= 12) return Math.max(0.05, 0.35 - (12 - rate) * 0.03);
  if (rate >= 22) return 0.95;
  return 0.35 + ((rate - 12) / 10) * 0.6;
}

// Rising edge blink debounce. A deliberate blink fires once; natural
// blinking and a held closed eye cannot retrigger the lamp inside the
// cooldown. Pattern adapted from published SmartSpectra prototypes,
// implemented here for Mercusuar.
export const BLINK_DEBOUNCE_MS = 900;

export class BlinkDebouncer {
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

export function seaFromPulse(pulse, baseline) {
  if (pulse == null || !Number.isFinite(pulse) || pulse <= 0) return null;
  if (baseline == null) return { label: 'calm', height: 0.3 };
  const drift = pulse - baseline;
  if (drift >= 15) return { label: 'rough', height: 0.9 };
  if (drift >= 7) return { label: 'choppy', height: 0.6 };
  if (drift <= -7) return { label: 'glassy', height: 0.15 };
  return { label: 'calm', height: 0.3 };
}

export class MercusuarGame {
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
    this.message = 'Waiting for a live signal. Boats hold position until your breathing arrives.';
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
      this.message = 'The lamp flashed, but there is no breathing signal yet, so the fog hides every boat.';
      return { guided: 0, reason: 'no signal' };
    }
    if (this.fog > FOG_CLEAR_MAX) {
      this.message = 'Too foggy. Slow your breathing down and the fog will thin.';
      return { guided: 0, reason: 'fog' };
    }
    const target = this.boats
      .filter((b) => b.progress >= LAMP_ZONE.min && b.progress <= LAMP_ZONE.max)
      .sort((a, b) => b.progress - a.progress)[0];
    if (!target) {
      this.message = source === 'blink'
        ? 'Lamp flashed. No boat is in the light yet, wait for one to reach the beam.'
        : 'Lamp flashed. No boat is in the light yet.';
      return { guided: 0, reason: 'no boat in zone' };
    }
    target.guided = true;
    this.boats = this.boats.filter((b) => b !== target);
    this.guided += 1;
    const points = Math.round(100 * (1 - this.fog) + 50 * target.progress);
    this.score += points;
    this.message = `Boat guided home. Plus ${points} points.`;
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
      this.message = `Shift over. You guided ${this.guided} boats home and scored ${this.score}.`;
      return;
    }
    if (!this.talking) {
      this.nextBoatIn -= dtSeconds;
      if (this.nextBoatIn <= 0) {
        this.boats.push({ id: Math.floor(this.random() * 1e9), progress: 0, speed: 0.045 + this.random() * 0.03 });
        this.nextBoatIn = 6 + this.random() * 5;
      }
    }
    const speedScale = this.fog > FOG_CLEAR_MAX ? 0.45 : 1;
    for (const boat of this.boats) boat.progress += boat.speed * speedScale * dtSeconds;
    const wrecked = this.boats.filter((b) => b.progress > 1);
    if (wrecked.length > 0) {
      this.missed += wrecked.length;
      this.boats = this.boats.filter((b) => b.progress <= 1);
      this.message = 'A boat slipped past the reef. Watch for the next one entering the beam.';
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
      message: this.message,
    };
  }
}
