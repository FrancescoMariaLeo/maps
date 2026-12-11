/* App shell: panel routing, URL state, saved places, layers, context menu, shortcuts. */
window.GM = window.GM || {};

GM.app = (function () {
  const cfg = GM.config;
  const util = GM.util;

  let currentView = null;
  let busyCount = 0;
  let toastTimer = 0;
  let hintTimer = 0;
  let mapStatusTimer = 0;

  const list = { saved: [], recents: [] };

  function boot() {
    readStores();
    try {
      GM.mapctrl.init(document.getElementById("map"));
    } catch (error) {
      document.getElementById("map").innerHTML =
        '<div style="padding:40px;font:14px/1.5 sans-serif;color:#5f6368">The 3D map engine could not start. ' +
        "This app needs WebGL, a connection to unpkg.com for MapLibre GL, and access to OpenStreetMap tiles.</div>";
      return;
    }

    GM.places.init();
    GM.directions.init();
    wireChrome();
    restoreFromUrl();
    scheduleHint();

    GM.mapctrl.onReady(function () {
      const deepLink = location.hash.replace(/^#/, "").length > 0;
      if (!deepLink) GM.mapctrl.set3D(true);
      updateCompass({
        bearing: GM.mapctrl.map().getBearing(),
        pitch: GM.mapctrl.map().getPitch(),
        zoom: GM.mapctrl.map().getZoom()
      });
    });
  }

  function showMapStatus(message) {
    const node = document.getElementById("map-status");
    if (!node) return;
    clearTimeout(mapStatusTimer);
    if (!message) {
      node.classList.add("hidden");
      return;
    }
    node.textContent = message;
    node.classList.remove("hidden");
    if (/buildings from|No buildings|Zoom in|unavailable/.test(message)) {
      const persistent = /unavailable/.test(message);
      mapStatusTimer = setTimeout(function () { node.classList.add("hidden"); }, persistent ? 8000 : 3400);
    }
  }

  function updateCompass(view) {
    const needle = document.getElementById("compass-needle");
    if (needle) needle.style.transform = "rotate(" + (-view.bearing) + "deg)";
    const tilt = document.getElementById("tilt-btn");
    if (tilt) tilt.classList.toggle("is-active", view.pitch >= 20);
  }

  /* ---- stores ------------------------------------------------------------ */
  function readStores() {
    list.saved = safeRead(cfg.storage.saved);
    list.recents = safeRead(cfg.storage.recents);
  }

  function safeRead(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function safeWrite(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* storage full or blocked */ }
  }

  function sameItem(a, b) {
    if (a.id && b.id && a.id === b.id) return true;
    if (a.name && b.name && a.name === b.name && a.lat != null && b.lat != null) {
      return util.haversine([a.lat, a.lon], [b.lat, b.lon]) < 40;
    }
    return false;
  }

  function isSaved(item) {
    return list.saved.some(function (saved) { return sameItem(saved, item); });
  }

  function toggleSave(item) {
    const index = list.saved.findIndex(function (saved) { return sameItem(saved, item); });
    let saved;
    if (index >= 0) {
      list.saved.splice(index, 1);
      saved = false;
      toast("Removed from Saved");
    } else {
      list.saved.unshift(strip(item));
      saved = true;
      toast("Saved to your places");
    }
    safeWrite(cfg.storage.saved, list.saved);
    return saved;
  }

  function strip(item) {
    return {
      id: item.id || item.name + ":" + item.lat + "," + item.lon,
      name: item.name,
      context: item.context || "",
      displayName: item.displayName || "",
      lat: item.lat,
      lon: item.lon,
      type: item.type || "",
      category: item.category || "",
      tags: item.tags || {}
    };
  }

  function addRecent(item) {
    if (item == null) return;
    let entry;
    if (item.query) {
      entry = { query: item.query, name: item.name, icon: "clock" };
    } else {
      if (item.lat == null) return;
      entry = strip(item);
      entry.icon = GM.places.iconFor(entry);
    }
    const existing = list.recents.findIndex(function (saved) {
      return entry.query ? saved.query === entry.query : sameItem(saved, entry);
    });
    if (existing >= 0) list.recents.splice(existing, 1);
    if (entry.query && (!entry.name || !entry.name.trim())) return;
    list.recents.unshift(entry);
    list.recents = list.recents.slice(0, 12);
    safeWrite(cfg.storage.recents, list.recents);
  }

  /* ---- panel ------------------------------------------------------------- */
  function openPanel(view) {
    const panel = document.getElementById("panel");
    panel.classList.remove("hidden");
    ["place", "directions", "list"].forEach(function (name) {
      document.getElementById("view-" + name).hidden = name !== view;
    });
    currentView = view;
    if (view !== "directions") {
      document.getElementById("panel-loading").hidden = true;
    }
  }

  function closePanel() {
    document.getElementById("panel").classList.add("hidden");
    const views = ["place", "directions", "list"];
    views.forEach(function (name) { document.getElementById("view-" + name).hidden = true; });
    currentView = null;
    GM.directions.close();
  }

  function panelOpen() {
    return !document.getElementById("panel").classList.contains("hidden");
  }

  /* ---- chrome ------------------------------------------------------------ */
  function wireChrome() {
    const searchInput = document.getElementById("search-input");

    document.getElementById("dir-btn").addEventListener("click", function () {
      GM.directions.open();
    });

    document.getElementById("menu-btn").addEventListener("click", function (event) {
      event.stopPropagation();
      openMainMenu(event.currentTarget);
    });

    document.getElementById("saved-btn").addEventListener("click", function () {
      showSaved();
    });

    document.getElementById("recents-btn").addEventListener("click", function () {
      showRecents();
    });

    document.getElementById("avatar-btn").addEventListener("click", function () {
      toast("Guest session. Saved places and recents stay in this browser.");
    });

    document.querySelectorAll("[data-close-panel]").forEach(function (button) {
      button.addEventListener("click", function () { closePanel(); });
    });

    document.getElementById("zoom-in").addEventListener("click", function () {
      GM.mapctrl.map().zoomIn();
    });
    document.getElementById("zoom-out").addEventListener("click", function () {
      GM.mapctrl.map().zoomOut();
    });

    document.getElementById("locate-btn").addEventListener("click", function () {
      applyLocate();
    });

    document.getElementById("compass-btn").addEventListener("click", function () {
      GM.mapctrl.resetNorth();
    });

    document.getElementById("tilt-btn").addEventListener("click", function () {
      const on = GM.mapctrl.toggle3D();
      if (on) {
        const toggle = document.getElementById("buildings-toggle");
        if (toggle) toggle.checked = true;
        GM.buildings.setEnabled(true);
      }
    });

    const buildingsToggle = document.getElementById("buildings-toggle");
    if (buildingsToggle) {
      buildingsToggle.addEventListener("change", function () {
        const on = buildingsToggle.checked;
        GM.buildings.setEnabled(on);
        if (on) GM.mapctrl.set3D(true);
        else GM.mapctrl.set3D(false);
      });
    }

    document.getElementById("layers-btn").addEventListener("click", function (event) {
      event.stopPropagation();
      toggleLayers();
    });

    document.getElementById("place-actions").addEventListener("click", function (event) {
      const action = event.target.closest(".action");
      if (action) handlePlaceAction(action.dataset.act);
    });

    document.getElementById("place-save").addEventListener("click", function () {
      const place = GM.places.currentPlace();
      if (!place) return;
      toggleSave(place);
      GM.places.updateSaveButton(place);
    });

    document.getElementById("measure-clear").addEventListener("click", function () {
      GM.mapctrl.measure.stop();
      document.getElementById("measure-total").textContent = "0 m";
      document.getElementById("measure-bar").classList.add("hidden");
      toast("Measurement cleared");
    });
    document.getElementById("measure-done").addEventListener("click", function () {
      GM.mapctrl.measure.stop();
      document.getElementById("measure-bar").classList.add("hidden");
    });

    GM.mapctrl.onMapClick(onMapClick);
    GM.mapctrl.onContextMenu(onMapContextMenu);
    GM.mapctrl.onViewChange(updateCompass);

    if (GM.buildings) {
      GM.buildings.onStatus(function (message) {
        const node = document.getElementById("buildings-status");
        if (node) node.textContent = message;
        showMapStatus(message);
      });
    }

    document.addEventListener("click", function (event) {
      if (!event.target.closest(".layers-panel") && !event.target.closest("#layers-btn")) {
        document.getElementById("layers-panel").classList.add("hidden");
      }
      if (!event.target.closest(".ctx-menu")) closeMenus();
    });

    document.addEventListener("keydown", onKeydown);

    window.addEventListener("hashchange", function () {
      restoreFromUrl(true);
    });

    searchInput.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closePanel();
    });
  }

  function handlePlaceAction(action) {
    const place = GM.places.currentPlace();
    if (!place) return;
    if (action === "directions") {
      GM.directions.setDestination(place);
    } else if (action === "save") {
      toggleSave(place);
      GM.places.updateSaveButton(place);
    } else if (action === "nearby") {
      const chips = document.getElementById("nearby-chips");
      if (chips && chips.firstChild) {
        chips.scrollIntoView({ behavior: "smooth", block: "nearest" });
        chips.firstChild.focus();
      }
    } else if (action === "share") {
      copy(shareLink(place), "Link to this place copied");
    }
  }

  function shareLink(place) {
    const url = new URL(location.href);
    url.hash = urlHash({ place: place });
    return url.toString();
  }

  function onMapClick(latlng) {
    hintGone();
    if (GM.mapctrl.measure.isOn()) {
      GM.mapctrl.measure.add(latlng);
      document.getElementById("measure-total").textContent = util.fmtDist(GM.mapctrl.measure.total());
      return;
    }
    if (currentView === "directions") {
      GM.directions.maybeHandleMapClick(latlng);
      return;
    }
    GM.places.showDroppedPin(latlng);
  }

  function onMapContextMenu(latlng) {
    const menu = document.getElementById("ctx-menu");
    const items = [
      { icon: "pin", label: "What's here?", act: function () { GM.places.showDroppedPin(latlng); } },
      { icon: "directions", label: "Directions from here", act: function () {
        GM.directions.setOrigin(placeFromLatLng(latlng));
      } },
      { icon: "flag", label: "Directions to here", act: function () {
        GM.directions.setDestination(placeFromLatLng(latlng));
      } },
      { sep: true },
      { icon: "ruler", label: "Measure distance", act: function () { startMeasure(latlng); } },
      { icon: "copy", label: "Copy coordinates", act: function () {
        copy(latlng.lat.toFixed(6) + ", " + latlng.lng.toFixed(6), "Coordinates copied");
      } }
    ];

    menu.innerHTML = "";
    items.forEach(function (item) {
      if (item.sep) {
        const sep = document.createElement("div");
        sep.className = "ctx-sep";
        menu.appendChild(sep);
        return;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ctx-item";
      button.innerHTML = GM.icon(item.icon) + "<span>" + util.escapeHtml(item.label) + "</span>";
      button.addEventListener("click", function () {
        closeMenus();
        item.act();
      });
      menu.appendChild(button);
    });

    menu.classList.remove("hidden");
    const point = GM.mapctrl.project(latlng);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(point.x + 8, window.innerWidth - rect.width - 12)) + "px";
    menu.style.top = Math.max(8, Math.min(point.y + 8, window.innerHeight - rect.height - 12)) + "px";
  }

  function placeFromLatLng(latlng) {
    return {
      name: "Dropped pin",
      context: latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5),
      lat: latlng.lat,
      lon: latlng.lng,
      tags: {}
    };
  }

  function closeMenus() {
    document.getElementById("ctx-menu").classList.add("hidden");
    const main = document.getElementById("main-menu");
    if (main) main.remove();
  }

  function openMainMenu(anchor) {
    closeMenus();
    const existing = document.getElementById("main-menu");
    if (existing) { existing.remove(); return; }

    const menu = document.createElement("div");
    menu.className = "ctx-menu";
    menu.id = "main-menu";
    menu.style.left = "12px";
    menu.style.top = "64px";

    const entries = [
      { icon: "star", label: "Saved places", act: showSaved },
      { icon: "clock", label: "Recents", act: showRecents },
      { icon: "directions", label: "Directions", act: function () { GM.directions.open(); } },
      { icon: "layers", label: "Map layers", act: function () { toggleLayers(); } },
      { sep: true },
      { icon: "share", label: "Share this view", act: function () { copy(location.href, "View link copied"); } },
      { icon: "globe", label: "OpenStreetMap copyright", act: function () {
        window.open("https://www.openstreetmap.org/copyright", "_blank", "noopener");
      } }
    ];

    entries.forEach(function (entry) {
      if (entry.sep) {
        const sep = document.createElement("div");
        sep.className = "ctx-sep";
        menu.appendChild(sep);
        return;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ctx-item";
      button.innerHTML = GM.icon(entry.icon) + "<span>" + util.escapeHtml(entry.label) + "</span>";
      button.addEventListener("click", function () {
        closeMenus();
        entry.act();
      });
      menu.appendChild(button);
    });

    document.getElementById("app").appendChild(menu);
    void anchor;
  }

  /* ---- layers ------------------------------------------------------------ */
  function renderLayerGrid() {
    const grid = document.getElementById("layer-grid");
    grid.innerHTML = "";
    cfg.baseLayers.forEach(function (layer) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "layer-option";
      button.dataset.layer = layer.id;
      button.innerHTML =
        '<span class="layer-thumb' + (layer.night ? " night" : "") + '">' +
          '<img src="' + layer.thumb + '" alt="" loading="lazy" />' +
        "</span>" +
        "<span>" + util.escapeHtml(layer.name) + "</span>";
      button.addEventListener("click", function () {
        GM.mapctrl.setBase(layer.id);
        markActiveLayer();
      });
      grid.appendChild(button);
    });
    markActiveLayer();
  }

  function markActiveLayer() {
    const active = GM.mapctrl.currentBase().id;
    document.querySelectorAll(".layer-option").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.layer === active);
    });
  }

  function toggleLayers() {
    const panel = document.getElementById("layers-panel");
    if (panel.classList.contains("hidden")) {
      renderLayerGrid();
      panel.classList.remove("hidden");
    } else {
      panel.classList.add("hidden");
    }
  }

  /* ---- measure ----------------------------------------------------------- */
  function startMeasure(latlng) {
    GM.mapctrl.measure.start(latlng);
    document.getElementById("measure-bar").classList.remove("hidden");
    document.getElementById("measure-total").textContent = util.fmtDist(GM.mapctrl.measure.total());
    toast("Tap the map to add measurement points");
  }

  /* ---- locate ------------------------------------------------------------ */
  function applyLocate() {
    if (!navigator.geolocation) {
      toast("Geolocation is not available in this browser");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(function (position) {
      setLocating(false);
      const coords = position.coords;
      GM.mapctrl.setMe({ lat: coords.latitude, lng: coords.longitude }, coords.accuracy);
      GM.mapctrl.flyTo(coords.latitude, coords.longitude, 16);
      hintGone();
    }, function (error) {
      setLocating(false);
      toast(error && error.code === 1 ? "Location permission denied" : "Could not get your location");
    }, { enableHighAccuracy: true, timeout: 10000 });
  }

  function setLocating(on) {
    document.getElementById("locate-btn").classList.toggle("is-locating", !!on);
  }

  /* ---- saved / recents --------------------------------------------------- */
  function showSaved() {
    if (!list.saved.length) {
      GM.places.showList("Saved", "Nothing saved yet. Tap the star on any place.", [], {});
      return;
    }
    const items = list.saved.map(function (item) {
      const copyItem = Object.assign({}, item);
      copyItem.icon = GM.places.iconFor(copyItem);
      return copyItem;
    });
    GM.places.showList("Saved", items.length + " place" + (items.length === 1 ? "" : "s"), items, {
      onSelect: function (item) { GM.places.showPlace(item, { fly: true, record: false }); }
    });
    GM.mapctrl.showResults(items, function (item) {
      GM.places.showPlace(item, { fly: true, record: false });
    });
    GM.mapctrl.fitItems(items, [80, 80]);
  }

  function showRecents() {
    if (!list.recents.length) {
      GM.places.showList("Recents", "Your recent searches and places appear here.", [], {});
      return;
    }
    const items = list.recents.map(function (item) {
      const copyItem = Object.assign({}, item);
      copyItem.icon = item.query ? "clock" : GM.places.iconFor(copyItem);
      copyItem.context = item.query ? "Search" : copyItem.context;
      return copyItem;
    });
    GM.places.showList("Recents", items.length + " item" + (items.length === 1 ? "" : "s"), items, {
      onSelect: function (item) {
        if (item.query) {
          document.getElementById("search-input").value = item.query;
          GM.places.search(item.query);
        } else {
          GM.places.showPlace(item, { fly: true, record: false });
        }
      }
    });
  }

  /* ---- url --------------------------------------------------------------- */
  function urlHash(parts) {
    const params = new URLSearchParams();
    if (parts.q) params.set("q", parts.q);
    if (parts.place) {
      params.set("place", [parts.place.lat.toFixed(6), parts.place.lon.toFixed(6), parts.place.name || ""].join(","));
      if (parts.place.zoom) params.set("z", String(parts.place.zoom));
    }
    if (parts.route) {
      const route = parts.route;
      if (route.from) params.set("from", [route.from[0], route.from[1], route.from[2] || ""].join(","));
      if (route.to) params.set("to", [route.to[0], route.to[1], route.to[2] || ""].join(","));
      if (route.mode) params.set("mode", route.mode);
    }
    return params.toString();
  }

  function setUrl(parts) {
    const params = new URLSearchParams(location.hash.replace(/^#/, ""));
    Object.keys(parts).forEach(function (key) {
      const value = parts[key];
      if (value == null) {
        params.delete(key);
        return;
      }
      if (key === "q") {
        params.set("q", value);
        params.delete("place");
      } else if (key === "place") {
        params.set("place", [value.lat.toFixed(6), value.lon.toFixed(6), value.name || ""].join(","));
        params.delete("q");
      } else if (key === "route") {
        if (value.from) params.set("from", [value.from[0], value.from[1], value.from[2] || ""].join(","));
        else params.delete("from");
        if (value.to) params.set("to", [value.to[0], value.to[1], value.to[2] || ""].join(","));
        else params.delete("to");
        params.set("mode", value.mode || "car");
        params.delete("place");
        params.delete("q");
      }
    });
    const hash = params.toString().replace(/%2C/g, ",");
    const next = hash ? "#" + hash : location.pathname + location.search;
    try {
      history.replaceState(null, "", next);
    } catch (error) { /* ignore */ }
  }

  function parsePoint(value) {
    if (!value) return null;
    const parts = value.split(",");
    if (parts.length < 2) return null;
    const lat = parseFloat(parts[0]);
    const lon = parseFloat(parts[1]);
    if (isNaN(lat) || isNaN(lon)) return null;
    return { lat: lat, lon: lon, name: parts.slice(2).join(",") || "Dropped pin" };
  }

  function restoreFromUrl(fromHashChange) {
    const params = new URLSearchParams(location.hash.replace(/^#/, ""));
    const q = params.get("q");
    const place = parsePoint(params.get("place"));
    const from = parsePoint(params.get("from"));
    const to = parsePoint(params.get("to"));
    const mode = params.get("mode");

    if (from || to) {
      GM.directions.restore({
        from: from ? [from.lat, from.lon, from.name] : null,
        to: to ? [to.lat, to.lon, to.name] : null,
        mode: mode
      });
      return;
    }
    if (place) {
      GM.places.showPlace({
        name: place.name,
        context: "",
        displayName: "",
        lat: place.lat,
        lon: place.lon,
        tags: {},
        type: "",
        category: "",
        id: "url:" + place.lat + "," + place.lon
      }, { fly: true });
      const zoom = parseInt(params.get("z"), 10);
      if (zoom) GM.mapctrl.map().setZoom(zoom);
      if (!place.name || place.name === "Dropped pin") {
        GM.api.reverse(place.lat, place.lon).then(function (found) {
          if (found) GM.places.showPlace(found, { fly: false });
        }, function () {});
      }
      return;
    }
    if (q && !fromHashChange) {
      document.getElementById("search-input").value = q;
      document.getElementById("clear-btn").classList.remove("hidden");
      GM.places.search(q);
    }
  }

  /* ---- misc -------------------------------------------------------------- */
  function toast(message, ms) {
    const node = document.getElementById("toast");
    node.textContent = message;
    node.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.classList.add("hidden");
    }, ms || 3200);
  }

  function setBusy(on) {
    busyCount = Math.max(0, busyCount + (on ? 1 : -1));
    const bar = document.getElementById("panel-loading");
    bar.hidden = busyCount === 0;
  }

  function copy(text, message) {
    const done = function () { if (message) toast(message); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); done(); } catch (error) { toast("Copy failed"); }
    document.body.removeChild(area);
  }

  function scheduleHint() {
    hintTimer = setTimeout(hintGone, 9000);
    GM.mapctrl.map().once("dragstart", hintGone);
  }

  function hintGone() {
    clearTimeout(hintTimer);
    const hint = document.getElementById("hint-pill");
    if (hint && !hint.classList.contains("is-gone")) {
      hint.classList.add("is-gone");
      setTimeout(function () { hint.remove(); }, 500);
    }
  }

  function onKeydown(event) {
    if (event.key === "Escape") {
      closeMenus();
      document.getElementById("layers-panel").classList.add("hidden");
      document.getElementById("suggestions").classList.add("hidden");
      if (panelOpen() && !util.isTyping(document.activeElement)) closePanel();
      return;
    }
    const typing = util.isTyping(document.activeElement);
    if (!typing && (event.key === "/" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k"))) {
      event.preventDefault();
      document.getElementById("search-input").focus();
      document.getElementById("search-input").select();
    }
    if (!typing && event.key.toLowerCase() === "d" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      GM.directions.open();
    }
    if (!typing && (event.key === "+" || event.key === "=")) {
      GM.mapctrl.map().zoomIn();
    }
    if (!typing && event.key === "-") {
      GM.mapctrl.map().zoomOut();
    }
  }

  return {
    boot: boot,
    openPanel: openPanel,
    closePanel: closePanel,
    toast: toast,
    setBusy: setBusy,
    setLocating: setLocating,
    setUrl: setUrl,
    copy: copy,
    addRecent: addRecent,
    isSaved: isSaved,
    toggleSave: toggleSave,
    hintGone: hintGone,
    showSaved: showSaved,
    showRecents: showRecents
  };
})();

document.addEventListener("DOMContentLoaded", function () {
  GM.app.boot();
});
