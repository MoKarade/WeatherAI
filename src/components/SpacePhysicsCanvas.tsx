import { useEffect, useRef } from 'react';

interface SpacePhysicsCanvasProps {
  /** 0 when zoomed into streets, rises to 1 in planetary/orbital view */
  orbitalFactor: number;
  /** Live NOAA SWPC Kp index (0-9) */
  kpIndex: number;
  /** Live DSCOVR solar wind speed in km/s */
  solarWindKms: number;
  /** Whether continuous space animations are enabled */
  enabled: boolean;
  /** Whether magnetic field & solar wind stream should be drawn */
  showMagnetosphere?: boolean;
  /** Pause heavy particles while modal drawer covers screen */
  paused?: boolean;
}

interface PlasmaParticle {
  x: number;
  yNorm: number;
  speedMul: number;
  size: number;
  alpha: number;
  hueType: 0 | 1 | 2;
}

interface DeepStar {
  xNorm: number;
  yNorm: number;
  r: number;
  phase: number;
  twinkleSpeed: number;
}

interface CosmicMeteor {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

function detectLowPowerCanvas(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') || c.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return false;
  }
}

/**
 * Pure off-React-state 2D Canvas cosmic physics stage surrounding the 3D Earth Globe:
 * - Multi-shell animated Magnetosphere dipole ribbons, Kelvin-Helmholtz waves & dayside Bow Shock
 * - Live Solar Wind plasma stream curving around Earth's shield and funneling into polar cusps
 * - Twinkling deep-space stars & occasional cosmic shooting stars
 */
export function SpacePhysicsCanvas({
  orbitalFactor,
  kpIndex,
  solarWindKms,
  enabled,
  showMagnetosphere = true,
  paused = false,
}: SpacePhysicsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ orbitalFactor, kpIndex, solarWindKms, enabled, showMagnetosphere, paused });
  propsRef.current = { orbitalFactor, kpIndex, solarWindKms, enabled, showMagnetosphere, paused };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const lowPower = detectLowPowerCanvas();
    const particleCount = lowPower ? 24 : 78;
    const starCount = lowPower ? 34 : 96;
    const frameIntervalMs = lowPower ? 150 : 24;

    const particles: PlasmaParticle[] = Array.from({ length: particleCount }, (_, i) => ({
      x: ((i * 37) % 100) / 100,
      yNorm: (((i * 61) % 96) + 2) / 100,
      speedMul: 0.72 + ((i * 19) % 55) / 100,
      size: 1.1 + ((i * 13) % 3) * 0.65,
      alpha: 0.35 + ((i * 23) % 55) / 100,
      hueType: (i % 3) as 0 | 1 | 2,
    }));

    const stars: DeepStar[] = Array.from({ length: starCount }, (_, i) => ({
      xNorm: ((i * 73 + 11) % 997) / 997,
      yNorm: ((i * 139 + 29) % 991) / 991,
      r: 0.7 + (i % 3) * 0.5,
      phase: (i * 1.37) % (Math.PI * 2),
      twinkleSpeed: 0.8 + (i % 5) * 0.35,
    }));

    const meteor: CosmicMeteor = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
    };

    let width = 0;
    let height = 0;
    const syncSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        width = nextW;
        height = nextH;
      }
    };
    syncSize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    let rafId = 0;
    let lastTs = 0;
    let prevSec = performance.now() / 1000;

    const renderFrame = (ts: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (ts - lastTs < frameIntervalMs) return;
      lastTs = ts;

      const nowSec = ts / 1000;
      const dt = Math.min(0.12, Math.max(0.008, nowSec - prevSec));
      prevSec = nowSec;

      const {
        orbitalFactor: factor,
        kpIndex: kp,
        solarWindKms: windKms,
        enabled: isOn,
        showMagnetosphere: showMag,
        paused: isPaused,
      } = propsRef.current;

      if (width <= 2 || height <= 2) return;
      ctx.clearRect(0, 0, width, height);

      if (!isOn || isPaused || factor <= 0.04) return;

      const masterAlpha = Math.min(1, factor * 1.1);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const globeShieldRadius = Math.min(width, height) * 0.37;

      // 1. Twinkling outer-space starfield (outside Earth's central disc so we never muddy the globe)
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const sx = s.xNorm * width;
        const sy = s.yNorm * height;
        const distCenter = Math.hypot(sx - cx, sy - cy);
        if (distCenter < globeShieldRadius * 0.88) continue;

        const tw = 0.32 + 0.68 * (0.5 + 0.5 * Math.sin(nowSec * s.twinkleSpeed + s.phase));
        ctx.fillStyle = `rgba(226, 232, 240, ${(tw * 0.72 * masterAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!showMag) return;

      // 2. Animated Sunward Corona Glow on left limb
      const sunPulse = 0.85 + 0.15 * Math.sin(nowSec * 1.4);
      const sunGrad = ctx.createRadialGradient(
        width * 0.02,
        cy,
        width * 0.01,
        width * 0.05,
        cy,
        width * 0.38
      );
      const stormTint = kp >= 5 ? '249, 115, 22' : '250, 204, 21';
      sunGrad.addColorStop(0, `rgba(${stormTint}, ${(0.24 * sunPulse * masterAlpha).toFixed(3)})`);
      sunGrad.addColorStop(0.45, `rgba(56, 189, 248, ${(0.07 * masterAlpha).toFixed(3)})`);
      sunGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, width * 0.48, height);

      // 3. Multi-Shell Dynamic Bow Shock, Dipole Magnetic Ribbons & Nightside Magnetotail Waves
      const compression = Math.min(0.08, Math.max(-0.02, (windKms - 400) / 7000));
      const bowX = cx - globeShieldRadius * (1.30 - compression) + Math.sin(nowSec * 2.1) * 4;
      const baseHueRgb = kp >= 6 ? '232, 121, 249' : kp >= 4 ? '52, 211, 153' : '56, 189, 248';

      ctx.save();
      // Outer Bow Shock Parabolic Wavefront
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = `rgba(${baseHueRgb}, ${(0.44 * masterAlpha).toFixed(3)})`;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = -nowSec * (24 + windKms * 0.035);
      ctx.beginPath();
      ctx.moveTo(cx + globeShieldRadius * 0.34, cy - globeShieldRadius * 1.28);
      ctx.bezierCurveTo(
        bowX,
        cy - globeShieldRadius * 0.88,
        bowX,
        cy + globeShieldRadius * 0.88,
        cx + globeShieldRadius * 0.34,
        cy + globeShieldRadius * 1.28
      );
      ctx.stroke();

      // Inner Magnetopause + Nightside Stretched Kelvin-Helmholtz Magnetotail Lobes
      ctx.setLineDash([]);
      const tailShells = lowPower ? [1.22, 1.54] : [1.14, 1.38, 1.66];
      for (let idx = 0; idx < tailShells.length; idx++) {
        const mult = tailShells[idx];
        const khWave = Math.sin(nowSec * (1.9 + idx * 0.45) + idx * 1.2) * (6 + idx * 3);
        const alphaLobe = (0.34 - idx * 0.07) * masterAlpha;
        ctx.strokeStyle = `rgba(${baseHueRgb}, ${alphaLobe.toFixed(3)})`;
        ctx.lineWidth = idx === 0 ? 1.45 : 1.1;

        // Sunward compressed dipole arc
        const sunReachX = cx - globeShieldRadius * (1.02 + idx * 0.10 - compression * 0.5);
        ctx.beginPath();
        ctx.moveTo(cx, cy - globeShieldRadius * 0.84);
        ctx.bezierCurveTo(
          sunReachX,
          cy - globeShieldRadius * (0.76 + idx * 0.16) + khWave * 0.3,
          sunReachX,
          cy + globeShieldRadius * (0.76 + idx * 0.16) - khWave * 0.3,
          cx,
          cy + globeShieldRadius * 0.84
        );
        ctx.stroke();

        // Nightside stretched magnetotail lobe
        const tailReachX = Math.min(width * 0.96, cx + globeShieldRadius * (mult + 0.35));
        ctx.beginPath();
        ctx.moveTo(cx + globeShieldRadius * 0.10, cy - globeShieldRadius * 0.86);
        ctx.bezierCurveTo(
          tailReachX,
          cy - globeShieldRadius * (0.78 + idx * 0.22) + khWave,
          tailReachX,
          cy + globeShieldRadius * (0.78 + idx * 0.22) + khWave,
          cx + globeShieldRadius * 0.10,
          cy + globeShieldRadius * 0.86
        );
        ctx.stroke();

        // Travelling geomagnetic reconnection pulse gliding along the magnetotail toward polar cusps
        const pulseT = (nowSec * (0.36 + idx * 0.08) + idx * 0.33) % 1;
        const pulseX = tailReachX * (1 - pulseT) + cx * pulseT;
        const pulseSpanY = globeShieldRadius * (0.64 + idx * 0.12) * (1 - pulseT * 0.15) + khWave * (1 - pulseT);
        ctx.fillStyle = `rgba(186, 230, 253, ${(0.68 * masterAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pulseX, cy - pulseSpanY * 0.78, 2.2, 0, Math.PI * 2);
        ctx.arc(pulseX, cy + pulseSpanY * 0.78, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Polar Cusp Auroral Funnel Lines
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.36 * masterAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = nowSec * 24;
      ctx.beginPath();
      ctx.moveTo(bowX + globeShieldRadius * 0.16, cy);
      ctx.quadraticCurveTo(
        cx - globeShieldRadius * 0.92,
        cy - globeShieldRadius * 0.94,
        cx,
        cy - globeShieldRadius * 0.88
      );
      ctx.moveTo(bowX + globeShieldRadius * 0.16, cy);
      ctx.quadraticCurveTo(
        cx - globeShieldRadius * 0.92,
        cy + globeShieldRadius * 0.94,
        cx,
        cy + globeShieldRadius * 0.88
      );
      ctx.stroke();
      ctx.restore();

      // 4. Live Solar Wind Plasma Stream deflecting around Earth's Magnetic Shield!
      const baseVel = Math.max(0.08, Math.min(0.38, (windKms || 430) / 2600));
      ctx.lineCap = 'round';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += baseVel * p.speedMul * dt;
        if (p.x > 1.06) {
          p.x = -0.05;
        }

        const rawX = p.x * width;
        let py = p.yNorm * height;
        const dx = rawX - cx;
        const dy = py - cy;
        const dist = Math.hypot(dx, dy);
        const deflectRadius = globeShieldRadius * 1.18;

        // Physically deflect solar wind plasma around the magnetosphere bow shock!
        if (dist < deflectRadius && dist > 1) {
          const push = (deflectRadius - dist) * 0.92;
          const signY = dy >= 0 ? 1 : -1;
          py += signY * push;
        }

        // Skip drawing directly across the opaque center of the globe
        if (Math.hypot(rawX - cx, py - cy) < globeShieldRadius * 0.84) {
          continue;
        }

        const tailLen = (14 + p.speedMul * 20) * (windKms > 550 ? 1.35 : 1);
        const alpha = p.alpha * masterAlpha * (p.x < 0.08 ? Math.max(0, p.x / 0.08) : p.x > 0.92 ? Math.max(0, (1.04 - p.x) / 0.12) : 1);
        if (alpha <= 0.02) continue;

        const rgb =
          p.hueType === 0
            ? kp >= 5
              ? '244, 114, 182'
              : '56, 189, 248'
            : p.hueType === 1
              ? '52, 211, 153'
              : '253, 224, 71';

        const grad = ctx.createLinearGradient(rawX - tailLen, py, rawX, py);
        grad.addColorStop(0, `rgba(${rgb}, 0)`);
        grad.addColorStop(1, `rgba(${rgb}, ${alpha.toFixed(3)})`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(rawX - tailLen, py);
        ctx.lineTo(rawX, py);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(rawX, py, p.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Occasional deep-space shooting star in the outer sky
      if (!meteor.active && Math.sin(nowSec * 1.7) > 0.96) {
        meteor.active = true;
        meteor.x = width * (0.62 + ((Math.floor(nowSec) * 17) % 30) / 100);
        meteor.y = height * (0.08 + ((Math.floor(nowSec) * 29) % 24) / 100);
        meteor.vx = -width * 0.28;
        meteor.vy = height * 0.19;
        meteor.life = 0;
        meteor.maxLife = 0.85;
      }

      if (meteor.active) {
        meteor.life += dt;
        meteor.x += meteor.vx * dt;
        meteor.y += meteor.vy * dt;
        if (meteor.life >= meteor.maxLife) {
          meteor.active = false;
        } else {
          const mAlpha = Math.sin((meteor.life / meteor.maxLife) * Math.PI) * masterAlpha;
          const mGrad = ctx.createLinearGradient(
            meteor.x - meteor.vx * 0.12,
            meteor.y - meteor.vy * 0.12,
            meteor.x,
            meteor.y
          );
          mGrad.addColorStop(0, 'rgba(196, 181, 253, 0)');
          mGrad.addColorStop(1, `rgba(255, 255, 255, ${mAlpha.toFixed(3)})`);
          ctx.strokeStyle = mGrad;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(meteor.x - meteor.vx * 0.12, meteor.y - meteor.vy * 0.12);
          ctx.lineTo(meteor.x, meteor.y);
          ctx.stroke();
        }
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="space-physics-canvas"
      className="pointer-events-none absolute inset-0 z-10 w-full h-full"
    />
  );
}
