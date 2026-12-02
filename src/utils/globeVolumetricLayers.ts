import type { CustomLayerInterface } from 'maplibre-gl';
import {
  buildFullSphereGlobeMesh,
  buildGlobeShellMesh,
  WIND_3D_FLOATS_PER_VERTEX,
  type GlobeShellMesh,
  type PackedAtmosphericTexture,
  type VolumetricSunVector,
  type Wind3dStreamlineGeometry,
} from './volumetricAtmosphere';
import {
  projectGlobeVec3ToScreen,
  sampleSolarWindParticles3d,
  writeHoveredBolideFireballParticles,
  SOLAR_PARTICLE_FLOATS_PER_VERTEX,
  SPACE_3D_FLOATS_PER_VERTEX,
  type HoveredBolide3dGeometry,
  type Space3dAnchor,
  type Space3dLineGeometry,
} from './space3dGeometry';
import type { OceanCurrentStreamlineGeometry } from './oceanographyMath';
import {
  computeSatelliteBlendWeight,
  type PackedSatelliteCloudAtlas,
} from './satelliteCloudAtlas';

export interface ProjectedSpaceAnchor {
  anchor: Space3dAnchor;
  x: number;
  y: number;
}

export interface Space3dSharedState {
  enabled: boolean;
  timeSec: number;
  zoom: number;
  opacity: number;
  geometry: Space3dLineGeometry | null;
  geometryVersion: number;
  /** Lightweight dynamically rendered real 3D trajectory for the currently hovered/selected bolide */
  hoveredBolide?: HoveredBolide3dGeometry | null;
  hoveredBolideVersion?: number;
  /** Zero-latency DOM callback invoked directly from WebGL render pass with exact 3D-projected screen coords */
  onProjectAnchors?: (projected: ProjectedSpaceAnchor[]) => void;
}

export interface Wind3dSharedState {
  enabled: boolean;
  timeSec: number;
  zoom: number;
  opacity: number;
  geometry: Wind3dStreamlineGeometry | null;
  geometryVersion: number;
}

export interface OceanCurrents3dSharedState {
  enabled: boolean;
  timeSec: number;
  zoom: number;
  opacity: number;
  geometry: OceanCurrentStreamlineGeometry | null;
  geometryVersion: number;
}

export interface VolumetricSharedState {
  sunVec: VolumetricSunVector;
  zoom: number;
  timeSec: number;
  /** Strictly tied to forecast timeline hours (0, 1, 2...): clouds NEVER move unless forecast time advances! */
  forecastHourOffset: number;
  cloudOpacity: number;
  cloudEnabled: boolean;
  /** When true, real 15 km ECCC GeoMet cloud tiles carry primary cloud structure and this 3D pass adds solar ground shadow + orbital twilight relief */
  hasRealCloudTiles?: boolean;
  depthOpacity: number;
  depthEnabled: boolean;
  liveAnimations: boolean;
  isSoftwareGl: boolean;
  textureData: PackedAtmosphericTexture | null;
  textureVersion: number;
  /** Live 1024x1024 SSEC/NOAA GeoColor global satellite atlas (R=IR, G=Visible, B=VisMask, A=CMORPH2 Precip) */
  satAtlas?: PackedSatelliteCloudAtlas | null;
  satAtlasVersion?: number;
}

const COMMON_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 a_pos;

uniform mat4 u_main_matrix;
uniform mat4 u_fallback_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;
uniform float u_elevation_m;

out vec2 v_mercator;
out vec3 v_sphere_pos;
out float v_horizon_dot;

const float PI = 3.14159265359;
const float GLOBE_RADIUS = 6371008.8;

void main() {
  float sphericalX = a_pos.x * PI * 2.0 + PI;
  float t = exp(PI - a_pos.y * PI * 2.0);
  float t2 = t * t;
  float denom = t2 + 1.0;
  float sinLat = (t2 - 1.0) / denom;
  float cosLat = (2.0 * t) / denom;

  vec3 unitSphere = vec3(
    sin(sphericalX) * cosLat,
    sinLat,
    cos(sphericalX) * cosLat
  );
  vec3 elevatedSphere = unitSphere * (1.0 + u_elevation_m / GLOBE_RADIUS);

  v_mercator = a_pos;
  v_sphere_pos = unitSphere;

  vec4 globePos = u_main_matrix * vec4(elevatedSphere, 1.0);
  float hDot = dot(elevatedSphere, u_clipping_plane.xyz) + u_clipping_plane.w;
  v_horizon_dot = u_transition > 0.1 ? hDot : 1.0;
  globePos.z = (1.0 - hDot) * globePos.w;

  if (u_transition > 0.999) {
    gl_Position = globePos;
  } else if (u_transition < 0.001) {
    gl_Position = u_main_matrix * vec4(a_pos, 0.0, 1.0);
  } else {
    vec4 flatPos = u_fallback_matrix * vec4(a_pos, 0.0, 1.0);
    gl_Position = mix(flatPos, globePos, u_transition);
  }
}
`;

// Closed Full-Sphere Vertex Shader (+90°N to -90°S, ZERO +-85.05° Web Mercator polar hole!)
// Input a_pos = (lonU in [0..1] for -180°..+180°, latV in [0..1] for +90°N..-90°S)
const FULL_SPHERE_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 a_pos;

uniform mat4 u_main_matrix;
uniform mat4 u_fallback_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;
uniform float u_elevation_m;
uniform float u_world_offset;

out vec2 v_mercator;
out vec2 v_merc_pos;
out vec3 v_sphere_pos;
out float v_horizon_dot;

const float PI = 3.14159265359;
const float GLOBE_RADIUS = 6371008.8;

void main() {
  float sphericalX = a_pos.x * PI * 2.0 + PI;
  float latRad = (0.5 - a_pos.y) * PI;
  float cosLat = cos(latRad);
  float sinLat = sin(latRad);

  vec3 unitSphere = vec3(
    sin(sphericalX) * cosLat,
    sinLat,
    cos(sphericalX) * cosLat
  );
  // Smoothly taper elevation to exact surface (0 m) during Globe->Mercator zoom transition
  // so clouds and Earth lighting stay 100% locked to coastlines with zero parallax drift!
  float effElev = u_elevation_m * smoothstep(0.55, 0.99, u_transition);
  vec3 elevatedSphere = unitSphere * (1.0 + effElev / GLOBE_RADIUS);

  v_mercator = a_pos;
  v_sphere_pos = unitSphere;

  vec4 globePos = u_main_matrix * vec4(elevatedSphere, 1.0);
  float hDot = dot(elevatedSphere, u_clipping_plane.xyz) + u_clipping_plane.w;
  v_horizon_dot = u_transition > 0.1 ? hDot : 1.0;
  globePos.z = (1.0 - hDot) * globePos.w;

  // Exact Web Mercator coordinates passed to fragment shader for pixel-exact zoomed-in lat/lon!
  float clampedLat = clamp(latRad, -1.4844222, 1.4844222);
  float mercY = 0.5 - log(tan(PI * 0.25 + clampedLat * 0.5)) / (2.0 * PI);
  vec2 mercPos = vec2(a_pos.x, clamp(mercY, 0.0, 1.0));
  v_merc_pos = mercPos;
  vec2 shiftedMercPos = vec2(mercPos.x + u_world_offset, mercPos.y);

  if (u_transition > 0.999) {
    gl_Position = globePos;
  } else if (u_transition < 0.001) {
    gl_Position = u_main_matrix * vec4(shiftedMercPos, 0.0, 1.0);
  } else {
    vec4 flatPos = u_fallback_matrix * vec4(shiftedMercPos, 0.0, 1.0);
    gl_Position = mix(flatPos, globePos, u_transition);
  }
}
`;

// Pre-baked Seamless 512x512 Periodic Kolmogorov Meteorological Satellite Noise Texture (generated ONCE in ~14ms!)
// Packs 4 crisp world-locked meteorological channels (synoptic FBM, cellular cumulus, high-freq satellite grain, wispy cirrus)
let cachedCloudNoiseRgba: Uint8Array | null = null;
const CLOUD_NOISE_SIZE = 512;

function hashTile2D(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const wx = ((ix % periodX) + periodX) % periodX;
  const wy = ((iy % periodY) + periodY) % periodY;
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const gx = u * px;
  const gy = v * py;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  // Quintic C2 smoothstep for zero grid-axis artifacts when zoomed in
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const n00 = hashTile2D(x0, y0, px, py, seed);
  const n10 = hashTile2D(x0 + 1, y0, px, py, seed);
  const n01 = hashTile2D(x0, y0 + 1, px, py, seed);
  const n11 = hashTile2D(x0 + 1, y0 + 1, px, py, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicWorleyBillow(u: number, v: number, period: number, seed: number): number {
  const gx = u * period;
  const gy = v * period;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  const fx = gx - cx;
  const fy = gy - cy;
  let minD2 = 2.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const rx = hashTile2D(cx + dx, cy + dy, period, period, seed);
      const ry = hashTile2D(cx + dx, cy + dy, period, period, seed + 97);
      const ddx = dx + rx * 0.78 - fx;
      const ddy = dy + ry * 0.78 - fy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.max(0, Math.min(1, 1.0 - Math.sqrt(minD2) * 0.96));
}

function getCloudNoiseTextureData(): Uint8Array {
  if (cachedCloudNoiseRgba) return cachedCloudNoiseRgba;
  const N = CLOUD_NOISE_SIZE;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // R: 4-octave Kolmogorov synoptic-to-mesoscale FBM (smooth cloud shields & breaks)
      const fbm =
        periodicValueNoise(u, v, 4, 4, 11) * 0.46 +
        periodicValueNoise(u, v, 8, 8, 29) * 0.28 +
        periodicValueNoise(u, v, 16, 16, 47) * 0.16 +
        periodicValueNoise(u, v, 32, 32, 67) * 0.10;
      // G: Crisp satellite cumulus & marine stratocumulus cellular texture
      const cumulus =
        periodicWorleyBillow(u, v, 10, 71) * 0.48 +
        periodicWorleyBillow(u, v, 20, 113) * 0.34 +
        periodicValueNoise(u, v, 40, 40, 137) * 0.18;
      // B: High-frequency powdery satellite cloud-top micro-structure (stays crisp on deep zoom!)
      const fine =
        periodicValueNoise(u, v, 24, 24, 151) * 0.44 +
        periodicValueNoise(u, v, 48, 48, 193) * 0.34 +
        periodicValueNoise(u, v, 96, 96, 211) * 0.22;
      // A: Soft elongated cirrus & frontal veil (gentle natural bands without sharp dark worms)
      const cirrus =
        periodicValueNoise(u, v, 6, 12, 227) * 0.50 +
        periodicValueNoise(u, v, 14, 28, 269) * 0.32 +
        periodicValueNoise(u, v, 28, 56, 307) * 0.18;

      const idx = (y * N + x) * 4;
      data[idx] = Math.round(Math.max(0, Math.min(1, fbm)) * 255);
      data[idx + 1] = Math.round(Math.max(0, Math.min(1, cumulus)) * 255);
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, fine)) * 255);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, cirrus)) * 255);
    }
  }
  cachedCloudNoiseRgba = data;
  return data;
}

// Photorealistic NOAA GeoColor Real-Time Satellite + RK2 Cyclonic-Curl Advected Cloud Shader:
// - At Direct (t = 0h): 100% anchored to real live SSEC/NOAA GOES-19 + GOES-18 + Meteosat + Himawari mosaic
//   (IR 10.7um + Daytime Visible marine stratocumulus + CMORPH2 convective rain cores)
// - Across Forecast Time (t > 0h): 2-step RK2 advection along real wind + Coriolis pressure-gradient cyclonic curl
//   morphing smoothly into the evolving Open-Meteo hourly forecast (genuine cyclone spin, frontal shear, & growth/dissipation!)
// - Seamless polar transition (|lat| > 60°) via distortion-free 3D triplanar noise (ZERO seams or polar streaks!)
const VOLUMETRIC_CLOUDS_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_mercator;
in vec2 v_merc_pos;
in vec3 v_sphere_pos;
in float v_horizon_dot;

uniform sampler2D u_wx_tex;
uniform sampler2D u_noise_tex;
uniform sampler2D u_wind_tex;
uniform sampler2D u_reg_wx_tex;
uniform sampler2D u_sat_tex;
uniform vec4 u_reg_bounds; // (west, south, east, north) in degrees
uniform float u_has_reg;
uniform float u_has_sat;
uniform float u_sat_blend;
uniform vec3 u_sun_dir;
uniform float u_time;
uniform float u_opacity;
uniform float u_real_tile_fade;
uniform float u_shell_norm;
uniform float u_shell_weight;
uniform float u_transition;
uniform float u_zoom;

out vec4 fragColor;

const float PI = 3.14159265359;
const float RAD2DEG = 57.2957795131;

// Variance-preserving 3D Triplanar Spherical Noise Sampler (100% distortion-free Equator to +-90° poles!)
vec4 sampleTriplanarNoise(vec3 p, float freq, vec2 offset) {
  vec3 w = pow(abs(p), vec3(4.0));
  w /= max(1e-5, w.x + w.y + w.z);
  vec4 tx = texture(u_noise_tex, p.yz * freq + offset);
  vec4 ty = texture(u_noise_tex, p.xz * freq + offset);
  vec4 tz = texture(u_noise_tex, p.xy * freq + offset);
  vec4 blended = tx * w.x + ty * w.y + tz * w.z;
  float invStd = inversesqrt(max(0.34, dot(w, w)));
  return clamp(vec4(0.5) + (blended - vec4(0.5)) * invStd, 0.0, 1.0);
}

// Convert any 3D unit sphere point into exact Web Mercator [0..1]x[0..1] UV matching SSEC/MapLibre tiles
vec2 sphereToMercatorUv(vec3 p) {
  float lonNorm = fract(atan(p.x, p.z) / (2.0 * PI) + 0.5);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  float clampedLat = clamp(lat, -1.4844222, 1.4844222);
  float mercY = 0.5 - log(tan(PI * 0.25 + clampedLat * 0.5)) / (2.0 * PI);
  return vec2(lonNorm, clamp(mercY, 0.002, 0.998));
}

// Convert any 3D unit sphere point into equirectangular [0..1]x[0..1] UV for Open-Meteo u_wx_tex / u_wind_tex
vec2 sphereToEqUv(vec3 p) {
  float lonNorm = fract(atan(p.x, p.z) / (2.0 * PI) + 0.5);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  return vec2(lonNorm, clamp(0.5 - lat / PI, 0.002, 0.998));
}

// Physical 3D tangent velocity combining real Open-Meteo wind + Coriolis geostrophic pressure-gradient curl!
// Produces authentic counter-clockwise cyclone swirl in Northern Hemisphere & clockwise swirl in Southern Hemisphere.
vec3 sampleAtmosphericFlow3D(vec3 p) {
  vec2 uv = sphereToEqUv(p);
  vec2 windUv = (texture(u_wind_tex, uv).rg - 0.5) * 2.0;

  // Geostrophic pressure gradient -> Coriolis cyclonic swirl around real low-pressure systems!
  vec2 du = vec2(1.0 / 160.0, 0.0);
  vec2 dv = vec2(0.0, 1.0 / 80.0);
  float pE = texture(u_wx_tex, vec2(fract(uv.x + du.x), uv.y)).g;
  float pW = texture(u_wx_tex, vec2(fract(uv.x - du.x), uv.y)).g;
  float pN = texture(u_wx_tex, vec2(uv.x, clamp(uv.y - dv.y, 0.004, 0.996))).g;
  float pS = texture(u_wx_tex, vec2(uv.x, clamp(uv.y + dv.y, 0.004, 0.996))).g;
  vec2 gradP = vec2(pE - pW, pN - pS);

  // Coriolis parameter f ~ sin(lat) = p.y: rotates flow tangentially around low/high centers
  float coriolisSign = clamp(p.y * 4.5, -1.0, 1.0);
  vec2 curlUv = vec2(-gradP.y, gradP.x) * (coriolisSign * 5.2);

  vec2 totalUv = windUv + curlUv;

  float poleDamp = smoothstep(0.996, 0.90, abs(p.y));
  vec2 horiz = vec2(p.z, -p.x);
  float hLen = max(1e-4, length(horiz));
  vec3 eastVec = vec3(horiz.x / hLen, 0.0, horiz.y / hLen);
  vec3 northVec = vec3(-p.x * p.y / hLen, hLen, -p.z * p.y / hLen);

  // ~0.0095 rad/hr (~60 km/hr at unit wind) matches real synoptic cloud & jet-stream propagation speed!
  return (eastVec * totalUv.x + northVec * totalUv.y) * (0.0095 * poleDamp);
}

// 2-step Runge-Kutta (RK2) curved backward advection along real wind + cyclonic curl streamlines
vec3 advectBackRK2(vec3 p, float dtHours) {
  if (abs(dtHours) < 1e-4) return p;
  vec3 v1 = sampleAtmosphericFlow3D(p);
  vec3 mid = normalize(p - v1 * (dtHours * 0.5));
  vec3 v2 = sampleAtmosphericFlow3D(mid);
  return normalize(p - v2 * dtHours);
}

// Multi-scale forecast cloud texture (used for polar regions >65° AND future forecast evolution >+6h)
vec2 sampleForecastCloudOctaves3D(vec3 p, float zoomLevel, float windSpd) {
  // Curved cyclonic shear warp so forecast clouds form wispy frontal commas instead of round blobs
  vec4 nSyn = sampleTriplanarNoise(p, 1.75, vec2(0.0));
  vec3 shearWarp = (nSyn.rgb - 0.5) * 0.032;
  vec3 pw = normalize(p + shearWarp);

  vec4 nMeso = sampleTriplanarNoise(pw, 5.2, vec2(0.13, -0.09));
  vec4 nFine = sampleTriplanarNoise(pw, 15.5, vec2(0.31, -0.19));
  vec4 nMicro = sampleTriplanarNoise(p, 44.0, vec2(-0.17, 0.43));
  float microW = smoothstep(2.4, 7.2, zoomLevel) * 0.26;

  float fbmDeck = nSyn.r * 0.36 + nMeso.r * 0.36 + nFine.b * 0.28;
  float cirrusStreaks = mix(nMeso.a, nFine.a, 0.46);
  float stratocumulus = mix(nMeso.g, nFine.g, 0.52);

  float windStreakMix = clamp(windSpd * 0.90, 0.16, 0.52);
  float broadDeck = mix(mix(fbmDeck, stratocumulus, 0.44), cirrusStreaks, windStreakMix);
  broadDeck += (nMicro.b - 0.5) * microW;

  float coldTop =
    nMeso.g * 0.32 +
    nFine.g * 0.30 +
    nFine.b * 0.24 +
    nMeso.a * 0.14 +
    (nMicro.b - 0.5) * (microW * 1.15);

  return vec2(
    clamp((broadDeck - 0.17) / 0.65, 0.0, 1.0),
    clamp((coldTop - 0.22) / 0.58, 0.0, 1.0)
  );
}

// Dual-phase RK2 cyclonic-curl advected forecast cloud field (continuous fluid swirl with zero stretching!)
vec2 sampleAdvectedForecastField(vec3 nPos, float windSpd, float forecastHours, float zoomLevel) {
  float cycleHours = 7.0;
  float p0 = fract(forecastHours / cycleHours);
  float p1 = fract(forecastHours / cycleHours + 0.5);
  float tri = abs(2.0 * p0 - 1.0);
  float flowBlend = tri * tri * (3.0 - 2.0 * tri);

  vec3 pos0 = advectBackRK2(nPos, (p0 - 0.5) * 4.5);
  vec3 pos1 = advectBackRK2(nPos, (p1 - 0.5) * 4.5);

  vec2 f0 = sampleForecastCloudOctaves3D(pos0, zoomLevel, windSpd);
  vec2 f1 = sampleForecastCloudOctaves3D(pos1, zoomLevel, windSpd);
  return mix(f0, f1, flowBlend);
}

// Extract authentic NOAA GeoColor cloud (density, topHeight, satPrecip) from live 1024px satellite atlas!
vec3 sampleGeoColorSatellite(vec3 p, float macroCover, float solarDot, float zoomLevel) {
  vec2 satUv = sphereToMercatorUv(p);
  vec4 sat = texture(u_sat_tex, satUv);
  float satIr = sat.r;       // Real live Global IR 10.7um (cold cloud tops = bright)
  float satVis = sat.g;      // Real live Daytime Visible (crisp marine stratocumulus & cumulus)
  float satVisMask = sat.b;  // Valid sunlit visible mask
  float satPrecip = sat.a;   // Real live NOAA CMORPH2 satellite precipitation core

  // Physical latitude clear-sky IR surface baseline:
  // Warm tropical oceans (~0.20) vs cold high-latitude land/snow (~0.56) -> prevents cold ground from looking like fog!
  float absY = abs(p.y);
  float clearIrBase = mix(0.22, 0.56, smoothstep(0.32, 0.88, absY));
  // Lower threshold slightly where Open-Meteo confirms real clouds, raise slightly over confirmed dry clear skies
  float adaptiveBase = clearIrBase + (0.42 - macroCover) * 0.14;

  // Crisp IR cloud cover (high cirrus, mid-level fronts, cold cyclonic comma heads & cumulonimbus)
  float irCloud = smoothstep(adaptiveBase, adaptiveBase + 0.34, satIr);
  // Extra punch for deep cold convective cloud tops (bright white in GOES GeoColor!)
  float irColdTop = smoothstep(adaptiveBase + 0.22, min(0.96, adaptiveBase + 0.56), satIr);

  // Daytime Visible extraction: captures razor-sharp low warm marine stratocumulus decks (Peru/Chile/California)
  // that IR misses, while macroCover gating keeps dry bright deserts (Sahara/Andes) crystal clear!
  float sunDayMask = smoothstep(-0.08, 0.18, solarDot) * satVisMask;
  float visThresh = mix(0.46, 0.24, clamp(macroCover * 1.15 + 0.20, 0.0, 1.0));
  float visCloud = smoothstep(visThresh, visThresh + 0.38, satVis) * sunDayMask;

  // Combine IR + Daytime Visible + CMORPH2 convective precipitation cores (guarantees clouds match satellite rain!)
  float density = max(irCloud, visCloud * 0.94);
  density = max(density, smoothstep(0.08, 0.45, satPrecip) * 0.92);

  // Subtle sub-pixel micro-detail sharpening when zoomed in (keeps 1024px satellite razor-sharp at city zoom!)
  float zoomDetailW = smoothstep(2.6, 6.8, zoomLevel);
  if (zoomDetailW > 0.01 && density > 0.03 && density < 0.98) {
    vec4 micro = sampleTriplanarNoise(p, 36.0, vec2(0.19, -0.27));
    float edgeBand = 4.0 * density * (1.0 - density);
    density = clamp(density + (micro.g - 0.48) * 0.24 * zoomDetailW * edgeBand, 0.0, 1.0);
  }

  float topHeight = clamp(
    irColdTop * 0.65 +
    visCloud * 0.28 +
    smoothstep(0.10, 0.65, satPrecip) * 0.42,
    0.0,
    1.0
  );

  return vec3(density, topHeight, satPrecip);
}

void main() {
  // Strict front-hemisphere clip so back-side fragments never ghost around the limb
  if (u_transition > 0.3 && v_horizon_dot < 0.0) {
    discard;
  }

  // Pixel-exact 3D sphere position & lat/lon across BOTH 3D Globe (true poles via atan) AND 2D flat Mercator!
  vec3 nPosGlobe = normalize(v_sphere_pos);
  float latGlobe = asin(clamp(nPosGlobe.y, -1.0, 1.0));
  float lonGlobeNorm = atan(nPosGlobe.x, nPosGlobe.z) / (2.0 * PI) + 0.5;

  float tMerc = exp(PI * (1.0 - 2.0 * clamp(v_merc_pos.y, 0.0004, 0.9996)));
  float tMerc2 = tMerc * tMerc;
  float latMerc = asin(clamp((tMerc2 - 1.0) / (tMerc2 + 1.0), -1.0, 1.0));
  float lonMercNorm = v_merc_pos.x;
  float lonMercRad = (lonMercNorm - 0.5) * 2.0 * PI;
  vec3 nPosMerc = vec3(sin(lonMercRad) * cos(latMerc), sin(latMerc), cos(lonMercRad) * cos(latMerc));

  float globeBlend = smoothstep(0.15, 0.85, u_transition);
  vec3 nPos = normalize(mix(nPosMerc, nPosGlobe, globeBlend));
  float lat = asin(clamp(nPos.y, -1.0, 1.0));
  float lonNorm = globeBlend > 0.5 ? lonGlobeNorm : lonMercNorm;

  float latDeg = lat * RAD2DEG;
  float lonDeg = (lonNorm - 0.5) * 360.0;
  float absLatDeg = abs(latDeg);

  float polarKeep = smoothstep(79.5, 83.8, absLatDeg);
  float effectiveFade = max(u_real_tile_fade, polarKeep);
  if (effectiveFade < 0.01) discard;

  // Sample real Open-Meteo forecast cloud cover, pressure, wind & precipitation
  vec4 synWarpA = sampleTriplanarNoise(nPos, 2.0, vec2(0.13, 0.37));
  vec4 synWarpB = sampleTriplanarNoise(nPos, 4.4, vec2(0.61, 0.19));
  vec3 synOffset = vec3(
    (synWarpA.r - 0.5) * 0.044 + (synWarpB.a - 0.5) * 0.016,
    (synWarpA.g - 0.5) * 0.040 + (synWarpB.r - 0.5) * 0.014,
    (synWarpA.a - 0.5) * 0.044 + (synWarpB.g - 0.5) * 0.016
  );
  vec3 warpedSphere = normalize(nPos + synOffset);
  vec2 eqUvWarped = sphereToEqUv(warpedSphere);
  vec2 eqUvDirect = vec2(lonNorm, clamp(0.5 - lat / PI, 0.002, 0.998));

  vec4 wx = texture(u_wx_tex, eqUvWarped);
  vec4 windSamp = texture(u_wind_tex, eqUvDirect);

  float macroCover = wx.r;
  float pressureNorm = wx.g;
  float energyBoost = wx.a;
  vec2 windUvNorm = (windSamp.rg - 0.5) * 2.0;
  float precipNorm = windSamp.b;
  float cloudThick = windSamp.a;

  // Seamlessly blend in dedicated high-resolution regional Open-Meteo grid when zoomed in
  if (u_has_reg > 0.5) {
    float regU = (lonDeg - u_reg_bounds.x) / max(0.001, u_reg_bounds.z - u_reg_bounds.x);
    float regV = (u_reg_bounds.w - latDeg) / max(0.001, u_reg_bounds.w - u_reg_bounds.y);
    if (regU > 0.0 && regU < 1.0 && regV > 0.0 && regV < 1.0) {
      float edgeW =
        smoothstep(0.0, 0.14, regU) * smoothstep(1.0, 0.86, regU) *
        smoothstep(0.0, 0.14, regV) * smoothstep(1.0, 0.86, regV);
      vec4 regSamp = texture(u_reg_wx_tex, vec2(regU, regV));
      macroCover = mix(macroCover, regSamp.r, edgeW);
      precipNorm = mix(precipNorm, regSamp.g, edgeW);
      windUvNorm = mix(windUvNorm, (regSamp.ba - 0.5) * 2.0, edgeW);
    }
  }

  float lowP = clamp((0.58 - pressureNorm) * 2.4, 0.0, 1.0);
  float convective = clamp(energyBoost * 0.90 + precipNorm * 0.95, 0.0, 1.0);
  float limbFade = u_transition > 0.3 ? smoothstep(0.0, 0.085, v_horizon_dot) : 1.0;

  float forecastHours = u_time;
  vec3 sunDir = normalize(u_sun_dir);
  float solarDot = dot(nPos, sunDir);
  float windSpd = length(windUvNorm);

  // 1. Forecast cloud field (RK2 wind + Coriolis cyclonic curl advected — drives poles & future hours >+6h)
  vec2 fcSample = sampleAdvectedForecastField(nPos, windSpd, forecastHours, u_zoom);
  float fcVeilThresh = 0.77 - macroCover * 0.65 - lowP * 0.04;
  float fcVeil = smoothstep(fcVeilThresh, fcVeilThresh + 0.32, fcSample.x);
  float fcCoreThresh = 0.73 - macroCover * 0.45 - precipNorm * 0.16 - convective * 0.08;
  float fcCore = smoothstep(fcCoreThresh, fcCoreThresh + 0.28, mix(fcSample.x, fcSample.y, 0.68));
  float fcDensity = clamp(fcVeil * 0.56 + fcCore * 0.58, 0.0, 1.0);
  float fcTopHeight = clamp(fcCore * 0.70 + fcSample.y * 0.25 + precipNorm * 0.22, 0.0, 1.0);
  if (macroCover < 0.06) {
    fcDensity = 0.0;
  }

  // 2. Real Live NOAA/SSEC Global Geostationary Satellite Cloud Field (advected smoothly by RK2 curl flow as time advances!)
  // Smoothly fades out across 58°-73° latitude so polar regions remain 100% seamless with zero geostationary limb seams!
  float satLatMask = 1.0 - smoothstep(58.0, 73.0, absLatDeg);
  float satWeight = u_has_sat * u_sat_blend * satLatMask;

  float density = fcDensity;
  float topHeight = fcTopHeight;
  float satPrecipCore = 0.0;

  if (satWeight > 0.01) {
    // Advect real live satellite clouds forward along real RK2 wind + cyclonic curl streamlines!
    // Clamp max displacement so satellite imagery glides organically as it hands off into the Open-Meteo forecast.
    float advectDt = clamp(forecastHours, -6.0, 10.0);
    vec3 satAdvPos = advectBackRK2(nPos, advectDt);
    vec3 satRes = sampleGeoColorSatellite(satAdvPos, macroCover, solarDot, u_zoom);
    float satDensity = satRes.x;
    float satTop = satRes.y;
    satPrecipCore = satRes.z;

    // As forecast evolves past +1h, gently modulate advected satellite clouds by real forecast macroCover changes
    // so new fronts genuinely grow and clearing skies genuinely break up!
    float evolveFactor = smoothstep(0.5, 10.0, abs(forecastHours));
    float evolvedSatDensity = mix(satDensity, satDensity * smoothstep(0.05, 0.45, macroCover) + fcDensity * 0.42, evolveFactor * 0.55);

    density = mix(fcDensity, clamp(evolvedSatDensity, 0.0, 1.0), satWeight);
    topHeight = mix(fcTopHeight, satTop, satWeight);
  }

  if (density < 0.016) discard;

  // 3. Subtle Physical Solar Cloud-Top 3D Self-Shadow Relief (gives realistic towering GOES-19 cumulonimbus depth!)
  float topShadow = 0.0;
  if (satWeight > 0.25 && solarDot > -0.05) {
    vec3 sunTangent = normalize(sunDir - nPos * solarDot + vec3(1e-4));
    vec3 sunStepPos = normalize(advectBackRK2(nPos, clamp(forecastHours, -6.0, 10.0)) + sunTangent * 0.0038);
    float sunSideIr = texture(u_sat_tex, sphereToMercatorUv(sunStepPos)).r;
    float centerIr = texture(u_sat_tex, sphereToMercatorUv(advectBackRK2(nPos, clamp(forecastHours, -6.0, 10.0)))).r;
    // Higher cloud toward the sun casts subtle cool shadow on the lee side, sunlit edge glows brighter!
    topShadow = clamp((centerIr - sunSideIr) * 2.4, -0.20, 0.20) * smoothstep(-0.05, 0.35, solarDot);
  }

  // 4. Authentic NOAA NESDIS GeoColor Palette (Daytime pure photographic cloud white + Nighttime crisp IR blue-silver)
  float brightness = clamp(
    0.34 + topHeight * 0.56 + density * 0.16 + satPrecipCore * 0.16 + cloudThick * 0.08 + topShadow,
    0.22,
    1.0
  );

  // Daytime: crisp photographic GOES-19 white tops over soft cool-grey lower cloud undersides
  vec3 dayShadowRgb = vec3(0.74, 0.79, 0.86);
  vec3 dayBrightRgb = vec3(0.985, 0.992, 1.0);
  vec3 dayRgb = mix(dayShadowRgb, dayBrightRgb, brightness);

  // Subtle natural Rayleigh sunset tint strictly along the narrow solar terminator
  float twilightBand = exp(-pow((solarDot - 0.005) / 0.09, 2.0));
  dayRgb = mix(dayRgb, vec3(0.96, 0.87, 0.78), twilightBand * 0.16);

  // Nighttime NOAA GeoColor IR: authentic cool-blue/silver translucent clouds over glowing NASA VIIRS city lights
  vec3 nightLowRgb = vec3(0.28, 0.37, 0.49);
  vec3 nightHighRgb = vec3(0.78, 0.85, 0.94);
  vec3 nightRgb = mix(nightLowRgb, nightHighRgb, brightness);

  float daylight = smoothstep(-0.16, 0.22, solarDot);
  vec3 cloudRgb = mix(nightRgb, dayRgb, daylight);

  // Natural optical thickness: delicate translucent cirrus & stratocumulus breaks, dense opaque storm cores!
  float nightOpacityMul = mix(0.76, 1.0, daylight);
  float zoomFade = 1.0 - smoothstep(10.5, 15.5, u_zoom) * 0.32;
  float opticalAlpha = clamp(pow(density, 0.88) * 0.94 + topHeight * 0.14, 0.0, 0.95);
  float alpha = clamp(
    opticalAlpha *
      u_shell_weight *
      u_opacity *
      nightOpacityMul *
      effectiveFade *
      limbFade *
      zoomFade,
    0.0,
    0.93
  );
  if (alpha < 0.012) discard;

  fragColor = vec4(cloudRgb * alpha, alpha);
}
`;

// Real-time Volumetric 'Atmospheric Depth' lower-atmosphere pressure & density shader
const ATMOSPHERIC_DEPTH_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_mercator;
in vec3 v_sphere_pos;
in float v_horizon_dot;

uniform sampler2D u_wx_tex;
uniform vec3 u_sun_dir;
uniform float u_time;
uniform float u_opacity;
uniform float u_alt_norm;
uniform float u_shell_weight;
uniform float u_transition;
uniform float u_zoom;

out vec4 fragColor;

const float PI = 3.14159265359;

void main() {
  if (u_transition > 0.3 && v_horizon_dot < -0.015) {
    discard;
  }

  vec3 nPos = normalize(v_sphere_pos);
  vec2 eqUv = vec2(v_mercator.x, 0.5 - asin(clamp(nPos.y, -1.0, 1.0)) / PI);

  vec4 wxC = texture(u_wx_tex, eqUv);
  float pNorm = wxC.g;
  float rhoNorm = wxC.b;
  float windBoost = wxC.a;

  vec2 du = vec2(1.0 / 160.0, 0.0);
  vec2 dv = vec2(0.0, 1.0 / 80.0);
  float pE = texture(u_wx_tex, eqUv + du).g;
  float pW = texture(u_wx_tex, eqUv - du).g;
  float pN = texture(u_wx_tex, clamp(eqUv - dv, vec2(0.0, 0.01), vec2(1.0, 0.99))).g;
  float pS = texture(u_wx_tex, clamp(eqUv + dv, vec2(0.0, 0.01), vec2(1.0, 0.99))).g;
  float gradP = length(vec2(pE - pW, pN - pS)) * 11.5;
  float frontSignal = smoothstep(0.14, 0.70, gradP);

  float pAnom = (pNorm - 0.603) * 2.5;
  float lowStrength = clamp(-pAnom, 0.0, 1.0);
  float highStrength = clamp(pAnom, 0.0, 1.0);

  float scaleDecay = mix(2.35, 1.15, lowStrength) + rhoNorm * 0.55;
  float verticalWeight = exp(-u_alt_norm * scaleDecay);

  float atmHarmonic = 0.5 + 0.5 * (
    sin(nPos.x * 11.0 + nPos.y * 5.0 + u_time * 0.35) *
    cos(nPos.z * 11.0 - nPos.y * 6.0 - u_time * 0.28 + u_alt_norm * 2.6)
  );
  float wavePhase = sin(nPos.x * 16.0 + nPos.z * 16.0 - u_time * 1.25 + u_alt_norm * 4.2 + atmHarmonic * 1.8) * 0.5 + 0.5;
  float waveMod = 0.82 + 0.18 * mix(atmHarmonic, wavePhase, 0.55) * (0.45 + frontSignal * 0.55 + windBoost * 0.35);

  float grazing = u_transition > 0.3
    ? pow(1.0 - clamp(v_horizon_dot, 0.0, 1.0), 2.2)
    : 0.12;
  float limbMask = u_transition > 0.3 ? smoothstep(-0.015, 0.08, v_horizon_dot) : 1.0;

  vec3 sunDir = normalize(u_sun_dir);
  float solarDot = dot(nPos, sunDir);
  float daylight = clamp((solarDot + 0.32) / 0.68, 0.25, 1.0);
  float twilight = exp(-pow((solarDot - 0.02) / 0.18, 2.0));

  vec3 lowCol = mix(vec3(0.20, 0.42, 0.96), vec3(0.16, 0.84, 0.96), u_alt_norm);
  vec3 neutralCol = mix(vec3(0.24, 0.62, 0.98), vec3(0.45, 0.78, 1.0), u_alt_norm);
  vec3 highCol = mix(vec3(0.98, 0.74, 0.36), vec3(0.96, 0.88, 0.72), u_alt_norm);
  vec3 frontCol = vec3(0.68, 0.94, 1.0);

  vec3 col = neutralCol;
  col = mix(col, lowCol, lowStrength * 0.88);
  col = mix(col, highCol, highStrength * 0.80);
  col = mix(col, frontCol, frontSignal * 0.56);
  col = mix(col, vec3(1.0, 0.64, 0.38), twilight * (0.28 + grazing * 0.44));
  col *= daylight;

  float fieldStrength =
    0.15 * verticalWeight +
    lowStrength * 0.35 * (0.55 + 0.45 * u_alt_norm) +
    highStrength * 0.32 * verticalWeight +
    frontSignal * 0.40 * (0.45 + 0.55 * verticalWeight) +
    grazing * (0.60 + u_alt_norm * 0.42);

  float zoomFade = 1.0 - smoothstep(6.0, 10.5, u_zoom) * 0.62;
  float alpha = clamp(
    fieldStrength * u_shell_weight * waveMod * u_opacity * limbMask * zoomFade,
    0.0,
    0.64
  );
  if (alpha < 0.005) discard;

  fragColor = vec4(col * alpha, alpha);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    console.warn('[MétéoScope] WebGL shader compile warning:', log);
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    console.warn('[MétéoScope] WebGL program link warning:', log);
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

interface ShellGlResources {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  wxTex: WebGLTexture;
  noiseTex: WebGLTexture | null;
  windTex: WebGLTexture | null;
  regWxTex: WebGLTexture | null;
  satTex: WebGLTexture | null;
  hasReg: boolean;
  hasSat: boolean;
  regBounds: [number, number, number, number];
  indexCount: number;
  uploadedTexVersion: number;
  uploadedSatVersion: number;
  uniforms: {
    mainMatrix: WebGLUniformLocation | null;
    fallbackMatrix: WebGLUniformLocation | null;
    clippingPlane: WebGLUniformLocation | null;
    transition: WebGLUniformLocation | null;
    elevationM: WebGLUniformLocation | null;
    worldOffset: WebGLUniformLocation | null;
    wxTex: WebGLUniformLocation | null;
    noiseTex: WebGLUniformLocation | null;
    windTex: WebGLUniformLocation | null;
    regWxTex: WebGLUniformLocation | null;
    satTex: WebGLUniformLocation | null;
    regBounds: WebGLUniformLocation | null;
    hasReg: WebGLUniformLocation | null;
    hasSat: WebGLUniformLocation | null;
    satBlend: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    opacity: WebGLUniformLocation | null;
    realTileFade: WebGLUniformLocation | null;
    shellNorm: WebGLUniformLocation | null;
    shellWeight: WebGLUniformLocation | null;
    zoom: WebGLUniformLocation | null;
  };
}

function createShellResources(
  gl: WebGL2RenderingContext,
  fragSrc: string,
  shellUniformName: 'u_shell_norm' | 'u_alt_norm',
  mesh: GlobeShellMesh,
  attachCloudNoise = false,
  useFullSphere = false
): ShellGlResources | null {
  const program = linkProgram(
    gl,
    useFullSphere ? FULL_SPHERE_VERTEX_SHADER : COMMON_VERTEX_SHADER,
    fragSrc
  );
  if (!program) return null;

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ibo = gl.createBuffer();
  const wxTex = gl.createTexture();
  if (!vao || !vbo || !ibo || !wxTex) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(program, 'a_pos');
  if (posLoc >= 0) {
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  }

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, wxTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const initPixels = new Uint8Array([
    0, 154, 112, 24, 0, 154, 112, 24,
    0, 154, 112, 24, 0, 154, 112, 24,
  ]);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, initPixels);
  gl.bindTexture(gl.TEXTURE_2D, null);

  let noiseTex: WebGLTexture | null = null;
  let windTex: WebGLTexture | null = null;
  let regWxTex: WebGLTexture | null = null;
  let satTex: WebGLTexture | null = null;
  if (attachCloudNoise) {
    noiseTex = gl.createTexture();
    if (noiseTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        CLOUD_NOISE_SIZE,
        CLOUD_NOISE_SIZE,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        getCloudNoiseTextureData()
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    windTex = gl.createTexture();
    if (windTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, windTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const initWind = new Uint8Array([
        128, 128, 0, 0, 128, 128, 0, 0,
        128, 128, 0, 0, 128, 128, 0, 0,
      ]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, initWind);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    regWxTex = gl.createTexture();
    if (regWxTex) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, regWxTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const initReg = new Uint8Array([
        0, 0, 128, 128, 0, 0, 128, 128,
        0, 0, 128, 128, 0, 0, 128, 128,
      ]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, initReg);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    satTex = gl.createTexture();
    if (satTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, satTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const initSat = new Uint8Array([
        0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0,
      ]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, initSat);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
  }

  return {
    program,
    vao,
    vbo,
    ibo,
    wxTex,
    noiseTex,
    windTex,
    regWxTex,
    satTex,
    hasReg: false,
    hasSat: false,
    regBounds: [0, 0, 1, 1],
    indexCount: mesh.indexCount,
    uploadedTexVersion: -1,
    uploadedSatVersion: -1,
    uniforms: {
      mainMatrix: gl.getUniformLocation(program, 'u_main_matrix'),
      fallbackMatrix: gl.getUniformLocation(program, 'u_fallback_matrix'),
      clippingPlane: gl.getUniformLocation(program, 'u_clipping_plane'),
      transition: gl.getUniformLocation(program, 'u_transition'),
      elevationM: gl.getUniformLocation(program, 'u_elevation_m'),
      worldOffset: gl.getUniformLocation(program, 'u_world_offset'),
      wxTex: gl.getUniformLocation(program, 'u_wx_tex'),
      noiseTex: gl.getUniformLocation(program, 'u_noise_tex'),
      windTex: gl.getUniformLocation(program, 'u_wind_tex'),
      regWxTex: gl.getUniformLocation(program, 'u_reg_wx_tex'),
      satTex: gl.getUniformLocation(program, 'u_sat_tex'),
      regBounds: gl.getUniformLocation(program, 'u_reg_bounds'),
      hasReg: gl.getUniformLocation(program, 'u_has_reg'),
      hasSat: gl.getUniformLocation(program, 'u_has_sat'),
      satBlend: gl.getUniformLocation(program, 'u_sat_blend'),
      sunDir: gl.getUniformLocation(program, 'u_sun_dir'),
      time: gl.getUniformLocation(program, 'u_time'),
      opacity: gl.getUniformLocation(program, 'u_opacity'),
      realTileFade: gl.getUniformLocation(program, 'u_real_tile_fade'),
      shellNorm: gl.getUniformLocation(program, shellUniformName),
      shellWeight: gl.getUniformLocation(program, 'u_shell_weight'),
      zoom: gl.getUniformLocation(program, 'u_zoom'),
    },
  };
}

function disposeShellResources(gl: WebGL2RenderingContext, res: ShellGlResources | null): void {
  if (!res) return;
  try {
    gl.deleteTexture(res.wxTex);
    if (res.noiseTex) gl.deleteTexture(res.noiseTex);
    if (res.windTex) gl.deleteTexture(res.windTex);
    if (res.regWxTex) gl.deleteTexture(res.regWxTex);
    if (res.satTex) gl.deleteTexture(res.satTex);
    gl.deleteBuffer(res.vbo);
    gl.deleteBuffer(res.ibo);
    gl.deleteVertexArray(res.vao);
    gl.deleteProgram(res.program);
  } catch {
    // ignore if GL context already lost
  }
}

function syncWeatherTexture(
  gl: WebGL2RenderingContext,
  res: ShellGlResources,
  state: VolumetricSharedState
): void {
  if (state.textureData && res.uploadedTexVersion !== state.textureVersion) {
    const { width, height, data, windData, regional } = state.textureData;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, res.wxTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (res.windTex && windData) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, res.windTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, windData);
    }
    if (res.regWxTex) {
      if (regional && regional.data.length === regional.width * regional.height * 4) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, res.regWxTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          regional.width,
          regional.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          regional.data
        );
        res.hasReg = true;
        res.regBounds = [
          regional.bounds.west,
          regional.bounds.south,
          regional.bounds.east,
          regional.bounds.north,
        ];
      } else {
        res.hasReg = false;
      }
    }
    res.uploadedTexVersion = state.textureVersion;
  }

  const nextSatVer = state.satAtlasVersion ?? 0;
  if (res.satTex && state.satAtlas && res.uploadedSatVersion !== nextSatVer) {
    const { width, height, data } = state.satAtlas;
    if (data.length === width * height * 4) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, res.satTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D);
      res.hasSat = true;
      res.uploadedSatVersion = nextSatVer;
    }
  }
  gl.activeTexture(gl.TEXTURE0);
}

function computeOrbitalAltitudeScale(zoom: number): number {
  const t = Math.max(0, Math.min(1, (zoom - 1.2) / 5.5));
  return 1.0 - t * 0.78;
}

export function createAtmosphericDepthLayer(
  getState: () => VolumetricSharedState,
  onStatusChange?: (ready: boolean) => void
): CustomLayerInterface {
  let res: ShellGlResources | null = null;

  return {
    id: 'volumetric-atmospheric-depth',
    type: 'custom',
    renderingMode: '3d',

    onAdd(_map, gl) {
      const state = getState();
      const mesh = buildGlobeShellMesh(state.isSoftwareGl ? 36 : 48, state.isSoftwareGl ? 20 : 28);
      res = createShellResources(gl, ATMOSPHERIC_DEPTH_FRAGMENT_SHADER, 'u_alt_norm', mesh);
      onStatusChange?.(Boolean(res));
    },

    onRemove(_map, gl) {
      disposeShellResources(gl, res);
      res = null;
    },

    render(gl, options) {
      const state = getState();
      if (!res || !state.depthEnabled || state.depthOpacity <= 0.01) return;

      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix) return;

      syncWeatherTexture(gl, res, state);

      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevCull = gl.isEnabled(gl.CULL_FACE);
      const prevBlend = gl.isEnabled(gl.BLEND);

      gl.useProgram(res.program);
      gl.bindVertexArray(res.vao);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, res.wxTex);
      if (res.uniforms.wxTex) gl.uniform1i(res.uniforms.wxTex, 0);

      if (res.uniforms.mainMatrix) {
        gl.uniformMatrix4fv(res.uniforms.mainMatrix, false, proj.mainMatrix as Float32Array);
      }
      if (res.uniforms.fallbackMatrix) {
        gl.uniformMatrix4fv(
          res.uniforms.fallbackMatrix,
          false,
          (proj.fallbackMatrix ?? proj.mainMatrix) as Float32Array
        );
      }
      if (res.uniforms.clippingPlane) {
        const cp = proj.clippingPlane ?? [0, 0, 1, 0];
        gl.uniform4f(res.uniforms.clippingPlane, cp[0], cp[1], cp[2], cp[3]);
      }
      if (res.uniforms.transition) {
        gl.uniform1f(res.uniforms.transition, proj.projectionTransition ?? 0);
      }
      if (res.uniforms.sunDir) {
        gl.uniform3f(res.uniforms.sunDir, state.sunVec.x, state.sunVec.y, state.sunVec.z);
      }
      if (res.uniforms.time) gl.uniform1f(res.uniforms.time, state.timeSec);
      if (res.uniforms.opacity) gl.uniform1f(res.uniforms.opacity, state.depthOpacity);
      if (res.uniforms.zoom) gl.uniform1f(res.uniforms.zoom, state.zoom);

      const altScale = computeOrbitalAltitudeScale(state.zoom);
      // 2 smooth parallax atmospheric shells (3x less overdraw -> locked 60fps!)
      const shells = [
        { altNorm: 0.18, elevM: 46_000 * altScale, weight: 0.56 },
        { altNorm: 0.82, elevM: 195_000 * altScale, weight: 0.44 },
      ];

      for (const sh of shells) {
        if (res.uniforms.elevationM) gl.uniform1f(res.uniforms.elevationM, sh.elevM);
        if (res.uniforms.shellNorm) gl.uniform1f(res.uniforms.shellNorm, sh.altNorm);
        if (res.uniforms.shellWeight) gl.uniform1f(res.uniforms.shellWeight, sh.weight);
        gl.drawElements(gl.TRIANGLES, res.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      gl.depthMask(prevDepthMask);
      if (prevCull) gl.enable(gl.CULL_FACE);
      if (!prevBlend) gl.disable(gl.BLEND);
    },
  };
}

export function createVolumetricCloudsLayer(
  getState: () => VolumetricSharedState,
  onStatusChange?: (ready: boolean) => void
): CustomLayerInterface {
  let res: ShellGlResources | null = null;

  return {
    id: 'volumetric-clouds-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(_map, gl) {
      const state = getState();
      // High-density full-sphere mesh (128x96 GPU / 80x56 softGl) for seamless Globe->Mercator zoom transition
      const mesh = buildFullSphereGlobeMesh(state.isSoftwareGl ? 80 : 128, state.isSoftwareGl ? 56 : 96);
      res = createShellResources(gl, VOLUMETRIC_CLOUDS_FRAGMENT_SHADER, 'u_shell_norm', mesh, true, true);
      onStatusChange?.(Boolean(res));
    },

    onRemove(_map, gl) {
      disposeShellResources(gl, res);
      res = null;
    },

    render(gl, options) {
      const state = getState();
      if (!res || !state.cloudEnabled || state.cloudOpacity <= 0.01) return;

      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix) return;

      syncWeatherTexture(gl, res, state);

      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevCull = gl.isEnabled(gl.CULL_FACE);
      const prevBlend = gl.isEnabled(gl.BLEND);

      gl.useProgram(res.program);
      gl.bindVertexArray(res.vao);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, res.wxTex);
      if (res.uniforms.wxTex) gl.uniform1i(res.uniforms.wxTex, 0);

      if (res.noiseTex && res.uniforms.noiseTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, res.noiseTex);
        gl.uniform1i(res.uniforms.noiseTex, 1);
      }

      if (res.windTex && res.uniforms.windTex) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, res.windTex);
        gl.uniform1i(res.uniforms.windTex, 2);
      }

      if (res.regWxTex && res.uniforms.regWxTex) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, res.regWxTex);
        gl.uniform1i(res.uniforms.regWxTex, 3);
      }

      if (res.satTex && res.uniforms.satTex) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, res.satTex);
        gl.uniform1i(res.uniforms.satTex, 4);
      }
      gl.activeTexture(gl.TEXTURE0);

      if (res.uniforms.hasReg) {
        gl.uniform1f(res.uniforms.hasReg, res.hasReg ? 1.0 : 0.0);
      }
      if (res.uniforms.hasSat) {
        gl.uniform1f(res.uniforms.hasSat, res.hasSat ? 1.0 : 0.0);
      }
      if (res.uniforms.satBlend) {
        gl.uniform1f(res.uniforms.satBlend, computeSatelliteBlendWeight(state.forecastHourOffset));
      }
      if (res.uniforms.regBounds) {
        gl.uniform4f(
          res.uniforms.regBounds,
          res.regBounds[0],
          res.regBounds[1],
          res.regBounds[2],
          res.regBounds[3]
        );
      }

      if (res.uniforms.mainMatrix) {
        gl.uniformMatrix4fv(res.uniforms.mainMatrix, false, proj.mainMatrix as Float32Array);
      }
      if (res.uniforms.fallbackMatrix) {
        gl.uniformMatrix4fv(
          res.uniforms.fallbackMatrix,
          false,
          (proj.fallbackMatrix ?? proj.mainMatrix) as Float32Array
        );
      }
      if (res.uniforms.clippingPlane) {
        const cp = proj.clippingPlane ?? [0, 0, 1, 0];
        gl.uniform4f(res.uniforms.clippingPlane, cp[0], cp[1], cp[2], cp[3]);
      }
      if (res.uniforms.transition) {
        gl.uniform1f(res.uniforms.transition, proj.projectionTransition ?? 0);
      }
      if (res.uniforms.sunDir) {
        gl.uniform3f(res.uniforms.sunDir, state.sunVec.x, state.sunVec.y, state.sunVec.z);
      }
      const realTileZoomFade = state.hasRealCloudTiles
        ? Math.max(0, Math.min(1, (5.0 - state.zoom) / 1.6))
        : 1.0;

      // Strictly lock cloud advection to forecast timeline hours (ZERO motion when paused!)
      if (res.uniforms.time) gl.uniform1f(res.uniforms.time, state.forecastHourOffset);
      if (res.uniforms.opacity) gl.uniform1f(res.uniforms.opacity, state.cloudOpacity);
      if (res.uniforms.realTileFade) gl.uniform1f(res.uniforms.realTileFade, realTileZoomFade);
      if (res.uniforms.zoom) gl.uniform1f(res.uniforms.zoom, state.zoom);

      // Single crisp ground-locked satellite cloud layer:
      // Realistic 4.5 km tropospheric altitude at orbit tapering smoothly to 0 m by zoom 3.8 ->
      // ZERO multi-shell double-vision reflections, ZERO parallax drift when zooming!
      const orbitalFade = Math.max(0, Math.min(1, (3.8 - state.zoom) / 2.2));
      const elevM = 4_500 * orbitalFade;

      if (res.uniforms.elevationM) gl.uniform1f(res.uniforms.elevationM, elevM);
      if (res.uniforms.shellNorm) gl.uniform1f(res.uniforms.shellNorm, 0.5);
      if (res.uniforms.shellWeight) gl.uniform1f(res.uniforms.shellWeight, 1.0);
      const trans = proj.projectionTransition ?? 0;
      const worldOffsets = trans < 0.05 ? [-1, 0, 1] : [0];
      for (const offset of worldOffsets) {
        if (res.uniforms.worldOffset) gl.uniform1f(res.uniforms.worldOffset, offset);
        gl.drawElements(gl.TRIANGLES, res.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.depthMask(prevDepthMask);
      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      if (prevCull) gl.enable(gl.CULL_FACE);
      if (!prevBlend) gl.disable(gl.BLEND);
    },
  };
}

// 60fps WebGL2 GPU Flowing Aerodynamic Wind Streamlines (works seamlessly in 3D Globe & 2D Mercator!)
const WIND_3D_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 a_merc;
in float a_arc_t;
in vec3 a_color;
in float a_speed;
in float a_phase;

uniform mat4 u_main_matrix;
uniform mat4 u_fallback_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;

out float v_arc_t;
out vec3 v_color;
out float v_speed;
out float v_phase;
out float v_horizon;

const float PI = 3.14159265359;

void main() {
  v_arc_t = a_arc_t;
  v_color = a_color;
  v_speed = a_speed;
  v_phase = a_phase;

  float sphericalX = a_merc.x * PI * 2.0 + PI;
  float t = exp(PI - a_merc.y * PI * 2.0);
  float t2 = t * t;
  float denom = t2 + 1.0;
  float sinLat = (t2 - 1.0) / denom;
  float cosLat = (2.0 * t) / denom;

  vec3 elevated = vec3(
    sin(sphericalX) * cosLat,
    sinLat,
    cos(sphericalX) * cosLat
  ) * 1.0038;

  vec4 globePos = u_main_matrix * vec4(elevated, 1.0);
  float hDot = dot(elevated, u_clipping_plane.xyz) + u_clipping_plane.w;
  v_horizon = u_transition > 0.15 ? hDot : 1.0;
  globePos.z = (1.0 - hDot) * globePos.w;

  if (u_transition > 0.999) {
    gl_Position = globePos;
  } else if (u_transition < 0.001) {
    gl_Position = u_main_matrix * vec4(a_merc, 0.0, 1.0);
  } else {
    vec4 flatPos = u_fallback_matrix * vec4(a_merc, 0.0, 1.0);
    gl_Position = mix(flatPos, globePos, u_transition);
  }
}
`;

const WIND_3D_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in float v_arc_t;
in vec3 v_color;
in float v_speed;
in float v_phase;
in float v_horizon;

uniform float u_time;
uniform float u_opacity;
uniform float u_transition;

out vec4 fragColor;

void main() {
  if (u_transition > 0.3 && v_horizon < -0.01) discard;
  float limbFade = u_transition > 0.3 ? smoothstep(-0.01, 0.12, v_horizon) : 1.0;

  // Continuous glowing comet-tapered aerodynamic wind filaments flowing at real local wind velocity!
  float headPos = fract(u_time * (0.32 * v_speed) + v_phase);
  float dist = fract(headPos - v_arc_t);
  // Crisp luminous head at dist -> 0, silky decaying aerodynamic tail toward dist -> 0.52
  float tailMask = smoothstep(0.56, 0.0, dist);
  float headHotspot = smoothstep(0.08, 0.0, dist);
  float endTaper = smoothstep(0.0, 0.10, v_arc_t) * smoothstep(1.0, 0.90, v_arc_t);

  // Subtle faint wind-path guide + bright gliding particle comet
  float alpha = (0.10 + tailMask * 0.68 + headHotspot * 0.22) * endTaper * limbFade * u_opacity;
  if (alpha < 0.012) discard;

  vec3 col = mix(v_color, vec3(1.0, 1.0, 1.0), headHotspot * 0.62);
  fragColor = vec4(col * alpha, alpha);
}
`;

/**
 * MapLibre GL JS Custom WebGL2 Layer:
 * Real-time 60fps GPU Flowing Wind Streamlines across the entire 3D Globe & 2D Map.
 */
export function createVolumetricWindLayer(
  getState: () => Wind3dSharedState,
  onStatus?: (ready: boolean) => void
): CustomLayerInterface {
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let vbo: WebGLBuffer | null = null;
  let uploadedVersion = -1;
  let vertexCount = 0;

  let uMainMatrix: WebGLUniformLocation | null = null;
  let uFallbackMatrix: WebGLUniformLocation | null = null;
  let uClippingPlane: WebGLUniformLocation | null = null;
  let uTransition: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uOpacity: WebGLUniformLocation | null = null;

  return {
    id: 'volumetric-wind-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(_map, gl) {
      program = linkProgram(gl, WIND_3D_VERTEX_SHADER, WIND_3D_FRAGMENT_SHADER);
      if (!program) {
        onStatus?.(false);
        return;
      }

      vao = gl.createVertexArray();
      vbo = gl.createBuffer();
      if (!vao || !vbo) {
        gl.deleteProgram(program);
        program = null;
        onStatus?.(false);
        return;
      }

      const stride = WIND_3D_FLOATS_PER_VERTEX * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(0), gl.DYNAMIC_DRAW);

      const locMerc = gl.getAttribLocation(program, 'a_merc');
      const locArcT = gl.getAttribLocation(program, 'a_arc_t');
      const locColor = gl.getAttribLocation(program, 'a_color');
      const locSpeed = gl.getAttribLocation(program, 'a_speed');
      const locPhase = gl.getAttribLocation(program, 'a_phase');

      if (locMerc >= 0) {
        gl.enableVertexAttribArray(locMerc);
        gl.vertexAttribPointer(locMerc, 2, gl.FLOAT, false, stride, 0);
      }
      if (locArcT >= 0) {
        gl.enableVertexAttribArray(locArcT);
        gl.vertexAttribPointer(locArcT, 1, gl.FLOAT, false, stride, 8);
      }
      if (locColor >= 0) {
        gl.enableVertexAttribArray(locColor);
        gl.vertexAttribPointer(locColor, 3, gl.FLOAT, false, stride, 12);
      }
      if (locSpeed >= 0) {
        gl.enableVertexAttribArray(locSpeed);
        gl.vertexAttribPointer(locSpeed, 1, gl.FLOAT, false, stride, 24);
      }
      if (locPhase >= 0) {
        gl.enableVertexAttribArray(locPhase);
        gl.vertexAttribPointer(locPhase, 1, gl.FLOAT, false, stride, 28);
      }
      gl.bindVertexArray(null);

      uMainMatrix = gl.getUniformLocation(program, 'u_main_matrix');
      uFallbackMatrix = gl.getUniformLocation(program, 'u_fallback_matrix');
      uClippingPlane = gl.getUniformLocation(program, 'u_clipping_plane');
      uTransition = gl.getUniformLocation(program, 'u_transition');
      uTime = gl.getUniformLocation(program, 'u_time');
      uOpacity = gl.getUniformLocation(program, 'u_opacity');
      onStatus?.(true);
    },

    onRemove(_map, gl) {
      try {
        if (vbo) gl.deleteBuffer(vbo);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      } catch {
        // ignore lost context
      }
      vbo = null;
      vao = null;
      program = null;
    },

    render(gl, options) {
      const state = getState();
      if (!program || !vao || !vbo || !state.enabled || state.opacity <= 0.01) return;

      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix) return;

      if (state.geometry && uploadedVersion !== state.geometryVersion) {
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, state.geometry.vertices, gl.DYNAMIC_DRAW);
        vertexCount = state.geometry.vertexCount;
        uploadedVersion = state.geometryVersion;
      }
      if (vertexCount < 2) return;

      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevBlend = gl.isEnabled(gl.BLEND);

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (uMainMatrix) gl.uniformMatrix4fv(uMainMatrix, false, proj.mainMatrix as Float32Array);
      if (uFallbackMatrix) {
        gl.uniformMatrix4fv(
          uFallbackMatrix,
          false,
          (proj.fallbackMatrix ?? proj.mainMatrix) as Float32Array
        );
      }
      if (uClippingPlane) {
        const cp = proj.clippingPlane ?? [0, 0, 1, 0];
        gl.uniform4f(uClippingPlane, cp[0], cp[1], cp[2], cp[3]);
      }
      if (uTransition) gl.uniform1f(uTransition, proj.projectionTransition ?? 0);
      if (uTime) gl.uniform1f(uTime, state.timeSec);
      if (uOpacity) gl.uniform1f(uOpacity, state.opacity);

      gl.drawArrays(gl.LINES, 0, vertexCount);

      gl.bindVertexArray(null);
      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      gl.depthMask(prevDepthMask);
      if (!prevBlend) gl.disable(gl.BLEND);
    },
  };
}

// 60fps WebGL2 GPU Real-Time Ocean Current Streamlines (SST thermal-colored flowing ribbons on 3D Globe & 2D Map)
const OCEAN_CURRENTS_3D_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 a_merc;
in float a_arc_t;
in vec3 a_color;
in float a_speed;
in float a_phase;

uniform mat4 u_main_matrix;
uniform mat4 u_fallback_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;

out float v_arc_t;
out vec3 v_color;
out float v_speed;
out float v_phase;
out float v_horizon;

const float PI = 3.14159265359;

void main() {
  v_arc_t = a_arc_t;
  v_color = a_color;
  v_speed = a_speed;
  v_phase = a_phase;

  float sphericalX = a_merc.x * PI * 2.0 + PI;
  float t = exp(PI - a_merc.y * PI * 2.0);
  float t2 = t * t;
  float denom = t2 + 1.0;
  float sinLat = (t2 - 1.0) / denom;
  float cosLat = (2.0 * t) / denom;

  // Hug the ocean surface closely above bathymetry/basemap
  vec3 elevated = vec3(
    sin(sphericalX) * cosLat,
    sinLat,
    cos(sphericalX) * cosLat
  ) * 1.0014;

  vec4 globePos = u_main_matrix * vec4(elevated, 1.0);
  float hDot = dot(elevated, u_clipping_plane.xyz) + u_clipping_plane.w;
  v_horizon = u_transition > 0.15 ? hDot : 1.0;
  globePos.z = (1.0 - hDot) * globePos.w;

  if (u_transition > 0.999) {
    gl_Position = globePos;
  } else if (u_transition < 0.001) {
    gl_Position = u_main_matrix * vec4(a_merc, 0.0, 1.0);
  } else {
    vec4 flatPos = u_fallback_matrix * vec4(a_merc, 0.0, 1.0);
    gl_Position = mix(flatPos, globePos, u_transition);
  }
}
`;

const OCEAN_CURRENTS_3D_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in float v_arc_t;
in vec3 v_color;
in float v_speed;
in float v_phase;
in float v_horizon;

uniform float u_time;
uniform float u_opacity;
uniform float u_transition;

out vec4 fragColor;

void main() {
  if (u_transition > 0.3 && v_horizon < -0.01) discard;
  float limbFade = u_transition > 0.3 ? smoothstep(-0.01, 0.10, v_horizon) : 1.0;

  // Dual harmonic flowing ocean current tracer pulses moving proportionally to real m/s current speed
  float p1 = fract(u_time * (0.20 * v_speed) + v_phase);
  float d1 = fract(p1 - v_arc_t);
  float pulse1 = smoothstep(0.42, 0.0, d1);
  float head1 = smoothstep(0.06, 0.0, d1);

  float p2 = fract(p1 + 0.5);
  float d2 = fract(p2 - v_arc_t);
  float pulse2 = smoothstep(0.36, 0.0, d2) * 0.78;
  float head2 = smoothstep(0.05, 0.0, d2) * 0.72;

  float flow = max(pulse1, pulse2);
  float crest = max(head1, head2);
  float endTaper = smoothstep(0.0, 0.09, v_arc_t) * smoothstep(1.0, 0.91, v_arc_t);

  float alpha = (0.18 + flow * 0.64 + crest * 0.18) * endTaper * limbFade * u_opacity;
  if (alpha < 0.014) discard;

  vec3 col = mix(v_color, vec3(0.97, 0.99, 1.0), crest * 0.68);
  fragColor = vec4(col * alpha, alpha);
}
`;

/**
 * MapLibre GL JS Custom WebGL2 Layer:
 * Real-time 60fps SST-colored ocean current streamline ribbons across both 3D Globe & 2D Map.
 */
export function createOceanCurrents3dLayer(
  getState: () => OceanCurrents3dSharedState,
  onStatus?: (ready: boolean) => void
): CustomLayerInterface {
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let vbo: WebGLBuffer | null = null;
  let uploadedVersion = -1;
  let vertexCount = 0;

  let uMainMatrix: WebGLUniformLocation | null = null;
  let uFallbackMatrix: WebGLUniformLocation | null = null;
  let uClippingPlane: WebGLUniformLocation | null = null;
  let uTransition: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uOpacity: WebGLUniformLocation | null = null;

  return {
    id: 'ocean-currents-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(_map, gl) {
      program = linkProgram(gl, OCEAN_CURRENTS_3D_VERTEX_SHADER, OCEAN_CURRENTS_3D_FRAGMENT_SHADER);
      if (!program) {
        onStatus?.(false);
        return;
      }

      vao = gl.createVertexArray();
      vbo = gl.createBuffer();
      if (!vao || !vbo) {
        gl.deleteProgram(program);
        program = null;
        onStatus?.(false);
        return;
      }

      const stride = WIND_3D_FLOATS_PER_VERTEX * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(0), gl.DYNAMIC_DRAW);

      const locMerc = gl.getAttribLocation(program, 'a_merc');
      const locArcT = gl.getAttribLocation(program, 'a_arc_t');
      const locColor = gl.getAttribLocation(program, 'a_color');
      const locSpeed = gl.getAttribLocation(program, 'a_speed');
      const locPhase = gl.getAttribLocation(program, 'a_phase');

      if (locMerc >= 0) {
        gl.enableVertexAttribArray(locMerc);
        gl.vertexAttribPointer(locMerc, 2, gl.FLOAT, false, stride, 0);
      }
      if (locArcT >= 0) {
        gl.enableVertexAttribArray(locArcT);
        gl.vertexAttribPointer(locArcT, 1, gl.FLOAT, false, stride, 8);
      }
      if (locColor >= 0) {
        gl.enableVertexAttribArray(locColor);
        gl.vertexAttribPointer(locColor, 3, gl.FLOAT, false, stride, 12);
      }
      if (locSpeed >= 0) {
        gl.enableVertexAttribArray(locSpeed);
        gl.vertexAttribPointer(locSpeed, 1, gl.FLOAT, false, stride, 24);
      }
      if (locPhase >= 0) {
        gl.enableVertexAttribArray(locPhase);
        gl.vertexAttribPointer(locPhase, 1, gl.FLOAT, false, stride, 28);
      }
      gl.bindVertexArray(null);

      uMainMatrix = gl.getUniformLocation(program, 'u_main_matrix');
      uFallbackMatrix = gl.getUniformLocation(program, 'u_fallback_matrix');
      uClippingPlane = gl.getUniformLocation(program, 'u_clipping_plane');
      uTransition = gl.getUniformLocation(program, 'u_transition');
      uTime = gl.getUniformLocation(program, 'u_time');
      uOpacity = gl.getUniformLocation(program, 'u_opacity');
      onStatus?.(true);
    },

    onRemove(_map, gl) {
      try {
        if (vbo) gl.deleteBuffer(vbo);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      } catch {
        // ignore lost context
      }
      vbo = null;
      vao = null;
      program = null;
    },

    render(gl, options) {
      const state = getState();
      if (!program || !vao || !vbo || !state.enabled || state.opacity <= 0.01) return;

      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix) return;

      if (state.geometry && uploadedVersion !== state.geometryVersion) {
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, state.geometry.vertices, gl.DYNAMIC_DRAW);
        vertexCount = state.geometry.vertexCount;
        uploadedVersion = state.geometryVersion;
      }
      if (vertexCount < 2) return;

      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevBlend = gl.isEnabled(gl.BLEND);

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (uMainMatrix) gl.uniformMatrix4fv(uMainMatrix, false, proj.mainMatrix as Float32Array);
      if (uFallbackMatrix) {
        gl.uniformMatrix4fv(
          uFallbackMatrix,
          false,
          (proj.fallbackMatrix ?? proj.mainMatrix) as Float32Array
        );
      }
      if (uClippingPlane) {
        const cp = proj.clippingPlane ?? [0, 0, 1, 0];
        gl.uniform4f(uClippingPlane, cp[0], cp[1], cp[2], cp[3]);
      }
      if (uTransition) gl.uniform1f(uTransition, proj.projectionTransition ?? 0);
      if (uTime) gl.uniform1f(uTime, state.timeSec);
      if (uOpacity) gl.uniform1f(uOpacity, state.opacity);

      gl.drawArrays(gl.LINES, 0, vertexCount);

      gl.bindVertexArray(null);
      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      gl.depthMask(prevDepthMask);
      if (!prevBlend) gl.disable(gl.BLEND);
    },
  };
}

// True 3D Elevated Magnetosphere Field Lines, Solar Wind Streams, Asteroid Keplerian Flybys, ISS & Bolides
const SPACE_3D_LINE_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec3 a_xyz;
in float a_arc_t;
in vec3 a_color;
in float a_kind;

uniform mat4 u_main_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;

out float v_arc_t;
out vec3 v_color;
out float v_kind;
out float v_occluded;

void main() {
  v_arc_t = a_arc_t;
  v_color = a_color;
  v_kind = a_kind;

  vec3 camDir = normalize(u_clipping_plane.xyz + vec3(0.0, 0.0, 1e-6));
  float alongCam = dot(a_xyz, camDir);
  vec3 perpVec = a_xyz - camDir * alongCam;
  float perpDist = length(perpVec);
  float behindEarth = (alongCam < 0.0 && perpDist < 0.992) ? 1.0 : 0.0;
  v_occluded = u_transition > 0.5 ? behindEarth : 0.0;

  vec4 pos = u_main_matrix * vec4(a_xyz, 1.0);
  pos.z = clamp(pos.z, -pos.w * 0.98, pos.w * 0.98);
  gl_Position = pos;
}
`;

const SPACE_3D_LINE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in float v_arc_t;
in vec3 v_color;
in float v_kind;
in float v_occluded;

uniform float u_time;
uniform float u_opacity;
uniform float u_zoom;

out vec4 fragColor;

void main() {
  if (v_occluded > 0.5) discard;

  float k = floor(v_kind + 0.5);
  vec3 col = v_color;
  float alpha = 0.45;

  if (k < 0.5) {
    // 0: 3D Dipole Magnetic Field Lines with dual counter-streaming plasma packets
    float p1 = pow(max(0.0001, 1.0 - abs(fract(v_arc_t * 2.5 - u_time * 0.38) - 0.5) * 2.0), 4.0);
    float p2 = pow(max(0.0001, 1.0 - abs(fract(v_arc_t * 2.5 + u_time * 0.24) - 0.5) * 2.0), 5.0);
    float endFade = smoothstep(0.0, 0.08, v_arc_t) * smoothstep(1.0, 0.92, v_arc_t);
    col = mix(col, vec3(0.88, 0.98, 1.0), clamp(p1 * 0.72 + p2 * 0.4, 0.0, 0.9));
    alpha = (0.22 + p1 * 0.54 + p2 * 0.24) * endFade;
  } else if (k < 1.5) {
    // 1: 3D Elevated Asteroid Keplerian Hyperbolic Track (clean tapered orbital curve, real position rendered by 3D marker)
    float endFade = smoothstep(0.0, 0.12, v_arc_t) * smoothstep(1.0, 0.88, v_arc_t);
    float perigeeGlow = exp(-pow((v_arc_t - 0.5) / 0.16, 2.0));
    col = mix(col, vec3(1.0, 0.96, 0.84), perigeeGlow * 0.45);
    alpha = (0.42 + perigeeGlow * 0.34) * endFade;
  } else if (k < 2.5) {
    // 2: 3D Elevated ISS Orbital Ring
    float orbPulse = pow(max(0.0001, 1.0 - abs(fract(v_arc_t * 2.0 - u_time * 0.28) - 0.5) * 2.0), 5.0);
    col = mix(col, vec3(0.92, 0.98, 1.0), orbPulse * 0.65);
    alpha = 0.44 + orbPulse * 0.38;
  } else if (k < 3.5) {
    // 3: Vertical Altitude Drop-Stem connecting elevated 3D object down to Earth's surface
    float dash = smoothstep(0.35, 0.65, sin(v_arc_t * 24.0) * 0.5 + 0.5);
    col = mix(vec3(0.75, 0.92, 1.0), col, v_arc_t);
    alpha = (0.34 + 0.42 * dash) * (0.45 + 0.55 * v_arc_t);
  } else if (k < 4.5) {
    // 4: 3D Sunward Parabolic Bow Shock Shield Rings
    float wave = 0.5 + 0.5 * sin(v_arc_t * 18.0 - u_time * 2.6);
    col = mix(col, vec3(1.0, 0.96, 0.86), wave * 0.36);
    alpha = 0.24 + 0.28 * wave;
  } else if (k < 5.5) {
    // 5: 3D Rising Polar Auroral Energy Curtains
    float shimmer = 0.6 + 0.4 * sin(u_time * 3.2 + v_arc_t * 9.0);
    vec3 upperViolet = vec3(0.78, 0.38, 0.98);
    col = mix(col, upperViolet, smoothstep(0.32, 0.95, v_arc_t));
    alpha = (1.0 - v_arc_t * 0.65) * 0.76 * shimmer;
  } else if (k < 6.5) {
    // 6: Subtle 3D Solar Wind Flow Wisps (animated GL_POINTS ions carry the main solar wind flux)
    float flowPulse = pow(max(0.0001, 1.0 - abs(fract(v_arc_t * 2.0 - u_time * 0.55) - 0.5) * 2.0), 5.0);
    vec3 flankCol = vec3(0.28, 0.84, 1.0);
    vec3 tailCol = vec3(0.42, 0.48, 0.98);
    col = v_arc_t < 0.48
      ? mix(col, flankCol, smoothstep(0.26, 0.48, v_arc_t))
      : mix(flankCol, tailCol, smoothstep(0.55, 0.92, v_arc_t));
    col = mix(col, vec3(1.0, 0.98, 0.92), flowPulse * 0.55);
    float endFade = smoothstep(0.0, 0.14, v_arc_t) * smoothstep(1.0, 0.84, v_arc_t);
    alpha = (0.06 + flowPulse * 0.28) * endFade;
  } else {
    // 7: 3D Bolide / Meteor Atmospheric Entry Streak
    float streak = pow(max(0.0001, 1.0 - abs(fract(v_arc_t - u_time * 0.75) - 0.5) * 2.0), 5.0);
    col = mix(col, vec3(1.0, 0.96, 0.82), streak * 0.85);
    alpha = (0.35 + streak * 0.62) * (0.4 + 0.6 * v_arc_t);
  }

  float zoomFade = 1.0 - smoothstep(5.5, 9.0, u_zoom) * 0.85;
  float finalAlpha = clamp(alpha * u_opacity * zoomFade, 0.0, 0.96);
  if (finalAlpha < 0.01) discard;
  fragColor = vec4(col * finalAlpha, finalAlpha);
}
`;

// Dedicated GPU GL_POINTS shader for True 3D Planet-Anchored Solar Wind Plasma Ions
const SOLAR_PARTICLE_VERTEX_SHADER = `#version 300 es
precision highp float;

in vec3 a_xyz;
in float a_phase;
in vec3 a_color;
in float a_size;

uniform mat4 u_main_matrix;
uniform vec4 u_clipping_plane;
uniform float u_transition;
uniform float u_zoom;

out vec3 v_color;
out float v_phase;
out float v_occluded;

void main() {
  v_color = a_color;
  v_phase = a_phase;

  vec3 camDir = normalize(u_clipping_plane.xyz + vec3(0.0, 0.0, 1e-6));
  float alongCam = dot(a_xyz, camDir);
  vec3 perpVec = a_xyz - camDir * alongCam;
  float perpDist = length(perpVec);
  float behindEarth = (alongCam < 0.0 && perpDist < 0.992) ? 1.0 : 0.0;
  v_occluded = u_transition > 0.5 ? behindEarth : 0.0;

  vec4 pos = u_main_matrix * vec4(a_xyz, 1.0);
  pos.z = clamp(pos.z, -pos.w * 0.985, pos.w * 0.985);
  gl_Position = pos;

  float zoomBoost = clamp(1.35 - (u_zoom - 1.4) * 0.14, 0.65, 1.55);
  gl_PointSize = clamp(a_size * zoomBoost, 3.0, 14.0);
}
`;

const SOLAR_PARTICLE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 v_color;
in float v_phase;
in float v_occluded;

uniform float u_opacity;
uniform float u_zoom;

out vec4 fragColor;

void main() {
  if (v_occluded > 0.5) discard;
  vec2 centered = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(centered, centered);
  if (r2 > 1.0) discard;

  // Radial plasma ion glow with bright white core
  float halo = exp(-r2 * 3.4);
  float core = exp(-r2 * 14.0);
  float endFade = smoothstep(0.0, 0.09, v_phase) * smoothstep(1.0, 0.88, v_phase);
  float zoomFade = 1.0 - smoothstep(5.0, 8.5, u_zoom) * 0.88;

  float alpha = clamp((halo * 0.82 + core * 0.55) * endFade * u_opacity * zoomFade, 0.0, 0.96);
  if (alpha < 0.015) discard;

  vec3 col = mix(v_color, vec3(1.0, 0.99, 0.95), core * 0.78);
  fragColor = vec4(col * alpha, alpha);
}
`;

/**
 * MapLibre GL JS Custom WebGL2 Layer:
 * True 3D Elevated Magnetosphere Field Lines, Planet-Anchored 3D Solar Wind Plasma Ions (GL_POINTS),
 * Keplerian Asteroid Hyperbolic Trajectories, ISS Orbit, Bolide Entry Arcs, Vertical Altitude Stems,
 * Sun-Aligned Parabolic Bow Shock, and Rising 3D Polar Auroral Curtains.
 */
export function createSpace3dTrajectoriesLayer(
  getState: () => Space3dSharedState,
  onStatusChange?: (ready: boolean) => void
): CustomLayerInterface {
  let lineProgram: WebGLProgram | null = null;
  let lineVao: WebGLVertexArrayObject | null = null;
  let lineVbo: WebGLBuffer | null = null;
  let uploadedVersion = -1;
  let vertexCount = 0;

  let hoverLineVao: WebGLVertexArrayObject | null = null;
  let hoverLineVbo: WebGLBuffer | null = null;
  let hoverUploadedVersion = -1;
  let hoverVertexCount = 0;

  let ptProgram: WebGLProgram | null = null;
  let ptVao: WebGLVertexArrayObject | null = null;
  let ptVbo: WebGLBuffer | null = null;
  let ptVboCapFloats = 0;
  let ptReuseBuf = new Float32Array(2048);
  let solarReuseBuf = new Float32Array(2048);

  let uMainMatrix: WebGLUniformLocation | null = null;
  let uClippingPlane: WebGLUniformLocation | null = null;
  let uTransition: WebGLUniformLocation | null = null;
  let uTime: WebGLUniformLocation | null = null;
  let uOpacity: WebGLUniformLocation | null = null;
  let uZoom: WebGLUniformLocation | null = null;

  let uPtMainMatrix: WebGLUniformLocation | null = null;
  let uPtClippingPlane: WebGLUniformLocation | null = null;
  let uPtTransition: WebGLUniformLocation | null = null;
  let uPtOpacity: WebGLUniformLocation | null = null;
  let uPtZoom: WebGLUniformLocation | null = null;

  const setupLineAttribs = (
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    vao: WebGLVertexArrayObject,
    vbo: WebGLBuffer
  ) => {
    const stride = SPACE_3D_FLOATS_PER_VERTEX * 4;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(0), gl.DYNAMIC_DRAW);

    const locXyz = gl.getAttribLocation(program, 'a_xyz');
    const locArcT = gl.getAttribLocation(program, 'a_arc_t');
    const locColor = gl.getAttribLocation(program, 'a_color');
    const locKind = gl.getAttribLocation(program, 'a_kind');

    if (locXyz >= 0) {
      gl.enableVertexAttribArray(locXyz);
      gl.vertexAttribPointer(locXyz, 3, gl.FLOAT, false, stride, 0);
    }
    if (locArcT >= 0) {
      gl.enableVertexAttribArray(locArcT);
      gl.vertexAttribPointer(locArcT, 1, gl.FLOAT, false, stride, 12);
    }
    if (locColor >= 0) {
      gl.enableVertexAttribArray(locColor);
      gl.vertexAttribPointer(locColor, 3, gl.FLOAT, false, stride, 16);
    }
    if (locKind >= 0) {
      gl.enableVertexAttribArray(locKind);
      gl.vertexAttribPointer(locKind, 1, gl.FLOAT, false, stride, 28);
    }
    gl.bindVertexArray(null);
  };

  return {
    id: 'volumetric-space-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(_map, gl) {
      lineProgram = linkProgram(gl, SPACE_3D_LINE_VERTEX_SHADER, SPACE_3D_LINE_FRAGMENT_SHADER);
      ptProgram = linkProgram(gl, SOLAR_PARTICLE_VERTEX_SHADER, SOLAR_PARTICLE_FRAGMENT_SHADER);
      if (!lineProgram) {
        onStatusChange?.(false);
        return;
      }

      lineVao = gl.createVertexArray();
      lineVbo = gl.createBuffer();
      hoverLineVao = gl.createVertexArray();
      hoverLineVbo = gl.createBuffer();
      if (!lineVao || !lineVbo) {
        gl.deleteProgram(lineProgram);
        lineProgram = null;
        onStatusChange?.(false);
        return;
      }

      setupLineAttribs(gl, lineProgram, lineVao, lineVbo);
      if (hoverLineVao && hoverLineVbo) {
        setupLineAttribs(gl, lineProgram, hoverLineVao, hoverLineVbo);
      }

      uMainMatrix = gl.getUniformLocation(lineProgram, 'u_main_matrix');
      uClippingPlane = gl.getUniformLocation(lineProgram, 'u_clipping_plane');
      uTransition = gl.getUniformLocation(lineProgram, 'u_transition');
      uTime = gl.getUniformLocation(lineProgram, 'u_time');
      uOpacity = gl.getUniformLocation(lineProgram, 'u_opacity');
      uZoom = gl.getUniformLocation(lineProgram, 'u_zoom');

      // Setup 3D Solar Wind Plasma Particle + Bolide Fireball pass (GL_POINTS)
      if (ptProgram) {
        ptVao = gl.createVertexArray();
        ptVbo = gl.createBuffer();
        if (ptVao && ptVbo) {
          const pStride = SOLAR_PARTICLE_FLOATS_PER_VERTEX * 4;
          gl.bindVertexArray(ptVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, ptVbo);
          gl.bufferData(gl.ARRAY_BUFFER, ptReuseBuf.byteLength, gl.DYNAMIC_DRAW);
          ptVboCapFloats = ptReuseBuf.length;

          const pXyz = gl.getAttribLocation(ptProgram, 'a_xyz');
          const pPhase = gl.getAttribLocation(ptProgram, 'a_phase');
          const pColor = gl.getAttribLocation(ptProgram, 'a_color');
          const pSize = gl.getAttribLocation(ptProgram, 'a_size');

          if (pXyz >= 0) {
            gl.enableVertexAttribArray(pXyz);
            gl.vertexAttribPointer(pXyz, 3, gl.FLOAT, false, pStride, 0);
          }
          if (pPhase >= 0) {
            gl.enableVertexAttribArray(pPhase);
            gl.vertexAttribPointer(pPhase, 1, gl.FLOAT, false, pStride, 12);
          }
          if (pColor >= 0) {
            gl.enableVertexAttribArray(pColor);
            gl.vertexAttribPointer(pColor, 3, gl.FLOAT, false, pStride, 16);
          }
          if (pSize >= 0) {
            gl.enableVertexAttribArray(pSize);
            gl.vertexAttribPointer(pSize, 1, gl.FLOAT, false, pStride, 28);
          }
          gl.bindVertexArray(null);

          uPtMainMatrix = gl.getUniformLocation(ptProgram, 'u_main_matrix');
          uPtClippingPlane = gl.getUniformLocation(ptProgram, 'u_clipping_plane');
          uPtTransition = gl.getUniformLocation(ptProgram, 'u_transition');
          uPtOpacity = gl.getUniformLocation(ptProgram, 'u_opacity');
          uPtZoom = gl.getUniformLocation(ptProgram, 'u_zoom');
        }
      }

      onStatusChange?.(true);
    },

    onRemove(_map, gl) {
      try {
        if (lineVbo) gl.deleteBuffer(lineVbo);
        if (lineVao) gl.deleteVertexArray(lineVao);
        if (hoverLineVbo) gl.deleteBuffer(hoverLineVbo);
        if (hoverLineVao) gl.deleteVertexArray(hoverLineVao);
        if (lineProgram) gl.deleteProgram(lineProgram);
        if (ptVbo) gl.deleteBuffer(ptVbo);
        if (ptVao) gl.deleteVertexArray(ptVao);
        if (ptProgram) gl.deleteProgram(ptProgram);
      } catch {
        // ignore lost context
      }
      lineVbo = null;
      lineVao = null;
      hoverLineVbo = null;
      hoverLineVao = null;
      lineProgram = null;
      ptVbo = null;
      ptVao = null;
      ptProgram = null;
      ptVboCapFloats = 0;
    },

    render(gl, options) {
      const state = getState();
      if (!lineProgram || !lineVao || !lineVbo || !state.enabled || state.opacity <= 0.01) return;

      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix || (proj.projectionTransition ?? 0) < 0.55) return;

      if (state.geometry && uploadedVersion !== state.geometryVersion) {
        gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo);
        gl.bufferData(gl.ARRAY_BUFFER, state.geometry.vertices, gl.DYNAMIC_DRAW);
        vertexCount = state.geometry.vertexCount;
        uploadedVersion = state.geometryVersion;
      }

      const hoverVer = state.hoveredBolideVersion ?? 0;
      if (hoverLineVbo && hoverUploadedVersion !== hoverVer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, hoverLineVbo);
        if (state.hoveredBolide && state.hoveredBolide.vertexCount >= 2) {
          gl.bufferData(gl.ARRAY_BUFFER, state.hoveredBolide.vertices, gl.DYNAMIC_DRAW);
          hoverVertexCount = state.hoveredBolide.vertexCount;
        } else {
          hoverVertexCount = 0;
        }
        hoverUploadedVersion = hoverVer;
      }

      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevBlend = gl.isEnabled(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const cp = proj.clippingPlane ?? [0, 0, 1, 0];
      const hasHoverBolide = Boolean(state.hoveredBolide && hoverLineVao && hoverVertexCount >= 2);

      // Pass 1: 3D Lines (Magnetosphere, Bow Shock, Solar Wind Guides, Keplerian Asteroids, ISS, Auroras)
      if (vertexCount >= 2 || hasHoverBolide) {
        gl.useProgram(lineProgram);
        if (uMainMatrix) gl.uniformMatrix4fv(uMainMatrix, false, proj.mainMatrix as Float32Array);
        if (uClippingPlane) gl.uniform4f(uClippingPlane, cp[0], cp[1], cp[2], cp[3]);
        if (uTransition) gl.uniform1f(uTransition, proj.projectionTransition ?? 1);
        if (uTime) gl.uniform1f(uTime, state.timeSec);
        if (uOpacity) gl.uniform1f(uOpacity, state.opacity);
        if (uZoom) gl.uniform1f(uZoom, state.zoom);

        if (vertexCount >= 2) {
          gl.bindVertexArray(lineVao);
          gl.drawArrays(gl.LINES, 0, vertexCount);
        }

        // Pass 1b: Dynamic real NASA CNEOS 3D trajectory for the hovered/selected bolide (additive plasma glow)
        if (hasHoverBolide && hoverLineVao) {
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.bindVertexArray(hoverLineVao);
          gl.drawArrays(gl.LINES, 0, hoverVertexCount);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        gl.bindVertexArray(null);
      }

      // Pass 2: 3D Solar Wind Plasma Ions + Glowing 3D Bodies + Live Animated Bolide Fireball (GL_POINTS, zero-alloc!)
      const streams = state.geometry?.solarStreams;
      const objMarkers = state.geometry?.objectMarkers;
      const objCount = state.geometry?.objectMarkerCount ?? 0;
      const perStream = 5;
      const neededSolarFloats = (streams?.length ?? 0) * perStream * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
      if (neededSolarFloats > solarReuseBuf.length) {
        solarReuseBuf = new Float32Array(Math.ceil(neededSolarFloats * 1.35));
      }
      const sampled =
        streams && streams.length > 0
          ? sampleSolarWindParticles3d(streams, state.timeSec, perStream, solarReuseBuf)
          : { data: solarReuseBuf, count: 0 };

      const bolidePtMax = state.hoveredBolide ? 20 : 0;
      const totalPtsEst = sampled.count + objCount + bolidePtMax;
      const neededPtFloats = totalPtsEst * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
      if (neededPtFloats > ptReuseBuf.length) {
        ptReuseBuf = new Float32Array(Math.ceil(neededPtFloats * 1.35));
      }

      let cursorFloats = 0;
      if (sampled.count > 0) {
        const sLen = sampled.count * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
        ptReuseBuf.set(sampled.data.subarray(0, sLen), cursorFloats);
        cursorFloats += sLen;
      }
      if (objCount > 0 && objMarkers) {
        const oLen = objCount * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
        ptReuseBuf.set(objMarkers.subarray(0, oLen), cursorFloats);
        cursorFloats += oLen;
      }
      let bolidePtCount = 0;
      if (state.hoveredBolide) {
        bolidePtCount = writeHoveredBolideFireballParticles(
          state.hoveredBolide,
          state.timeSec,
          ptReuseBuf,
          cursorFloats
        );
        cursorFloats += bolidePtCount * SOLAR_PARTICLE_FLOATS_PER_VERTEX;
      }

      const totalPts = sampled.count + objCount + bolidePtCount;
      if (ptProgram && ptVao && ptVbo && totalPts > 0) {
        gl.useProgram(ptProgram);
        gl.bindVertexArray(ptVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, ptVbo);
        const view = ptReuseBuf.subarray(0, cursorFloats);
        if (cursorFloats > ptVboCapFloats) {
          gl.bufferData(gl.ARRAY_BUFFER, ptReuseBuf, gl.DYNAMIC_DRAW);
          ptVboCapFloats = ptReuseBuf.length;
        } else {
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, view);
        }

        if (uPtMainMatrix) gl.uniformMatrix4fv(uPtMainMatrix, false, proj.mainMatrix as Float32Array);
        if (uPtClippingPlane) gl.uniform4f(uPtClippingPlane, cp[0], cp[1], cp[2], cp[3]);
        if (uPtTransition) gl.uniform1f(uPtTransition, proj.projectionTransition ?? 1);
        if (uPtOpacity) gl.uniform1f(uPtOpacity, state.opacity);
        if (uPtZoom) gl.uniform1f(uPtZoom, state.zoom);

        // Additive glow for energetic solar plasma particles, crisp 3D space bodies & streaking fireball
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, totalPts);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(null);
      }

      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      gl.depthMask(prevDepthMask);
      if (!prevBlend) gl.disable(gl.BLEND);

      // Zero-latency 3D anchor projection directly to CSS screen coords (zero layout reflow!)
      if (state.onProjectAnchors) {
        const anchors = state.geometry?.anchors ?? [];
        const canvas = gl.canvas as HTMLCanvasElement;
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
        const cssW = canvas.width / dpr;
        const cssH = canvas.height / dpr;
        const projected: ProjectedSpaceAnchor[] = [];
        if (state.zoom <= 5.6 && anchors.length > 0 && cssW > 0 && cssH > 0) {
          for (let i = 0; i < anchors.length; i++) {
            const a = anchors[i];
            const scr = projectGlobeVec3ToScreen(
              a.vec3,
              proj.mainMatrix as Float32Array,
              cp,
              cssW,
              cssH
            );
            if (scr) {
              projected.push({ anchor: a, x: scr.x, y: scr.y });
            }
          }
        }
        state.onProjectAnchors(projected);
      }
    },
  };
}

export interface EarthLightingSharedState {
  enabled: boolean;
  sunVec: VolumetricSunVector;
  zoom: number;
  isSoftwareGl: boolean;
}

const EARTH_DAY_NIGHT_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_mercator;
in vec2 v_merc_pos;
in vec3 v_sphere_pos;
in float v_horizon_dot;

uniform sampler2D u_lights_tex;
uniform sampler2D u_noise_tex;
uniform float u_has_lights;
uniform vec3 u_sun_dir;
uniform float u_transition;
uniform float u_zoom;

out vec4 fragColor;

const float PI = 3.14159265359;
const float RAD2DEG = 57.2957795131;

void main() {
  if (u_transition > 0.3 && v_horizon_dot < -0.005) {
    discard;
  }

  // Pixel-exact lat/lon across BOTH 3D Globe (true poles via atan) AND zoomed-in flat Mercator (ZERO zoom drift!)
  vec3 nPosGlobe = normalize(v_sphere_pos);
  float latGlobe = asin(clamp(nPosGlobe.y, -1.0, 1.0));
  float lonGlobeNorm = atan(nPosGlobe.x, nPosGlobe.z) / (2.0 * PI) + 0.5;
  float tMerc = exp(PI * (1.0 - 2.0 * clamp(v_merc_pos.y, 0.0004, 0.9996)));
  float tMerc2 = tMerc * tMerc;
  float latMerc = asin(clamp((tMerc2 - 1.0) / (tMerc2 + 1.0), -1.0, 1.0));
  float lonMercNorm = v_merc_pos.x;
  float lonMercRad = (lonMercNorm - 0.5) * 2.0 * PI;
  vec3 nPosMerc = vec3(sin(lonMercRad) * cos(latMerc), sin(latMerc), cos(lonMercRad) * cos(latMerc));

  float globeBlend = smoothstep(0.15, 0.85, u_transition);
  vec3 nPos = normalize(mix(nPosMerc, nPosGlobe, globeBlend));
  float latRad = asin(clamp(nPos.y, -1.0, 1.0));
  float lonNorm = globeBlend > 0.5 ? lonGlobeNorm : lonMercNorm;

  float latDeg = latRad * RAD2DEG;
  vec3 sunDir = normalize(u_sun_dir);
  float solarDot = dot(nPos, sunDir);
  float solarElevDeg = asin(clamp(solarDot, -1.0, 1.0)) * RAD2DEG;

  // Smooth, physically accurate solar elevation bands (ZERO harsh glowing orange stripe!)
  float nightProgress = smoothstep(2.0, -13.5, solarElevDeg);
  float zoomSoften = smoothstep(4.5, 11.0, u_zoom);
  float nightShadowAlpha = nightProgress * mix(0.79, 0.56, zoomSoften);

  float goldenBand = exp(-pow((solarElevDeg + 1.0) / 3.2, 2.0));
  float blueTwilightBand = exp(-pow((solarElevDeg + 6.8) / 4.8, 2.0));
  float terminatorFade = 1.0 - zoomSoften * 0.65;

  vec3 deepNightTint = vec3(0.007, 0.016, 0.048);
  vec3 twilightBlueTint = vec3(0.032, 0.088, 0.23);
  vec3 sunsetAmberTint = vec3(0.82, 0.42, 0.20);

  // =========================================================================
  // PHOTOREALISTIC 60FPS ARCTIC SEA-ICE (NORTH POLE) & ANTARCTIC PLATEAU (SOUTH POLE)
  // Uses ONLY 3 hardware-mipmapped planar texture taps (nPos.xz) -> ZERO polar circle,
  // ZERO polar pinch, ZERO meridian seam, and >60x faster than procedural 3D noise!
  // =========================================================================
  float polarCapAlpha = 0.0;
  vec3 polarSurfaceRgb = vec3(0.0);

  if (u_transition > 0.35 && latDeg > 78.5) {
    // NORTH POLE: Fractured Arctic pack ice (banquise), dark navy open-water leads & snow pressure ridges
    vec2 pUv = nPos.xz * 4.4;
    vec4 nMacro = texture(u_noise_tex, pUv * 0.85 + vec2(0.17, 0.29));
    vec4 nFloes = texture(u_noise_tex, pUv * 2.7 + (nMacro.rb - 0.5) * 0.14);
    vec4 nMicro = texture(u_noise_tex, pUv * 6.8 + vec2(-0.31, 0.41));

    // Organic jagged outer sea-ice boundary reaches 100% opacity by 84.35°N (completely erases the +-85.05° Mercator pole fan!)
    float edgeLat = 80.2 + (nMacro.r - 0.5) * 2.6 + (nFloes.r - 0.5) * 1.0;
    polarCapAlpha = smoothstep(edgeLat, 84.35, latDeg);

    // Worley floes (G) carve drifting ice plates separated by dark abyssal Arctic leads
    float leadMask = smoothstep(0.34, 0.08, nFloes.g) * (0.48 + 0.52 * (1.0 - smoothstep(85.8, 89.2, latDeg)));
    float iceDensity = clamp(nFloes.g * 0.62 + nMacro.r * 0.28 + nMicro.b * 0.18, 0.0, 1.0);
    float ridgeGlow = smoothstep(0.56, 0.90, nMicro.a * 0.65 + nFloes.a * 0.35);

    vec3 arcticOcean = vec3(0.024, 0.064, 0.132);
    vec3 thinIce = vec3(0.56, 0.72, 0.85);
    vec3 packSnow = vec3(0.88, 0.93, 0.98);
    vec3 ridgeBlue = vec3(0.72, 0.86, 0.97);

    vec3 albedo = mix(thinIce, packSnow, smoothstep(0.28, 0.78, iceDensity));
    albedo = mix(albedo, ridgeBlue, ridgeGlow * 0.30);
    albedo = mix(albedo, arcticOcean, leadMask * 0.88);

    // Physically calibrated polar solar illumination + soft moonlit/aurora sheen during polar winter so banquise stays legible
    float sunFactor = smoothstep(-7.5, 18.0, solarElevDeg);
    float diffuse = 0.26 + 0.74 * pow(max(0.0, solarDot), 0.52);
    vec3 dayLit = albedo * mix(0.68, 1.04, diffuse);
    dayLit = mix(dayLit, dayLit * vec3(1.16, 0.84, 0.66), goldenBand * 0.58);
    vec3 nightIce = mix(vec3(0.065, 0.115, 0.205), vec3(0.145, 0.235, 0.365), smoothstep(0.25, 0.82, iceDensity));
    nightIce = mix(nightIce, vec3(0.11, 0.26, 0.34), ridgeGlow * 0.25);
    vec3 polarNightCol = mix(nightIce, vec3(0.012, 0.028, 0.064), leadMask * 0.90);
    polarSurfaceRgb = mix(polarNightCol, dayLit, sunFactor);
  } else if (u_transition > 0.35 && latDeg < -78.2) {
    // SOUTH POLE: Sculpted East/West Antarctic ice plateau, solar slope shading & katabatic sastrugi dunes
    vec2 pUv = nPos.xz * 4.0;
    vec4 nDome = texture(u_noise_tex, pUv * 0.72 + vec2(0.41, 0.13));
    vec4 nDomeSun = texture(u_noise_tex, pUv * 0.72 + vec2(0.41, 0.13) + sunDir.xz * 0.042);
    vec4 nSastrugi = texture(u_noise_tex, pUv * 4.6 + (nDome.rb - 0.5) * 0.10);

    // Organic irregular plateau blend reaches 100% opacity by -84.35°S (completely erases the +-85.05° Mercator pole fan!)
    float edgeLat = -79.4 + (nDome.r - 0.5) * 2.4 + (nSastrugi.r - 0.5) * 0.9;
    polarCapAlpha = smoothstep(edgeLat, -84.35, latDeg);

    // True directional solar slope shading across glacial ice domes & katabatic snow ridges
    float slope = clamp((nDome.r - nDomeSun.r) * 8.2 + (nSastrugi.a - 0.5) * 0.42, -0.58, 0.68);
    float elevationSnow = clamp(nDome.r * 0.58 + nSastrugi.b * 0.24 + 0.22, 0.0, 1.0);

    vec3 glacialValley = vec3(0.56, 0.73, 0.90);
    vec3 plateauSnow = vec3(0.92, 0.955, 0.99);
    vec3 sastrugiCrest = vec3(0.975, 0.99, 1.0);

    vec3 albedo = mix(glacialValley, plateauSnow, smoothstep(0.24, 0.76, elevationSnow));
    albedo = mix(albedo, sastrugiCrest, smoothstep(0.56, 0.90, nSastrugi.a) * 0.38);

    float sunFactor = smoothstep(-7.5, 18.0, solarElevDeg);
    float reliefLight = clamp(0.76 + slope * 0.38, 0.44, 1.12);
    vec3 dayLit = albedo * reliefLight;
    // Cool glacial blue in shadowed hollows, warm apricot on sunlit ridges at low polar sun
    dayLit = mix(dayLit, dayLit * vec3(0.83, 0.92, 1.08), clamp(-slope * 0.72, 0.0, 0.45));
    dayLit = mix(dayLit, dayLit * vec3(1.18, 0.83, 0.64), goldenBand * 0.62);
    vec3 polarNightCol = mix(vec3(0.035, 0.068, 0.135), vec3(0.11, 0.18, 0.30), elevationSnow);
    polarSurfaceRgb = mix(polarNightCol, dayLit, sunFactor);
  }

  // Base darkening tint for non-polar basemap regions (subtle natural dusk — zero harsh orange reflection!)
  vec3 shadowRgb = mix(deepNightTint, twilightBlueTint, blueTwilightBand * 0.55) * nightShadowAlpha;
  vec3 twilightGlow = sunsetAmberTint * goldenBand * 0.055 * terminatorFade;

  // Real NASA VIIRS Black Marble golden city lights — STRICTLY on the night hemisphere!
  vec3 cityRgb = vec3(0.0);
  if (u_has_lights > 0.5 && solarElevDeg < 0.5 && polarCapAlpha < 0.85) {
    vec2 eqUv = vec2(lonNorm, 0.5 - latRad / PI);
    vec3 lightsSample = texture(u_lights_tex, eqUv).rgb;
    float lum = max(lightsSample.r, max(lightsSample.g, lightsSample.b));
    float cityMask = pow(smoothstep(0.09, 0.88, lum), 0.74);
    float lightsVis = smoothstep(0.0, -9.5, solarElevDeg);
    float cityZoomBoost = mix(1.28, 0.0, smoothstep(3.6, 5.8, u_zoom));
    vec3 incandescent = mix(vec3(1.0, 0.58, 0.18), vec3(1.0, 0.93, 0.72), cityMask);
    cityRgb = incandescent * cityMask * lightsVis * cityZoomBoost * (1.0 - polarCapAlpha);
  }

  // Subtle physical Rayleigh horizon halo strictly at the outer orbital rim (ZERO plastic glass sheen!)
  vec3 limbRgb = vec3(0.0);
  float limbAlpha = 0.0;
  if (u_transition > 0.35) {
    float fresnel = pow(1.0 - clamp(v_horizon_dot, 0.0, 1.0), 5.6);
    float dayLimb = smoothstep(-8.0, 14.0, solarElevDeg);
    float limbFade = (1.0 - smoothstep(2.8, 6.2, u_zoom)) * smoothstep(-0.005, 0.045, v_horizon_dot);
    vec3 rayleighBlue = vec3(0.24, 0.58, 0.96);
    vec3 rayleighSunset = vec3(0.88, 0.46, 0.24);
    vec3 limbColor = mix(rayleighBlue, rayleighSunset, goldenBand * 0.42);
    float limbStrength = fresnel * (dayLimb * 0.30 + goldenBand * 0.10) * limbFade;
    limbRgb = limbColor * limbStrength;
    limbAlpha = limbStrength * 0.20;
  }

  // Composite non-polar atmospheric night/twilight pass seamlessly with opaque photorealistic polar ice caps
  float baseAlpha = clamp(nightShadowAlpha + goldenBand * 0.04 * terminatorFade + limbAlpha, 0.0, 0.86);
  vec3 baseRgb = shadowRgb + twilightGlow + cityRgb + limbRgb;

  float outAlpha = mix(baseAlpha, 1.0, polarCapAlpha);
  vec3 outRgb = mix(baseRgb, polarSurfaceRgb + limbRgb, polarCapAlpha);

  if (outAlpha < 0.003 && length(outRgb) < 0.003) discard;
  fragColor = vec4(outRgb, outAlpha);
}
`;

/**
 * Physically accurate per-pixel WebGL2 3D Earth Day/Night Terminator, Civil/Nautical Twilight,
 * Real NASA VIIRS Black Marble Night City Lights, Rayleigh Atmospheric Limb Scattering,
 * and Full-Sphere Photorealistic Arctic Sea-Ice & Antarctic Ice-Sheet Polar Caps.
 */
export function createEarthDayNightAtmosphereLayer(
  getState: () => EarthLightingSharedState,
  onStatusChange?: (ready: boolean) => void
): CustomLayerInterface {
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let vbo: WebGLBuffer | null = null;
  let ibo: WebGLBuffer | null = null;
  let lightsTex: WebGLTexture | null = null;
  let noiseTex: WebGLTexture | null = null;
  let hasLights = false;
  let indexCount = 0;
  let disposed = false;

  let uMainMatrix: WebGLUniformLocation | null = null;
  let uFallbackMatrix: WebGLUniformLocation | null = null;
  let uClippingPlane: WebGLUniformLocation | null = null;
  let uTransition: WebGLUniformLocation | null = null;
  let uElevationM: WebGLUniformLocation | null = null;
  let uWorldOffset: WebGLUniformLocation | null = null;
  let uLightsTex: WebGLUniformLocation | null = null;
  let uNoiseTex: WebGLUniformLocation | null = null;
  let uHasLights: WebGLUniformLocation | null = null;
  let uSunDir: WebGLUniformLocation | null = null;
  let uZoom: WebGLUniformLocation | null = null;

  return {
    id: 'earth-realistic-day-night',
    type: 'custom',
    renderingMode: '3d',

    onAdd(map, gl) {
      disposed = false;
      const state = getState();
      const mesh = buildFullSphereGlobeMesh(state.isSoftwareGl ? 64 : 108, state.isSoftwareGl ? 44 : 72);
      program = linkProgram(gl, FULL_SPHERE_VERTEX_SHADER, EARTH_DAY_NIGHT_FRAGMENT_SHADER);
      if (!program) {
        onStatusChange?.(false);
        return;
      }

      vao = gl.createVertexArray();
      vbo = gl.createBuffer();
      ibo = gl.createBuffer();
      lightsTex = gl.createTexture();
      noiseTex = gl.createTexture();
      if (!vao || !vbo || !ibo || !lightsTex || !noiseTex) {
        onStatusChange?.(false);
        return;
      }

      indexCount = mesh.indexCount;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
      const posLoc = gl.getAttribLocation(program, 'a_pos');
      if (posLoc >= 0) {
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);

      // Initialize 2x2 black texture until NASA VIIRS Black Marble finishes loading
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lightsTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        2,
        2,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(16)
      );
      gl.bindTexture(gl.TEXTURE_2D, null);

      // Upload pre-baked 256x256 seamless mipmapped Perlin-Worley texture for ultra-fast polar caps!
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        CLOUD_NOISE_SIZE,
        CLOUD_NOISE_SIZE,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        getCloudNoiseTextureData()
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);

      uMainMatrix = gl.getUniformLocation(program, 'u_main_matrix');
      uFallbackMatrix = gl.getUniformLocation(program, 'u_fallback_matrix');
      uClippingPlane = gl.getUniformLocation(program, 'u_clipping_plane');
      uTransition = gl.getUniformLocation(program, 'u_transition');
      uElevationM = gl.getUniformLocation(program, 'u_elevation_m');
      uWorldOffset = gl.getUniformLocation(program, 'u_world_offset');
      uLightsTex = gl.getUniformLocation(program, 'u_lights_tex');
      uNoiseTex = gl.getUniformLocation(program, 'u_noise_tex');
      uHasLights = gl.getUniformLocation(program, 'u_has_lights');
      uSunDir = gl.getUniformLocation(program, 'u_sun_dir');
      uZoom = gl.getUniformLocation(program, 'u_zoom');

      onStatusChange?.(true);

      // Load real NASA GIBS VIIRS Black Marble global night city lights asynchronously
      if (typeof Image !== 'undefined') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (disposed || !lightsTex) return;
          try {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, lightsTex);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.bindTexture(gl.TEXTURE_2D, null);
            hasLights = true;
            map.triggerRepaint();
          } catch {
            // ignore transient GL errors
          }
        };
        img.src = '/api/weather/earth-night-lights';
      }
    },

    onRemove(_map, gl) {
      disposed = true;
      hasLights = false;
      try {
        if (lightsTex) gl.deleteTexture(lightsTex);
        if (noiseTex) gl.deleteTexture(noiseTex);
        if (vbo) gl.deleteBuffer(vbo);
        if (ibo) gl.deleteBuffer(ibo);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      } catch {
        // ignore lost context
      }
      lightsTex = null;
      noiseTex = null;
      vbo = null;
      ibo = null;
      vao = null;
      program = null;
    },

    render(gl, options) {
      const state = getState();
      if (!program || !vao || !lightsTex || !state.enabled) return;
      const proj = options.defaultProjectionData;
      if (!proj?.mainMatrix) return;

      const prevDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean;
      const prevDepthTest = gl.isEnabled(gl.DEPTH_TEST);
      const prevCull = gl.isEnabled(gl.CULL_FACE);
      const prevBlend = gl.isEnabled(gl.BLEND);

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lightsTex);
      if (uLightsTex) gl.uniform1i(uLightsTex, 0);
      if (uHasLights) gl.uniform1f(uHasLights, hasLights ? 1.0 : 0.0);

      if (noiseTex && uNoiseTex) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, noiseTex);
        gl.uniform1i(uNoiseTex, 1);
      }
      gl.activeTexture(gl.TEXTURE0);

      if (uMainMatrix) gl.uniformMatrix4fv(uMainMatrix, false, proj.mainMatrix as Float32Array);
      if (uFallbackMatrix) {
        gl.uniformMatrix4fv(
          uFallbackMatrix,
          false,
          (proj.fallbackMatrix ?? proj.mainMatrix) as Float32Array
        );
      }
      if (uClippingPlane) {
        const cp = proj.clippingPlane ?? [0, 0, 1, 0];
        gl.uniform4f(uClippingPlane, cp[0], cp[1], cp[2], cp[3]);
      }
      const trans = proj.projectionTransition ?? 0;
      if (uTransition) gl.uniform1f(uTransition, trans);
      if (uElevationM) gl.uniform1f(uElevationM, 350.0);
      if (uSunDir) gl.uniform3f(uSunDir, state.sunVec.x, state.sunVec.y, state.sunVec.z);
      if (uZoom) gl.uniform1f(uZoom, state.zoom);

      const worldOffsets = trans < 0.05 ? [-1, 0, 1] : [0];
      for (const offset of worldOffsets) {
        if (uWorldOffset) gl.uniform1f(uWorldOffset, offset);
        gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
      }

      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.depthMask(prevDepthMask);
      if (prevDepthTest) gl.enable(gl.DEPTH_TEST);
      if (prevCull) gl.enable(gl.CULL_FACE);
      if (!prevBlend) gl.disable(gl.BLEND);
    },
  };
}

