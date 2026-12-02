import type { GeoLocation, SpaceWeatherData } from '../types/weather';

export interface MagnetospherePhysics {
  dynamicPressureNpa: number;
  magnetopauseStandOffRe: number;
  bowShockStandOffRe: number;
  reconnectionRate: number; // 0..1 normalized coupling strength
  regimeLabel: string;
}

export interface SpaceThresholdConfig {
  autoMode: boolean;
  kpAlertThreshold: number;
  windAlertKms: number;
  bzAlertNt: number; // negative value, e.g., -5
  auroraLocalKpThreshold: number;
  notifyOnFlareClassM: boolean;
}

export type SpaceThresholdStatus = 'ok' | 'watch' | 'triggered';

export interface EvaluatedSpaceThreshold {
  id: 'kp-storm' | 'solar-wind' | 'bz-south' | 'local-aurora' | 'solar-flare';
  label: string;
  currentDisplay: string;
  thresholdDisplay: string;
  status: SpaceThresholdStatus;
  statusLabel: string;
  detail: string;
  autoCalibrated: boolean;
}

export interface SpaceThresholdEvaluation {
  config: SpaceThresholdConfig;
  items: EvaluatedSpaceThreshold[];
  triggeredCount: number;
  watchCount: number;
  overallStatus: SpaceThresholdStatus;
  overallSummary: string;
}

/**
 * Computes the geomagnetic Kp index threshold above which aurora borealis/australis
 * becomes realistically visible near the horizon at a given geographic latitude.
 */
export function computeAutoAuroraKpForLatitude(latitudeDeg: number | null | undefined): number {
  const absLat = Math.abs(latitudeDeg ?? 48.85);
  // Geomagnetic oval equatorward boundary roughly follows lat ~ 67 - 2.9 * Kp
  // Horizon visibility extends ~5° equatorward of the oval overhead edge.
  const rawKp = (67 - (absLat + 4.5)) / 2.9;
  const clamped = Math.max(2.0, Math.min(8.0, rawKp));
  return Math.round(clamped * 2) / 2; // round to nearest 0.5 Kp
}

/**
 * Computes physically grounded magnetosphere compression metrics from live DSCOVR solar wind data.
 * Shue et al. (1998) simplified scaling: R_mp ~ 10.2 * (P_dyn / 2.0)^(-1/6.6) Earth radii (R_E).
 */
export function computeMagnetospherePhysics(
  solarWindSpeedKms: number | null | undefined,
  solarWindDensity: number | null | undefined,
  bzGsmNt: number | null | undefined,
  kpIndex: number | null | undefined
): MagnetospherePhysics {
  const v = Math.max(220, Math.min(1400, solarWindSpeedKms ?? 410));
  const n = Math.max(0.5, Math.min(60, solarWindDensity ?? 4.5));
  const bz = bzGsmNt ?? -1.0;
  const kp = kpIndex ?? 2.0;

  // Dynamic pressure in nanoPascals: P_dyn = 1.6726e-6 * n [cm^-3] * v^2 [(km/s)^2]
  const dynamicPressureNpa = Number((1.6726e-6 * n * v * v).toFixed(2));
  const safeP = Math.max(0.3, dynamicPressureNpa);

  // Subsolar magnetopause standoff distance in Earth radii (nominal ~10.2 R_E at 2 nPa)
  const rawMp = 10.2 * Math.pow(safeP / 2.0, -1 / 6.6) - (bz < -4 ? Math.min(0.9, Math.abs(bz + 4) * 0.08) : 0);
  const magnetopauseStandOffRe = Number(Math.max(5.8, Math.min(13.5, rawMp)).toFixed(1));
  const bowShockStandOffRe = Number((magnetopauseStandOffRe * 1.29).toFixed(1));

  // Dayside magnetic reconnection coupling (0..1): strongest when Bz is negative and wind is fast
  const southward = bz < 0 ? Math.abs(bz) : 0;
  const rawCoupling = (southward / 14) * 0.65 + Math.max(0, (v - 350) / 500) * 0.25 + (kp / 9) * 0.25;
  const reconnectionRate = Number(Math.max(0.05, Math.min(1, rawCoupling)).toFixed(2));

  let regimeLabel = 'Magnétosphère calme et équilibrée';
  if (magnetopauseStandOffRe <= 7.5 || kp >= 6) {
    regimeLabel = 'Compression forte · Reconnexion magnétique intense';
  } else if (magnetopauseStandOffRe <= 9.0 || kp >= 4.5 || bz <= -5) {
    regimeLabel = 'Compression modérée · Couplage auroral actif';
  } else if (v >= 550) {
    regimeLabel = 'Flux de vent solaire rapide (trou coronal / CME)';
  }

  return {
    dynamicPressureNpa,
    magnetopauseStandOffRe,
    bowShockStandOffRe,
    reconnectionRate,
    regimeLabel,
  };
}

/**
 * Generates automatically calibrated space weather thresholds tailored to the user's latitude
 * and official NOAA SWPC G1/R1/S1 operational thresholds.
 */
export function computeAutomaticSpaceThresholds(
  location: Pick<GeoLocation, 'latitude'> | null
): SpaceThresholdConfig {
  const localAuroraKp = computeAutoAuroraKpForLatitude(location?.latitude);
  return {
    autoMode: true,
    kpAlertThreshold: 5.0, // Official NOAA G1 geomagnetic storm threshold
    windAlertKms: 550, // Fast solar wind / coronal hole stream threshold
    bzAlertNt: -5.0, // Sustained southward IMF opening the magnetopause
    auroraLocalKpThreshold: localAuroraKp,
    notifyOnFlareClassM: true,
  };
}

export function loadSpaceThresholds(
  location: Pick<GeoLocation, 'latitude'> | null
): SpaceThresholdConfig {
  return computeAutomaticSpaceThresholds(location);
}

export function saveSpaceThresholds(_config: SpaceThresholdConfig): void {
  // Space thresholds are strictly automatic; nothing manual to persist.
}

/**
 * Evaluates live + 72h forecast space weather metrics strictly against automatically
 * calibrated thresholds for the active latitude and NOAA SWPC operational baselines.
 */
export function evaluateSpaceThresholds(
  data: SpaceWeatherData | null,
  location: Pick<GeoLocation, 'name' | 'latitude'> | null
): SpaceThresholdEvaluation {
  const config = computeAutomaticSpaceThresholds(location);

  const kpNow = data?.kpIndex ?? 0;
  const kpForecastMax =
    data?.kpForecast && data.kpForecast.length > 0
      ? Math.max(...data.kpForecast.map((p) => p.kp))
      : kpNow;
  const windKms = data?.solarWindSpeedKms ?? 0;
  const bzNt = data?.bzGsmNt ?? 0;
  const latestFlare = data?.latestFlares?.[0] ?? null;

  const items: EvaluatedSpaceThreshold[] = [];

  // 1. Geomagnetic storm threshold (Kp)
  const kpStatus: SpaceThresholdStatus =
    kpNow >= config.kpAlertThreshold
      ? 'triggered'
      : kpForecastMax >= config.kpAlertThreshold || kpNow >= config.kpAlertThreshold - 0.8
        ? 'watch'
        : 'ok';
  items.push({
    id: 'kp-storm',
    label: 'Tempête géomagnétique (Kp)',
    currentDisplay: data?.kpIndex !== null && data?.kpIndex !== undefined ? `Kp ${kpNow.toFixed(1)}` : '—',
    thresholdDisplay: `≥ Kp ${config.kpAlertThreshold.toFixed(1)}`,
    status: kpStatus,
    statusLabel:
      kpStatus === 'triggered' ? 'Seuil franchi' : kpStatus === 'watch' ? 'Vigilance 72 h' : 'Nominal',
    detail:
      kpStatus === 'triggered'
        ? `Tempête géomagnétique active (${data?.geomagneticScale ?? 'G1'}) au-dessus du seuil automatique.`
        : kpStatus === 'watch'
          ? `Pic prévu à Kp ${kpForecastMax.toFixed(1)} dans les 72 h (seuil Kp ${config.kpAlertThreshold.toFixed(1)}).`
          : `Activité géomagnétique calme sous le seuil G1 (Kp ${config.kpAlertThreshold.toFixed(1)}).`,
    autoCalibrated: config.autoMode,
  });

  // 2. Solar wind velocity threshold
  const windStatus: SpaceThresholdStatus =
    windKms >= config.windAlertKms
      ? 'triggered'
      : windKms >= config.windAlertKms - 70
        ? 'watch'
        : 'ok';
  items.push({
    id: 'solar-wind',
    label: 'Flux du vent solaire',
    currentDisplay: data?.solarWindSpeedKms !== null && data?.solarWindSpeedKms !== undefined ? `${Math.round(windKms)} km/s` : '—',
    thresholdDisplay: `≥ ${Math.round(config.windAlertKms)} km/s`,
    status: windStatus,
    statusLabel:
      windStatus === 'triggered' ? 'Flux rapide actif' : windStatus === 'watch' ? 'Accélération' : 'Nominal',
    detail:
      windStatus === 'triggered'
        ? 'Flux solaire rapide comprimant la magnétosphère terrestre.'
        : windStatus === 'watch'
          ? 'Vitesse en hausse proche du seuil de flux rapide.'
          : 'Vent solaire nominal (300–480 km/s).',
    autoCalibrated: config.autoMode,
  });

  // 3. Interplanetary Magnetic Field Bz southward coupling
  const bzStatus: SpaceThresholdStatus =
    bzNt <= config.bzAlertNt
      ? 'triggered'
      : bzNt <= config.bzAlertNt + 2.0
        ? 'watch'
        : 'ok';
  items.push({
    id: 'bz-south',
    label: 'Couplage magnétique Bz Sud',
    currentDisplay:
      data?.bzGsmNt !== null && data?.bzGsmNt !== undefined
        ? `${bzNt > 0 ? '+' : ''}${bzNt.toFixed(1)} nT`
        : '—',
    thresholdDisplay: `≤ ${config.bzAlertNt.toFixed(1)} nT`,
    status: bzStatus,
    statusLabel:
      bzStatus === 'triggered' ? 'Reconnexion active' : bzStatus === 'watch' ? 'Orientation Sud' : 'Bouclier fermé',
    detail:
      bzStatus === 'triggered'
        ? 'Le champ interplanétaire pointe vers le Sud : transfert direct d’énergie vers les pôles.'
        : bzStatus === 'watch'
          ? 'Composante Bz légèrement négative favorisant l’oval auroral.'
          : 'Composante Bz neutre ou Nord, la magnétosphère dévie le plasma solaire.',
    autoCalibrated: config.autoMode,
  });

  // 4. Local aurora visibility threshold auto-calibrated to user's latitude
  const locLabel = location?.name ? `${location.name} (${Math.abs(location.latitude).toFixed(1)}°)` : 'Latitude 48.9°';
  const auroraStatus: SpaceThresholdStatus =
    kpNow >= config.auroraLocalKpThreshold
      ? 'triggered'
      : kpForecastMax >= config.auroraLocalKpThreshold || kpNow >= config.auroraLocalKpThreshold - 0.8
        ? 'watch'
        : 'ok';
  items.push({
    id: 'local-aurora',
    label: `Aurore visible · ${locLabel}`,
    currentDisplay: `Kp ${kpNow.toFixed(1)}`,
    thresholdDisplay: `≥ Kp ${config.auroraLocalKpThreshold.toFixed(1)}`,
    status: auroraStatus,
    statusLabel:
      auroraStatus === 'triggered' ? 'Fenêtre ouverte' : auroraStatus === 'watch' ? 'À surveiller' : 'Hors portée',
    detail:
      auroraStatus === 'triggered'
        ? `Seuil automatique atteint pour votre latitude : observez l’horizon polaire dès la nuit noire.`
        : auroraStatus === 'watch'
          ? `Proche du seuil automatique (Kp ${config.auroraLocalKpThreshold.toFixed(1)}) calculé pour ${locLabel}.`
          : `Il faut au moins Kp ${config.auroraLocalKpThreshold.toFixed(1)} pour apercevoir une lueur depuis ${locLabel}.`,
    autoCalibrated: config.autoMode,
  });

  // 5. GOES X-Ray Solar Flare / Radio Blackout threshold
  const flareClass = latestFlare?.classType ?? '';
  const isStrongFlare = flareClass.startsWith('X') || flareClass.startsWith('M');
  const isModerateFlare = flareClass.startsWith('C');
  const radioNum = Number((data?.radioBlackoutScale ?? 'R0').replace(/\D/g, '') || 0);
  const flareStatus: SpaceThresholdStatus =
    config.notifyOnFlareClassM && (isStrongFlare || radioNum >= 1)
      ? 'triggered'
      : isModerateFlare
        ? 'watch'
        : 'ok';
  items.push({
    id: 'solar-flare',
    label: 'Éruptions GOES & Radio HF',
    currentDisplay: flareClass ? `Classe ${flareClass} · ${data?.radioBlackoutScale ?? 'R0'}` : data?.radioBlackoutScale ?? 'R0',
    thresholdDisplay: '≥ Classe M1 / R1',
    status: flareStatus,
    statusLabel:
      flareStatus === 'triggered' ? 'Éruption forte' : flareStatus === 'watch' ? 'Activité modérée' : 'Calme',
    detail:
      flareStatus === 'triggered'
        ? `Éruption solaire significative (${flareClass || data?.radioBlackoutScale}) susceptible d’atténuer les ondes HF.`
        : flareStatus === 'watch'
          ? `Éruption mineure de classe ${flareClass} détectée par GOES, sans black-out radio.`
          : 'Aucune éruption de classe M/X ni black-out radio détecté.',
    autoCalibrated: config.autoMode,
  });

  const triggeredCount = items.filter((i) => i.status === 'triggered').length;
  const watchCount = items.filter((i) => i.status === 'watch').length;
  const overallStatus: SpaceThresholdStatus =
    triggeredCount > 0 ? 'triggered' : watchCount > 0 ? 'watch' : 'ok';

  const overallSummary =
    triggeredCount > 0
      ? `${triggeredCount} seuil${triggeredCount > 1 ? 's' : ''} ${triggeredCount > 1 ? 'spatiaux' : 'spatial'} franchi${triggeredCount > 1 ? 's' : ''} en direct`
      : watchCount > 0
        ? `${watchCount} indicateur${watchCount > 1 ? 's' : ''} en vigilance automatique`
        : 'Tous les seuils spatiaux automatiques sont nominaux';

  return {
    config,
    items,
    triggeredCount,
    watchCount,
    overallStatus,
    overallSummary,
  };
}
