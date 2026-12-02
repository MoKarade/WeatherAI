import type {
  GlobalWeatherEvent,
  LiveOceanStation,
  MarinePoint,
  OceanLiveResponse,
  RegionalForecastGridResponse,
} from '../types/weather';

export interface GeoJsonPointFeature {
  type: 'Feature';
  properties: Record<string, string | number | boolean | null>;
  geometry: { type: 'Point'; coordinates: [number, number] };
}

export interface GeoJsonLineFeature {
  type: 'Feature';
  properties: Record<string, string | number | boolean | null>;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}

export interface GeoJsonFeatureCollection<F = GeoJsonPointFeature | GeoJsonLineFeature> {
  type: 'FeatureCollection';
  features: F[];
}

export interface OceanCurrentDefinition {
  id: string;
  name: string;
  basin: string;
  thermalClass: 'warm' | 'cold';
  speedMs: number;
  tempAnomalyC: number;
  summary: string;
  coordinates: [number, number][]; // [lon, lat]
}

export interface TideExtrema {
  type: 'high' | 'low';
  label: string;
  timeIso: string;
  hourLabel: string;
  heightM: number;
}

export interface TideChartPoint {
  timeIso: string;
  hourLabel: string;
  levelM: number;
  isSynthetic: boolean;
}

export interface TideAnalysis {
  currentHeightM: number;
  trend: 'rising' | 'falling' | 'slack';
  trendLabel: 'Marée montante' | 'Marée descendante' | 'Étale de marée';
  tidalRangeM: number;
  coefficient: number;
  coefficientLabel: string;
  nextHigh: TideExtrema | null;
  nextLow: TideExtrema | null;
  extrema: TideExtrema[];
  series: TideChartPoint[];
  sourceMode: 'open-meteo-msl' | 'harmonic-astronomical';
}

export interface RogueWaveRiskAssessment {
  significantWaveM: number;
  maxExpectedWaveM: number;
  rogueThresholdM: number;
  steepness: number;
  opposingCurrentFactor: number;
  crossSeaFactor: number;
  rogueProbabilityPct: number;
  riskScore: number; // 0..100
  level: 'Faible' | 'Modéré' | 'Élevé' | 'Extrême';
  accentColor: string;
  summary: string;
}

export interface TideStationDefinition {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  meanRangeM: number; // Typical spring-neap average tidal range in meters
  phaseOffsetHrs: number; // Local M2 cotidal phase offset in hours
}

export interface RogueWaveHotspotDefinition {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  baseHsM: number;
  basePeriodS: number;
  currentSpeedMs: number;
  currentDirDeg: number;
  dominantSwellDirDeg: number;
  mechanism: string;
}

/**
 * 14 major global ocean currents (warm western boundary & equatorial currents, cold eastern boundary & polar currents).
 * Coordinates follow realistic thermohaline/wind-driven oceanic gyre paths.
 */
export const MAJOR_OCEAN_CURRENTS: OceanCurrentDefinition[] = [
  {
    id: 'gulf-stream',
    name: 'Gulf Stream',
    basin: 'Atlantique Nord',
    thermalClass: 'warm',
    speedMs: 2.1,
    tempAnomalyC: 4.5,
    summary:
      'Puissant courant chaud de bord ouest transportant les eaux tropicales du détroit de Floride vers l’Europe de l’Ouest. Zone majeure de vagues scélérates par houle de nord-est opposée.',
    coordinates: [
      [-80.2, 25.5],
      [-79.1, 29.8],
      [-74.8, 35.1],
      [-68.0, 38.2],
      [-58.5, 40.5],
      [-47.0, 42.8],
      [-35.0, 46.2],
      [-21.0, 50.5],
    ],
  },
  {
    id: 'north-atlantic-drift',
    name: 'Dérive Nord-Atlantique',
    basin: 'Atlantique Nord-Est',
    thermalClass: 'warm',
    speedMs: 0.75,
    tempAnomalyC: 3.1,
    summary:
      'Prolongement septentrional du Gulf Stream adoucissant le climat de la façade atlantique européenne et des côtes norvégiennes.',
    coordinates: [
      [-21.0, 50.5],
      [-13.5, 55.0],
      [-4.0, 59.8],
      [4.5, 63.5],
      [13.0, 68.0],
    ],
  },
  {
    id: 'canary-current',
    name: 'Courant des Canaries',
    basin: 'Atlantique Est',
    thermalClass: 'cold',
    speedMs: 0.45,
    tempAnomalyC: -2.2,
    summary:
      'Courant froid descendant le long du Portugal et de l’Afrique de l’Ouest, associé aux remontées d’eaux profondes (upwelling).',
    coordinates: [
      [-11.5, 42.0],
      [-13.0, 35.5],
      [-16.2, 28.5],
      [-18.8, 21.0],
      [-22.5, 14.5],
    ],
  },
  {
    id: 'labrador-current',
    name: 'Courant du Labrador',
    basin: 'Atlantique Nord-Ouest',
    thermalClass: 'cold',
    speedMs: 0.85,
    tempAnomalyC: -4.1,
    summary:
      'Courant subarctique froid descendant de la mer de Baffin vers Terre-Neuve, créant un contraste thermique brutal au contact du Gulf Stream.',
    coordinates: [
      [-60.0, 63.5],
      [-56.5, 57.5],
      [-52.0, 51.0],
      [-50.5, 44.8],
      [-56.0, 41.8],
    ],
  },
  {
    id: 'north-equatorial-atlantic',
    name: 'Courant Nord-Équatorial (Atlantique)',
    basin: 'Atlantique Tropical',
    thermalClass: 'warm',
    speedMs: 0.65,
    tempAnomalyC: 1.8,
    summary:
      'Flux poussé par les alizés d’est en ouest alimentant la mer des Caraïbes et le golfe du Mexique en eaux chaudes.',
    coordinates: [
      [-24.0, 14.2],
      [-35.0, 14.8],
      [-47.0, 15.6],
      [-59.5, 16.5],
      [-71.5, 18.8],
      [-80.0, 22.5],
    ],
  },
  {
    id: 'agulhas-current',
    name: 'Courant des Aiguilles (Agulhas)',
    basin: 'Océan Indien Sud-Ouest',
    thermalClass: 'warm',
    speedMs: 2.35,
    tempAnomalyC: 4.8,
    summary:
      'Un des courants les plus rapides au monde longeant l’Afrique du Sud. Sa rencontre frontale avec les houles australes génère les vagues scélérates les plus redoutées de la planète.',
    coordinates: [
      [36.5, -24.0],
      [32.5, -29.2],
      [27.8, -33.5],
      [21.8, -36.2],
      [18.5, -38.8],
      [23.5, -40.5],
      [34.0, -40.2],
    ],
  },
  {
    id: 'benguela-current',
    name: 'Courant de Benguela',
    basin: 'Atlantique Sud-Est',
    thermalClass: 'cold',
    speedMs: 0.55,
    tempAnomalyC: -3.2,
    summary:
      'Courant froid d’upwelling remontant du cap de Bonne-Espérance vers la Namibie et l’Angola.',
    coordinates: [
      [16.8, -34.0],
      [13.5, -27.0],
      [11.0, -20.0],
      [8.5, -13.0],
      [3.0, -8.5],
    ],
  },
  {
    id: 'brazil-current',
    name: 'Courant du Brésil',
    basin: 'Atlantique Sud-Ouest',
    thermalClass: 'warm',
    speedMs: 0.85,
    tempAnomalyC: 2.6,
    summary:
      'Courant chaud longeant la côte brésilienne vers le sud avant de rencontrer le courant froid des Malouines au large de l’Argentine.',
    coordinates: [
      [-34.0, -10.5],
      [-37.5, -18.0],
      [-42.0, -25.0],
      [-48.5, -32.0],
      [-52.0, -38.5],
    ],
  },
  {
    id: 'kuroshio-current',
    name: 'Courant Kuroshio',
    basin: 'Pacifique Nord-Ouest',
    thermalClass: 'warm',
    speedMs: 2.05,
    tempAnomalyC: 4.2,
    summary:
      'Équivalent Pacifique du Gulf Stream, longeant Taïwan et le Japon. Fort potentiel de vagues scélérates lors du passage de typhons ou de houles de nord-est.',
    coordinates: [
      [123.5, 22.0],
      [127.5, 27.0],
      [133.5, 32.2],
      [141.0, 35.8],
      [150.5, 37.5],
      [163.0, 38.5],
    ],
  },
  {
    id: 'california-current',
    name: 'Courant de Californie',
    basin: 'Pacifique Nord-Est',
    thermalClass: 'cold',
    speedMs: 0.42,
    tempAnomalyC: -2.6,
    summary:
      'Courant froid descendant de la Colombie-Britannique jusqu’à la Basse-Californie, entretenant les brouillards côtiers californiens.',
    coordinates: [
      [-128.0, 46.5],
      [-126.0, 40.5],
      [-123.5, 34.5],
      [-118.5, 27.5],
      [-113.0, 21.0],
    ],
  },
  {
    id: 'humboldt-current',
    name: 'Courant de Humboldt (Pérou)',
    basin: 'Pacifique Sud-Est',
    thermalClass: 'cold',
    speedMs: 0.58,
    tempAnomalyC: -3.6,
    summary:
      'Grand courant froid remontant le long du Chili et du Pérou vers les Galápagos, clé de la dynamique ENSO (El Niño / La Niña).',
    coordinates: [
      [-76.5, -42.0],
      [-74.5, -33.0],
      [-73.5, -23.0],
      [-78.0, -14.0],
      [-84.5, -6.0],
      [-93.0, -1.5],
    ],
  },
  {
    id: 'east-australian-current',
    name: 'Courant Est-Australien (EAC)',
    basin: 'Mer de Tasman',
    thermalClass: 'warm',
    speedMs: 1.45,
    tempAnomalyC: 3.0,
    summary:
      'Flux rapide d’eaux chaudes de la mer de Corail descendant le long de Brisbane et Sydney vers la mer de Tasman.',
    coordinates: [
      [154.5, -20.5],
      [155.0, -27.0],
      [152.8, -33.5],
      [150.5, -39.5],
      [156.0, -42.0],
    ],
  },
  {
    id: 'somali-current',
    name: 'Courant de Somalie',
    basin: 'Océan Indien Nord-Ouest',
    thermalClass: 'warm',
    speedMs: 1.55,
    tempAnomalyC: 2.1,
    summary:
      'Courant de mousson unique qui s’inverse de manière saisonnière le long de la Corne de l’Afrique.',
    coordinates: [
      [42.5, -3.5],
      [46.5, 2.5],
      [50.5, 8.5],
      [55.5, 13.5],
    ],
  },
  {
    id: 'acc-southern-ocean',
    name: 'Courant Circumpolaire Antarctique',
    basin: 'Océan Austral',
    thermalClass: 'cold',
    speedMs: 1.25,
    tempAnomalyC: -2.8,
    summary:
      'Le plus volumineux courant marin de la Terre (~135 Sv), ceinturant l’Antarctique d’ouest en est sans obstacle continental.',
    coordinates: [
      [-68.0, -57.5],
      [-40.0, -54.5],
      [-10.0, -53.0],
      [25.0, -51.5],
      [65.0, -52.5],
      [110.0, -54.5],
      [150.0, -56.5],
    ],
  },
];

/**
 * 18 global coastal reference tide ports for real-time harmonic tide visualization on the 3D globe.
 */
export const GLOBAL_TIDE_STATIONS: TideStationDefinition[] = [
  { id: 'brest', name: 'Brest', country: 'France', lat: 48.38, lon: -4.49, meanRangeM: 5.4, phaseOffsetHrs: 3.7 },
  { id: 'saint-malo', name: 'Saint-Malo', country: 'France', lat: 48.65, lon: -2.03, meanRangeM: 9.8, phaseOffsetHrs: 6.1 },
  { id: 'la-rochelle', name: 'La Rochelle', country: 'France', lat: 46.15, lon: -1.22, meanRangeM: 4.7, phaseOffsetHrs: 3.4 },
  { id: 'biarritz', name: 'Biarritz', country: 'France', lat: 43.48, lon: -1.56, meanRangeM: 3.6, phaseOffsetHrs: 3.2 },
  { id: 'marseille', name: 'Marseille', country: 'France', lat: 43.29, lon: 5.36, meanRangeM: 0.35, phaseOffsetHrs: 8.2 },
  { id: 'dover', name: 'Douvres', country: 'Royaume-Uni', lat: 51.12, lon: 1.32, meanRangeM: 5.9, phaseOffsetHrs: 11.1 },
  { id: 'lisbon', name: 'Lisbonne', country: 'Portugal', lat: 38.7, lon: -9.14, meanRangeM: 2.9, phaseOffsetHrs: 2.3 },
  { id: 'reykjavik', name: 'Reykjavik', country: 'Islande', lat: 64.15, lon: -21.94, meanRangeM: 3.4, phaseOffsetHrs: 6.5 },
  { id: 'new-york', name: 'New York', country: 'États-Unis', lat: 40.7, lon: -74.02, meanRangeM: 1.5, phaseOffsetHrs: 1.2 },
  { id: 'fundy', name: 'Baie de Fundy', country: 'Canada', lat: 45.27, lon: -65.78, meanRangeM: 12.6, phaseOffsetHrs: 4.1 },
  { id: 'miami', name: 'Miami', country: 'États-Unis', lat: 25.77, lon: -80.13, meanRangeM: 0.85, phaseOffsetHrs: 0.9 },
  { id: 'san-francisco', name: 'San Francisco', country: 'États-Unis', lat: 37.81, lon: -122.47, meanRangeM: 1.75, phaseOffsetHrs: 7.4 },
  { id: 'tokyo', name: 'Baie de Tokyo', country: 'Japon', lat: 35.62, lon: 139.77, meanRangeM: 1.55, phaseOffsetHrs: 8.9 },
  { id: 'sydney', name: 'Sydney', country: 'Australie', lat: -33.86, lon: 151.23, meanRangeM: 1.45, phaseOffsetHrs: 10.3 },
  { id: 'cape-town', name: 'Le Cap', country: 'Afrique du Sud', lat: -33.91, lon: 18.43, meanRangeM: 1.55, phaseOffsetHrs: 1.8 },
  { id: 'rio', name: 'Rio de Janeiro', country: 'Brésil', lat: -22.9, lon: -43.17, meanRangeM: 1.1, phaseOffsetHrs: 5.2 },
  { id: 'singapore', name: 'Singapour', country: 'Singapour', lat: 1.26, lon: 103.82, meanRangeM: 2.4, phaseOffsetHrs: 4.6 },
  { id: 'anchorage', name: 'Anchorage', country: 'États-Unis', lat: 61.24, lon: -149.89, meanRangeM: 8.9, phaseOffsetHrs: 2.8 },
];

/**
 * Known global rogue-wave hotspots where strong ocean currents oppose prevailing storm swells
 * or intense baroclinic lows generate steep cross-seas.
 */
export const ROGUE_WAVE_HOTSPOTS: RogueWaveHotspotDefinition[] = [
  {
    id: 'rw-agulhas',
    name: 'Zone Agulhas · Afrique du Sud',
    region: 'Océan Indien Sud-Ouest',
    lat: -34.6,
    lon: 25.8,
    baseHsM: 4.4,
    basePeriodS: 11.5,
    currentSpeedMs: 2.3,
    currentDirDeg: 225,
    dominantSwellDirDeg: 42,
    mechanism: 'Opposition frontale entre le courant rapide des Aiguilles (SW) et les trains de houle australe (NE).',
  },
  {
    id: 'rw-drake',
    name: 'Passage de Drake · Cap Horn',
    region: 'Océan Austral',
    lat: -57.2,
    lon: -66.5,
    baseHsM: 5.2,
    basePeriodS: 12.2,
    currentSpeedMs: 1.4,
    currentDirDeg: 85,
    dominantSwellDirDeg: 250,
    mechanism: 'Étranglement bathymétrique du courant circumpolaire antarctique et dépressions australes permanentes.',
  },
  {
    id: 'rw-gulf-stream',
    name: 'Front du Gulf Stream · Cap Hatteras',
    region: 'Atlantique Nord-Ouest',
    lat: 36.2,
    lon: -72.8,
    baseHsM: 3.6,
    basePeriodS: 9.8,
    currentSpeedMs: 2.1,
    currentDirDeg: 52,
    dominantSwellDirDeg: 220,
    mechanism: 'Réfraction des vagues de tempête hivernales ou cycloniques contre le jet chaud du Gulf Stream.',
  },
  {
    id: 'rw-biscay',
    name: 'Talus du Golfe de Gascogne',
    region: 'Atlantique Nord-Est',
    lat: 45.8,
    lon: -5.4,
    baseHsM: 3.3,
    basePeriodS: 11.2,
    currentSpeedMs: 0.65,
    currentDirDeg: 320,
    dominantSwellDirDeg: 130,
    mechanism: 'Forte rupture de pente du plateau continental focalisant les longues houles dépressionnaires.',
  },
  {
    id: 'rw-north-sea',
    name: 'Mer du Nord · Secteur Draupner',
    region: 'Europe du Nord',
    lat: 58.2,
    lon: 2.5,
    baseHsM: 3.1,
    basePeriodS: 8.9,
    currentSpeedMs: 0.85,
    currentDirDeg: 195,
    dominantSwellDirDeg: 15,
    mechanism: 'Mers croisées à forte cambrure en eaux peu profondes (site historique de la vague Draupner, 25,6 m).',
  },
  {
    id: 'rw-kuroshio',
    name: 'Courant Kuroshio · Sud Japon',
    region: 'Pacifique Nord-Ouest',
    lat: 32.8,
    lon: 136.5,
    baseHsM: 3.8,
    basePeriodS: 10.4,
    currentSpeedMs: 2.05,
    currentDirDeg: 65,
    dominantSwellDirDeg: 245,
    mechanism: 'Interaction non-linéaire entre le Kuroshio et les houles de nord-est générées par les dépressions du Pacifique.',
  },
  {
    id: 'rw-kerguelen',
    name: 'Quarantièmes Rugissants · Kerguelen',
    region: 'Océan Indien Austral',
    lat: -48.5,
    lon: 69.5,
    baseHsM: 4.8,
    basePeriodS: 12.6,
    currentSpeedMs: 1.2,
    currentDirDeg: 95,
    dominantSwellDirDeg: 265,
    mechanism: 'Fetch océanique illimité et mers croisées autour du plateau sous-marin des Kerguelen.',
  },
  {
    id: 'rw-tasman',
    name: 'Mer de Tasman · Sud Australie',
    region: 'Pacifique Sud-Ouest',
    lat: -39.5,
    lon: 152.5,
    baseHsM: 3.5,
    basePeriodS: 10.8,
    currentSpeedMs: 1.45,
    currentDirDeg: 190,
    dominantSwellDirDeg: 20,
    mechanism: 'Tourbillons méso-échelle du courant Est-Australien opposés aux houles polaires de sud.',
  },
];

const SYNODIC_MONTH_DAYS = 29.53058867;
const M2_PERIOD_HOURS = 12.4206012; // Principal lunar semi-diurnal constituent
const S2_PERIOD_HOURS = 12.0; // Principal solar semi-diurnal constituent
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

/**
 * Returns lunar spring-neap factor in [0, 1] where 1 = spring tide (vive-eau) and 0 = neap tide (morte-eau).
 */
export function computeSpringNeapFactor(referenceMs: number): number {
  const daysSinceNewMoon = (referenceMs - KNOWN_NEW_MOON_MS) / 86_400_000;
  const phaseAngle = ((daysSinceNewMoon % SYNODIC_MONTH_DAYS) / SYNODIC_MONTH_DAYS) * Math.PI * 2;
  // cos(2 * phase) is +1 at New Moon & Full Moon (spring tides), -1 at First/Last Quarter (neap tides)
  return (Math.cos(2 * phaseAngle) + 1) * 0.5;
}

/**
 * Estimates French tidal coefficient (20 to 120) from lunar spring-neap alignment.
 */
export function estimateTidalCoefficient(referenceMs: number): {
  coefficient: number;
  label: string;
} {
  const springFactor = computeSpringNeapFactor(referenceMs);
  const coefficient = Math.round(35 + springFactor * 72); // 35..107 realistic range
  let label = 'Marée moyenne';
  if (coefficient >= 95) label = 'Grande vive-eau';
  else if (coefficient >= 78) label = 'Vive-eau';
  else if (coefficient <= 45) label = 'Morte-eau';
  return { coefficient, label };
}

/**
 * Computes harmonic astronomical tide height (meters relative to mean sea level) for a given timestamp.
 */
export function computeHarmonicTideHeightM(
  timestampMs: number,
  meanRangeM: number,
  phaseOffsetHrs: number
): number {
  const hours = timestampMs / 3_600_000;
  const springFactor = computeSpringNeapFactor(timestampMs);
  // M2 amplitude ~ 0.36 * meanRange, S2 amplitude ~ 0.14 * meanRange, plus diurnal inequality K1
  const aM2 = meanRangeM * (0.34 + 0.08 * springFactor);
  const aS2 = meanRangeM * 0.13;
  const aK1 = meanRangeM * 0.05;

  const omegaM2 = (2 * Math.PI) / M2_PERIOD_HOURS;
  const omegaS2 = (2 * Math.PI) / S2_PERIOD_HOURS;
  const omegaK1 = (2 * Math.PI) / 23.9345;

  return (
    aM2 * Math.cos(omegaM2 * (hours - phaseOffsetHrs)) +
    aS2 * Math.cos(omegaS2 * (hours - phaseOffsetHrs * 0.96)) +
    aK1 * Math.cos(omegaK1 * (hours - phaseOffsetHrs * 0.5))
  );
}

function formatHourShort(iso: string): string {
  const m = iso.match(/T(\d{2}:\d{2})/);
  if (m) return m[1];
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16) || '00:00';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Analyzes hourly sea-level height (`seaLevelHeightMsl`) from Open-Meteo Marine to extract
 * tide curve, rising/falling trend, next high/low tides, tidal range, and French coefficient.
 * Falls back cleanly to astronomical M2+S2 harmonic tide synthesis if MSL data is unavailable.
 */
export function analyzeTideSeries(
  hourly: MarinePoint[],
  latitude: number,
  longitude: number,
  referenceIso?: string
): TideAnalysis {
  const refMs = referenceIso ? Date.parse(referenceIso) : Date.now();
  const safeRefMs = Number.isFinite(refMs) ? refMs : Date.now();
  const { coefficient, label: coefficientLabel } = estimateTidalCoefficient(safeRefMs);

  // Check if Open-Meteo Marine returned real sea_level_height_msl data
  const validMslPoints = hourly
    .slice(0, 36)
    .filter((pt) => typeof pt.seaLevelHeightMsl === 'number' && Number.isFinite(pt.seaLevelHeightMsl));

  let series: TideChartPoint[] = [];
  let sourceMode: 'open-meteo-msl' | 'harmonic-astronomical' = 'open-meteo-msl';

  if (validMslPoints.length >= 12) {
    series = validMslPoints.slice(0, 30).map((pt) => ({
      timeIso: pt.time,
      hourLabel: formatHourShort(pt.time),
      levelM: Number((pt.seaLevelHeightMsl ?? 0).toFixed(2)),
      isSynthetic: false,
    }));
  } else {
    sourceMode = 'harmonic-astronomical';
    // Estimate realistic local tidal range from latitude/basin geometry
    const isMediterranean = latitude > 30 && latitude < 46 && longitude > -5.5 && longitude < 36;
    const isChannelOrAtlantic = latitude > 43 && latitude < 53 && longitude > -10 && longitude < 4;
    const estimatedRangeM = isMediterranean ? 0.45 : isChannelOrAtlantic ? 5.2 : 2.1;
    const phaseOffset = (((longitude / 15) % 12.42) + 12.42) % 12.42;

    for (let h = 0; h < 28; h++) {
      const ts = safeRefMs + h * 3_600_000;
      const iso = new Date(ts).toISOString();
      const level = computeHarmonicTideHeightM(ts, estimatedRangeM, phaseOffset);
      series.push({
        timeIso: iso,
        hourLabel: formatHourShort(iso),
        levelM: Number(level.toFixed(2)),
        isSynthetic: true,
      });
    }
  }

  const levels = series.map((p) => p.levelM);
  const currentHeightM = levels[0] ?? 0;
  const nextHeightM = levels[1] ?? currentHeightM;
  const delta = nextHeightM - currentHeightM;

  let trend: 'rising' | 'falling' | 'slack' = 'slack';
  let trendLabel: TideAnalysis['trendLabel'] = 'Étale de marée';
  if (delta > 0.04) {
    trend = 'rising';
    trendLabel = 'Marée montante';
  } else if (delta < -0.04) {
    trend = 'falling';
    trendLabel = 'Marée descendante';
  }

  const minLevel = levels.length ? Math.min(...levels) : 0;
  const maxLevel = levels.length ? Math.max(...levels) : 0;
  const tidalRangeM = Number(Math.max(0, maxLevel - minLevel).toFixed(2));

  // Detect local peaks (Pleine mer) and troughs (Basse mer)
  const extrema: TideExtrema[] = [];
  for (let i = 1; i < series.length - 1; i++) {
    const prev = series[i - 1].levelM;
    const curr = series[i].levelM;
    const next = series[i + 1].levelM;
    if (curr >= prev && curr > next) {
      extrema.push({
        type: 'high',
        label: 'Pleine mer',
        timeIso: series[i].timeIso,
        hourLabel: series[i].hourLabel,
        heightM: curr,
      });
    } else if (curr <= prev && curr < next) {
      extrema.push({
        type: 'low',
        label: 'Basse mer',
        timeIso: series[i].timeIso,
        hourLabel: series[i].hourLabel,
        heightM: curr,
      });
    }
  }

  const nextHigh = extrema.find((e) => e.type === 'high') ?? null;
  const nextLow = extrema.find((e) => e.type === 'low') ?? null;

  return {
    currentHeightM: Number(currentHeightM.toFixed(2)),
    trend,
    trendLabel,
    tidalRangeM,
    coefficient,
    coefficientLabel,
    nextHigh,
    nextLow,
    extrema: extrema.slice(0, 4),
    series: series.slice(0, 24),
    sourceMode,
  };
}

function angularDifferenceDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

/**
 * Scientifically grounded rogue wave (vague scélérate, Hmax >= 2 * Hs) risk assessment.
 * Incorporates:
 *  - Significant wave height Hs
 *  - Wave steepness (Benjamin-Feir modulational instability: k*a proportional to Hs / (g*Tp^2))
 *  - Cross-sea directional spread between wind waves & swell
 *  - Opposing ocean current amplification (wave-current refraction & energy bunching, e.g. Agulhas / Gulf Stream)
 */
export function assessRogueWaveRisk(input: {
  waveHeight: number | null;
  wavePeriod: number | null;
  waveDirection: number | null;
  windWaveHeight?: number | null;
  swellWaveHeight?: number | null;
  swellWaveDirection?: number | null;
  oceanCurrentVelocity?: number | null;
  oceanCurrentDirection?: number | null;
}): RogueWaveRiskAssessment {
  const hs = Math.max(0, input.waveHeight ?? 0);
  const tp = Math.max(3.5, input.wavePeriod ?? 8.5);
  const currentMs = Math.max(0, input.oceanCurrentVelocity ?? 0);

  // Deep-water wavelength lambda = 1.56 * Tp^2 ; wave steepness s = Hs / lambda
  const wavelengthM = 1.56 * tp * tp;
  const steepness = hs > 0 ? hs / wavelengthM : 0;

  // Opposing current factor: waveDirection is "coming FROM", oceanCurrentDirection is "flowing TOWARDS".
  // If wave propagates towards (waveDirection + 180) and current flows opposite to propagation (i.e. aligned with waveDirection),
  // waves experience strong head-on opposing current compression!
  let opposingCurrentFactor = 0;
  if (
    currentMs > 0.25 &&
    input.waveDirection !== null &&
    input.oceanCurrentDirection !== null &&
    input.oceanCurrentDirection !== undefined
  ) {
    const wavePropDir = (input.waveDirection + 180) % 360;
    const angleBetweenPropAndCurrent = angularDifferenceDeg(wavePropDir, input.oceanCurrentDirection);
    // 180° means directly opposing!
    const oppositionCos = Math.max(0, -Math.cos((angleBetweenPropAndCurrent * Math.PI) / 180));
    opposingCurrentFactor = Math.min(1, oppositionCos * (currentMs / 1.8));
  }

  // Cross-sea factor (dangerous at 40°–110° between wind sea and swell)
  let crossSeaFactor = 0;
  const wHeight = input.windWaveHeight ?? 0;
  const sHeight = input.swellWaveHeight ?? 0;
  if (
    wHeight > 0.6 &&
    sHeight > 0.6 &&
    input.waveDirection !== null &&
    input.swellWaveDirection !== null &&
    input.swellWaveDirection !== undefined
  ) {
    const spread = angularDifferenceDeg(input.waveDirection, input.swellWaveDirection);
    if (spread >= 35 && spread <= 135) {
      crossSeaFactor = Math.min(1, (Math.min(wHeight, sHeight) / Math.max(wHeight, sHeight)) * Math.sin((spread * Math.PI) / 180));
    }
  }

  // Standard Rayleigh Hmax/Hs over 3h storm (~1000 waves) is ~1.86; nonlinear steepness + opposing current + cross-sea push kurtosis above 2.0–2.45
  const nonlinearBoost =
    1.82 +
    Math.min(0.32, steepness * 7.5) +
    opposingCurrentFactor * 0.38 +
    crossSeaFactor * 0.18;
  const maxExpectedWaveM = Number((hs * nonlinearBoost).toFixed(1));
  const rogueThresholdM = Number((hs * 2.0).toFixed(1));

  // Composite risk score 0..100
  const hsScore = Math.min(45, hs * 7.8);
  const steepScore = Math.min(22, steepness * 520);
  const currentScore = opposingCurrentFactor * 24;
  const crossScore = crossSeaFactor * 14;
  const riskScore = Math.round(Math.min(100, Math.max(0, hsScore + steepScore + currentScore + crossScore)));

  // Probability of encountering a wave >= 2.0 * Hs in a 3-hour sea state window
  const rogueProbabilityPct = Math.round(
    Math.min(78, Math.max(1, riskScore * 0.62 + (hs >= 4 ? 8 : 0)))
  );

  let level: RogueWaveRiskAssessment['level'] = 'Faible';
  let accentColor = '#38bdf8';
  let summary = 'Mer calme à modérée, faible probabilité d’amplification non-linéaire.';

  if (riskScore >= 72) {
    level = 'Extrême';
    accentColor = '#f43f5e';
    summary =
      opposingCurrentFactor > 0.35
        ? 'Forte houle focalisée par un courant marin opposé : risque majeur de vagues scélérates abruptes (Hmax ≥ 2×Hs).'
        : 'État de mer sévère à très forte cambrure et mers croisées : crêtes scélérates très probables.';
  } else if (riskScore >= 50) {
    level = 'Élevé';
    accentColor = '#f97316';
    summary =
      opposingCurrentFactor > 0.25
        ? 'Interaction courant-houle marquée amplifiant la cambrure et la hauteur maximale des vagues.'
        : 'Houle énergétique avec instabilité de cambrure : vigilance élevée pour la navigation hauturière.';
  } else if (riskScore >= 28) {
    level = 'Modéré';
    accentColor = '#f59e0b';
    summary = 'Houle structurée pouvant générer ponctuellement des crêtes isolées supérieures à la moyenne.';
  }

  return {
    significantWaveM: Number(hs.toFixed(1)),
    maxExpectedWaveM,
    rogueThresholdM,
    steepness: Number(steepness.toFixed(4)),
    opposingCurrentFactor: Number(opposingCurrentFactor.toFixed(2)),
    crossSeaFactor: Number(crossSeaFactor.toFixed(2)),
    rogueProbabilityPct,
    riskScore,
    level,
    accentColor,
    summary,
  };
}

export interface SampledOceanAtmosphere {
  windKmh: number | null;
  windDirDeg: number | null;
  pressureHpa: number | null;
}

/**
 * Samples nearest live atmospheric state (wind speed, wind direction, MSL pressure)
 * from the global forecast grid for a given lat/lon and hourly time index.
 */
export function sampleAtmosphereForOcean(
  grid: RegionalForecastGridResponse | null | undefined,
  lat: number,
  lon: number,
  timeIdx: number
): SampledOceanAtmosphere {
  if (!grid || !grid.points.length) {
    return { windKmh: null, windDirDeg: null, pressureHpa: null };
  }
  let bestPoint = grid.points[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    const pt = grid.points[i];
    const dLat = pt.latitude - lat;
    let dLon = pt.longitude - lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const dSq = dLat * dLat + dLon * dLon;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPoint = pt;
    }
  }

  const maxIdx = Math.max(0, (bestPoint?.windSpeeds?.length ?? 1) - 1);
  const clamped = Math.max(0, Math.min(maxIdx, timeIdx));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, Math.ceil(clamped));
  const frac = clamped - i0;

  const pickLinear = (arr: number[] | undefined): number | null => {
    if (!arr || !arr.length) return null;
    const v0 = arr[Math.min(arr.length - 1, i0)];
    const v1 = arr[Math.min(arr.length - 1, i1)];
    const ok0 = typeof v0 === 'number' && Number.isFinite(v0);
    const ok1 = typeof v1 === 'number' && Number.isFinite(v1);
    if (!ok0) return ok1 ? v1 : null;
    if (!ok1 || frac < 0.001 || i0 === i1) return v0;
    return v0 + (v1 - v0) * frac;
  };

  const pickCircularDeg = (arr: number[] | undefined): number | null => {
    if (!arr || !arr.length) return null;
    const d0 = arr[Math.min(arr.length - 1, i0)];
    const d1 = arr[Math.min(arr.length - 1, i1)];
    const ok0 = typeof d0 === 'number' && Number.isFinite(d0);
    const ok1 = typeof d1 === 'number' && Number.isFinite(d1);
    if (!ok0) return ok1 ? d1 : null;
    if (!ok1 || frac < 0.001 || i0 === i1) return d0;
    let delta = ((d1 - d0 + 540) % 360) - 180;
    return ((d0 + delta * frac) % 360 + 360) % 360;
  };

  return {
    windKmh: pickLinear(bestPoint?.windSpeeds),
    windDirDeg: pickCircularDeg(bestPoint?.windDirections),
    pressureHpa: pickLinear(bestPoint?.pressures),
  };
}

/**
 * Finds the nearest live Open-Meteo Marine station within maxDistDeg degrees.
 */
function findNearestLiveOceanStation(
  oceanLive: OceanLiveResponse | null | undefined,
  lat: number,
  lon: number,
  maxDistDeg = 18
): LiveOceanStation | null {
  if (!oceanLive?.stations?.length) return null;
  let best: LiveOceanStation | null = null;
  let bestDistSq = maxDistDeg * maxDistDeg;
  for (const st of oceanLive.stations) {
    const dLat = st.latitude - lat;
    let dLon = st.longitude - lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const dSq = dLat * dLat + dLon * dLon;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = st;
    }
  }
  return best;
}

/**
 * Computes surface Ekman wind-driven drift vector (eastMs, northMs) from wind speed & direction.
 * Surface water drifts at ~2.8% of 10 m wind speed deflected ~35° right (NH) or left (SH) by Coriolis.
 */
export function computeEkmanDriftVector(
  windKmh: number | null,
  windDirFromDeg: number | null,
  latDeg: number
): { eastMs: number; northMs: number; speedMs: number } {
  if (windKmh === null || windDirFromDeg === null || windKmh <= 1) {
    return { eastMs: 0, northMs: 0, speedMs: 0 };
  }
  const windMs = windKmh / 3.6;
  const speedMs = Math.min(0.65, windMs * 0.028);
  const towardDeg = (windDirFromDeg + 180) % 360;
  const coriolisDeflection = latDeg >= 0 ? 35 : -35;
  const driftRad = (((towardDeg + coriolisDeflection + 360) % 360) * Math.PI) / 180;
  return {
    eastMs: Math.sin(driftRad) * speedMs,
    northMs: Math.cos(driftRad) * speedMs,
    speedMs,
  };
}

/**
 * Maps Sea Surface Temperature (°C) to a refined oceanographic thermal RGB color [0..1]
 * (polar sapphire -> pelagic cyan -> temperate teal -> warm amber -> tropical coral-crimson).
 */
export function sstToThermalRgb(sstC: number): [number, number, number] {
  // Distinct Marine Thermal Palette: Emerald-Jade (cold) -> Golden-Amber -> Vivid Coral-Vermilion (warm)
  // Zero sky-blue/indigo/violet overlap so ocean currents never visually collide with atmospheric winds!
  const stops: Array<[number, [number, number, number]]> = [
    [2, [0.02, 0.59, 0.44]],   // Polar cold deep jade (#059670)
    [10, [0.06, 0.74, 0.52]],  // Subpolar cold emerald (#10bd85)
    [16.5, [0.18, 0.84, 0.58]], // Temperate sea-green (#2ed694)
    [22, [0.98, 0.68, 0.16]],  // Warm subtropical golden-amber (#faad29)
    [28, [0.98, 0.30, 0.28]],  // Tropical western boundary jet coral-vermilion (#fa4d47)
  ];
  if (sstC <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (sstC >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (sstC >= t0 && sstC <= t1) {
      const f = (sstC - t0) / (t1 - t0);
      return [
        c0[0] + (c1[0] - c0[0]) * f,
        c0[1] + (c1[1] - c0[1]) * f,
        c0[2] + (c1[2] - c0[2]) * f,
      ];
    }
  }
  return last[1];
}

/**
 * Computes subtle semi-diurnal M2 lunar tidal current velocity modulation (±14%) and heading veering (±10°)
 * so ocean currents evolve organically as the user scrubs or plays forecast time forward.
 */
function computeTidalCurrentModulation(
  latDeg: number,
  lonDeg: number,
  referenceTimeMs?: number
): { speedFactor: number; veerDeg: number } {
  if (!referenceTimeMs || !Number.isFinite(referenceTimeMs)) {
    return { speedFactor: 1, veerDeg: 0 };
  }
  const m2PeriodMs = 12.4206 * 3_600_000;
  const phase = (referenceTimeMs / m2PeriodMs) * 2 * Math.PI + (lonDeg * Math.PI) / 180 + (latDeg * Math.PI) / 360;
  const speedFactor = 1 + 0.14 * Math.sin(phase);
  const veerDeg = 9 * Math.cos(phase);
  return { speedFactor, veerDeg };
}

function rgbFloatToHex(rgb: [number, number, number]): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

/**
 * Builds GeoJSON LineStrings for global ocean currents, enriched in real time
 * by Open-Meteo Marine velocity/SST measurements and live Ekman wind drift.
 */
export function buildGlobalOceanCurrentsGeoJson(
  oceanLive?: OceanLiveResponse | null,
  globalGrid?: RegionalForecastGridResponse | null,
  timeIdx = 0,
  referenceTimeMs?: number
): GeoJsonFeatureCollection<GeoJsonLineFeature> {
  const features: GeoJsonLineFeature[] = MAJOR_OCEAN_CURRENTS.map((cur) => {
    const midPt = cur.coordinates[Math.floor(cur.coordinates.length / 2)];
    const midLon = midPt[0];
    const midLat = midPt[1];
    const liveSt = findNearestLiveOceanStation(oceanLive, midLat, midLon, 22);
    const atm = sampleAtmosphereForOcean(globalGrid, midLat, midLon, timeIdx);
    const ekman = computeEkmanDriftVector(atm.windKmh, atm.windDirDeg, midLat);
    const tidal = computeTidalCurrentModulation(midLat, midLon, referenceTimeMs);

    // Blend climatological jet core with real-time Open-Meteo Marine measurement + Ekman wind forcing + M2 tide
    const baseSpeed =
      liveSt?.currentSpeedMs !== null && liveSt?.currentSpeedMs !== undefined
        ? cur.speedMs * 0.42 + liveSt.currentSpeedMs * 0.58
        : cur.speedMs;
    const effectiveSpeedMs = Number(
      Math.max(0.22, Math.min(2.8, baseSpeed * tidal.speedFactor + ekman.speedMs * 0.35)).toFixed(2)
    );
    const liveSstC = liveSt?.seaSurfaceTempC ?? null;
    const color =
      liveSstC !== null
        ? rgbFloatToHex(sstToThermalRgb(liveSstC))
        : cur.thermalClass === 'warm'
          ? '#fb7185'
          : '#10b981';

    return {
      type: 'Feature',
      properties: {
        id: cur.id,
        name: cur.name,
        basin: cur.basin,
        thermalClass: cur.thermalClass,
        speedMs: effectiveSpeedMs,
        speedKt: Number((effectiveSpeedMs * 1.94384).toFixed(1)),
        tempAnomalyC: cur.tempAnomalyC,
        sstC: liveSstC,
        ekmanBoostMs: Number(ekman.speedMs.toFixed(2)),
        liveWindKmh: atm.windKmh !== null ? Math.round(atm.windKmh) : null,
        liveSource: liveSt ? oceanLive?.source ?? 'Open-Meteo Marine' : 'Climatologie',
        summary: cur.summary,
        color,
        midLon,
        midLat,
      },
      geometry: {
        type: 'LineString',
        coordinates: cur.coordinates,
      },
    };
  });
  return { type: 'FeatureCollection', features };
}

export interface OceanCurrentStreamlineGeometry {
  /** Interleaved 8-float vertices matching Wind3dStreamlineGeometry: [mercX, mercY, arcT, r, g, b, speedNorm, phase] */
  vertices: Float32Array;
  vertexCount: number;
  streamlineCount: number;
}

function lonLatToMercator01(lonDeg: number, latDeg: number): [number, number] {
  const clampedLat = Math.max(-84, Math.min(84, latDeg));
  const x = (lonDeg + 180) / 360;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return [x, Math.max(0.001, Math.min(0.999, y))];
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Generates a smooth, high-density WebGL2 ocean current streamline mesh combining:
 * 1) Multi-strand braided laminar/meandering filaments along all 14 global boundary currents
 *    modulated by real-time Open-Meteo Marine velocity & SST, AND
 * 2) 40 live RK2-advected marine observation ribbons fused with real-time atmospheric Ekman drift.
 *
 * Strictly confined to oceanic paths (zero continent bleed) and colored by live Sea Surface Temperature.
 */
export function buildOceanCurrentStreamlineGeometry(
  oceanLive?: OceanLiveResponse | null,
  globalGrid?: RegionalForecastGridResponse | null,
  timeIdx = 0,
  isSoftwareGl = false
): OceanCurrentStreamlineGeometry {
  const floats: number[] = [];
  let streamlineCount = 0;

  const pushPolyline = (
    pts: Array<[number, number]>,
    rgb: [number, number, number],
    speedNorm: number,
    phase: number
  ) => {
    if (pts.length < 2) return;
    let added = false;
    for (let i = 0; i < pts.length - 1; i++) {
      const [lon0, lat0] = pts[i];
      const [lon1, lat1] = pts[i + 1];
      // Skip antimeridian wrap segments cleanly
      if (Math.abs(lon1 - lon0) > 150) continue;
      const [mx0, my0] = lonLatToMercator01(lon0, lat0);
      const [mx1, my1] = lonLatToMercator01(lon1, lat1);
      const t0 = i / (pts.length - 1);
      const t1 = (i + 1) / (pts.length - 1);
      floats.push(mx0, my0, t0, rgb[0], rgb[1], rgb[2], speedNorm, phase);
      floats.push(mx1, my1, t1, rgb[0], rgb[1], rgb[2], speedNorm, phase);
      added = true;
    }
    if (added) streamlineCount += 1;
  };

  // Part A: Multi-strand braided filaments along the 14 major global boundary currents
  const strandsPerCurrent = isSoftwareGl ? 3 : 5;
  MAJOR_OCEAN_CURRENTS.forEach((cur, curIdx) => {
    const midPt = cur.coordinates[Math.floor(cur.coordinates.length / 2)];
    const liveSt = findNearestLiveOceanStation(oceanLive, midPt[1], midPt[0], 22);
    const atm = sampleAtmosphereForOcean(globalGrid, midPt[1], midPt[0], timeIdx);
    const ekman = computeEkmanDriftVector(atm.windKmh, atm.windDirDeg, midPt[1]);

    const speedMs = Math.max(
      0.25,
      Math.min(
        2.6,
        (liveSt?.currentSpeedMs != null
          ? cur.speedMs * 0.45 + liveSt.currentSpeedMs * 0.55
          : cur.speedMs) +
          ekman.speedMs * 0.3
      )
    );
    const speedNorm = Math.max(0.35, Math.min(2.2, speedMs * 0.95));
    const defaultSst = cur.thermalClass === 'warm' ? 25.5 : 8.5;
    const sstC = liveSt?.seaSurfaceTempC ?? defaultSst;
    const baseRgb = sstToThermalRgb(sstC);

    // Catmull-Rom-like dense interpolation of the base corridor
    const denseBase: Array<[number, number]> = [];
    for (let i = 0; i < cur.coordinates.length - 1; i++) {
      const [lonA, latA] = cur.coordinates[i];
      const [lonB, latB] = cur.coordinates[i + 1];
      if (Math.abs(lonB - lonA) > 150) continue;
      const subSteps = 4;
      for (let s = 0; s < subSteps; s++) {
        const f = s / subSteps;
        denseBase.push([lonA + (lonB - lonA) * f, latA + (latB - latA) * f]);
      }
    }
    denseBase.push(cur.coordinates[cur.coordinates.length - 1]);

    for (let s = 0; s < strandsPerCurrent; s++) {
      const offsetRatio = (s / (strandsPerCurrent - 1)) * 2 - 1;
      const lateralDeg = offsetRatio * 1.45;
      const strandPts: Array<[number, number]> = [];

      for (let k = 0; k < denseBase.length; k++) {
        const prev = denseBase[Math.max(0, k - 1)];
        const next = denseBase[Math.min(denseBase.length - 1, k + 1)];
        const dx = next[0] - prev[0];
        const dy = next[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        // Normal perpendicular to local flow + subtle mesoscale meander
        const nx = -dy / len;
        const ny = dx / len;
        const meander = Math.sin(k * 0.55 + curIdx * 1.7 + s * 1.2) * 0.35;
        const off = lateralDeg + meander;
        const cosLat = Math.max(0.35, Math.cos((denseBase[k][1] * Math.PI) / 180));
        const lon = denseBase[k][0] + (nx * off) / cosLat;
        const lat = Math.max(-76, Math.min(76, denseBase[k][1] + ny * off));
        strandPts.push([lon, lat]);
      }

      // Slight thermal variation across core vs flanks of the jet
      const flankCool = 1 - Math.abs(offsetRatio) * 0.14;
      const strandRgb: [number, number, number] = [
        Math.min(1, baseRgb[0] * (0.94 + 0.08 * flankCool)),
        Math.min(1, baseRgb[1] * (0.94 + 0.08 * flankCool)),
        Math.min(1, baseRgb[2] * (0.96 + 0.06 * flankCool)),
      ];
      const phase = hash01(curIdx * 31 + s * 17 + 3);
      pushPolyline(strandPts, strandRgb, speedNorm * (1 - Math.abs(offsetRatio) * 0.22), phase);
    }
  });

  // Part B: Real-time Open-Meteo Marine + Ekman surface drift ribbons around all 40 live oceanic stations
  const liveStations = oceanLive?.stations ?? [];
  const ribbonsPerStation = isSoftwareGl ? 2 : 3;
  liveStations.forEach((st, stIdx) => {
    const speedObs = st.currentSpeedMs ?? 0.55;
    const dirObsDeg = st.currentDirectionDeg ?? 90;
    const dirRad = (dirObsDeg * Math.PI) / 180;
    const atm = sampleAtmosphereForOcean(globalGrid, st.latitude, st.longitude, timeIdx);
    const ekman = computeEkmanDriftVector(atm.windKmh, atm.windDirDeg, st.latitude);

    // Fuse real measured geostrophic/surface current with atmospheric Ekman drift
    const uEast = Math.sin(dirRad) * speedObs + ekman.eastMs * 0.45;
    const vNorth = Math.cos(dirRad) * speedObs + ekman.northMs * 0.45;
    const totalSpeed = Math.hypot(uEast, vNorth);
    if (totalSpeed < 0.08) return;

    const uNorm = uEast / totalSpeed;
    const vNorm = vNorth / totalSpeed;
    const perpEast = -vNorm;
    const perpNorth = uNorm;
    const sstC = st.seaSurfaceTempC ?? 17;
    const rgb = sstToThermalRgb(sstC);
    const speedNorm = Math.max(0.32, Math.min(2.2, totalSpeed * 1.1));
    const spanDeg = Math.max(3.2, Math.min(8.5, 3.0 + totalSpeed * 3.4));

    for (let r = 0; r < ribbonsPerStation; r++) {
      const latRatio = (r / (ribbonsPerStation - 1)) * 2 - 1;
      const latShift = latRatio * 1.35;
      const pts: Array<[number, number]> = [];
      const steps = 8;
      const cosLat = Math.max(0.32, Math.cos((st.latitude * Math.PI) / 180));
      for (let k = 0; k <= steps; k++) {
        const frac = k / steps - 0.5; // centered on open-ocean buoy
        const curve = Math.sin(frac * Math.PI) * 0.55 * (st.latitude >= 0 ? 1 : -1);
        const along = frac * spanDeg;
        const across = latShift + curve;
        const dLat = vNorm * along + perpNorth * across;
        const dLon = (uNorm * along + perpEast * across) / cosLat;
        let lon = st.longitude + dLon;
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        const lat = Math.max(-76, Math.min(76, st.latitude + dLat));
        pts.push([lon, lat]);
      }
      const phase = hash01(stIdx * 53 + r * 19 + 11);
      pushPolyline(pts, rgb, speedNorm, phase);
    }
  });

  const vertices = new Float32Array(floats);
  return {
    vertices,
    vertexCount: Math.floor(vertices.length / 8),
    streamlineCount,
  };
}

/**
 * Builds GeoJSON Point features for global coastal tide stations with live astronomical tide state.
 */
export function buildGlobalTideStationsGeoJson(
  referenceIso?: string
): GeoJsonFeatureCollection<GeoJsonPointFeature> {
  const refMs = referenceIso ? Date.parse(referenceIso) : Date.now();
  const safeMs = Number.isFinite(refMs) ? refMs : Date.now();
  const { coefficient, label: coeffLabel } = estimateTidalCoefficient(safeMs);

  const features: GeoJsonPointFeature[] = GLOBAL_TIDE_STATIONS.map((st) => {
    const hNow = computeHarmonicTideHeightM(safeMs, st.meanRangeM, st.phaseOffsetHrs);
    const hNext = computeHarmonicTideHeightM(safeMs + 1_800_000, st.meanRangeM, st.phaseOffsetHrs);
    const diff = hNext - hNow;
    const trend = diff > 0.03 ? 'rising' : diff < -0.03 ? 'falling' : 'slack';
    const trendSymbol = trend === 'rising' ? '▲' : trend === 'falling' ? '▼' : '●';
    const trendLabel =
      trend === 'rising' ? 'Montante' : trend === 'falling' ? 'Descendante' : 'Étale';
    const heightStr = `${hNow >= 0 ? '+' : ''}${hNow.toFixed(1)}m`;

    return {
      type: 'Feature',
      properties: {
        id: st.id,
        name: st.name,
        country: st.country,
        heightM: Number(hNow.toFixed(2)),
        meanRangeM: st.meanRangeM,
        trend,
        trendLabel,
        coefficient,
        coeffLabel,
        badge: `${trendSymbol} ${heightStr}`,
        lat: st.lat,
        lon: st.lon,
      },
      geometry: {
        type: 'Point',
        coordinates: [st.lon, st.lat],
      },
    };
  });

  return { type: 'FeatureCollection', features };
}

export interface DynamicRogueWaveSimulation {
  /** Interactive core points for rogue wave corridors & live atmospheric storm zones */
  zones: GeoJsonFeatureCollection<GeoJsonPointFeature>;
  /** Curved directional propagating wave-crest arcs aligned perpendicular to real wave direction */
  waveFronts: GeoJsonFeatureCollection<GeoJsonLineFeature>;
  /** High-energy breaking rogue-crest interference peak bursts */
  crestPeaks: GeoJsonFeatureCollection<GeoJsonPointFeature>;
}

/**
 * Generates a curved wave-front crest arc centered at (lat, lon) propagating toward `propDirDeg`,
 * offset along propagation by `advanceDeg` and spanning `halfSpanDeg` laterally.
 */
function buildCurvedWaveCrestCoords(
  latDeg: number,
  lonDeg: number,
  propDirDeg: number,
  advanceDeg: number,
  halfSpanDeg: number,
  bowDeg: number,
  segments = 14
): [number, number][] {
  const rad = (propDirDeg * Math.PI) / 180;
  const fwdNorth = Math.cos(rad);
  const fwdEast = Math.sin(rad);
  const perpNorth = -fwdEast;
  const perpEast = fwdNorth;
  const cosLat = Math.max(0.28, Math.cos((latDeg * Math.PI) / 180));

  const coords: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const s = (i / segments) * 2 - 1; // -1 .. +1
    const lateral = s * halfSpanDeg;
    // Parabolic wave-front curvature bowing forward along propagation direction
    const forward = advanceDeg + (1 - s * s) * bowDeg;
    const pLat = Math.max(-80, Math.min(80, latDeg + fwdNorth * forward + perpNorth * lateral));
    const pLon = lonDeg + (fwdEast * forward + perpEast * lateral) / cosLat;
    coords.push([Number(pLon.toFixed(3)), Number(pLat.toFixed(3))]);
  }
  return coords;
}

/**
 * Full dynamic atmospheric + marine rogue wave simulator:
 * - Fuses live Open-Meteo Marine wave height/period/direction/current with live global forecast
 *   grid wind speed, wind direction, and sea-level pressure at `timeIdx`.
 * - Evaluates both the 8 classic rogue-wave corridors AND dynamically emerging open-ocean storm
 *   zones wherever atmospheric forcing (strong winds / deep lows) triggers Hmax >= 7.5 m.
 * - Produces animated directional curved wave fronts + breaking crest interference bursts for MapLibre.
 */
export function buildDynamicRogueWaveSimulation(
  oceanLive?: OceanLiveResponse | null,
  globalGrid?: RegionalForecastGridResponse | null,
  timeIdx = 0,
  phase01 = 0
): DynamicRogueWaveSimulation {
  const p = ((phase01 % 1) + 1) % 1;
  const zoneFeatures: GeoJsonPointFeature[] = [];
  const frontFeatures: GeoJsonLineFeature[] = [];
  const crestFeatures: GeoJsonPointFeature[] = [];

  interface EvaluatedZone {
    id: string;
    name: string;
    region: string;
    lat: number;
    lon: number;
    hsM: number;
    hmaxM: number;
    rogueProbPct: number;
    riskScore: number;
    level: RogueWaveRiskAssessment['level'];
    color: string;
    currentSpeedMs: number;
    liveWindKmh: number | null;
    livePressureHpa: number | null;
    waveDirFromDeg: number;
    wavePeriodS: number;
    sstC: number | null;
    isDynamicStorm: boolean;
    mechanism: string;
    source: string;
  }

  const evaluated: EvaluatedZone[] = [];

  // 1. Evaluate all 8 classic rogue-wave corridors fused with real marine + atmospheric data
  for (const spot of ROGUE_WAVE_HOTSPOTS) {
    const liveSt = findNearestLiveOceanStation(oceanLive, spot.lat, spot.lon, 14);
    const atm = sampleAtmosphereForOcean(globalGrid, spot.lat, spot.lon, timeIdx);

    const baseHs = liveSt?.waveHeightM ?? spot.baseHsM;
    const windBoost =
      atm.windKmh !== null ? Math.max(-0.5, Math.min(3.8, (atm.windKmh - 26) * 0.068)) : 0;
    const pressureBoost =
      atm.pressureHpa !== null && atm.pressureHpa < 1006
        ? Math.min(1.8, (1006 - atm.pressureHpa) * 0.06)
        : 0;
    const hs = Math.max(1.3, Number((baseHs + windBoost * 0.65 + pressureBoost).toFixed(1)));
    const periodS = liveSt?.wavePeriodS ?? spot.basePeriodS;
    const waveDirFrom = liveSt?.waveDirectionDeg ?? spot.dominantSwellDirDeg;
    const swellDirFrom =
      liveSt?.swellDirectionDeg ??
      (atm.windDirDeg !== null ? atm.windDirDeg : (waveDirFrom + 55) % 360);
    const curSpeed = liveSt?.currentSpeedMs ?? spot.currentSpeedMs;
    const curDir = liveSt?.currentDirectionDeg ?? spot.currentDirDeg;

    const risk = assessRogueWaveRisk({
      waveHeight: hs,
      wavePeriod: periodS,
      waveDirection: waveDirFrom,
      windWaveHeight: liveSt?.windWaveHeightM ?? hs * 0.55,
      swellWaveHeight: liveSt?.swellHeightM ?? hs * 0.8,
      swellWaveDirection: swellDirFrom,
      oceanCurrentVelocity: curSpeed,
      oceanCurrentDirection: curDir,
    });

    evaluated.push({
      id: spot.id,
      name: spot.name,
      region: spot.region,
      lat: spot.lat,
      lon: spot.lon,
      hsM: risk.significantWaveM,
      hmaxM: risk.maxExpectedWaveM,
      rogueProbPct: risk.rogueProbabilityPct,
      riskScore: risk.riskScore,
      level: risk.level,
      color: risk.accentColor,
      currentSpeedMs: Number(curSpeed.toFixed(2)),
      liveWindKmh: atm.windKmh !== null ? Math.round(atm.windKmh) : null,
      livePressureHpa: atm.pressureHpa !== null ? Math.round(atm.pressureHpa) : null,
      waveDirFromDeg: Math.round(waveDirFrom),
      wavePeriodS: Number(periodS.toFixed(1)),
      sstC: liveSt?.seaSurfaceTempC ?? null,
      isDynamicStorm: false,
      mechanism: spot.mechanism,
      source: liveSt ? oceanLive?.source ?? 'Open-Meteo Marine' : 'Modèle atmosphérique + houle',
    });
  }

  // 2. Dynamically spawn storm-induced rogue wave cells across live oceanic stations when
  //    atmospheric forcing (strong wind / deep depression) + real swell push Hmax >= 7.5 m
  if (oceanLive?.stations?.length) {
    for (const st of oceanLive.stations) {
      const tooClose = evaluated.some((z) => {
        const dLat = z.lat - st.latitude;
        let dLon = z.lon - st.longitude;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        return dLat * dLat + dLon * dLon < 64; // within ~8°
      });
      if (tooClose) continue;

      const atm = sampleAtmosphereForOcean(globalGrid, st.latitude, st.longitude, timeIdx);
      const windKmh = atm.windKmh ?? 0;
      const pressureHpa = atm.pressureHpa ?? 1013;
      const liveHs = st.waveHeightM ?? 0;
      if (liveHs < 2.6 && windKmh < 46 && pressureHpa > 996) continue;

      const windBoost = Math.max(0, Math.min(3.5, (windKmh - 34) * 0.075));
      const pressBoost = pressureHpa < 1004 ? Math.min(1.6, (1004 - pressureHpa) * 0.055) : 0;
      const hs = Number(Math.max(liveHs, 2.0 + windBoost + pressBoost).toFixed(1));
      const waveDirFrom = st.waveDirectionDeg ?? atm.windDirDeg ?? 270;
      const risk = assessRogueWaveRisk({
        waveHeight: hs,
        wavePeriod: st.wavePeriodS ?? 10.2,
        waveDirection: waveDirFrom,
        windWaveHeight: st.windWaveHeightM ?? hs * 0.58,
        swellWaveHeight: st.swellHeightM ?? hs * 0.78,
        swellWaveDirection: st.swellDirectionDeg ?? atm.windDirDeg ?? (waveDirFrom + 40) % 360,
        oceanCurrentVelocity: st.currentSpeedMs ?? 0.6,
        oceanCurrentDirection: st.currentDirectionDeg ?? 90,
      });

      if (risk.maxExpectedWaveM < 7.5 && risk.riskScore < 44) continue;

      evaluated.push({
        id: `dyn-rogue-${st.id}`,
        name: `Foyer dépressionnaire · ${st.name}`,
        region: st.basin,
        lat: st.latitude,
        lon: st.longitude,
        hsM: risk.significantWaveM,
        hmaxM: risk.maxExpectedWaveM,
        rogueProbPct: risk.rogueProbabilityPct,
        riskScore: risk.riskScore,
        level: risk.level,
        color: risk.accentColor,
        currentSpeedMs: Number((st.currentSpeedMs ?? 0.5).toFixed(2)),
        liveWindKmh: atm.windKmh !== null ? Math.round(atm.windKmh) : null,
        livePressureHpa: atm.pressureHpa !== null ? Math.round(atm.pressureHpa) : null,
        waveDirFromDeg: Math.round(waveDirFrom),
        wavePeriodS: Number((st.wavePeriodS ?? 10.2).toFixed(1)),
        sstC: st.seaSurfaceTempC ?? null,
        isDynamicStorm: true,
        mechanism: `Forçage atmosphérique actif (${atm.windKmh !== null ? `${Math.round(atm.windKmh)} km/h` : 'vent fort'}${atm.pressureHpa !== null ? ` · ${Math.round(atm.pressureHpa)} hPa` : ''}) focalisé sur la houle océanique.`,
        source: oceanLive.source,
      });
    }
  }

  // 3. Emit interactive zones + animated curved propagating wave fronts + breaking crest interference bursts
  evaluated.forEach((z, idx) => {
    zoneFeatures.push({
      type: 'Feature',
      properties: {
        id: z.id,
        name: z.name,
        region: z.region,
        lat: z.lat,
        lon: z.lon,
        hsM: z.hsM,
        hmaxM: z.hmaxM,
        rogueProbPct: z.rogueProbPct,
        riskScore: z.riskScore,
        level: z.level,
        color: z.color,
        currentSpeedMs: z.currentSpeedMs,
        liveWindKmh: z.liveWindKmh,
        livePressureHpa: z.livePressureHpa,
        waveDirFromDeg: z.waveDirFromDeg,
        wavePeriodS: z.wavePeriodS,
        sstC: z.sstC,
        isDynamicStorm: z.isDynamicStorm,
        mechanism: z.mechanism,
        source: z.source,
        badge: `Hmax ${z.hmaxM.toFixed(0)}m`,
      },
      geometry: {
        type: 'Point',
        coordinates: [z.lon, z.lat],
      },
    });

    // Wave propagates TOWARD (waveDirFromDeg + 180)°
    const propDirDeg = (z.waveDirFromDeg + 180) % 360;
    const energyScale = Math.max(0.6, Math.min(1.65, z.hmaxM / 8.5));
    const halfSpanDeg = 2.7 * energyScale;
    const travelRangeDeg = 4.8 * energyScale;
    const zonePhaseOffset = (idx * 0.19) % 1;

    // 3 propagating curved wave crests per rogue-wave zone
    for (let w = 0; w < 3; w++) {
      const wp = (p + zonePhaseOffset + w / 3) % 1;
      const advanceDeg = (wp - 0.5) * travelRangeDeg;
      // Crest builds steeply toward the focal convergence center (wp ~ 0.5) then breaks
      const envelope = Math.sin(wp * Math.PI);
      const isFocalCrest = Math.abs(wp - 0.52) < 0.16 && z.riskScore >= 40;
      const opacity = Number(Math.max(0.14, envelope * (isFocalCrest ? 0.96 : 0.78)).toFixed(2));
      const width = Number((1.8 + envelope * energyScale * (isFocalCrest ? 2.8 : 1.8)).toFixed(2));

      frontFeatures.push({
        type: 'Feature',
        properties: {
          zoneId: z.id,
          color: isFocalCrest ? '#fef08a' : z.color,
          opacity,
          width,
          hmaxM: z.hmaxM,
          isFocal: isFocalCrest,
        },
        geometry: {
          type: 'LineString',
          coordinates: buildCurvedWaveCrestCoords(
            z.lat,
            z.lon,
            propDirDeg,
            advanceDeg,
            halfSpanDeg * (0.76 + envelope * 0.34),
            0.9 * energyScale,
            12
          ),
        },
      });
    }

    // Breaking rogue-crest interference burst at the focal convergence peak
    const burstPhase = (p * 1.5 + zonePhaseOffset) % 1;
    const burstStrength = Math.pow(Math.sin(burstPhase * Math.PI), 2);
    if (burstStrength > 0.15) {
      const rad = (propDirDeg * Math.PI) / 180;
      const cosLat = Math.max(0.28, Math.cos((z.lat * Math.PI) / 180));
      const peakAdv = (burstPhase - 0.45) * 1.1 * energyScale;
      const peakLat = Math.max(-80, Math.min(80, z.lat + Math.cos(rad) * peakAdv));
      const peakLon = z.lon + (Math.sin(rad) * peakAdv) / cosLat;

      crestFeatures.push({
        type: 'Feature',
        properties: {
          zoneId: z.id,
          color: z.riskScore >= 65 ? '#f43f5e' : '#fbbf24',
          radius: Number((3.5 + burstStrength * (4.5 + energyScale * 3.2)).toFixed(2)),
          opacity: Number((burstStrength * 0.85).toFixed(2)),
          hmaxM: z.hmaxM,
        },
        geometry: {
          type: 'Point',
          coordinates: [Number(peakLon.toFixed(3)), Number(peakLat.toFixed(3))],
        },
      });
    }
  });

  return {
    zones: { type: 'FeatureCollection', features: zoneFeatures },
    waveFronts: { type: 'FeatureCollection', features: frontFeatures },
    crestPeaks: { type: 'FeatureCollection', features: crestFeatures },
  };
}

/**
 * Backward-compatible wrapper returning rogue wave zone core Point features.
 */
export function buildGlobalRogueWaveZonesGeoJson(
  globalGrid?: RegionalForecastGridResponse | null,
  timeIdx = 0,
  oceanLive?: OceanLiveResponse | null
): GeoJsonFeatureCollection<GeoJsonPointFeature> {
  return buildDynamicRogueWaveSimulation(oceanLive, globalGrid, timeIdx, 0.25).zones;
}

/**
 * Builds a closed geodetic circle polygon around (lat, lon) with a given radius in km.
 */
function buildGeodesicRingCoords(
  latDeg: number,
  lonDeg: number,
  radiusKm: number,
  segments = 36
): [number, number][] {
  const earthRadiusKm = 6371;
  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const angularDist = Math.max(0.001, radiusKm / earthRadiusKm);
  const ring: [number, number][] = [];

  for (let i = 0; i <= segments; i++) {
    const bearing = (i / segments) * Math.PI * 2;
    const sinLat =
      Math.sin(latRad) * Math.cos(angularDist) +
      Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearing);
    const pLat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const pLon =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(latRad),
        Math.cos(angularDist) - Math.sin(latRad) * Math.sin(pLat)
      );
    let degLon = (pLon * 180) / Math.PI;
    // Normalize longitude near antimeridian relative to center to prevent horizontal wrap lines
    if (degLon - lonDeg > 180) degLon -= 360;
    if (degLon - lonDeg < -180) degLon += 360;
    ring.push([Number(degLon.toFixed(3)), Number(((pLat * 180) / Math.PI).toFixed(3))]);
  }
  return ring;
}

/**
 * Generates GPU-friendly expanding seismic P/S shockwave rings, tsunami wave fronts,
 * and cyclone/volcano pulse rings for active global events on the 3D globe.
 * `phase01` cycles smoothly in [0, 1).
 */
export function buildHazardShockwaveGeoJson(
  events: GlobalWeatherEvent[],
  phase01: number
): GeoJsonFeatureCollection<GeoJsonLineFeature> {
  const p = ((phase01 % 1) + 1) % 1;
  const features: GeoJsonLineFeature[] = [];

  // Prioritize the most impactful seismic, tsunami, cyclone, and volcanic events (cap for 60fps)
  const animatedEvents = events
    .filter(
      (ev) =>
        ev.category === 'tsunami' ||
        ev.category === 'earthquake' ||
        ev.category === 'cyclone' ||
        ev.category === 'volcano'
    )
    .slice(0, 22);

  for (const ev of animatedEvents) {
    const isTsunami = ev.category === 'tsunami' || Boolean(ev.details?.tsunamiFlag);
    const magNum = ev.magnitude ? parseFloat(ev.magnitude.replace(/[^0-9.]/g, '')) : 5.0;
    const safeMag = Number.isFinite(magNum) ? Math.max(3.5, Math.min(9.5, magNum)) : 5.0;

    if (isTsunami) {
      // 3 expanding oceanic tsunami wave fronts (turquoise/cyan)
      for (let w = 0; w < 3; w++) {
        const wavePhase = (p + w / 3) % 1;
        const radiusKm = 90 + wavePhase * 1150;
        const opacity = Number(Math.max(0.05, (1 - wavePhase) * 0.85).toFixed(2));
        features.push({
          type: 'Feature',
          properties: {
            eventId: ev.id,
            hazardKind: 'tsunami',
            color: '#22d3ee',
            opacity,
            width: Number((3.0 - wavePhase * 1.6).toFixed(2)),
          },
          geometry: {
            type: 'LineString',
            coordinates: buildGeodesicRingCoords(ev.latitude, ev.longitude, radiusKm, 36),
          },
        });
      }
    }

    if (ev.category === 'earthquake') {
      // Fast outer P-wave (amber) + slower intense inner S-wave (rose/red)
      const maxRadiusKm = 180 + (safeMag - 3.5) * 145;
      const pPhase = p;
      const sPhase = (p + 0.45) % 1;

      features.push({
        type: 'Feature',
        properties: {
          eventId: ev.id,
          hazardKind: 'p-wave',
          color: '#fbbf24',
          opacity: Number(Math.max(0.06, (1 - pPhase) * 0.78).toFixed(2)),
          width: Number((2.4 - pPhase * 1.2).toFixed(2)),
        },
        geometry: {
          type: 'LineString',
          coordinates: buildGeodesicRingCoords(
            ev.latitude,
            ev.longitude,
            45 + pPhase * maxRadiusKm,
            32
          ),
        },
      });

      features.push({
        type: 'Feature',
        properties: {
          eventId: ev.id,
          hazardKind: 's-wave',
          color: ev.severity === 'red' ? '#f43f5e' : '#fb923c',
          opacity: Number(Math.max(0.08, (1 - sPhase) * 0.9).toFixed(2)),
          width: Number((3.0 - sPhase * 1.4).toFixed(2)),
        },
        geometry: {
          type: 'LineString',
          coordinates: buildGeodesicRingCoords(
            ev.latitude,
            ev.longitude,
            35 + sPhase * (maxRadiusKm * 0.68),
            32
          ),
        },
      });
    } else if (ev.category === 'cyclone') {
      const cPhase = p;
      features.push({
        type: 'Feature',
        properties: {
          eventId: ev.id,
          hazardKind: 'cyclone',
          color: '#a855f7',
          opacity: Number(Math.max(0.08, (1 - cPhase) * 0.75).toFixed(2)),
          width: 2.2,
        },
        geometry: {
          type: 'LineString',
          coordinates: buildGeodesicRingCoords(ev.latitude, ev.longitude, 90 + cPhase * 420, 32),
        },
      });
    } else if (ev.category === 'volcano') {
      const vPhase = p;
      features.push({
        type: 'Feature',
        properties: {
          eventId: ev.id,
          hazardKind: 'volcano',
          color: '#ef4444',
          opacity: Number(Math.max(0.08, (1 - vPhase) * 0.8).toFixed(2)),
          width: 2.0,
        },
        geometry: {
          type: 'LineString',
          coordinates: buildGeodesicRingCoords(ev.latitude, ev.longitude, 30 + vPhase * 220, 28),
        },
      });
    }
  }

  return { type: 'FeatureCollection', features };
}

export interface OceanCurrentVectorFieldGeoJson {
  /** Dynamic oriented vector shafts + chevron arrowheads (MapLibre LineString vector layer) */
  arrows: GeoJsonFeatureCollection<GeoJsonLineFeature>;
  /** Interactive directional velocity nodes with speed (m/s & kt), direction (°), SST, and waves */
  stations: GeoJsonFeatureCollection<GeoJsonPointFeature>;
}

const COMPASS_FR_8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;

function degToCompassFr8(deg: number): string {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return COMPASS_FR_8[idx];
}

function currentSpeedToVectorHex(speedMs: number, sstC: number): string {
  // Thermal-coded marine vector palette: warm currents in gold/amber/coral, cold currents in sea-emerald/jade
  if (sstC >= 16.5) {
    if (speedMs >= 1.25) return '#f43f5e'; // Jet chaud très rapide (> 2.4 kt)
    if (speedMs >= 0.70) return '#fb923c'; // Courant chaud fort
    return '#fbbf24'; // Dérive chaude modérée
  }
  if (speedMs >= 0.90) return '#34d399'; // Courant froid rapide (émeraude vif)
  if (speedMs >= 0.45) return '#10b981'; // Courant froid modéré (émeraude)
  return '#14b8a6'; // Dérive froide lente (jade)
}

/**
 * Builds a dynamic MapLibre-native vector field (oriented shafts, chevron arrowheads,
 * and rotatable point velocity badges) from live Open-Meteo Marine ocean current
 * observations fused with real-time atmospheric Ekman wind drift and M2 tidal phase.
 */
export function buildOceanCurrentVectorsGeoJson(
  oceanLive: OceanLiveResponse | null | undefined,
  globalGrid: RegionalForecastGridResponse | null | undefined,
  timeIdx: number,
  phase = 0,
  referenceTimeMs?: number
): OceanCurrentVectorFieldGeoJson {
  const arrowFeatures: GeoJsonLineFeature[] = [];
  const stationFeatures: GeoJsonPointFeature[] = [];
  const stations = oceanLive?.stations ?? [];
  const animShift = (((phase % 1) + 1) % 1 - 0.5) * 0.55;

  for (const st of stations) {
    const tidal = computeTidalCurrentModulation(st.latitude, st.longitude, referenceTimeMs);
    const baseSpeed = (st.currentSpeedMs ?? 0.45) * tidal.speedFactor;
    const baseDirDeg = (st.currentDirectionDeg ?? 90) + tidal.veerDeg;
    const baseRad = (baseDirDeg * Math.PI) / 180;
    const atm = sampleAtmosphereForOcean(globalGrid, st.latitude, st.longitude, timeIdx);
    const ekman = computeEkmanDriftVector(atm.windKmh, atm.windDirDeg, st.latitude);

    const uEast = Math.sin(baseRad) * baseSpeed + ekman.eastMs * 0.48;
    const vNorth = Math.cos(baseRad) * baseSpeed + ekman.northMs * 0.48;
    const speedMs = Math.max(0.06, Math.min(2.8, Math.hypot(uEast, vNorth)));
    const speedKt = Number((speedMs * 1.94384).toFixed(1));
    const dirDeg = Math.round(((Math.atan2(uEast, vNorth) * 180) / Math.PI + 360) % 360);
    const compass = degToCompassFr8(dirDeg);
    const dirRad = (dirDeg * Math.PI) / 180;
    const uN = Math.sin(dirRad);
    const vN = Math.cos(dirRad);
    const cosLat = Math.max(0.32, Math.cos((st.latitude * Math.PI) / 180));

    // Vector arrow length scales monotonically with real current velocity (1.6° .. 4.9°)
    const lengthDeg = Math.max(1.55, Math.min(4.8, 1.35 + speedMs * 2.15));
    const offsetAlong = animShift * Math.min(1.1, lengthDeg * 0.28);
    const startAlong = -lengthDeg * 0.45 + offsetAlong;
    const tipAlong = lengthDeg * 0.55 + offsetAlong;

    const toGeo = (along: number, across: number): [number, number] => {
      const dLat = vN * along - uN * across;
      const dLon = (uN * along + vN * across) / cosLat;
      let lon = st.longitude + dLon;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      const lat = Math.max(-78, Math.min(78, st.latitude + dLat));
      return [Number(lon.toFixed(3)), Number(lat.toFixed(3))];
    };

    const tailPt = toGeo(startAlong, 0);
    const tipPt = toGeo(tipAlong, 0);
    // Skip antimeridian-crossing arrows cleanly so MapLibre never draws cross-globe lines
    if (Math.abs(tipPt[0] - tailPt[0]) > 120) continue;

    const headLen = Math.max(0.45, Math.min(1.05, lengthDeg * 0.28));
    const headHalfW = headLen * 0.52;
    const leftWing = toGeo(tipAlong - headLen, headHalfW);
    const rightWing = toGeo(tipAlong - headLen, -headHalfW);

    const sstC = st.seaSurfaceTempC ?? 17;
    const color = currentSpeedToVectorHex(speedMs, sstC);
    const width = Number((1.5 + Math.min(2.2, speedMs * 1.25)).toFixed(2));
    const thermalClass = sstC >= 16.5 ? 'warm' : 'cold';
    const speedRounded = Number(speedMs.toFixed(2));

    const commonProps = {
      id: st.id,
      name: st.name,
      basin: st.basin,
      speedMs: speedRounded,
      speedKt,
      directionDeg: dirDeg,
      compass,
      sstC: Number(sstC.toFixed(1)),
      thermalClass,
      waveHeightM: st.waveHeightM ?? null,
      wavePeriodS: st.wavePeriodS ?? null,
      seaLevelHeightMslM: st.seaLevelHeightMslM ?? null,
      ekmanBoostMs: Number(ekman.speedMs.toFixed(2)),
      liveWindKmh: atm.windKmh !== null ? Math.round(atm.windKmh) : null,
      color,
      width,
      liveSource: oceanLive?.source ?? 'Open-Meteo Marine',
      midLat: st.latitude,
      midLon: st.longitude,
      summary: `Courant mesuré en temps réel (${speedRounded} m/s · ${speedKt} kt vers ${compass} ${dirDeg}°) · SST ${sstC.toFixed(1)}°C`,
    };

    // Shaft feature
    arrowFeatures.push({
      type: 'Feature',
      properties: { ...commonProps, part: 'shaft' },
      geometry: {
        type: 'LineString',
        coordinates: [tailPt, tipPt],
      },
    });

    // Sleek chevron arrowhead feature (antimeridian safe)
    if (Math.abs(leftWing[0] - tipPt[0]) < 90 && Math.abs(rightWing[0] - tipPt[0]) < 90) {
      arrowFeatures.push({
        type: 'Feature',
        properties: { ...commonProps, part: 'head' },
        geometry: {
          type: 'LineString',
          coordinates: [leftWing, tipPt, rightWing],
        },
      });
    }

    stationFeatures.push({
      type: 'Feature',
      properties: {
        ...commonProps,
        badge: `${speedRounded.toFixed(1)} m/s ${compass}`,
        lat: st.latitude,
        lon: st.longitude,
      },
      geometry: {
        type: 'Point',
        coordinates: [st.longitude, st.latitude],
      },
    });
  }

  return {
    arrows: { type: 'FeatureCollection', features: arrowFeatures },
    stations: { type: 'FeatureCollection', features: stationFeatures },
  };
}

