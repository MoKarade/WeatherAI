import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import type { GeoLocation, UnitSystem } from '../types/weather';
import { fetchJsonSafe } from '../utils/safeJson';

interface LocationToolbarProps {
  currentLocation: GeoLocation | null;
  savedLocations: GeoLocation[];
  onSelectLocation: (loc: GeoLocation) => void;
  onAddLocation: (loc: GeoLocation) => void;
  onRemoveLocation: (loc: GeoLocation) => void;
  onGeolocate: () => void;
  geolocating: boolean;
  onRefresh: () => void;
  refreshing: boolean;
  unitSystem: UnitSystem;
  onUnitChange: (unit: UnitSystem) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  immersive?: boolean;
  compact?: boolean;
}

function isSameLocation(a: GeoLocation, b: GeoLocation): boolean {
  return (
    Math.abs(a.latitude - b.latitude) < 0.03 &&
    Math.abs(a.longitude - b.longitude) < 0.03
  );
}

export function LocationToolbar({
  currentLocation,
  savedLocations,
  onSelectLocation,
  onAddLocation,
  onRemoveLocation,
  onGeolocate,
  geolocating,
  onRefresh,
  refreshing,
  unitSystem,
  onUnitChange,
  darkMode,
  onToggleDarkMode,
  immersive = false,
  compact = false,
}: LocationToolbarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await fetchJsonSafe<{ results?: GeoLocation[] }>(
          `/api/weather/search?q=${encodeURIComponent(trimmed)}`,
          { retries: 0 }
        );
        setResults(data.results ?? []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 240);

    return () => clearTimeout(timer);
  }, [query]);

  const handleChooseFromSearch = (loc: GeoLocation) => {
    onAddLocation(loc);
    onSelectLocation(loc);
    setQuery('');
    setResults([]);
    setDropdownOpen(false);
  };

  return (
    <section
      aria-label="Gestion de vos lieux et préférences"
      className={`relative z-20 transition-colors ${
        immersive
          ? 'bg-slate-950/16 backdrop-blur-sm border-b border-white/10 text-white'
          : 'bg-white/90 dark:bg-[#0D1424]/95 border-b border-slate-200/80 dark:border-slate-800/80'
      }`}
    >
      <div className="max-w-[1360px] mx-auto px-3.5 sm:px-6 py-1.5 sm:py-2.5 space-y-1.5 sm:space-y-2">
        {/* Top row: Search to add cities + GPS button + Units/Refresh/Theme */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div ref={containerRef} className="relative flex-1 min-w-0 max-w-md">
              <label htmlFor="city-search-input" className="sr-only">
                Rechercher et ajouter une ville ou un lieu
              </label>
              <Search
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                  immersive ? 'text-white/60' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <input
                id="city-search-input"
                type="text"
                value={query}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results.length > 0) {
                    e.preventDefault();
                    handleChooseFromSearch(results[0]);
                  } else if (e.key === 'Escape') {
                    setDropdownOpen(false);
                  }
                }}
                placeholder="Rechercher un lieu..."
                className={`w-full h-10 sm:h-9 pl-9 pr-9 text-base sm:text-sm rounded-xl sm:rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent ${
                  immersive
                    ? 'bg-white/12 border border-white/18 text-white placeholder:text-white/60'
                    : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400'
                }`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                  }}
                  aria-label="Effacer la recherche"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {dropdownOpen && (query.trim().length >= 2 || results.length > 0) && (
                <div
                  role="listbox"
                  aria-label="Résultats de recherche de lieux"
                  className={`absolute left-0 right-0 sm:min-w-[320px] mt-1.5 rounded-xl sm:rounded-lg shadow-xl z-40 overflow-hidden animate-view-enter border ${
                    immersive
                      ? 'bg-[#0B1224]/98 border-white/15 text-white backdrop-blur-lg'
                      : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {searching ? (
                    <div
                      className={`px-3.5 py-3 text-xs ${
                        immersive ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Recherche en cours...
                    </div>
                  ) : results.length === 0 ? (
                    <div
                      className={`px-3.5 py-3 text-xs ${
                        immersive ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Aucun lieu trouvé pour « {query} ».
                    </div>
                  ) : (
                    <ul
                      className={`divide-y max-h-72 overflow-y-auto ${
                        immersive ? 'divide-white/10' : 'divide-slate-100 dark:divide-slate-800'
                      }`}
                    >
                      {results.map((item, idx) => {
                        const alreadySaved = savedLocations.some((s) => isSameLocation(s, item));
                        return (
                          <li key={`${item.latitude}-${item.longitude}-${idx}`}>
                            <button
                              type="button"
                              onClick={() => handleChooseFromSearch(item)}
                              className={`touch-press w-full text-left px-3.5 py-2.5 min-h-[46px] transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                                immersive
                                  ? 'hover:bg-white/10'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                              }`}
                            >
                              <div className="min-w-0">
                                <p
                                  className={`text-sm font-medium truncate ${
                                    immersive ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  {item.name}
                                </p>
                                <p
                                  className={`text-xs truncate ${
                                    immersive ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {[item.admin1, item.country].filter(Boolean).join(' · ')}
                                  {item.elevation !== undefined ? ` · ${Math.round(item.elevation)} m` : ''}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                                  immersive ? 'text-sky-300' : 'text-sky-600 dark:text-sky-400'
                                }`}
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{alreadySaved ? 'Ouvrir' : 'Ajouter'}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onGeolocate}
              disabled={geolocating}
              aria-label="Utiliser ma position GPS actuelle"
              className={`touch-press h-10 sm:h-9 px-3 sm:px-3.5 text-xs font-medium rounded-xl sm:rounded-lg border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                immersive
                  ? 'bg-white/12 border-white/18 text-white hover:bg-white/20'
                  : 'text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Crosshair
                className={`w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0 ${
                  immersive ? 'text-sky-200' : 'text-sky-600 dark:text-sky-400'
                }`}
                aria-hidden="true"
              />
              <span className="sm:hidden">{geolocating ? 'GPS...' : 'GPS'}</span>
              <span className="hidden sm:inline">{geolocating ? 'GPS...' : 'Ma position'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-2 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div
                role="group"
                aria-label="Système d'unités"
                className={`inline-flex items-center p-0.5 min-h-[38px] sm:min-h-0 rounded-xl sm:rounded-lg border ${
                  immersive
                    ? 'bg-white/10 border-white/18'
                    : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onUnitChange('metric')}
                  aria-pressed={unitSystem === 'metric'}
                  className={`touch-press px-3 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    unitSystem === 'metric'
                      ? immersive
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : immersive
                        ? 'text-white/75 hover:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  °C
                </button>
                <button
                  type="button"
                  onClick={() => onUnitChange('imperial')}
                  aria-pressed={unitSystem === 'imperial'}
                  className={`touch-press px-3 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    unitSystem === 'imperial'
                      ? immersive
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : immersive
                        ? 'text-white/75 hover:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  °F
                </button>
              </div>

              {currentLocation && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  aria-label="Actualiser les données météorologiques"
                  className={`touch-press w-9 h-9 inline-flex items-center justify-center rounded-xl sm:rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                    immersive
                      ? 'bg-white/12 border-white/18 text-white hover:bg-white/20'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleDarkMode}
                aria-label={darkMode ? 'Passer en thème clair' : 'Passer en thème sombre'}
                className={`touch-press w-9 h-9 inline-flex items-center justify-center rounded-xl sm:rounded-lg border transition-colors cursor-pointer ${
                  immersive
                    ? 'bg-white/12 border-white/18 text-white hover:bg-white/20'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {darkMode ? (
                  <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" />
                ) : (
                  <Moon className={`w-4 h-4 ${immersive ? 'text-white' : 'text-slate-600'}`} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Second row: Unlimited user-saved locations (hidden in compact map mode for a cleaner viewport) */}
        {!compact && savedLocations.length > 0 && (
          <div
            className={`mobile-snap-row flex items-center gap-1.5 overflow-x-auto flex-nowrap md:flex-wrap no-scrollbar pt-1.5 border-t ${
              immersive ? 'border-white/10' : 'border-slate-100 dark:border-slate-800/80'
            }`}
            aria-label="Mes lieux enregistrés"
          >
            {savedLocations.map((loc, idx) => {
              const active = currentLocation !== null && isSameLocation(loc, currentLocation);
              const keyLat = Number.isFinite(loc.latitude) ? loc.latitude.toFixed(4) : '0';
              const keyLon = Number.isFinite(loc.longitude) ? loc.longitude.toFixed(4) : '0';
              return (
                <div
                  key={`${loc.name}-${keyLat}-${keyLon}-${idx}`}
                  className={`inline-flex items-center rounded-lg sm:rounded-md border text-xs transition-colors shrink-0 ${
                    immersive
                      ? active
                        ? 'bg-white text-slate-950 border-white'
                        : 'bg-white/12 text-white border-white/18 hover:bg-white/20'
                      : active
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-sky-600 dark:border-sky-600 dark:text-white'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectLocation(loc)}
                    className="touch-press pl-2.5 pr-1.5 py-1.5 sm:py-1 inline-flex items-center gap-1.5 font-medium whitespace-nowrap cursor-pointer"
                  >
                    {loc.isCurrentPosition && (
                      <MapPin className="w-3 h-3 shrink-0 opacity-80" aria-hidden="true" />
                    )}
                    <span>{loc.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveLocation(loc)}
                    aria-label={`Supprimer ${loc.name}`}
                    className={`pr-2 pl-1 py-1.5 sm:py-1 rounded-r-md transition-opacity opacity-75 hover:opacity-100 cursor-pointer ${
                      immersive
                        ? active
                          ? 'text-slate-700'
                          : 'text-white/75 hover:text-white'
                        : active
                          ? 'text-white'
                          : 'text-slate-400 hover:text-rose-600 dark:hover:text-rose-400'
                    }`}
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
