import { AudioSettings, SurfaceType } from '../types';

interface SampleLayerDef {
  id: 'low' | 'mid' | 'high' | 'top' | 'overrun';
  url: string;
  baseRpm: number;
  centerRpm: number;
  widthRpm: number;
  isOverrun?: boolean;
}

// Multi-band F1 V6 engine loops from librecorsa/librecorsa (AGPL-3.0)
const F1_SAMPLE_LAYERS: SampleLayerDef[] = [
  { id: 'low', url: '/audio/f1_real_v6_low.wav', baseRpm: 7080, centerRpm: 5600, widthRpm: 3400 },
  { id: 'mid', url: '/audio/f1_real_mid_bark.wav', baseRpm: 9000, centerRpm: 8600, widthRpm: 3200 },
  { id: 'high', url: '/audio/f1_real_high_roar.wav', baseRpm: 10920, centerRpm: 11000, widthRpm: 2800 },
  { id: 'top', url: '/audio/f1_real_top_scream.wav', baseRpm: 12600, centerRpm: 13200, widthRpm: 3000 },
  { id: 'overrun', url: '/audio/f1_real_overrun.wav', baseRpm: 8760, centerRpm: 9500, widthRpm: 5500, isOverrun: true },
];

interface ActiveSampleNode {
  def: SampleLayerDef;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // 5-layer sampled F1 engine bus + dynamic exhaust resonance filter
  private engineExhaustFilter: BiquadFilterNode | null = null;
  private engineSampleBus: GainNode | null = null;
  private sampleNodes: ActiveSampleNode[] = [];
  private samplesLoaded = false;
  private isLoadingSamples = false;

  // Sub-harmonic V6 body, turbo lag whistle & straight-cut gearbox/MGU-K axle whine
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private axleOsc: OscillatorNode | null = null;
  private axleGain: GainNode | null = null;
  private ersOsc: OscillatorNode | null = null;
  private ersGain: GainNode | null = null;
  private nitroFilter: BiquadFilterNode | null = null;
  private nitroGain: GainNode | null = null;

  // Fallback synth oscillators used only during initial ~100ms sample decode
  private fallbackOsc1: OscillatorNode | null = null;
  private fallbackOsc2: OscillatorNode | null = null;
  private fallbackGain: GainNode | null = null;

  // Environmental & tire layers
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private surfaceGain: GainNode | null = null;
  private squealGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private initialized = false;
  private lastCollisionSoundTime = 0;
  private lastPassWhooshTime = 0;
  private smoothThrottle = 0;
  private turboLag = 0;
  private shiftCutUntil = 0;
  private settings: AudioSettings;

  constructor(settings: AudioSettings) {
    this.settings = { ...settings };
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Mastering soft compressor -> user masterGain -> speakers
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.settings.master;
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Dynamic low-pass exhaust resonance filter for 5-layer F1 engine samples
    this.engineExhaustFilter = this.ctx.createBiquadFilter();
    this.engineExhaustFilter.type = 'lowpass';
    this.engineExhaustFilter.frequency.value = 1200;
    this.engineExhaustFilter.Q.value = 1.45;

    this.engineSampleBus = this.ctx.createGain();
    this.engineSampleBus.gain.value = 0;
    this.engineSampleBus.connect(this.engineExhaustFilter);
    this.engineExhaustFilter.connect(this.compressor);

    // Sub-harmonic V6 rumble underneath the WAV loops
    this.subOsc = this.ctx.createOscillator();
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = 72;
    const subFilter = this.ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 190;
    this.subGain = this.ctx.createGain();
    this.subGain.gain.value = 0;
    this.subOsc.connect(subFilter);
    subFilter.connect(this.subGain);
    this.subGain.connect(this.compressor);
    this.subOsc.start();

    // Turbocharger spool whistle (first-order lag)
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2200;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.compressor);
    this.turboOsc.start();

    // Straight-cut transmission / MGU-K axle whine
    this.axleOsc = this.ctx.createOscillator();
    this.axleOsc.type = 'triangle';
    this.axleOsc.frequency.value = 320;
    const axleFilter = this.ctx.createBiquadFilter();
    axleFilter.type = 'bandpass';
    axleFilter.frequency.value = 1400;
    axleFilter.Q.value = 2.4;
    this.axleGain = this.ctx.createGain();
    this.axleGain.gain.value = 0;
    this.axleOsc.connect(axleFilter);
    axleFilter.connect(this.axleGain);
    this.axleGain.connect(this.compressor);
    this.axleOsc.start();

    // Lightweight fallback synth while WAVs decode
    this.fallbackOsc1 = this.ctx.createOscillator();
    this.fallbackOsc1.type = 'sawtooth';
    this.fallbackOsc1.frequency.value = 75;
    this.fallbackOsc2 = this.ctx.createOscillator();
    this.fallbackOsc2.type = 'triangle';
    this.fallbackOsc2.frequency.value = 150;
    this.fallbackGain = this.ctx.createGain();
    this.fallbackGain.gain.value = 0;
    this.fallbackOsc1.connect(this.fallbackGain);
    this.fallbackOsc2.connect(this.fallbackGain);
    this.fallbackGain.connect(this.engineExhaustFilter);
    this.fallbackOsc1.start();
    this.fallbackOsc2.start();

    // Shared white-noise buffer for wind, gravel, tire squeal, rain & exhaust pops
    const bufLen = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    // Velocity-squared aerodynamic wind noise
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 0.7;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.compressor);
    windSrc.start();

    // Gravel / Grass off-track surface noise
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuf;
    surfSrc.loop = true;
    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'bandpass';
    surfFilter.frequency.value = 340;
    this.surfaceGain = this.ctx.createGain();
    this.surfaceGain.gain.value = 0;
    surfSrc.connect(surfFilter);
    surfFilter.connect(this.surfaceGain);
    this.surfaceGain.connect(this.compressor);
    surfSrc.start();

    // Tire squeal & scrub
    const squealSrc = this.ctx.createBufferSource();
    squealSrc.buffer = this.noiseBuf;
    squealSrc.loop = true;
    this.squealFilter = this.ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1120;
    this.squealFilter.Q.value = 6.2;
    this.squealGain = this.ctx.createGain();
    this.squealGain.gain.value = 0;
    squealSrc.connect(this.squealFilter);
    this.squealFilter.connect(this.squealGain);
    this.squealGain.connect(this.compressor);
    squealSrc.start();

    // Curb ridge rumble
    const curbOsc = this.ctx.createOscillator();
    curbOsc.type = 'sawtooth';
    curbOsc.frequency.value = 54;
    const curbFilter = this.ctx.createBiquadFilter();
    curbFilter.type = 'lowpass';
    curbFilter.frequency.value = 155;
    this.curbGain = this.ctx.createGain();
    this.curbGain.gain.value = 0;
    curbOsc.connect(curbFilter);
    curbFilter.connect(this.curbGain);
    this.curbGain.connect(this.compressor);
    curbOsc.start();

    // Rain ambience
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuf;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1800;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.compressor);
    rainSrc.start();

    // MGU-K Electric ERS Overtake Boost harmonic whine
    this.ersOsc = this.ctx.createOscillator();
    this.ersOsc.type = 'sine';
    this.ersOsc.frequency.value = 1280;
    this.ersGain = this.ctx.createGain();
    this.ersGain.gain.value = 0;
    this.ersOsc.connect(this.ersGain);
    this.ersGain.connect(this.compressor);
    this.ersOsc.start();

    // Pressurized Nitro Boost jet whoosh
    const nitroSrc = this.ctx.createBufferSource();
    nitroSrc.buffer = this.noiseBuf;
    nitroSrc.loop = true;
    this.nitroFilter = this.ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.frequency.value = 950;
    this.nitroFilter.Q.value = 1.1;
    this.nitroGain = this.ctx.createGain();
    this.nitroGain.gain.value = 0;
    nitroSrc.connect(this.nitroFilter);
    this.nitroFilter.connect(this.nitroGain);
    this.nitroGain.connect(this.compressor);
    nitroSrc.start();

    // Grandstand Crowd Roar Ambience (swells when passing main grandstands)
    const crowdSrc = this.ctx.createBufferSource();
    crowdSrc.buffer = this.noiseBuf;
    crowdSrc.loop = true;
    const crowdFilter = this.ctx.createBiquadFilter();
    crowdFilter.type = 'bandpass';
    crowdFilter.frequency.value = 780;
    crowdFilter.Q.value = 1.6;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0;
    crowdSrc.connect(crowdFilter);
    crowdFilter.connect(this.crowdGain);
    this.crowdGain.connect(this.compressor);
    crowdSrc.start();

    this.initialized = true;
    void this.loadF1EngineSamples();
  }

  private async loadF1EngineSamples(): Promise<void> {
    if (!this.ctx || !this.engineSampleBus || this.samplesLoaded || this.isLoadingSamples) return;
    this.isLoadingSamples = true;

    try {
      const ctx = this.ctx;
      const bus = this.engineSampleBus;
      const decoded = await Promise.all(
        F1_SAMPLE_LAYERS.map(async (def) => {
          const res = await fetch(def.url);
          if (!res.ok) throw new Error(`HTTP ${res.status} loading ${def.url}`);
          const ab = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(ab);
          return { def, buf };
        })
      );

      for (const { def, buf } of decoded) {
        const source = ctx.createBufferSource();
        source.buffer = buf;
        source.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(bus);
        source.start(0, Math.random() * Math.max(0.05, buf.duration * 0.5));
        this.sampleNodes.push({ def, source, gain });
      }
      this.samplesLoaded = true;
    } catch {
      // Keep synth fallback active if offline or sample fetch fails
    } finally {
      this.isLoadingSamples = false;
    }
  }

  public setSettings(settings: AudioSettings): void {
    this.settings = { ...settings };
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.settings.master, this.ctx.currentTime, 0.03);
    }
  }

  public getMasterVolume(): number {
    return this.settings.master;
  }

  public playStartup(): void {
    this.init();
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;

    // Punchy V6 throttle blip preview (uses real sample if loaded, else warm dual-osc blip)
    if (this.samplesLoaded && this.sampleNodes.length > 0 && this.engineSampleBus && this.engineExhaustFilter) {
      const midLayer = this.sampleNodes[1] || this.sampleNodes[0];
      const previewSrc = this.ctx.createBufferSource();
      previewSrc.buffer = midLayer.source.buffer;
      previewSrc.loop = true;
      previewSrc.playbackRate.setValueAtTime(0.62, now);
      previewSrc.playbackRate.exponentialRampToValueAtTime(1.32, now + 0.32);
      previewSrc.playbackRate.exponentialRampToValueAtTime(0.68, now + 0.92);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, now);
      lp.frequency.exponentialRampToValueAtTime(6200, now + 0.32);
      lp.frequency.exponentialRampToValueAtTime(1000, now + 0.92);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.45 * this.settings.engine, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.98);

      previewSrc.connect(lp);
      lp.connect(g);
      g.connect(this.compressor);
      previewSrc.start(now);
      previewSrc.stop(now + 1.0);
      return;
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(65, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.38);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.88);
    g.gain.setValueAtTime(0.11 * this.settings.engine, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.95);
  }

  public playGearShift(upshift: boolean): void {
    if (!this.initialized || !this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;

    // Authentic seamless-shift ignition cut (42ms)
    this.shiftCutUntil = now + (upshift ? 0.042 : 0.028);

    // Exhaust overrun pop / downshift bark
    if (this.noiseBuf) {
      const popSrc = this.ctx.createBufferSource();
      popSrc.buffer = this.noiseBuf;
      const popFilter = this.ctx.createBiquadFilter();
      popFilter.type = 'bandpass';
      popFilter.frequency.setValueAtTime(upshift ? 240 : 420, now);
      popFilter.Q.value = 2.2;
      const popGain = this.ctx.createGain();
      popGain.gain.setValueAtTime((upshift ? 0.12 : 0.16) * this.settings.engine, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + (upshift ? 0.065 : 0.095));
      popSrc.connect(popFilter);
      popFilter.connect(popGain);
      popGain.connect(this.compressor);
      popSrc.start(now, Math.random() * 0.5, 0.11);
    }
  }

  public playBeep(freq = 440, duration = 0.14, volume = 0.12): void {
    if (!this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + duration);
  }

  public playCollision(impactSpeedMs: number): void {
    if (!this.initialized || !this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollisionSoundTime < 0.14) return;
    this.lastCollisionSoundTime = now;

    const strength = Math.min(1, Math.max(0.22, impactSpeedMs / 26));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120 + strength * 65, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.15);
    g.gain.setValueAtTime(0.22 * strength * this.settings.environment, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playPassWhoosh(relSpeedMs: number): void {
    if (!this.initialized || !this.ctx || !this.compressor || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPassWhooshTime < 0.45) return;
    this.lastPassWhooshTime = now;

    const intensity = Math.min(1, Math.max(0.25, relSpeedMs / 35));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = 2.4;
    filt.frequency.setValueAtTime(1450 * (0.7 + intensity * 0.5), now);
    filt.frequency.exponentialRampToValueAtTime(240, now + 0.28);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14 * intensity * this.settings.environment, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.30);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.compressor);
    src.start(now, Math.random() * 0.6, 0.32);
  }

  public playRadioBeep(open = true): void {
    if (!this.initialized || !this.ctx || !this.compressor) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(open ? 1320 : 1040, now);
    osc.frequency.setValueAtTime(open ? 1760 : 840, now + 0.055);
    g.gain.setValueAtTime(0.055 * this.settings.environment, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public update(
    rpmRatio: number,
    throttle: number,
    speedMs: number,
    surface: SurfaceType,
    isRaining: boolean,
    active: boolean,
    lateralSlipSpeed = 0,
    ersActive = false,
    crowdProximity = 0
  ): void {
    if (!this.initialized || !this.ctx || !this.engineSampleBus || !this.engineExhaustFilter) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineSampleBus.gain.setTargetAtTime(0, now, 0.07);
      this.fallbackGain?.gain.setTargetAtTime(0, now, 0.07);
      this.subGain?.gain.setTargetAtTime(0, now, 0.07);
      this.turboGain?.gain.setTargetAtTime(0, now, 0.07);
      this.axleGain?.gain.setTargetAtTime(0, now, 0.07);
      this.ersGain?.gain.setTargetAtTime(0, now, 0.07);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.07);
      this.crowdGain?.gain.setTargetAtTime(0, now, 0.07);
      this.windGain?.gain.setTargetAtTime(0, now, 0.07);
      this.surfaceGain?.gain.setTargetAtTime(0, now, 0.07);
      this.squealGain?.gain.setTargetAtTime(0, now, 0.07);
      this.curbGain?.gain.setTargetAtTime(0, now, 0.07);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.07);
      return;
    }

    // Smooth throttle + first-order turbo lag (from librecorsa CarAudio.ts)
    this.smoothThrottle += (throttle - this.smoothThrottle) * 0.22;
    this.turboLag = 0.9 * this.turboLag + 0.1 * this.smoothThrottle;

    const revCor = Math.min(1, Math.max(0, rpmRatio));
    const rpm = 4000 + revCor * 10800; // 4,000 RPM idle -> 14,800 RPM redline

    // Dynamic exhaust low-pass resonance filter
    const lpNorm =
      (0.75 * revCor * revCor + 0.25) * this.smoothThrottle +
      (1 - this.smoothThrottle) * 0.28 * revCor * revCor;
    const cutoffHz = 520 + lpNorm * 7400;
    this.engineExhaustFilter.frequency.setTargetAtTime(cutoffHz, now, 0.025);

    const shiftDuck = now < this.shiftCutUntil ? 0.18 : 1.0;

    if (this.samplesLoaded && this.sampleNodes.length > 0) {
      // Equal-power crossfade across the 4 on-throttle F1 bands + off-throttle overrun loop
      let weightSumSq = 0;
      const weights: number[] = [];
      for (const node of this.sampleNodes) {
        if (node.def.isOverrun) {
          weights.push(0);
          continue;
        }
        const dist = (rpm - node.def.centerRpm) / (node.def.widthRpm * 0.68);
        const w = Math.exp(-0.5 * dist * dist);
        weights.push(w);
        weightSumSq += w * w;
      }
      const norm = Math.sqrt(Math.max(0.0001, weightSumSq));
      const onLoad = 0.35 + this.smoothThrottle * 0.65;
      const overrunBlend = (1 - this.smoothThrottle) * Math.min(1, Math.max(0, (rpm - 5400) / 5200));

      for (let i = 0; i < this.sampleNodes.length; i++) {
        const node = this.sampleNodes[i];
        const rate = Math.min(2.15, Math.max(0.45, rpm / node.def.baseRpm));
        node.source.playbackRate.setTargetAtTime(rate, now, 0.02);

        const layerGain = node.def.isOverrun
          ? overrunBlend * 0.58
          : (weights[i] / norm) * onLoad;
        node.gain.gain.setTargetAtTime(layerGain, now, 0.025);
      }

      const busVol = (0.30 + this.smoothThrottle * 0.22 + revCor * 0.14) * this.settings.engine * shiftDuck;
      this.engineSampleBus.gain.setTargetAtTime(busVol, now, 0.025);
      this.fallbackGain?.gain.setTargetAtTime(0, now, 0.05);
    } else if (this.fallbackOsc1 && this.fallbackOsc2 && this.fallbackGain) {
      const f = 68 + revCor * 245;
      this.fallbackOsc1.frequency.setTargetAtTime(f, now, 0.025);
      this.fallbackOsc2.frequency.setTargetAtTime(f * 1.99, now, 0.025);
      this.fallbackGain.gain.setTargetAtTime(
        (0.05 + this.smoothThrottle * 0.06) * this.settings.engine * shiftDuck,
        now,
        0.04
      );
    }

    // Sub-harmonic V6 chest body
    if (this.subOsc && this.subGain) {
      this.subOsc.frequency.setTargetAtTime((rpm / 60) * 0.75, now, 0.03);
      this.subGain.gain.setTargetAtTime(
        (0.055 + this.smoothThrottle * 0.06) * this.settings.engine * shiftDuck,
        now,
        0.04
      );
    }

    // Turbocharger spool whistle
    if (this.turboOsc && this.turboGain) {
      const turboFreq = 2100 + this.turboLag * 3200 + revCor * 1600;
      const turboVol = this.turboLag * revCor * 0.022 * this.settings.engine;
      this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.04);
      this.turboGain.gain.setTargetAtTime(turboVol, now, 0.05);
    }

    // Straight-cut transmission / MGU-K axle whine (scales with speed)
    if (this.axleOsc && this.axleGain) {
      const axleFreq = 260 + speedMs * 24;
      const axleVol = Math.min(0.032, 0.016 * Math.sqrt(Math.max(0, speedMs * 0.05))) * this.settings.engine;
      this.axleOsc.frequency.setTargetAtTime(axleFreq, now, 0.03);
      this.axleGain.gain.setTargetAtTime(axleVol, now, 0.05);
    }

    // Velocity-squared aerodynamic wind noise
    const windVol = Math.min(0.11, (speedMs * speedMs * 0.000014 + speedMs * 0.0004)) * this.settings.environment;
    this.windFilter?.frequency.setTargetAtTime(380 + speedMs * 11, now, 0.06);
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.07);

    // Off-track gravel/grass scrub
    const offRoad = surface === 'gravel' || surface === 'grass';
    const surfVol = offRoad && speedMs > 3 ? Math.min(0.12, speedMs * 0.0038) * this.settings.environment : 0;
    this.surfaceGain?.gain.setTargetAtTime(surfVol, now, 0.04);

    // Tire squeal (crisp bite on hard dry cornering/slides)
    const squealVol =
      !offRoad && !isRaining && lateralSlipSpeed > 2.6
        ? Math.min(0.11, (lateralSlipSpeed - 2.6) * 0.015) * this.settings.environment
        : 0;
    this.squealFilter?.frequency.setTargetAtTime(1020 + Math.min(540, lateralSlipSpeed * 34), now, 0.04);
    this.squealGain?.gain.setTargetAtTime(squealVol, now, 0.04);

    // Curb rumble
    const curbVol = surface === 'curb' && speedMs > 10 ? 0.045 * this.settings.environment : 0;
    this.curbGain?.gain.setTargetAtTime(curbVol, now, 0.025);

    // Rain ambience
    const rainVol = isRaining ? 0.05 * this.settings.environment : 0;
    this.rainGain?.gain.setTargetAtTime(rainVol, now, 0.18);

    // MGU-K Electric ERS Overtake Boost Whine + Pressurized Nitro Jet Whoosh
    if (this.ersOsc && this.ersGain) {
      this.ersOsc.frequency.setTargetAtTime(1180 + speedMs * 22 + revCor * 620, now, 0.03);
      this.ersGain.gain.setTargetAtTime(ersActive ? 0.042 * this.settings.engine : 0, now, 0.04);
    }
    if (this.nitroFilter && this.nitroGain) {
      this.nitroFilter.frequency.setTargetAtTime(780 + speedMs * 14 + revCor * 520, now, 0.04);
      this.nitroGain.gain.setTargetAtTime(ersActive ? 0.14 * this.settings.environment : 0, now, 0.05);
    }

    // Grandstand Crowd Cheer Swell near main straight / stands
    if (this.crowdGain) {
      const crowdVol = Math.min(0.085, crowdProximity * (0.04 + Math.min(0.045, speedMs * 0.0007))) * this.settings.environment;
      this.crowdGain.gain.setTargetAtTime(crowdVol, now, 0.16);
    }
  }

  /** Rolling low-frequency thunderclap boom triggered right after a lightning strike. */
  public playThunder(): void {
    if (!this.ctx || !this.compressor || !this.noiseBuf) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const delay = 0.08 + Math.random() * 0.25;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, now + delay);
    lp.frequency.exponentialRampToValueAtTime(58, now + delay + 2.4);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now + delay);
    g.gain.linearRampToValueAtTime(0.42 * this.settings.environment, now + delay + 0.09);
    g.gain.exponentialRampToValueAtTime(0.18 * this.settings.environment, now + delay + 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + delay + 2.6);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.compressor);
    src.start(now + delay);
    src.stop(now + delay + 2.7);
  }
}
