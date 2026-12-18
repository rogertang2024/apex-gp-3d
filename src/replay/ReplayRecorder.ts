import { ReplayFrame } from '../types';

export class ReplayRecorder {
  private frames: ReplayFrame[] = [];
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
