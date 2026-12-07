import type { GameSettings } from "./GameSettings";

/** A tiny procedural ambience and UI sound bus; no external audio assets are required. */
export class LanternAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: GainNode | null = null;
  private effects: GainNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private settings: Readonly<GameSettings> | null = null;

  start(settings: Readonly<GameSettings>): void {
    this.settings = settings;
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) return;
    if (!this.context) this.createGraph(AudioContextConstructor);
    this.applyVolumes(settings);
    void this.context?.resume().catch(() => undefined);
  }

  applyVolumes(settings: Readonly<GameSettings>): void {
    this.settings = settings;
    if (!this.context || !this.master || !this.ambience || !this.effects) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(settings.masterVolume, now, 0.08);
    this.ambience.gain.setTargetAtTime(settings.ambienceVolume, now, 0.12);
    this.effects.gain.setTargetAtTime(settings.effectsVolume, now, 0.04);
  }

  playUiNote(kind: "select" | "confirm" | "discover" = "select"): void {
    const settings = this.settings;
    if (!settings || settings.masterVolume <= 0 || settings.effectsVolume <= 0) return;
    if (!this.context) this.start(settings);
    const context = this.context;
    const destination = this.effects;
    if (!context || !destination) return;
    void context.resume().catch(() => undefined);
    const frequency = kind === "discover" ? 740 : kind === "confirm" ? 520 : 390;
    const duration = kind === "discover" ? 0.36 : 0.13;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = kind === "discover" ? "sine" : "triangle";
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * (kind === "discover" ? 1.45 : 0.82), now + duration);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(kind === "discover" ? 0.12 : 0.055, now + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(envelope);
    envelope.connect(destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
  }

  dispose(): void {
    for (const oscillator of this.oscillators) {
      try { oscillator.stop(); } catch { /* already stopped */ }
      oscillator.disconnect();
    }
    this.oscillators.length = 0;
    if (this.context && this.context.state !== "closed") void this.context.close();
    this.context = null;
    this.master = null;
    this.ambience = null;
    this.effects = null;
  }

  private createGraph(AudioContextConstructor: typeof AudioContext): void {
    const context = new AudioContextConstructor();
    this.context = context;
    this.master = context.createGain();
    this.ambience = context.createGain();
    this.effects = context.createGain();
    this.ambience.connect(this.master);
    this.effects.connect(this.master);
    this.master.connect(context.destination);

    const low = context.createOscillator();
    const high = context.createOscillator();
    const lowGain = context.createGain();
    const highGain = context.createGain();
    const filter = context.createBiquadFilter();
    low.type = "sine";
    low.frequency.value = 55;
    high.type = "triangle";
    high.frequency.value = 82.41;
    lowGain.gain.value = 0.018;
    highGain.gain.value = 0.006;
    filter.type = "lowpass";
    filter.frequency.value = 190;
    low.connect(lowGain);
    high.connect(highGain);
    lowGain.connect(filter);
    highGain.connect(filter);
    filter.connect(this.ambience);
    low.start();
    high.start();
    this.oscillators.push(low, high);
  }
}
