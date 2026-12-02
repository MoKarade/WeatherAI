import { useEffect, useMemo, useRef } from 'react';
import type { CompleteWeatherBundle, DailyPoint } from '../types/weather';
import { resolveFullScreenSkyConfig } from '../utils/weatherSkyPhysics';

interface FullScreenWeatherBackdropProps {
  bundle: CompleteWeatherBundle;
  today?: DailyPoint;
}

interface CloudBank {
  x: number; // -0.3..1.3 normalized
  y: number; // 0.02..0.72 normalized
  scaleX: number;
  scaleY: number;
  speed: number;
  layer: 0 | 1 | 2; // 0 = high wispy cirrus, 1 = mid cumulus, 2 = foreground deck
  spriteIdx: number;
  opacity: number;
}

interface PrecipParticle {
  x: number;
  y: number;
  depth: number; // 0.35..1.0
  speed: number;
  size: number;
  phase: number;
}

interface SkyStar {
  x: number;
  y: number;
  r: number;
  phase: number;
  brightness: number;
}

let cachedLowPowerSky: boolean | null = null;
function detectLowPowerSky(): boolean {
  if (cachedLowPowerSky !== null) return cachedLowPowerSky;
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedLowPowerSky = true;
      return true;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedLowPowerSky = /SwiftShader|llvmpipe|Software|Basic Render Driver/i.test(renderer);
    return cachedLowPowerSky;
  } catch {
    cachedLowPowerSky = false;
    return false;
  }
}

// Fast 2D lattice hash for pre-rendering crisp procedural FBM cloud sprites (ZERO circular blobs!)
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2(x: number, y: number, seed: number): number {
  return (
    noise2(x, y, seed) * 0.50 +
    noise2(x * 2.03 + 4.1, y * 2.03 + 1.7, seed + 11) * 0.27 +
    noise2(x * 4.12 + 9.3, y * 4.12 + 6.4, seed + 29) * 0.14 +
    noise2(x * 8.31 + 13.7, y * 8.31 + 11.2, seed + 47) * 0.09
  );
}

function parseRgbaColor(rgba: string): [number, number, number] {
  const m = rgba.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return [240, 245, 255];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Generates an offscreen procedural wispy volumetric cloud sprite using domain-warped FBM noise
 * with sunlit upper crests and soft shadowed cloud bases — completely eliminating oval/blob shapes.
 */
function createRealisticCloudSprite(
  seed: number,
  isCirrus: boolean,
  highlightRgb: [number, number, number],
  shadowRgb: [number, number, number]
): HTMLCanvasElement {
  const w = isCirrus ? 240 : 220;
  const h = isCirrus ? 72 : 108;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  if (!octx) return off;

  const img = octx.createImageData(w, h);
  for (let py = 0; py < h; py++) {
    const ny = (py / (h - 1)) * 2 - 1; // -1 (top) .. +1 (bottom)
    // Cumulus clouds have a flatter base & billowy towering top
    const verticalBias = isCirrus ? ny * ny : ny > 0.25 ? Math.pow((ny - 0.25) / 0.75, 1.45) * 1.1 : Math.pow(ny / 1.0, 2) * 0.88;
    for (let px = 0; px < w; px++) {
      const nx = (px / (w - 1)) * 2 - 1;
      const radial = nx * nx * 0.92 + verticalBias;
      if (radial >= 1.15) continue;

      // Wind-sheared domain warp
      const wx = fbm2(nx * 2.2 + 3.1, ny * 2.2 + 1.4, seed + 3) - 0.5;
      const wy = fbm2(nx * 2.2 + 8.7, ny * 2.2 + 5.2, seed + 7) - 0.5;
      const freqX = isCirrus ? 3.8 : 2.9;
      const freqY = isCirrus ? 5.2 : 2.7;
      const n = fbm2((nx + wx * 0.55) * freqX + 10, (ny + wy * 0.35) * freqY + 10, seed);

      const envelope = Math.max(0, 1 - radial);
      const sculpted = n * 0.85 + envelope * 0.62 - 0.62;
      if (sculpted <= 0) continue;

      const alphaNorm = Math.min(1, Math.pow(sculpted * 2.2, 1.15) * Math.min(1, envelope * 2.4));
      // Sunlit upper ridge vs shadowed cloud underside
      const topShade = Math.max(0, Math.min(1, 0.78 - ny * 0.58 + (n - 0.5) * 0.45));
      const r = Math.round(shadowRgb[0] + (highlightRgb[0] - shadowRgb[0]) * topShade);
      const g = Math.round(shadowRgb[1] + (highlightRgb[1] - shadowRgb[1]) * topShade);
      const b = Math.round(shadowRgb[2] + (highlightRgb[2] - shadowRgb[2]) * topShade);

      const offIdx = (py * w + px) * 4;
      img.data[offIdx] = r;
      img.data[offIdx + 1] = g;
      img.data[offIdx + 2] = b;
      img.data[offIdx + 3] = Math.round(alphaNorm * (isCirrus ? 165 : 220));
    }
  }
  octx.putImageData(img, 0, 0);
  return off;
}

/**
 * Full-Viewport Live Atmospheric Sky Backdrop Canvas for the Aperçu screen.
 * Occupies 100% of the screen (`fixed inset-0 z-0`) with fluid wispy volumetric clouds,
 * Rayleigh sky gradients, volumetric sun shafts, twinkling starfields, angled wind-driven rain,
 * storm lightning flashes, drifting crystalline snow, and rolling ground mist.
 */
export function FullScreenWeatherBackdrop({ bundle, today }: FullScreenWeatherBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { current } = bundle;

  const skyConfig = useMemo(
    () =>
      resolveFullScreenSkyConfig({
        weatherCode: current.weatherCode,
        isDay: current.isDay,
        temperatureC: current.temperature,
        cloudCoverPct: current.cloudCover,
        windSpeedKmh: current.windSpeed10m,
        precipitationMm: current.precipitation,
        currentTimeIso: current.time,
        sunriseIso: today?.sunrise,
        sunsetIso: today?.sunset,
      }),
    [
      current.weatherCode,
      current.isDay,
      current.temperature,
      current.cloudCover,
      current.windSpeed10m,
      current.precipitation,
      current.time,
      today?.sunrise,
      today?.sunset,
    ]
  );

  const configRef = useRef(skyConfig);
  configRef.current = skyConfig;

  // Pre-render procedural FBM cloud sprites whenever palette changes (fast, 4 sprites total)
  const spritesRef = useRef<HTMLCanvasElement[]>([]);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const hi = parseRgbaColor(skyConfig.palette.cloudHighlight);
    const sh = parseRgbaColor(skyConfig.palette.cloudShadow);
    spritesRef.current = [
      createRealisticCloudSprite(101, true, hi, sh),
      createRealisticCloudSprite(211, false, hi, sh),
      createRealisticCloudSprite(307, false, hi, sh),
      createRealisticCloudSprite(409, true, hi, sh),
    ];
  }, [skyConfig.palette.cloudHighlight, skyConfig.palette.cloudShadow]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lowPower = detectLowPowerSky();
    const frameIntervalMs = lowPower ? 64 : 16;

    // 3 parallax cloud strata spanning the entire viewport top-to-bottom (including lower horizon drift)
    const cloudBanks: CloudBank[] = Array.from({ length: lowPower ? 14 : 20 }, (_, i) => {
      const layer = (i % 3) as 0 | 1 | 2;
      return {
        x: ((i * 37 + 11) % 130) / 100 - 0.2,
        y:
          layer === 0
            ? 0.02 + (i % 5) * 0.08
            : layer === 1
              ? 0.18 + (i % 6) * 0.105
              : 0.44 + (i % 5) * 0.115,
        scaleX: layer === 0 ? 0.42 + (i % 3) * 0.14 : layer === 1 ? 0.48 + (i % 3) * 0.15 : 0.62 + (i % 3) * 0.16,
        scaleY: layer === 0 ? 0.14 + (i % 2) * 0.05 : layer === 1 ? 0.23 + (i % 3) * 0.06 : 0.30 + (i % 2) * 0.07,
        speed: (layer === 0 ? 0.009 : layer === 1 ? 0.016 : 0.026) * (0.8 + (i % 4) * 0.15),
        layer,
        spriteIdx: layer === 0 ? (i % 2 === 0 ? 0 : 3) : 1 + (i % 2),
        opacity: layer === 0 ? 0.56 : layer === 1 ? 0.76 : 0.58,
      };
    });

    const precipCount = lowPower ? 85 : 190;
    const precip: PrecipParticle[] = Array.from({ length: precipCount }, (_, i) => ({
      x: ((i * 73 + 19) % 1000) / 1000,
      y: ((i * 137 + 41) % 1000) / 1000,
      depth: 0.35 + ((i * 29) % 65) / 100,
      speed: 0.75 + ((i * 17) % 55) / 100,
      size: 1.1 + (i % 4) * 0.75,
      phase: i * 0.9,
    }));

    const stars: SkyStar[] = Array.from({ length: lowPower ? 75 : 165 }, (_, i) => ({
      x: ((i * 97 + 13) % 997) / 997,
      y: ((i * 173 + 29) % 780) / 1000,
      r: 0.65 + (i % 4) * 0.42,
      phase: i * 1.3,
      brightness: 0.42 + ((i * 43) % 58) / 100,
    }));

    let width = 0;
    let height = 0;
    const syncSize = () => {
      const dpr = lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(2, Math.round(window.innerWidth * dpr));
      const nextH = Math.max(2, Math.round(window.innerHeight * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        width = nextW;
        height = nextH;
      }
    };
    syncSize();
    window.addEventListener('resize', syncSize);

    let rafId = 0;
    let lastTs = 0;
    let simTime = 0;
    let flashIntensity = 0;
    let nextLightningAt = 3.2;
    let boltX = 0.62;

    const drawFrame = (ts: number, forceStatic = false) => {
      let dtStep = 0;
      if (!forceStatic) {
        rafId = requestAnimationFrame((nextTs) => drawFrame(nextTs, false));
        if (ts - lastTs < frameIntervalMs) return;
        const dt = lastTs === 0 ? 0.016 : Math.min(0.085, (ts - lastTs) / 1000);
        lastTs = ts;
        simTime += dt;
        dtStep = dt;
      }

      if (width <= 2 || height <= 2) return;
      const cfg = configRef.current;
      const isPortrait = height > width * 1.05;

      // 1. Deep Atmospheric Rayleigh Sky Dome Gradient + Soft Horizon Depth Veil
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, cfg.palette.top);
      skyGrad.addColorStop(0.55, cfg.palette.mid);
      skyGrad.addColorStop(1, cfg.palette.horizon);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      const horizonBreath = 0.08 + 0.035 * Math.sin(simTime * 0.45);
      const mistGrad = ctx.createLinearGradient(0, height * 0.62, 0, height);
      mistGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      mistGrad.addColorStop(
        0.55,
        cfg.starVisibility > 0.35
          ? `rgba(14, 34, 68, ${(horizonBreath * 1.4).toFixed(3)})`
          : `rgba(255, 255, 255, ${horizonBreath.toFixed(3)})`
      );
      mistGrad.addColorStop(1, 'rgba(2, 6, 23, 0.24)');
      ctx.fillStyle = mistGrad;
      ctx.fillRect(0, height * 0.62, width, height * 0.38);

      // 2. Twinkling Cosmic Starfield & Illuminated Moon (Night scenes)
      if (cfg.starVisibility > 0.05) {
        // Subtle animated polar aurora shimmer on clear/active nights
        if (cfg.starVisibility > 0.45) {
          const auroraWave = Math.sin(simTime * 0.35);
          const auroraGrad = ctx.createRadialGradient(
            width * (0.48 + auroraWave * 0.08),
            height * 0.16,
            10,
            width * 0.5,
            height * 0.2,
            width * 0.56
          );
          auroraGrad.addColorStop(0, `rgba(16, 185, 129, ${(0.075 * cfg.starVisibility).toFixed(3)})`);
          auroraGrad.addColorStop(0.45, `rgba(56, 189, 248, ${(0.045 * cfg.starVisibility).toFixed(3)})`);
          auroraGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.fillStyle = auroraGrad;
          ctx.fillRect(0, 0, width, height * 0.6);
        }

        for (let i = 0; i < stars.length; i++) {
          const st = stars[i];
          const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(simTime * (1.2 + (i % 3) * 0.5) + st.phase));
          const alpha = st.brightness * tw * cfg.starVisibility;
          ctx.fillStyle = `rgba(235, 244, 255, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(st.x * width, st.y * height, st.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Occasional silent shooting star on clear nights
        if (cfg.starVisibility > 0.65 && !forceStatic) {
          const meteorPhase = (simTime * 0.14) % 1;
          if (meteorPhase < 0.09) {
            const p = meteorPhase / 0.09;
            const mx = width * (0.78 - p * 0.28);
            const my = height * (0.12 + p * 0.16);
            const mGrad = ctx.createLinearGradient(mx, my, mx + 64, my - 36);
            mGrad.addColorStop(0, `rgba(255, 255, 255, ${(1 - p).toFixed(2)})`);
            mGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
            ctx.strokeStyle = mGrad;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + 64, my - 36);
            ctx.stroke();
          }
        }
      }

      if (cfg.moonVisible) {
        const moonX = width * (isPortrait ? 0.76 : 0.78);
        const moonY = height * (isPortrait ? 0.28 : 0.21);
        const moonR = Math.max(18, Math.min(width, height) * 0.036);
        const moonHalo = ctx.createRadialGradient(moonX, moonY, moonR * 0.6, moonX, moonY, moonR * 5.2);
        moonHalo.addColorStop(0, 'rgba(226, 238, 255, 0.34)');
        moonHalo.addColorStop(0.4, 'rgba(148, 188, 240, 0.12)');
        moonHalo.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = moonHalo;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR * 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f1f5f9';
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Solar Disc, Aureole & Animated Volumetric Crepuscular God-Rays
      if (cfg.sunIntensity > 0.05) {
        const sunX = width * (isPortrait ? 0.72 : cfg.scene === 'golden-hour' ? 0.76 : 0.78);
        const sunY = height * (0.46 - cfg.sunElevationNorm * 0.32);
        const maxR = Math.max(width, height) * 0.62;
        const pulse = 0.94 + 0.06 * Math.sin(simTime * 0.85);

        const sunHalo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, maxR);
        sunHalo.addColorStop(0, `rgba(255, 252, 235, ${(0.88 * cfg.sunIntensity * pulse).toFixed(3)})`);
        sunHalo.addColorStop(0.12, cfg.palette.glow);
        sunHalo.addColorStop(0.45, `rgba(255, 230, 175, ${(0.15 * cfg.sunIntensity).toFixed(3)})`);
        sunHalo.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sunHalo;
        ctx.fillRect(0, 0, width, height);

        // Soft drifting crepuscular rays radiating from the Sun
        ctx.save();
        ctx.translate(sunX, sunY);
        const rayCount = 6;
        for (let r = 0; r < rayCount; r++) {
          const angle = 2.05 + r * 0.24 + Math.sin(simTime * 0.22 + r * 1.4) * 0.04;
          const rayW = 0.065 + (r % 2) * 0.03;
          const rayGrad = ctx.createLinearGradient(0, 0, Math.cos(angle) * maxR, Math.sin(angle) * maxR);
          rayGrad.addColorStop(0, `rgba(255, 248, 220, ${(0.13 * cfg.sunIntensity).toFixed(3)})`);
          rayGrad.addColorStop(1, 'rgba(255, 248, 220, 0)');
          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(angle - rayW) * maxR, Math.sin(angle - rayW) * maxR);
          ctx.lineTo(Math.cos(angle + rayW) * maxR, Math.sin(angle + rayW) * maxR);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Multi-Layer Procedural Wispy Volumetric Clouds (Portrait-Balanced & Zero Blobs)
      const sprites = spritesRef.current;
      if (sprites.length > 0 && cfg.cloudDensity > 0.04) {
        const activeClouds = Math.max(
          3,
          Math.min(cloudBanks.length, Math.round(cloudBanks.length * (0.28 + cfg.cloudDensity * 0.78)))
        );
        const portraitWidthBoost = isPortrait ? 1.85 : 1.0;
        const portraitHeightFactor = isPortrait ? 0.72 : 1.0;
        ctx.save();
        for (let i = 0; i < activeClouds; i++) {
          const cb = cloudBanks[i];
          if (dtStep > 0) {
            cb.x += cb.speed * cfg.cloudSpeedFactor * dtStep;
            if (cb.x > 1.38) cb.x = -0.42;
          }
          const sprite = sprites[cb.spriteIdx % sprites.length];
          if (!sprite) continue;
          const drawW = width * cb.scaleX * portraitWidthBoost;
          const drawH = height * cb.scaleY * portraitHeightFactor;
          const drawX = cb.x * width - drawW * 0.5;
          const drawY = cb.y * height - drawH * 0.5 + Math.sin(simTime * 0.25 + i) * 4;
          ctx.globalAlpha = Math.min(0.95, cb.opacity * (0.45 + cfg.cloudDensity * 0.65));
          ctx.drawImage(sprite, drawX, drawY, drawW, drawH);
        }
        ctx.restore();
      }

      // 5. Storm Branching Lightning Flash (only when thunderstorm active)
      if (cfg.lightningActive && !forceStatic) {
        if (simTime >= nextLightningAt) {
          flashIntensity = 0.85;
          boltX = 0.22 + ((Math.sin(simTime * 17.3) + 1) * 0.5) * 0.58;
          nextLightningAt = simTime + 3.4 + ((Math.cos(simTime * 9.1) + 1) * 0.5) * 4.2;
        }
        if (flashIntensity > 0.02) {
          ctx.fillStyle = `rgba(224, 231, 255, ${(flashIntensity * 0.24).toFixed(3)})`;
          ctx.fillRect(0, 0, width, height);

          if (flashIntensity > 0.38) {
            ctx.save();
            ctx.strokeStyle = `rgba(241, 245, 255, ${Math.min(1, flashIntensity * 1.15).toFixed(2)})`;
            ctx.lineWidth = 2.4;
            ctx.shadowColor = '#a5b4fc';
            ctx.shadowBlur = 14;
            let lx = width * boltX;
            let ly = height * 0.08;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            for (let seg = 1; seg <= 7; seg++) {
              lx += Math.sin(seg * 4.7 + boltX * 30) * (width * 0.022);
              ly += height * 0.075;
              ctx.lineTo(lx, ly);
            }
            ctx.stroke();
            ctx.restore();
          }
          flashIntensity *= 0.82;
        }
      }

      // 6. Wind-Slanted Multi-Depth Falling Rain Sheets
      if (cfg.rainIntensity > 0.05) {
        const activeRain = Math.round(precip.length * cfg.rainIntensity);
        const tiltSin = Math.sin(cfg.windTiltRad);
        const tiltCos = Math.cos(cfg.windTiltRad);
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 0; i < activeRain; i++) {
          const p = precip[i];
          const fallSpeed = (0.72 + p.depth * 0.85) * p.speed;
          if (dtStep > 0) {
            p.y += fallSpeed * dtStep;
            p.x -= tiltSin * fallSpeed * 0.62 * dtStep;
            if (p.y > 1.06) {
              p.y = -0.06;
              p.x = ((i * 73 + Math.floor(simTime * 31) * 19) % 1180) / 1000;
            }
            if (p.x < -0.1) p.x += 1.2;
          }
          const px = p.x * width;
          const py = p.y * height;
          const streakLen = (18 + p.depth * 32) * (0.8 + cfg.rainIntensity * 0.45);
          ctx.strokeStyle = `rgba(206, 232, 255, ${(0.14 + p.depth * 0.34).toFixed(2)})`;
          ctx.lineWidth = 0.8 + p.depth * 0.9;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - tiltSin * streakLen, py + tiltCos * streakLen);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7. Drifting Crystalline Snowflakes
      if (cfg.snowIntensity > 0.05) {
        const activeSnow = Math.round(precip.length * cfg.snowIntensity * 0.85);
        ctx.save();
        for (let i = 0; i < activeSnow; i++) {
          const p = precip[i];
          if (dtStep > 0) {
            p.y += (0.065 + p.depth * 0.095) * p.speed * dtStep;
            p.x += (Math.sin(simTime * 1.1 + p.phase) * 0.018 + Math.sin(cfg.windTiltRad) * 0.06) * dtStep;
            if (p.y > 1.04) {
              p.y = -0.04;
              p.x = ((i * 89 + Math.floor(simTime * 17) * 11) % 1000) / 1000;
            }
            if (p.x > 1.04) p.x = -0.04;
            if (p.x < -0.04) p.x = 1.04;
          }
          const px = p.x * width;
          const py = p.y * height;
          const r = 1.4 + p.depth * 2.8;
          ctx.fillStyle = `rgba(248, 252, 255, ${(0.35 + p.depth * 0.55).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 8. Soft Rolling Horizon Mist / Atmospheric Depth Veil
      if (cfg.fogIntensity > 0.05) {
        const mistGrad = ctx.createLinearGradient(0, height * 0.45, 0, height);
        mistGrad.addColorStop(0, 'rgba(226, 236, 245, 0)');
        mistGrad.addColorStop(1, `rgba(226, 236, 245, ${(cfg.fogIntensity * 0.34).toFixed(3)})`);
        ctx.fillStyle = mistGrad;
        ctx.fillRect(0, height * 0.45, width, height * 0.55);
      }

      // Subtle bottom readability vignette so minimal typography stays effortlessly crisp
      const legibilityGrad = ctx.createLinearGradient(0, 0, 0, height);
      legibilityGrad.addColorStop(0, 'rgba(3, 10, 24, 0.24)');
      legibilityGrad.addColorStop(0.45, 'rgba(3, 10, 24, 0.05)');
      legibilityGrad.addColorStop(1, 'rgba(3, 10, 24, 0.36)');
      ctx.fillStyle = legibilityGrad;
      ctx.fillRect(0, 0, width, height);
    };

    if (reducedMotion) {
      drawFrame(0, true);
    } else {
      rafId = requestAnimationFrame((ts) => drawFrame(ts, false));
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      data-testid="fullscreen-weather-backdrop"
      data-sky-scene={skyConfig.scene}
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="fullscreen-weather-canvas"
        className="block w-full h-full"
      />
    </div>
  );
}
