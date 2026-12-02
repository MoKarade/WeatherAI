import type {
  GlobalWeatherEvent,
  SpaceWeatherData,
} from '../types/weather';
import { estimateAuroraVisibility, getEventCategoryMeta } from './globalMath';
import type { OrbitalSpaceTopic, SpaceGlobePointProperties } from './orbitalSpace';
import { computeBolide3dTrajectory } from './space3dGeometry';

export interface GlobeContextMetric {
  label: string;
  value: string;
}

export interface GlobeContextCardData {
  id: string;
  kind:
    | 'weather-event'
    | 'space-zone'
    | 'space-object'
    | 'ocean-current'
    | 'tide-station'
    | 'rogue-wave';
  kicker: string;
  severityLabel: string;
  severityTone: 'critical' | 'warning' | 'active' | 'info';
  title: string;
  subtitle: string;
  description: string;
  safetyNote?: string;
  accentColor: string;
  lat: number;
  lon: number;
  sourceLabel: string;
  externalUrl?: string;
  metrics: GlobeContextMetric[];
  spaceTopic?: OrbitalSpaceTopic;
  rawEvent?: GlobalWeatherEvent;
  rawSpacePoint?: SpaceGlobePointProperties;
}

function formatIsoShortFr(raw: string | null | undefined): string {
  if (!raw) return 'En direct';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/**
 * Builds a rich contextual card payload when the user clicks a meteorological or geophysical event
 * (hurricane, volcano, earthquake, tsunami, tornado, wildfire, storm, etc.) on the 3D globe.
 */
export function buildEventGlobeContextCard(ev: GlobalWeatherEvent): GlobeContextCardData {
  const meta = getEventCategoryMeta(ev.category);
  const severityLabel =
    ev.severity === 'red'
      ? 'Alerte Rouge'
      : ev.severity === 'orange'
        ? 'Vigilance Orange'
        : 'Suivi actif';
  const severityTone =
    ev.severity === 'red' ? 'critical' : ev.severity === 'orange' ? 'warning' : 'info';

  const metrics: GlobeContextMetric[] = [];
  if (ev.magnitude) {
    metrics.push({ label: 'Intensité', value: ev.magnitude });
  }
  if (ev.details?.windKts !== undefined) {
    const kmh = Math.round(ev.details.windKts * 1.852);
    metrics.push({ label: 'Vents soutenus', value: `${kmh} km/h (${ev.details.windKts} kt)` });
  }
  if (ev.details?.pressureHpa !== undefined) {
    metrics.push({ label: 'Pression centrale', value: `${ev.details.pressureHpa} hPa` });
  }
  if (ev.details?.movement) {
    metrics.push({ label: 'Déplacement', value: ev.details.movement });
  }
  if (ev.details?.depthKm !== undefined) {
    metrics.push({ label: 'Profondeur foyer', value: `${ev.details.depthKm.toFixed(1)} km` });
  }
  if (ev.details?.mmi !== undefined) {
    metrics.push({ label: 'Intensité ressentie', value: `MMI ${ev.details.mmi.toFixed(1)}` });
  }
  if (ev.details?.tsunamiFlag) {
    metrics.push({ label: 'Vigilance Tsunami', value: 'Alerte active' });
  }
  if (ev.details?.feltReports !== undefined && ev.details.feltReports > 0) {
    metrics.push({
      label: 'Témoignages',
      value: ev.details.feltReports.toLocaleString('fr-FR'),
    });
  }
  if (ev.details?.affectedPopulation) {
    metrics.push({ label: 'Zone exposée', value: ev.details.affectedPopulation });
  }
  if (ev.track && ev.track.length >= 2) {
    metrics.push({ label: 'Trajectoire', value: `${ev.track.length} points suivis` });
  }
  metrics.push({
    label: 'Coordonnées',
    value: `${ev.latitude.toFixed(2)}°, ${ev.longitude.toFixed(2)}°`,
  });
  metrics.push({
    label: 'Horodatage',
    value: formatIsoShortFr(ev.date),
  });

  return {
    id: `event-${ev.id}`,
    kind: 'weather-event',
    kicker: `${meta.label}${ev.country ? ` · ${ev.country}` : ''}`,
    severityLabel,
    severityTone,
    title: ev.title,
    subtitle: `${ev.source}${ev.details?.place ? ` · ${ev.details.place}` : ''}`,
    description: ev.description || `${meta.label} détecté par ${ev.source}.`,
    safetyNote: ev.details?.instruction,
    accentColor: meta.color,
    lat: ev.latitude,
    lon: ev.longitude,
    sourceLabel: ev.details?.sourceAgency || ev.source,
    externalUrl: ev.link,
    metrics: metrics.slice(0, 6),
    rawEvent: ev,
  };
}

/**
 * Builds a contextual card when the user clicks an animated space weather zone directly on the 3D globe:
 * - Auroral Oval North / South
 * - South Atlantic Anomaly (SAA) radiation zone
 * - Sunlit HF Radio impact zone
 */
export function buildSpaceZoneGlobeContextCard(
  zoneKind: 'aurora-north' | 'aurora-south' | 'saa-radiation' | 'daylight-radio',
  lat: number,
  lon: number,
  spaceWeather: SpaceWeatherData | null,
  localCloudCoverPct?: number | null
): GlobeContextCardData {
  const kp = spaceWeather?.kpIndex ?? 2.0;
  const bz = spaceWeather?.bzGsmNt ?? 0;
  const wind = spaceWeather?.solarWindSpeedKms ?? 410;
  const gScale = spaceWeather?.geomagneticScale ?? 'G0';
  const rScale = spaceWeather?.radioBlackoutScale ?? 'R0';

  if (zoneKind === 'aurora-north' || zoneKind === 'aurora-south') {
    const isNorth = zoneKind === 'aurora-north';
    const est = estimateAuroraVisibility(spaceWeather?.kpIndex ?? null, lat, bz);
    const ovalLat = spaceWeather?.auroraOvalLatitudeDeg ?? Math.max(44, Math.round(67 - kp * 2.5));
    const severityTone = kp >= 6 ? 'critical' : kp >= 4 ? 'warning' : 'active';
    return {
      id: `zone-${zoneKind}`,
      kind: 'space-zone',
      kicker: 'Zone Météo Spatiale · Ovale Auroral',
      severityLabel: `Kp ${kp.toFixed(1)} · ${gScale}`,
      severityTone,
      title: isNorth ? 'Ceinture d’Aurores Boréales (Nord)' : 'Ceinture d’Aurores Australes (Sud)',
      subtitle: `Limite équatoriale active vers ~${ovalLat}° ${isNorth ? 'N' : 'S'} · Alt. 100–300 km`,
      description:
        kp >= 5
          ? `Tempête géomagnétique ${gScale} : des rideaux lumineux verts et pourpres se déploient au-dessus de ${ovalLat}° de latitude sous l’effet du vent solaire (${wind} km/s).`
          : `Les particules solaires canalisées par le champ magnétique terrestre excitent l’oxygène et l’azote en haute atmosphère.`,
      safetyNote:
        localCloudCoverPct !== null && localCloudCoverPct !== undefined
          ? localCloudCoverPct <= 35
            ? `Ciel dégagé sur ce secteur (~${Math.round(localCloudCoverPct)}% de nuages) : visibilité favorable la nuit.`
            : `Couverture nuageuse importante (~${Math.round(localCloudCoverPct)}%) limitant l’observation au sol.`
          : undefined,
      accentColor: kp >= 6 ? '#e879f9' : kp >= 4 ? '#22d3ee' : '#34d399',
      lat,
      lon,
      sourceLabel: 'NOAA SWPC · OVATION Prime',
      spaceTopic: 'aurora',
      metrics: [
        { label: 'Indice Kp', value: `${kp.toFixed(1)} (${gScale})` },
        { label: 'Probabilité locale', value: `${est.probabilityPct} %` },
        { label: 'Vent solaire', value: `${Math.round(wind)} km/s` },
        { label: 'Champ Bz', value: `${bz > 0 ? '+' : ''}${bz.toFixed(1)} nT` },
        { label: 'Point cliqué', value: `${lat.toFixed(1)}°, ${lon.toFixed(1)}°` },
        { label: 'Statut', value: est.label },
      ],
    };
  }

  if (zoneKind === 'saa-radiation') {
    const sScale = spaceWeather?.solarRadiationScale ?? 'S0';
    return {
      id: 'zone-saa-radiation',
      kind: 'space-zone',
      kicker: 'Zone Météo Spatiale · Ceinture de Van Allen',
      severityLabel: `Radiations ${sScale}`,
      severityTone: sScale !== 'S0' ? 'warning' : 'active',
      title: 'Anomalie Magnétique de l’Atlantique Sud (SAA)',
      subtitle: 'Creux géomagnétique permanent · Alt. satellites LEO 400–800 km',
      description:
        'Dans cette zone entre le Brésil et l’Atlantique Sud, le champ magnétique terrestre est plus faible : la ceinture interne de Van Allen descend jusqu’à ~200 km d’altitude, exposant satellites et télescopes (Hubble, ISS) à un flux accru de protons.',
      safetyNote:
        'Aucun danger au sol : l’atmosphère terrestre absorbe intégralement ces particules bien avant la surface.',
      accentColor: '#c084fc',
      lat,
      lon,
      sourceLabel: 'ESA Swarm · NOAA GOES',
      spaceTopic: 'geomagnetic',
      metrics: [
        { label: 'Échelle radiations', value: sScale },
        { label: 'Altitude critique', value: '200 – 800 km' },
        { label: 'Impact au sol', value: '0 % (protégé)' },
        { label: 'Flux protons L1', value: `${(spaceWeather?.solarWindDensity ?? 0).toFixed(1)} p/cm³` },
        { label: 'Coordonnées', value: `${lat.toFixed(1)}°, ${lon.toFixed(1)}°` },
        { label: 'Effet orbital', value: 'Blindage LEO actif' },
      ],
    };
  }

  // daylight-radio
  const radioNum = Number(rScale.replace(/\D/g, '') || 0);
  const latestFlare = spaceWeather?.latestFlares?.[0];
  return {
    id: 'zone-daylight-radio',
    kind: 'space-zone',
    kicker: 'Zone Météo Spatiale · Ionosphère Diurne',
    severityLabel: `Radio HF ${rScale}`,
    severityTone: radioNum >= 2 ? 'critical' : radioNum === 1 ? 'warning' : 'info',
    title: 'Zone d’absorption Radio HF (Côté Jour)',
    subtitle: latestFlare
      ? `Dernière éruption GOES : Classe ${latestFlare.classType}`
      : 'Exposition directe aux rayons X solaires',
    description:
      radioNum >= 1
        ? `Atténuation active (${rScale}) des communications radio hautes fréquences (3–30 MHz) et légère dérive GNSS sur la face éclairée de la Terre.`
        : 'Exposition solaire nominale côté jour : propagation radio HF et précision GPS stables.',
    accentColor: '#f59e0b',
    lat,
    lon,
    sourceLabel: 'NOAA GOES X-Ray · D-RAP',
    spaceTopic: 'flares',
    metrics: [
      { label: 'Échelle NOAA Radio', value: rScale },
      { label: 'Éruption GOES', value: latestFlare?.classType ?? 'Calme' },
      { label: 'Flux F10.7', value: spaceWeather?.f107Flux ? `${spaceWeather.f107Flux} sfu` : '—' },
      { label: 'Vent solaire', value: `${Math.round(wind)} km/s` },
      { label: 'Point cliqué', value: `${lat.toFixed(1)}°, ${lon.toFixed(1)}°` },
      { label: 'Impact aviation', value: radioNum >= 1 ? 'Surveillance HF' : 'Nominal' },
    ],
  };
}

/**
 * Builds a rich contextual card when clicking any orbital/space marker on the 3D globe
 * (NASA CNEOS asteroid, live ISS, atmospheric bolide, active meteor shower radiant, or subsolar point).
 */
export function buildSpacePointGlobeContextCard(
  pt: SpaceGlobePointProperties,
  spaceWeather: SpaceWeatherData | null
): GlobeContextCardData {
  const metrics: GlobeContextMetric[] = [];
  let kicker = 'Objet Spatial en direct';
  let severityLabel = 'Suivi orbital';
  let severityTone: GlobeContextCardData['severityTone'] = 'active';
  let sourceLabel = 'NASA / NOAA';
  let safetyNote: string | undefined;

  if (pt.kind === 'asteroid') {
    const neo = spaceWeather?.nearEarthAsteroids?.find((a) => `neo-${a.id}` === pt.id || a.id === pt.id);
    kicker = 'Astéroïde géocroiseur · NASA CNEOS';
    severityLabel = neo?.isPotentiallyHazardous ? 'Surveillance PHA · 0 impact' : 'Passage sûr · 0 impact';
    severityTone = neo?.isPotentiallyHazardous ? 'warning' : 'info';
    sourceLabel = 'NASA JPL CNEOS CAD';
    safetyNote =
      'Trajectoire hyperbolique vérifiée par la NASA : aucun risque de collision avec la Terre.';
    if (neo) {
      metrics.push(
        { label: 'Distance min.', value: `${neo.distanceLd.toFixed(2)} DL` },
        { label: 'En kilomètres', value: `${Math.round(neo.distanceKm).toLocaleString('fr-FR')} km` },
        { label: 'Vitesse relative', value: `${neo.velocityKms} km/s` },
        { label: 'Diamètre estimé', value: `~${neo.estimatedDiameterM} m` },
        { label: 'Passage au plus près', value: formatIsoShortFr(neo.closeApproachUtc) },
        { label: 'Point sub-terrestre', value: `${pt.lat.toFixed(1)}°, ${pt.lon.toFixed(1)}°` }
      );
    }
  } else if (pt.kind === 'iss') {
    const iss = spaceWeather?.iss;
    kicker = 'Station Spatiale Internationale · Orbite LEO';
    severityLabel = iss?.visibility === 'daylight' ? 'Éclairée par le Soleil' : 'Dans l’ombre terrestre';
    severityTone = 'active';
    sourceLabel = 'Télémétrie orbitale SGP4 / ISS';
    if (iss) {
      metrics.push(
        { label: 'Altitude orbitale', value: `${iss.altitudeKm} km` },
        { label: 'Vitesse', value: `${Math.round(iss.velocityKmh).toLocaleString('fr-FR')} km/h` },
        { label: 'Horizon visible', value: `${Math.round(iss.footprintKm).toLocaleString('fr-FR')} km` },
        { label: 'Période orbitale', value: '92.7 min (15.5 tours/j)' },
        { label: 'Position live', value: `${iss.latitude.toFixed(2)}°, ${iss.longitude.toFixed(2)}°` },
        { label: 'Visibilité', value: iss.visibility === 'daylight' ? 'Jour orbital' : 'Éclipse' }
      );
    }
  } else if (pt.kind === 'fireball') {
    const cleanId = pt.id.replace(/^(fb|bolide|anchor-bolide)-/, '');
    const fb =
      spaceWeather?.fireballs?.find(
        (f) =>
          f.id === pt.id ||
          `fb-${f.id}` === pt.id ||
          `bolide-${f.id}` === pt.id ||
          f.id.replace(/^bolide-/, '') === cleanId
      ) ??
      spaceWeather?.fireballs?.find(
        (f) => Math.abs(f.latitude - pt.lat) < 0.25 && Math.abs(f.longitude - pt.lon) < 0.25
      );
    kicker = 'Bolide atmosphérique · NASA CNEOS';
    severityLabel = fb && fb.energyKt >= 1 ? 'Énergie élevée' : 'Désintégration haute alt.';
    severityTone = fb && fb.energyKt >= 1 ? 'warning' : 'info';
    sourceLabel = 'NASA JPL Fireball Sensors (CNEOS)';
    safetyNote =
      'Météore hypersonique désintégré en haute atmosphère : trajectoire balistique 3D reconstituée à partir des capteurs optiques NASA.';
    if (fb) {
      const traj = computeBolide3dTrajectory(fb, 8);
      const mach = fb.velocityKms !== null ? Math.round((fb.velocityKms * 1000) / 310) : null;
      const optEnergyLabel =
        fb.radiatedEnergyJ != null
          ? fb.radiatedEnergyJ >= 1e12
            ? `${(fb.radiatedEnergyJ / 1e12).toFixed(2)} TJ`
            : `${(fb.radiatedEnergyJ / 1e9).toFixed(1)} GJ`
          : null;
      metrics.push(
        { label: 'Énergie d’impact', value: `${fb.energyKt.toFixed(2)} kt TNT` },
        { label: 'Altitude pic', value: fb.altitudeKm !== null ? `${fb.altitudeKm.toFixed(1)} km` : `${traj.detAltKm} km (est.)` },
        {
          label: 'Vitesse entrée',
          value:
            fb.velocityKms !== null
              ? `${fb.velocityKms.toFixed(1)} km/s${mach ? ` · M${mach}` : ''}`
              : '—',
        },
        {
          label: 'Trajectoire 3D',
          value: `${traj.entryAngleDeg}° · Az ${traj.azimuthDeg}°`,
        },
        {
          label: 'Vecteur NASA',
          value: traj.hasRealVelocityVector ? '3D (vx, vy, vz)' : 'Radiant estimé',
        },
        ...(optEnergyLabel ? [{ label: 'Énergie optique', value: optEnergyLabel }] : []),
        { label: 'Date UTC', value: formatIsoShortFr(fb.dateUtc) },
        { label: 'Coordonnées', value: `${fb.latitude.toFixed(2)}°, ${fb.longitude.toFixed(2)}°` }
      );
    }
  } else if (pt.kind === 'meteor') {
    const sh = spaceWeather?.meteorShowers?.find((m) => `meteor-${m.id}` === pt.id || m.id === pt.id);
    kicker = 'Essaim d’étoiles filantes · IAU';
    severityLabel = sh?.activeNow ? 'Actif ce soir' : 'Saison proche';
    severityTone = 'active';
    sourceLabel = 'Union Astronomique Internationale';
    if (sh) {
      metrics.push(
        { label: 'Taux zénithal (ZHR)', value: `~${sh.zhr} météores/h` },
        { label: 'Vitesse entrée', value: `${sh.velocityKms} km/s` },
        { label: 'Pic d’activité', value: sh.peakDateLabel },
        { label: 'Corps parent', value: sh.parentBody },
        { label: 'Radiant', value: `${sh.radiantLat.toFixed(1)}°, ${sh.radiantLon.toFixed(1)}°` }
      );
    }
  } else if (pt.kind === 'solar') {
    kicker = 'Zénith Solaire · Rayonnement direct';
    severityLabel = `Radio ${spaceWeather?.radioBlackoutScale ?? 'R0'}`;
    severityTone = 'info';
    sourceLabel = 'Éphémérides Solaires · NOAA GOES';
    metrics.push(
      { label: 'Position zénith', value: `${pt.lat.toFixed(1)}°, ${pt.lon.toFixed(1)}°` },
      { label: 'Vent solaire', value: `${spaceWeather?.solarWindSpeedKms ?? 410} km/s` },
      { label: 'Indice Kp', value: (spaceWeather?.kpIndex ?? 2).toFixed(1) },
      { label: 'Flux F10.7', value: spaceWeather?.f107Flux ? `${spaceWeather.f107Flux} sfu` : '—' }
    );
  }

  if (metrics.length === 0) {
    metrics.push(
      { label: 'Coordonnées', value: `${pt.lat.toFixed(2)}°, ${pt.lon.toFixed(2)}°` },
      { label: 'Télémétrie', value: pt.subtitle || 'En direct' }
    );
  }

  return {
    id: `space-pt-${pt.id}`,
    kind: 'space-object',
    kicker,
    severityLabel,
    severityTone,
    title: pt.title,
    subtitle: pt.subtitle,
    description: pt.detail,
    safetyNote,
    accentColor: pt.color,
    lat: pt.lat,
    lon: pt.lon,
    sourceLabel,
    spaceTopic: pt.topic,
    metrics,
    rawSpacePoint: pt,
  };
}

export function buildOceanCurrentGlobeContextCard(props: {
  id: string;
  name: string;
  basin: string;
  thermalClass: 'warm' | 'cold';
  speedMs: number;
  speedKt: number;
  tempAnomalyC: number;
  sstC?: number | null;
  ekmanBoostMs?: number | null;
  liveWindKmh?: number | null;
  liveSource?: string;
  summary: string;
  lat: number;
  lon: number;
}): GlobeContextCardData {
  const isWarm = props.thermalClass === 'warm';
  return {
    id: `ocean-current-${props.id}`,
    kind: 'ocean-current',
    kicker: `Courant marin · ${props.basin}`,
    severityLabel: isWarm ? 'Courant chaud' : 'Courant froid',
    severityTone: isWarm ? 'warning' : 'info',
    title: props.name,
    subtitle: `Flux réel ${props.speedMs.toFixed(2)} m/s (${props.speedKt.toFixed(1)} kt)${props.sstC != null ? ` · Mer ${props.sstC.toFixed(1)} °C` : ''}`,
    description: props.summary,
    safetyNote:
      props.speedMs >= 1.5
        ? 'Courant rapide (> 1,5 m/s) : forte amplification de la cambrure des vagues lorsque la houle s’y oppose (risque de vagues scélérates).'
        : 'Circulation océanique majeure couplée en temps réel à la dérive atmosphérique d’Ekman.',
    accentColor: isWarm ? '#fb7185' : '#38bdf8',
    lat: props.lat,
    lon: props.lon,
    sourceLabel: props.liveSource || 'Open-Meteo Marine (CMEMS / NOAA)',
    metrics: [
      { label: 'Vitesse flux', value: `${props.speedMs.toFixed(2)} m/s` },
      { label: 'Vitesse (nœuds)', value: `${props.speedKt.toFixed(1)} kt` },
      ...(props.sstC != null
        ? [{ label: 'Temp. mer (SST)', value: `${props.sstC.toFixed(1)} °C` }]
        : [
            {
              label: 'Anomalie SST',
              value: `${props.tempAnomalyC >= 0 ? '+' : ''}${props.tempAnomalyC.toFixed(1)} °C`,
            },
          ]),
      ...(props.ekmanBoostMs != null && props.ekmanBoostMs > 0
        ? [{ label: 'Dérive Ekman', value: `+${props.ekmanBoostMs.toFixed(2)} m/s` }]
        : [{ label: 'Type thermique', value: isWarm ? 'Chaud' : 'Froid' }]),
      ...(props.liveWindKmh != null
        ? [{ label: 'Vent surface', value: `${props.liveWindKmh} km/h` }]
        : []),
    ],
  };
}

export function buildTideStationGlobeContextCard(props: {
  id: string;
  name: string;
  country: string;
  heightM: number;
  meanRangeM: number;
  trendLabel: string;
  coefficient: number;
  coeffLabel: string;
  lat: number;
  lon: number;
}): GlobeContextCardData {
  return {
    id: `tide-station-${props.id}`,
    kind: 'tide-station',
    kicker: `Marée côtière · ${props.country}`,
    severityLabel: `${props.trendLabel} · Coef ${props.coefficient}`,
    severityTone: props.coefficient >= 90 ? 'warning' : 'active',
    title: `Port de ${props.name}`,
    subtitle: `Niveau actuel ${props.heightM >= 0 ? '+' : ''}${props.heightM.toFixed(2)} m (MSL)`,
    description: `Suivi astronomique semi-diurne (M2+S2) pour ${props.name}. Marnage moyen de référence : ${props.meanRangeM.toFixed(1)} m (${props.coeffLabel}). Ouvrez la météo locale pour charger la courbe horaire détaillée et les courants côtiers Open-Meteo Marine.`,
    accentColor: '#2dd4bf',
    lat: props.lat,
    lon: props.lon,
    sourceLabel: 'Harmoniques M2/S2 · Open-Meteo Marine',
    metrics: [
      { label: 'Niveau MSL', value: `${props.heightM >= 0 ? '+' : ''}${props.heightM.toFixed(2)} m` },
      { label: 'Tendance', value: props.trendLabel },
      { label: 'Marnage moyen', value: `${props.meanRangeM.toFixed(1)} m` },
      { label: 'Coefficient', value: `${props.coefficient} (${props.coeffLabel})` },
    ],
  };
}

export function buildRogueWaveGlobeContextCard(props: {
  id: string;
  name: string;
  region: string;
  hsM: number;
  hmaxM: number;
  rogueProbPct: number;
  riskScore: number;
  level: string;
  color: string;
  currentSpeedMs: number;
  liveWindKmh: number | null;
  livePressureHpa?: number | null;
  wavePeriodS?: number | null;
  sstC?: number | null;
  isDynamicStorm?: boolean;
  source?: string;
  mechanism: string;
  lat: number;
  lon: number;
}): GlobeContextCardData {
  return {
    id: `rogue-wave-${props.id}`,
    kind: 'rogue-wave',
    kicker: props.isDynamicStorm
      ? `Foyer atmosphérique · ${props.region}`
      : `Vagues scélérates · ${props.region}`,
    severityLabel: `Risque ${props.level} (${props.rogueProbPct}%)`,
    severityTone: props.riskScore >= 72 ? 'critical' : props.riskScore >= 50 ? 'warning' : 'info',
    title: props.name,
    subtitle: `Hs ${props.hsM.toFixed(1)} m → Crête simulée Hmax ${props.hmaxM.toFixed(1)} m`,
    description: props.mechanism,
    safetyNote:
      'Simulation dynamique couplant houle/courants réels Open-Meteo Marine et forçage vent/pression atmosphérique. Une vague scélérate atteint Hmax ≥ 2×Hs.',
    accentColor: props.color,
    lat: props.lat,
    lon: props.lon,
    sourceLabel: props.source || 'Open-Meteo Marine + Modèle Atmosphérique',
    metrics: [
      { label: 'Hauteur signif. (Hs)', value: `${props.hsM.toFixed(1)} m` },
      { label: 'Crête max (Hmax)', value: `${props.hmaxM.toFixed(1)} m` },
      { label: 'Prob. scélérate', value: `${props.rogueProbPct}%` },
      { label: 'Courant local', value: `${props.currentSpeedMs.toFixed(2)} m/s` },
      ...(props.liveWindKmh !== null
        ? [{ label: 'Vent atmosphérique', value: `${props.liveWindKmh} km/h` }]
        : []),
      ...(props.livePressureHpa != null
        ? [{ label: 'Pression MSL', value: `${props.livePressureHpa} hPa` }]
        : []),
      ...(props.wavePeriodS != null
        ? [{ label: 'Période houle', value: `${props.wavePeriodS.toFixed(1)} s` }]
        : []),
      { label: 'Indice risque', value: `${props.riskScore} / 100` },
    ],
  };
}


