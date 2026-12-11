/* 3D buildings: extruded OpenStreetMap footprints fetched from Overpass.
   Heights come from `height`, `building:levels` and `min_height`; everything
   else gets a plausible default so the city still reads as a city. */
window.GM = window.GM || {};

GM.buildings = (function () {
  const cfg = GM.config;

  const EMPTY = { type: "FeatureCollection", features: [] };
  const PALETTE = ["#d9d6cf", "#e4e1da", "#cbc7c0", "#dedad2", "#c5c1ba", "#e8e5de", "#d1cec7"];
  const COMMERCIAL = ["#c2c6cb", "#b7bcc2", "#ccd0d4", "#aeb3b9"];

  let map = null;
  let layer = false;
  let enabled = true;
  let controller = null;
  let timer = 0;
  let last = { key: null, count: 0 };
  let statusListener = null;
  let currentStatus = "";

  function init(instance) {
    map = instance;
    map.addSource("buildings", { type: "geojson", data: EMPTY });
    map.addLayer({
      id: "buildings-3d",
      type: "fill-extrusion",
      source: "buildings",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": ["get", "color"],
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-base": ["get", "base"],
        "fill-extrusion-opacity": 0.92,
        "fill-extrusion-vertical-gradient": true
      }
    });
    layer = true;

    map.on("moveend", function () { schedule(false); });
    map.on("pitch", function () { schedule(false); });
    sync();
    return true;
  }

  /* ---- visibility --------------------------------------------------------- */
  function shouldShow() {
    return !!(enabled && map && layer && map.getPitch() >= 18 && map.getZoom() >= 14);
  }

  function sync() {
    if (!map || !map.getLayer("buildings-3d")) return;
    const visible = shouldShow();
    map.setLayoutProperty("buildings-3d", "visibility", visible ? "visible" : "none");
    if (!visible) {
      setData(EMPTY);
      last.key = null;
      if (enabled && map.getPitch() >= 18 && map.getZoom() < 14) {
        status("Zoom in to load 3D buildings");
      }
      return;
    }
    schedule(true);
  }

  function schedule(immediate) {
    if (!map || !layer) return;
    clearTimeout(timer);
    timer = setTimeout(function () { refresh(false); }, immediate ? 0 : 650);
  }

  /* ---- fetch -------------------------------------------------------------- */
  async function refresh(force) {
    if (!shouldShow()) { sync(); return; }

    const bounds = map.getBounds();
    const south = bounds.getSouth();
    const west = bounds.getWest();
    const north = bounds.getNorth();
    const east = bounds.getEast();

    if (!isFinite(south) || !isFinite(north) || north - south > 0.14 || east - west > 0.22) {
      status("Zoom in to load 3D buildings");
      return;
    }

    const key = [south.toFixed(3), west.toFixed(3), north.toFixed(3), east.toFixed(3), Math.round(map.getZoom())].join("|");
    if (!force && key === last.key) return;
    last.key = key;

    if (controller) controller.abort();
    controller = new AbortController();
    const signal = controller.signal;

    status("Loading 3D buildings\u2026");

    const ql = "[out:json][timeout:25];way[\"building\"](" +
      south.toFixed(5) + "," + west.toFixed(5) + "," + north.toFixed(5) + "," + east.toFixed(5) +
      ");out geom 2500;";

    try {
      const elements = await GM.api.overpass(ql, { signal: signal, cache: false });
      if (signal.aborted) return;

      const features = [];
      elements.forEach(function (element) {
        const feature = toFeature(element);
        if (feature) features.push(feature);
      });

      setData({ type: "FeatureCollection", features: features });
      last.count = features.length;
      status(features.length
        ? features.length + " buildings from OpenStreetMap"
        : "No buildings mapped here");
      if (features.length >= 2500) status("2500 buildings (area truncated) \u2014 zoom in for detail");
    } catch (error) {
      if (signal.aborted || (error && error.name === "AbortError")) return;
      status("3D buildings unavailable: " + (error.message || "Overpass busy"));
    }
  }

  function toFeature(element) {
    const tags = element.tags || {};
    if (tags.building === "no" || tags.building === "roof") return null;
    const geometry = element.geometry;
    if (!geometry || geometry.length < 4) return null;

    const ring = geometry.map(function (point) { return [point.lon, point.lat]; });
    const first = ring[0];
    const final = ring[ring.length - 1];
    if (first[0] !== final[0] || first[1] !== final[1]) ring.push([first[0], first[1]]);

    const id = element.type + "/" + element.id;
    const height = resolveHeight(tags);
    let base = meters(tags.min_height) || meters(tags["building:min_height"]) || 0;
    if (base >= height) base = 0;

    return {
      type: "Feature",
      properties: {
        id: id,
        height: height,
        base: base,
        color: pickColor(tags, id)
      },
      geometry: { type: "Polygon", coordinates: [ring] }
    };
  }

  function resolveHeight(tags) {
    let height = meters(tags.height) || meters(tags["building:height"]);
    if (!height) {
      const levels = parseFloat(tags["building:levels"]);
      const roofLevels = parseFloat(tags["roof:levels"]);
      if (!isNaN(levels)) height = levels * 3.1 + (isNaN(roofLevels) ? 0 : roofLevels * 2.4);
    }
    if (!height) {
      const id = String(tags.name || "") + (tags.building || "");
      height = 7 + (hash(id) % 6);
    }
    return Math.min(Math.max(height, 2.5), 320);
  }

  function meters(value) {
    if (value == null) return 0;
    const text = String(value).trim().toLowerCase();
    const feet = text.indexOf("'") >= 0 || /\bfeet\b|\bft\b/.test(text);
    const number = parseFloat(text);
    if (isNaN(number)) return 0;
    return feet ? number * 0.3048 : number;
  }

  function hash(text) {
    let value = 7;
    for (let i = 0; i < text.length; i += 1) {
      value = (value * 31 + text.charCodeAt(i)) % 100000;
    }
    return value;
  }

  function pickColor(tags, id) {
    const kind = tags.building || "";
    const palette = /commercial|office|retail|industrial|hotel|mall|hospital/.test(kind) ? COMMERCIAL : PALETTE;
    return palette[hash(id + kind) % palette.length];
  }

  function setData(data) {
    if (map && map.getSource("buildings")) map.getSource("buildings").setData(data);
  }

  /* ---- public ------------------------------------------------------------- */
  function status(message) {
    if (message === currentStatus) return;
    currentStatus = message;
    if (statusListener) statusListener(message);
  }

  function setEnabled(on) {
    enabled = !!on;
    sync();
  }

  function isEnabled() {
    return enabled;
  }

  function count() {
    return last.count;
  }

  function onStatus(fn) {
    statusListener = fn;
    if (currentStatus) fn(currentStatus);
  }

  return {
    init: init,
    refresh: refresh,
    sync: sync,
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    count: count,
    onStatus: onStatus
  };
})();
