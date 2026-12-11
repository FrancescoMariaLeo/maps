# Open Maps

A Google Maps–style web map: place search, place cards, turn-by-turn directions, nearby places,
map layers and saved places — built **entirely on OpenStreetMap data**, with no Google APIs,
no API keys, and no build step.

```
index.html          app shell + inline SVG icon sprite
css/styles.css      design system (Google Maps visual language, responsive + print)
js/config.js        data sources, map layers, POI categories
js/util.js          helpers + network layer (Nominatim / OSRM / Overpass)
js/mapctrl.js       Leaflet controller: layers, pins, routes, measuring
js/places.js        search, suggestions, place details, nearby POIs
js/directions.js    routing, route cards, turn-by-turn steps
js/app.js           panel routing, URL state, saved/recents, menus, shortcuts
```

## Run it

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Opening `index.html` directly from disk also works, since every script is a classic script
(no ES modules) and all services send permissive CORS headers. A local server is still the
nicer option for testing.

## What it does

**Search**
- Type-ahead suggestions from Nominatim (debounced, keyboard navigable with ↑/↓/Enter).
- Result list plus numbered pins on the map, auto-fitted to the viewport.
- Recent searches and places stored in `localStorage`.

**Place card**
- Title, address, category, opening hours, phone, website, Wikipedia, coordinates.
- Live mini-map preview, `Directions / Save / Nearby / Share` actions.
- Share produces a deep link (`#place=lat,lon,name`) that reopens the exact card.

**Nearby** — 12 OSM categories (restaurants, cafés, bars, hotels, groceries, petrol, EV charging,
pharmacies, ATMs, parking, attractions, parks) queried through Overpass around the selected place,
sorted by distance, with map pins and a detail popup.

**Directions**
- Driving / cycling / walking profiles through OSRM.
- Multiple routes when alternatives exist; clicking a card or a grey line switches routes.
- Turn-by-turn steps with maneuver arrows, road names/refs, per-step distances, click-to-zoom.
- Route drawn with white casing + blue line (dotted while walking), auto fit-to-bounds.
- Arrival time, total distance/duration, print-friendly step sheet, copy-link.

**Map**
- 5 base layers: Standard OSM, Humanitarian (HOT), Cycling (CyclOSM), Terrain (OpenTopoMap), Night.
- Custom zoom, geolocation with accuracy circle, reset-view, scale bar, layer thumbnails.
- Right-click context menu: What's here? / directions from/to / measure distance / copy coordinates.
- Haversine measuring tool, click anywhere to reverse-geocode a pin.
- Deep links for place, query and route state; `/` or `⌘K` focuses search, `D` opens directions.
- Mobile layout switches the side panel to a bottom sheet.

## Data sources

| Purpose | Service | Notes |
| --- | --- | --- |
| Tiles | `tile.openstreetmap.org`, HOT, CyclOSM, OpenTopoMap | All OSM-derived; attribution kept on screen |
| Geocoding | Nominatim (`nominatim.openstreetmap.org`) | Client-throttled to ≤1 request/second |
| Routing | OSRM demo (`router.project-osrm.org`) | Public demo; **car profile only in practice** |
| POIs | Overpass API (`overpass-api.de`) | Category queries around a point |

Map data © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).

Because the public OSRM demo server only serves the car network reliably, cycling and walking
requests automatically fall back to the driving network and the UI labels the result
(“driving network”). Point `GM.config.endpoints` at your own OSRM instance to get real
per-profile routes; the only change needed is `endpoints.osrm` in `js/config.js`.

## Production notes

The public endpoints above are fine for development and demos but are rate-limited and not
intended for production traffic. Before deploying for real users:

1. Host tiles yourself or use a commercial OSM tile provider — see
   [the OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
   Set `baseLayers[].url` in `js/config.js` to your tile URL.
2. Run your own Nominatim and OSRM instances, then update `endpoints` in `js/config.js`.
3. Keep attribution visible; `index.html` already includes the required credit line.

## Known gaps

- No satellite imagery, Street View, live traffic, transit schedules or reviews: OSM has no
  equivalent free data for these, and faking them would be dishonest.
- Search quality is Nominatim's, not Google's.
- Place cards show OSM tags, not photos.

## Deploy to GitHub Pages

Push the folder to a repository and enable Pages for the branch root (Settings → Pages →
Deploy from a branch → `/ (root)`). No build step, no environment variables, no keys.
