# Open Maps

A Google Maps–style web map with **3D buildings**: place search, place cards, turn-by-turn
directions, nearby places, map layers and saved places — built **entirely on OpenStreetMap
data**, with no Google APIs, no API keys, and no build step.

```
index.html          app shell + inline SVG icon sprite
css/styles.css      design system (Google Maps visual language, responsive + print)
js/config.js        data sources, map layers, POI categories
js/util.js          helpers + network layer (Nominatim / OSRM / Overpass)
js/mapctrl.js       MapLibre controller: raster basemaps, markers, routes, measure, tilt
js/buildings.js     3D building extraction from OSM footprints (Overpass → fill-extrusion)
js/places.js        search, suggestions, place details, nearby POIs
js/directions.js    routing, route cards, turn-by-turn steps
js/app.js           panel routing, URL state, saved/recents, menus, shortcuts
```

## Run it

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

Requires a WebGL-capable browser. The map engine (MapLibre GL JS) loads from unpkg, so the
page needs internet access even though there is no backend.

## What it does

**3D buildings**
- Real extrusions from OpenStreetMap footprints fetched with Overpass for the current view.
- Heights from `height`, else `building:levels` (≈3.1 m per level, plus `roof:levels`),
  else a stable pseudo-random default so unlabelled blocks still read as a city.
- `min_height` / `building:min_height` become the extrusion base, so bridges and building
  parts that start mid-air sit correctly above the ground.
- Colour variation by building type, plus sun-style shading from a fixed light source.
- Tilt with the 3D button, right-drag, or two-finger drag on touch. The layer only loads
  above zoom 14 and only while tilted, keeping Overpass traffic sane; each response is
  capped at 2500 buildings per view and stale requests are aborted.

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
- Route drawn as a white-cased blue line, dotted while walking.
- Arrival time, total distance/duration, print-friendly step sheet, copy-link.

**Map**
- 5 base layers: Standard OSM, Humanitarian (HOT), Cycling (CyclOSM), Terrain (OpenTopoMap), Night.
- Drag-to-rotate with a live compass needle, pitch/3D toggle, geolocation with accuracy ring.
- Right-click context menu: What's here? / directions from/to / measure distance / copy coordinates.
- Haversine measuring tool, click anywhere to reverse-geocode a pin.
- Deep links for place, query and route state; `/` or `⌘K` focuses search, `D` opens directions.
- Mobile layout switches the side panel to a bottom sheet.

## Data sources

| Purpose | Service | Notes |
| --- | --- | --- |
| Tiles | `tile.openstreetmap.org`, HOT, CyclOSM, OpenTopoMap | Raster OSM-derived basemaps, attribution kept on screen |
| Geocoding | Nominatim (`nominatim.openstreetmap.org`) | Client-throttled to ≤1 request/second |
| Routing | OSRM demo (`router.project-osrm.org`) | Public demo; **car profile only in practice** |
| POIs | Overpass API (`overpass-api.de`) | Category queries around a point |
| 3D buildings | Overpass API (`overpass-api.de`) | `way["building"]` footprints for the visible bbox |

Map data © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).

Because the public OSRM demo server only serves the car network reliably, cycling and walking
requests automatically fall back to the driving network and the UI labels the result
(“driving network”). Point `GM.config.endpoints` at your own OSRM instance to get real
per-profile routes; the only change needed is `endpoints.osrm` in `js/config.js`.

## Why the buildings look like this

OpenStreetMap stores building **footprints** and, where mappers added them, heights — it does
not store facades, textures or interiors. So the 3D view is real geometry with honest
approximations, not a photorealistic mesh:

- Buildings without height tags get a default height; that is an estimate, not survey data.
- Roofs are flat extrusions. `roof:shape` is not modelled.
- Only buildings mapped in OSM exist. Unmapped areas stay flat.
- Loading is per-view and capped, so a dense downtown at low zoom shows the first 2500
  footprints rather than the whole city.

## Production notes

The public endpoints above are fine for development and demos but are rate-limited and not
intended for production traffic. Before deploying for real users:

1. Host tiles yourself or use a commercial OSM tile provider — see
   [the OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
   Set `baseLayers[].url` in `js/config.js` to your tile URL (and a vector source if you want
   label-accurate 3D basemaps).
2. Run your own Nominatim, OSRM and Overpass instances, then update `endpoints` in `js/config.js`.
3. Keep attribution visible; `index.html` already includes the required credit line.

## Known gaps

- No satellite imagery, Street View, live traffic, transit schedules or reviews: OSM has no
  equivalent free data for these, and faking them would be dishonest.
- Search quality is Nominatim's, not Google's.
- Place cards show OSM tags, not photos.
- 3D is untextured extruded geometry, not Google's photogrammetry.

## Deploy to GitHub Pages

Push the folder to a repository and enable Pages for the branch root (Settings → Pages →
Deploy from a branch → `/ (root)`). No build step, no environment variables, no keys.
