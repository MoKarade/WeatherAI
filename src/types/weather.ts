export type UnitSystem = 'metric' | 'imperial';

export type ActiveTab = 'overview' | 'map' | 'analysis' | 'planet';

export type AnalysisSubTab = 'charts' | 'details';

export type PlanetSubTab = 'global' | 'space' | 'history';

export type DetailSection =
  | 'sounding'
  | 'nowcast15'
  | 'air'
  | 'solar'
  | 'soil'
  | 'marine'
  | 'models'
  | 'space'
  | 'table';

export interface GeoLocation {
  id?: number;
  name: string;
  country: string;
  countryCode?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone?: string;
  population?: number;
  isCurrentPosition?: boolean;
}

export interface CurrentWeather {
  time: string;
  temperature: number;
  apparentTemperature: number;
  relativeHumidity: number;
  isDay: boolean;
  precipitation: number;
  rain: number;
  showers: number;
  snowfall: number;
  weatherCode: number;
  cloudCover: number;
  pressureMsl: number;
  surfacePressure: number;
  windSpeed10m: number;
  windDirection10m: number;
  windGusts10m: number;
}

export interface Minutely15Point {
  time: string;
  temperature: number;
  apparentTemperature: number;
  precipitation: number;
  rain: number;
  snowfall: number;
  weatherCode: number;
  windSpeed10m: number;
  windGusts10m: number;
  windDirection10m: number;
  visibility: number;
  shortwaveRadiation: number;
  lightningPotential: number | null;
  isDay: boolean;
}

export interface PressureLevelPoint {
  levelHpa: number;
  approxAltMeters: number;
  geopotentialHeight: number | null;
  temperature: number | null;
  relativeHumidity: number | null;
  windSpeed: number | null;
  windDirection: number | null;
}

export interface HourlyPoint {
  time: string;
  temperature: number;
  apparentTemperature: number;
  relativeHumidity: number;
  dewPoint: number;
  precipitationProbability: number;
  precipitation: number;
  rain: number;
  showers: number;
  snowfall: number;
  snowDepth: number;
  weatherCode: number;
  pressureMsl: number;
  surfacePressure: number;
  cloudCover: number;
  cloudCoverLow: number;
  cloudCoverMid: number;
  cloudCoverHigh: number;
  visibility: number;
  evapotranspiration: number;
  et0Fao: number;
  vapourPressureDeficit: number;
  windSpeed10m: number;
  windSpeed80m: number;
  windSpeed120m: number;
  windSpeed180m: number;
  windDirection10m: number;
  windDirection80m: number;
  windGusts10m: number;
  soilTemp0cm: number;
  soilTemp6cm: number;
  soilTemp18cm: number;
  soilTemp54cm: number;
  soilMoisture0to1cm: number;
  soilMoisture3to9cm: number;
  soilMoisture9to27cm: number;
  uvIndex: number;
  uvIndexClearSky: number;
  isDay: boolean;
  sunshineDuration: number;
  shortwaveRadiation: number;
  directRadiation: number;
  diffuseRadiation: number;
  directNormalIrradiance: number;
  cape: number;
  liftedIndex: number;
  convectiveInhibition: number;
  freezingLevelHeight: number;
  boundaryLayerHeight: number;
  temp850hPa: number | null;
  temp500hPa: number | null;
  wind200hPa: number | null;
}

export interface DailyPoint {
  date: string;
  weatherCode: number;
  temperatureMax: number;
  temperatureMin: number;
  apparentTemperatureMax: number;
  apparentTemperatureMin: number;
  sunrise: string;
  sunset: string;
  daylightDuration: number;
  sunshineDuration: number;
  uvIndexMax: number;
  uvIndexClearSkyMax: number;
  precipitationSum: number;
  rainSum: number;
  showersSum: number;
  snowfallSum: number;
  precipitationHours: number;
  precipitationProbabilityMax: number;
  windSpeedMax: number;
  windGustsMax: number;
  windDirectionDominant: number;
  shortwaveRadiationSum: number;
  et0FaoSum: number;
}

export interface AirQualityPoint {
  time: string;
  europeanAqi: number | null;
  usAqi: number | null;
  pm10: number | null;
  pm25: number | null;
  carbonMonoxide: number | null;
  nitrogenDioxide: number | null;
  sulphurDioxide: number | null;
  ozone: number | null;
  aerosolOpticalDepth: number | null;
  dust: number | null;
  uvIndex: number | null;
  alderPollen: number | null;
  birchPollen: number | null;
  grassPollen: number | null;
  mugwortPollen: number | null;
  olivePollen: number | null;
  ragweedPollen: number | null;
}

export interface AirQualityData {
  available: boolean;
  current: AirQualityPoint | null;
  hourly: AirQualityPoint[];
}

export interface MarinePoint {
  time: string;
  waveHeight: number | null;
  waveDirection: number | null;
  wavePeriod: number | null;
  windWaveHeight: number | null;
  swellWaveHeight: number | null;
  swellWaveDirection: number | null;
  swellWavePeriod: number | null;
  secondarySwellHeight: number | null;
  oceanCurrentVelocity: number | null;
  oceanCurrentDirection: number | null;
  seaSurfaceTemperature: number | null;
  seaLevelHeightMsl?: number | null;
  wavePeakPeriod?: number | null;
}

export interface MarineData {
  available: boolean;
  current: MarinePoint | null;
  hourly: MarinePoint[];
}

export interface HydrologyPoint {
  date: string;
  riverDischarge: number | null;
  riverDischargeMean: number | null;
  riverDischargeMax: number | null;
}

export interface HydrologyData {
  available: boolean;
  daily: HydrologyPoint[];
}

export interface ModelSeriesPoint {
  time: string;
  ecmwfTemp: number | null;
  gfsTemp: number | null;
  iconTemp: number | null;
  meteofranceTemp: number | null;
  gemTemp: number | null;
  ukmoTemp: number | null;
  metNorwayTemp: number | null;
  jmaTemp?: number | null;
  bomTemp?: number | null;
  cmaTemp?: number | null;
  ecmwfPrecip: number | null;
  gfsPrecip: number | null;
  iconPrecip: number | null;
  meteofrancePrecip: number | null;
  gemPrecip: number | null;
  ukmoPrecip: number | null;
  metNorwayPrecip: number | null;
  jmaPrecip?: number | null;
  bomPrecip?: number | null;
  cmaPrecip?: number | null;
  ecmwfWind: number | null;
  gfsWind: number | null;
  iconWind: number | null;
  meteofranceWind: number | null;
  metNorwayWind: number | null;
  jmaWind?: number | null;
}

export interface ModelComparisonData {
  available: boolean;
  sourcesActive: string[];
  hourly: ModelSeriesPoint[];
}

export interface EnsemblePoint {
  time: string;
  tempP10: number | null;
  tempP50: number | null;
  tempP90: number | null;
  precipP10: number | null;
  precipP50: number | null;
  precipP90: number | null;
}

export interface EnsembleData {
  available: boolean;
  memberCount: number;
  hourly: EnsemblePoint[];
}

export interface MetNorwaySummary {
  available: boolean;
  updatedAt: string | null;
  temperature: number | null;
  humidity: number | null;
  pressureMsl: number | null;
  windSpeedKmh: number | null;
  windDirection: number | null;
  cloudCover: number | null;
  next1hPrecip: number | null;
  next6hPrecip: number | null;
}

export interface SpaceWeatherKpPoint {
  time: string;
  kp: number;
  observed: 'observed' | 'estimated' | 'predicted';
  noaaScale: string | null;
}

export interface SpaceWeatherSolarFlare {
  classType: string;
  beginTime: string;
  peakTime: string;
  endTime: string | null;
  sourceLocation: string | null;
}

export interface SpaceWeatherAlert {
  id: string;
  issueDatetime: string;
  title: string;
  message: string;
  severity: 'info' | 'orange' | 'red';
}

export interface SpaceWeatherDayScale {
  dateStamp: string;
  gScale: string;
  gText: string;
  rMinorProb: number | null;
  rMajorProb: number | null;
  sProb: number | null;
}

export interface NearEarthAsteroid {
  id: string;
  name: string;
  closeApproachUtc: string;
  distanceLd: number;
  distanceKm: number;
  velocityKms: number;
  estimatedDiameterM: number;
  absoluteMagnitudeH: number | null;
  isPotentiallyHazardous: boolean;
  subEarthLat: number;
  subEarthLon: number;
  trajectoryArc: Array<Array<[number, number]>>;
}

export interface AtmosphericFireball {
  id: string;
  dateUtc: string;
  latitude: number;
  longitude: number;
  energyKt: number;
  /** Optional total optical radiated energy (10^10 Joules) reported by NASA CNEOS */
  radiatedEnergyJ?: number | null;
  altitudeKm: number | null;
  velocityKms: number | null;
  /** Optional NASA CNEOS 3D Earth-fixed geocentric velocity vector components (km/s) */
  vx?: number | null;
  vy?: number | null;
  vz?: number | null;
}

export interface IssLiveTelemetry {
  latitude: number;
  longitude: number;
  altitudeKm: number;
  velocityKmh: number;
  visibility: 'daylight' | 'eclipsed';
  footprintKm: number;
  timestampUtc: string;
  groundTrack: Array<Array<[number, number]>>;
}

export interface SpaceCmeEvent {
  id: string;
  timeUtc: string;
  speedKms: number | null;
  earthDirected: boolean;
  arrivalEstimateUtc: string | null;
  summary: string;
}

export interface ActiveMeteorShower {
  id: string;
  name: string;
  peakDateLabel: string;
  zhr: number;
  velocityKms: number;
  radiantLat: number;
  radiantLon: number;
  parentBody: string;
  activeNow: boolean;
}

export interface SpaceWeatherData {
  available: boolean;
  observedAt: string | null;
  kpIndex: number | null;
  kpStatus: string;
  solarWindSpeedKms: number | null;
  solarWindDensity: number | null;
  bzGsmNt: number | null;
  btNt?: number | null;
  f107Flux?: number | null;
  /** Live NOAA GOES >=10 MeV integral solar proton flux (pfu) */
  protonFlux10MeV?: number | null;
  /** Latest NOAA SWPC Solar Sunspot Number (SSN) */
  sunspotNumber?: number | null;
  /** Live NASA JPL CNEOS Sentry Earth-impact monitored NEA count */
  sentryMonitoredCount?: number | null;
  auroraOvalLatitudeDeg?: number | null;
  geomagneticScale: string;
  radioBlackoutScale: string;
  solarRadiationScale: string;
  kpForecast?: SpaceWeatherKpPoint[];
  latestFlares?: SpaceWeatherSolarFlare[];
  dayScales?: SpaceWeatherDayScale[];
  recentAlerts?: SpaceWeatherAlert[];
  nearEarthAsteroids?: NearEarthAsteroid[];
  fireballs?: AtmosphericFireball[];
  iss?: IssLiveTelemetry | null;
  cmeEvents?: SpaceCmeEvent[];
  meteorShowers?: ActiveMeteorShower[];
}

export interface CompleteWeatherBundle {
  location: GeoLocation;
  utcOffsetSeconds: number;
  timezone: string;
  timezoneAbbreviation: string;
  fetchedAt: string;
  source: 'live' | 'fallback';
  activeSources: string[];
  current: CurrentWeather;
  minutely15: Minutely15Point[];
  sounding: PressureLevelPoint[];
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  airQuality: AirQualityData;
  marine: MarineData;
  hydrology: HydrologyData;
  models: ModelComparisonData;
  ensemble: EnsembleData;
  metNorway: MetNorwaySummary;
  spaceWeather: SpaceWeatherData;
}

export interface RegionalForecastGridPoint {
  latitude: number;
  longitude: number;
  temperatures: number[];
  windSpeeds: number[];
  windDirections: number[];
  windGusts: number[];
  precipitations: number[];
  snowfalls: number[];
  pressures: number[];
  cloudCovers: number[];
  uvIndices: number[];
  capes: number[];
  eaqis: Array<number | null>;
}

export interface RegionalForecastGridResponse {
  centerLat: number;
  centerLon: number;
  spanDeg: number;
  gridSize: number;
  rows?: number;
  cols?: number;
  scope?: 'global' | 'regional';
  times: string[];
  bounds: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
  points: RegionalForecastGridPoint[];
}

export type GlobalEventCategory =
  | 'tsunami'
  | 'earthquake'
  | 'volcano'
  | 'tornado'
  | 'cyclone'
  | 'storm'
  | 'flood'
  | 'wildfire'
  | 'heatwave'
  | 'coldwave'
  | 'drought'
  | 'ice'
  | 'dust';

export type GlobalEventSeverity = 'info' | 'orange' | 'red';

export interface GlobalEventTrackPoint {
  lat: number;
  lon: number;
  date: string;
  magnitude?: number;
}

export interface GlobalEventDetails {
  depthKm?: number;
  tsunamiFlag?: boolean;
  feltReports?: number;
  mmi?: number;
  pagerAlert?: string;
  magType?: string;
  place?: string;
  windKts?: number;
  pressureHpa?: number;
  movement?: string;
  urgency?: string;
  certainty?: string;
  areaDesc?: string;
  instruction?: string;
  expiresAt?: string;
  affectedPopulation?: string;
  alertScore?: number;
  sourceAgency?: string;
}

export interface GlobalWeatherEvent {
  id: string;
  title: string;
  category: GlobalEventCategory;
  severity: GlobalEventSeverity;
  source: 'NASA EONET' | 'GDACS ONU' | 'NOAA NHC' | 'USGS' | 'NOAA NWS' | 'Détection Synoptique';
  latitude: number;
  longitude: number;
  date: string;
  description: string;
  country?: string;
  magnitude?: string;
  link?: string;
  track?: GlobalEventTrackPoint[];
  details?: GlobalEventDetails;
}

export interface GlobalStationReading {
  id: string;
  name: string;
  country: string;
  region: string;
  latitude: number;
  longitude: number;
  temperature: number;
  apparentTemperature: number;
  windSpeed: number;
  windGusts: number;
  precipitation24h: number;
  pressureMsl: number;
  cape: number;
  weatherCode: number;
}

export interface GlobalRegionSummary {
  region: string;
  stationCount: number;
  meanTempC: number;
  minTempC: number;
  maxTempC: number;
  maxGustKmh: number;
  maxRain24hMm: number;
}

export interface GlobalAnalysisResponse {
  fetchedAt: string;
  activeSources: string[];
  globalMeanTempC: number;
  northernHemisphereMeanC: number;
  southernHemisphereMeanC: number;
  regions: GlobalRegionSummary[];
  extremes: {
    hottest: GlobalStationReading[];
    coldest: GlobalStationReading[];
    windiest: GlobalStationReading[];
    wettest: GlobalStationReading[];
    mostConvective: GlobalStationReading[];
  };
  events: GlobalWeatherEvent[];
  stations: GlobalStationReading[];
  spaceWeather: SpaceWeatherData;
}

export interface RadarFrame {
  time: number;
  path: string;
  kind: 'past' | 'nowcast' | 'satellite';
}

export interface RadarTimelineData {
  host: string;
  radarFrames: RadarFrame[];
  satelliteFrames: RadarFrame[];
  generated: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  fetchedCities?: string[];
  error?: boolean;
}

export interface ClimateRecordEntry {
  date: string;
  value: number;
  normal?: number | null;
  anomaly?: number | null;
  extra?: string;
}

export interface AnnualClimateSummary {
  year: number;
  meanTempC: number;
  maxTempC: number;
  minTempC: number;
  tempAnomalyC: number;
  precipMm: number;
  precipAnomalyPct: number;
  snowfallCm: number;
  maxGustKmh: number;
  maxWindKmh: number;
  radiationMj: number | null;
  et0Mm: number | null;
  hotDays30: number;
  frostDays0: number;
  rainyDays10mm: number;
  rolling10yTempAnomaly: number | null;
}

export interface RecentDayVsNormal {
  date: string;
  label: string;
  meanTempC: number;
  maxTempC: number;
  minTempC: number;
  normalMeanC: number;
  normalMaxC: number;
  normalMinC: number;
  anomalyC: number;
  recordHighC: number;
  recordLowC: number;
  precipMm: number;
  normalPrecipMm: number;
  maxGustKmh: number;
}

export interface LocationClimateHistory {
  location: GeoLocation;
  fetchedAt: string;
  source: string;
  startYear: number;
  endYear: number;
  totalDaysAnalyzed: number;
  referencePeriod: string;
  baseline1991_2020: {
    meanTempC: number;
    maxTempC: number;
    minTempC: number;
    annualPrecipMm: number;
    annualSnowfallCm: number;
    annualMaxGustKmh: number;
  };
  baseline1961_1990: {
    meanTempC: number;
    annualPrecipMm: number;
  };
  warmingPerDecadeC: number;
  recent5yMeanTempC: number;
  recent5yAnomalyC: number;
  latestDayComparison: {
    date: string;
    meanTempC: number;
    maxTempC: number;
    minTempC: number;
    normalMeanC: number;
    normalMaxC: number;
    normalMinC: number;
    anomalyC: number;
    percentileRank: number;
    sameDayRecordHigh: ClimateRecordEntry;
    sameDayRecordLow: ClimateRecordEntry;
    precipMm: number;
    normalPrecipMm: number;
  };
  annualSeries: AnnualClimateSummary[];
  recentVsNormal: RecentDayVsNormal[];
  records: {
    hottestDays: ClimateRecordEntry[];
    coldestDays: ClimateRecordEntry[];
    wettestDays: ClimateRecordEntry[];
    windiestDays: ClimateRecordEntry[];
    snowiestDays: ClimateRecordEntry[];
    sunniestDays: ClimateRecordEntry[];
    hottestYears: ClimateRecordEntry[];
    coldestYears: ClimateRecordEntry[];
    wettestYears: ClimateRecordEntry[];
    driestYears: ClimateRecordEntry[];
    windiestYears: ClimateRecordEntry[];
  };
}

export interface GlobalClimateYearPoint {
  year: number;
  hadcrut5AnomalyC: number | null;
  hadcrut5LowerC: number | null;
  hadcrut5UpperC: number | null;
  gistempAnomalyC: number | null;
  co2Ppm: number | null;
  rolling10yAnomalyC: number | null;
}

export interface GlobalDecadeSummary {
  decade: string;
  meanAnomalyC: number;
  meanCo2Ppm: number | null;
}

export interface GlobalClimateHistory {
  fetchedAt: string;
  activeSources: string[];
  startYear: number;
  endYear: number;
  baselineLabel: string;
  latestYear: number;
  latestAnomalyC: number;
  latestCo2Ppm: number | null;
  co21959Ppm: number | null;
  warmingSince1850C: number;
  annualSeries: GlobalClimateYearPoint[];
  decades: GlobalDecadeSummary[];
  topWarmestYears: Array<{ year: number; anomalyC: number; source: string }>;
  topColdestYears: Array<{ year: number; anomalyC: number; source: string }>;
}

export interface LiveOceanStation {
  id: string;
  name: string;
  basin: string;
  latitude: number;
  longitude: number;
  currentSpeedMs: number | null;
  currentDirectionDeg: number | null;
  seaSurfaceTempC: number | null;
  waveHeightM: number | null;
  wavePeriodS: number | null;
  waveDirectionDeg: number | null;
  windWaveHeightM: number | null;
  swellHeightM: number | null;
  swellDirectionDeg: number | null;
  secondarySwellHeightM?: number | null;
  seaLevelHeightMslM?: number | null;
}

export interface OceanLiveResponse {
  fetchedAt: string;
  source: string;
  liveCount: number;
  stations: LiveOceanStation[];
}

