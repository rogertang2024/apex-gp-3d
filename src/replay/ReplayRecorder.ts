import { ReplayFrame } from '../types';

export interface SavedReplay {
  id: string;
  circuitName: string;
  carName: string;
  mode: string;
  durationSec: number;
  date: string;
  frames: ReplayFrame[];
}

export class ReplayRecorder {
  private frames: ReplayFrame[] = [];
  private savedReplays: SavedReplay[] = [];
  private readonly maxSaved = 5;
  private maxFrames = 60 * 90; // Up to 90 seconds at 30 Hz sample rate (~2700 frames)
  private sampleAccum = 0;

  public clear(): void {
    this.frames = [];
    this.sampleAccum = 0;
  }

  public record(dt: number, elapsedSec: number, cars: ReplayFrame['cars']): void {
    this.sampleAccum += dt;
    if (this.sampleAccum < 1 / 30) return;
    this.sampleAccum = 0;

    this.frames.push({
      time: elapsedSec,
      cars: cars.map((c) => ({ ...c })),
    });

    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
  }

  /**
   * Archives the current recorded race into the rolling last-5-races history.
   */
  public saveCurrentRace(meta: {
    circuitName: string;
    carName: string;
    mode: string;
    durationSec: number;
  }): void {
    if (this.frames.length < 5) return;
    const entry: SavedReplay = {
      id: `rep-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      circuitName: meta.circuitName,
      carName: meta.carName,
      mode: meta.mode.toUpperCase(),
      durationSec: Math.max(0, meta.durationSec),
      date: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      frames: this.frames.map((f) => ({
        time: f.time,
        cars: f.cars.map((c) => ({ ...c })),
      })),
    };
    this.savedReplays.unshift(entry);
    if (this.savedReplays.length > this.maxSaved) {
      this.savedReplays.length = this.maxSaved;
    }
  }

  public getSavedReplays(): SavedReplay[] {
    return this.savedReplays;
  }

  public loadSavedReplay(id: string): boolean {
    const found = this.savedReplays.find((r) => r.id === id);
    if (!found) return false;
    this.frames = found.frames.map((f) => ({
      time: f.time,
      cars: f.cars.map((c) => ({ ...c })),
    }));
    return true;
  }

  public getFrames(): ReplayFrame[] {
    return this.frames;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public getFrameAt(index: number): ReplayFrame | null {
    if (this.frames.length === 0) return null;
    const clamped = Math.max(0, Math.min(this.frames.length - 1, Math.floor(index)));
    return this.frames[clamped];
  }
}
