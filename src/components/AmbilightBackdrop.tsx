import { RefObject, useEffect, useRef } from 'react';
import { AmbilightGrid } from '../utils/thumbPalette';
import { BeatDetector } from '../utils/audioReactor';

interface AmbilightBackdropProps {
  grid: AmbilightGrid;
  intensity: number;
  spread: number;
  boost: number;
  position: 'video' | 'screen';
  ambientReactive: boolean;
  isPlaying: boolean;
  analyser: AnalyserNode | null;
  sleepFadeFactor: number;
  fastTransition: boolean;
  targetRef: RefObject<HTMLDivElement | null>;
}

export function AmbilightBackdrop({
  grid,
  intensity,
  spread,
  boost,
  position,
  ambientReactive,
  isPlaying,
  analyser,
  sleepFadeFactor,
  fastTransition,
  targetRef
}: AmbilightBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetGridRef = useRef<AmbilightGrid>(grid);
  const propsRef = useRef({
    intensity,
    spread,
    boost,
    position,
    ambientReactive,
    isPlaying,
    analyser,
    sleepFadeFactor,
    fastTransition
  });

  useEffect(() => {
    targetGridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    propsRef.current = {
      intensity,
      spread,
      boost,
      position,
      ambientReactive,
      isPlaying,
      analyser,
      sleepFadeFactor,
      fastTransition
    };
  }, [intensity, spread, boost, position, ambientReactive, isPlaying, analyser, sleepFadeFactor, fastTransition]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const microCanvas = document.createElement('canvas');
    microCanvas.width = 5;
    microCanvas.height = 3;
    const microCtx = microCanvas.getContext('2d');
    if (!microCtx) return;

    const imgData = microCtx.createImageData(5, 3);
    const currentGrid: number[][] = targetGridRef.current.map(([r, g, b]) => [r, g, b]);
    const detector = new BeatDetector();
    let freqBuf: Uint8Array | null = null;
    let phase = 0;
    let smoothBass = 0.08;
    let rafId = 0;
    let lastDrawTime = 0;

    let cachedRect: DOMRect | null = null;
    let lastRectMeasure = 0;

    const maskCanvas = document.createElement('canvas');
    const maskCtx = maskCanvas.getContext('2d');
    let lastMaskKey = '';

    const resize = () => {
      const w = Math.max(128, Math.round(window.innerWidth * 0.15));
      const h = Math.max(72, Math.round(window.innerHeight * 0.15));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (maskCanvas.width !== w || maskCanvas.height !== h) {
        maskCanvas.width = w;
        maskCanvas.height = h;
        lastMaskKey = '';
      }
      cachedRect = null;
      lastRectMeasure = 0;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (document.hidden) return;

      const p = propsRef.current;
      const minInterval = p.isPlaying ? 14 : 48;
      if (lastDrawTime && now - lastDrawTime < minInterval) return;
      const dt = lastDrawTime ? now - lastDrawTime : 16.67;
      lastDrawTime = now;
      const dtScale = Math.min(2.5, Math.max(0.5, dt / 16.67));

      const w = canvas.width;
      const h = canvas.height;

      if (p.analyser && (!freqBuf || freqBuf.length !== p.analyser.frequencyBinCount)) {
        freqBuf = new Uint8Array(p.analyser.frequencyBinCount);
      }

      phase += (p.isPlaying ? 0.052 : 0.01) * dtScale;
      const bands = detector.sample(p.analyser, freqBuf, p.isPlaying, phase);
      smoothBass += (bands.bass - smoothBass) * (bands.bass > smoothBass ? 0.42 : 0.14);

      const lerpRate = Math.min(0.65, (p.fastTransition ? 0.16 : 0.065) * dtScale);
      const target = targetGridRef.current;
      const mult = 1 + (p.boost / 100) * 0.58;

      for (let i = 0; i < 15; i++) {
        const dst = currentGrid[i] || [124, 92, 224];
        const src = target[i] || dst;
        dst[0] += (src[0] - dst[0]) * lerpRate;
        dst[1] += (src[1] - dst[1]) * lerpRate;
        dst[2] += (src[2] - dst[2]) * lerpRate;
        currentGrid[i] = dst;

        const px = i * 4;
        imgData.data[px] = Math.min(255, Math.round(dst[0] * mult));
        imgData.data[px + 1] = Math.min(255, Math.round(dst[1] * mult));
        imgData.data[px + 2] = Math.min(255, Math.round(dst[2] * mult));
        imgData.data[px + 3] = 255;
      }
      microCtx.putImageData(imgData, 0, 0);

      ctx.clearRect(0, 0, w, h);

      const opacity = Math.min(1, p.intensity * p.sleepFadeFactor);
      if (opacity > 0.01) {
        const reactPulse = p.ambientReactive && p.isPlaying ? 1 + smoothBass * 0.14 + bands.beatPulse * 0.1 : 1;
        const spreadNorm = Math.max(0.3, p.spread / 100) * reactPulse;

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.globalAlpha = Math.min(0.96, 0.72 * opacity * (p.ambientReactive && p.isPlaying ? 0.9 + smoothBass * 0.22 : 1));

        if (p.position === 'screen') {
          const padX = w * 0.04;
          const padY = h * 0.04;
          ctx.drawImage(microCanvas, -padX, -padY, w + padX * 2, h + padY * 2);
        } else {
          if (!cachedRect || now - lastRectMeasure >= 260) {
            cachedRect = targetRef.current?.getBoundingClientRect() ?? null;
            lastRectMeasure = now;
          }
          const rect = cachedRect;
          const scaleX = w / Math.max(1, window.innerWidth);
          const scaleY = h / Math.max(1, window.innerHeight);

          const baseW = rect ? rect.width * scaleX : w * 0.42;
          const baseH = rect ? rect.height * scaleY : h * 0.42;
          const cx = rect ? (rect.left + rect.width / 2) * scaleX : w * 0.5;
          const cy = rect ? (rect.top + rect.height / 2) * scaleY : h * 0.48;

          const haloScale = 1.45 + spreadNorm * 0.95;
          const drawW = baseW * haloScale;
          const drawH = baseH * haloScale;

          ctx.drawImage(microCanvas, cx - drawW / 2, cy - drawH / 2, drawW, drawH);

          if (maskCtx) {
            const r0 = Math.min(baseW, baseH) * 0.15;
            const r1 = Math.max(drawW, drawH) * 0.64;
            const mKey = `${w}x${h}:${Math.round(cx)}:${Math.round(cy)}:${Math.round(r0)}:${Math.round(r1)}`;
            if (mKey !== lastMaskKey) {
              lastMaskKey = mKey;
              maskCtx.clearRect(0, 0, w, h);
              const mask = maskCtx.createRadialGradient(cx, cy, r0, cx, cy, r1);
              mask.addColorStop(0, 'rgba(0,0,0,1)');
              mask.addColorStop(0.62, 'rgba(0,0,0,0.72)');
              mask.addColorStop(1, 'rgba(0,0,0,0)');
              maskCtx.fillStyle = mask;
              maskCtx.fillRect(0, 0, w, h);
            }
            ctx.globalCompositeOperation = 'destination-in';
            ctx.drawImage(maskCanvas, 0, 0);
          }
        }
        ctx.restore();
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [targetRef]);

  const blurPx = position === 'screen' ? Math.round(52 + spread * 0.45) : Math.round(42 + spread * 0.4);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-[1]"
      style={{
        filter: `blur(${blurPx}px) saturate(1.45)`,
        transform: 'translate3d(0, 0, 0) scale(1.06)',
        willChange: 'transform, opacity',
        contain: 'strict'
      }}
    />
  );
}
