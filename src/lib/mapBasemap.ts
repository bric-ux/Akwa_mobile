/**
 * Même fond que le site : OpenStreetMap France (commerces, restaurants, parcs).
 *
 * OSM France génère à la demande les tuiles peu consultées (zoom élevé à Abidjan) :
 * une tuile peut mettre plus de 20 s, sans jamais déclencher d'erreur. On n'attend donc
 * pas : si les tuiles OSM France ne sont pas toutes là après un court délai, on glisse
 * le fond Esri rues SOUS la couche OSM France (les tuiles OSM qui arrivent passent
 * devant, les trous restent couverts). Si aucune tuile OSM ne charge, on la retire.
 * Le snippet suppose une variable Leaflet `map` déjà créée.
 */
export const AKWA_LEAFLET_BASEMAP_JS = `
(function attachAkwaBasemap(map) {
  var STALL_MS = 3000;
  var primary = L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    maxZoom: 20,
    subdomains: 'abc',
    zIndex: 2
  });
  var fallback = null;
  var primaryOn = true;
  var loaded = 0, errors = 0, stallTimer = null;

  function useFallback(dropPrimary) {
    if (!fallback) {
      fallback = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri',
        maxZoom: 19,
        zIndex: 1
      }).addTo(map);
    }
    if (dropPrimary && primaryOn) {
      primaryOn = false;
      if (stallTimer) clearTimeout(stallTimer);
      try { map.removeLayer(primary); } catch (e) {}
    }
  }

  // À chaque chargement (ouverture, déplacement, zoom) : délai de grâce pour OSM France.
  primary.on('loading', function () {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(function () {
      stallTimer = null;
      if (primaryOn) useFallback(loaded === 0);
    }, STALL_MS);
  });
  primary.on('load', function () {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
  });
  primary.on('tileload', function () { loaded += 1; });
  primary.on('tileerror', function () {
    errors += 1;
    if (loaded === 0 && errors >= 2) useFallback(true);
  });
  primary.addTo(map);
})(map);
`.trim();

export const AKWA_MAP_BASE_CSS = `
.leaflet-container { background: #e7eef2; }
.leaflet-control-attribution {
  font-size: 10px;
  line-height: 1.2;
  padding: 2px 6px;
  color: #64748b;
  background: rgba(255,255,255,0.82);
}
`.trim();
