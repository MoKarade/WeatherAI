import type {
  CompleteWeatherBundle,
  DetailSection,
  RegionalForecastGridResponse,
  UnitSystem,
} from '../types/weather';
import {
  degreesToCompassFr,
  formatHourFr,
  formatPrecip,
  formatTemp,
  formatWind,
  computeModelConsensus,
} from './weatherMath';
import type { ViewportBounds } from './mapPreload';

export interface ZonePeakPoint {
  lat: number;
  lon: number;
  value: number;
}

export interface ZonePracticalAction {
  id: string;
  domain: string;
  level: 'good' | 'caution' | 'alert';
  title: string;
  detail: string;
}

export interface ViewportAtmosphereAnalysis {
  sampleCount: number;
  meshSpacingKm: number;
  gridPointCount: number;
  // Rain & frontal system diagnostics
  rainyAreaPct: number;
  rainMaxMmH: number;
  rainMeanActiveMmH: number;
  rainIntensityLabel: string;
  rainPeakPoint: ZonePeakPoint | null;
  rainNext24hPeakMmH: number;
  rainNext24hPeakOffsetH: number;
  rainEvolutionSummary: string;
  // Thermal diagnostics
  tempMinC: number | null;
  tempMaxC: number | null;
  tempMeanC: number | null;
  thermalContrastC: number | null;
  // Wind diagnostics
  windMaxKmh: number;
  windGustMaxKmh: number;
  dominantWindCompass: string;
  windPeakPoint: ZonePeakPoint | null;
  // Pressure & storm instability
  pressureMinHpa: number | null;
  pressureMaxHpa: number | null;
  capeMaxJkg: number;
  uvMax: number;
  // Concrete applied guidance derived from live visible zone data
  applications: ZonePracticalAction[];
}

export interface PracticalApplicationCard {
  id: string;
  domain: string;
  score: number; // 0..100
  status: 'favorable' | 'moderate' | 'unfavorable';
  headline: string;
  bestWindow: string;
  advice: string;
  targetTab?: 'map' | 'charts';
  targetDetail?: DetailSection;
}

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function isLonInside(lon: number, west: number, east: number): boolean {
  if (east - west >= 355) return true;
  const nLon = normalizeLon(lon);
  const nW = normalizeLon(west);
  const nE = normalizeLon(east);
  return nW <= nE ? nLon >= nW && nLon <= nE : nLon >= nW || nLon <= nE;
}

export function classifyRainRateFr(mmH: number): string {
  if (mmH < 0.08) return 'Temps sec';
  if (mmH < 0.5) return 'Bruine / Pluie faible';
  if (mmH < 2.0) return 'Pluie modérée';
  if (mmH < 5.0) return 'Fortes averses';
  return 'Pluies intenses / Orages';
}

/**
 * Computes a complete synoptic & practical analysis of the currently visible map viewport
 * at the active forecast step `stepIdx`, plus the 24-hour rainfall evolution ahead.
 */
export function analyzeViewportAtmosphere(
  globalGrid: RegionalForecastGridResponse | null,
  regionalGrid: RegionalForecastGridResponse | null,
  stepIdx: number,
  bounds: ViewportBounds | null,
  zoom: number,
  unit: UnitSystem = 'metric'
): ViewportAtmosphereAnalysis | null {
  const activeGrid = zoom >= 2.8 && regionalGrid ? regionalGrid : globalGrid;
  if (!activeGrid || activeGrid.points.length === 0) return null;

  const t = Math.max(0, Math.min(stepIdx, Math.max(0, activeGrid.times.length - 1)));
  const visibleIndices: number[] = [];

  const padLat = bounds ? Math.max(0.03, Math.min(3, (bounds.north - bounds.south) * 0.08)) : 3;
  const padLon = bounds ? Math.max(0.03, Math.min(4, Math.abs(bounds.east - bounds.west) * 0.08)) : 4;

  for (let i = 0; i < activeGrid.points.length; i++) {
    const pt = activeGrid.points[i];
    if (
      !bounds ||
      (pt.latitude >= bounds.south - padLat &&
        pt.latitude <= bounds.north + padLat &&
        isLonInside(pt.longitude, bounds.west - padLon, bounds.east + padLon))
    ) {
      visibleIndices.push(i);
    }
  }

  // Fallback to all grid points if tight zoom sits between coarse cells
  const indices =
    visibleIndices.length >= 2
      ? visibleIndices
      : activeGrid.points.map((_, idx) => idx);

  let rainyCount = 0;
  let rainyAreaWeight = 0;
  let totalAreaWeight = 0;
  let rainSumActive = 0;
  let rainMaxMmH = 0;
  let rainPeakPoint: ZonePeakPoint | null = null;

  let tempMinC = Infinity;
  let tempMaxC = -Infinity;
  let tempSum = 0;
  let tempCount = 0;

  let windMaxKmh = 0;
  let windGustMaxKmh = 0;
  let windPeakPoint: ZonePeakPoint | null = null;
  let uSum = 0;
  let vSum = 0;

  let pressureMinHpa = Infinity;
  let pressureMaxHpa = -Infinity;
  let capeMaxJkg = 0;
  let uvMax = 0;

  for (const idx of indices) {
    const pt = activeGrid.points[idx];
    const areaWeight = Math.max(0.15, Math.cos((pt.latitude * Math.PI) / 180));
    totalAreaWeight += areaWeight;

    const rain = pt.precipitations[t] ?? 0;
    if (rain >= 0.15) {
      rainyCount += 1;
      rainyAreaWeight += areaWeight;
      rainSumActive += rain;
    }
    if (rain > rainMaxMmH) {
      rainMaxMmH = rain;
      rainPeakPoint = { lat: pt.latitude, lon: pt.longitude, value: rain };
    }

    const temp = pt.temperatures[t];
    if (temp !== null && temp !== undefined && Number.isFinite(temp)) {
      if (temp < tempMinC) tempMinC = temp;
      if (temp > tempMaxC) tempMaxC = temp;
      tempSum += temp;
      tempCount += 1;
    }

    const wspd = pt.windSpeeds[t] ?? 0;
    const wgust = pt.windGusts[t] ?? wspd;
    const wdir = pt.windDirections[t];
    if (wspd > windMaxKmh) {
      windMaxKmh = wspd;
      windPeakPoint = { lat: pt.latitude, lon: pt.longitude, value: wspd };
    }
    if (wgust > windGustMaxKmh) windGustMaxKmh = wgust;
    if (wdir !== null && wdir !== undefined && wspd > 2) {
      const rad = (wdir * Math.PI) / 180;
      uSum += Math.sin(rad) * wspd;
      vSum += Math.cos(rad) * wspd;
    }

    const pres = pt.pressures[t];
    if (pres !== null && pres !== undefined && Number.isFinite(pres)) {
      if (pres < pressureMinHpa) pressureMinHpa = pres;
      if (pres > pressureMaxHpa) pressureMaxHpa = pres;
    }

    const cape = pt.capes[t] ?? 0;
    if (cape > capeMaxJkg) capeMaxJkg = cape;

    const uv = pt.uvIndices[t] ?? 0;
    if (uv > uvMax) uvMax = uv;
  }

  // Scan next 8 steps (~24h at 3h cadence) for rainfall evolution in this viewport
  const maxStepAhead = Math.min(activeGrid.times.length - 1, t + 8);
  let rainNext24hPeakMmH = rainMaxMmH;
  let rainNext24hPeakStep = t;
  for (let s = t + 1; s <= maxStepAhead; s++) {
    let stepMax = 0;
    for (const idx of indices) {
      const r = activeGrid.points[idx].precipitations[s] ?? 0;
      if (r > stepMax) stepMax = r;
    }
    if (stepMax > rainNext24hPeakMmH) {
      rainNext24hPeakMmH = stepMax;
      rainNext24hPeakStep = s;
    }
  }
  const rainNext24hPeakOffsetH = (rainNext24hPeakStep - t) * 3;

  let rainEvolutionSummary = 'Temps globalement sec prévu sur les 24 prochaines heures.';
  if (rainNext24hPeakMmH >= 0.2) {
    if (rainNext24hPeakStep === t) {
      rainEvolutionSummary = `Maximum pluvieux en cours (${formatPrecip(rainMaxMmH, unit)}/h), atténuation progressive ensuite.`;
    } else if (rainMaxMmH < 0.15) {
      rainEvolutionSummary = `Arrivée d’un front pluvieux prévue dans +${rainNext24hPeakOffsetH} h (pic ${formatPrecip(rainNext24hPeakMmH, unit)}/h).`;
    } else {
      rainEvolutionSummary = `Renforcement des précipitations attendu dans +${rainNext24hPeakOffsetH} h (jusqu’à ${formatPrecip(rainNext24hPeakMmH, unit)}/h).`;
    }
  }

  const dominantWindDeg =
    Math.hypot(uSum, vSum) > 0.1
      ? ((Math.atan2(uSum, vSum) * 180) / Math.PI + 360) % 360
      : null;

  const rainyAreaPct = Math.round((rainyAreaWeight / Math.max(1e-6, totalAreaWeight)) * 100);
  const rainMeanActiveMmH = rainyCount > 0 ? rainSumActive / rainyCount : 0;
  const thermalContrastC =
    tempCount >= 2 ? Number((tempMaxC - tempMinC).toFixed(1)) : null;

  const gridRows = Math.max(2, activeGrid.rows ?? activeGrid.gridSize);
  const latStepDeg = (activeGrid.bounds.north - activeGrid.bounds.south) / (gridRows - 1);
  const meshSpacingKm = Number(Math.max(0.5, latStepDeg * 111.32).toFixed(latStepDeg * 111.32 >= 10 ? 0 : 1));

  // Build concrete, directly usable practical applications for the visible zone
  const applications: ZonePracticalAction[] = [];

  if (rainMaxMmH >= 2.5) {
    applications.push({
      id: 'rain-mobility',
      domain: 'Mobilité & Pluie',
      level: 'alert',
      title: 'Chaussées glissantes et visibilité réduite',
      detail: `${rainyAreaPct}% de la zone sous la pluie (pic ${formatPrecip(rainMaxMmH, unit)}/h). Privilégiez les déplacements différés et vérifiez le drainage.`,
    });
  } else if (rainMaxMmH >= 0.3) {
    applications.push({
      id: 'rain-mobility',
      domain: 'Mobilité & Pluie',
      level: 'caution',
      title: 'Passages pluvieux actifs sur le secteur',
      detail: `${rainyAreaPct}% de la zone arrosée (${formatPrecip(rainMaxMmH, unit)}/h max). Équipement imperméable conseillé pour sorties et trajets.`,
    });
  } else {
    applications.push({
      id: 'rain-mobility',
      domain: 'Mobilité & Pluie',
      level: 'good',
      title: 'Conditions sèches favorables',
      detail: rainNext24hPeakMmH >= 0.4
        ? `Sec actuellement, mais pluie attendue vers +${rainNext24hPeakOffsetH} h : planifiez vos activités extérieures avant.`
        : 'Aucune précipitation significative détectée sur la zone affichée.',
    });
  }

  if (windGustMaxKmh >= 65 || windMaxKmh >= 45) {
    applications.push({
      id: 'wind-ops',
      domain: 'Vent & Mer / Aviation',
      level: 'alert',
      title: 'Rafales fortes — vigilance activités exposées',
      detail: `Rafales jusqu’à ${formatWind(windGustMaxKmh, unit)} (flux dominant ${degreesToCompassFr(dominantWindDeg)}). Sécurisez les équipements légers et sorties nautiques.`,
    });
  } else if (windMaxKmh >= 28) {
    applications.push({
      id: 'wind-ops',
      domain: 'Vent & Extérieur',
      level: 'caution',
      title: 'Vent sensible sur la zone',
      detail: `Vents jusqu’à ${formatWind(windMaxKmh, unit)} (${degreesToCompassFr(dominantWindDeg)}). À prendre en compte pour le vélo, drones ou navigation.`,
    });
  } else {
    applications.push({
      id: 'wind-ops',
      domain: 'Vent & Extérieur',
      level: 'good',
      title: 'Flux d’air calme à modéré',
      detail: `Vent max ${formatWind(windMaxKmh, unit)} (${degreesToCompassFr(dominantWindDeg)}), propice aux activités de plein air.`,
    });
  }

  if (capeMaxJkg >= 600) {
    applications.push({
      id: 'storm-risk',
      domain: 'Risque Orageux',
      level: 'alert',
      title: 'Instabilité convective marquée',
      detail: `CAPE jusqu’à ${Math.round(capeMaxJkg)} J/kg : risque d’averses orageuses soudaines et rafales descendantes.`,
    });
  } else if (uvMax >= 6) {
    applications.push({
      id: 'uv-protection',
      domain: 'Exposition Solaire',
      level: uvMax >= 8 ? 'alert' : 'caution',
      title: `Indice UV élevé (${uvMax.toFixed(0)})`,
      detail: 'Crème SPF 30+, lunettes et ombre recommandées entre 11 h et 16 h locales.',
    });
  } else if (tempCount > 0 && tempMinC <= 1) {
    applications.push({
      id: 'frost-risk',
      domain: 'Froid & Gel',
      level: 'caution',
      title: `Risque de gel local (${formatTemp(tempMinC, unit, 0)})`,
      detail: 'Protégez les cultures sensibles et méfiez-vous du verglas en fin de nuit.',
    });
  } else if (thermalContrastC !== null && thermalContrastC >= 16) {
    applications.push({
      id: 'thermal-front',
      domain: 'Dynamique Frontale',
      level: 'caution',
      title: `Fort gradient thermique (${thermalContrastC.toFixed(0)}°C)`,
      detail: 'Limite nette entre deux masses d’air : changements météo rapides possibles au passage du front.',
    });
  }

  return {
    sampleCount: indices.length,
    meshSpacingKm,
    gridPointCount: activeGrid.points.length,
    rainyAreaPct,
    rainMaxMmH: Number(rainMaxMmH.toFixed(2)),
    rainMeanActiveMmH: Number(rainMeanActiveMmH.toFixed(2)),
    rainIntensityLabel: classifyRainRateFr(rainMaxMmH),
    rainPeakPoint: rainMaxMmH >= 0.08 ? rainPeakPoint : null,
    rainNext24hPeakMmH: Number(rainNext24hPeakMmH.toFixed(2)),
    rainNext24hPeakOffsetH,
    rainEvolutionSummary,
    tempMinC: tempCount > 0 ? Number(tempMinC.toFixed(1)) : null,
    tempMaxC: tempCount > 0 ? Number(tempMaxC.toFixed(1)) : null,
    tempMeanC: tempCount > 0 ? Number((tempSum / tempCount).toFixed(1)) : null,
    thermalContrastC,
    windMaxKmh: Math.round(windMaxKmh),
    windGustMaxKmh: Math.round(windGustMaxKmh),
    dominantWindCompass: degreesToCompassFr(dominantWindDeg),
    windPeakPoint: windMaxKmh >= 15 ? windPeakPoint : null,
    pressureMinHpa: Number.isFinite(pressureMinHpa) ? Math.round(pressureMinHpa) : null,
    pressureMaxHpa: Number.isFinite(pressureMaxHpa) ? Math.round(pressureMaxHpa) : null,
    capeMaxJkg: Math.round(capeMaxJkg),
    uvMax: Number(uvMax.toFixed(1)),
    applications,
  };
}

function scoreToStatus(score: number): 'favorable' | 'moderate' | 'unfavorable' {
  if (score >= 70) return 'favorable';
  if (score >= 42) return 'moderate';
  return 'unfavorable';
}

/**
 * Turns a location's CompleteWeatherBundle into 6 directly actionable practical applications
 * (best outdoor window, rain/commute readiness, UV protection, ventilation/air, garden/frost, model reliability).
 */
export function computePracticalApplications(
  bundle: CompleteWeatherBundle,
  unit: UnitSystem = 'metric'
): PracticalApplicationCard[] {
  const next24 = bundle.hourly.slice(0, 24);
  const next48 = bundle.hourly.slice(0, 48);
  const aqi = bundle.airQuality.current?.europeanAqi ?? 25;
  const consensus = computeModelConsensus(bundle.models.hourly);

  // 1. Best Outdoor / Sport Window (next 24h)
  let bestWindowScore = -1;
  let bestStartIdx = 0;
  for (let i = 0; i < Math.max(1, next24.length - 1); i++) {
    const h = next24[i];
    const rainPenalty = h.precipitation * 30 + (h.precipitationProbability > 50 ? 22 : 0);
    const windPenalty = Math.max(0, h.windSpeed10m - 22) * 1.3;
    const tempPenalty = Math.abs(h.temperature - 19) * 1.9;
    const nightPenalty = !h.isDay ? 18 : 0;
    const aqiPenalty = Math.max(0, aqi - 40) * 0.5;
    const sc = Math.max(5, Math.min(100, Math.round(100 - rainPenalty - windPenalty - tempPenalty - nightPenalty - aqiPenalty)));
    if (sc > bestWindowScore) {
      bestWindowScore = sc;
      bestStartIdx = i;
    }
  }
  const bestStart = next24[bestStartIdx];
  const bestEnd = next24[Math.min(next24.length - 1, bestStartIdx + 2)];
  const outdoorWindowStr =
    bestStart && bestEnd
      ? `${formatHourFr(bestStart.time)} – ${formatHourFr(bestEnd.time)}`
      : 'Aujourd’hui';

  // 2. Rain & Commute / Mobility Readiness
  const rainHours = next24.filter((h) => h.precipitation >= 0.2 || h.precipitationProbability >= 60);
  const maxRain24 = next24.reduce((m, h) => Math.max(m, h.precipitation), 0);
  const sumRain24 = next24.reduce((s, h) => s + h.precipitation, 0);
  const maxGust24 = next24.reduce((m, h) => Math.max(m, h.windGusts10m), 0);
  const mobilityScore = Math.max(
    10,
    Math.min(
      100,
      Math.round(100 - maxRain24 * 14 - Math.min(35, rainHours.length * 4) - Math.max(0, maxGust24 - 45) * 0.8)
    )
  );
  const firstRain = rainHours[0];
  const mobilityWindow = firstRain
    ? `Pluie dès ${formatHourFr(firstRain.time)} (${formatPrecip(sumRain24, unit)} / 24 h)`
    : `Trajets au sec (${formatPrecip(sumRain24, unit)} / 24 h)`;

  // 3. UV & Solar Exposure
  let peakUv = 0;
  let peakUvTime = '';
  for (const h of next24) {
    if (h.uvIndex > peakUv) {
      peakUv = h.uvIndex;
      peakUvTime = h.time;
    }
  }
  const uvScore = Math.max(15, Math.min(100, Math.round(100 - Math.max(0, peakUv - 2) * 9)));
  const uvHeadline =
    peakUv >= 8
      ? 'Protection solaire maximale'
      : peakUv >= 5
        ? 'Crème SPF et lunettes utiles'
        : peakUv >= 3
          ? 'Exposition modérée'
          : 'Risque UV faible';

  // 4. Air Quality & Home Ventilation
  const airScore = Math.max(10, Math.min(100, Math.round(105 - aqi * 0.95)));
  const bestVentHour = next24.reduce(
    (best, h) => (h.windSpeed10m >= 6 && h.windSpeed10m <= 28 && h.precipitation < 0.2 && (!best || h.temperature > best.temperature) ? h : best),
    next24[0]
  );

  // 5. Garden, Soil Moisture & Frost
  const rain48 = next48.reduce((s, h) => s + h.precipitation, 0);
  const minTemp48 = next48.reduce((m, h) => Math.min(m, h.temperature), Infinity);
  const soilMoisture = next24[0]?.soilMoisture0to1cm ?? null;
  const gardenNeedsWater = rain48 < 3 && (soilMoisture === null || soilMoisture < 0.25);
  const frostAlert = Number.isFinite(minTemp48) && minTemp48 <= 1.5;
  const gardenScore = frostAlert ? 32 : gardenNeedsWater ? 58 : 88;

  // 6. Decision Reliability (Multi-Model Consensus)
  const reliabilityScore = Math.max(25, Math.min(98, consensus.confidencePct));

  return [
    {
      id: 'outdoor',
      domain: 'Sortie & Sport',
      score: bestWindowScore,
      status: scoreToStatus(bestWindowScore),
      headline:
        bestWindowScore >= 70
          ? 'Créneau très favorable'
          : bestWindowScore >= 45
            ? 'Créneau correct'
            : 'Conditions difficiles',
      bestWindow: outdoorWindowStr,
      advice: bestStart
        ? `${formatTemp(bestStart.temperature, unit, 0)}, vent ${formatWind(bestStart.windSpeed10m, unit)}, pluie ${formatPrecip(bestStart.precipitation, unit)}.`
        : 'Conditions variables sur 24 h.',
      targetTab: 'charts',
    },
    {
      id: 'mobility',
      domain: 'Pluie & Trajets',
      score: mobilityScore,
      status: scoreToStatus(mobilityScore),
      headline:
        maxRain24 >= 3
          ? 'Forte pluie — prudence route'
          : rainHours.length > 0
            ? 'Parapluie / imperméable requis'
            : 'Déplacements sans pluie',
      bestWindow: mobilityWindow,
      advice:
        rainHours.length > 0
          ? `${rainHours.length} h humides sur 24 h (pic ${formatPrecip(maxRain24, unit)}/h, rafales ${formatWind(maxGust24, unit)}).`
          : `Routes sèches prévues, rafales max ${formatWind(maxGust24, unit)}.`,
      targetDetail: 'nowcast15',
    },
    {
      id: 'uv',
      domain: 'Soleil & UV',
      score: uvScore,
      status: scoreToStatus(uvScore),
      headline: uvHeadline,
      bestWindow: peakUv >= 1 && peakUvTime ? `Pic UV ${peakUv.toFixed(1)} vers ${formatHourFr(peakUvTime)}` : 'UV faible toute la journée',
      advice:
        peakUv >= 6
          ? 'Évitez l’exposition prolongée au zénith et appliquez un écran SPF 30+.'
          : 'Exposition sans contrainte particulière sur la journée.',
      targetDetail: 'air',
    },
    {
      id: 'air-ventilation',
      domain: 'Air & Aération',
      score: airScore,
      status: scoreToStatus(airScore),
      headline: aqi <= 35 ? 'Air sain — aération idéale' : aqi <= 60 ? 'Qualité d’air moyenne' : 'Air chargé — limiter l’effort',
      bestWindow: bestVentHour ? `Aérer vers ${formatHourFr(bestVentHour.time)}` : 'Aération matin/midi',
      advice: `Indice EAQI ${Math.round(aqi)} · ${aqi <= 40 ? 'Favorable au sport en extérieur et au renouvellement d’air.' : 'Privilégiez une aération brève hors pics.'}`,
      targetDetail: 'air',
    },
    {
      id: 'garden',
      domain: 'Jardin & Sol',
      score: gardenScore,
      status: scoreToStatus(gardenScore),
      headline: frostAlert
        ? 'Risque de gel à anticiper'
        : gardenNeedsWater
          ? 'Arrosage recommandé'
          : 'Bilan hydrique équilibré',
      bestWindow: `Cumul 48 h : ${formatPrecip(rain48, unit)}`,
      advice: frostAlert
        ? `Minimum prévu ${formatTemp(minTemp48, unit, 1)} : rentrez ou voilez les plantes fragiles.`
        : gardenNeedsWater
          ? 'Peu de pluie prévue sous 48 h : arrosez en soirée ou tôt le matin.'
          : 'Les pluies ou l’humidité du sol suffisent pour les 48 prochaines heures.',
      targetDetail: 'soil',
    },
    {
      id: 'reliability',
      domain: 'Fiabilité Prévision',
      score: reliabilityScore,
      status: scoreToStatus(reliabilityScore),
      headline:
        reliabilityScore >= 75
          ? 'Consensus fort entre modèles'
          : reliabilityScore >= 55
            ? 'Fiabilité modérée'
            : 'Scénarios divergents',
      bestWindow: `${consensus.modelsCount} modèles · écart moy. ±${consensus.avgSpreadC.toFixed(1)}°C`,
      advice:
        reliabilityScore >= 75
          ? 'Planification fiable pour vos déplacements et activités.'
          : 'Surveillez l’évolution horaire avant de figer une activité sensible.',
      targetDetail: 'models',
    },
  ];
}
