import type {
  GlobalAnalysisResponse,
  GlobalEventCategory,
  GlobalEventSeverity,
  GlobalRegionSummary,
  GlobalStationReading,
  GlobalWeatherEvent,
  SpaceWeatherAlert,
  SpaceWeatherKpPoint,
  UnitSystem,
} from '../types/weather.ts';
import { formatTemp, formatWind } from './weatherMath.ts';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const escaped = tagName.replace(/:/g, '\\:');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function mapGdacsEventType(code: string): GlobalEventCategory | null {
  switch (code.toUpperCase()) {
    case 'TS':
      return 'tsunami';
    case 'TC':
      return 'cyclone';
    case 'FL':
      return 'flood';
    case 'DR':
      return 'drought';
    case 'WF':
      return 'wildfire';
    case 'VO':
      return 'volcano';
    case 'EQ':
      return 'earthquake';
    default:
      return null;
  }
}

function mapGdacsSeverity(level: string): GlobalEventSeverity {
  const clean = level.trim().toLowerCase();
  if (clean === 'red') return 'red';
  if (clean === 'orange') return 'orange';
  return 'info';
}

export function parseGdacsRssXml(xml: string): GlobalWeatherEvent[] {
  if (!xml || typeof xml !== 'string') return [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const events: GlobalWeatherEvent[] = [];

  for (let i = 0; i < items.length; i++) {
    const block = items[i];
    const eventType = extractXmlTag(block, 'gdacs:eventtype');
    let category = mapGdacsEventType(eventType);
    if (!category) continue;

    const title = extractXmlTag(block, 'title') || `Alerte GDACS (${eventType})`;
    const description = extractXmlTag(block, 'description');
    if (category === 'earthquake' && /tsunami/i.test(`${title} ${description}`)) {
      category = 'tsunami';
    }

    const severity = mapGdacsSeverity(extractXmlTag(block, 'gdacs:alertlevel'));
    const latStr = extractXmlTag(block, 'geo:lat');
    const lonStr = extractXmlTag(block, 'geo:long');
    let lat = Number(latStr);
    let lon = Number(lonStr);

    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      const point = extractXmlTag(block, 'georss:point');
      const parts = point.split(/\s+/).map(Number);
      if (parts.length >= 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
        lat = parts[0];
        lon = parts[1];
      }
    }
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;

    const country = extractXmlTag(block, 'gdacs:country') || undefined;
    const link = extractXmlTag(block, 'link') || undefined;
    const pubDate = extractXmlTag(block, 'gdacs:fromdate') || extractXmlTag(block, 'pubDate') || new Date().toISOString();
    const severityText = extractXmlTag(block, 'gdacs:severity') || undefined;
    const population = extractXmlTag(block, 'gdacs:population') || undefined;
    const alertScoreStr = extractXmlTag(block, 'gdacs:alertscore');
    const alertScore = alertScoreStr && !Number.isNaN(Number(alertScoreStr)) ? Number(alertScoreStr) : undefined;
    const eventId = extractXmlTag(block, 'gdacs:eventid') || String(i);

    events.push({
      id: `gdacs-${eventType}-${eventId}`,
      title,
      category,
      severity,
      source: 'GDACS ONU',
      latitude: lat,
      longitude: lon,
      date: pubDate,
      description: description || `Événement suivi par le système mondial GDACS (ONU / Commission européenne).`,
      country,
      magnitude: severityText,
      link,
      details: {
        affectedPopulation: population,
        alertScore,
        tsunamiFlag: category === 'tsunami' || /tsunami/i.test(description),
        sourceAgency: 'GDACS (ONU / Commission européenne)',
      },
    });
  }

  return events;
}

export interface UsgsFeatureRaw {
  id?: string;
  properties?: {
    mag?: number | null;
    magType?: string | null;
    place?: string | null;
    time?: number | null;
    url?: string | null;
    felt?: number | null;
    mmi?: number | null;
    alert?: string | null;
    tsunami?: number | null;
    title?: string | null;
  };
  geometry?: {
    coordinates?: number[];
  };
}

export function parseUsgsEarthquakes(features: UsgsFeatureRaw[]): GlobalWeatherEvent[] {
  const out: GlobalWeatherEvent[] = [];
  for (const f of features) {
    const props = f.properties;
    const coords = f.geometry?.coordinates;
    if (!props || !Array.isArray(coords) || coords.length < 2) continue;

    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const depthKm = coords.length >= 3 && Number.isFinite(Number(coords[2])) ? Number(Number(coords[2]).toFixed(1)) : undefined;
    const mag = typeof props.mag === 'number' && Number.isFinite(props.mag) ? props.mag : null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || mag === null) continue;

    const tsunamiFlag = props.tsunami === 1;
    const pager = typeof props.alert === 'string' ? props.alert.toLowerCase() : undefined;
    const severity: GlobalEventSeverity =
      pager === 'red' || mag >= 6.8 || tsunamiFlag
        ? 'red'
        : pager === 'orange' || pager === 'yellow' || mag >= 5.5
          ? 'orange'
          : 'info';

    const place = props.place ?? `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
    const country = place.includes(',') ? place.split(',').pop()?.trim() : undefined;
    const isoDate =
      typeof props.time === 'number' && Number.isFinite(props.time)
        ? new Date(props.time).toISOString()
        : new Date().toISOString();
    const magLabel = `M ${mag.toFixed(1)}${props.magType ? ` ${props.magType}` : ''}`;

    const depthTxt = depthKm !== undefined ? ` à ${depthKm} km de profondeur` : '';
    const mmiTxt = typeof props.mmi === 'number' ? ` · Intensité ressentie MMI ${props.mmi.toFixed(1)}` : '';
    const feltTxt = typeof props.felt === 'number' && props.felt > 0 ? ` · ${props.felt} témoignages` : '';
    const tsunamiTxt = tsunamiFlag ? ' · ALERTE TSUNAMI ACTIVE' : '';

    out.push({
      id: `usgs-eq-${f.id ?? `${lat}-${lon}-${isoDate}`}`,
      title: `Séisme ${magLabel} — ${place}`,
      category: 'earthquake',
      severity,
      source: 'USGS',
      latitude: lat,
      longitude: lon,
      date: isoDate,
      country,
      magnitude: magLabel,
      link: props.url ?? undefined,
      description: `Séisme de magnitude ${mag.toFixed(1)} détecté par le réseau sismologique mondial USGS${depthTxt}${mmiTxt}${feltTxt}${tsunamiTxt}.`,
      details: {
        depthKm,
        tsunamiFlag,
        feltReports: typeof props.felt === 'number' ? props.felt : undefined,
        mmi: typeof props.mmi === 'number' ? Number(props.mmi.toFixed(1)) : undefined,
        pagerAlert: pager,
        magType: props.magType ?? undefined,
        place,
        sourceAgency: 'USGS Earthquake Hazards Program',
        instruction: tsunamiFlag
          ? "Éloignez-vous immédiatement des zones côtières basses et rejoignez un point élevé. Suivez les bulletins officiels du PTWC et des autorités locales."
          : mag >= 6.0
            ? "Attention aux répliques sismiques possibles dans les heures et jours suivants. Évitez les bâtiments fragilisés."
            : undefined,
      },
    });

    if (tsunamiFlag) {
      out.push({
        id: `usgs-tsunami-${f.id ?? `${lat}-${lon}-${isoDate}`}`,
        title: `Vigilance Tsunami (${magLabel}) — ${place}`,
        category: 'tsunami',
        severity: 'red',
        source: 'USGS',
        latitude: lat,
        longitude: lon,
        date: isoDate,
        country,
        magnitude: `Tsunami potentiel · ${magLabel}`,
        link: props.url ?? undefined,
        description: `Signal tsunami déclenché suite au séisme ${magLabel} (${place}${depthTxt}). Consultez les bulletins du Pacific/Caribbean Tsunami Warning Center.`,
        details: {
          depthKm,
          tsunamiFlag: true,
          mmi: typeof props.mmi === 'number' ? Number(props.mmi.toFixed(1)) : undefined,
          place,
          sourceAgency: 'USGS / NOAA PTWC',
          instruction:
            "Quittez immédiatement les plages, ports et estuaires. Ne retournez pas sur le littoral avant la levée officielle de l'alerte.",
        },
      });
    }
  }
  return out;
}

export interface NwsAlertFeatureRaw {
  id?: string;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  } | null;
  properties?: {
    id?: string;
    event?: string;
    headline?: string;
    description?: string;
    instruction?: string | null;
    severity?: string;
    urgency?: string;
    certainty?: string;
    areaDesc?: string;
    sent?: string;
    effective?: string;
    expires?: string;
    senderName?: string;
    '@id'?: string;
  };
}

function extractGeoJsonCentroid(geometry: NwsAlertFeatureRaw['geometry']): { lat: number; lon: number } | null {
  if (!geometry || !geometry.coordinates) return null;
  const pts: Array<[number, number]> = [];
  const collect = (node: unknown) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') {
      pts.push([node[0], node[1]]);
      return;
    }
    for (const child of node) collect(child);
  };
  collect(geometry.coordinates);
  if (pts.length === 0) return null;
  const sum = pts.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
  return {
    lon: Number((sum[0] / pts.length).toFixed(4)),
    lat: Number((sum[1] / pts.length).toFixed(4)),
  };
}

export function parseNwsSevereAlerts(features: NwsAlertFeatureRaw[]): GlobalWeatherEvent[] {
  const out: GlobalWeatherEvent[] = [];
  for (const f of features) {
    const p = f.properties;
    if (!p?.event) continue;
    const evLower = p.event.toLowerCase();

    let category: GlobalEventCategory | null = null;
    if (evLower.includes('tsunami')) category = 'tsunami';
    else if (evLower.includes('tornado')) category = 'tornado';
    else if (evLower.includes('hurricane') || evLower.includes('tropical') || evLower.includes('typhoon')) category = 'cyclone';
    else if (evLower.includes('flood')) category = 'flood';
    else if (evLower.includes('thunderstorm') || evLower.includes('wind') || evLower.includes('blizzard')) category = 'storm';
    else if (evLower.includes('heat')) category = 'heatwave';
    else if (evLower.includes('cold') || evLower.includes('freeze')) category = 'coldwave';
    if (!category) continue;

    const centroid = extractGeoJsonCentroid(f.geometry);
    if (!centroid) continue;

    const sevLower = (p.severity ?? '').toLowerCase();
    const isWarning = evLower.includes('warning');
    const severity: GlobalEventSeverity =
      sevLower === 'extreme' || (isWarning && (category === 'tsunami' || category === 'tornado' || category === 'cyclone'))
        ? 'red'
        : sevLower === 'severe' || isWarning
          ? 'orange'
          : 'info';

    const eventLabelFr =
      evLower.includes('tornado warning')
        ? 'Alerte Tornade (Warning)'
        : evLower.includes('tornado watch')
          ? 'Veille Tornade (Watch)'
          : evLower.includes('tsunami warning')
            ? 'Alerte Tsunami (Warning)'
            : evLower.includes('tsunami advisory')
              ? 'Avis Tsunami (Advisory)'
              : evLower.includes('tsunami watch')
                ? 'Veille Tsunami (Watch)'
                : p.event;

    const shortArea = (p.areaDesc ?? '').split(';').slice(0, 2).join(', ').trim();

    out.push({
      id: `nws-${p.id ?? f.id ?? `${category}-${centroid.lat}-${centroid.lon}`}`,
      title: shortArea ? `${eventLabelFr} — ${shortArea}` : eventLabelFr,
      category,
      severity,
      source: 'NOAA NWS',
      latitude: centroid.lat,
      longitude: centroid.lon,
      date: p.effective ?? p.sent ?? new Date().toISOString(),
      country: 'États-Unis / Bassin NOAA',
      magnitude: p.severity ? `${p.severity}${p.urgency ? ` · ${p.urgency}` : ''}` : undefined,
      link: 'https://www.weather.gov/',
      description:
        (p.headline || p.description || `Bulletin officiel NOAA National Weather Service (${p.event}).`)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 420),
      details: {
        tsunamiFlag: category === 'tsunami',
        urgency: p.urgency ?? undefined,
        certainty: p.certainty ?? undefined,
        areaDesc: p.areaDesc ?? undefined,
        instruction: p.instruction ? p.instruction.replace(/\s+/g, ' ').trim().slice(0, 600) : undefined,
        expiresAt: p.expires ?? undefined,
        sourceAgency: p.senderName ?? 'NOAA National Weather Service',
      },
    });
  }
  return out;
}

export function parseSpaceWeatherKpForecast(rows: unknown): SpaceWeatherKpPoint[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const points: SpaceWeatherKpPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (Array.isArray(row) && row.length >= 3) {
      // Skip legacy header row like ['time_tag', 'kp', ...]
      if (i === 0 && String(row[0]).toLowerCase().includes('time')) continue;
      const time = String(row[0] ?? '').trim();
      const kp = Number(row[1]);
      const obsRaw = String(row[2] ?? 'predicted').toLowerCase();
      const observed: SpaceWeatherKpPoint['observed'] =
        obsRaw === 'observed' ? 'observed' : obsRaw === 'estimated' ? 'estimated' : 'predicted';
      const noaaScale = row[3] ? String(row[3]) : null;
      if (time && Number.isFinite(kp)) {
        points.push({ time, kp: Number(kp.toFixed(2)), observed, noaaScale });
      }
    } else if (row && typeof row === 'object') {
      const rec = row as Record<string, unknown>;
      const time = String(rec.time_tag ?? rec.time ?? '').trim();
      const kp = Number(rec.kp ?? rec.Kp ?? rec.kp_index);
      const obsRaw = String(rec.observed ?? 'predicted').toLowerCase();
      const observed: SpaceWeatherKpPoint['observed'] =
        obsRaw === 'observed' ? 'observed' : obsRaw === 'estimated' ? 'estimated' : 'predicted';
      const noaaScale = rec.noaa_scale ? String(rec.noaa_scale) : null;
      if (time && Number.isFinite(kp)) {
        points.push({ time, kp: Number(kp.toFixed(2)), observed, noaaScale });
      }
    }
  }
  return points;
}

export function parseSpaceWeatherAlerts(rows: unknown): SpaceWeatherAlert[] {
  if (!Array.isArray(rows)) return [];
  const alerts: SpaceWeatherAlert[] = [];
  for (const item of rows.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const message = String(rec.message ?? '').trim();
    const issueDatetime = String(rec.issue_datetime ?? '');
    const productId = String(rec.product_id ?? '');
    if (!message) continue;

    const lines = message
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const titleLine =
      lines.find((l) => /^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING):/i.test(l)) ??
      lines.find((l) => !l.startsWith('Space Weather Message Code') && !l.startsWith('Serial Number') && !l.startsWith('Issue Time')) ??
      `Bulletin NOAA SWPC ${productId}`;

    const upper = message.toUpperCase();
    const severity: SpaceWeatherAlert['severity'] =
      upper.includes('G3') || upper.includes('G4') || upper.includes('G5') || upper.includes('R3') || upper.includes('S3') || upper.includes('X-CLASS')
        ? 'red'
        : upper.includes('WARNING') || upper.includes('ALERT') || upper.includes('G1') || upper.includes('G2') || upper.includes('M-CLASS')
          ? 'orange'
          : 'info';

    alerts.push({
      id: `${productId}-${issueDatetime}`,
      issueDatetime,
      title: titleLine.slice(0, 140),
      message: message.slice(0, 900),
      severity,
    });
  }
  return alerts;
}

export function computeAuroraOvalMinLatitude(kpIndex: number | null): number {
  const kp = kpIndex ?? 1;
  // Standard NOAA geomagnetic aurora equatorward boundary approximation (degrees geomagnetic/geographic latitude)
  return Number(Math.max(38, Math.min(72, 67.5 - kp * 2.45)).toFixed(1));
}

export function estimateAuroraVisibility(
  kpIndex: number | null,
  latitudeDeg: number,
  bzGsmNt: number | null
): {
  probabilityPct: number;
  label: string;
  minLatitudeDeg: number;
  detail: string;
} {
  const kp = kpIndex ?? 1;
  const absLat = Math.abs(latitudeDeg);
  const minLat = computeAuroraOvalMinLatitude(kp);
  const bzBoost = bzGsmNt !== null && bzGsmNt < -4 ? Math.min(18, Math.abs(bzGsmNt + 4) * 2.5) : 0;
  const margin = absLat - minLat;

  let prob = 0;
  if (margin >= 6) prob = 92;
  else if (margin >= 2) prob = 74;
  else if (margin >= -2) prob = 48;
  else if (margin >= -6) prob = 22;
  else if (margin >= -10) prob = 8;
  else prob = 2;

  prob = Math.max(1, Math.min(98, Math.round(prob + bzBoost)));

  const label =
    prob >= 70
      ? 'Très favorable'
      : prob >= 40
        ? 'Possible sur horizon nord/sud'
        : prob >= 18
          ? 'Faible (photo longue pose)'
          : 'Très faible';

  const detail =
    margin >= 0
      ? `Votre latitude (${absLat.toFixed(1)}°) est dans l'ovale auroral estimé (seuil ~${minLat}° pour Kp ${kp.toFixed(1)}).`
      : `L'ovale auroral descend vers ~${minLat}° (Kp ${kp.toFixed(1)}). Un indice Kp ≥ ${Math.min(9, Math.ceil((67.5 - absLat) / 2.45))} est requis à ${absLat.toFixed(1)}°.`;

  return { probabilityPct: prob, label, minLatitudeDeg: minLat, detail };
}

export function detectSynopticAnomalies(stations: GlobalStationReading[]): GlobalWeatherEvent[] {
  const anomalies: GlobalWeatherEvent[] = [];
  const nowIso = new Date().toISOString();

  for (const st of stations) {
    // 1. Heatwaves & extreme heat
    if (st.temperature >= 36 || st.apparentTemperature >= 40) {
      anomalies.push({
        id: `syn-heat-${st.id}`,
        title: `Vague de chaleur — ${st.name} (${st.temperature.toFixed(1)} °C)`,
        category: 'heatwave',
        severity: st.temperature >= 41 || st.apparentTemperature >= 45 ? 'red' : 'orange',
        source: 'Détection Synoptique',
        latitude: st.latitude,
        longitude: st.longitude,
        date: nowIso,
        country: st.country,
        magnitude: `${st.temperature.toFixed(1)} °C (ressenti ${st.apparentTemperature.toFixed(1)} °C)`,
        description: `Forte chaleur relevée en temps réel à ${st.name} (${st.region}) avec ${st.temperature.toFixed(1)} °C mesurés et un ressenti thermique de ${st.apparentTemperature.toFixed(1)} °C.`,
      });
    }

    // 2. Extreme cold waves (exclude normal Antarctic/Siberian winter unless truly extreme <= -25°C)
    if (st.temperature <= -22) {
      anomalies.push({
        id: `syn-cold-${st.id}`,
        title: `Froid extrême — ${st.name} (${st.temperature.toFixed(1)} °C)`,
        category: 'coldwave',
        severity: st.temperature <= -35 ? 'red' : 'orange',
        source: 'Détection Synoptique',
        latitude: st.latitude,
        longitude: st.longitude,
        date: nowIso,
        country: st.country,
        magnitude: `${st.temperature.toFixed(1)} °C`,
        description: `Température polaire / vague de froid marquée à ${st.name} (${st.country}) avec ${st.temperature.toFixed(1)} °C (ressenti ${st.apparentTemperature.toFixed(1)} °C).`,
      });
    }

    // 3. Violent wind / synoptic storm
    if (st.windGusts >= 75 || st.windSpeed >= 55) {
      anomalies.push({
        id: `syn-wind-${st.id}`,
        title: `Tempête & rafales — ${st.name} (${Math.round(st.windGusts)} km/h)`,
        category: 'storm',
        severity: st.windGusts >= 100 ? 'red' : 'orange',
        source: 'Détection Synoptique',
        latitude: st.latitude,
        longitude: st.longitude,
        date: nowIso,
        country: st.country,
        magnitude: `Rafales ${Math.round(st.windGusts)} km/h`,
        description: `Coup de vent / système dépressionnaire actif sur ${st.name} (${st.country}) : vent moyen ${Math.round(st.windSpeed)} km/h, rafales ${Math.round(st.windGusts)} km/h, pression ${Math.round(st.pressureMsl)} hPa.`,
      });
    }

    // 4. Heavy rainfall / monsoon / flood potential
    if (st.precipitation24h >= 35) {
      anomalies.push({
        id: `syn-rain-${st.id}`,
        title: `Pluies intenses — ${st.name} (${st.precipitation24h.toFixed(0)} mm / 24h)`,
        category: 'flood',
        severity: st.precipitation24h >= 75 ? 'red' : 'orange',
        source: 'Détection Synoptique',
        latitude: st.latitude,
        longitude: st.longitude,
        date: nowIso,
        country: st.country,
        magnitude: `${st.precipitation24h.toFixed(1)} mm / 24 h`,
        description: `Cumul pluviométrique important prévu/observé sur 24 h à ${st.name} (${st.country}) favorisant un risque de ruissellement ou de crue.`,
      });
    }

    // 5. Severe convective storms (CAPE >= 2400)
    if (st.cape >= 2400) {
      anomalies.push({
        id: `syn-cape-${st.id}`,
        title: `Convection orageuse sévère — ${st.name} (CAPE ${Math.round(st.cape)} J/kg)`,
        category: 'storm',
        severity: st.cape >= 3800 ? 'red' : 'orange',
        source: 'Détection Synoptique',
        latitude: st.latitude,
        longitude: st.longitude,
        date: nowIso,
        country: st.country,
        magnitude: `CAPE ${Math.round(st.cape)} J/kg`,
        description: `Forte énergie convective disponible (CAPE ${Math.round(st.cape)} J/kg) à ${st.name}, propice à des orages violents, grêle et fortes pluies locales.`,
      });
    }
  }

  return anomalies;
}

export function computeGlobalClimateSummary(stations: GlobalStationReading[]): {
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
} {
  if (stations.length === 0) {
    return {
      globalMeanTempC: 14.5,
      northernHemisphereMeanC: 12.0,
      southernHemisphereMeanC: 17.0,
      regions: [],
      extremes: { hottest: [], coldest: [], windiest: [], wettest: [], mostConvective: [] },
    };
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1));

  const globalMeanTempC = avg(stations.map((s) => s.temperature));
  const nh = stations.filter((s) => s.latitude >= 0);
  const sh = stations.filter((s) => s.latitude < 0);

  const byRegion = new Map<string, GlobalStationReading[]>();
  for (const st of stations) {
    const list = byRegion.get(st.region) ?? [];
    list.push(st);
    byRegion.set(st.region, list);
  }

  const regions: GlobalRegionSummary[] = Array.from(byRegion.entries()).map(([region, list]) => {
    const temps = list.map((s) => s.temperature);
    const maxWind = Math.max(...list.map((s) => s.windGusts));
    const maxRain = Math.max(...list.map((s) => s.precipitation24h));
    return {
      region,
      stationCount: list.length,
      meanTempC: avg(temps),
      minTempC: Number(Math.min(...temps).toFixed(1)),
      maxTempC: Number(Math.max(...temps).toFixed(1)),
      maxGustKmh: Math.round(maxWind),
      maxRain24hMm: Number(maxRain.toFixed(1)),
    };
  });

  const hottest = [...stations].sort((a, b) => b.temperature - a.temperature).slice(0, 6);
  const coldest = [...stations].sort((a, b) => a.temperature - b.temperature).slice(0, 6);
  const windiest = [...stations].sort((a, b) => b.windGusts - a.windGusts).slice(0, 6);
  const wettest = [...stations].sort((a, b) => b.precipitation24h - a.precipitation24h).slice(0, 6);
  const mostConvective = [...stations].sort((a, b) => b.cape - a.cape).slice(0, 6);

  return {
    globalMeanTempC,
    northernHemisphereMeanC: avg(nh.map((s) => s.temperature)),
    southernHemisphereMeanC: avg(sh.map((s) => s.temperature)),
    regions,
    extremes: { hottest, coldest, windiest, wettest, mostConvective },
  };
}

export function getEventCategoryMeta(category: GlobalEventCategory): {
  label: string;
  color: string;
  badgeBg: string;
} {
  switch (category) {
    case 'tsunami':
      return { label: 'Tsunami', color: '#0284C7', badgeBg: 'bg-sky-600' };
    case 'tornado':
      return { label: 'Tornade', color: '#9333EA', badgeBg: 'bg-purple-600' };
    case 'cyclone':
      return { label: 'Ouragan / Cyclone', color: '#DC2626', badgeBg: 'bg-rose-600' };
    case 'earthquake':
      return { label: 'Séisme', color: '#475569', badgeBg: 'bg-slate-700' };
    case 'volcano':
      return { label: 'Volcan', color: '#991B1B', badgeBg: 'bg-red-800' };
    case 'heatwave':
      return { label: 'Vague de chaleur', color: '#EA580C', badgeBg: 'bg-orange-600' };
    case 'coldwave':
      return { label: 'Vague de froid', color: '#0369A1', badgeBg: 'bg-sky-700' };
    case 'flood':
      return { label: 'Inondation / Pluie forte', color: '#2563EB', badgeBg: 'bg-blue-600' };
    case 'wildfire':
      return { label: 'Feu de forêt', color: '#B91C1C', badgeBg: 'bg-red-700' };
    case 'drought':
      return { label: 'Sécheresse', color: '#D97706', badgeBg: 'bg-amber-600' };
    case 'storm':
      return { label: 'Orage / Tempête', color: '#6D28D9', badgeBg: 'bg-violet-600' };
    case 'ice':
      return { label: 'Glace / Iceberg', color: '#0891B2', badgeBg: 'bg-cyan-600' };
    case 'dust':
      return { label: 'Tempête de sable', color: '#B45309', badgeBg: 'bg-amber-700' };
  }
}

export function buildGlobalContextDigest(
  data: GlobalAnalysisResponse,
  unit: UnitSystem = 'metric'
): string {
  const hottest = data.extremes.hottest
    .slice(0, 4)
    .map((s) => `${s.name} (${s.country}): ${formatTemp(s.temperature, unit, 1)}`)
    .join(', ');
  const coldest = data.extremes.coldest
    .slice(0, 4)
    .map((s) => `${s.name} (${s.country}): ${formatTemp(s.temperature, unit, 1)}`)
    .join(', ');
  const windiest = data.extremes.windiest
    .slice(0, 4)
    .map((s) => `${s.name} (${s.country}): rafales ${formatWind(s.windGusts, unit)}`)
    .join(', ');
  const wettest = data.extremes.wettest
    .slice(0, 4)
    .map((s) => `${s.name} (${s.country}): ${s.precipitation24h.toFixed(1)} mm/24h`)
    .join(', ');

  const topEvents = data.events
    .slice(0, 18)
    .map(
      (e) =>
        `[${getEventCategoryMeta(e.category).label} · ${e.severity.toUpperCase()} · ${e.source}] ${e.title}${e.country ? ` (${e.country})` : ''}${e.magnitude ? ` — ${e.magnitude}` : ''}`
    )
    .join('\n');

  const regions = data.regions
    .map((r) => `${r.region}: moy ${formatTemp(r.meanTempC, unit, 1)} (min ${formatTemp(r.minTempC, unit, 1)} / max ${formatTemp(r.maxTempC, unit, 1)})`)
    .join(' | ');

  return [
    `ANALYSE MÉTÉO MONDIALE EN DIRECT (${data.fetchedAt}) — Sources : ${data.activeSources.join(', ')}`,
    `TEMPÉRATURES PLANÉTAIRES (réseau ${data.stations.length} stations synoptiques): Moyenne globale ${formatTemp(data.globalMeanTempC, unit, 1)} | Hémisphère Nord ${formatTemp(data.northernHemisphereMeanC, unit, 1)} | Hémisphère Sud ${formatTemp(data.southernHemisphereMeanC, unit, 1)}`,
    `CONTINENTS: ${regions}`,
    `EXTRÊMES CHAUDS: ${hottest}`,
    `EXTRÊMES FROIDS: ${coldest}`,
    `RAFALES MAXIMALES: ${windiest}`,
    `PLUIES 24H MAXIMALES: ${wettest}`,
    `MÉTÉO SPATIALE NOAA: Kp ${data.spaceWeather.kpIndex ?? 'N/A'} (${data.spaceWeather.kpStatus}), vent solaire ${data.spaceWeather.solarWindSpeedKms ?? 'N/A'} km/s, Bz ${data.spaceWeather.bzGsmNt ?? 'N/A'} nT`,
    `ÉVÉNEMENTS MÉTÉO & CATASTROPHES ACTIFS (${data.events.length} suivis):\n${topEvents}`,
  ].join('\n\n');
}
