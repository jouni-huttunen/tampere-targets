// Nearest store to a home (FR-52): straight-line distance to the closest grocery store and the
// closest Alko among the ground-intel stores in infra.json (the same ones NV draws, FR-43).

const R_KM = 6371.0088;
const rad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km (the same formula as src/normalize.mjs, so ranges agree). */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(a));
}

/** Alko is its own kind; every other store group (Kesko, S, Lidl) is a grocery store. */
export const storeKind = (s) => (s.group === 'alko' ? 'alko' : 'grocery');

/**
 * The closest store of each kind to a point: `{ grocery, alko }`, each `{ store, km }` or null
 * (no point, no stores of that kind). km is rounded to 3 decimals like the place ranges.
 */
export function nearestStores(stores, lat, lon) {
  const best = { grocery: null, alko: null };
  if (lat == null || lon == null || !Array.isArray(stores)) return best;
  for (const s of stores) {
    if (s?.lat == null || s?.lon == null) continue;
    const km = haversineKm(lat, lon, s.lat, s.lon);
    const kind = storeKind(s);
    if (!best[kind] || km < best[kind].km) best[kind] = { store: s, km };
  }
  for (const kind of Object.keys(best)) {
    if (best[kind]) best[kind].km = Math.round(best[kind].km * 1000) / 1000;
  }
  return best;
}

/** "K-Market Kissanmaa"; a store named only by its chain adds the street ("Alko, Tammelankatu 25"). */
export function storeLabel(s) {
  if (!s) return '';
  return s.name === s.chain && s.addr ? `${s.name}, ${s.addr}` : s.name;
}
