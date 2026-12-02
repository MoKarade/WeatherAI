import type { RegionalForecastGridResponse } from '../types/weather';
import {
  extractGridLayerValues,
  sampleWeatherFieldAtLatLon,
} from './mapHeatmap';
import { computeSubsolarPoint } from './orbitalSpace';

const DEG2RAD = Math.PI / 180;
const DRY_AIR_GAS_CONSTANT = 287.058; // J / (kg * K)
const STANDARD_GRAVITY = 9.80665; // m / s^2
const STANDARD_PRESSURE_HPA = 1013.25;

export interface VolumetricSunVector {
  x: number;
  y: number;
  z: number;
  latDeg: number;
  lonDeg: number;
}

export interface AtmosphericDepthMetrics {
  pressureHpa: number;
  anomalyHpa: number;
  airDensityKgM3: number;
  scaleHeightMeters: number;
  regime:
    | 'Dépression profonde'
    | 'Dépression'
    | 'Neutre'
    | 'Anticyclone'
    | 'Haute pression marquée';
  normalizedPressure: number; // 0..1 (960..1045 hPa)
  normalizedDensity: number; // 0..1 (1.05..1.45 kg/m^3)
}

export interface PackedRegionalCloudTexture {
  width: number;
  height: number;
  /** Regional geographic bounds in degrees */
  bounds: { south: number; north: number; west: number; east: number };
  /** RGBA: R=cloud (0..100%), G=precip (0..6mm/h), B=windU (-100..+100km/h), A=windV (-100..+100km/h) */
  data: Uint8Array;
}

export interface PackedAtmosphericTexture {
  width: number;
  height: number;
  data: Uint8Array;
  /** Companion RGBA texture: R=windU (-100..+100 km/h), G=windV (-100..+100 km/h), B=precip (0..6 mm/h), A=cloudThickness (0..1) */
  windData: Uint8Array;
  /** Optional high-resolution regional texture covering the zoomed viewport for crisp zoom-locked clouds */
  regional: PackedRegionalCloudTexture | null;
  meanCloudPct: number;
  minPressureHpa: number;
  maxPressureHpa: number;
}

export type MapTransportMode = 'forecast' | 'nasa' | 'radar';

/**
 * Always resolves an active timeline transport mode so the user can advance time
 * even when 0 weather filters are active (animating real-time Earth day/night lighting & any layers).
 */
export function resolveMapTransportMode(
  extraOverlay: string | null | undefined,
  isNasaOverlay: boolean
): MapTransportMode {
  if (isNasaOverlay) return 'nasa';
  if (extraOverlay === 'radar' || extraOverlay === 'satellite') return 'radar';
  return 'forecast';
}

export interface GlobeShellMesh {
  /** Interleaved vec2 Mercator coordinates in [0..1] x [0..1] */
  positions: Float32Array;
  /** Triangle indices (Uint16Array or Uint32Array) */
  indices: Uint16Array;
  vertexCount: number;
  indexCount: number;
}

/**
 * Computes physical lower-atmosphere air density (ideal gas law), barometric anomaly,
 * and tropospheric scale height H = (Rd * T) / g.
 */
export function computeAtmosphericDepthMetrics(
  pressureHpa: number | null | undefined,
  tempC: number | null | undefined
): AtmosphericDepthMetrics {
  const p =
    typeof pressureHpa === 'number' && Number.isFinite(pressureHpa)
      ? Math.max(920, Math.min(1065, pressureHpa))
      : STANDARD_PRESSURE_HPA;
  const tC =
    typeof tempC === 'number' && Number.isFinite(tempC)
      ? Math.max(-70, Math.min(60, tempC))
      : 15;
  const tK = tC + 273.15;

  const airDensityKgM3 = (p * 100) / (DRY_AIR_GAS_CONSTANT * tK);
  const scaleHeightMeters = (DRY_AIR_GAS_CONSTANT * tK) / STANDARD_GRAVITY;
  const anomalyHpa = p - STANDARD_PRESSURE_HPA;

  let regime: AtmosphericDepthMetrics['regime'] = 'Neutre';
  if (p <= 994) regime = 'Dépression profonde';
  else if (p <= 1006) regime = 'Dépression';
  else if (p >= 1028) regime = 'Haute pression marquée';
  else if (p >= 1019) regime = 'Anticyclone';

  const normalizedPressure = Math.max(0, Math.min(1, (p - 965) / 80));
  const normalizedDensity = Math.max(0, Math.min(1, (airDensityKgM3 - 1.05) / 0.4));

  return {
    pressureHpa: p,
    anomalyHpa,
    airDensityKgM3,
    scaleHeightMeters,
    regime,
    normalizedPressure,
    normalizedDensity,
  };
}

/**
 * Computes the real-time solar illumination unit vector in MapLibre GL JS's 3D Globe
 * unit-sphere coordinate frame:
 *   x = sin(lon) * cos(lat)
 *   y = sin(lat)
 *   z = cos(lon) * cos(lat)
 */
export function computeSubsolarUnitSphereVec(
  dateInput: Date | number | string = Date.now()
): VolumetricSunVector {
  const sub = computeSubsolarPoint(
    dateInput instanceof Date ? dateInput.getTime() : dateInput
  );
  const latR = sub.lat * DEG2RAD;
  const lonR = sub.lon * DEG2RAD;
  const cosLat = Math.cos(latR);
  return {
    x: Math.sin(lonR) * cosLat,
    y: Math.sin(latR),
    z: Math.cos(lonR) * cosLat,
    latDeg: sub.lat,
    lonDeg: sub.lon,
  };
}

/**
 * Packs live global + regional meteorological fields into an equirectangular RGBA GPU data texture:
 *  - R: Cloud cover percentage (0..100% -> 0..255)
 *  - G: Sea-level pressure normalized across 965..1045 hPa (0..255)
 *  - B: Lower-atmosphere air density normalized across 1.05..1.45 kg/m³ (0..255)
 *  - A: Convective & wind energy boost (combines wind speed & precipitation intensity, 0..255)
 *
 * Texel row 0 = North Pole (+90°), row H-1 = South Pole (-90°),
 * col 0 = -180° lon, col W-1 = +180° lon (seamless with GL_REPEAT on S).
 */
export function packAtmosphericDataTexture(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  width = 256,
  height = 128
): PackedAtmosphericTexture {
  const data = new Uint8Array(width * height * 4);
  const windData = new Uint8Array(width * height * 4);
  if (!globalGrid && !regionalGrid) {
    // Neutral standard-atmosphere clear fallback
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      data[o] = 0; // 0% clouds
      data[o + 1] = 154; // ~1013 hPa
      data[o + 2] = 112; // ~1.225 kg/m³
      data[o + 3] = 28; // calm wind
      windData[o] = 128; // 0 km/h U
      windData[o + 1] = 128; // 0 km/h V
      windData[o + 2] = 0; // 0 mm/h precip
      windData[o + 3] = 0; // 0 cloud thickness
    }
    return {
      width,
      height,
      data,
      windData,
      regional: null,
      meanCloudPct: 0,
      minPressureHpa: STANDARD_PRESSURE_HPA,
      maxPressureHpa: STANDARD_PRESSURE_HPA,
    };
  }

  const extractWindUvAtStep = (grid: RegionalForecastGridResponse | null, idx: number) => {
    if (!grid) return { u: null as Array<number | null> | null, v: null as Array<number | null> | null };
    const u: Array<number | null> = [];
    const v: Array<number | null> = [];
    for (const pt of grid.points) {
      const maxIdx = Math.max(0, pt.windSpeeds.length - 1);
      const clamped = Math.max(0, Math.min(maxIdx, idx));
      const i0 = Math.floor(clamped);
      const i1 = Math.min(maxIdx, Math.ceil(clamped));
      const f = clamped - i0;
      const spd0 = pt.windSpeeds[i0] ?? 0;
      const dir0 = ((pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
      const u0 = Math.sin(dir0) * spd0;
      const v0 = Math.cos(dir0) * spd0;
      if (f < 0.001 || i0 === i1) {
        u.push(u0);
        v.push(v0);
      } else {
        const spd1 = pt.windSpeeds[i1] ?? spd0;
        const dir1 = ((pt.windDirections[i1] ?? pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
        const u1 = Math.sin(dir1) * spd1;
        const v1 = Math.cos(dir1) * spd1;
        u.push(u0 + (u1 - u0) * f);
        v.push(v0 + (v1 - v0) * f);
      }
    }
    return { u, v };
  };

  const baseStep = Math.floor(Math.max(0, stepIdx));
  const nextStep = baseStep + 1;
  const subFrac = Math.max(0, Math.min(1, stepIdx - baseStep));
  const useAdvection = subFrac > 0.002 && subFrac < 0.998;

  const gClouds0 = globalGrid ? extractGridLayerValues(globalGrid, 'clouds', useAdvection ? baseStep : stepIdx) : null;
  const rClouds0 = regionalGrid ? extractGridLayerValues(regionalGrid, 'clouds', useAdvection ? baseStep : stepIdx) : null;
  const gClouds1 = useAdvection && globalGrid ? extractGridLayerValues(globalGrid, 'clouds', nextStep) : null;
  const rClouds1 = useAdvection && regionalGrid ? extractGridLayerValues(regionalGrid, 'clouds', nextStep) : null;

  const gPress = globalGrid ? extractGridLayerValues(globalGrid, 'pressure', stepIdx) : null;
  const rPress = regionalGrid ? extractGridLayerValues(regionalGrid, 'pressure', stepIdx) : null;

  const gTemp = globalGrid ? extractGridLayerValues(globalGrid, 'temperature', stepIdx) : null;
  const rTemp = regionalGrid ? extractGridLayerValues(regionalGrid, 'temperature', stepIdx) : null;

  const gWind = globalGrid ? extractGridLayerValues(globalGrid, 'wind', stepIdx) : null;
  const rWind = regionalGrid ? extractGridLayerValues(regionalGrid, 'wind', stepIdx) : null;

  const gWindUv = extractWindUvAtStep(globalGrid, stepIdx);
  const rWindUv = extractWindUvAtStep(regionalGrid, stepIdx);

  const gPrecip = globalGrid ? extractGridLayerValues(globalGrid, 'precipitation', stepIdx) : null;
  const rPrecip = regionalGrid ? extractGridLayerValues(regionalGrid, 'precipitation', stepIdx) : null;

  let cloudSum = 0;
  let minP = Infinity;
  let maxP = -Infinity;

  for (let row = 0; row < height; row++) {
    // Equirectangular latitude from +89.5° down to -89.5°
    const v = (row + 0.5) / height;
    const lat = 90 - v * 180;
    const cosLat = Math.max(0.22, Math.cos(lat * DEG2RAD));
    for (let col = 0; col < width; col++) {
      const u = col / width;
      const lon = u * 360 - 180;

      const windU =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gWindUv.u, regionalGrid, rWindUv.u, 'continuous') ??
        0;
      const windV =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gWindUv.v, regionalGrid, rWindUv.v, 'continuous') ??
        0;

      // Semi-Lagrangian wind-advected interpolation between forecast hours so real cloud fronts
      // physically glide downwind instead of morphing statically in place!
      let cloud: number;
      if (useAdvection) {
        // 1 km/h over 1 hour ≈ 0.009° latitude (scaled slightly by 1.35 for tropospheric steering flow at 700 hPa)
        const dLatPerHr = (windV * 1.35) / 111.32;
        const dLonPerHr = (windU * 1.35) / (111.32 * cosLat);
        const lat0 = Math.max(-89.5, Math.min(89.5, lat - dLatPerHr * subFrac));
        const lon0 = ((((lon - dLonPerHr * subFrac + 180) % 360) + 360) % 360) - 180;
        const lat1 = Math.max(-89.5, Math.min(89.5, lat + dLatPerHr * (1 - subFrac)));
        const lon1 = ((((lon + dLonPerHr * (1 - subFrac) + 180) % 360) + 360) % 360) - 180;

        const c0 =
          sampleWeatherFieldAtLatLon(lat0, lon0, globalGrid, gClouds0, regionalGrid, rClouds0, 'continuous') ??
          0;
        const c1 =
          sampleWeatherFieldAtLatLon(lat1, lon1, globalGrid, gClouds1, regionalGrid, rClouds1, 'continuous') ??
          c0;
        cloud = c0 + (c1 - c0) * subFrac;
      } else {
        cloud =
          sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gClouds0, regionalGrid, rClouds0, 'continuous') ??
          0;
      }

      const pressure =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gPress, regionalGrid, rPress, 'continuous') ??
        STANDARD_PRESSURE_HPA;
      const tempC =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gTemp, regionalGrid, rTemp, 'continuous') ??
        14 - Math.abs(lat) * 0.42;
      const wind =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gWind, regionalGrid, rWind, 'continuous') ??
        Math.hypot(windU, windV);
      const precip =
        sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gPrecip, regionalGrid, rPrecip, 'sparse-rain') ??
        0;

      const clampedCloud = cloud < 0 ? 0 : cloud > 100 ? 100 : cloud;
      const safeP = Number.isFinite(pressure) ? (pressure < 930 ? 930 : pressure > 1060 ? 1060 : pressure) : STANDARD_PRESSURE_HPA;
      const safeT = Number.isFinite(tempC) ? (tempC < -80 ? -80 : tempC > 60 ? 60 : tempC) : 15;
      const normP = Math.max(0, Math.min(1, (safeP - 965) / 80));
      const density = (safeP * 100) / (287.05 * (safeT + 273.15));
      const normRho = Math.max(0, Math.min(1, (density - 1.05) / 0.4));
      const precipNorm = Math.max(0, Math.min(1, precip / 6.0));
      const energy = Math.max(0, Math.min(1, (wind / 85) * 0.60 + Math.min(1, precip / 3.5) * 0.40));
      const lowPBoost = Math.max(0, Math.min(1, (1016 - safeP) / 34));
      const cloudThickness = Math.max(
        0,
        Math.min(1, (clampedCloud / 100) * 0.55 + precipNorm * 0.30 + lowPBoost * 0.25)
      );

      cloudSum += clampedCloud;
      if (safeP < minP) minP = safeP;
      if (safeP > maxP) maxP = safeP;

      const o = (row * width + col) * 4;
      data[o] = Math.round(clampedCloud * 2.55);
      data[o + 1] = Math.round(normP * 255);
      data[o + 2] = Math.round(normRho * 255);
      data[o + 3] = Math.round(energy * 255);

      const uNorm = Math.max(0, Math.min(1, windU / 200 + 0.5));
      const vNorm = Math.max(0, Math.min(1, windV / 200 + 0.5));
      windData[o] = Math.round(uNorm * 255);
      windData[o + 1] = Math.round(vNorm * 255);
      windData[o + 2] = Math.round(precipNorm * 255);
      windData[o + 3] = Math.round(cloudThickness * 255);
    }
  }

  smoothPolarRowsInPackedGrid(data, windData, width, height);

  // Pack a dedicated high-resolution regional cloud/precip/wind texture when zoomed in
  // so regional Open-Meteo cloud fronts render at crisp ~8–15 km fidelity instead of global 130 km texels!
  let regional: PackedRegionalCloudTexture | null = null;
  if (
    regionalGrid &&
    regionalGrid.bounds &&
    regionalGrid.bounds.north > regionalGrid.bounds.south + 0.25 &&
    regionalGrid.bounds.east > regionalGrid.bounds.west + 0.25
  ) {
    const regSize = width <= 180 ? 72 : 128;
    const regData = new Uint8Array(regSize * regSize * 4);
    const { south, north, west, east } = regionalGrid.bounds;
    const latSpan = north - south;
    const lonSpan = east - west;

    for (let row = 0; row < regSize; row++) {
      // Row 0 = north, row regSize-1 = south (matches standard top-to-bottom UV layout)
      const v = (row + 0.5) / regSize;
      const lat = north - v * latSpan;
      const cosLat = Math.max(0.22, Math.cos(lat * DEG2RAD));
      for (let col = 0; col < regSize; col++) {
        const u = (col + 0.5) / regSize;
        const lon = west + u * lonSpan;

        const windU =
          sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gWindUv.u, regionalGrid, rWindUv.u, 'continuous') ??
          0;
        const windV =
          sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gWindUv.v, regionalGrid, rWindUv.v, 'continuous') ??
          0;

        let cloud: number;
        if (useAdvection) {
          const dLatPerHr = (windV * 1.35) / 111.32;
          const dLonPerHr = (windU * 1.35) / (111.32 * cosLat);
          const lat0 = Math.max(-89.5, Math.min(89.5, lat - dLatPerHr * subFrac));
          const lon0 = ((((lon - dLonPerHr * subFrac + 180) % 360) + 360) % 360) - 180;
          const lat1 = Math.max(-89.5, Math.min(89.5, lat + dLatPerHr * (1 - subFrac)));
          const lon1 = ((((lon + dLonPerHr * (1 - subFrac) + 180) % 360) + 360) % 360) - 180;
          const c0 =
            sampleWeatherFieldAtLatLon(lat0, lon0, globalGrid, gClouds0, regionalGrid, rClouds0, 'continuous') ??
            0;
          const c1 =
            sampleWeatherFieldAtLatLon(lat1, lon1, globalGrid, gClouds1, regionalGrid, rClouds1, 'continuous') ??
            c0;
          cloud = c0 + (c1 - c0) * subFrac;
        } else {
          cloud =
            sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gClouds0, regionalGrid, rClouds0, 'continuous') ??
            0;
        }

        const precip =
          sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gPrecip, regionalGrid, rPrecip, 'sparse-rain') ??
          0;

        const clampedCloud = cloud < 0 ? 0 : cloud > 100 ? 100 : cloud;
        const precipNorm = Math.max(0, Math.min(1, precip / 6.0));
        const uNorm = Math.max(0, Math.min(1, windU / 200 + 0.5));
        const vNorm = Math.max(0, Math.min(1, windV / 200 + 0.5));

        const o = (row * regSize + col) * 4;
        regData[o] = Math.round(clampedCloud * 2.55);
        regData[o + 1] = Math.round(precipNorm * 255);
        regData[o + 2] = Math.round(uNorm * 255);
        regData[o + 3] = Math.round(vNorm * 255);
      }
    }

    regional = {
      width: regSize,
      height: regSize,
      bounds: { south, north, west, east },
      data: regData,
    };
  }

  return {
    width,
    height,
    data,
    windData,
    regional,
    meanCloudPct: cloudSum / (width * height),
    minPressureHpa: Number.isFinite(minP) ? minP : STANDARD_PRESSURE_HPA,
    maxPressureHpa: Number.isFinite(maxP) ? maxP : STANDARD_PRESSURE_HPA,
  };
}

/**
 * Smoothly blends polar rows (|lat| > 74°) toward the zonal 360° longitudinal average
 * as |lat| approaches +-90°, eliminating sharp radial pie-slice wedges where clamped
 * 75°N/75°S forecast data meets the single North/South Pole vertex.
 */
export function smoothPolarRowsInPackedGrid(
  data: Uint8Array,
  windData: Uint8Array,
  width: number,
  height: number
): void {
  if (width <= 2 || height <= 4) return;

  const computeRowMeans = (row: number) => {
    const r = Math.max(0, Math.min(height - 1, row));
    const dMean = [0, 0, 0, 0];
    const wMean = [0, 0, 0, 0];
    for (let col = 0; col < width; col++) {
      const o = (r * width + col) * 4;
      dMean[0] += data[o];
      dMean[1] += data[o + 1];
      dMean[2] += data[o + 2];
      dMean[3] += data[o + 3];
      wMean[0] += windData[o];
      wMean[1] += windData[o + 1];
      wMean[2] += windData[o + 2];
      wMean[3] += windData[o + 3];
    }
    for (let c = 0; c < 4; c++) {
      dMean[c] /= width;
      wMean[c] /= width;
    }
    return { dMean, wMean };
  };

  const northRefRow = Math.min(height - 1, Math.max(0, Math.round(((90 - 74) / 180) * height)));
  const southRefRow = Math.min(height - 1, Math.max(0, Math.round(((90 + 74) / 180) * height)));
  const northMeans = computeRowMeans(northRefRow);
  const southMeans = computeRowMeans(southRefRow);

  for (let row = 0; row < height; row++) {
    const v = (row + 0.5) / height;
    const lat = 90 - v * 180;
    const absLat = Math.abs(lat);
    if (absLat <= 74) continue;

    // Smooth quintic ramp from 0 at 74° to 1 at 88.5°..90°
    const t = Math.max(0, Math.min(1, (absLat - 74) / 14.5));
    const blend = t * t * t * (t * (t * 6 - 15) + 10);
    const ref = lat > 0 ? northMeans : southMeans;

    for (let col = 0; col < width; col++) {
      const o = (row * width + col) * 4;
      for (let c = 0; c < 4; c++) {
        data[o + c] = Math.round(data[o + c] * (1 - blend) + ref.dMean[c] * blend);
      }
      // Wind U/V (channels 0 & 1) taper cleanly toward neutral 128 at the exact pole; precip/thickness blend to zonal mean
      windData[o] = Math.round(windData[o] * (1 - blend) + 128 * blend);
      windData[o + 1] = Math.round(windData[o + 1] * (1 - blend) + 128 * blend);
      windData[o + 2] = Math.round(windData[o + 2] * (1 - blend) + ref.wMean[2] * blend);
      windData[o + 3] = Math.round(windData[o + 3] * (1 - blend) + ref.wMean[3] * blend);
    }
  }
}

/**
 * Generates a subdivided Mercator [0..1] x [0..1] triangle mesh for rendering curved
 * volumetric atmospheric & cloud shells directly via MapLibre's `projectTileWithElevation`.
 * Clamps Y to [0.002, 0.998] (~+-84.9° lat) to avoid Web Mercator polar degeneracy.
 */
export function buildGlobeShellMesh(lonSegs = 72, latSegs = 40): GlobeShellMesh {
  const safeLon = Math.max(8, Math.min(128, Math.round(lonSegs)));
  const safeLat = Math.max(6, Math.min(96, Math.round(latSegs)));

  const cols = safeLon + 1;
  const rows = safeLat + 1;
  const vertexCount = cols * rows;
  const positions = new Float32Array(vertexCount * 2);

  let ptr = 0;
  for (let r = 0; r < rows; r++) {
    // Non-linear cosine spacing concentrates rings slightly toward mid/high latitudes for smooth globe curvature
    const frac = r / safeLat;
    const mercY = 0.003 + frac * 0.994;
    for (let c = 0; c < cols; c++) {
      const mercX = c / safeLon;
      positions[ptr++] = mercX;
      positions[ptr++] = mercY;
    }
  }

  const indexCount = safeLon * safeLat * 6;
  const indices = new Uint16Array(indexCount);
  let iPtr = 0;
  for (let r = 0; r < safeLat; r++) {
    for (let c = 0; c < safeLon; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      // Front-facing outward on MapLibre Globe
      indices[iPtr++] = a;
      indices[iPtr++] = d;
      indices[iPtr++] = b;
      indices[iPtr++] = b;
      indices[iPtr++] = d;
      indices[iPtr++] = e;
    }
  }

  return { positions, indices, vertexCount, indexCount };
}

/**
 * Generates a closed full-sphere equirectangular [0..1] x [0..1] mesh spanning the ENTIRE globe
 * from +90°N (a_pos.y = 0) to -90°S (a_pos.y = 1), eliminating the +-85.05° Web Mercator polar hole
 * so Arctic sea-ice, Antarctic ice plateau, polar terminator, and polar clouds cover the true poles seamlessly.
 */
export function buildFullSphereGlobeMesh(lonSegs = 72, latSegs = 48): GlobeShellMesh {
  const safeLon = Math.max(12, Math.min(128, Math.round(lonSegs)));
  const safeLat = Math.max(10, Math.min(96, Math.round(latSegs)));

  const cols = safeLon + 1;
  const rows = safeLat + 1;
  const vertexCount = cols * rows;
  const positions = new Float32Array(vertexCount * 2);

  let ptr = 0;
  for (let r = 0; r < rows; r++) {
    const latV = r / safeLat; // 0 = +90°N, 0.5 = Equator, 1 = -90°S
    for (let c = 0; c < cols; c++) {
      const lonU = c / safeLon; // 0 = -180°, 1 = +180°
      positions[ptr++] = lonU;
      positions[ptr++] = latV;
    }
  }

  const indexCount = safeLon * safeLat * 6;
  const indices = new Uint16Array(indexCount);
  let iPtr = 0;
  for (let r = 0; r < safeLat; r++) {
    for (let c = 0; c < safeLon; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices[iPtr++] = a;
      indices[iPtr++] = d;
      indices[iPtr++] = b;
      indices[iPtr++] = b;
      indices[iPtr++] = d;
      indices[iPtr++] = e;
    }
  }

  return { positions, indices, vertexCount, indexCount };
}

/**
 * Computes fluid 32-phase aerodynamic streamline dash array for MapLibre WebGL wind ribbons
 * so flowing wind pulses glide seamlessly instead of hopping in coarse 8-step jumps.
 */
export function buildSmoothWindDashFrames(frameCount = 32): number[][] {
  const frames: number[][] = [];
  const cycle = 6.4;
  const dashLen = 2.1;
  const gapLen = cycle - dashLen;

  for (let i = 0; i < frameCount; i++) {
    const phase = (i / frameCount) * cycle;
    if (phase < gapLen) {
      const leadGap = Math.max(0.01, gapLen - phase);
      const trailGap = Math.max(0.01, phase);
      frames.push([0, leadGap, dashLen, trailGap]);
    } else {
      const splitDash = phase - gapLen;
      const headDash = Math.max(0.05, splitDash);
      const tailDash = Math.max(0.05, dashLen - splitDash);
      frames.push([headDash, gapLen, tailDash, 0.01]);
    }
  }
  return frames;
}

/**
 * Interleaved 3D/2D WebGL2 GPU Wind Streamline vertex layout (9 floats/vertex):
 * [0..1] mercX, mercY in Web Mercator [0..1] x [0..1] (for seamless 2D & 3D globe projection!)
 * [2]    arcT (0..1 progress along streamline for flowing luminous comet pulse)
 * [3..5] r, g, b speed-mapped color
 * [6]    speedNorm (0.2..2.2 normalized advection velocity)
 * [7]    phaseOffset (0..1 per-streamline random phase so filaments never pulse in lockstep)
 */
export const WIND_3D_FLOATS_PER_VERTEX = 8;

export interface Wind3dStreamlineGeometry {
  vertices: Float32Array;
  vertexCount: number;
  streamlineCount: number;
}

function latLonToMercator01(latDeg: number, lonDeg: number): [number, number] {
  const clampedLat = Math.max(-82, Math.min(82, latDeg));
  const x = (lonDeg + 180) / 360;
  const latRad = clampedLat * DEG2RAD;
  const y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2;
  return [((x % 1) + 1) % 1, Math.max(0.004, Math.min(0.996, y))];
}

function windSpeedToRgb(kmh: number): [number, number, number] {
  // Pure atmospheric silver-sky-indigo-violet spectrum (strictly distinct from emerald/coral ocean currents!)
  if (kmh >= 80) return [0.96, 0.56, 1.0]; // jet stream / hurricane luminous lilac-magenta
  if (kmh >= 55) return [0.72, 0.44, 1.0]; // strong gale electric violet
  if (kmh >= 32) return [0.50, 0.62, 1.0]; // fresh wind high-altitude indigo-periwinkle
  if (kmh >= 16) return [0.68, 0.89, 1.0]; // moderate wind crisp pale sky
  return [0.91, 0.96, 1.0]; // gentle breeze airy silver-white
}

function sampleWindUvKmh(
  lat: number,
  lon: number,
  globalGrid: RegionalForecastGridResponse | null,
  gU: number[] | null,
  gV: number[] | null,
  regionalGrid: RegionalForecastGridResponse | null,
  rU: number[] | null,
  rV: number[] | null
): { u: number; v: number; speed: number } | null {
  const u = sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gU, regionalGrid, rU, 'continuous');
  const v = sampleWeatherFieldAtLatLon(lat, lon, globalGrid, gV, regionalGrid, rV, 'continuous');
  if (u === null || v === null) return null;
  return { u, v, speed: Math.hypot(u, v) };
}

/**
 * Generates smooth RK2-integrated planetary + regional aerodynamic wind streamline ribbons
 * for 60fps WebGL2 GPU animation across both the 3D Globe and 2D Mercator map.
 */
export function buildWind3dStreamlineGeometry(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  isSoftwareGl: boolean
): Wind3dStreamlineGeometry {
  if (!globalGrid && !regionalGrid) {
    return { vertices: new Float32Array(0), vertexCount: 0, streamlineCount: 0 };
  }

  const buildUv = (grid: RegionalForecastGridResponse | null) => {
    if (!grid) return { u: null as number[] | null, v: null as number[] | null };
    const u: number[] = [];
    const v: number[] = [];
    for (const pt of grid.points) {
      const maxIdx = Math.max(0, pt.windSpeeds.length - 1);
      const clamped = Math.max(0, Math.min(maxIdx, stepIdx));
      const i0 = Math.floor(clamped);
      const i1 = Math.min(maxIdx, Math.ceil(clamped));
      const frac = clamped - i0;

      const spd0 = pt.windSpeeds[i0] ?? 0;
      const dir0 = ((pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
      const u0 = Math.sin(dir0) * spd0;
      const v0 = Math.cos(dir0) * spd0;

      if (frac < 0.001 || i0 === i1) {
        u.push(u0);
        v.push(v0);
      } else {
        const spd1 = pt.windSpeeds[i1] ?? spd0;
        const dir1 = ((pt.windDirections[i1] ?? pt.windDirections[i0] ?? 0) + 180) * DEG2RAD;
        const u1 = Math.sin(dir1) * spd1;
        const v1 = Math.cos(dir1) * spd1;
        u.push(u0 + (u1 - u0) * frac);
        v.push(v0 + (v1 - v0) * frac);
      }
    }
    return { u, v };
  };

  const gUv = buildUv(globalGrid);
  const rUv = buildUv(regionalGrid);

  const out: number[] = [];
  let streamlineCount = 0;

  const traceSeed = (
    seedLat: number,
    seedLon: number,
    stepDeg: number,
    steps: number,
    phase: number
  ) => {
    const startSample = sampleWindUvKmh(
      seedLat,
      seedLon,
      globalGrid,
      gUv.u,
      gUv.v,
      regionalGrid,
      rUv.u,
      rUv.v
    );
    if (!startSample || startSample.speed < 2.2) return;

    const coords: Array<{ lat: number; lon: number; spd: number }> = [
      { lat: seedLat, lon: seedLon, spd: startSample.speed },
    ];
    let lat = seedLat;
    let lon = seedLon;

    for (let s = 0; s < steps; s++) {
      const s1 = sampleWindUvKmh(lat, lon, globalGrid, gUv.u, gUv.v, regionalGrid, rUv.u, rUv.v);
      if (!s1 || s1.speed < 1.5) break;
      const cosLat1 = Math.max(0.26, Math.cos(lat * DEG2RAD));
      const lenScale = stepDeg * (0.65 + Math.min(1.5, s1.speed / 38));
      const dLat1 = (s1.v / s1.speed) * lenScale;
      const dLon1 = ((s1.u / s1.speed) * lenScale) / cosLat1;

      const midLat = Math.max(-78, Math.min(78, lat + dLat1 * 0.5));
      const midLon = ((((lon + dLon1 * 0.5 + 180) % 360) + 360) % 360) - 180;

      const s2 = sampleWindUvKmh(
        midLat,
        midLon,
        globalGrid,
        gUv.u,
        gUv.v,
        regionalGrid,
        rUv.u,
        rUv.v
      );
      if (!s2 || s2.speed < 1.5) break;
      const cosLat2 = Math.max(0.26, Math.cos(midLat * DEG2RAD));
      const nextLat = Math.max(-78, Math.min(78, lat + (s2.v / s2.speed) * lenScale));
      const nextLon = lon + ((s2.u / s2.speed) * lenScale) / cosLat2;

      // Stop segment cleanly before wrapping across ±180° seam so Mercator line never streaks across world
      if (nextLon < -178.5 || nextLon > 178.5) break;
      lat = nextLat;
      lon = nextLon;
      coords.push({ lat, lon, spd: s2.speed });
    }

    if (coords.length < 3) return;
    streamlineCount++;
    const denom = coords.length - 1;

    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      const mA = latLonToMercator01(a.lat, a.lon);
      const mB = latLonToMercator01(b.lat, b.lon);
      if (Math.abs(mA[0] - mB[0]) > 0.35) continue;

      const rgbA = windSpeedToRgb(a.spd);
      const rgbB = windSpeedToRgb(b.spd);
      const speedNormA = Math.max(0.25, Math.min(2.2, a.spd / 30));
      const speedNormB = Math.max(0.25, Math.min(2.2, b.spd / 30));

      out.push(mA[0], mA[1], i / denom, rgbA[0], rgbA[1], rgbA[2], speedNormA, phase);
      out.push(mB[0], mB[1], (i + 1) / denom, rgbB[0], rgbB[1], rgbB[2], speedNormB, phase);
    }
  };

  // 1. Global quasi-uniform Fibonacci sphere seeding (340 streams hardware / 190 software)
  const globalCount = isSoftwareGl ? 190 : 360;
  const goldenAngle = 2.399963229728653;
  for (let i = 0; i < globalCount; i++) {
    const t = (i + 0.5) / globalCount;
    const sinLat = 1 - 2 * t;
    const lat = Math.asin(Math.max(-0.92, Math.min(0.92, sinLat))) * (180 / Math.PI);
    const lon = (((i * goldenAngle * (180 / Math.PI)) % 360) + 360) % 360 - 180;
    const phase = ((i * 0.6180339887) % 1 + 1) % 1;
    traceSeed(lat, lon, 1.55, isSoftwareGl ? 9 : 13, phase);
  }

  // 2. High-density Regional HD boost inside active regional grid bounds so zoomed-in wind looks razor sharp!
  if (regionalGrid) {
    const { south, north, west, east } = regionalGrid.bounds;
    const spanLat = Math.max(0.2, north - south);
    const spanLon = Math.max(0.2, east - west);
    const rows = isSoftwareGl ? 7 : 10;
    const cols = isSoftwareGl ? 7 : 10;
    const regStep = Math.max(0.03, Math.min(0.65, spanLat / 16));
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        idx++;
        const jitterLat = ((idx * 37) % 100) / 100 - 0.5;
        const jitterLon = ((idx * 61) % 100) / 100 - 0.5;
        const lat = south + ((r + 0.5 + jitterLat * 0.5) / rows) * spanLat;
        const lon = west + ((c + 0.5 + jitterLon * 0.5) / cols) * spanLon;
        const phase = ((idx * 0.381966) % 1 + 1) % 1;
        traceSeed(lat, lon, regStep, isSoftwareGl ? 8 : 11, phase);
      }
    }
  }

  const vertices = new Float32Array(out);
  return {
    vertices,
    vertexCount: vertices.length / WIND_3D_FLOATS_PER_VERTEX,
    streamlineCount,
  };
}
