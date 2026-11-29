import { CITY_PRESETS } from './presets.mjs';
import { pm25ToAqi, getAqiCategory } from './impact-engine.mjs';

const FETCH_TIMEOUT_MS = 3500;

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function deriveInversionStrength(pm25, windKmh) {
  if (pm25 >= 150 && windKmh <= 7) return 'Severe';
  if (pm25 >= 75 && windKmh <= 10) return 'High';
  if (pm25 >= 35 && windKmh <= 14) return 'Moderate';
  return 'Low';
}

async function geocodeQuery(query) {
  const clean = query.trim();
  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  const primaryTerm = parts[0] || clean;
  const qualifier = parts.slice(1).join(' ').toLowerCase();

  const tryFetch = async (term) => {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=5&language=en&format=json`;
    const geoData = await fetchJsonWithTimeout(geoUrl);
    return Array.isArray(geoData?.results) ? geoData.results : [];
  };

  let results = await tryFetch(clean);
  if (results.length === 0 && primaryTerm !== clean) {
    results = await tryFetch(primaryTerm);
  }
  if (results.length === 0) return null;

  if (qualifier) {
    const matched = results.find((r) => {
      const hay = `${r.admin1 || ''} ${r.country || ''} ${r.country_code || ''}`.toLowerCase();
      return hay.includes(qualifier);
    });
    if (matched) return matched;
  }
  return results[0];
}

/**
 * Resolve air quality for a preset ID or custom city search query.
 * Attempts live Open-Meteo telemetry when online; falls back cleanly to curated presets.
 */
export async function getAirQualityForLocation({ cityId, query, lat, lon, preferLive = true } = {}) {
  let preset = cityId && CITY_PRESETS[cityId] ? CITY_PRESETS[cityId] : null;
  if (!preset && query) {
    const qLower = query.trim().toLowerCase();
    preset = Object.values(CITY_PRESETS).find((p) => p.name.toLowerCase().includes(qLower)) || null;
  }

  let targetLat = Number.isFinite(Number(lat)) ? Number(lat) : preset?.lat;
  let targetLon = Number.isFinite(Number(lon)) ? Number(lon) : preset?.lon;
  let resolvedName = preset?.name || query || 'New Delhi (NCR)';
  let resolvedCountry = preset?.country || '';

  if (preferLive && query && (!preset || query.toLowerCase() !== preset.name.toLowerCase())) {
    try {
      const first = await geocodeQuery(query);
      if (first) {
        targetLat = first.latitude;
        targetLon = first.longitude;
        resolvedName = first.admin1 ? `${first.name}, ${first.admin1}` : first.name;
        resolvedCountry = first.country || '';
      }
    } catch {
      // Offline or rate-limited: continue to fallback
    }
  }

  if (preferLive && Number.isFinite(targetLat) && Number.isFinite(targetLon)) {
    try {
      const aqUrl =
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${targetLat}&longitude=${targetLon}` +
        `&current=us_aqi,pm2_5,pm10,nitrogen_dioxide&timezone=auto`;
      const wxUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${targetLat}&longitude=${targetLon}` +
        `&current=temperature_2m,wind_speed_10m&timezone=auto`;

      const [aqData, wxData] = await Promise.all([
        fetchJsonWithTimeout(aqUrl),
        fetchJsonWithTimeout(wxUrl).catch(() => null)
      ]);

      const cur = aqData?.current;
      if (cur && Number.isFinite(cur.pm2_5)) {
        const pm25 = Math.round(cur.pm2_5);
        const aqi = Number.isFinite(cur.us_aqi) ? Math.round(cur.us_aqi) : pm25ToAqi(pm25);
        const pm10 = Number.isFinite(cur.pm10) ? Math.round(cur.pm10) : Math.round(pm25 * 1.45);
        const no2 = Number.isFinite(cur.nitrogen_dioxide) ? Math.round(cur.nitrogen_dioxide) : 45;
        const tempC = Number.isFinite(wxData?.current?.temperature_2m)
          ? Math.round(wxData.current.temperature_2m)
          : (preset?.tempC ?? 6);
        const windKmh = Number.isFinite(wxData?.current?.wind_speed_10m)
          ? Math.round(wxData.current.wind_speed_10m)
          : (preset?.windKmh ?? 6);

        return {
          source: 'live_open_meteo',
          cityId: preset?.id || 'custom',
          name: resolvedName,
          country: resolvedCountry,
          lat: targetLat,
          lon: targetLon,
          aqi,
          pm25,
          pm10,
          no2,
          tempC,
          windKmh,
          inversionStrength: deriveInversionStrength(pm25, windKmh),
          category: getAqiCategory(aqi),
          climateNote: preset?.climateNote || `Live atmospheric telemetry (${windKmh} km/h wind, ${tempC}°C)`,
          primaryDrivers: preset?.primaryDrivers || [
            'Winter urban traffic & cold-start NOx',
            'Residential space heating emissions',
            'Low wind boundary-layer stagnation'
          ],
          localContext: preset?.localContext || 'Use midday mixing hours for ventilation and short errands; run continuous indoor filtration.',
          updatedAt: cur.time || new Date().toISOString()
        };
      }
    } catch {
      // Fall through cleanly to preset / synthetic winter baseline
    }
  }

  const fallback = preset || CITY_PRESETS.delhi;
  return {
    source: 'preset_baseline',
    ...fallback,
    cityId: preset?.id || (query || Number.isFinite(Number(lat)) ? 'custom' : fallback.id),
    name: preset ? fallback.name : (resolvedName || query || fallback.name),
    country: preset ? fallback.country : (resolvedCountry || ''),
    lat: Number.isFinite(Number(targetLat)) ? Number(targetLat) : fallback.lat,
    lon: Number.isFinite(Number(targetLon)) ? Number(targetLon) : fallback.lon,
    category: getAqiCategory(fallback.aqi),
    updatedAt: new Date().toISOString()
  };
}
