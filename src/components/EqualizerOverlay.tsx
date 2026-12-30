import { useEffect, useRef } from 'react';
import { ArtEqStyle, EqPlacement, VideoEqStyle } from '../types/customization';
import { BeatDetector, sampleLogBin } from '../utils/audioReactor';

interface EqualizerOverlayProps {
  mode: 'art' | 'video';
  style: ArtEqStyle | VideoEqStyle;
  placement: EqPlacement;
  isPlaying: boolean;
  sensitivity: number;
  opacity: number;
  analyser?: AnalyserNode | null;
  palette: {
    left: [number, number, number];
    center: [number, number, number];
    right: [number, number, number];
    accent: string;
  };
}

export function EqualizerOverlay({
  mode,
  style,
  placement,
  isPlaying,
  sensitivity,
  opacity,
  analyser,
  palette
}: EqualizerOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef(palette);
  const stateRef = useRef({
    mode,
    style,
    placement,
    isPlaying,
    sensitivity,
    analyser
  });

  useEffect(() => {
    paletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    stateRef.current = {
      mode,
      style,
      placement,
      isPlaying,
      sensitivity,
      analyser
    };
  }, [mode, style, placement, isPlaying, sensitivity, analyser]);

  useEffect(() => {
    if (style === 'off') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDrawTime = 0;
    let phase = 0;
    let ringSpin = 0;
    const barCount =
      placement === 'backdrop' ? 64 : placement === 'under' || placement === 'dock' ? 44 : 34;
    const smoothed = new Array<number>(barCount).fill(0.06);
    const peaks = new Array<number>(barCount).fill(0.06);
    const detector = new BeatDetector();
    let freqBuffer: Uint8Array | null = null;

    let cachedPalSig = '';
    let cachedBarStyles: string[] = [];
    let cachedWaveGrad: CanvasGradient | null = null;
    let cachedWaveKey = '';

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (document.hidden) return;

      const s = stateRef.current;
      const minInterval = s.isPlaying ? 14 : 48;
      if (lastDrawTime && now - lastDrawTime < minInterval) return;
      const dt = lastDrawTime ? now - lastDrawTime : 16.67;
      lastDrawTime = now;
      const dtScale = Math.min(2.5, Math.max(0.5, dt / 16.67));

      const pal = paletteRef.current;
      const w = canvas.width;
      const h = canvas.height;

      if (s.analyser && (!freqBuffer || freqBuffer.length !== s.analyser.frequencyBinCount)) {
        freqBuffer = new Uint8Array(s.analyser.frequencyBinCount);
      }

      phase += (s.isPlaying ? 0.072 : 0.012) * dtScale;
      const bands = detector.sample(s.analyser, freqBuffer, s.isPlaying, phase);
      ringSpin += (s.isPlaying ? 0.004 + bands.mids * 0.012 : 0.001) * dtScale;

      ctx.clearRect(0, 0, w, h);

      const [lr, lg, lb] = pal.left;
      const [cr, cg, cb] = pal.center;
      const [rr, rg, rb] = pal.right;

      const palSig = `${lr >> 2},${lg >> 2},${lb >> 2}|${cr >> 2},${cg >> 2},${cb >> 2}|${rr >> 2},${rg >> 2},${rb >> 2}`;
      if (palSig !== cachedPalSig) {
        cachedPalSig = palSig;
        cachedBarStyles = new Array<string>(barCount);
        for (let i = 0; i < barCount; i++) {
          const norm = i / Math.max(1, barCount - 1);
          const r = Math.round(lr * (1 - norm) + rr * norm);
          const g = Math.round(lg * (1 - norm) + rg * norm);
          const b = Math.round(lb * (1 - norm) + rb * norm);
          cachedBarStyles[i] = `rgba(${Math.round((r + cr) / 2)}, ${Math.round((g + cg) / 2)}, ${Math.round((b + cb) / 2)}, 0.94)`;
        }
      }

      let energySum = 0;
      for (let i = 0; i < barCount; i++) {
        const norm = i / Math.max(1, barCount - 1);
        const isBass = norm < 0.24;
        const isHigh = norm > 0.7;
        const bell = 1 - Math.abs(norm - 0.5) * 0.35;

        let audioEnergy = 0;
        if (s.analyser && freqBuffer && s.isPlaying) {
          audioEnergy = sampleLogBin(freqBuffer, norm);
        }

        const harmonicMotion = s.isPlaying
          ? (0.14 +
              0.44 *
                Math.abs(
                  Math.sin(phase * 1.85 + i * 0.52) * Math.cos(phase * 1.25 - i * 0.31)
                ) +
              (isBass
                ? bands.bass * 0.85 + bands.beatPulse * 0.45
                : isHigh
                  ? bands.highs * 0.9 + Math.abs(Math.sin(phase * 4.8 + i)) * 0.25
                  : bands.mids * 0.75 + bands.beatPulse * 0.25)) *
            bell
          : 0.05;

        const rawTarget =
          audioEnergy > 0.02
            ? audioEnergy * 0.85 + harmonicMotion * 0.22
            : harmonicMotion;

        const combined = Math.min(1, rawTarget * s.sensitivity);
        const lerpRate = combined > smoothed[i] ? 0.66 : 0.22;
        smoothed[i] += (combined - smoothed[i]) * lerpRate;
        energySum += smoothed[i];

        if (smoothed[i] >= peaks[i]) {
          peaks[i] = smoothed[i];
        } else {
          peaks[i] = Math.max(smoothed[i], peaks[i] - 0.012 * dtScale);
        }
      }

      const avgEnergy = energySum / barCount;

      if (s.style === 'bars') {
        const isStrip = s.placement === 'under' || s.placement === 'dock';
        const bottomPad = isStrip ? 4 : s.placement === 'backdrop' ? h * 0.14 : 10;
        const maxBarH = isStrip
          ? h * 0.86
          : s.placement === 'backdrop'
            ? h * 0.42
            : s.placement === 'around'
              ? h * 0.24
              : h * 0.34;
        const areaW = s.placement === 'backdrop' ? w * 0.94 : w * 0.9;
        const startX = (w - areaW) / 2;
        const slot = areaW / barCount;
        const barW = Math.max(3, slot * 0.58);

        // Soft behind-bar glow layer (replaces expensive per-bar shadowBlur)
        ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.14 + bands.beatPulse * 0.16).toFixed(2)})`;
        for (let i = 0; i < barCount; i++) {
          const barH = Math.max(3, smoothed[i] * maxBarH);
          const x = startX + i * slot + (slot - barW) / 2;
          const y = isStrip ? (h - barH) / 2 : h - bottomPad - barH;
          ctx.beginPath();
          ctx.roundRect(x - 1.5, y - 1.5, barW + 3, barH + 3, 4);
          ctx.fill();
        }

        for (let i = 0; i < barCount; i++) {
          const barH = Math.max(3, smoothed[i] * maxBarH);
          const x = startX + i * slot + (slot - barW) / 2;
          const y = isStrip ? (h - barH) / 2 : h - bottomPad - barH;

          ctx.fillStyle = cachedBarStyles[i];
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 3);
          ctx.fill();

          if (!isStrip && peaks[i] > 0.12) {
            const peakY = h - bottomPad - peaks[i] * maxBarH - 4;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
            ctx.beginPath();
            ctx.roundRect(x, Math.max(4, peakY), barW, 2.5, 1.5);
            ctx.fill();
          }
        }
      } else if (s.style === 'wave') {
        const isStrip = s.placement === 'under' || s.placement === 'dock';
        const centerY = isStrip ? h * 0.5 : s.placement === 'backdrop' ? h * 0.72 : h * 0.82;
        const maxAmp = isStrip ? h * 0.46 : s.placement === 'backdrop' ? h * 0.21 : h * 0.19;

        const wKey = `${w}:${palSig}`;
        if (!cachedWaveGrad || wKey !== cachedWaveKey) {
          cachedWaveKey = wKey;
          const g = ctx.createLinearGradient(0, 0, w, 0);
          g.addColorStop(0, `rgba(${lr}, ${lg}, ${lb}, 0.95)`);
          g.addColorStop(0.5, `rgba(${cr}, ${cg}, ${cb}, 0.98)`);
          g.addColorStop(1, `rgba(${rr}, ${rg}, ${rb}, 0.95)`);
          cachedWaveGrad = g;
        }

        const samples = 84;
        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const t = i / samples;
          const x = t * w;
          const idx = Math.min(barCount - 1, Math.floor(t * barCount));
          const env = Math.sin(t * Math.PI);
          const offset = Math.sin(phase * 2.6 + i * 0.31) * smoothed[idx] * maxAmp * env;
          const y = centerY - Math.abs(offset);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = samples; i >= 0; i--) {
          const t = i / samples;
          const x = t * w;
          const idx = Math.min(barCount - 1, Math.floor(t * barCount));
          const env = Math.sin(t * Math.PI);
          const offset = Math.sin(phase * 2.6 + i * 0.31) * smoothed[idx] * maxAmp * env;
          ctx.lineTo(x, centerY + Math.abs(offset));
        }
        ctx.closePath();

        ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.2 + avgEnergy * 0.28).toFixed(2)})`;
        ctx.fill();

        // Outer halo stroke + crisp main stroke (replaces expensive shadowBlur)
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.22 + bands.beatPulse * 0.26).toFixed(2)})`;
        ctx.lineWidth = 7 + bands.bass * 4;
        ctx.stroke();

        ctx.strokeStyle = cachedWaveGrad;
        ctx.lineWidth = 2.4 + bands.beatPulse * 1.2;
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.25 + bands.highs * 0.4).toFixed(2)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i <= samples; i++) {
          const t = i / samples;
          const x = t * w;
          const idx = Math.min(barCount - 1, Math.floor(t * barCount));
          const env = Math.sin(t * Math.PI);
          const offset = Math.sin(phase * 3.8 + i * 0.38) * smoothed[idx] * maxAmp * 0.45 * env;
          const y = centerY + offset;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (s.style === 'ring') {
        const cx = w / 2;
        const cy = h / 2;
        const baseR =
          (s.placement === 'around'
            ? Math.min(w, h) * 0.4
            : s.placement === 'backdrop'
              ? Math.min(w, h) * 0.33
              : Math.min(w, h) * (s.mode === 'video' ? 0.24 : 0.29)) +
          bands.bass * 12;
        const spikes = 64;

        ctx.save();
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.22 + bands.beatPulse * 0.45).toFixed(2)})`;
        ctx.lineWidth = 1.8 + bands.bass * 2.2;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR - 4, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineWidth = 2.8;
        ctx.lineCap = 'round';
        for (let i = 0; i < spikes; i++) {
          const angle = (i / spikes) * Math.PI * 2 - Math.PI / 2 + ringSpin;
          const idx = i % barCount;
          const len =
            4 + smoothed[idx] * (Math.min(w, h) * (s.placement === 'around' ? 0.1 : 0.15));
          const x1 = cx + Math.cos(angle) * baseR;
          const y1 = cy + Math.sin(angle) * baseR;
          const x2 = cx + Math.cos(angle) * (baseR + len);
          const y2 = cy + Math.sin(angle) * (baseR + len);

          const mix = (Math.sin(angle) + 1) / 2;
          const r = Math.round(lr * (1 - mix) + rr * mix);
          const g = Math.round(lg * (1 - mix) + rg * mix);
          const b = Math.round(lb * (1 - mix) + rb * mix);

          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.94)`;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (s.style === 'pulse') {
        const rad = Math.min(w, h) * (0.32 + avgEnergy * 0.42 + bands.beatPulse * 0.12);
        const pulseGrad = ctx.createRadialGradient(w / 2, h / 2, rad * 0.1, w / 2, h / 2, rad);
        pulseGrad.addColorStop(
          0,
          `rgba(${cr}, ${cg}, ${cb}, ${Math.min(0.75, 0.48 * avgEnergy + bands.beatPulse * 0.25).toFixed(2)})`
        );
        pulseGrad.addColorStop(
          0.55,
          `rgba(${lr}, ${lg}, ${lb}, ${Math.min(0.55, 0.34 * avgEnergy).toFixed(2)})`
        );
        pulseGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pulseGrad;
        ctx.fillRect(0, 0, w, h);

        if (bands.beatPulse > 0.12) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${(bands.beatPulse * 0.42).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(w / 2, h / 2, rad * (0.58 + (1 - bands.beatPulse) * 0.35), 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (s.style === 'minimal') {
        const y = s.placement === 'under' || s.placement === 'dock' ? h / 2 : h - 10;
        const lineGrad = ctx.createLinearGradient(w * 0.06, y, w * 0.94, y);
        lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
        lineGrad.addColorStop(0.5, `rgba(${cr}, ${cg}, ${cb}, ${(0.6 + avgEnergy * 0.4).toFixed(2)})`);
        lineGrad.addColorStop(1, 'rgba(255,255,255,0)');

        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          const x = w * (0.06 + t * 0.88);
          const env = Math.sin(t * Math.PI);
          const idx = Math.min(barCount - 1, Math.floor(t * barCount));
          const dy = Math.sin(phase * 3.1 + i * 0.4) * smoothed[idx] * (h * 0.16) * env;
          if (i === 0) ctx.moveTo(x, y + dy);
          else ctx.lineTo(x, y + dy);
        }
        const coreW = 2.4 + avgEnergy * 6 + bands.beatPulse * 3;
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, 0.24)`;
        ctx.lineWidth = coreW + 6 + bands.bass * 5;
        ctx.stroke();

        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = coreW;
        ctx.stroke();
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [style, placement]);

  if (style === 'off') return null;

  const isStrip = placement === 'under' || placement === 'dock';
  const canvasW = isStrip || placement === 'backdrop' ? 900 : 640;
  const canvasH = isStrip ? 88 : placement === 'backdrop' ? 500 : mode === 'video' ? 360 : 640;

  const positionClass =
    placement === 'inside'
      ? 'pointer-events-none absolute inset-0 w-full h-full z-10'
      : placement === 'around'
        ? 'pointer-events-none absolute -inset-7 w-[calc(100%+3.5rem)] h-[calc(100%+3.5rem)] z-0'
        : placement === 'backdrop'
          ? 'pointer-events-none fixed inset-0 w-full h-full z-[2]'
          : placement === 'dock'
            ? 'pointer-events-none absolute inset-0 w-full h-full z-0 rounded-[20px]'
            : 'pointer-events-none w-full h-11 mt-2.5 block';

  return (
    <canvas
      ref={canvasRef}
      width={canvasW}
      height={canvasH}
      aria-hidden="true"
      className={`${positionClass} transition-opacity duration-300`}
      style={{ opacity, transform: 'translateZ(0)', willChange: 'opacity' }}
    />
  );
}
