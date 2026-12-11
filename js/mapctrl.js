/* MapLibre GL controller: WebGL map, raster OSM basemaps, markers, routes,
   turn-by-turn geometry, measuring and 3D tilt. */
window.GM = window.GM || {};

GM.mapctrl = (function () {
  const cfg = GM.config;

  let map = null;
  let currentId = "standard";
  let ready = false;

  const markers = { dest: null, origin: null, me: null };
  const results = new Map();
  const pois = new Map();
  const route = { data: null, active: 0, mode: "car" };
  const measureState = { on: false, points: [] };
  const pending = { routes: null };
  const hooks = {
    mapClick: null,
    contextMenu: null,
    routeSelect: null,
    poiSelect: null,
    viewChange: null,
    ready: null
  };

  function emptyFC() {
    return { type: "FeatureCollection", features: [] };
  }

  /* ---- style ------------------------------------------------------------- */
  function buildStyle() {
    const sources = {};
    const layers = [{ id: "background", type: "background", paint: { "background-color": "#dfe3e8" } }];

    cfg.baseLayers.forEach(function (def) {
      sources["base-" + def.id] = {
        type: "raster",
        tiles: [def.url],
        tileSize: 256,
        minzoom: 0,
        maxzoom: def.maxZoom,
        attribution: def.attribution
      };
      layers.push({
        id: "base-" + def.id,
        type: "raster",
        source: "base-" + def.id,
        layout: { visibility: def.id === currentId ? "visible" : "none" },
        paint: { "raster-fade-duration": 120 }
      });
    });

    return {
      version: 8,
      sources: sources,
      layers: layers,
      light: { anchor: "viewport", color: "#ffffff", intensity: 0.45, position: [1.2, 210, 30] }
    };
  }

  /* ---- element factories -------------------------------------------------- */
  function pinSvg(scale) {
    const w = Math.round(27 * (scale || 1));
    const h = Math.round(43 * (scale || 1));
    return '<svg class="gm-pin" width="' + w + '" height="' + h + '" viewBox="0 0 27 43" aria-hidden="true">' +
      '<path d="M13.5 0C6.05 0 0 6.05 0 13.5 0 23.63 13.5 43 13.5 43S27 23.63 27 13.5C27 6.05 20.95 0 13.5 0z" fill="#ea4335"/>' +
      '<circle cx="13.5" cy="13.5" r="5.1" fill="#fff"/>' +
    "</svg>";
  }

  function el(className, html) {
    const node = document.createElement("div");
    node.className = className;
    node.innerHTML = html;
    return node;
  }

  function pinElement(scale) {
    return el("gm-pin-wrap", pinSvg(scale));
  }

  function dotElement() {
    return el("gm-pin-wrap", '<div class="gm-dot"></div>');
  }

  function poiElement(iconName, active) {
    return el("gm-pin-wrap", '<div class="gm-dot poi' + (active ? " is-active" : "") + '">' + GM.icon(iconName) + "</div>");
  }

  function meElement() {
    return el("gm-pin-wrap", '<div class="gm-me"></div>');
  }

  function lngLat(latlng) {
    const lat = latlng.lat != null ? latlng.lat : latlng[0];
    const lng = latlng.lng != null ? latlng.lng : latlng[1];
    return [lng, lat];
  }

  /* ---- init --------------------------------------------------------------- */
  function init(container) {
    currentId = readStoredLayer();

    map = new maplibregl.Map({
      container: container,
      style: buildStyle(),
      center: [cfg.center[1], cfg.center[0]],
      zoom: cfg.zoom,
      minZoom: 3,
      maxZoom: 19,
      maxPitch: 70,
      dragRotate: true,
      pitchWithRotate: true,
      antialias: true,
      attributionControl: false,
      fadeDuration: 100
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");

    applyNightClass();

    map.on("click", function (event) {
      closeContextMenu();
      if (hooks.mapClick) hooks.mapClick({ lat: event.lngLat.lat, lng: event.lngLat.lng }, event.originalEvent);
    });

    map.on("contextmenu", function (event) {
      if (event.originalEvent && event.originalEvent.preventDefault) event.originalEvent.preventDefault();
      if (hooks.contextMenu) hooks.contextMenu({ lat: event.lngLat.lat, lng: event.lngLat.lng }, event.originalEvent);
    });

    map.getCanvas().addEventListener("contextmenu", function (event) { event.preventDefault(); });

    map.on("movestart", closeContextMenu);
    map.on("moveend", emitView);
    map.on("rotate", emitView);
    map.on("pitch", emitView);

    map.on("load", function () {
      ready = true;
      if (GM.buildings) GM.buildings.init(map);
      addRouteLayers();
      addMeasureLayers();
      applyBaseVisibility();
      if (pending.routes) drawRoutes.apply(null, pending.routes);
      GM.buildings && GM.buildings.sync();
      if (hooks.ready) hooks.ready();
    });

    map.on("error", function (event) {
      if (event && event.error && /abort/i.test(String(event.error.message || ""))) return;
    });

    return map;
  }

  function emitView() {
    if (!hooks.viewChange || !map) return;
    hooks.viewChange({ bearing: map.getBearing(), pitch: map.getPitch(), zoom: map.getZoom() });
  }

  /* ---- base layers -------------------------------------------------------- */
  function readStoredLayer() {
    try {
      const saved = localStorage.getItem(cfg.storage.layer);
      if (saved && cfg.baseLayers.some(function (l) { return l.id === saved; })) return saved;
    } catch (error) { /* storage disabled */ }
    return "standard";
  }

  function findBase(id) {
    return cfg.baseLayers.filter(function (l) { return l.id === id; })[0] || cfg.baseLayers[0];
  }

  function applyBaseVisibility() {
    if (!map) return;
    cfg.baseLayers.forEach(function (def) {
      if (map.getLayer("base-" + def.id)) {
        map.setLayoutProperty("base-" + def.id, "visibility", def.id === currentId ? "visible" : "none");
      }
    });
  }

  function applyNightClass() {
    const def = findBase(currentId);
    const container = map && map.getContainer();
    if (container) container.classList.toggle("map-night", !!def.night);
  }

  function setBase(id) {
    const def = findBase(id);
    currentId = def.id;
    if (ready) {
      applyBaseVisibility();
      applyNightClass();
    }
    try { localStorage.setItem(cfg.storage.layer, def.id); } catch (error) { /* ignore */ }
    return def;
  }

  function currentBase() {
    return findBase(currentId);
  }

  /* ---- pins --------------------------------------------------------------- */
  function removeMarker(kind) {
    if (markers[kind]) {
      markers[kind].remove();
      markers[kind] = null;
    }
  }

  function setPin(kind, latlng, options) {
    options = options || {};
    removeMarker(kind);
    if (!latlng) return null;

    let element;
    let anchor = "bottom";
    if (kind === "origin") { element = dotElement(); anchor = "center"; }
    else if (kind === "me") { element = meElement(); anchor = "center"; }
    else element = pinElement(1);

    const marker = new maplibregl.Marker({ element: element, anchor: anchor, draggable: !!options.draggable })
      .setLngLat(lngLat(latlng))
      .addTo(map);

    if (options.draggable && options.onDragEnd) {
      marker.on("dragend", function () { options.onDragEnd(marker.getLngLat()); });
    }

    markers[kind] = marker;
    return marker;
  }

  function clearPins() {
    ["dest", "origin", "me"].forEach(removeMarker);
  }

  function setMe(latlng, accuracyMeters) {
    setPin("me", latlng);
    if (accuracyMeters) {
      const ring = circlePolygon(latlng, accuracyMeters);
      if (!map.getSource("accuracy")) {
        map.addSource("accuracy", { type: "geojson", data: ring });
        map.addLayer({
          id: "accuracy-fill",
          type: "fill",
          source: "accuracy",
          paint: { "fill-color": "#1a73e8", "fill-opacity": 0.12 }
        });
        map.addLayer({
          id: "accuracy-line",
          type: "line",
          source: "accuracy",
          paint: { "line-color": "#1a73e8", "line-opacity": 0.4, "line-width": 1 }
        });
      } else {
        map.getSource("accuracy").setData(ring);
      }
    }
  }

  function clearMe() {
    removeMarker("me");
    ["accuracy-fill", "accuracy-line"].forEach(function (id) {
      if (map.getLayer(id)) map.removeLayer(id);
    });
    if (map.getSource("accuracy")) map.removeSource("accuracy");
  }

  function circlePolygon(center, radiusMeters) {
    const points = [];
    const lat = center.lat != null ? center.lat : center[0];
    const lng = center.lng != null ? center.lng : center[1];
    for (let i = 0; i <= 64; i += 1) {
      const angle = (i / 64) * Math.PI * 2;
      const dLat = (radiusMeters * Math.cos(angle)) / 111320;
      const dLng = (radiusMeters * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180));
      points.push([lng + dLng, lat + dLat]);
    }
    return {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [points] } }]
    };
  }

  /* ---- result markers ----------------------------------------------------- */
  function clearResults() {
    results.forEach(function (marker) { marker.remove(); });
    results.clear();
  }

  function showResults(items, onSelect) {
    clearResults();
    items.forEach(function (item, index) {
      const element = pinElement(index === 0 ? 1.05 : 0.85);
      const marker = new maplibregl.Marker({ element: element, anchor: "bottom" })
        .setLngLat([item.lon, item.lat])
        .addTo(map);
      element.addEventListener("click", function (event) {
        event.stopPropagation();
        if (onSelect) onSelect(item, index);
      });
      results.set(item.id, marker);
    });
  }

  function focusResult(id) {
    const marker = results.get(id);
    if (!marker) return false;
    results.forEach(function (other, key) {
      const node = other.getElement();
      node.innerHTML = pinSvg(key === id ? 1.05 : 0.85);
      node.classList.toggle("is-raised", key === id);
    });
    return true;
  }

  /* ---- POI markers -------------------------------------------------------- */
  function clearPois() {
    pois.forEach(function (marker) { marker.remove(); });
    pois.clear();
  }

  function showPois(items) {
    clearPois();
    items.forEach(function (item) {
      const element = poiElement(item.icon || "pin", false);
      const marker = new maplibregl.Marker({ element: element, anchor: "center" })
        .setLngLat([item.lon, item.lat])
        .addTo(map);
      marker._gmItem = item;
      element.addEventListener("click", function (event) {
        event.stopPropagation();
        if (hooks.poiSelect) hooks.poiSelect(item);
      });
      pois.set(item.id, marker);
    });
  }

  function focusPoi(item) {
    pois.forEach(function (marker, id) {
      const data = marker._gmItem;
      const node = marker.getElement();
      const next = poiElement((data && data.icon) || "pin", id === item.id);
      node.innerHTML = next.innerHTML;
    });
  }

  /* ---- routes ------------------------------------------------------------- */
  function addRouteLayers() {
    if (map.getSource("route")) return;
    map.addSource("route", { type: "geojson", data: emptyFC(), lineMetrics: true });

    map.addLayer({
      id: "route-casing",
      type: "line",
      source: "route",
      filter: ["all", ["==", ["get", "active"], true], ["!=", ["get", "mode"], "foot"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": 11 }
    });

    map.addLayer({
      id: "route-alt",
      type: "line",
      source: "route",
      filter: ["==", ["get", "active"], false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#a6adb8", "line-width": 5, "line-opacity": 0.9 }
    });

    map.addLayer({
      id: "route-main",
      type: "line",
      source: "route",
      filter: ["all", ["==", ["get", "active"], true], ["!=", ["get", "mode"], "foot"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#1a73e8", "line-width": 6 }
    });

    map.addLayer({
      id: "route-walk",
      type: "line",
      source: "route",
      filter: ["all", ["==", ["get", "active"], true], ["==", ["get", "mode"], "foot"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#1a73e8", "line-width": 5, "line-dasharray": [0.15, 1.6] }
    });

    map.on("click", "route-alt", function (event) {
      if (hooks.routeSelect && event.features && event.features.length) {
        hooks.routeSelect(event.features[0].properties.index);
      }
    });
    map.on("mouseenter", "route-alt", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "route-alt", function () { map.getCanvas().style.cursor = ""; });
  }

  function drawRoutes(data, activeIndex, mode) {
    if (!map || !map.getSource("route")) {
      pending.routes = [data, activeIndex, mode];
      return;
    }
    route.data = data;
    route.active = activeIndex || 0;
    route.mode = mode || "car";

    const features = data.routes.map(function (r, index) {
      return {
        type: "Feature",
        properties: {
          index: index,
          active: index === route.active,
          mode: route.mode
        },
        geometry: { type: "LineString", coordinates: r.geometry.coordinates }
      };
    });

    map.getSource("route").setData({ type: "FeatureCollection", features: features });
    fitRoute([80, 80]);
  }

  function clearRoutes() {
    route.data = null;
    pending.routes = null;
    if (map && map.getSource("route")) map.getSource("route").setData(emptyFC());
  }

  function fitRoute(padding) {
    if (!route.data) return;
    const bounds = new maplibregl.LngLatBounds();
    route.data.routes.forEach(function (r) {
      r.geometry.coordinates.forEach(function (pair) { bounds.extend(pair); });
    });
    if (bounds.isEmpty && bounds.isEmpty()) return;
    map.fitBounds(bounds, { padding: padding || 80, maxZoom: 17, duration: 900 });
  }

  /* ---- measuring ---------------------------------------------------------- */
  function addMeasureLayers() {
    if (map.getSource("measure")) return;
    map.addSource("measure", { type: "geojson", data: emptyFC() });
    map.addLayer({
      id: "measure-line",
      type: "line",
      source: "measure",
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#202124", "line-width": 3, "line-dasharray": [2, 2] }
    });
    map.addLayer({
      id: "measure-points",
      type: "circle",
      source: "measure",
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": 5,
        "circle-color": "#ffffff",
        "circle-stroke-color": "#202124",
        "circle-stroke-width": 2
      }
    });
  }

  function paintMeasure() {
    if (!map || !map.getSource("measure")) return;
    const features = measureState.points.map(function (point) {
      return {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: point }
      };
    });
    if (measureState.points.length > 1) {
      features.push({
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: measureState.points }
      });
    }
    map.getSource("measure").setData({ type: "FeatureCollection", features: features });
  }

  function startMeasure(latlng) {
    stopMeasure();
    measureState.on = true;
    if (latlng) addMeasurePoint(latlng);
  }

  function addMeasurePoint(latlng) {
    if (!measureState.on) return;
    measureState.points.push(lngLat(latlng));
    paintMeasure();
  }

  function measureTotal() {
    let total = 0;
    for (let i = 1; i < measureState.points.length; i += 1) {
      const a = measureState.points[i - 1];
      const b = measureState.points[i];
      total += GM.util.haversine([a[1], a[0]], [b[1], b[0]]);
    }
    return total;
  }

  function stopMeasure() {
    measureState.on = false;
    measureState.points = [];
    paintMeasure();
  }

  /* ---- view --------------------------------------------------------------- */
  function fitBounds(bounds, padding) {
    if (!bounds) return;
    map.fitBounds(bounds, { padding: padding || 80, maxZoom: 17, duration: 900 });
  }

  function fitItems(items, padding) {
    if (!items.length) return;
    const bounds = new maplibregl.LngLatBounds();
    items.forEach(function (item) { bounds.extend([item.lon, item.lat]); });
    const pad = padding && padding.length ? padding[0] : padding || 80;
    map.fitBounds(bounds, { padding: pad * 1.4, maxZoom: 16, duration: 900 });
  }

  function flyTo(lat, lon, zoom) {
    map.flyTo({
      center: [lon, lat],
      zoom: zoom || Math.max(map.getZoom(), 15),
      duration: 1000,
      essential: true
    });
  }

  function setView(lat, lon, zoom) {
    map.jumpTo({ center: [lon, lat], zoom: zoom || map.getZoom() });
  }

  function project(latlng) {
    return map.project(lngLat(latlng));
  }

  /* ---- 3D ---------------------------------------------------------------- */
  function is3D() {
    return !!map && map.getPitch() >= 20;
  }

  function set3D(on) {
    if (!map) return;
    map.easeTo({ pitch: on ? 55 : 0, duration: 800 });
    if (on && GM.buildings) GM.buildings.refresh(true);
    return on;
  }

  function toggle3D() {
    return set3D(!is3D());
  }

  function resetNorth() {
    if (!map) return;
    map.easeTo({ bearing: 0, duration: 600 });
  }

  function closeContextMenu() {
    const menu = document.getElementById("ctx-menu");
    if (menu && !menu.classList.contains("hidden")) {
      menu.classList.add("hidden");
      menu.innerHTML = "";
    }
  }

  return {
    init: init,
    map: function () { return map; },
    project: project,
    setBase: setBase,
    currentBase: currentBase,
    setPin: setPin,
    clearPins: clearPins,
    setMe: setMe,
    clearMe: clearMe,
    showResults: showResults,
    clearResults: clearResults,
    focusResult: focusResult,
    showPois: showPois,
    focusPoi: focusPoi,
    clearPois: clearPois,
    drawRoutes: drawRoutes,
    clearRoutes: clearRoutes,
    fitRoute: fitRoute,
    fitItems: fitItems,
    fitBounds: fitBounds,
    flyTo: flyTo,
    setView: setView,
    is3D: is3D,
    set3D: set3D,
    toggle3D: toggle3D,
    resetNorth: resetNorth,
    closeContextMenu: closeContextMenu,
    onMapClick: function (fn) { hooks.mapClick = fn; },
    onContextMenu: function (fn) { hooks.contextMenu = fn; },
    onRouteSelect: function (fn) { hooks.routeSelect = fn; },
    onPoiSelect: function (fn) { hooks.poiSelect = fn; },
    onViewChange: function (fn) { hooks.viewChange = fn; },
    onReady: function (fn) { hooks.ready = fn; if (ready) fn(); },
    measure: {
      start: startMeasure,
      add: addMeasurePoint,
      total: measureTotal,
      stop: stopMeasure,
      isOn: function () { return measureState.on; }
    }
  };
})();
