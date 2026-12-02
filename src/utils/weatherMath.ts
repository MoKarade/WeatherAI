import type {
  CompleteWeatherBundle,
  ModelSeriesPoint,
  UnitSystem,
} from '../types/weather.ts';

export interface WmoInfo {
  label: string;
  shortLabel: string;
  category: 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';
  severity: 'calm' | 'moderate' | 'vigilance';
}

export function getWmoInfo(code: number, isDay = true): WmoInfo {
  switch (code) {
    case 0:
      return {
        label: isDay ? 'Ciel dégagé' : 'Nuit claire',
        shortLabel: isDay ? 'Dégagé' : 'Clair',
        category: 'clear',
        severity: 'calm',
      };
    case 1:
      return {
        label: isDay ? 'Principalement dégagé' : 'Nuit peu nuageuse',
        shortLabel: 'Peu nuageux',
        category: 'partly-cloudy',
        severity: 'calm',
      };
    case 2:
      return {
        label: 'Partiellement nuageux',
        shortLabel: 'Éclaircies',
        category: 'partly-cloudy',
        severity: 'calm',
      };
    case 3:
      return {
        label: 'Couvert',
        shortLabel: 'Couvert',
        category: 'cloudy',
        severity: 'calm',
      };
    case 45:
      return {
        label: 'Brouillard',
        shortLabel: 'Brouillard',
        category: 'fog',
        severity: 'moderate',
      };
    case 48:
      return {
        label: 'Brouillard givrant',
        shortLabel: 'Brouillard givrant',
        category: 'fog',
        severity: 'vigilance',
      };
    case 51:
      return {
        label: 'Bruine légère',
        shortLabel: 'Bruine',
        category: 'drizzle',
        severity: 'calm',
      };
    case 53:
      return {
        label: 'Bruine modérée',
        shortLabel: 'Bruine',
        category: 'drizzle',
        severity: 'moderate',
      };
    case 55:
      return {
        label: 'Bruine dense',
        shortLabel: 'Bruine dense',
        category: 'drizzle',
        severity: 'moderate',
      };
    case 56:
    case 57:
      return {
        label: 'Bruine verglaçante',
        shortLabel: 'Verglas',
        category: 'drizzle',
        severity: 'vigilance',
      };
    case 61:
      return {
        label: 'Pluie faible',
        shortLabel: 'Pluie faible',
        category: 'rain',
        severity: 'calm',
      };
    case 63:
      return {
        label: 'Pluie modérée',
        shortLabel: 'Pluie',
        category: 'rain',
        severity: 'moderate',
      };
    case 65:
      return {
        label: 'Pluie forte',
        shortLabel: 'Pluie forte',
        category: 'rain',
        severity: 'vigilance',
      };
    case 66:
    case 67:
      return {
        label: 'Pluie verglaçante',
        shortLabel: 'Verglas',
        category: 'rain',
        severity: 'vigilance',
      };
    case 71:
      return {
        label: 'Neige faible',
        shortLabel: 'Neige',
        category: 'snow',
        severity: 'moderate',
      };
    case 73:
      return {
        label: 'Neige modérée',
        shortLabel: 'Neige',
        category: 'snow',
        severity: 'moderate',
      };
    case 75:
      return {
        label: 'Chutes de neige fortes',
        shortLabel: 'Forte neige',
        category: 'snow',
        severity: 'vigilance',
      };
    case 77:
      return {
        label: 'Grains de neige',
        shortLabel: 'Grésil',
        category: 'snow',
        severity: 'moderate',
      };
    case 80:
      return {
        label: 'Averses faibles',
        shortLabel: 'Averses',
        category: 'rain',
        severity: 'calm',
      };
    case 81:
      return {
        label: 'Averses modérées',
        shortLabel: 'Averses',
        category: 'rain',
        severity: 'moderate',
      };
    case 82:
      return {
        label: 'Averses violentes',
        shortLabel: 'Averses fortes',
        category: 'rain',
        severity: 'vigilance',
      };
    case 85:
    case 86:
      return {
        label: 'Averses de neige',
        shortLabel: 'Averses neige',
        category: 'snow',
        severity: 'moderate',
      };
    case 95:
      return {
        label: 'Orage',
        shortLabel: 'Orage',
        category: 'storm',
        severity: 'vigilance',
      };
    case 96:
    case 99:
      return {
        label: 'Orage avec grêle',
        shortLabel: 'Orage grêle',
        category: 'storm',
        severity: 'vigilance',
      };
    default:
      return {
        label: 'Conditions variables',
        shortLabel: 'Variable',
        category: 'partly-cloudy',
        severity: 'calm',
      };
  }
}

export function convertTemp(celsius: number, unit: UnitSystem): number {
  return unit === 'imperial' ? (celsius * 9) / 5 + 32 : celsius;
}

export function formatTemp(celsius: number | null | undefined, unit: UnitSystem, decimals = 0): string {
  if (celsius === null || celsius === undefined || Number.isNaN(celsius)) return '—';
  const raw = convertTemp(celsius, unit);
  const rounded = Number(raw.toFixed(decimals));
  const safe = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return `${safe.toFixed(decimals)}°${unit === 'imperial' ? 'F' : 'C'}`;
}

export function formatTempShort(celsius: number | null | undefined, unit: UnitSystem): string {
  if (celsius === null || celsius === undefined || Number.isNaN(celsius)) return '—';
  const rounded = Math.round(convertTemp(celsius, unit));
  const safe = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return `${safe}°`;
}

export function convertWind(kmh: number, unit: UnitSystem): number {
  return unit === 'imperial' ? kmh * 0.621371 : kmh;
}

export function formatWind(kmh: number | null | undefined, unit: UnitSystem): string {
  if (kmh === null || kmh === undefined || Number.isNaN(kmh)) return '—';
  const val = convertWind(kmh, unit);
  return `${Math.round(val)} ${unit === 'imperial' ? 'mph' : 'km/h'}`;
}

export function convertPressure(hpa: number, unit: UnitSystem): number {
  return unit === 'imperial' ? hpa * 0.02953 : hpa;
}

export function formatPressure(hpa: number | null | undefined, unit: UnitSystem): string {
  if (hpa === null || hpa === undefined || Number.isNaN(hpa)) return '—';
  if (unit === 'imperial') {
    return `${convertPressure(hpa, unit).toFixed(2)} inHg`;
  }
  return `${Math.round(hpa)} hPa`;
}

export function convertPrecip(mm: number, unit: UnitSystem): number {
  return unit === 'imperial' ? mm / 25.4 : mm;
}

export function formatPrecip(mm: number | null | undefined, unit: UnitSystem): string {
  if (mm === null || mm === undefined || Number.isNaN(mm)) return '—';
  if (unit === 'imperial') {
    return `${convertPrecip(mm, unit).toFixed(2)} in`;
  }
  return `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
}

export function formatVisibility(meters: number | null | undefined, unit: UnitSystem): string {
  if (meters === null || meters === undefined || Number.isNaN(meters)) return '—';
  if (unit === 'imperial') {
    const miles = meters / 1609.34;
    return `${miles >= 10 ? Math.round(miles) : miles.toFixed(1)} mi`;
  }
  const km = meters / 1000;
  return `${km >= 10 ? Math.round(km) : km.toFixed(1)} km`;
}

export function degreesToCompassFr(degrees: number | null | undefined): string {
  if (degrees === null || degrees === undefined || Number.isNaN(degrees)) return '—';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  const normalized = ((degrees % 360) + 360) % 360;
  const idx = Math.round(normalized / 22.5) % 16;
  return dirs[idx];
}

export interface BeaufortInfo {
  level: number;
  label: string;
}

export function getBeaufortScale(kmh: number): BeaufortInfo {
  if (kmh < 1) return { level: 0, label: 'Calme' };
  if (kmh < 6) return { level: 1, label: 'Très légère brise' };
  if (kmh < 12) return { level: 2, label: 'Légère brise' };
  if (kmh < 20) return { level: 3, label: 'Petite brise' };
  if (kmh < 29) return { level: 4, label: 'Jolie brise' };
  if (kmh < 39) return { level: 5, label: 'Bonne brise' };
  if (kmh < 50) return { level: 6, label: 'Vent frais' };
  if (kmh < 62) return { level: 7, label: 'Grand frais' };
  if (kmh < 75) return { level: 8, label: 'Coup de vent' };
  if (kmh < 89) return { level: 9, label: 'Fort coup de vent' };
  if (kmh < 103) return { level: 10, label: 'Tempête' };
  if (kmh < 118) return { level: 11, label: 'Violente tempête' };
  return { level: 12, label: 'Ouragan' };
}

export interface QualityClassification {
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'orange' | 'rose';
  advice: string;
}

export function getEuropeanAqiInfo(aqi: number | null | undefined): QualityClassification {
  if (aqi === null || aqi === undefined) {
    return { label: 'Indisponible', tone: 'sky', advice: 'Donnée non mesurée à cet instant.' };
  }
  if (aqi <= 20) return { label: 'Très bonne', tone: 'emerald', advice: 'Conditions idéales pour toutes les activités extérieures.' };
  if (aqi <= 40) return { label: 'Bonne', tone: 'sky', advice: 'Air sain pour la majorité de la population.' };
  if (aqi <= 60) return { label: 'Modérée', tone: 'amber', advice: 'Personnes très sensibles : surveillez les symptômes respiratoires.' };
  if (aqi <= 80) return { label: 'Médiocre', tone: 'orange', advice: 'Réduisez les efforts physiques intenses en extérieur.' };
  if (aqi <= 100) return { label: 'Mauvaise', tone: 'rose', advice: 'Évitez le sport intense dehors, aérez hors heures de pointe.' };
  return { label: 'Très mauvaise', tone: 'rose', advice: 'Limitez fortement les déplacements et activités en extérieur.' };
}

export function getUvInfo(uv: number | null | undefined): QualityClassification {
  if (uv === null || uv === undefined) {
    return { label: 'Indisponible', tone: 'sky', advice: 'Indice UV non disponible.' };
  }
  if (uv < 3) return { label: 'Faible', tone: 'emerald', advice: 'Aucune protection particulière requise.' };
  if (uv < 6) return { label: 'Modéré', tone: 'amber', advice: 'Lunettes de soleil et protection solaire recommandées entre 12h et 16h.' };
  if (uv < 8) return { label: 'Élevé', tone: 'orange', advice: 'Crème SPF 30+, chapeau et ombre conseillés aux heures chaudes.' };
  if (uv < 11) return { label: 'Très élevé', tone: 'rose', advice: 'Protection maximale indispensable, évitez le soleil direct.' };
  return { label: 'Extrême', tone: 'rose', advice: 'Évitez toute exposition directe au soleil.' };
}

export function getPollenLevel(grainsPerM3: number | null | undefined): { label: string; tone: QualityClassification['tone'] } {
  if (grainsPerM3 === null || grainsPerM3 === undefined) return { label: 'N/A', tone: 'sky' };
  if (grainsPerM3 < 1) return { label: 'Nul', tone: 'emerald' };
  if (grainsPerM3 < 15) return { label: 'Faible', tone: 'sky' };
  if (grainsPerM3 < 50) return { label: 'Modéré', tone: 'amber' };
  if (grainsPerM3 < 150) return { label: 'Élevé', tone: 'orange' };
  return { label: 'Très élevé', tone: 'rose' };
}

export function getCapeInfo(cape: number | null | undefined): { label: string; tone: QualityClassification['tone'] } {
  if (cape === null || cape === undefined || cape < 100) return { label: 'Stable', tone: 'emerald' };
  if (cape < 500) return { label: 'Instabilité faible', tone: 'sky' };
  if (cape < 1000) return { label: 'Convection modérée', tone: 'amber' };
  if (cape < 2000) return { label: 'Risque orageux fort', tone: 'orange' };
  return { label: 'Orages violents possibles', tone: 'rose' };
}

export function getDewPointComfort(dewPointC: number): string {
  if (dewPointC < 5) return 'Air très sec';
  if (dewPointC < 10) return 'Air sec et frais';
  if (dewPointC < 16) return 'Confort optimal';
  if (dewPointC < 19) return 'Légèrement humide';
  if (dewPointC < 22) return 'Lourd et moite';
  return 'Très oppressant';
}

export function getPressureTrend(hourlyPressures: number[]): { label: string; deltaHpa: number } {
  if (hourlyPressures.length < 4) return { label: 'Stable', deltaHpa: 0 };
  const delta = hourlyPressures[3] - hourlyPressures[0];
  if (delta >= 1.5) return { label: 'En hausse', deltaHpa: Number(delta.toFixed(1)) };
  if (delta <= -1.5) return { label: 'En baisse', deltaHpa: Number(delta.toFixed(1)) };
  return { label: 'Stable', deltaHpa: Number(delta.toFixed(1)) };
}

export interface MoonPhaseInfo {
  phase: number; // 0..1 (0=new, 0.5=full)
  illumination: number; // 0..100
  ageDays: number; // 0..29.53
  label: string;
}

export function calculateMoonPhase(date: Date): MoonPhaseInfo {
  const synodicMonth = 29.53058867;
  // Known new moon reference: Jan 6, 2000 18:14 UTC
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
  const diffDays = (date.getTime() - knownNewMoon) / 86400000;
  const cycles = diffDays / synodicMonth;
  const phase = ((cycles % 1) + 1) % 1;
  const ageDays = phase * synodicMonth;
  const illumination = Math.round(((1 - Math.cos(phase * 2 * Math.PI)) / 2) * 100);

  let label = 'Nouvelle lune';
  if (phase < 0.03 || phase >= 0.97) label = 'Nouvelle lune';
  else if (phase < 0.22) label = 'Premier croissant';
  else if (phase < 0.28) label = 'Premier quartier';
  else if (phase < 0.47) label = 'Lune gibbeuse croissante';
  else if (phase < 0.53) label = 'Pleine lune';
  else if (phase < 0.72) label = 'Lune gibbeuse décroissante';
  else if (phase < 0.78) label = 'Dernier quartier';
  else label = 'Dernier croissant';

  return {
    phase: Number(phase.toFixed(3)),
    illumination,
    ageDays: Number(ageDays.toFixed(1)),
    label,
  };
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  const totalMins = Math.round(seconds / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${m.toString().padStart(2, '0')}`;
}

export interface ModelConsensus {
  avgSpreadC: number;
  confidencePct: number;
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose';
  modelsCount: number;
}

export function computeModelConsensus(points: ModelSeriesPoint[]): ModelConsensus {
  const sample = points.slice(0, 72);
  let totalSpread = 0;
  let validCount = 0;
  const seenModels = new Set<string>();

  for (const p of sample) {
    const vals: number[] = [];
    if (p.ecmwfTemp !== null) { vals.push(p.ecmwfTemp); seenModels.add('ECMWF'); }
    if (p.gfsTemp !== null) { vals.push(p.gfsTemp); seenModels.add('GFS'); }
    if (p.iconTemp !== null) { vals.push(p.iconTemp); seenModels.add('ICON'); }
    if (p.meteofranceTemp !== null) { vals.push(p.meteofranceTemp); seenModels.add('Météo-France'); }
    if (p.gemTemp !== null) { vals.push(p.gemTemp); seenModels.add('GEM'); }
    if (p.ukmoTemp !== null) { vals.push(p.ukmoTemp); seenModels.add('UKMO'); }
    if (p.jmaTemp !== null && p.jmaTemp !== undefined) { vals.push(p.jmaTemp); seenModels.add('JMA'); }
    if (p.bomTemp !== null && p.bomTemp !== undefined) { vals.push(p.bomTemp); seenModels.add('BOM'); }
    if (p.cmaTemp !== null && p.cmaTemp !== undefined) { vals.push(p.cmaTemp); seenModels.add('CMA'); }
    if (p.metNorwayTemp !== null) { vals.push(p.metNorwayTemp); seenModels.add('MET.no'); }
    if (vals.length >= 2) {
      totalSpread += Math.max(...vals) - Math.min(...vals);
      validCount++;
    }
  }

  if (validCount === 0) {
    return {
      avgSpreadC: 0,
      confidencePct: 75,
      label: 'Modèle unique',
      tone: 'sky',
      modelsCount: seenModels.size,
    };
  }

  const avgSpreadC = Number((totalSpread / validCount).toFixed(1));
  const confidencePct = Math.max(30, Math.min(98, Math.round(98 - avgSpreadC * 9.5)));

  if (avgSpreadC <= 1.4) {
    return { avgSpreadC, confidencePct, label: 'Forte convergence', tone: 'emerald', modelsCount: seenModels.size };
  }
  if (avgSpreadC <= 2.6) {
    return { avgSpreadC, confidencePct, label: 'Bonne fiabilité', tone: 'sky', modelsCount: seenModels.size };
  }
  if (avgSpreadC <= 4.0) {
    return { avgSpreadC, confidencePct, label: 'Incertitude modérée', tone: 'amber', modelsCount: seenModels.size };
  }
  return { avgSpreadC, confidencePct, label: 'Forte divergence', tone: 'rose', modelsCount: seenModels.size };
}

export interface SoundingAnalysis {
  lapseRateCPerKm: number | null;
  hasInversion: boolean;
  jetStreamKmh: number | null;
  stabilityLabel: string;
}

export function analyzeSounding(
  levels: Array<{
    levelHpa: number;
    approxAltMeters: number;
    geopotentialHeight: number | null;
    temperature: number | null;
    windSpeed: number | null;
  }>
): SoundingAnalysis {
  const sorted = [...levels].sort((a, b) => b.levelHpa - a.levelHpa);
  const low = sorted.find((l) => l.levelHpa === 1000 && l.temperature !== null) ?? sorted.find((l) => l.temperature !== null);
  const mid = sorted.find((l) => l.levelHpa === 500 && l.temperature !== null) ?? sorted[sorted.length - 1];

  let lapseRateCPerKm: number | null = null;
  if (low && mid && low.temperature !== null && mid.temperature !== null && low !== mid) {
    const hLow = low.geopotentialHeight ?? low.approxAltMeters;
    const hMid = mid.geopotentialHeight ?? mid.approxAltMeters;
    const dzKm = Math.max(0.5, (hMid - hLow) / 1000);
    lapseRateCPerKm = Number(((low.temperature - mid.temperature) / dzKm).toFixed(2));
  }

  let hasInversion = false;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (a.temperature !== null && b.temperature !== null && a.levelHpa >= 850 && b.temperature > a.temperature + 0.5) {
      hasInversion = true;
      break;
    }
  }

  const upperWinds = sorted
    .filter((l) => l.levelHpa <= 300 && l.windSpeed !== null)
    .map((l) => l.windSpeed as number);
  const jetStreamKmh = upperWinds.length > 0 ? Math.round(Math.max(...upperWinds)) : null;

  let stabilityLabel = 'Gradient thermique standard';
  if (hasInversion) stabilityLabel = 'Inversion thermique en basses couches (risque de brouillard / pollution)';
  else if (lapseRateCPerKm !== null && lapseRateCPerKm >= 7.2) stabilityLabel = 'Atmosphère instable (fort gradient vertical)';
  else if (lapseRateCPerKm !== null && lapseRateCPerKm <= 5.0) stabilityLabel = 'Atmosphère stable';

  return { lapseRateCPerKm, hasInversion, jetStreamKmh, stabilityLabel };
}

export function calculateAuroraChance(latitude: number, kpIndex: number | null): {
  probabilityPct: number;
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose';
} {
  if (kpIndex === null) {
    return { probabilityPct: 0, label: 'Indisponible', tone: 'sky' };
  }
  const absLat = Math.abs(latitude);
  // Rough geomagnetic visibility threshold: Kp 9 reaches ~40°N, Kp 7 ~48°N, Kp 5 ~56°N, Kp 3 ~64°N
  const requiredLat = Math.max(36, 68 - kpIndex * 3.1);
  const margin = absLat - requiredLat;

  if (margin >= 6) return { probabilityPct: 90, label: 'Très probable (ciel dégagé)', tone: 'emerald' };
  if (margin >= 1) return { probabilityPct: 60, label: 'Possible sur l’horizon nord', tone: 'amber' };
  if (margin >= -3) return { probabilityPct: 22, label: 'Faible (photo longue pose)', tone: 'sky' };
  return { probabilityPct: 2, label: 'Très improbable à cette latitude', tone: 'sky' };
}

export interface WeatherAdvisory {
  id: string;
  level: 'info' | 'warning' | 'alert';
  title: string;
  detail: string;
  targetSection: 'overview' | 'sounding' | 'nowcast15' | 'air' | 'solar' | 'soil' | 'marine' | 'space';
}

export function deriveAdvisories(bundle: CompleteWeatherBundle): WeatherAdvisory[] {
  const advisories: WeatherAdvisory[] = [];
  const next24 = bundle.hourly.slice(0, 24);
  if (next24.length === 0) return advisories;

  const maxGust = Math.max(...next24.map((h) => h.windGusts10m));
  if (maxGust >= 70) {
    advisories.push({
      id: 'wind',
      level: maxGust >= 90 ? 'alert' : 'warning',
      title: `Rafales fortes jusqu'à ${Math.round(maxGust)} km/h`,
      detail: 'Vent soutenu prévu dans les 24 prochaines heures. Soyez prudent près des zones boisées et exposées.',
      targetSection: 'sounding',
    });
  }

  const precip24 = next24.reduce((acc, h) => acc + h.precipitation, 0);
  if (precip24 >= 15) {
    advisories.push({
      id: 'rain',
      level: precip24 >= 35 ? 'alert' : 'warning',
      title: `Cumul de pluie notable (${precip24.toFixed(1)} mm / 24h)`,
      detail: 'Précipitations soutenues attendues. Consultez la carte prévisionnelle ou le pas 15 min.',
      targetSection: 'nowcast15',
    });
  }

  const maxCape = Math.max(...next24.map((h) => h.cape));
  if (maxCape >= 1000) {
    advisories.push({
      id: 'storm',
      level: maxCape >= 1800 ? 'alert' : 'warning',
      title: `Risque orageux marqué (CAPE ${Math.round(maxCape)} J/kg)`,
      detail: 'Instabilité convective élevée favorable au développement d’orages locaux.',
      targetSection: 'sounding',
    });
  }

  const maxUv = Math.max(...next24.map((h) => h.uvIndex));
  if (maxUv >= 7) {
    advisories.push({
      id: 'uv',
      level: maxUv >= 9 ? 'alert' : 'warning',
      title: `Indice UV élevé (${maxUv.toFixed(1)})`,
      detail: 'Exposition solaire intense aux heures centrales. Protection SPF et lunettes conseillées.',
      targetSection: 'solar',
    });
  }

  const aqi = bundle.airQuality.current?.europeanAqi;
  if (aqi !== null && aqi !== undefined && aqi >= 61) {
    advisories.push({
      id: 'aqi',
      level: aqi >= 81 ? 'alert' : 'warning',
      title: `Qualité de l'air dégradée (EAQI ${Math.round(aqi)})`,
      detail: 'Concentrations élevées de particules ou d’ozone. Limitez les efforts intenses en plein air.',
      targetSection: 'air',
    });
  }

  const aq = bundle.airQuality.current;
  if (aq) {
    const pollens = [
      { name: 'graminées', val: aq.grassPollen ?? 0 },
      { name: 'bouleau', val: aq.birchPollen ?? 0 },
      { name: 'aulne', val: aq.alderPollen ?? 0 },
      { name: 'ambroisie', val: aq.ragweedPollen ?? 0 },
      { name: 'armoise', val: aq.mugwortPollen ?? 0 },
      { name: 'olivier', val: aq.olivePollen ?? 0 },
    ];
    const peak = pollens.sort((a, b) => b.val - a.val)[0];
    if (peak && peak.val >= 50) {
      advisories.push({
        id: 'pollen',
        level: peak.val >= 150 ? 'alert' : 'info',
        title: `Pic pollinique : ${peak.name} (${Math.round(peak.val)} gr/m³)`,
        detail: 'Taux de pollens élevé détecté pour les personnes allergiques.',
        targetSection: 'air',
      });
    }
  }

  if (bundle.spaceWeather?.available && (bundle.spaceWeather.kpIndex ?? 0) >= 5) {
    advisories.push({
      id: 'space',
      level: (bundle.spaceWeather.kpIndex ?? 0) >= 7 ? 'warning' : 'info',
      title: `Tempête géomagnétique NOAA (Kp ${bundle.spaceWeather.kpIndex?.toFixed(1)})`,
      detail: `Activité aurorale accrue : ${calculateAuroraChance(bundle.location.latitude, bundle.spaceWeather.kpIndex).label}.`,
      targetSection: 'space',
    });
  }

  const minTemp = Math.min(...next24.map((h) => h.temperature));
  const maxTemp = Math.max(...next24.map((h) => h.temperature));
  if (minTemp <= -2) {
    advisories.push({
      id: 'frost',
      level: minTemp <= -8 ? 'alert' : 'info',
      title: `Gel marqué (${minTemp.toFixed(1)} °C min)`,
      detail: 'Températures négatives prévues, risque de chaussées glissantes.',
      targetSection: 'sounding',
    });
  } else if (maxTemp >= 34) {
    advisories.push({
      id: 'heat',
      level: maxTemp >= 38 ? 'alert' : 'warning',
      title: `Forte chaleur (${maxTemp.toFixed(1)} °C max)`,
      detail: 'Hydratez-vous régulièrement et évitez les efforts aux heures les plus chaudes.',
      targetSection: 'sounding',
    });
  }

  return advisories.slice(0, 3);
}

export function buildHourlyCsv(bundle: CompleteWeatherBundle): string {
  const headers = [
    'DateHeure',
    'Temperature_C',
    'Ressenti_C',
    'Humidite_pct',
    'PointRosee_C',
    'Precip_mm',
    'ProbPluie_pct',
    'Neige_cm',
    'Vent10m_kmh',
    'Rafales_kmh',
    'DirectionVent_deg',
    'PressionMSL_hPa',
    'Nuages_pct',
    'Visibilite_m',
    'IndiceUV',
    'RayonnementSolaire_Wm2',
    'CAPE_Jkg',
    'TempSol0cm_C',
    'Temp850hPa_C',
    'Temp500hPa_C',
    'Jet200hPa_kmh',
  ];

  const rows = bundle.hourly.map((h) =>
    [
      h.time,
      h.temperature.toFixed(1),
      h.apparentTemperature.toFixed(1),
      Math.round(h.relativeHumidity),
      h.dewPoint.toFixed(1),
      h.precipitation.toFixed(2),
      Math.round(h.precipitationProbability),
      h.snowfall.toFixed(2),
      h.windSpeed10m.toFixed(1),
      h.windGusts10m.toFixed(1),
      Math.round(h.windDirection10m),
      h.pressureMsl.toFixed(1),
      Math.round(h.cloudCover),
      Math.round(h.visibility),
      h.uvIndex.toFixed(1),
      Math.round(h.shortwaveRadiation),
      Math.round(h.cape),
      h.soilTemp0cm.toFixed(1),
      h.temp850hPa != null ? h.temp850hPa.toFixed(1) : '',
      h.temp500hPa != null ? h.temp500hPa.toFixed(1) : '',
      h.wind200hPa != null ? Math.round(h.wind200hPa) : '',
    ].join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function formatHourFr(isoString: string): string {
  if (!isoString) return '—';
  const match = isoString.match(/T(\d{2}):(\d{2})/);
  if (match) return `${match[1]}h`;
  return isoString;
}

export function formatTimeFr(isoString: string): string {
  if (!isoString) return '—';
  const match = isoString.match(/T(\d{2}):(\d{2})/);
  if (match) return `${match[1]}:${match[2]}`;
  return isoString;
}

export function formatDayNameFr(dateStr: string, index: number): string {
  if (index === 0) return "Aujourd'hui";
  if (index === 1) return 'Demain';
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return dateStr;
  const label = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function buildWeatherContextDigest(bundle: CompleteWeatherBundle, unit: UnitSystem): string {
  const loc = bundle.location;
  const cur = bundle.current;
  const wmo = getWmoInfo(cur.weatherCode, cur.isDay);
  const moon = calculateMoonPhase(new Date(cur.time || Date.now()));
  const consensus = computeModelConsensus(bundle.models.hourly);
  const soundingStats = analyzeSounding(bundle.sounding);
  const aq = bundle.airQuality.current;
  const marine = bundle.marine.current;
  const hydro = bundle.hydrology.daily[0];
  const h0 = bundle.hourly[0];

  const nowcast3h = bundle.minutely15
    .slice(0, 12)
    .map(
      (m) =>
        `${formatTimeFr(m.time)}: ${m.temperature.toFixed(1)}°C, pluie ${m.precipitation.toFixed(2)}mm, vent ${Math.round(m.windSpeed10m)}/${Math.round(m.windGusts10m)}km/h${m.lightningPotential ? `, foudre ${Math.round(m.lightningPotential)}` : ''}`
    )
    .join(' | ');

  const soundingStr = bundle.sounding
    .map(
      (s) =>
        `${s.levelHpa}hPa (~${s.geopotentialHeight ?? s.approxAltMeters}m): T=${s.temperature?.toFixed(1) ?? 'N/A'}°C, HR=${s.relativeHumidity !== null ? Math.round(s.relativeHumidity) : 'N/A'}%, Vent=${s.windSpeed !== null ? Math.round(s.windSpeed) : 'N/A'}km/h ${degreesToCompassFr(s.windDirection)}`
    )
    .join(' | ');

  const ensembleSample = bundle.ensemble.hourly
    .filter((_, i) => i % 12 === 0)
    .slice(0, 8)
    .map(
      (e) =>
        `${e.time.slice(5, 16)}: T P10=${e.tempP10?.toFixed(1) ?? 'N/A'}° / P50=${e.tempP50?.toFixed(1) ?? 'N/A'}° / P90=${e.tempP90?.toFixed(1) ?? 'N/A'}°C, Pluie P90=${e.precipP90?.toFixed(1) ?? 'N/A'}mm`
    )
    .join(' | ');

  const hourly48 = bundle.hourly
    .slice(0, 48)
    .filter((_, i) => i % 3 === 0)
    .map(
      (h) =>
        `${h.time.slice(5, 16)}: ${h.temperature.toFixed(1)}°C (ressenti ${h.apparentTemperature.toFixed(1)}°C), ${getWmoInfo(h.weatherCode, h.isDay).shortLabel}, pluie ${h.precipitation.toFixed(1)}mm (${Math.round(h.precipitationProbability)}%), vent ${Math.round(h.windSpeed10m)}/${Math.round(h.windGusts10m)}km/h ${degreesToCompassFr(h.windDirection10m)}, humidité ${Math.round(h.relativeHumidity)}%, pression ${Math.round(h.pressureMsl)}hPa, UV ${h.uvIndex.toFixed(1)}, CAPE ${Math.round(h.cape)}J/kg`
    )
    .join('\n');

  const daily16 = bundle.daily
    .map(
      (d) =>
        `${d.date}: ${getWmoInfo(d.weatherCode, true).label}, min ${d.temperatureMin.toFixed(1)}°C / max ${d.temperatureMax.toFixed(1)}°C, pluie ${d.precipitationSum.toFixed(1)}mm (prob ${Math.round(d.precipitationProbabilityMax)}%), neige ${d.snowfallSum.toFixed(1)}cm, vent max ${Math.round(d.windSpeedMax)}km/h (rafales ${Math.round(d.windGustsMax)}km/h), UV max ${d.uvIndexMax.toFixed(1)}, lever ${formatTimeFr(d.sunrise)} / coucher ${formatTimeFr(d.sunset)}`
    )
    .join('\n');

  return [
    `LIEU: ${loc.name}${loc.admin1 ? `, ${loc.admin1}` : ''}, ${loc.country} (Lat ${loc.latitude.toFixed(4)}, Lon ${loc.longitude.toFixed(4)}, Altitude ${loc.elevation ?? 0} m, Fuseau ${bundle.timezone}, Unité préférée: ${unit === 'imperial' ? 'Impérial (°F, mph)' : 'Métrique (°C, km/h)'})`,
    `SOURCES ACTIVES (${bundle.activeSources.length}): ${bundle.activeSources.join(', ')} (relevé ${cur.time})`,
    `ACTUEL: ${cur.temperature.toFixed(1)}°C (ressenti ${cur.apparentTemperature.toFixed(1)}°C), ${wmo.label}, Humidité ${Math.round(cur.relativeHumidity)}%, Point de rosée ${h0 ? h0.dewPoint.toFixed(1) : 'N/A'}°C, Pression MSL ${cur.pressureMsl.toFixed(1)} hPa, Nuages ${Math.round(cur.cloudCover)}%, Précipitations ${cur.precipitation.toFixed(1)} mm, Vent ${Math.round(cur.windSpeed10m)} km/h ${degreesToCompassFr(cur.windDirection10m)} (rafales ${Math.round(cur.windGusts10m)} km/h, Beaufort ${getBeaufortScale(cur.windSpeed10m).level})`,
    bundle.metNorway.available
      ? `VALIDATION MET NORWAY (Source indépendante): ${bundle.metNorway.temperature?.toFixed(1) ?? 'N/A'}°C, Humidité ${bundle.metNorway.humidity ?? 'N/A'}%, Pression ${bundle.metNorway.pressureMsl?.toFixed(1) ?? 'N/A'} hPa, Vent ${bundle.metNorway.windSpeedKmh?.toFixed(1) ?? 'N/A'} km/h, Pluie 1h=${bundle.metNorway.next1hPrecip ?? 0}mm / 6h=${bundle.metNorway.next6hPrecip ?? 0}mm`
      : '',
    nowcast3h ? `NOWCAST HAUTE PRÉCISION 15 MIN (3h): ${nowcast3h}` : '',
    soundingStr
      ? `SONDAGE VERTICAL (1000→200 hPa): ${soundingStr} — Gradient ${soundingStats.lapseRateCPerKm ?? 'N/A'} °C/km, Jet Stream ${soundingStats.jetStreamKmh ?? 'N/A'} km/h, ${soundingStats.stabilityLabel}`
      : '',
    h0
      ? `ATMOSPHÈRE & SOL: Visibilité ${(h0.visibility / 1000).toFixed(1)} km, VPD ${(h0.vapourPressureDeficit ?? 0).toFixed(2)} kPa, CAPE ${Math.round(h0.cape ?? 0)} J/kg, LI ${(h0.liftedIndex ?? 0).toFixed(1)}, Isotherme 0°C ${Math.round(h0.freezingLevelHeight ?? 0)} m, Couche limite ${Math.round(h0.boundaryLayerHeight ?? 0)} m, Solaire ${Math.round(h0.shortwaveRadiation ?? 0)} W/m², Sol 0/6/18/54cm=${(h0.soilTemp0cm ?? 0).toFixed(1)}/${(h0.soilTemp6cm ?? 0).toFixed(1)}/${(h0.soilTemp18cm ?? 0).toFixed(1)}/${(h0.soilTemp54cm ?? 0).toFixed(1)}°C, Humidité sol=${(h0.soilMoisture0to1cm ?? 0).toFixed(2)} m³/m³${hydro && hydro.riverDischarge != null ? `, Débit fluvial ${hydro.riverDischarge.toFixed(1)} m³/s` : ''}`
      : '',
    aq
      ? `QUALITÉ DE L'AIR & POLLENS (CAMS): EAQI ${aq.europeanAqi ?? 'N/A'} (${getEuropeanAqiInfo(aq.europeanAqi).label}), US AQI ${aq.usAqi ?? 'N/A'}, PM2.5=${aq.pm25 ?? 'N/A'} µg/m³, PM10=${aq.pm10 ?? 'N/A'} µg/m³, NO2=${aq.nitrogenDioxide ?? 'N/A'}, O3=${aq.ozone ?? 'N/A'}, SO2=${aq.sulphurDioxide ?? 'N/A'}, CO=${aq.carbonMonoxide ?? 'N/A'}, Poussières=${aq.dust ?? 'N/A'}, Pollens (gr/m³): Bouleau=${aq.birchPollen ?? 'N/A'}, Graminées=${aq.grassPollen ?? 'N/A'}, Aulne=${aq.alderPollen ?? 'N/A'}, Armoise=${aq.mugwortPollen ?? 'N/A'}, Olivier=${aq.olivePollen ?? 'N/A'}, Ambroisie=${aq.ragweedPollen ?? 'N/A'}`
      : '',
    marine && bundle.marine.available
      ? `MARINE: Vagues ${marine.waveHeight?.toFixed(2) ?? 'N/A'} m (${marine.wavePeriod?.toFixed(1) ?? 'N/A'} s, ${degreesToCompassFr(marine.waveDirection)}), Houle ${marine.swellWaveHeight?.toFixed(2) ?? 'N/A'} m, Courant ${marine.oceanCurrentVelocity?.toFixed(2) ?? 'N/A'} m/s, Eau ${marine.seaSurfaceTemperature?.toFixed(1) ?? 'N/A'}°C`
      : 'MARINE: Zone continentale',
    bundle.spaceWeather.available
      ? `MÉTÉO SPATIALE (NOAA SWPC): Indice Kp ${bundle.spaceWeather.kpIndex?.toFixed(1) ?? 'N/A'} (${bundle.spaceWeather.kpStatus}), Vent solaire ${bundle.spaceWeather.solarWindSpeedKms ?? 'N/A'} km/s, Bz ${bundle.spaceWeather.bzGsmNt ?? 'N/A'} nT, Aurores ici: ${calculateAuroraChance(loc.latitude, bundle.spaceWeather.kpIndex).label}`
      : '',
    `ASTRONOMIE: Lune ${moon.label} (${moon.illumination}%, âge ${moon.ageDays} j)`,
    `MULTI-MODÈLES (${consensus.modelsCount} sources: ${bundle.models.sourcesActive.join(', ')}): ${consensus.label} (${consensus.confidencePct}%, écart moyen ±${consensus.avgSpreadC}°C sur 72h)`,
    ensembleSample ? `ENSEMBLE PROBABILISTE (${bundle.ensemble.memberCount} membres): ${ensembleSample}` : '',
    `PRÉVISIONS 48H (pas de 3h):\n${hourly48}`,
    `PRÉVISIONS 16 JOURS:\n${daily16}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

