import type { GeoLocation, SpaceWeatherData } from '../types/weather';
import { computeAuroraOvalMinLatitude } from './globalMath';
import { buildSphericalCapRing } from './orbitalSpace';

const DEG2RAD = Math.PI / 180;

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function splitAtAntimeridian(pts: Array<[number, number]>): Array<Array<[number, number]>> {
  if (pts.length < 2) return [];
  const out: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (Math.abs(pts[i][0] - cur[cur.length - 1][0]) > 170) {
      if (cur.length >= 2) out.push(cur);
      cur = [pts[i]];
    } else {
      cur.push(pts[i]);
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

/**
 * Samples a [lon, lat] position and trailing wake segment at normalized fraction `t` in [0, 1]
 * along a MultiLineString orbital or hyperbolic flyby track (antimeridian-safe).
 */
export function sampleMultiLineTrackAtFraction(
  segments: Array<Array<[number, number]>>,
  fraction: number,
  wakeFraction = 0.14
): {
  head: [number, number] | null;
  wakeSegments: Array<Array<[number, number]>>;
} {
  const flat: Array<[number, number]> = [];
  for (const seg of segments) {
    for (const pt of seg) {
      flat.push(pt);
    }
  }
  if (flat.length === 0) {
    return { head: null, wakeSegments: [] };
  }
  if (flat.length === 1) {
    return { head: flat[0], wakeSegments: [] };
  }

  const t = (((fraction % 1) + 1) % 1);
  const maxIdx = flat.length - 1;
  const exactIdx = t * maxIdx;
  const i0 = Math.min(maxIdx, Math.floor(exactIdx));
  const i1 = Math.min(maxIdx, i0 + 1);
  const alpha = exactIdx - i0;

  const p0 = flat[i0];
  const p1 = flat[i1];
  let headLon: number;
  if (Math.abs(p1[0] - p0[0]) > 170) {
    headLon = alpha < 0.5 ? p0[0] : p1[0];
  } else {
    headLon = p0[0] + (p1[0] - p0[0]) * alpha;
  }
  const headLat = p0[1] + (p1[1] - p0[1]) * alpha;
  const head: [number, number] = [Number(normalizeLon(headLon).toFixed(3)), Number(headLat.toFixed(3))];

  const startT = Math.max(0, t - Math.max(0.03, Math.min(0.45, wakeFraction)));
  const startIdx = Math.max(0, Math.floor(startT * maxIdx));
  const wakePts: Array<[number, number]> = [];
  for (let k = startIdx; k <= i0; k++) {
    wakePts.push(flat[k]);
  }
  wakePts.push(head);

  return {
    head,
    wakeSegments: splitAtAntimeridian(wakePts),
  };
}

/**
 * Generates animated, undulating Northern & Southern Auroral Curtains with travelling
 * geomagnetic substorm folds (`phaseRad`) so auroras visibly dance on the 3D Globe.
 */
export function buildAnimatedAuroralCurtainsGeoJson(
  kpIndex: number | null,
  bzGsmNt: number | null,
  subsolarLon: number,
  phaseRad: number
): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: {
      hemisphere: 'north' | 'south';
      band: 'outer' | 'curtain' | 'core';
      color: string;
      opacity: number;
      kp: number;
      equatorwardLat: number;
    };
    geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  }>;
} {
  const kp = Math.max(0, Math.min(9, kpIndex ?? 1.8));
  const bzBoost = bzGsmNt !== null && bzGsmNt < -3 ? Math.min(3.5, Math.abs(bzGsmNt + 3) * 0.35) : 0;
  const equatorwardLat = Math.max(40, computeAuroraOvalMinLatitude(kp) - bzBoost);
  const midnightLon = normalizeLon(subsolarLon + 180);

  const outerColor = kp >= 6 ? '#c026d3' : kp >= 4 ? '#06b6d4' : '#10b981';
  const curtainColor = kp >= 6 ? '#e879f9' : kp >= 4 ? '#34d399' : '#2dd4bf';
  const coreColor = kp >= 6 ? '#f5d0fe' : kp >= 4 ? '#a7f3d0' : '#6ee7b7';

  const breath = 0.88 + 0.16 * Math.sin(phaseRad * 1.4);
  const baseOpacity = Math.min(0.84, (0.32 + kp * 0.055) * breath);
  const waveAmp = 0.85 + Math.min(2.1, kp * 0.24);

  const buildUndulatingAnnulus = (
    hemisphere: 'north' | 'south',
    outerEqLat: number,
    widthDeg: number,
    harmonicShift: number
  ): Array<Array<[number, number]>> => {
    const sign = hemisphere === 'north' ? 1 : -1;
    const magPoleLon = hemisphere === 'north' ? -72.7 : 107.3;
    const steps = 96;
    const outerRing: Array<[number, number]> = [];
    const innerRing: Array<[number, number]> = [];

    for (let i = 0; i <= steps; i++) {
      const lon = -180 + (i / steps) * 360;
      const lonRad = lon * DEG2RAD;
      const dNight = Math.cos((lon - midnightLon) * DEG2RAD);
      const dMag = Math.cos((lon - magPoleLon) * DEG2RAD);

      // Travelling geomagnetic Kelvin-Helmholtz auroral curtain folds
      const curtainWave =
        Math.sin(lonRad * 5 + phaseRad * 1.8 + harmonicShift) * waveAmp * 0.62 +
        Math.cos(lonRad * 9 - phaseRad * 2.5 + harmonicShift) * waveAmp * 0.38;

      const localEqLat = Math.max(
        37,
        Math.min(79.5, outerEqLat - dNight * 2.8 - dMag * 2.2 + curtainWave)
      );
      const widthWave = widthDeg * (0.86 + 0.22 * Math.sin(lonRad * 6 - phaseRad * 2.1));
      const localInnerLat = Math.min(84.6, localEqLat + widthWave);

      outerRing.push([Number(lon.toFixed(2)), Number((sign * localEqLat).toFixed(3))]);
      innerRing.push([Number(lon.toFixed(2)), Number((sign * localInnerLat).toFixed(3))]);
    }

    const poly: Array<[number, number]> = [...outerRing, ...innerRing.reverse(), outerRing[0]];
    return [poly];
  };

  const outerWidth = Math.min(13.5, 6.8 + kp * 0.65);
  const curtainWidth = outerWidth * 0.62;
  const coreWidth = outerWidth * 0.34;

  const features: Array<{
    type: 'Feature';
    properties: {
      hemisphere: 'north' | 'south';
      band: 'outer' | 'curtain' | 'core';
      color: string;
      opacity: number;
      kp: number;
      equatorwardLat: number;
    };
    geometry: { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  }> = [];

  for (const hemi of ['north', 'south'] as const) {
    const hemiScale = hemi === 'north' ? 1 : 0.92;
    features.push(
      {
        type: 'Feature',
        properties: {
          hemisphere: hemi,
          band: 'outer',
          color: outerColor,
          opacity: Number((baseOpacity * 0.52 * hemiScale).toFixed(3)),
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildUndulatingAnnulus(hemi, equatorwardLat - 1.5, outerWidth, hemi === 'north' ? 0 : 1.7),
        },
      },
      {
        type: 'Feature',
        properties: {
          hemisphere: hemi,
          band: 'curtain',
          color: curtainColor,
          opacity: Number((baseOpacity * 0.76 * hemiScale).toFixed(3)),
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildUndulatingAnnulus(hemi, equatorwardLat - 0.2, curtainWidth, hemi === 'north' ? 1.1 : 2.8),
        },
      },
      {
        type: 'Feature',
        properties: {
          hemisphere: hemi,
          band: 'core',
          color: coreColor,
          opacity: Number((Math.min(0.92, baseOpacity * 1.05) * hemiScale).toFixed(3)),
          kp,
          equatorwardLat: Number(equatorwardLat.toFixed(1)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: buildUndulatingAnnulus(hemi, equatorwardLat + 0.9, coreWidth, hemi === 'north' ? 2.2 : 3.9),
        },
      }
    );
  }

  return { type: 'FeatureCollection', features };
}

export interface KineticSpaceOverlayGeoJson {
  trails: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        eventId: string;
        kind: 'iss-wake' | 'asteroid-pulse' | 'meteor-streak' | 'bolide-shockwave';
        color: string;
        width: number;
        opacity: number;
      };
      geometry: { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> };
    }>;
  };
  tracers: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      properties: {
        id: string;
        eventId: string;
        kind: 'asteroid-tracer' | 'meteor-head' | 'iss-pulse';
        color: string;
        radius: number;
        opacity: number;
      };
      geometry: { type: 'Point'; coordinates: [number, number] };
    }>;
  };
}

/**
 * Generates real-time animated trails, asteroid flyby pulses, shooting-star meteor streaks,
 * and atmospheric bolide shockwave rings directly on the 3D Globe at elapsed `animSeconds`.
 */
export function buildKineticSpaceOverlayGeoJson(
  spaceWeather: SpaceWeatherData | null,
  animSeconds: number
): KineticSpaceOverlayGeoJson {
  const trailFeatures: KineticSpaceOverlayGeoJson['trails']['features'] = [];
  const tracerFeatures: KineticSpaceOverlayGeoJson['tracers']['features'] = [];

  if (!spaceWeather) {
    return {
      trails: { type: 'FeatureCollection', features: trailFeatures },
      tracers: { type: 'FeatureCollection', features: tracerFeatures },
    };
  }

  // 1. Live ISS Orbital Telemetry Pulse racing along the 92-min ground track
  if (spaceWeather.iss?.groundTrack && spaceWeather.iss.groundTrack.length > 0) {
    // Current ISS is near the middle of its [-46m, +46m] ground track; also send a bright orbital telemetry pulse along the track
    const pulseFrac = ((animSeconds * 0.085) % 1 + 1) % 1;
    const sampled = sampleMultiLineTrackAtFraction(spaceWeather.iss.groundTrack, pulseFrac, 0.16);
    if (sampled.wakeSegments.length > 0) {
      trailFeatures.push({
        type: 'Feature',
        properties: {
          id: 'kinetic-iss-wake',
          eventId: 'iss-live',
          kind: 'iss-wake',
          color: '#7dd3fc',
          width: 3.4,
          opacity: 0.88,
        },
        geometry: { type: 'MultiLineString', coordinates: sampled.wakeSegments },
      });
    }
    if (sampled.head) {
      tracerFeatures.push({
        type: 'Feature',
        properties: {
          id: 'kinetic-iss-pulse',
          eventId: 'iss-live',
          kind: 'iss-pulse',
          color: '#e0f2fe',
          radius: 4.5,
          opacity: 0.95,
        },
        geometry: { type: 'Point', coordinates: sampled.head },
      });
    }

    // Pulsing radar ring around live ISS position
    const issRipplePhase = (animSeconds * 0.55) % 1;
    const issRippleDeg = 2.2 + issRipplePhase * 9.5;
    const issRing = buildSphericalCapRing(
      spaceWeather.iss.latitude,
      spaceWeather.iss.longitude,
      issRippleDeg,
      48
    );
    const issRingSegs = splitAtAntimeridian(issRing);
    if (issRingSegs.length > 0) {
      trailFeatures.push({
        type: 'Feature',
        properties: {
          id: 'kinetic-iss-ripple',
          eventId: 'iss-live',
          kind: 'iss-wake',
          color: '#38bdf8',
          width: 1.6,
          opacity: Number(((1 - issRipplePhase) * 0.72).toFixed(3)),
        },
        geometry: { type: 'MultiLineString', coordinates: issRingSegs },
      });
    }
  }

  // 2. Near-Earth Asteroid Exact Current Position Pulse (NO fake looping along flat ground tracks!)
  const neos = (spaceWeather.nearEarthAsteroids ?? []).slice(0, 8);
  neos.forEach((neo, idx) => {
    const color = neo.isPotentiallyHazardous
      ? '#fb7185'
      : neo.distanceLd <= 3
        ? '#fdba74'
        : '#fde047';
    const pulse = 0.55 + 0.45 * Math.sin(animSeconds * 2.4 + idx * 0.9);
    tracerFeatures.push({
      type: 'Feature',
      properties: {
        id: `kinetic-neo-head-${neo.id}`,
        eventId: neo.id,
        kind: 'asteroid-tracer',
        color,
        radius: Number((3.4 + pulse * 1.4).toFixed(2)),
        opacity: Number((0.68 + pulse * 0.28).toFixed(2)),
      },
      geometry: { type: 'Point', coordinates: [neo.subEarthLon, neo.subEarthLat] },
    });
  });

  // 3. Expanding Atmospheric Bolide Shockwave Rings (NASA CNEOS Fireballs)
  const fireballs = (spaceWeather.fireballs ?? []).slice(0, 6);
  fireballs.forEach((fb, idx) => {
    const phase = ((animSeconds * 0.48 + idx * 0.27) % 1 + 1) % 1;
    const maxRadiusDeg = Math.min(8.5, 2.8 + Math.log10(Math.max(1, fb.energyKt * 10)) * 2.2);
    const radiusDeg = Math.max(1.1, phase * maxRadiusDeg);
    const ring = buildSphericalCapRing(fb.latitude, fb.longitude, radiusDeg, 40);
    const segs = splitAtAntimeridian(ring);
    if (segs.length > 0) {
      trailFeatures.push({
        type: 'Feature',
        properties: {
          id: `kinetic-bolide-ring-${fb.id}`,
          eventId: fb.id,
          kind: 'bolide-shockwave',
          color: phase < 0.35 ? '#fef08a' : '#f97316',
          width: Number((2.2 - phase * 1.1).toFixed(2)),
          opacity: Number(((1 - phase) * 0.82).toFixed(3)),
        },
        geometry: { type: 'MultiLineString', coordinates: segs },
      });
    }
  });

  // 4. Radiant Shooting-Star Meteor Streaks from Active IAU Showers
  const showers = (spaceWeather.meteorShowers ?? []).slice(0, 3);
  showers.forEach((ms, sIdx) => {
    // 3 staggered shooting stars radiating outward per active meteor shower
    for (let ray = 0; ray < 3; ray++) {
      const cycle = ((animSeconds * 0.72 + sIdx * 0.41 + ray * 0.33) % 1 + 1) % 1;
      // Active streak during first 65% of cycle, brief pause for realistic meteor cadence
      if (cycle > 0.68) continue;
      const p = cycle / 0.68;
      const angle = (ray * 2.094 + sIdx * 1.05 + Math.floor(animSeconds * 0.72 + ray * 0.33) * 0.75);
      const startDist = 2.5 + p * 14;
      const endDist = startDist + 6.5;

      const cosLat = Math.max(0.28, Math.cos(ms.radiantLat * DEG2RAD));
      const lat1 = Math.max(-82, Math.min(82, ms.radiantLat + Math.sin(angle) * startDist));
      const lon1 = normalizeLon(ms.radiantLon + (Math.cos(angle) * startDist) / cosLat);
      const lat2 = Math.max(-82, Math.min(82, ms.radiantLat + Math.sin(angle) * endDist));
      const lon2 = normalizeLon(ms.radiantLon + (Math.cos(angle) * endDist) / cosLat);

      const segs = splitAtAntimeridian([
        [Number(lon1.toFixed(2)), Number(lat1.toFixed(2))],
        [Number(lon2.toFixed(2)), Number(lat2.toFixed(2))],
      ]);
      if (segs.length > 0) {
        const fade = Math.sin(p * Math.PI);
        trailFeatures.push({
          type: 'Feature',
          properties: {
            id: `kinetic-meteor-${ms.id}-${ray}`,
            eventId: `meteor-${ms.id}`,
            kind: 'meteor-streak',
            color: '#e9d5ff',
            width: 2.1,
            opacity: Number((fade * 0.88).toFixed(3)),
          },
          geometry: { type: 'MultiLineString', coordinates: segs },
        });
        tracerFeatures.push({
          type: 'Feature',
          properties: {
            id: `kinetic-meteor-head-${ms.id}-${ray}`,
            eventId: `meteor-${ms.id}`,
            kind: 'meteor-head',
            color: '#ffffff',
            radius: 2.8,
            opacity: Number((fade * 0.95).toFixed(3)),
          },
          geometry: { type: 'Point', coordinates: [Number(lon2.toFixed(2)), Number(lat2.toFixed(2))] },
        });
      }
    }
  });

  return {
    trails: { type: 'FeatureCollection', features: trailFeatures },
    tracers: { type: 'FeatureCollection', features: tracerFeatures },
  };
}

export interface GuidedSpaceTourStop {
  id: string;
  stepNumber: number;
  title: string;
  subtitle: string;
  description: string;
  lat: number;
  lon: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

/**
 * Builds a 5-stop interactive Cinematic Space & Earth Guided Tour tailored to live telemetry.
 */
export function buildGuidedSpaceTourStops(
  spaceWeather: SpaceWeatherData | null,
  userLocation: GeoLocation | null
): GuidedSpaceTourStop[] {
  const kp = spaceWeather?.kpIndex ?? 2.0;
  const ovalLat = spaceWeather?.auroraOvalLatitudeDeg ?? computeAuroraOvalMinLatitude(kp);
  const iss = spaceWeather?.iss;
  const closestNeo = spaceWeather?.nearEarthAsteroids?.[0];

  const stops: GuidedSpaceTourStop[] = [
    {
      id: 'planetary-shield',
      stepNumber: 1,
      title: 'Terre, Nuages & Bouclier Magnétique',
      subtitle: `Kp ${kp.toFixed(1)} · Vent solaire ${spaceWeather?.solarWindSpeedKms ?? 420} km/s · Nuages mondiaux`,
      description:
        'Vue orbitale complète : le vent solaire frappe la magnétosphère côté jour tandis que les systèmes nuageux et thermiques circulent autour du globe.',
      lat: 20,
      lon: 10,
      zoom: 1.55,
      pitch: 14,
      bearing: 0,
    },
    {
      id: 'aurora-borealis',
      stepNumber: 2,
      title: 'Rideaux d’Aurores Boréales en direct',
      subtitle: `Ovale polaire actif vers ~${ovalLat.toFixed(0)}° N · Ligne d’horizon pointillée`,
      description:
        'Les électrons solaires guidés par les lignes magnétiques illuminent la haute atmosphère entre 100 et 300 km d’altitude au-dessus du Grand Nord.',
      lat: Math.min(70, ovalLat + 1),
      lon: 16,
      zoom: 2.35,
      pitch: 38,
      bearing: -12,
    },
  ];

  if (iss) {
    stops.push({
      id: 'iss-live-orbit',
      stepNumber: stops.length + 1,
      title: 'Station Spatiale Internationale (ISS)',
      subtitle: `Altitude ${iss.altitudeKm} km · ${iss.velocityKmh.toLocaleString('fr-FR')} km/h`,
      description:
        'Suivi orbital en temps réel : l’ISS boucle un tour de Terre en 93 minutes. Le cercle bleu pointillé délimite sa visibilité depuis le sol.',
      lat: iss.latitude,
      lon: iss.longitude,
      zoom: 2.65,
      pitch: 36,
      bearing: 18,
    });
  }

  if (closestNeo) {
    stops.push({
      id: 'closest-asteroid',
      stepNumber: stops.length + 1,
      title: `Astéroïde géocroiseur ${closestNeo.name}`,
      subtitle: `Approche sûre à ${closestNeo.distanceLd.toFixed(2)} DL (${closestNeo.distanceKm.toLocaleString('fr-FR')} km) · ${closestNeo.velocityKms} km/s`,
      description:
        'Trajectoire de survol suivie par le JPL CNEOS de la NASA : l’impulsion lumineuse illustre sa vitesse relative sans aucun risque d’impact.',
      lat: closestNeo.subEarthLat,
      lon: closestNeo.subEarthLon,
      zoom: 2.35,
      pitch: 32,
      bearing: -18,
    });
  }

  const targetLat = userLocation?.latitude ?? 46.6;
  const targetLon = userLocation?.longitude ?? 2.4;
  const targetName = userLocation?.name ?? 'Europe & France';

  stops.push({
    id: 'earth-impact-home',
    stepNumber: stops.length + 1,
    title: `Impact concret au sol · ${targetName}`,
    subtitle: 'Couverture nuageuse locale, précision GPS & observation du ciel',
    description:
      'Synthèse locale combinant vos nuages en temps réel, la visibilité des passages orbitaux, des étoiles filantes et la stabilité GPS/réseau.',
    lat: targetLat,
    lon: targetLon,
    zoom: userLocation ? 4.4 : 3.4,
    pitch: 42,
    bearing: 0,
  });

  return stops;
}
