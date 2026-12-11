/* Leaflet map controller: base layers, markers, route rendering, measuring. */
window.GM = window.GM || {};

GM.mapctrl = (function () {
  const cfg = GM.config;
  let map = null;
  let baseLayers = {};
  let current = null;
  let currentId = "standard";
  let scale = null;

  const markers = { dest: null, origin: null, me: null };
  const accuracy = { circle: null };
  const overlays = { results: new Map(), pois: new Map(), activeId: null };
  const routes = { layers: [], data: null, active: 0 };

  const hooks = { mapClick: null, contextMenu: null, routeSelect: null, poiSelect: null };

  const icons = {};

  function icon(kind, scale) {
    const key = kind + (scale || 1);
    if (icons[key]) return icons[key];
    const w = Math.round(27 * (scale || 1));
    const h = Math.round(43 * (scale || 1));
    const color = kind === "active" ? "#ea4335" : "#ea4335";
    const svg =
      '<svg class="gm-pin" width="' + w + '" height="' + h + '" viewBox="0 0 27 43" aria-hidden="true">' +
        '<path d="M13.5 0C6.05 0 0 6.05 0 13.5 0 23.63 13.5 43 13.5 43S27 23.63 27 13.5C27 6.05 20.95 0 13.5 0z" fill="' + color + '"/>' +
        '<circle cx="13.5" cy="13.5" r="5.1" fill="#fff"/>' +
      '</svg>';
    icons[key] = L.divIcon({
      className: "gm-pin-wrap",
      html: svg,
      iconSize: [w, h],
      iconAnchor: [w / 2, h],
      popupAnchor: [0, -h + 6]
    });
    return icons[key];
  }

  function dotIcon() {
    if (icons.dot) return icons.dot;
    icons.dot = L.divIcon({
      className: "gm-pin-wrap",
      html: '<div class="gm-dot"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });
    return icons.dot;
  }

  function poiIcon(iconName, active) {
    const key = "poi:" + iconName + (active ? ":a" : "");
    if (icons[key]) return icons[key];
    icons[key] = L.divIcon({
      className: "gm-pin-wrap",
      html: '<div class="gm-dot poi' + (active ? " is-active" : "") + '">' + GM.icon(iconName) + "</div>",
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
    return icons[key];
  }

  function meIcon() {
    if (icons.me) return icons.me;
    icons.me = L.divIcon({
      className: "gm-pin-wrap",
      html: '<div class="gm-me"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    return icons.me;
  }

  function init(el) {
    map = L.map(el, {
      center: cfg.center,
      zoom: cfg.zoom,
      zoomControl: false,
      attributionControl: true,
      minZoom: 3,
      maxZoom: 19,
      worldCopyJump: true,
      zoomAnimation: true,
      preferCanvas: false
    });
    map.attributionControl.setPosition("bottomleft");

    const stored = readStoredLayer();
    setBase(stored);

    scale = L.control.scale({ position: "bottomleft", metric: true, imperial: false, maxWidth: 120 });
    scale.addTo(map);

    map.on("click", function (event) {
      closeContextMenu();
      if (hooks.mapClick) hooks.mapClick(event.latlng, event.originalEvent);
    });
    map.on("contextmenu", function (event) {
      if (event.originalEvent && event.originalEvent.preventDefault) event.originalEvent.preventDefault();
      if (hooks.contextMenu) hooks.contextMenu(event.latlng, event.originalEvent);
    });
    map.on("dragstart zoomstart", closeContextMenu);
    map.on("moveend", closeContextMenu);
    map.getContainer().addEventListener("contextmenu", function (event) { event.preventDefault(); });

    return map;
  }

  function readStoredLayer() {
    try {
      const saved = localStorage.getItem(cfg.storage.layer);
      if (saved && cfg.baseLayers.some(function (l) { return l.id === saved; })) return saved;
    } catch (error) { /* storage disabled */ }
    return "standard";
  }

  function makeLayer(def) {
    return L.tileLayer(def.url, {
      maxZoom: 19,
      maxNativeZoom: def.maxZoom,
      minZoom: 3,
      attribution: def.attribution,
      className: def.night ? "tiles-night" : "",
      crossOrigin: true,
      detectRetina: false
    });
  }

  function setBase(id) {
    const def = cfg.baseLayers.filter(function (l) { return l.id === id; })[0] || cfg.baseLayers[0];
    if (current) map.removeLayer(current);
    if (!baseLayers[def.id]) baseLayers[def.id] = makeLayer(def);
    current = baseLayers[def.id];
    currentId = def.id;
    current.addTo(map);
    current.bringToBack();
    try { localStorage.setItem(cfg.storage.layer, def.id); } catch (error) { /* ignore */ }
    return def;
  }

  function currentBase() {
    return cfg.baseLayers.filter(function (l) { return l.id === currentId; })[0] || cfg.baseLayers[0];
  }

  function closeContextMenu() {
    const menu = document.getElementById("ctx-menu");
    if (menu && !menu.classList.contains("hidden")) {
      menu.classList.add("hidden");
      menu.innerHTML = "";
    }
  }

  function setPin(kind, latlng, opts) {
    opts = opts || {};
    if (markers[kind] && map.hasLayer(markers[kind])) map.removeLayer(markers[kind]);
    if (!latlng) { markers[kind] = null; return null; }
    const ll = L.latLng(latlng.lat != null ? latlng.lat : latlng[0], latlng.lng != null ? latlng.lng : latlng[1]);
    let marker;
    if (kind === "origin") marker = L.marker(ll, { icon: dotIcon(), zIndexOffset: 400 });
    else if (kind === "me") marker = L.marker(ll, { icon: meIcon(), zIndexOffset: 600 });
    else marker = L.marker(ll, { icon: icon("dest", 1), zIndexOffset: 500, draggable: !!opts.draggable });
    marker.addTo(map);
    if (opts.draggable && opts.onDragEnd) {
      marker.on("dragend", function () { opts.onDragEnd(marker.getLatLng()); });
    }
    markers[kind] = marker;
    return marker;
  }

  function clearPins() {
    Object.keys(markers).forEach(function (k) {
      if (markers[k]) { map.removeLayer(markers[k]); markers[k] = null; }
    });
  }

  function setMe(latlng, accuracyMeters) {
    if (accuracy.circle) { map.removeLayer(accuracy.circle); accuracy.circle = null; }
    if (!latlng) return;
    setPin("me", latlng);
    if (accuracyMeters) {
      accuracy.circle = L.circle(latlng, {
        radius: accuracyMeters,
        color: "#1a73e8",
        weight: 1,
        opacity: .4,
        fillColor: "#1a73e8",
        fillOpacity: .12,
        interactive: false
      }).addTo(map);
    }
  }

  function clearMe() {
    if (markers.me) { map.removeLayer(markers.me); markers.me = null; }
    if (accuracy.circle) { map.removeLayer(accuracy.circle); accuracy.circle = null; }
  }

  /* ---- result markers ---------------------------------------------------- */
  function clearResults() {
    overlays.results.forEach(function (marker) { map.removeLayer(marker); });
    overlays.results.clear();
  }

  function showResults(items, onSelect) {
    clearResults();
    items.forEach(function (item, index) {
      const marker = L.marker([item.lat, item.lon], {
        icon: icon(index === 0 ? "active" : "plain", index === 0 ? 1 : 0.85),
        zIndexOffset: 300 - index,
        riseOnHover: true
      }).addTo(map);
      marker.on("click", function () {
        if (onSelect) onSelect(item, index);
      });
      overlays.results.set(item.id, marker);
    });
  }

  function focusResult(id) {
    const marker = overlays.results.get(id);
    if (!marker) return false;
    marker.setIcon(icon("active", 1.05));
    marker.setZIndexOffset(450);
    overlays.results.forEach(function (other, key) {
      if (key !== id) {
        other.setIcon(icon("plain", 0.85));
        other.setZIndexOffset(300);
      }
    });
    return true;
  }

  /* ---- POI markers ------------------------------------------------------- */
  function clearPois() {
    overlays.pois.forEach(function (marker) { map.removeLayer(marker); });
    overlays.pois.clear();
    overlays.activeId = null;
  }

  function showPois(items) {
    clearPois();
    items.forEach(function (item) {
      const marker = L.marker([item.lat, item.lon], {
        icon: poiIcon(item.icon || "pin", false),
        zIndexOffset: 200,
        riseOnHover: true
      }).addTo(map);
      marker._gmItem = item;
      marker.on("click", function () {
        if (hooks.poiSelect) hooks.poiSelect(item);
      });
      overlays.pois.set(item.id, marker);
    });
  }

  function focusPoi(item) {
    overlays.pois.forEach(function (marker, id) {
      const isActive = id === item.id;
      marker.setIcon(poiIcon(marker._gmItem.icon || "pin", isActive));
      marker.setZIndexOffset(isActive ? 260 : 200);
    });
  }

  /* ---- routes ------------------------------------------------------------ */
  function clearRoutes() {
    routes.layers.forEach(function (layer) {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    routes.layers = [];
    routes.data = null;
    routes.active = 0;
  }

  function routeStyle(index, mode, active) {
    const walking = mode === "foot";
    const color = active ? "#1a73e8" : "#a6adb8";
    const dash = walking ? "0.1 11" : null;
    return {
      color: color,
      weight: active ? 6 : 5,
      opacity: active ? 1 : .85,
      lineCap: walking ? "round" : "round",
      lineJoin: "round",
      dashArray: dash,
      interactive: !active
    };
  }

  function drawRoutes(data, activeIndex, mode) {
    clearRoutes();
    routes.data = data;
    routes.active = activeIndex || 0;
    const order = data.routes.map(function (_, i) { return i; });
    order.sort(function (a, b) {
      if (a === routes.active) return 1;
      if (b === routes.active) return -1;
      return 0;
    });

    order.forEach(function (index) {
      const route = data.routes[index];
      const coords = route.geometry.coordinates.map(function (pair) { return [pair[1], pair[0]]; });
      const active = index === routes.active;
      if (active) {
        const casing = L.polyline(coords, {
          color: mode === "foot" ? "#ffffff" : "#ffffff",
          weight: 11,
          opacity: 1,
          lineCap: "round",
          lineJoin: "round",
          interactive: false
        }).addTo(map);
        routes.layers.push(casing);
      }
      const line = L.polyline(coords, routeStyle(index, mode, active)).addTo(map);
      if (index !== routes.active) {
        line.on("click", function () {
          if (hooks.routeSelect) hooks.routeSelect(index);
        });
        line.on("mouseover", function () { line.setStyle({ weight: 7, opacity: 1 }); });
        line.on("mouseout", function () { line.setStyle({ weight: 5, opacity: .85 }); });
      }
      routes.layers.push(line);
    });

    return routes.layers;
  }

  function fitRoute(padding) {
    if (!routes.data) return;
    const bounds = L.latLngBounds([]);
    routes.data.routes.forEach(function (route) {
      route.geometry.coordinates.forEach(function (pair) { bounds.extend([pair[1], pair[0]]); });
    });
    if (bounds.isValid()) fitBounds(bounds, padding);
  }

  /* ---- measurement ------------------------------------------------------- */
  let measureState = { on: false, points: [], line: null, marks: [] };

  function startMeasure(latlng) {
    stopMeasure();
    measureState.on = true;
    if (latlng) addMeasurePoint(latlng);
  }

  function addMeasurePoint(latlng) {
    if (!measureState.on) return;
    const point = [latlng.lat, latlng.lng];
    measureState.points.push(point);
    const mark = L.marker(point, {
      icon: L.divIcon({ className: "gm-pin-wrap", html: '<div class="gm-measure-pt"></div>', iconSize: [10, 10], iconAnchor: [5, 5] }),
      interactive: false
    }).addTo(map);
    measureState.marks.push(mark);
    if (!measureState.line) {
      measureState.line = L.polyline(measureState.points, {
        color: "#202124",
        weight: 3,
        dashArray: "6 6",
        interactive: false
      }).addTo(map);
    } else {
      measureState.line.setLatLngs(measureState.points);
    }
  }

  function measureTotal() {
    let total = 0;
    for (let i = 1; i < measureState.points.length; i += 1) {
      total += GM.util.haversine(measureState.points[i - 1], measureState.points[i]);
    }
    return total;
  }

  function stopMeasure() {
    measureState.marks.forEach(function (mark) { if (map.hasLayer(mark)) map.removeLayer(mark); });
    if (measureState.line && map.hasLayer(measureState.line)) map.removeLayer(measureState.line);
    measureState = { on: false, points: [], line: null, marks: [] };
  }

  function isMeasuring() {
    return measureState.on;
  }

  /* ---- view helpers ------------------------------------------------------ */
  function fitBounds(bounds, padding) {
    if (!bounds) return;
    const opts = { padding: padding || [60, 60], maxZoom: 17, animate: true };
    if (L.latLngBounds(bounds).isValid()) map.fitBounds(bounds, opts);
  }

  function fitItems(items, padding) {
    if (!items.length) return;
    const bounds = L.latLngBounds(items.map(function (i) { return [i.lat, i.lon]; }));
    fitBounds(bounds.pad(0.25), padding);
  }

  function flyTo(lat, lon, zoom) {
    map.flyTo([lat, lon], zoom || Math.max(map.getZoom(), 15), { duration: 1.1 });
  }

  function setView(lat, lon, zoom) {
    map.setView([lat, lon], zoom || map.getZoom());
  }

  return {
    init: init,
    map: function () { return map; },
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
    closeContextMenu: closeContextMenu,
    onMapClick: function (fn) { hooks.mapClick = fn; },
    onContextMenu: function (fn) { hooks.contextMenu = fn; },
    onRouteSelect: function (fn) { hooks.routeSelect = fn; },
    onPoiSelect: function (fn) { hooks.poiSelect = fn; },
    measure: {
      start: startMeasure,
      add: addMeasurePoint,
      total: measureTotal,
      stop: stopMeasure,
      isOn: isMeasuring
    }
  };
})();
