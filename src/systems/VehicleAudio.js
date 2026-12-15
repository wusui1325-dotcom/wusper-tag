/**
 * Procedural Real-Time Web Audio Driving Soundscape for Tesla Model 3:
 * - Authentic dual-motor electric inverter whine (pitch & load harmonics)
 * - Speed-proportional road tire hum & aerodynamic wind rush
 * - Resonant tire drift screech & brake lockup squeal
 * - Dual-tone Tesla horn & collision thud
 * Zero external audio assets required; unlocks automatically on first user gesture.
 */
export class VehicleAudio {
  constructor() {
    this.ctx = null;
    this._started = false;
    this._hornPlaying = false;
    this._bindUnlock();
  }

  _bindUnlock() {
    const unlock = () => {
      if (this._started) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this._buildGraph();
        this._started = true;
      } catch {
        // Ignore if audio blocked
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.28;
    this.master.connect(ctx.destination);

    // 1. Dual-Motor Electric Inverter Whine (two detuned oscillators + lowpass)
    this.motorOsc1 = ctx.createOscillator();
    this.motorOsc2 = ctx.createOscillator();
    this.motorOsc1.type = 'sine';
    this.motorOsc2.type = 'triangle';
    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorFilter.frequency.value = 900;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;

    this.motorOsc1.connect(this.motorFilter);
    this.motorOsc2.connect(this.motorFilter);
    this.motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.master);
    this.motorOsc1.start();
    this.motorOsc2.start();

    // Shared 2-second white noise buffer for wind/road/tire screech
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, len, sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // 2. Road Tire Roll & Wind Rush
    this.roadNoise = ctx.createBufferSource();
    this.roadNoise.buffer = noiseBuf;
    this.roadNoise.loop = true;
    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'bandpass';
    this.roadFilter.frequency.value = 260;
    this.roadFilter.Q.value = 0.7;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    this.roadNoise.connect(this.roadFilter);
    this.roadFilter.connect(this.roadGain);
    this.roadGain.connect(this.master);
    this.roadNoise.start();

    // 3. Tire Drift Screech / Brake Lockup Squeal
    this.screechNoise = ctx.createBufferSource();
    this.screechNoise.buffer = noiseBuf;
    this.screechNoise.loop = true;
    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1420;
    this.screechFilter.Q.value = 7.5;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    this.screechNoise.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.master);
    this.screechNoise.start();
  }

  update(vehicle, isDriving) {
    if (!this._started || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;

    if (!isDriving || !vehicle) {
      this.motorGain.gain.setTargetAtTime(0, now, 0.08);
      this.roadGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const speed = Math.hypot(vehicle.vLong || 0, vehicle.vLat || 0);
    const speedNorm = Math.min(1, speed / 60);
    const load = Math.abs(vehicle.powerRatio || 0);

    // Electric motor inverter whine
    const baseFreq = 135 + speed * 11.5 + load * 65;
    this.motorOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.motorOsc2.frequency.setTargetAtTime(baseFreq * 2.008, now, 0.04);
    this.motorFilter.frequency.setTargetAtTime(550 + speed * 28 + load * 600, now, 0.05);
    const motorVol = speed > 0.3 ? Math.min(0.24, 0.04 + speedNorm * 0.12 + load * 0.10) : 0;
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.05);

    // Tire roll & wind rush
    this.roadFilter.frequency.setTargetAtTime(180 + speed * 14, now, 0.06);
    const roadVol = Math.min(0.42, speedNorm * speedNorm * 0.45 + speedNorm * 0.06);
    this.roadGain.gain.setTargetAtTime(roadVol, now, 0.06);

    // Drift / brake-lock tire screech
    const slip = Math.abs(vehicle.vLat || 0);
    const screechIntensity =
      vehicle.isDrifting || (vehicle.isBraking && speed > 10 && slip > 1.2)
        ? Math.min(1, Math.max(0, (slip - 1.6) / 6.5))
        : 0;
    this.screechFilter.frequency.setTargetAtTime(1250 + Math.min(500, slip * 55), now, 0.04);
    this.screechGain.gain.setTargetAtTime(screechIntensity * 0.34, now, 0.04);
  }

  playImpact(strength = 0.6) {
    if (!this._started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    g.gain.setValueAtTime(Math.min(0.65, 0.25 + strength * 0.4), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playHorn(duration = 0.32) {
    if (!this._started || !this.ctx || this._hornPlaying) return;
    this._hornPlaying = true;
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.025);
    g.gain.setValueAtTime(0.22, now + duration - 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1600;
    filter.connect(g);
    g.connect(this.master);

    // Dual-tone automotive horn (400 Hz + 500 Hz major third)
    for (const freq of [400, 502]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.connect(filter);
      o.start(now);
      o.stop(now + duration + 0.02);
    }
    setTimeout(() => {
      this._hornPlaying = false;
    }, duration * 1000);
  }
}
