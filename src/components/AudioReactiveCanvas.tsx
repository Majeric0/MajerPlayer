import { useEffect, useRef } from 'react';
import { PaletteColors, ParticleStyle } from '../types/customization';
import { BeatDetector } from '../utils/audioReactor';

interface AudioReactiveCanvasProps {
  isPlaying: boolean;
  analyser: AnalyserNode | null;
  palette: PaletteColors;
  intensity: number;
  spread: number;
  boost: number;
  position: 'video' | 'screen';
  ambientReactive: boolean;
  particleStyle: ParticleStyle;
  particleDensity: number;
  beatRipples: boolean;
  sleepFadeFactor: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  hueSlot: 0 | 1 | 2;
  phase: number;
  spark: number;
}

interface Shockwave {
  r: number;
  maxR: number;
  alpha: number;
  width: number;
  slot: 0 | 1 | 2;
}

export function AudioReactiveCanvas({
  isPlaying,
  analyser,
  palette,
  intensity,
  spread,
  boost,
  position,
  ambientReactive,
  particleStyle,
  particleDensity,
  beatRipples,
  sleepFadeFactor
}: AudioReactiveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef(palette);
  const propsRef = useRef({
    isPlaying,
    analyser,
    intensity,
    spread,
    boost,
    position,
    ambientReactive,
    particleStyle,
    particleDensity,
    beatRipples,
    sleepFadeFactor
  });

  useEffect(() => {
    paletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    propsRef.current = {
      isPlaying,
      analyser,
      intensity,
      spread,
      boost,
      position,
      ambientReactive,
      particleStyle,
      particleDensity,
      beatRipples,
      sleepFadeFactor
    };
  }, [
    isPlaying,
    analyser,
    intensity,
    spread,
    boost,
    position,
    ambientReactive,
    particleStyle,
    particleDensity,
    beatRipples,
    sleepFadeFactor
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const detector = new BeatDetector();
    let freqBuf: Uint8Array | null = null;
    let rafId = 0;
    let lastDrawTime = 0;
    let phase = 0;
    let smoothBass = 0.1;
    let smoothMids = 0.1;
    let smoothHighs = 0.08;
    const particles: Particle[] = [];
    const ripples: Shockwave[] = [];

    // Pre-rendered 32x32 radial glow sprites (left, center, right) to replace up to 68 createRadialGradient calls/frame
    const spriteCanvases: HTMLCanvasElement[] = [0, 1, 2].map(() => {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      return c;
    });
    let lastSpriteSig = '';

    const rebuildSprites = (
      leftC: [number, number, number],
      centerC: [number, number, number],
      rightC: [number, number, number]
    ) => {
      const colors = [leftC, centerC, rightC];
      const sig = colors
        .map((rgb) => `${rgb[0] >> 2},${rgb[1] >> 2},${rgb[2] >> 2}`)
        .join('|');
      if (sig === lastSpriteSig) return;
      lastSpriteSig = sig;
      for (let s = 0; s < 3; s++) {
        const sc = spriteCanvases[s];
        const sctx = sc.getContext('2d');
        if (!sctx) continue;
        const [r, g, b] = colors[s];
        sctx.clearRect(0, 0, 32, 32);
        const grad = sctx.createRadialGradient(16, 16, 0, 16, 16, 16);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
        grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, 0.45)`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 32, 32);
      }
    };

    const resize = () => {
      const targetW = Math.min(1120, Math.max(320, Math.round(window.innerWidth * 0.5)));
      const aspect = window.innerHeight / Math.max(1, window.innerWidth);
      const targetH = Math.max(200, Math.round(targetW * aspect));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const spawnParticle = (w: number, h: number, atBottom = false, spark = 0): Particle => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.25 + Math.random() * 0.75;
      return {
        x: Math.random() * w,
        y: atBottom ? h + 10 : Math.random() * h,
        vx: propsRef.current.particleStyle === 'embers' ? (Math.random() - 0.5) * 0.55 : Math.cos(angle) * speed,
        vy: propsRef.current.particleStyle === 'embers' ? -(0.45 + Math.random() * 1.1) : Math.sin(angle) * speed,
        size: 1.2 + Math.random() * 2.6,
        alpha: 0.25 + Math.random() * 0.65,
        hueSlot: (Math.floor(Math.random() * 3) as 0 | 1 | 2),
        phase: Math.random() * Math.PI * 2,
        spark
      };
    };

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
      const pal = paletteRef.current;

      if (p.analyser && (!freqBuf || freqBuf.length !== p.analyser.frequencyBinCount)) {
        freqBuf = new Uint8Array(p.analyser.frequencyBinCount);
      }

      phase += (p.isPlaying ? 0.055 : 0.011) * dtScale;
      const bands = detector.sample(p.analyser, freqBuf, p.isPlaying, phase);

      smoothBass += (bands.bass - smoothBass) * (bands.bass > smoothBass ? 0.45 : 0.16);
      smoothMids += (bands.mids - smoothMids) * (bands.mids > smoothMids ? 0.38 : 0.14);
      smoothHighs += (bands.highs - smoothHighs) * (bands.highs > smoothHighs ? 0.48 : 0.18);

      const boostMult = 1 + (p.boost / 100) * 0.6;
      const toColor = (rgb: [number, number, number]): [number, number, number] => [
        Math.min(255, Math.round(rgb[0] * boostMult)),
        Math.min(255, Math.round(rgb[1] * boostMult)),
        Math.min(255, Math.round(rgb[2] * boostMult))
      ];
      const leftC = toColor(pal.left);
      const centerC = toColor(pal.center);
      const rightC = toColor(pal.right);
      const slotColor = (slot: 0 | 1 | 2) => (slot === 0 ? leftC : slot === 1 ? centerC : rightC);

      if (p.particleStyle === 'stardust') {
        rebuildSprites(leftC, centerC, rightC);
      }

      ctx.clearRect(0, 0, w, h);

      // 1. Living Audio-Reactive Ambient Light Lobes (bounded fill rects)
      const reactGain = p.ambientReactive ? smoothBass * 0.48 + bands.beatPulse * 0.34 : 0;
      const baseAlpha = Math.min(1, p.intensity * p.sleepFadeFactor);
      if (baseAlpha > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const spreadScale = (p.spread / 100) * (1 + reactGain * 0.28);
        const orbit = p.ambientReactive ? 0.075 + smoothMids * 0.06 : 0.035;

        const lobes: Array<{ x: number; y: number; r: number; c: [number, number, number]; a: number }> =
          p.position === 'screen'
            ? [
                {
                  x: w * (0.14 + Math.sin(phase * 0.35) * orbit),
                  y: h * (0.2 + Math.cos(phase * 0.28) * orbit),
                  r: Math.max(w, h) * 0.52 * spreadScale,
                  c: leftC,
                  a: 0.36 + reactGain * 0.34
                },
                {
                  x: w * (0.86 + Math.cos(phase * 0.32) * orbit),
                  y: h * (0.78 + Math.sin(phase * 0.25) * orbit),
                  r: Math.max(w, h) * 0.52 * spreadScale,
                  c: rightC,
                  a: 0.34 + reactGain * 0.34
                },
                {
                  x: w * (0.5 + Math.sin(phase * 0.22) * 0.05),
                  y: h * (0.48 + Math.cos(phase * 0.19) * 0.04),
                  r: Math.max(w, h) * (0.44 + smoothHighs * 0.14) * spreadScale,
                  c: centerC,
                  a: 0.26 + reactGain * 0.38
                }
              ]
            : [
                {
                  x: w * (0.5 + Math.sin(phase * 0.3) * orbit * 0.7),
                  y: h * (0.47 + Math.cos(phase * 0.24) * orbit * 0.7),
                  r: Math.min(w, h) * (0.48 + smoothBass * 0.16) * spreadScale,
                  c: centerC,
                  a: 0.34 + reactGain * 0.38
                },
                {
                  x: w * (0.28 + Math.cos(phase * 0.4) * orbit),
                  y: h * (0.36 + Math.sin(phase * 0.33) * orbit),
                  r: Math.min(w, h) * 0.42 * spreadScale,
                  c: leftC,
                  a: 0.24 + smoothMids * 0.25 + reactGain * 0.2
                },
                {
                  x: w * (0.72 + Math.sin(phase * 0.37) * orbit),
                  y: h * (0.62 + Math.cos(phase * 0.29) * orbit),
                  r: Math.min(w, h) * 0.42 * spreadScale,
                  c: rightC,
                  a: 0.24 + smoothHighs * 0.26 + reactGain * 0.2
                }
              ];

        for (let i = 0; i < lobes.length; i++) {
          const lobe = lobes[i];
          const rad = Math.max(40, lobe.r);
          const alpha = Math.min(0.82, lobe.a * baseAlpha);
          const g = ctx.createRadialGradient(lobe.x, lobe.y, 0, lobe.x, lobe.y, rad);
          g.addColorStop(0, `rgba(${lobe.c[0]}, ${lobe.c[1]}, ${lobe.c[2]}, ${alpha.toFixed(3)})`);
          g.addColorStop(0.55, `rgba(${lobe.c[0]}, ${lobe.c[1]}, ${lobe.c[2]}, ${(alpha * 0.35).toFixed(3)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          const x0 = Math.max(0, Math.floor(lobe.x - rad));
          const y0 = Math.max(0, Math.floor(lobe.y - rad));
          const x1 = Math.min(w, Math.ceil(lobe.x + rad));
          const y1 = Math.min(h, Math.ceil(lobe.y + rad));
          if (x1 > x0 && y1 > y0) {
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          }
        }
        ctx.restore();
      }

      // 2. Beat Shockwave Ripples from center stage
      if (p.beatRipples && p.isPlaying) {
        if (bands.beatTriggered && ripples.length < 7) {
          ripples.push({
            r: Math.min(w, h) * 0.14,
            maxR: Math.max(w, h) * 0.56,
            alpha: 0.42 + smoothBass * 0.25,
            width: 1.8 + smoothBass * 2.4,
            slot: Math.random() > 0.5 ? 1 : Math.random() > 0.5 ? 0 : 2
          });
        }
        if (ripples.length > 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (let i = ripples.length - 1; i >= 0; i--) {
            const rp = ripples[i];
            rp.r += (3.2 + smoothBass * 4.6) * dtScale;
            rp.alpha *= 0.968;
            if (rp.r >= rp.maxR || rp.alpha <= 0.012) {
              ripples.splice(i, 1);
              continue;
            }
            const c = slotColor(rp.slot);
            ctx.strokeStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(rp.alpha * p.sleepFadeFactor).toFixed(3)})`;
            ctx.lineWidth = rp.width;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.47, rp.r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }
      } else {
        ripples.length = 0;
      }

      // 3. Audio-Reactive Particle Field
      if (p.particleStyle !== 'off') {
        const targetCount = Math.round(
          (p.particleStyle === 'constellation' ? 40 : 62) * Math.max(0.2, p.particleDensity)
        );
        while (particles.length < targetCount) {
          particles.push(spawnParticle(w, h, false, 0));
        }
        if (particles.length > targetCount) {
          particles.length = targetCount;
        }

        // Extra spark energy on beat hits
        if (bands.beatTriggered && p.isPlaying) {
          for (let i = 0; i < particles.length; i += 4) {
            particles[i].spark = 1;
          }
        }

        const speedBoost = (p.isPlaying ? 1 + smoothBass * 2.4 + bands.beatPulse * 1.3 : 0.35) * dtScale;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          pt.spark *= 0.91;

          if (p.particleStyle === 'embers') {
            pt.x += pt.vx * speedBoost + Math.sin(phase * 1.3 + pt.phase) * (0.32 + smoothMids * 0.72) * dtScale;
            pt.y += pt.vy * speedBoost;
            if (pt.y < -16) {
              particles[i] = spawnParticle(w, h, true, 0.25);
              continue;
            }
          } else {
            pt.x += pt.vx * speedBoost;
            pt.y += pt.vy * speedBoost;
            if (pt.x < -20) pt.x = w + 16;
            if (pt.x > w + 20) pt.x = -16;
            if (pt.y < -20) pt.y = h + 16;
            if (pt.y > h + 20) pt.y = -16;
          }

          const c = slotColor(pt.hueSlot);
          const twinkle = 0.65 + 0.35 * Math.sin(phase * 3 + pt.phase);
          const radius =
            pt.size *
            (1 + (p.isPlaying ? smoothBass * 0.65 + smoothHighs * 0.55 + pt.spark * 0.8 : 0));
          const a = Math.min(
            0.95,
            pt.alpha * twinkle * (0.42 + (p.isPlaying ? smoothHighs * 0.48 + pt.spark * 0.42 : 0.08)) * p.sleepFadeFactor
          );

          if (p.particleStyle === 'stardust' && radius > 2.2) {
            const haloR = radius * 3.4;
            ctx.globalAlpha = a;
            ctx.drawImage(spriteCanvases[pt.hueSlot], pt.x - haloR, pt.y - haloR, haloR * 2, haloR * 2);
          } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;

        if (p.particleStyle === 'constellation') {
          const linkDist = Math.min(w, h) * (0.14 + smoothMids * 0.04);
          const linkDistSq = linkDist * linkDist;
          const linkAlphaBase = (0.12 + smoothBass * 0.24 + bands.beatPulse * 0.16) * p.sleepFadeFactor;
          ctx.lineWidth = 1;
          for (let i = 0; i < particles.length; i++) {
            const aPt = particles[i];
            for (let j = i + 1; j < particles.length; j++) {
              const bPt = particles[j];
              const dx = aPt.x - bPt.x;
              const dy = aPt.y - bPt.y;
              const distSq = dx * dx + dy * dy;
              if (distSq < linkDistSq) {
                const falloff = 1 - Math.sqrt(distSq) / linkDist;
                ctx.strokeStyle = `rgba(${centerC[0]}, ${centerC[1]}, ${centerC[2]}, ${(
                  linkAlphaBase * falloff
                ).toFixed(2)})`;
                ctx.beginPath();
                ctx.moveTo(aPt.x, aPt.y);
                ctx.lineTo(bPt.x, bPt.y);
                ctx.stroke();
              }
            }
          }
        }

        ctx.restore();
      } else {
        particles.length = 0;
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 w-full h-full z-[2]"
      style={{ contain: 'strict', willChange: 'transform' }}
    />
  );
}
