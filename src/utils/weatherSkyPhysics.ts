export type FullSkyScene =
  | 'clear-day'
  | 'golden-hour'
  | 'partly-cloudy-day'
  | 'overcast-day'
  | 'clear-night'
  | 'cloudy-night'
  | 'fog'
  | 'rain'
  | 'storm'
  | 'snow';

export interface SkyPalette {
  top: string;
  mid: string;
  horizon: string;
  glow: string;
  cloudHighlight: string;
  cloudShadow: string;
}

export interface FullSkyConfig {
  scene: FullSkyScene;
  palette: SkyPalette;
  cloudDensity: number; // 0..1
  cloudSpeedFactor: number; // 0.3..3.0
  windTiltRad: number; // slant angle for rain/snow
  rainIntensity: number; // 0..1
  snowIntensity: number; // 0..1
  fogIntensity: number; // 0..1
  starVisibility: number; // 0..1
  sunIntensity: number; // 0..1
  sunElevationNorm: number; // 0 (horizon) .. 1 (zenith)
  moonVisible: boolean;
  lightningActive: boolean;
}

function parseMinutesOfDay(iso?: string): number | null {
  if (!iso) return null;
  const m = iso.match(/T(\d{2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Pure physics classifier translating real-time meteorological telemetry into a rich
 * full-screen atmospheric rendering configuration (sky gradient, cloud strata, precipitation,
 * wind shear angle, sun/moon elevation, and storm lightning).
 */
export function resolveFullScreenSkyConfig(params: {
  weatherCode: number;
  isDay: boolean;
  temperatureC: number;
  cloudCoverPct: number;
  windSpeedKmh: number;
  precipitationMm: number;
  currentTimeIso?: string;
  sunriseIso?: string;
  sunsetIso?: string;
}): FullSkyConfig {
  const {
    weatherCode,
    isDay,
    temperatureC,
    cloudCoverPct,
    windSpeedKmh,
    precipitationMm,
    currentTimeIso,
    sunriseIso,
    sunsetIso,
  } = params;

  const clampedCloud = Math.max(0, Math.min(100, cloudCoverPct)) / 100;
  const clampedWind = Math.max(0, Math.min(140, windSpeedKmh));
  const cloudSpeedFactor = Number((0.45 + Math.min(2.4, clampedWind / 26)).toFixed(2));
  const windTiltRad = Number((Math.min(0.42, (clampedWind / 95) * 0.38)).toFixed(3));

  // Estimate solar elevation & golden hour window from local time vs sunrise/sunset
  const nowMin = parseMinutesOfDay(currentTimeIso);
  const riseMin = parseMinutesOfDay(sunriseIso);
  const setMin = parseMinutesOfDay(sunsetIso);
  let sunElevationNorm = isDay ? 0.58 : 0;
  let isGoldenHour = false;

  if (nowMin !== null && riseMin !== null && setMin !== null && setMin > riseMin) {
    const daySpan = setMin - riseMin;
    const progress = (nowMin - riseMin) / daySpan;
    if (progress >= -0.04 && progress <= 1.04) {
      sunElevationNorm = Math.max(0.05, Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI));
      const distRise = Math.abs(nowMin - riseMin);
      const distSet = Math.abs(nowMin - setMin);
      isGoldenHour = distRise <= 55 || distSet <= 60;
    }
  }

  let scene: FullSkyScene;
  if (weatherCode >= 95) {
    scene = 'storm';
  } else if (
    (weatherCode >= 71 && weatherCode <= 77) ||
    weatherCode === 85 ||
    weatherCode === 86 ||
    (temperatureC <= 0.5 && (weatherCode >= 51 || precipitationMm > 0.15))
  ) {
    scene = 'snow';
  } else if (
    (weatherCode >= 51 && weatherCode <= 67) ||
    (weatherCode >= 80 && weatherCode <= 82) ||
    precipitationMm >= 0.35
  ) {
    scene = 'rain';
  } else if (weatherCode === 45 || weatherCode === 48) {
    scene = 'fog';
  } else if (!isDay) {
    scene = clampedCloud >= 0.55 || weatherCode >= 3 ? 'cloudy-night' : 'clear-night';
  } else if (isGoldenHour && clampedCloud < 0.78) {
    scene = 'golden-hour';
  } else if (weatherCode <= 1 && clampedCloud < 0.32) {
    scene = 'clear-day';
  } else if (weatherCode === 2 || clampedCloud < 0.72) {
    scene = 'partly-cloudy-day';
  } else {
    scene = 'overcast-day';
  }

  const PALETTES: Record<FullSkyScene, SkyPalette> = {
    'clear-day': {
      top: '#0c3c78',
      mid: '#1f6fb8',
      horizon: '#78bce6',
      glow: 'rgba(255, 241, 184, 0.55)',
      cloudHighlight: 'rgba(255, 255, 255, 0.88)',
      cloudShadow: 'rgba(148, 192, 228, 0.42)',
    },
    'golden-hour': {
      top: '#182b57',
      mid: '#7a4b68',
      horizon: '#e89054',
      glow: 'rgba(255, 196, 118, 0.65)',
      cloudHighlight: 'rgba(255, 224, 182, 0.88)',
      cloudShadow: 'rgba(88, 56, 86, 0.58)',
    },
    'partly-cloudy-day': {
      top: '#17497e',
      mid: '#3875aa',
      horizon: '#8fb8d6',
      glow: 'rgba(254, 243, 199, 0.36)',
      cloudHighlight: 'rgba(250, 253, 255, 0.90)',
      cloudShadow: 'rgba(108, 138, 168, 0.52)',
    },
    'overcast-day': {
      top: '#2b3e52',
      mid: '#455b72',
      horizon: '#6e8296',
      glow: 'rgba(226, 236, 245, 0.20)',
      cloudHighlight: 'rgba(218, 228, 238, 0.78)',
      cloudShadow: 'rgba(62, 78, 96, 0.68)',
    },
    'clear-night': {
      top: '#030816',
      mid: '#0b1834',
      horizon: '#182c52',
      glow: 'rgba(186, 220, 255, 0.22)',
      cloudHighlight: 'rgba(148, 175, 214, 0.30)',
      cloudShadow: 'rgba(15, 25, 48, 0.65)',
    },
    'cloudy-night': {
      top: '#070e1d',
      mid: '#142138',
      horizon: '#24344f',
      glow: 'rgba(148, 163, 184, 0.14)',
      cloudHighlight: 'rgba(130, 152, 182, 0.36)',
      cloudShadow: 'rgba(18, 27, 45, 0.78)',
    },
    fog: {
      top: '#384b5c',
      mid: '#5a6e80',
      horizon: '#8fa1b0',
      glow: 'rgba(226, 232, 240, 0.25)',
      cloudHighlight: 'rgba(226, 236, 244, 0.65)',
      cloudShadow: 'rgba(100, 118, 134, 0.55)',
    },
    rain: {
      top: '#122033',
      mid: '#23374f',
      horizon: '#3c536d',
      glow: 'rgba(148, 197, 232, 0.18)',
      cloudHighlight: 'rgba(168, 188, 208, 0.62)',
      cloudShadow: 'rgba(28, 42, 60, 0.84)',
    },
    storm: {
      top: '#0b0e1f',
      mid: '#1c2038',
      horizon: '#303452',
      glow: 'rgba(167, 139, 250, 0.26)',
      cloudHighlight: 'rgba(148, 158, 190, 0.55)',
      cloudShadow: 'rgba(15, 18, 36, 0.90)',
    },
    snow: {
      top: '#1b314f',
      mid: '#345375',
      horizon: '#6d8dad',
      glow: 'rgba(224, 242, 254, 0.34)',
      cloudHighlight: 'rgba(235, 245, 255, 0.82)',
      cloudShadow: 'rgba(72, 98, 128, 0.62)',
    },
  };

  const rainIntensity =
    scene === 'storm'
      ? Math.max(0.75, Math.min(1, 0.65 + precipitationMm * 0.12))
      : scene === 'rain'
        ? Math.max(0.42, Math.min(1, 0.38 + precipitationMm * 0.18))
        : 0;

  const snowIntensity =
    scene === 'snow'
      ? Math.max(0.48, Math.min(1, 0.45 + precipitationMm * 0.2))
      : 0;

  const fogIntensity = scene === 'fog' ? 0.85 : scene === 'rain' || scene === 'snow' ? 0.22 : 0;

  const cloudDensity =
    scene === 'overcast-day' || scene === 'rain' || scene === 'storm'
      ? Math.max(0.78, clampedCloud)
      : scene === 'clear-day' || scene === 'clear-night'
        ? Math.min(0.24, Math.max(0.08, clampedCloud))
        : Math.max(0.35, clampedCloud);

  const starVisibility =
    scene === 'clear-night'
      ? Math.max(0.75, 1 - clampedCloud * 0.6)
      : scene === 'cloudy-night'
        ? Math.max(0.18, 0.55 - clampedCloud * 0.35)
        : 0;

  const sunIntensity =
    scene === 'clear-day'
      ? 1.0
      : scene === 'golden-hour'
        ? 0.92
        : scene === 'partly-cloudy-day'
          ? 0.58
          : 0;

  return {
    scene,
    palette: PALETTES[scene],
    cloudDensity: Number(cloudDensity.toFixed(2)),
    cloudSpeedFactor,
    windTiltRad,
    rainIntensity: Number(rainIntensity.toFixed(2)),
    snowIntensity: Number(snowIntensity.toFixed(2)),
    fogIntensity: Number(fogIntensity.toFixed(2)),
    starVisibility: Number(starVisibility.toFixed(2)),
    sunIntensity: Number(sunIntensity.toFixed(2)),
    sunElevationNorm: Number(sunElevationNorm.toFixed(2)),
    moonVisible: !isDay && (scene === 'clear-night' || scene === 'cloudy-night'),
    lightningActive: scene === 'storm',
  };
}
