/**
 * Photorealistic Spherical Satellite Cloud Synthesizer (ZERO Blobs, ZERO Antimeridian Seams).
 *
 * Combines live meteorological synoptic cloud-cover percentages (0..100%) with:
 * - 3D unit-sphere seamless multi-octave FBM & ridged billow noise (seam-free across +-180° & poles)
 * - Latitudinal Coriolis & westerly shear domain-warping (comma frontal bands & convective ITCZ cells)
 * - Directional solar relief bump lighting (bright sunlit cloud tops, shaded cool undersides, and subtle ground shadow)
 */

const DEG2RAD = Math.PI / 180;

// Fast deterministic 3D integer lattice hash returning [0, 1)
function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Smooth C1 trilinear 3D value noise
function valueNoise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

export interface CloudDynamicsContext {
  /** Local zonal wind velocity (km/h, positive eastward) */
  windUKmh?: number;
  /** Local meridional wind velocity (km/h, positive northward) */
  windVKmh?: number;
  /** Local hourly precipitation rate (mm/h) */
  precipMm?: number;
  /** Local sea-level pressure (hPa) */
  pressureHpa?: number;
}

/**
 * Evaluates 4-to-6 octave spherical cloud structure advected and sheared along REAL forecast wind vectors.
 * Returns a wispy, fibrous cloud-detail factor in [0, 1], strictly locked to forecastHourOffset (0 drift when paused!).
 */
function sampleSphericalCloudDetail(
  ux: number,
  uy: number,
  uz: number,
  latRad: number,
  lonRad: number,
  zoomLevel = 2,
  forecastHourOffset = 0,
  dynamics?: CloudDynamicsContext
): number {
  const windU = typeof dynamics?.windUKmh === 'number' && Number.isFinite(dynamics.windUKmh) ? dynamics.windUKmh : 0;
  const windV = typeof dynamics?.windVKmh === 'number' && Number.isFinite(dynamics.windVKmh) ? dynamics.windVKmh : 0;
  const windMag = Math.hypot(windU, windV);
  const hasRealWind = windMag > 0.8;

  // Real forecast-driven wind advection on the unit sphere (strictly proportional to forecastHourOffset!)
  const cosLat = Math.max(0.24, Math.cos(latRad));
  let advLonRad = forecastHourOffset * 0.011 * (-Math.cos(latRad * 2.4) * 0.55 + 0.35);
  let advLatRad = 0;
  if (hasRealWind) {
    // 1 km/h * 1 h ≈ 0.000157 rad on Earth's sphere; boosted ~1.45x for mid-tropospheric steering winds
    advLonRad = -(windU * 0.00022 * forecastHourOffset) / cosLat;
    advLatRad = -(windV * 0.00022 * forecastHourOffset);
  }

  // Tangent-plane East & North unit vectors at (latRad, lonRad)
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);
  const sinLat = Math.sin(latRad);
  const eastX = -sinLon;
  const eastZ = cosLon;
  const northX = -sinLat * cosLon;
  const northY = cosLat;
  const northZ = -sinLat * sinLon;

  const ax = ux + eastX * advLonRad * cosLat + northX * advLatRad;
  const ay = uy + northY * advLatRad;
  const az = uz + eastZ * advLonRad * cosLat + northZ * advLatRad;

  // Align fibrous cloud streaks along the actual local wind direction (or Coriolis westerly belt fallback)
  let sx = ax;
  let sy = ay * 1.14;
  let sz = az;
  if (hasRealWind) {
    const invW = 1 / windMag;
    const wDirX = (eastX * windU + northX * windV) * invW;
    const wDirY = northY * windV * invW;
    const wDirZ = (eastZ * windU + northZ * windV) * invW;
    // Compress coordinates slightly along real wind vector -> elongates cloud bands along flow!
    const stretch = Math.min(0.32, (windMag / 75) * 0.28);
    const proj = ax * wDirX + ay * wDirY + az * wDirZ;
    sx = ax - wDirX * proj * stretch;
    sy = ay - wDirY * proj * stretch;
    sz = az - wDirZ * proj * stretch;
  } else {
    const zonalShear = Math.sin(latRad * 2.0) * 0.22;
    sx = ax + az * zonalShear;
    sy = ay * 1.18;
    sz = az - ax * zonalShear;
  }

  // Low-frequency domain warp creates realistic cyclonic comma swirls & fibrous jet streaks
  const wx = valueNoise3D(sx * 3.8 + 11.3, sy * 3.8 + 4.7, sz * 3.8 + 2.1) - 0.5;
  const wy = valueNoise3D(sx * 3.8 + 23.1, sy * 3.8 + 17.9, sz * 3.8 + 8.4) - 0.5;
  const wz = valueNoise3D(sx * 3.8 + 5.6, sy * 3.8 + 31.2, sz * 3.8 + 19.7) - 0.5;

  const warpScale = hasRealWind ? 0.32 + Math.min(0.14, windMag / 300) : 0.36;
  const px = sx + wx * warpScale;
  const py = sy + wy * 0.24;
  const pz = sz + wz * warpScale;

  // 4-octave planetary FBM + zoom-unlocked 5th & 6th micro-cumulus octaves (zero zoom pixelation!)
  const o1 = valueNoise3D(px * 6.5, py * 6.5, pz * 6.5);
  const o2 = valueNoise3D(px * 13.8 + 7.1, py * 13.8 + 3.4, pz * 13.8 + 9.2);
  const o3 = valueNoise3D(px * 28.4 + 15.3, py * 28.4 + 11.8, pz * 28.4 + 4.6);
  const o4 = valueNoise3D(px * 56.0 + 21.7, py * 56.0 + 18.2, pz * 56.0 + 13.5);

  let fbm = o1 * 0.48 + o2 * 0.27 + o3 * 0.15 + o4 * 0.10;
  if (zoomLevel >= 3.5) {
    const o5 = valueNoise3D(px * 118.0 + 33.4, py * 118.0 + 27.1, pz * 118.0 + 19.8);
    const w5 = Math.min(1, (zoomLevel - 3.5) / 2.5) * 0.14;
    fbm = fbm * (1 - w5) + o5 * w5;
  }
  if (zoomLevel >= 6.0) {
    const o6 = valueNoise3D(px * 245.0 + 49.2, py * 245.0 + 41.5, pz * 245.0 + 31.7);
    const w6 = Math.min(1, (zoomLevel - 6.0) / 3.0) * 0.11;
    fbm = fbm * (1 - w6) + o6 * w6;
  }

  // Ridged wisps carve crisp breaks and feathery cirrus edges instead of soft round blobs
  const ridge = 1 - Math.abs(o2 * 2 - 1);
  const raw = fbm * 0.74 + ridge * 0.26;
  return Math.max(0, Math.min(1, (raw - 0.29) / 0.48));
}

export interface SunVector3D {
  x: number;
  y: number;
  z: number;
}

export function latLonToSunVector(sunLatDeg: number, sunLonDeg: number): SunVector3D {
  const latR = sunLatDeg * DEG2RAD;
  const lonR = sunLonDeg * DEG2RAD;
  const cosLat = Math.cos(latR);
  return {
    x: cosLat * Math.cos(lonR),
    y: Math.sin(latR),
    z: cosLat * Math.sin(lonR),
  };
}

/**
 * Synthesizes a single RGBA satellite-grade cloud pixel from live synoptic cloud cover (0..100%)
 * at (latDeg, lonDeg), shaded physically against the exact forecast solar vector.
 */
export function sampleRealisticCloudPixel(
  latDeg: number,
  lonDeg: number,
  cloudCoverPct: number,
  sunVec: SunVector3D = { x: 0.75, y: 0.32, z: 0.58 },
  zoomLevel = 2,
  forecastHourOffset = 0,
  dynamics?: CloudDynamicsContext
): [number, number, number, number] {
  const macro = Math.max(0, Math.min(1, cloudCoverPct / 100));
  if (macro < 0.07) return [0, 0, 0, 0];

  const latR = latDeg * DEG2RAD;
  const lonR = lonDeg * DEG2RAD;
  const cosLat = Math.cos(latR);
  const ux = cosLat * Math.cos(lonR);
  const uy = Math.sin(latR);
  const uz = cosLat * Math.sin(lonR);

  const detail = sampleSphericalCloudDetail(
    ux,
    uy,
    uz,
    latR,
    lonR,
    zoomLevel,
    forecastHourOffset,
    dynamics
  );

  // Real forecast precipitation & low-pressure storm thickening (cumulonimbus cores & active fronts)
  const precipBoost =
    typeof dynamics?.precipMm === 'number' && Number.isFinite(dynamics.precipMm)
      ? Math.max(0, Math.min(1, dynamics.precipMm / 4.0))
      : 0;
  const lowPressBoost =
    typeof dynamics?.pressureHpa === 'number' && Number.isFinite(dynamics.pressureHpa)
      ? Math.max(0, Math.min(1, (1015 - dynamics.pressureHpa) / 32))
      : 0;
  const stormBoost = Math.min(1, precipBoost * 0.75 + lowPressBoost * 0.35);

  // Carve broken cumulus streets & wispy cirrus fringes inside the live meteorological envelope:
  // Low coverage -> scattered wispy filaments; High coverage + precip -> cohesive textured storm decks.
  const threshold = 0.65 - macro * 0.53 - stormBoost * 0.08;
  const rawDensity = (detail - threshold) / Math.max(0.14, 0.52 - macro * 0.22 - stormBoost * 0.07);
  const density = Math.max(0, Math.min(1, rawDensity));

  // Day/Night solar incidence on the sphere (exact solar dot product)
  const solarDot = ux * sunVec.x + uy * sunVec.y + uz * sunVec.z;

  // Subtle projected cloud drop-shadow on clear sunlit ocean/land just beneath thick decks
  if (density < 0.04) {
    if (macro > 0.30 && solarDot > 0.05) {
      const shadowSample = sampleSphericalCloudDetail(
        ux + sunVec.x * 0.011,
        uy + sunVec.y * 0.011,
        uz + sunVec.z * 0.011,
        latR,
        lonR,
        zoomLevel,
        forecastHourOffset,
        dynamics
      );
      const shadowDens = Math.max(0, Math.min(1, (shadowSample - threshold) / 0.34));
      if (shadowDens > 0.36) {
        const sunFade = Math.min(1, solarDot / 0.25);
        const sAlpha = Math.round((shadowDens - 0.36) * 68 * macro * sunFade);
        return [6, 14, 28, Math.min(48, sAlpha)];
      }
    }
    return [0, 0, 0, 0];
  }

  // Softly sculpt cloud optical thickness & wispy opacity curve (thicker on active storm fronts)
  const shaped = Math.pow(density, 0.80 - stormBoost * 0.12) * (0.50 + macro * 0.50);

  // Directional bump relief along the Sun vector: crisp bright tops facing Sun, cool blue-grey undersides
  const sunStep = zoomLevel >= 5 ? 0.008 : 0.015;
  const towardSun = sampleSphericalCloudDetail(
    ux + sunVec.x * sunStep,
    uy + sunVec.y * sunStep,
    uz + sunVec.z * sunStep,
    latR,
    lonR,
    zoomLevel,
    forecastHourOffset,
    dynamics
  );
  const slopeLight = Math.max(-1, Math.min(1, (detail - towardSun) * (4.8 + stormBoost * 1.6)));

  // Physically calibrated solar illumination:
  // Day (> +8°): crisp luminous white; Twilight (-6°..+8°): warm golden-apricot sunset glow;
  // Night (< -10°): realistic dark moonlit slate-indigo clouds (never glowing neon white at midnight!)
  const dayT = Math.max(0, Math.min(1, (solarDot + 0.16) / 0.34));
  const daylight = 0.17 + dayT * dayT * (3 - 2 * dayT) * 0.83;
  const twilightWarmth = Math.exp(-Math.pow((solarDot - 0.01) / 0.11, 2));

  // Heavy rain/storm bases darken slightly in cool slate-blue while high sunlit anvil tops gleam bright white
  const stormBaseShade = stormBoost * (1 - Math.max(0, slopeLight)) * 0.16;
  const lit = Math.max(0.58, Math.min(1.08, 0.87 + slopeLight * 0.17 + shaped * 0.09 - stormBaseShade));
  const r = Math.min(255, Math.round((246 * lit + twilightWarmth * 42) * daylight));
  const g = Math.min(255, Math.round((249 * lit + twilightWarmth * 8) * daylight));
  const b = Math.min(
    255,
    Math.round((255 * lit - twilightWarmth * 18) * Math.max(0.26, daylight))
  );
  // Slightly softer alpha on the deep night side so golden city lights glow naturally through thin clouds
  const nightAlphaScale = 0.78 + dayT * 0.22;
  const a = Math.max(0, Math.min(246, Math.round(shaped * (238 + stormBoost * 10) * nightAlphaScale)));

  return [r, g, b, a];
}
