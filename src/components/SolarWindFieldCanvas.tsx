import { useEffect, useMemo, useRef, useState } from 'react';
import { Magnet, Pause, Play, Sparkles, Wind } from 'lucide-react';
import type { SpaceWeatherData } from '../types/weather';
import { computeMagnetospherePhysics } from '../utils/spaceThresholds';

interface SolarWindFieldCanvasProps {
  data: SpaceWeatherData | null;
  stormPreview?: boolean;
  onToggleStormPreview?: (active: boolean) => void;
}

interface SolarParticle {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  vxMul: number;
  size: number;
  alpha: number;
  charge: 'proton' | 'electron' | 'alpha';
}

let cachedLowPower: boolean | null = null;
function detectLowPowerCanvas(): boolean {
  if (cachedLowPower !== null) return cachedLowPower;
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedLowPower = true;
      return true;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedLowPower = /SwiftShader|llvmpipe|Software|Basic Render Driver/i.test(renderer);
    return cachedLowPower;
  } catch {
    cachedLowPower = false;
    return false;
  }
}

/**
 * Interactive real-time HTML5 2D Canvas visualization of the Solar Wind plasma stream
 * colliding with Earth's Dipole Magnetic Field Lines, Bow Shock, and Magnetopause.
 * Physics parameters scale directly with live NOAA DSCOVR speed, density, Bz, and Kp.
 */
export function SolarWindFieldCanvas({
  data,
  stormPreview = false,
  onToggleStormPreview,
}: SolarWindFieldCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showParticles, setShowParticles] = useState<boolean>(true);
  const [showFieldLines, setShowFieldLines] = useState<boolean>(true);
  const [paused, setPaused] = useState<boolean>(false);

  const effectiveWindKms = stormPreview ? 760 : (data?.solarWindSpeedKms ?? 430);
  const effectiveDensity = stormPreview ? 16.5 : (data?.solarWindDensity ?? 5.0);
  const effectiveBz = stormPreview ? -11.8 : (data?.bzGsmNt ?? -1.5);
  const effectiveKp = stormPreview ? 7.0 : (data?.kpIndex ?? 2.2);

  const physics = useMemo(
    () =>
      computeMagnetospherePhysics(
        effectiveWindKms,
        effectiveDensity,
        effectiveBz,
        effectiveKp
      ),
    [effectiveWindKms, effectiveDensity, effectiveBz, effectiveKp]
  );

  const simRef = useRef({
    windKms: effectiveWindKms,
    density: effectiveDensity,
    bz: effectiveBz,
    kp: effectiveKp,
    standoffRe: physics.magnetopauseStandOffRe,
    bowShockStandOffRe: physics.bowShockStandOffRe,
    reconnection: physics.reconnectionRate,
    showParticles,
    showFieldLines,
    paused,
  });

  simRef.current = {
    windKms: effectiveWindKms,
    density: effectiveDensity,
    bz: effectiveBz,
    kp: effectiveKp,
    standoffRe: physics.magnetopauseStandOffRe,
    bowShockStandOffRe: physics.bowShockStandOffRe,
    reconnection: physics.reconnectionRate,
    showParticles,
    showFieldLines,
    paused,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const lowPower = detectLowPowerCanvas();
    const particleCount = lowPower ? 72 : 165;
    const frameIntervalMs = lowPower ? 64 : 16;

    const particles: SolarParticle[] = Array.from({ length: particleCount }, (_, i) => ({
      x: ((i * 29 + 7) % 1000) / 1000,
      y: (((i * 67 + 19) % 920) + 40) / 1000,
      vxMul: 0.78 + ((i * 17) % 45) / 100,
      size: 1.5 + (i % 3) * 0.65,
      alpha: 0.48 + ((i * 31) % 48) / 100,
      charge: i % 5 === 0 ? 'alpha' : i % 2 === 0 ? 'proton' : 'electron',
    }));

    const stars = Array.from({ length: lowPower ? 28 : 65 }, (_, i) => ({
      x: ((i * 83 + 13) % 997) / 997,
      y: ((i * 151 + 29) % 991) / 991,
      r: 0.65 + (i % 3) * 0.4,
      phase: i * 1.1,
    }));

    let width = 0;
    let height = 0;
    const syncSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(2, Math.round(rect.width * dpr));
      const nextH = Math.max(2, Math.round(rect.height * dpr));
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
    let simTime = 0;
    let smoothStandoffRe = simRef.current.standoffRe;

    const drawFrame = (ts: number, forceStatic = false) => {
      let dtStep = 0;
      if (!forceStatic) {
        rafId = requestAnimationFrame((nextTs) => drawFrame(nextTs, false));
        if (ts - lastTs < frameIntervalMs) return;
        const dt = lastTs === 0 ? 0.016 : Math.min(0.085, (ts - lastTs) / 1000);
        lastTs = ts;
        if (!simRef.current.paused) {
          simTime += dt;
          dtStep = dt;
        }
      }

      if (width <= 2 || height <= 2) return;

      const s = simRef.current;
      // Smoothly interpolate standoff distance so toggling storm simulation compresses gracefully
      smoothStandoffRe += (s.standoffRe - smoothStandoffRe) * (forceStatic ? 1 : 0.14);

      // Deep space background
      ctx.fillStyle = '#030816';
      ctx.fillRect(0, 0, width, height);

      // Subtle coordinate telemetry grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.lineWidth = 1;
      const gridStepX = width / 12;
      const gridStepY = height / 6;
      ctx.beginPath();
      for (let gx = gridStepX; gx < width; gx += gridStepX) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
      }
      for (let gy = gridStepY; gy < height; gy += gridStepY) {
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
      }
      ctx.stroke();

      // Twinkling background starfield
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        const tw = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(simTime * 1.4 + st.phase));
        ctx.fillStyle = `rgba(226, 232, 240, ${(tw * 0.45).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(st.x * width, st.y * height, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      const earthX = width * 0.61;
      const earthY = height * 0.5;
      const earthR = Math.max(16, Math.min(width, height) * 0.105);

      // Compress dayside standoff based on real R_mp (5.8..13.5 R_E)
      const compressionNorm = Math.max(0, Math.min(1, (smoothStandoffRe - 5.8) / (13.5 - 5.8)));
      const magnetopauseDist = earthR * (2.25 + compressionNorm * 1.75);
      const bowShockDist = magnetopauseDist * 1.28;

      // 1. Sun Corona & Chromosphere on Left Limb
      const sunPulse = 0.88 + 0.12 * Math.sin(simTime * 2.1);
      const sunGrad = ctx.createRadialGradient(
        -width * 0.02,
        earthY,
        width * 0.01,
        width * 0.03,
        earthY,
        width * 0.28
      );
      const coronaRgb = s.kp >= 5.5 ? '249, 115, 22' : '250, 204, 21';
      sunGrad.addColorStop(0, `rgba(254, 249, 195, ${(0.9 * sunPulse).toFixed(3)})`);
      sunGrad.addColorStop(0.25, `rgba(${coronaRgb}, ${(0.45 * sunPulse).toFixed(3)})`);
      sunGrad.addColorStop(0.65, `rgba(56, 189, 248, 0.07)`);
      sunGrad.addColorStop(1, 'rgba(3, 8, 22, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, width * 0.35, height);

      // 2. Magnetospheric Cavity & Bow Shock Wavefront (nose cleanly on the sunward LEFT of Earth)
      const bowNoseX = Math.max(width * 0.16, earthX - bowShockDist) + Math.sin(simTime * 2.4) * 2.2;
      const mpNoseX = Math.max(width * 0.22, earthX - magnetopauseDist) + Math.sin(simTime * 2.8 + 0.8) * 1.8;

      const fieldHueRgb =
        s.kp >= 6
          ? '232, 121, 249'
          : s.kp >= 4.5 || s.bz <= -5
            ? '52, 211, 153'
            : '56, 189, 248';

      // Subtle translucent magnetosphere cavity fill
      ctx.save();
      const cavityGrad = ctx.createLinearGradient(mpNoseX, earthY, width, earthY);
      cavityGrad.addColorStop(0, `rgba(${fieldHueRgb}, 0.12)`);
      cavityGrad.addColorStop(0.55, `rgba(${fieldHueRgb}, 0.05)`);
      cavityGrad.addColorStop(1, 'rgba(3, 8, 22, 0)');
      ctx.fillStyle = cavityGrad;
      ctx.beginPath();
      ctx.moveTo(mpNoseX, earthY);
      ctx.bezierCurveTo(
        mpNoseX,
        earthY - magnetopauseDist * 0.96,
        earthX + earthR * 0.55,
        height * 0.16,
        width * 0.99,
        height * 0.13
      );
      ctx.lineTo(width * 0.99, height * 0.87);
      ctx.bezierCurveTo(
        earthX + earthR * 0.55,
        height * 0.84,
        mpNoseX,
        earthY + magnetopauseDist * 0.96,
        mpNoseX,
        earthY
      );
      ctx.closePath();
      ctx.fill();

      // Bow shock symmetric aerodynamic parabola (exact apex at bowNoseX, left of Earth)
      ctx.strokeStyle = `rgba(${fieldHueRgb}, 0.52)`;
      ctx.lineWidth = 1.9;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -simTime * (24 + s.windKms * 0.045);
      ctx.beginPath();
      ctx.moveTo(bowNoseX, earthY);
      ctx.bezierCurveTo(
        bowNoseX,
        earthY - height * 0.31,
        earthX + earthR * 0.35,
        height * 0.06,
        width * 0.97,
        height * 0.03
      );
      ctx.moveTo(bowNoseX, earthY);
      ctx.bezierCurveTo(
        bowNoseX,
        earthY + height * 0.31,
        earthX + earthR * 0.35,
        height * 0.94,
        width * 0.97,
        height * 0.97
      );
      ctx.stroke();

      // Magnetopause boundary (exact apex at mpNoseX, left of Earth)
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${fieldHueRgb}, 0.72)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(mpNoseX, earthY);
      ctx.bezierCurveTo(
        mpNoseX,
        earthY - magnetopauseDist * 0.96,
        earthX + earthR * 0.55,
        height * 0.16,
        width * 0.99,
        height * 0.13
      );
      ctx.moveTo(mpNoseX, earthY);
      ctx.bezierCurveTo(
        mpNoseX,
        earthY + magnetopauseDist * 0.96,
        earthX + earthR * 0.55,
        height * 0.84,
        width * 0.99,
        height * 0.87
      );
      ctx.stroke();
      ctx.restore();

      // 3. Earth's Dipole & Stretched Magnetotail Magnetic Field Lines
      if (s.showFieldLines) {
        ctx.save();
        // Closed compressed dayside dipole shells (left of Earth, nested inside magnetopause)
        const daysideShells = [0.42, 0.68, 0.92];
        for (let i = 0; i < daysideShells.length; i++) {
          const frac = daysideShells[i];
          const reachX = earthX - (earthR + (earthX - mpNoseX - earthR) * frac);
          const bulgeY = earthR * (1.15 + frac * 1.55) + Math.sin(simTime * 2.0 + i) * 2;

          ctx.strokeStyle = `rgba(${fieldHueRgb}, ${(0.34 + i * 0.15).toFixed(2)})`;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(earthX, earthY - earthR * 0.78);
          ctx.bezierCurveTo(
            reachX,
            earthY - bulgeY,
            reachX,
            earthY + bulgeY,
            earthX,
            earthY + earthR * 0.78
          );
          ctx.stroke();
        }

        // Stretched nightside dipole shells & magnetotail lobes (right of Earth)
        const nightShells = [1.8, 3.0, 4.4, 6.2];
        for (let i = 0; i < nightShells.length; i++) {
          const stretch = earthR * nightShells[i];
          const lobeY = earthR * (1.05 + i * 0.58) + Math.sin(simTime * 1.7 + i * 0.9) * 2.5;
          const tailX = Math.min(width * 0.99, earthX + stretch);

          ctx.strokeStyle = `rgba(56, 189, 248, ${(0.40 - i * 0.05).toFixed(2)})`;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(earthX + earthR * 0.18, earthY - earthR * 0.82);
          ctx.bezierCurveTo(
            tailX,
            earthY - lobeY,
            tailX,
            earthY + lobeY,
            earthX + earthR * 0.18,
            earthY + earthR * 0.82
          );
          ctx.stroke();

          // Travelling magnetic reconnection pulse along tail & polar cusp when Bz < 0 or Kp >= 4
          if (i >= 1 && s.reconnection > 0.25) {
            const pulseT = (simTime * (0.45 + s.reconnection * 0.55) + i * 0.27) % 1;
            const px = (1 - pulseT) * tailX * 0.88 + pulseT * earthX;
            const pyTop = earthY - lobeY * 0.55 * (1 - pulseT) - earthR * 0.85 * pulseT;
            const pyBot = earthY + lobeY * 0.55 * (1 - pulseT) + earthR * 0.85 * pulseT;

            ctx.fillStyle = `rgba(${fieldHueRgb}, ${(0.55 + s.reconnection * 0.42).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(px, pyTop, 2.7, 0, Math.PI * 2);
            ctx.arc(px, pyBot, 2.7, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Open polar cusp field lines funnelling plasma toward poles
        ctx.strokeStyle = `rgba(52, 211, 153, ${(0.35 + s.reconnection * 0.48).toFixed(2)})`;
        ctx.lineWidth = 1.35;
        ctx.setLineDash([4, 5]);
        ctx.lineDashOffset = simTime * 28;
        ctx.beginPath();
        ctx.moveTo(mpNoseX + earthR * 0.55, earthY - magnetopauseDist * 0.68);
        ctx.quadraticCurveTo(earthX - earthR * 0.4, earthY - earthR * 1.45, earthX, earthY - earthR * 0.92);
        ctx.moveTo(mpNoseX + earthR * 0.55, earthY + magnetopauseDist * 0.68);
        ctx.quadraticCurveTo(earthX - earthR * 0.4, earthY + earthR * 1.45, earthX, earthY + earthR * 0.92);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Flowing Solar Wind Plasma Particles deflecting around the left-facing Bow Shock
      if (s.showParticles) {
        const baseSpeedNorm = Math.max(0.15, Math.min(0.58, s.windKms / 1550));
        const densityScale = Math.max(0.62, Math.min(1.0, 0.62 + s.density / 22));
        const activeCount = Math.round(particles.length * densityScale);

        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < activeCount; i++) {
          const p = particles[i];
          if (dtStep > 0) {
            p.x += baseSpeedNorm * p.vxMul * dtStep;
            if (p.x > 1.03) {
              p.x = -0.02;
              p.y = (((i * 67 + Math.floor(simTime * 19) * 13) % 920) + 40) / 1000;
            }
          }

          const px = p.x * width;
          let py = p.y * height;

          // Compute smooth bow-shock & magnetopause aerodynamic deflection around bowNoseX
          const dxFromEarth = px - earthX;
          const dyFromEarth = py - earthY;
          const bowBoundaryX =
            bowNoseX + (dyFromEarth * dyFromEarth) / Math.max(40, height * 0.42);

          let deflectY = 0;
          if (px > bowBoundaryX - 16) {
            const penetration = Math.min(1.8, (px - (bowBoundaryX - 16)) / Math.max(36, magnetopauseDist));
            const sign = dyFromEarth >= 0 ? 1 : -1;
            const centerBoost = Math.exp(-(dyFromEarth * dyFromEarth) / (magnetopauseDist * magnetopauseDist * 0.95));
            deflectY = sign * centerBoost * magnetopauseDist * 1.05 * Math.min(1.2, penetration);
            // If south Bz reconnection is active, funnel a fraction of inner particles into polar cusps
            if (s.reconnection > 0.45 && i % 7 === 0 && Math.abs(dyFromEarth) < earthR * 1.45 && dxFromEarth < 0) {
              deflectY = sign * earthR * 0.95 - dyFromEarth * 0.45;
            }
          }

          py = Math.max(6, Math.min(height - 6, py + deflectY));

          // Skip drawing inside solid Earth body
          if (Math.hypot(px - earthX, py - earthY) < earthR * 1.04) continue;

          const tailLen = 12 + baseSpeedNorm * 44 * p.vxMul;
          const color =
            p.charge === 'alpha'
              ? `rgba(251, 191, 36, ${Math.min(1, p.alpha * 1.05).toFixed(2)})`
              : p.charge === 'proton'
                ? s.kp >= 5.5
                  ? `rgba(249, 115, 22, ${Math.min(1, p.alpha * 1.02).toFixed(2)})`
                  : `rgba(56, 189, 248, ${Math.min(1, p.alpha * 0.98).toFixed(2)})`
                : `rgba(52, 211, 153, ${Math.min(1, p.alpha * 0.92).toFixed(2)})`;

          ctx.strokeStyle = color;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(px - tailLen, py - deflectY * 0.08);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(px, py, p.size * 0.78, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 5. Earth Sphere (Day/Night hemisphere) + Shimmering North & South Auroral Crowns
      const earthGrad = ctx.createRadialGradient(
        earthX - earthR * 0.35,
        earthY - earthR * 0.15,
        earthR * 0.1,
        earthX,
        earthY,
        earthR
      );
      earthGrad.addColorStop(0, '#38bdf8');
      earthGrad.addColorStop(0.52, '#0284c7');
      earthGrad.addColorStop(0.76, '#0f172a');
      earthGrad.addColorStop(1, '#020617');

      // Atmospheric halo
      const haloGrad = ctx.createRadialGradient(earthX, earthY, earthR * 0.85, earthX, earthY, earthR * 1.42);
      haloGrad.addColorStop(0, `rgba(${fieldHueRgb}, ${(0.22 + s.reconnection * 0.25).toFixed(2)})`);
      haloGrad.addColorStop(1, 'rgba(3, 8, 22, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR * 1.42, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = earthGrad;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.7)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Polar Auroral Crowns pulsing with Kp
      const auroraIntensity = Math.min(1, 0.35 + s.kp / 9);
      const auroraWobble = Math.sin(simTime * 3.1) * 1.5;
      ctx.strokeStyle =
        s.kp >= 6
          ? `rgba(232, 121, 249, ${auroraIntensity.toFixed(2)})`
          : `rgba(52, 211, 153, ${auroraIntensity.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(earthX, earthY - earthR * 0.82, earthR * 0.44 + auroraWobble, earthR * 0.14, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(earthX, earthY + earthR * 0.82, earthR * 0.44 - auroraWobble, earthR * 0.14, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Clean Canvas Technical Labels (read live bowShockStandOffRe from simRef)
      ctx.font = `600 ${Math.max(10, Math.round(height * 0.04))}px "JetBrains Mono", monospace`;
      ctx.fillStyle = 'rgba(253, 230, 138, 0.92)';
      ctx.fillText('VENT SOLAIRE (DSCOVR L1)', 14, 24);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.9)';
      ctx.fillText(
        `ARC DE CHOC · ${s.bowShockStandOffRe.toFixed(1)} R_E`,
        Math.max(14, Math.min(width - 170, bowNoseX - 68)),
        height - 14
      );
      ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
      ctx.fillText('TERRE', earthX - 18, earthY + earthR + 18);
    };

    if (reducedMotion) {
      drawFrame(0, true);
    } else {
      rafId = requestAnimationFrame((ts) => drawFrame(ts, false));
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <section
      aria-label="Simulation temps réel du flux du vent solaire et des lignes de champ magnétique"
      data-testid="solar-wind-field-section"
      className="rounded-2xl bg-[#040917] border border-slate-800 text-white overflow-hidden"
    >
      {/* Header & Interactive Mode Controls */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Magnet className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span>Simulation Magnétosphère & Flux de Particules (Canvas)</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-300">
              {stormPreview ? 'Mode Simulation Tempête G3 (Kp 7)' : physics.regimeLabel}
            </span>
          </div>
          <h2 className="text-sm sm:text-base font-bold text-white font-[var(--font-display)]">
            Flux du vent solaire & lignes de champ magnétique en direct
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowParticles((v) => !v)}
            aria-pressed={showParticles}
            data-testid="toggle-solar-particles-btn"
            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              showParticles
                ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200'
                : 'bg-slate-900 border border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Wind className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Particules</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFieldLines((v) => !v)}
            aria-pressed={showFieldLines}
            data-testid="toggle-magnetic-lines-btn"
            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              showFieldLines
                ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                : 'bg-slate-900 border border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Champ magnétique</span>
          </button>

          {onToggleStormPreview && (
            <button
              type="button"
              onClick={() => onToggleStormPreview(!stormPreview)}
              aria-pressed={stormPreview}
              data-testid="toggle-storm-simulation-btn"
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                stormPreview
                  ? 'bg-fuchsia-500/25 border border-fuchsia-400/50 text-fuchsia-200'
                  : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{stormPreview ? 'Revenir au direct' : 'Simuler tempête G3'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'Reprendre l’animation' : 'Mettre en pause l’animation'}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {paused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>{paused ? 'Lecture' : 'Pause'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Live Canvas Viewport */}
      <div className="relative w-full h-[250px] sm:h-[300px] bg-[#030816]">
        <canvas
          ref={canvasRef}
          data-testid="solar-wind-field-canvas"
          className="block w-full h-full"
        />
      </div>

      {/* Calibrated Physics Telemetry Ribbon */}
      <div className="px-4 sm:px-6 py-3 border-t border-slate-800/90 bg-slate-950/70 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-slate-400 truncate">Vitesse du flux</p>
          <p className="text-sm font-bold font-mono tabular-nums text-white">
            {Math.round(effectiveWindKms)} <span className="text-[11px] font-normal text-slate-400">km/s</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-slate-400 truncate">Pression dynamique</p>
          <p className="text-sm font-bold font-mono tabular-nums text-sky-300">
            {physics.dynamicPressureNpa.toFixed(2)} <span className="text-[11px] font-normal text-slate-400">nPa</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-slate-400 truncate">Magnétopause (jours)</p>
          <p className="text-sm font-bold font-mono tabular-nums text-emerald-300">
            {physics.magnetopauseStandOffRe.toFixed(1)} <span className="text-[11px] font-normal text-slate-400">R_E</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-slate-400 truncate">Couplage Bz / Reconnexion</p>
          <p className="text-sm font-bold font-mono tabular-nums text-amber-300">
            {effectiveBz > 0 ? '+' : ''}
            {effectiveBz.toFixed(1)} nT <span className="text-[11px] font-normal text-slate-400">· {Math.round(physics.reconnectionRate * 100)}%</span>
          </p>
        </div>
      </div>
    </section>
  );
}
