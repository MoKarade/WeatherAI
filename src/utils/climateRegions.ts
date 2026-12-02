import type { Era5DailyArrays } from './climateHistoryMath.ts';

export interface ClimateTerritoryPoint {
  label: string;
  lat: number;
  lon: number;
}

export interface ClimateTerritory {
  id: string;
  name: string;
  kind: 'continent' | 'country';
  subtitle: string;
  centerLat: number;
  centerLon: number;
  points: ClimateTerritoryPoint[];
}

export const CLIMATE_CONTINENTS: ClimateTerritory[] = [
  {
    id: 'europe',
    name: 'Europe',
    kind: 'continent',
    subtitle: 'Moyenne multi-stations ERA5 (Ouest, Centre, Nord, Sud)',
    centerLat: 48.5,
    centerLon: 11.0,
    points: [
      { label: 'Paris', lat: 48.85, lon: 2.35 },
      { label: 'Berlin', lat: 52.52, lon: 13.4 },
      { label: 'Madrid', lat: 40.42, lon: -3.7 },
      { label: 'Stockholm', lat: 59.33, lon: 18.07 },
      { label: 'Athènes', lat: 37.98, lon: 23.73 },
    ],
  },
  {
    id: 'north-america',
    name: 'Amérique du Nord',
    kind: 'continent',
    subtitle: 'Canada, États-Unis & Mexique (5 pôles climatiques)',
    centerLat: 43.0,
    centerLon: -98.0,
    points: [
      { label: 'Montréal', lat: 45.5, lon: -73.57 },
      { label: 'Chicago', lat: 41.88, lon: -87.63 },
      { label: 'Denver', lat: 39.74, lon: -104.99 },
      { label: 'Edmonton', lat: 53.54, lon: -113.49 },
      { label: 'Mexico', lat: 19.43, lon: -99.13 },
    ],
  },
  {
    id: 'south-america',
    name: 'Amérique du Sud',
    kind: 'continent',
    subtitle: 'Amazonie, Andes, Pampa & Patagonie',
    centerLat: -15.0,
    centerLon: -60.0,
    points: [
      { label: 'Manaus', lat: -3.12, lon: -60.02 },
      { label: 'São Paulo', lat: -23.55, lon: -46.63 },
      { label: 'Buenos Aires', lat: -34.6, lon: -58.38 },
      { label: 'Bogota', lat: 4.71, lon: -74.07 },
      { label: 'Santiago', lat: -33.45, lon: -70.67 },
    ],
  },
  {
    id: 'africa',
    name: 'Afrique',
    kind: 'continent',
    subtitle: 'Maghreb, Sahel, Afrique centrale, Est & Australe',
    centerLat: 3.0,
    centerLon: 18.0,
    points: [
      { label: 'Casablanca', lat: 33.57, lon: -7.59 },
      { label: 'Le Caire', lat: 30.04, lon: 31.24 },
      { label: 'Lagos', lat: 6.52, lon: 3.38 },
      { label: 'Nairobi', lat: -1.29, lon: 36.82 },
      { label: 'Johannesburg', lat: -26.2, lon: 28.05 },
    ],
  },
  {
    id: 'asia',
    name: 'Asie',
    kind: 'continent',
    subtitle: 'Sibérie, Chine, Inde, Japon & Asie centrale',
    centerLat: 35.0,
    centerLon: 95.0,
    points: [
      { label: 'Tokyo', lat: 35.68, lon: 139.69 },
      { label: 'Pékin', lat: 39.9, lon: 116.41 },
      { label: 'New Delhi', lat: 28.61, lon: 77.21 },
      { label: 'Novossibirsk', lat: 55.01, lon: 82.93 },
      { label: 'Bangkok', lat: 13.76, lon: 100.5 },
    ],
  },
  {
    id: 'oceania',
    name: 'Océanie',
    kind: 'continent',
    subtitle: 'Australie (Est, Centre, Ouest) & Nouvelle-Zélande',
    centerLat: -25.0,
    centerLon: 138.0,
    points: [
      { label: 'Sydney', lat: -33.87, lon: 151.21 },
      { label: 'Alice Springs', lat: -23.7, lon: 133.88 },
      { label: 'Perth', lat: -31.95, lon: 115.86 },
      { label: 'Auckland', lat: -36.85, lon: 174.76 },
    ],
  },
  {
    id: 'arctic',
    name: 'Arctique',
    kind: 'continent',
    subtitle: 'Amplification polaire (Svalbard, Groenland, Alaska, Nunavut)',
    centerLat: 73.0,
    centerLon: 0.0,
    points: [
      { label: 'Longyearbyen', lat: 78.22, lon: 15.63 },
      { label: 'Nuuk', lat: 64.18, lon: -51.72 },
      { label: 'Utqiaġvik', lat: 71.29, lon: -156.79 },
      { label: 'Iqaluit', lat: 63.75, lon: -68.52 },
    ],
  },
];

export const CLIMATE_COUNTRIES: ClimateTerritory[] = [
  {
    id: 'france',
    name: 'France',
    kind: 'country',
    subtitle: 'Moyenne nationale (Nord, Ouest, Est, Sud-Ouest, Méditerranée)',
    centerLat: 46.6,
    centerLon: 2.3,
    points: [
      { label: 'Paris', lat: 48.85, lon: 2.35 },
      { label: 'Lyon', lat: 45.76, lon: 4.84 },
      { label: 'Bordeaux', lat: 44.84, lon: -0.58 },
      { label: 'Marseille', lat: 43.3, lon: 5.37 },
    ],
  },
  {
    id: 'canada',
    name: 'Canada',
    kind: 'country',
    subtitle: 'Québec, Ontario, Prairies & Colombie-Britannique',
    centerLat: 53.0,
    centerLon: -96.0,
    points: [
      { label: 'Montréal', lat: 45.5, lon: -73.57 },
      { label: 'Toronto', lat: 43.65, lon: -79.38 },
      { label: 'Winnipeg', lat: 49.9, lon: -97.14 },
      { label: 'Vancouver', lat: 49.28, lon: -123.12 },
    ],
  },
  {
    id: 'quebec',
    name: 'Québec',
    kind: 'country',
    subtitle: 'Vallée du Saint-Laurent, Estrie, Saguenay & Abitibi',
    centerLat: 47.0,
    centerLon: -71.5,
    points: [
      { label: 'Montréal', lat: 45.5, lon: -73.57 },
      { label: 'Québec', lat: 46.81, lon: -71.21 },
      { label: 'Saguenay', lat: 48.43, lon: -71.07 },
      { label: 'Val-d’Or', lat: 48.1, lon: -77.79 },
    ],
  },
  {
    id: 'usa',
    name: 'États-Unis',
    kind: 'country',
    subtitle: 'Côte Est, Midwest, Sud & Côte Ouest',
    centerLat: 39.5,
    centerLon: -98.35,
    points: [
      { label: 'New York', lat: 40.71, lon: -74.01 },
      { label: 'Chicago', lat: 41.88, lon: -87.63 },
      { label: 'Dallas', lat: 32.78, lon: -96.8 },
      { label: 'Los Angeles', lat: 34.05, lon: -118.24 },
    ],
  },
  {
    id: 'belgium',
    name: 'Belgique',
    kind: 'country',
    subtitle: 'Bruxelles, Flandre & Ardennes',
    centerLat: 50.65,
    centerLon: 4.65,
    points: [
      { label: 'Bruxelles', lat: 50.85, lon: 4.35 },
      { label: 'Liège', lat: 50.63, lon: 5.57 },
    ],
  },
  {
    id: 'switzerland',
    name: 'Suisse',
    kind: 'country',
    subtitle: 'Plateau suisse, Arc lémanique & Alpes',
    centerLat: 46.8,
    centerLon: 8.2,
    points: [
      { label: 'Genève', lat: 46.2, lon: 6.14 },
      { label: 'Zurich', lat: 47.37, lon: 8.54 },
      { label: 'Sion', lat: 46.23, lon: 7.36 },
    ],
  },
  {
    id: 'germany',
    name: 'Allemagne',
    kind: 'country',
    subtitle: 'Nord, Centre & Bavière',
    centerLat: 51.1,
    centerLon: 10.4,
    points: [
      { label: 'Hambourg', lat: 53.55, lon: 9.99 },
      { label: 'Berlin', lat: 52.52, lon: 13.4 },
      { label: 'Munich', lat: 48.14, lon: 11.58 },
    ],
  },
  {
    id: 'spain',
    name: 'Espagne',
    kind: 'country',
    subtitle: 'Plateau central, Nord atlantique & Andalousie',
    centerLat: 40.2,
    centerLon: -3.7,
    points: [
      { label: 'Madrid', lat: 40.42, lon: -3.7 },
      { label: 'Barcelone', lat: 41.39, lon: 2.17 },
      { label: 'Séville', lat: 37.39, lon: -5.98 },
    ],
  },
  {
    id: 'italy',
    name: 'Italie',
    kind: 'country',
    subtitle: 'Plaine du Pô, Centre & Sud méditerranéen',
    centerLat: 42.5,
    centerLon: 12.5,
    points: [
      { label: 'Milan', lat: 45.46, lon: 9.19 },
      { label: 'Rome', lat: 41.9, lon: 12.5 },
      { label: 'Palerme', lat: 38.12, lon: 13.36 },
    ],
  },
  {
    id: 'uk',
    name: 'Royaume-Uni',
    kind: 'country',
    subtitle: 'Angleterre, Écosse & Pays de Galles',
    centerLat: 54.0,
    centerLon: -2.0,
    points: [
      { label: 'Londres', lat: 51.51, lon: -0.13 },
      { label: 'Édimbourg', lat: 55.95, lon: -3.19 },
      { label: 'Manchester', lat: 53.48, lon: -2.24 },
    ],
  },
  {
    id: 'japan',
    name: 'Japon',
    kind: 'country',
    subtitle: 'Hokkaido, Honshu & Kyushu',
    centerLat: 36.2,
    centerLon: 138.25,
    points: [
      { label: 'Tokyo', lat: 35.68, lon: 139.69 },
      { label: 'Sapporo', lat: 43.06, lon: 141.35 },
      { label: 'Fukuoka', lat: 33.59, lon: 130.4 },
    ],
  },
  {
    id: 'brazil',
    name: 'Brésil',
    kind: 'country',
    subtitle: 'Amazonie, Nordeste, Centre & Sud',
    centerLat: -14.2,
    centerLon: -51.9,
    points: [
      { label: 'Manaus', lat: -3.12, lon: -60.02 },
      { label: 'Brasília', lat: -15.79, lon: -47.88 },
      { label: 'Rio de Janeiro', lat: -22.91, lon: -43.17 },
    ],
  },
  {
    id: 'australia',
    name: 'Australie',
    kind: 'country',
    subtitle: 'Est, Intérieur aride & Ouest',
    centerLat: -25.3,
    centerLon: 133.8,
    points: [
      { label: 'Sydney', lat: -33.87, lon: 151.21 },
      { label: 'Alice Springs', lat: -23.7, lon: 133.88 },
      { label: 'Perth', lat: -31.95, lon: 115.86 },
    ],
  },
  {
    id: 'india',
    name: 'Inde',
    kind: 'country',
    subtitle: 'Plaine indo-gangétique, Ouest & Sud',
    centerLat: 21.0,
    centerLon: 78.9,
    points: [
      { label: 'New Delhi', lat: 28.61, lon: 77.21 },
      { label: 'Mumbai', lat: 19.08, lon: 72.88 },
      { label: 'Bengaluru', lat: 12.97, lon: 77.59 },
    ],
  },
  {
    id: 'morocco',
    name: 'Maroc',
    kind: 'country',
    subtitle: 'Côte atlantique, Atlas & Sud',
    centerLat: 31.8,
    centerLon: -7.1,
    points: [
      { label: 'Casablanca', lat: 33.57, lon: -7.59 },
      { label: 'Marrakech', lat: 31.63, lon: -7.98 },
      { label: 'Fès', lat: 34.03, lon: -5.0 },
    ],
  },
  {
    id: 'norway',
    name: 'Norvège',
    kind: 'country',
    subtitle: 'Sud, Fjords & Grand Nord arctique',
    centerLat: 64.5,
    centerLon: 11.0,
    points: [
      { label: 'Oslo', lat: 59.91, lon: 10.75 },
      { label: 'Bergen', lat: 60.39, lon: 5.32 },
      { label: 'Tromsø', lat: 69.65, lon: 18.96 },
    ],
  },
];

export const ALL_CLIMATE_TERRITORIES: ClimateTerritory[] = [
  ...CLIMATE_CONTINENTS,
  ...CLIMATE_COUNTRIES,
];

export function findClimateTerritory(id: string): ClimateTerritory | undefined {
  return ALL_CLIMATE_TERRITORIES.find((t) => t.id === id);
}

/**
 * Aggregates multiple ERA5 daily station arrays belonging to a continent or country
 * into a single spatially-averaged daily composite series from 1940 to present.
 * - Mean/precip/snow/solar/ET0 use arithmetic spatial average across available stations.
 * - Extreme daily peaks (max temp, min temp, max wind/gusts) preserve regional envelope
 *   (or spatial average for mean temp) so both continental averages AND regional extremes stay faithful.
 */
export function aggregateRegionDailyArrays(seriesList: Era5DailyArrays[]): Era5DailyArrays {
  const valid = seriesList.filter((s) => s.time.length > 0);
  if (valid.length === 0) {
    return {
      time: [],
      temperature_2m_max: [],
      temperature_2m_min: [],
      temperature_2m_mean: [],
      precipitation_sum: [],
      snowfall_sum: [],
      wind_speed_10m_max: [],
      wind_gusts_10m_max: [],
      shortwave_radiation_sum: [],
      et0_fao_evapotranspiration: [],
    };
  }
  if (valid.length === 1) return valid[0];

  // Use the longest time vector as master timeline and index each station by date
  const master = valid.reduce((a, b) => (b.time.length > a.time.length ? b : a));
  const indexMaps = valid.map((s) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.time.length; i++) m.set(s.time[i], i);
    return m;
  });

  const out: Era5DailyArrays = {
    time: [...master.time],
    temperature_2m_max: [],
    temperature_2m_min: [],
    temperature_2m_mean: [],
    precipitation_sum: [],
    snowfall_sum: [],
    wind_speed_10m_max: [],
    wind_gusts_10m_max: [],
    shortwave_radiation_sum: [],
    et0_fao_evapotranspiration: [],
  };

  const avgAt = (key: Exclude<keyof Era5DailyArrays, 'time'>, date: string): number | null => {
    let sum = 0;
    let count = 0;
    for (let s = 0; s < valid.length; s++) {
      const idx = indexMaps[s].get(date);
      if (idx === undefined) continue;
      const v = valid[s][key][idx];
      if (typeof v === 'number' && !Number.isNaN(v)) {
        sum += v;
        count += 1;
      }
    }
    return count > 0 ? Number((sum / count).toFixed(2)) : null;
  };

  const maxAt = (key: Exclude<keyof Era5DailyArrays, 'time'>, date: string): number | null => {
    let best: number | null = null;
    for (let s = 0; s < valid.length; s++) {
      const idx = indexMaps[s].get(date);
      if (idx === undefined) continue;
      const v = valid[s][key][idx];
      if (typeof v === 'number' && !Number.isNaN(v)) {
        if (best === null || v > best) best = v;
      }
    }
    return best !== null ? Number(best.toFixed(2)) : null;
  };

  const minAt = (key: Exclude<keyof Era5DailyArrays, 'time'>, date: string): number | null => {
    let best: number | null = null;
    for (let s = 0; s < valid.length; s++) {
      const idx = indexMaps[s].get(date);
      if (idx === undefined) continue;
      const v = valid[s][key][idx];
      if (typeof v === 'number' && !Number.isNaN(v)) {
        if (best === null || v < best) best = v;
      }
    }
    return best !== null ? Number(best.toFixed(2)) : null;
  };

  for (let i = 0; i < master.time.length; i++) {
    const d = master.time[i];
    out.temperature_2m_mean.push(avgAt('temperature_2m_mean', d));
    out.temperature_2m_max.push(maxAt('temperature_2m_max', d));
    out.temperature_2m_min.push(minAt('temperature_2m_min', d));
    out.precipitation_sum.push(avgAt('precipitation_sum', d));
    out.snowfall_sum.push(avgAt('snowfall_sum', d));
    out.wind_speed_10m_max.push(maxAt('wind_speed_10m_max', d));
    out.wind_gusts_10m_max.push(maxAt('wind_gusts_10m_max', d));
    out.shortwave_radiation_sum.push(avgAt('shortwave_radiation_sum', d));
    out.et0_fao_evapotranspiration.push(avgAt('et0_fao_evapotranspiration', d));
  }

  return out;
}
