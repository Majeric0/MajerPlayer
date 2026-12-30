export interface AudioBandsState {
  bass: number;
  mids: number;
  highs: number;
  overall: number;
  beatPulse: number;
  beatTriggered: boolean;
}

export class BeatDetector {
  private bassEma = 0.18;
  private pulse = 0;
  private lastTriggerMs = 0;

  sample(
    analyser: AnalyserNode | null | undefined,
    freqBuffer: Uint8Array | null,
    isPlaying: boolean,
    phase: number
  ): AudioBandsState {
    let rawBass = 0;
    let rawMids = 0;
    let rawHighs = 0;
    let hasFftSignal = false;

    if (analyser && freqBuffer && isPlaying) {
      analyser.getByteFrequencyData(freqBuffer as Uint8Array<ArrayBuffer>);
      const len = freqBuffer.length;
      const bassEnd = Math.max(4, Math.floor(len * 0.09));
      const midEnd = Math.max(bassEnd + 8, Math.floor(len * 0.36));
      const highEnd = Math.max(midEnd + 8, Math.floor(len * 0.78));

      let bassPeak = 0;
      let bassSum = 0;
      for (let i = 0; i < bassEnd; i++) {
        const v = freqBuffer[i] / 255;
        bassSum += v;
        if (v > bassPeak) bassPeak = v;
      }

      let midSum = 0;
      for (let i = bassEnd; i < midEnd; i++) {
        midSum += freqBuffer[i] / 255;
      }

      let highSum = 0;
      for (let i = midEnd; i < highEnd; i++) {
        highSum += freqBuffer[i] / 255;
      }

      rawBass = Math.min(1, bassPeak * 0.58 + (bassSum / bassEnd) * 0.65);
      rawMids = Math.min(1, (midSum / Math.max(1, midEnd - bassEnd)) * 1.45);
      rawHighs = Math.min(1, (highSum / Math.max(1, highEnd - midEnd)) * 1.85);
      hasFftSignal = rawBass > 0.02 || rawMids > 0.02 || rawHighs > 0.02;
    }

    // Musical harmonic envelope when playing (fills gaps or runs standalone when Web Audio is suspended)
    const envKick = isPlaying
      ? Math.pow(Math.max(0, Math.sin(phase * 1.95)), 8) * 0.85 +
        Math.pow(Math.max(0, Math.sin(phase * 3.9 + 1.05)), 12) * 0.42
      : 0;
    const envMid = isPlaying
      ? 0.22 + 0.38 * Math.abs(Math.sin(phase * 1.45) * Math.cos(phase * 0.92))
      : 0.04;
    const envHigh = isPlaying
      ? Math.pow(Math.max(0, Math.sin(phase * 5.85 + 0.4)), 10) * 0.62 +
        0.14 * Math.abs(Math.sin(phase * 3.1))
      : 0.03;

    const bass = hasFftSignal ? Math.min(1, rawBass * 0.88 + envKick * 0.18) : envKick;
    const mids = hasFftSignal ? Math.min(1, rawMids * 0.86 + envMid * 0.16) : envMid;
    const highs = hasFftSignal ? Math.min(1, rawHighs * 0.86 + envHigh * 0.18) : envHigh;
    const overall = Math.min(1, bass * 0.48 + mids * 0.32 + highs * 0.2);

    const now = performance.now();
    this.bassEma += (bass - this.bassEma) * 0.08;
    let beatTriggered = false;
    if (isPlaying && bass > this.bassEma * 1.2 + 0.07 && bass > 0.34 && now - this.lastTriggerMs > 170) {
      this.lastTriggerMs = now;
      this.pulse = 1;
      beatTriggered = true;
    } else {
      this.pulse *= 0.87;
    }

    return {
      bass,
      mids,
      highs,
      overall,
      beatPulse: this.pulse,
      beatTriggered
    };
  }
}

export function sampleLogBin(
  freqBuffer: Uint8Array,
  norm: number,
  spreadCount = 0.72
): number {
  const maxBin = Math.max(4, Math.floor(freqBuffer.length * spreadCount));
  const curved = Math.pow(Math.max(0, Math.min(1, norm)), 1.42);
  const centerIdx = Math.min(maxBin - 1, Math.floor(curved * (maxBin - 1)));
  const prev = freqBuffer[Math.max(0, centerIdx - 1)] / 255;
  const curr = freqBuffer[centerIdx] / 255;
  const next = freqBuffer[Math.min(freqBuffer.length - 1, centerIdx + 1)] / 255;
  // Slightly boost upper bins so treble stays lively
  const highBoost = 1 + norm * 0.65;
  return Math.min(1, (prev * 0.25 + curr * 0.5 + next * 0.25) * 1.28 * highBoost);
}
