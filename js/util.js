/* Small helpers shared by every module. */
window.GM = window.GM || {};

GM.icon = function (name, cls) {
  return '<svg class="ic ' + (cls || "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
};

GM.util = (function () {
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function debounce(fn, wait) {
    let timer = 0;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function fmtDist(meters, imperial) {
    if (meters == null || isNaN(meters)) return "";
    const feet = meters * 3.28084;
    if (imperial) {
      if (feet < 1000) return Math.round(feet / 10) * 10 + " ft";
      return (feet / 5280).toFixed(feet < 5280 * 10 ? 1 : 0) + " mi";
    }
    if (meters < 1000) return Math.round(meters / 10) * 10 + " m";
    const km = meters / 1000;
    return (km < 10 ? km.toFixed(1) : Math.round(km)) + " km";
  }

  function fmtDur(seconds, long) {
    if (seconds == null || isNaN(seconds)) return "";
    const mins = Math.max(1, Math.round(seconds / 60));
    if (mins < 60) return mins + (long ? " min" : " min");
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (!long && m === 0) return h + " hr";
    return h + " hr " + m + " min";
  }

  function fmtClock(date) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function haversine(a, b) {
    const R = 6371008.8;
    const rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad;
    const dLon = (b[1] - a[1]) * rad;
    const lat1 = a[0] * rad;
    const lat2 = b[0] * rad;
    const h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function compass(bearing) {
    const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
    const idx = Math.round(((bearing % 360) + 360) % 360 / 45) % 8;
    return dirs[idx];
  }

  /* Nominatim display names read "Name, Street 1, District, City, Region, Country".
     Split them into a short title plus a readable context line. */
  function splitAddress(rawDisplayName, preferredName) {
    const parts = String(rawDisplayName || "").split(",").map(function (p) { return p.trim(); }).filter(Boolean);
    if (!parts.length) return { title: preferredName || "Dropped pin", context: "" };
    let title = preferredName || parts[0];
    let rest = parts.slice();
    if (rest[0] === title) rest = rest.slice(1);
    while (rest.length && /^\d[\d\-\/]*$/.test(rest[0])) rest.shift();
    return { title: title, context: rest.join(", ") };
  }

  function toLatLng(lat, lon) {
    const la = parseFloat(lat);
    const lo = parseFloat(lon);
    if (isNaN(la) || isNaN(lo)) return null;
    return [la, lo];
  }

  function readingTime(text) {
    return text;
  }

  function isTyping(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }

  return {
    escapeHtml: escapeHtml,
    debounce: debounce,
    sleep: sleep,
    fmtDist: fmtDist,
    fmtDur: fmtDur,
    fmtClock: fmtClock,
    haversine: haversine,
    compass: compass,
    splitAddress: splitAddress,
    toLatLng: toLatLng,
    readingTime: readingTime,
    isTyping: isTyping
  };
})();

/* ---------------------------------------------------------------------------
   API layer. OpenStreetMap services, with a small cache and polite throttling
   for Nominatim (its usage policy is max 1 request per second per client).
   --------------------------------------------------------------------------- */
GM.api = (function () {
  const cfg = GM.config;
  const cache = new Map();
  const CACHE_LIMIT = 80;

  let nominatimChain = Promise.resolve();
  let nominatimLast = 0;
  const NOMINATIM_GAP = 1000;

  function cacheGet(key) {
    return cache.has(key) ? cache.get(key) : null;
  }

  function cacheSet(key, value) {
    if (cache.size >= CACHE_LIMIT) {
      const first = cache.keys().next().value;
      cache.delete(first);
    }
    cache.set(key, value);
  }

  async function request(url, options, timeoutMs) {
    const init = Object.assign({}, options || {});
    const external = init.signal || null;
    delete init.noCache;

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 15000);
    const forwardAbort = function () { controller.abort(); };
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener("abort", forwardAbort);
    }

    try {
      const response = await fetch(url, Object.assign(init, { signal: controller.signal }));
      if (!response.ok) {
        if (response.status === 429) throw new Error("Too many requests. Wait a moment and try again.");
        if (response.status === 404) throw new Error("Not found.");
        throw new Error("Service error (HTTP " + response.status + ").");
      }
      return await response.json();
    } catch (error) {
      if (error.name === "AbortError") {
        if (external && external.aborted) throw error;
        throw new Error("The request timed out. Check your connection.");
      }
      if (error instanceof TypeError) throw new Error("Network unavailable. This app needs internet for OSM tiles and search.");
      throw error;
    } finally {
      clearTimeout(timer);
      if (external) external.removeEventListener("abort", forwardAbort);
    }
  }

  async function json(url, options, timeoutMs) {
    const noCache = !!(options && options.noCache);
    const key = url + (options && options.body ? "|" + options.body : "");
    if (!noCache) {
      const hit = cacheGet(key);
      if (hit) return hit;
    }
    const data = await request(url, options, timeoutMs);
    if (!noCache) cacheSet(key, data);
    return data;
  }

  function queuedNominatim(url) {
    const task = nominatimChain.then(async function () {
      const wait = Math.max(0, NOMINATIM_GAP - (Date.now() - nominatimLast));
      if (wait) await GM.util.sleep(wait);
      try {
        return await json(url);
      } finally {
        nominatimLast = Date.now();
      }
    });
    nominatimChain = task.catch(function () {});
    return task;
  }

  function nominatimUrl(path, params) {
    const search = new URLSearchParams(Object.assign({
      format: "jsonv2",
      addressdetails: "1",
      extratags: "1",
      namedetails: "1",
      "accept-language": (navigator.language || "en").slice(0, 5)
    }, params));
    if (cfg.contact) search.set("email", cfg.contact);
    return cfg.endpoints.nominatim + path + "?" + search.toString();
  }

  async function search(query, limit) {
    const q = String(query || "").trim();
    if (!q) return [];
    const url = nominatimUrl("/search", {
      q: q,
      limit: String(limit || 8),
      dedupe: "1"
    });
    const rows = await queuedNominatim(url);
    return normalizeMany(rows);
  }

  async function reverse(lat, lon) {
    const url = nominatimUrl("/reverse", {
      lat: String(lat),
      lon: String(lon),
      zoom: "18"
    });
    try {
      const row = await queuedNominatim(url);
      return normalize(row);
    } catch (error) {
      return null;
    }
  }

  function normalizeMany(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.map(normalize).filter(Boolean);
  }

  function normalize(row) {
    if (!row) return null;
    const ll = GM.util.toLatLng(row.lat, row.lon);
    if (!ll) return null;
    const named = row.namedetails || {};
    const tags = row.extratags || {};
    const preferred = named["name:" + (navigator.language || "en").slice(0, 2)] || named.name || row.name || "";
    const split = GM.util.splitAddress(row.display_name, preferred);
    const category = (row.class || row.category || "") + (row.type ? "/" + row.type : "");
    return {
      id: (row.osm_type || "osm") + "/" + (row.osm_id || row.place_id || ll.join(",")),
      name: split.title,
      context: split.context,
      displayName: row.display_name || "",
      lat: ll[0],
      lon: ll[1],
      bbox: row.boundingbox ? row.boundingbox.map(Number) : null,
      category: category,
      type: row.type || "",
      addresstype: row.addresstype || "",
      tags: tags,
      source: "search"
    };
  }

  async function route(profile, from, to, withAlternatives) {
    const coords = [from.lon + "," + from.lat, to.lon + "," + to.lat].join(";");
    const url = cfg.endpoints.osrm + "/route/v1/" + profile + "/" + coords +
      "?overview=full&geometries=geojson&steps=true&annotations=false&alternatives=" +
      (withAlternatives ? "3" : "false");
    const data = await json(url, null, 20000);
    if (!data || !data.routes || !data.routes.length) {
      throw new Error("No route found between these points for this travel mode.");
    }
    return data;
  }

  async function overpass(ql, options) {
    options = options || {};
    const body = "data=" + encodeURIComponent(ql);
    const endpoint = options.endpoint || cfg.endpoints.overpass;
    const data = await json(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body,
      signal: options.signal || null,
      noCache: options.cache === false || options.noCache === true
    }, 30000);
    if (data && data.remark && (!data.elements || !data.elements.length)) {
      throw new Error(String(data.remark).replace(/^runtime error:\s*/i, "").slice(0, 120));
    }
    return data && data.elements ? data.elements : [];
  }

  async function nearby(lat, lon, category, radius) {
    const ql = "[out:json][timeout:25];(" +
      "nwr" + category.q + "(around:" + Math.round(radius) + "," + lat + "," + lon + ");" +
      ");out center 45;";
    const elements = await overpass(ql);
    return elements.map(function (el) {
      const center = el.center || el;
      if (center.lat == null || center.lon == null) return null;
      const tags = el.tags || {};
      return {
        id: el.type + "/" + el.id,
        name: tags.name || (tags.brand || category.label.slice(0, -1)),
        context: buildPoiContext(tags),
        lat: center.lat,
        lon: center.lon,
        category: (tags.amenity || tags.tourism || tags.shop || tags.leisure || category.id),
        tags: tags,
        source: "poi"
      };
    }).filter(Boolean);
  }

  function buildPoiContext(tags) {
    const bits = [];
    if (tags["addr:street"]) {
      bits.push(tags["addr:street"] + (tags["addr:housenumber"] ? " " + tags["addr:housenumber"] : ""));
    }
    if (tags["addr:city"]) bits.push(tags["addr:city"]);
    if (!bits.length && tags.cuisine) bits.push(tags.cuisine.replace(/;/g, ", "));
    if (!bits.length && tags.opening_hours) bits.push(tags.opening_hours);
    if (!bits.length && tags.brand) bits.push(tags.brand);
    return bits.join(", ");
  }

  return {
    search: search,
    reverse: reverse,
    route: route,
    overpass: overpass,
    nearby: nearby
  };
})();
