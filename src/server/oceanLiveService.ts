import type { LiveOceanStation, OceanLiveResponse } from '../types/weather.ts';
import { safeParseJson } from '../utils/safeJson.ts';

interface OceanMonitoringSite {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  /** Climatological fallback speed (m/s), direction (° towards), SST (°C), Hs (m), Tp (s) */
  fallback: {
    speedMs: number;
    dirDeg: number;
    sstC: number;
    waveM: number;
    periodS: number;
  };
}

/**
 * 40 strategic global oceanic & boundary-current monitoring coordinates covering
 * all major basins, swift warm/cold boundary currents, and rogue-wave corridors.
 */
export const GLOBAL_OCEAN_MONITORING_SITES: OceanMonitoringSite[] = [
  // North Atlantic & Gulf Stream
  { id: 'gs-florida', name: 'Détroit de Floride', basin: 'Atlantique Nord', lat: 26.5, lon: -79.4, fallback: { speedMs: 1.65, dirDeg: 18, sstC: 26.8, waveM: 1.5, periodS: 7.5 } },
  { id: 'gs-hatteras', name: 'Cap Hatteras', basin: 'Atlantique Nord', lat: 35.4, lon: -74.0, fallback: { speedMs: 1.85, dirDeg: 48, sstC: 23.4, waveM: 2.3, periodS: 8.8 } },
  { id: 'gs-grandbanks', name: 'Grands Bancs', basin: 'Atlantique Nord', lat: 41.8, lon: -52.5, fallback: { speedMs: 1.25, dirDeg: 68, sstC: 16.5, waveM: 2.8, periodS: 9.8 } },
  { id: 'nad-central', name: 'Dérive Nord-Atlantique', basin: 'Atlantique Nord', lat: 49.5, lon: -28.0, fallback: { speedMs: 0.65, dirDeg: 58, sstC: 12.8, waveM: 3.1, periodS: 10.6 } },
  { id: 'biscay-shelf', name: 'Golfe de Gascogne', basin: 'Atlantique Nord', lat: 45.8, lon: -5.2, fallback: { speedMs: 0.35, dirDeg: 115, sstC: 14.5, waveM: 2.6, periodS: 10.4 } },
  { id: 'draupner-ns', name: 'Mer du Nord (Draupner)', basin: 'Mer du Nord', lat: 58.2, lon: 2.5, fallback: { speedMs: 0.42, dirDeg: 25, sstC: 9.8, waveM: 2.4, periodS: 8.4 } },
  { id: 'norwegian-cur', name: 'Mer de Norvège', basin: 'Atlantique Nord', lat: 64.5, lon: 4.0, fallback: { speedMs: 0.55, dirDeg: 32, sstC: 7.6, waveM: 2.9, periodS: 9.6 } },
  { id: 'labrador-n', name: 'Mer du Labrador', basin: 'Atlantique Nord', lat: 56.0, lon: -54.0, fallback: { speedMs: 0.72, dirDeg: 152, sstC: 3.2, waveM: 2.5, periodS: 9.2 } },
  { id: 'labrador-s', name: 'Terre-Neuve Est', basin: 'Atlantique Nord', lat: 47.0, lon: -48.5, fallback: { speedMs: 0.64, dirDeg: 195, sstC: 5.4, waveM: 2.7, periodS: 9.5 } },
  { id: 'canary-cur', name: 'Courant des Canaries', basin: 'Atlantique Nord', lat: 28.5, lon: -18.5, fallback: { speedMs: 0.42, dirDeg: 208, sstC: 20.6, waveM: 1.9, periodS: 9.4 } },
  { id: 'azores-cur', name: 'Açores Sud', basin: 'Atlantique Nord', lat: 34.5, lon: -29.0, fallback: { speedMs: 0.38, dirDeg: 105, sstC: 19.2, waveM: 2.1, periodS: 9.6 } },
  { id: 'med-west', name: 'Méditerranée Occidentale', basin: 'Méditerranée', lat: 39.8, lon: 5.2, fallback: { speedMs: 0.34, dirDeg: 78, sstC: 18.4, waveM: 1.4, periodS: 6.4 } },

  // Tropical & South Atlantic
  { id: 'eq-atl-n', name: 'Courant Nord-Équatorial Atl.', basin: 'Atlantique Tropical', lat: 14.5, lon: -42.0, fallback: { speedMs: 0.58, dirDeg: 274, sstC: 26.9, waveM: 1.9, periodS: 8.8 } },
  { id: 'eq-atl-s', name: 'Courant Sud-Équatorial Atl.', basin: 'Atlantique Tropical', lat: -4.5, lon: -22.0, fallback: { speedMs: 0.68, dirDeg: 276, sstC: 26.4, waveM: 1.7, periodS: 9.2 } },
  { id: 'brazil-cur', name: 'Courant du Brésil', basin: 'Atlantique Sud', lat: -24.5, lon: -41.0, fallback: { speedMs: 0.78, dirDeg: 205, sstC: 24.2, waveM: 2.0, periodS: 8.9 } },
  { id: 'malvinas-conf', name: 'Confluence Brésil-Malouines', basin: 'Atlantique Sud', lat: -39.5, lon: -53.5, fallback: { speedMs: 0.92, dirDeg: 45, sstC: 12.8, waveM: 3.0, periodS: 10.2 } },
  { id: 'benguela-cur', name: 'Courant de Benguela', basin: 'Atlantique Sud', lat: -23.0, lon: 11.0, fallback: { speedMs: 0.45, dirDeg: 332, sstC: 16.4, waveM: 2.3, periodS: 10.8 } },

  // Indian Ocean & Agulhas
  { id: 'agulhas-durban', name: 'Courant des Aiguilles (Durban)', basin: 'Océan Indien', lat: -31.2, lon: 31.4, fallback: { speedMs: 1.72, dirDeg: 218, sstC: 23.1, waveM: 2.8, periodS: 10.6 } },
  { id: 'agulhas-cape', name: 'Rétroflexion des Aiguilles', basin: 'Océan Indien', lat: -36.4, lon: 21.8, fallback: { speedMs: 1.55, dirDeg: 242, sstC: 19.6, waveM: 3.4, periodS: 11.4 } },
  { id: 'somali-cur', name: 'Courant de Somalie', basin: 'Océan Indien', lat: 7.5, lon: 52.5, fallback: { speedMs: 1.05, dirDeg: 215, sstC: 27.6, waveM: 1.9, periodS: 8.6 } },
  { id: 'indian-eq', name: 'Océan Indien Central', basin: 'Océan Indien', lat: -8.5, lon: 78.0, fallback: { speedMs: 0.62, dirDeg: 266, sstC: 28.4, waveM: 2.0, periodS: 9.8 } },
  { id: 'leeuwin-cur', name: 'Courant de Leeuwin', basin: 'Océan Indien', lat: -31.0, lon: 112.5, fallback: { speedMs: 0.56, dirDeg: 175, sstC: 21.4, waveM: 2.6, periodS: 11.2 } },

  // North Pacific & Kuroshio
  { id: 'kuroshio-taiwan', name: 'Kuroshio (Okinawa)', basin: 'Pacifique Nord', lat: 26.8, lon: 126.5, fallback: { speedMs: 1.38, dirDeg: 38, sstC: 24.8, waveM: 2.0, periodS: 8.2 } },
  { id: 'kuroshio-honshu', name: 'Kuroshio (Honshu Sud)', basin: 'Pacifique Nord', lat: 34.4, lon: 141.6, fallback: { speedMs: 1.82, dirDeg: 66, sstC: 21.6, waveM: 2.7, periodS: 9.4 } },
  { id: 'oyashio-cur', name: 'Courant Oyashio', basin: 'Pacifique Nord', lat: 43.2, lon: 149.0, fallback: { speedMs: 0.72, dirDeg: 218, sstC: 7.4, waveM: 2.8, periodS: 9.6 } },
  { id: 'npac-west', name: 'Pacifique Nord-Ouest', basin: 'Pacifique Nord', lat: 41.5, lon: 168.0, fallback: { speedMs: 0.68, dirDeg: 82, sstC: 13.6, waveM: 3.4, periodS: 10.8 } },
  { id: 'npac-aleutian', name: 'Golfe d’Alaska / Aléoutiennes', basin: 'Pacifique Nord', lat: 51.0, lon: -162.0, fallback: { speedMs: 0.52, dirDeg: 252, sstC: 7.8, waveM: 3.6, periodS: 11.0 } },
  { id: 'npac-east', name: 'Pacifique Nord-Est', basin: 'Pacifique Nord', lat: 45.5, lon: -135.0, fallback: { speedMs: 0.44, dirDeg: 95, sstC: 12.2, waveM: 3.1, periodS: 10.9 } },
  { id: 'california-cur', name: 'Courant de Californie', basin: 'Pacifique Nord', lat: 34.8, lon: -124.2, fallback: { speedMs: 0.46, dirDeg: 158, sstC: 15.6, waveM: 2.5, periodS: 11.2 } },
  { id: 'hawaii-neq', name: 'Pacifique Tropical (Hawaï)', basin: 'Pacifique Tropical', lat: 17.5, lon: -154.0, fallback: { speedMs: 0.54, dirDeg: 274, sstC: 26.2, waveM: 2.2, periodS: 10.2 } },

  // Tropical & South Pacific
  { id: 'eq-pac-w', name: 'Pacifique Équatorial Ouest', basin: 'Pacifique Tropical', lat: -1.5, lon: 162.0, fallback: { speedMs: 0.78, dirDeg: 275, sstC: 29.1, waveM: 1.6, periodS: 8.8 } },
  { id: 'eq-pac-e', name: 'Pacifique Équatorial Est', basin: 'Pacifique Tropical', lat: -2.0, lon: -112.0, fallback: { speedMs: 0.74, dirDeg: 272, sstC: 24.8, waveM: 1.9, periodS: 10.4 } },
  { id: 'eac-sydney', name: 'Courant Est-Australien', basin: 'Pacifique Sud', lat: -32.2, lon: 154.2, fallback: { speedMs: 1.18, dirDeg: 196, sstC: 22.8, waveM: 2.3, periodS: 9.8 } },
  { id: 'tasman-sea', name: 'Mer de Tasman', basin: 'Pacifique Sud', lat: -41.8, lon: 164.0, fallback: { speedMs: 0.64, dirDeg: 105, sstC: 15.2, waveM: 3.2, periodS: 11.0 } },
  { id: 'humboldt-cur', name: 'Courant de Humboldt', basin: 'Pacifique Sud', lat: -21.5, lon: -74.5, fallback: { speedMs: 0.52, dirDeg: 344, sstC: 17.8, waveM: 2.2, periodS: 11.4 } },

  // Southern Ocean / ACC
  { id: 'drake-passage', name: 'Passage de Drake', basin: 'Océan Austral', lat: -58.2, lon: -65.5, fallback: { speedMs: 1.24, dirDeg: 80, sstC: 2.8, waveM: 4.5, periodS: 12.2 } },
  { id: 'acc-atlantic', name: 'ACC Atlantique Sud', basin: 'Océan Austral', lat: -52.5, lon: -14.0, fallback: { speedMs: 0.96, dirDeg: 86, sstC: 3.4, waveM: 4.1, periodS: 11.8 } },
  { id: 'acc-kerguelen', name: 'Plateau des Kerguelen', basin: 'Océan Austral', lat: -50.2, lon: 68.5, fallback: { speedMs: 1.08, dirDeg: 92, sstC: 4.2, waveM: 4.4, periodS: 12.0 } },
  { id: 'acc-aus', name: 'Océan Austral (Sud Australie)', basin: 'Océan Austral', lat: -50.8, lon: 132.0, fallback: { speedMs: 0.98, dirDeg: 88, sstC: 6.1, waveM: 4.2, periodS: 11.8 } },
  { id: 'acc-pacific', name: 'ACC Pacifique Sud', basin: 'Océan Austral', lat: -54.5, lon: -132.0, fallback: { speedMs: 0.92, dirDeg: 84, sstC: 4.8, waveM: 4.3, periodS: 12.1 } },

  // Expanded High-Density Global Vector Grid (+40 oceanic nodes for crisp MapLibre vector coverage)
  // Atlantic, Caribbean, Gulf of Mexico, Mediterranean & Subpolar North
  { id: 'gom-loop', name: 'Courant de Boucle (Golfe du Mexique)', basin: 'Golfe du Mexique', lat: 24.8, lon: -86.5, fallback: { speedMs: 1.28, dirDeg: 35, sstC: 27.4, waveM: 1.4, periodS: 6.8 } },
  { id: 'caribbean-cur', name: 'Courant des Caraïbes', basin: 'Mer des Caraïbes', lat: 15.8, lon: -72.5, fallback: { speedMs: 0.88, dirDeg: 284, sstC: 28.1, waveM: 1.8, periodS: 7.4 } },
  { id: 'antilles-cur', name: 'Courant des Antilles', basin: 'Atlantique Nord', lat: 22.8, lon: -65.0, fallback: { speedMs: 0.62, dirDeg: 312, sstC: 26.7, waveM: 1.9, periodS: 8.5 } },
  { id: 'sargasso-center', name: 'Mer des Sargasses', basin: 'Atlantique Nord', lat: 30.2, lon: -56.0, fallback: { speedMs: 0.28, dirDeg: 185, sstC: 23.2, waveM: 2.0, periodS: 9.1 } },
  { id: 'irminger-cur', name: 'Mer d’Irminger (Islande)', basin: 'Atlantique Nord', lat: 61.5, lon: -32.0, fallback: { speedMs: 0.56, dirDeg: 235, sstC: 7.4, waveM: 3.3, periodS: 10.2 } },
  { id: 'east-greenland', name: 'Courant du Groenland Oriental', basin: 'Arctique / Atlantique', lat: 67.2, lon: -24.5, fallback: { speedMs: 0.68, dirDeg: 215, sstC: 1.4, waveM: 2.7, periodS: 9.4 } },
  { id: 'english-channel', name: 'Entrée de la Manche', basin: 'Atlantique Nord', lat: 49.4, lon: -5.8, fallback: { speedMs: 0.48, dirDeg: 68, sstC: 12.6, waveM: 2.4, periodS: 9.8 } },
  { id: 'portugal-cur', name: 'Courant du Portugal', basin: 'Atlantique Nord', lat: 39.6, lon: -11.4, fallback: { speedMs: 0.36, dirDeg: 176, sstC: 16.9, waveM: 2.5, periodS: 10.6 } },
  { id: 'med-east', name: 'Méditerranée Orientale (Crète)', basin: 'Méditerranée', lat: 34.4, lon: 25.5, fallback: { speedMs: 0.38, dirDeg: 108, sstC: 21.2, waveM: 1.4, periodS: 6.2 } },
  { id: 'guinea-cur', name: 'Courant de Guinée', basin: 'Atlantique Tropical', lat: 3.5, lon: -4.0, fallback: { speedMs: 0.74, dirDeg: 92, sstC: 27.9, waveM: 1.5, periodS: 9.6 } },
  { id: 'cape-verde', name: 'Cap-Vert Ouest', basin: 'Atlantique Tropical', lat: 17.5, lon: -28.0, fallback: { speedMs: 0.46, dirDeg: 248, sstC: 24.4, waveM: 2.1, periodS: 9.8 } },
  { id: 'satl-gyre-w', name: 'Atlantique Sud-Ouest', basin: 'Atlantique Sud', lat: -15.5, lon: -32.0, fallback: { speedMs: 0.42, dirDeg: 212, sstC: 26.1, waveM: 1.8, periodS: 8.8 } },
  { id: 'satl-gyre-c', name: 'Gyre Atlantique Sud', basin: 'Atlantique Sud', lat: -30.5, lon: -16.5, fallback: { speedMs: 0.34, dirDeg: 42, sstC: 18.8, waveM: 2.6, periodS: 10.5 } },
  { id: 'satl-south', name: 'Atlantique Subantarctique', basin: 'Atlantique Sud', lat: -44.0, lon: -24.0, fallback: { speedMs: 0.72, dirDeg: 82, sstC: 10.4, waveM: 3.7, periodS: 11.4 } },
  { id: 'falkland-cur', name: 'Courant des Malouines', basin: 'Atlantique Sud', lat: -48.5, lon: -60.5, fallback: { speedMs: 0.84, dirDeg: 24, sstC: 7.2, waveM: 3.2, periodS: 10.8 } },

  // Indian Ocean, Arabian Sea, Bay of Bengal, Mozambique & Indonesia
  { id: 'arabian-sea', name: 'Mer d’Arabie', basin: 'Océan Indien', lat: 15.2, lon: 63.5, fallback: { speedMs: 0.58, dirDeg: 235, sstC: 28.2, waveM: 1.7, periodS: 8.2 } },
  { id: 'bay-bengal', name: 'Golfe du Bengale', basin: 'Océan Indien', lat: 13.5, lon: 88.0, fallback: { speedMs: 0.64, dirDeg: 205, sstC: 29.0, waveM: 1.6, periodS: 8.4 } },
  { id: 'mozambique-ch', name: 'Canal du Mozambique', basin: 'Océan Indien', lat: -19.5, lon: 40.5, fallback: { speedMs: 1.15, dirDeg: 196, sstC: 26.6, waveM: 2.0, periodS: 9.2 } },
  { id: 'madagascar-e', name: 'Est Madagascar', basin: 'Océan Indien', lat: -21.5, lon: 52.0, fallback: { speedMs: 0.86, dirDeg: 215, sstC: 26.0, waveM: 2.4, periodS: 9.8 } },
  { id: 'ind-gyre-s', name: 'Océan Indien Austral', basin: 'Océan Indien', lat: -36.5, lon: 78.0, fallback: { speedMs: 0.62, dirDeg: 88, sstC: 15.8, waveM: 3.6, periodS: 11.5 } },
  { id: 'ind-java', name: 'Courant d’Indonésie (Java)', basin: 'Océan Indien', lat: -11.5, lon: 108.5, fallback: { speedMs: 0.88, dirDeg: 276, sstC: 28.6, waveM: 2.1, periodS: 10.4 } },
  { id: 'west-aus-cur', name: 'Courant Ouest-Australien', basin: 'Océan Indien', lat: -22.0, lon: 108.0, fallback: { speedMs: 0.44, dirDeg: 352, sstC: 24.1, waveM: 2.3, periodS: 10.6 } },

  // North, Equatorial & South Pacific
  { id: 'south-china-sea', name: 'Mer de Chine Méridionale', basin: 'Pacifique Ouest', lat: 14.5, lon: 114.5, fallback: { speedMs: 0.78, dirDeg: 215, sstC: 27.8, waveM: 2.1, periodS: 8.0 } },
  { id: 'philippine-sea', name: 'Mer des Philippines', basin: 'Pacifique Nord', lat: 18.5, lon: 132.5, fallback: { speedMs: 0.66, dirDeg: 288, sstC: 28.0, waveM: 2.2, periodS: 8.8 } },
  { id: 'kuroshio-ext', name: 'Extension du Kuroshio', basin: 'Pacifique Nord', lat: 36.2, lon: 154.0, fallback: { speedMs: 1.32, dirDeg: 84, sstC: 19.4, waveM: 3.1, periodS: 10.2 } },
  { id: 'bering-sea', name: 'Mer de Béring', basin: 'Pacifique Nord', lat: 56.5, lon: -176.0, fallback: { speedMs: 0.48, dirDeg: 292, sstC: 5.2, waveM: 3.4, periodS: 10.6 } },
  { id: 'alaska-cur', name: 'Courant d’Alaska', basin: 'Pacifique Nord', lat: 55.2, lon: -142.0, fallback: { speedMs: 0.56, dirDeg: 318, sstC: 8.8, waveM: 3.5, periodS: 11.2 } },
  { id: 'npac-gyre-c', name: 'Pacifique Nord Central', basin: 'Pacifique Nord', lat: 32.0, lon: -168.0, fallback: { speedMs: 0.36, dirDeg: 95, sstC: 19.6, waveM: 2.7, periodS: 10.8 } },
  { id: 'npac-subtrop', name: 'Pacifique Subtropical Est', basin: 'Pacifique Nord', lat: 26.5, lon: -134.0, fallback: { speedMs: 0.32, dirDeg: 232, sstC: 20.8, waveM: 2.3, periodS: 10.4 } },
  { id: 'mex-coast-cur', name: 'Pacifique Mexique', basin: 'Pacifique Tropical', lat: 14.2, lon: -106.5, fallback: { speedMs: 0.52, dirDeg: 296, sstC: 28.4, waveM: 1.9, periodS: 11.2 } },
  { id: 'eq-counter-c', name: 'Contre-Courant Équatorial Pac.', basin: 'Pacifique Tropical', lat: 6.5, lon: -142.0, fallback: { speedMs: 0.72, dirDeg: 88, sstC: 27.6, waveM: 2.0, periodS: 10.0 } },
  { id: 'galapagos-upw', name: 'Upwelling des Galápagos', basin: 'Pacifique Tropical', lat: -1.8, lon: -94.0, fallback: { speedMs: 0.68, dirDeg: 278, sstC: 22.8, waveM: 1.8, periodS: 11.6 } },
  { id: 'coral-sea', name: 'Mer de Corail', basin: 'Pacifique Sud', lat: -17.5, lon: 156.0, fallback: { speedMs: 0.64, dirDeg: 258, sstC: 27.2, waveM: 1.9, periodS: 8.8 } },
  { id: 'fiji-basin', name: 'Bassin des Fidji', basin: 'Pacifique Sud', lat: -19.5, lon: 176.5, fallback: { speedMs: 0.54, dirDeg: 262, sstC: 26.9, waveM: 2.1, periodS: 9.6 } },
  { id: 'tahiti-spac', name: 'Polynésie / Pacifique Sud', basin: 'Pacifique Sud', lat: -18.5, lon: -146.0, fallback: { speedMs: 0.44, dirDeg: 266, sstC: 27.4, waveM: 2.2, periodS: 10.8 } },
  { id: 'nz-east-cur', name: 'Est Nouvelle-Zélande', basin: 'Pacifique Sud', lat: -38.5, lon: -176.0, fallback: { speedMs: 0.76, dirDeg: 142, sstC: 17.6, waveM: 2.9, periodS: 10.6 } },
  { id: 'spac-gyre-c', name: 'Gyre Pacifique Sud Central', basin: 'Pacifique Sud', lat: -34.0, lon: -116.0, fallback: { speedMs: 0.34, dirDeg: 68, sstC: 18.9, waveM: 2.8, periodS: 11.4 } },
  { id: 'humboldt-s', name: 'Humboldt Sud (Chili)', basin: 'Pacifique Sud', lat: -36.5, lon: -78.0, fallback: { speedMs: 0.56, dirDeg: 12, sstC: 15.2, waveM: 2.9, periodS: 11.8 } },
  { id: 'acc-nz-south', name: 'Océan Austral (Sud NZ)', basin: 'Océan Austral', lat: -55.5, lon: 172.0, fallback: { speedMs: 1.04, dirDeg: 78, sstC: 5.4, waveM: 4.5, periodS: 12.2 } },
  { id: 'barents-sea', name: 'Mer de Barents (Nord Cap)', basin: 'Océan Arctique', lat: 71.8, lon: 28.5, fallback: { speedMs: 0.52, dirDeg: 76, sstC: 4.8, waveM: 2.8, periodS: 9.2 } },
];

const OCEAN_CACHE_TTL_MS = 15 * 60 * 1000;
let cachedOcean: { expiresAt: number; data: OceanLiveResponse } | null = null;
let inFlightOcean: Promise<OceanLiveResponse> | null = null;

function toFiniteOrNull(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function normalizeCurrentSpeedToMs(raw: number | null, unit?: string): number | null {
  if (raw === null) return null;
  if (unit && unit.toLowerCase().includes('km/h')) {
    return Number((raw / 3.6).toFixed(2));
  }
  return Number(raw.toFixed(2));
}

function buildFallbackOceanResponse(): OceanLiveResponse {
  return {
    fetchedAt: new Date().toISOString(),
    source: 'Climatologie océanographique (secours)',
    liveCount: 0,
    stations: GLOBAL_OCEAN_MONITORING_SITES.map((s) => ({
      id: s.id,
      name: s.name,
      basin: s.basin,
      latitude: s.lat,
      longitude: s.lon,
      currentSpeedMs: s.fallback.speedMs,
      currentDirectionDeg: s.fallback.dirDeg,
      seaSurfaceTempC: s.fallback.sstC,
      waveHeightM: s.fallback.waveM,
      wavePeriodS: s.fallback.periodS,
      waveDirectionDeg: (s.fallback.dirDeg + 180) % 360,
      windWaveHeightM: Number((s.fallback.waveM * 0.52).toFixed(2)),
      swellHeightM: Number((s.fallback.waveM * 0.82).toFixed(2)),
      swellDirectionDeg: (s.fallback.dirDeg + 180) % 360,
      secondarySwellHeightM: Number((s.fallback.waveM * 0.28).toFixed(2)),
      seaLevelHeightMslM: 0,
    })),
  };
}

async function fetchMarineChunk(sites: OceanMonitoringSite[]): Promise<Array<Record<string, unknown>>> {
  const lats = sites.map((s) => s.lat.toFixed(2)).join(',');
  const lons = sites.map((s) => s.lon.toFixed(2)).join(',');
  const url =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}` +
    `&current=wave_height,wave_direction,wave_period,wind_wave_height,swell_wave_height,swell_wave_direction,secondary_swell_wave_height,ocean_current_velocity,ocean_current_direction,sea_surface_temperature,sea_level_height_msl` +
    `&timezone=UTC`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'MeteoScope/2.0 (ocean-live)' },
    });
    if (!res.ok) throw new Error(`Marine API HTTP ${res.status}`);
    const json = await safeParseJson<unknown>(res);
    return Array.isArray(json) ? (json as Array<Record<string, unknown>>) : [json as Record<string, unknown>];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live global ocean currents, sea-surface temperature, sea-level height, and wave/swell telemetry
 * across 80 strategic oceanic points in 2 parallel batched Open-Meteo Marine requests.
 */
export async function fetchLiveOceanData(): Promise<OceanLiveResponse> {
  const now = Date.now();
  if (cachedOcean && cachedOcean.expiresAt > now) {
    return cachedOcean.data;
  }
  if (inFlightOcean) return inFlightOcean;

  const task = (async (): Promise<OceanLiveResponse> => {
    const mid = Math.ceil(GLOBAL_OCEAN_MONITORING_SITES.length / 2);
    const chunkA = GLOBAL_OCEAN_MONITORING_SITES.slice(0, mid);
    const chunkB = GLOBAL_OCEAN_MONITORING_SITES.slice(mid);

    try {
      const [resA, resB] = await Promise.allSettled([
        fetchMarineChunk(chunkA),
        fetchMarineChunk(chunkB),
      ]);

      const rowsA = resA.status === 'fulfilled' ? resA.value : [];
      const rowsB = resB.status === 'fulfilled' ? resB.value : [];
      if (rowsA.length === 0 && rowsB.length === 0) {
        throw new Error('Marine API unavailable');
      }

      const combinedRows: Array<Record<string, unknown>> = [
        ...chunkA.map((_, i) => rowsA[i] ?? {}),
        ...chunkB.map((_, i) => rowsB[i] ?? {}),
      ];

      let liveCount = 0;
      const stations: LiveOceanStation[] = GLOBAL_OCEAN_MONITORING_SITES.map((site, idx) => {
        const row = combinedRows[idx] ?? {};
        const cur = (row.current ?? {}) as Record<string, unknown>;
        const units = (row.current_units ?? {}) as Record<string, string | undefined>;

        const rawSpeed = toFiniteOrNull(cur.ocean_current_velocity);
        const speedMs = normalizeCurrentSpeedToMs(rawSpeed, units.ocean_current_velocity);
        const dirDeg = toFiniteOrNull(cur.ocean_current_direction);
        const sstC = toFiniteOrNull(cur.sea_surface_temperature);
        const waveM = toFiniteOrNull(cur.wave_height);
        const periodS = toFiniteOrNull(cur.wave_period);
        const waveDirDeg = toFiniteOrNull(cur.wave_direction);
        const windWaveM = toFiniteOrNull(cur.wind_wave_height);
        const swellM = toFiniteOrNull(cur.swell_wave_height);
        const swellDirDeg = toFiniteOrNull(cur.swell_wave_direction);
        const secSwellM = toFiniteOrNull(cur.secondary_swell_wave_height);
        const seaLevelM = toFiniteOrNull(cur.sea_level_height_msl);

        if (speedMs !== null || waveM !== null || sstC !== null) {
          liveCount += 1;
        }

        return {
          id: site.id,
          name: site.name,
          basin: site.basin,
          latitude: site.lat,
          longitude: site.lon,
          currentSpeedMs: speedMs ?? site.fallback.speedMs,
          currentDirectionDeg: dirDeg ?? site.fallback.dirDeg,
          seaSurfaceTempC: sstC !== null ? Number(sstC.toFixed(1)) : site.fallback.sstC,
          waveHeightM: waveM !== null ? Number(waveM.toFixed(2)) : site.fallback.waveM,
          wavePeriodS: periodS !== null ? Number(periodS.toFixed(1)) : site.fallback.periodS,
          waveDirectionDeg: waveDirDeg ?? (site.fallback.dirDeg + 180) % 360,
          windWaveHeightM: windWaveM !== null ? Number(windWaveM.toFixed(2)) : null,
          swellHeightM: swellM !== null ? Number(swellM.toFixed(2)) : null,
          swellDirectionDeg: swellDirDeg,
          secondarySwellHeightM: secSwellM !== null ? Number(secSwellM.toFixed(2)) : null,
          seaLevelHeightMslM: seaLevelM !== null ? Number(seaLevelM.toFixed(2)) : null,
        };
      });

      const payload: OceanLiveResponse = {
        fetchedAt: new Date().toISOString(),
        source: liveCount > 0 ? 'Open-Meteo Marine (CMEMS / NOAA)' : 'Climatologie océanographique',
        liveCount,
        stations,
      };

      cachedOcean = { expiresAt: Date.now() + OCEAN_CACHE_TTL_MS, data: payload };
      return payload;
    } catch {
      if (cachedOcean) return cachedOcean.data;
      const fallback = buildFallbackOceanResponse();
      cachedOcean = { expiresAt: Date.now() + 3 * 60 * 1000, data: fallback };
      return fallback;
    }
  })().finally(() => {
    inFlightOcean = null;
  });

  inFlightOcean = task;
  return task;
}
