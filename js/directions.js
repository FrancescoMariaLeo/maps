/* Directions: geocoded endpoints, OSRM routing, route cards and turn-by-turn steps. */
window.GM = window.GM || {};

GM.directions = (function () {
  const cfg = GM.config;
  const util = GM.util;

  const state = {
    from: null,
    to: null,
    mode: "car",
    routes: [],
    active: 0,
    usedFallback: false,
    open: false
  };

  let fromInput, toInput, routesEl, stepsEl, footerEl;

  function init() {
    fromInput = document.getElementById("from-input");
    toInput = document.getElementById("to-input");
    routesEl = document.getElementById("routes");
    stepsEl = document.getElementById("steps");
    footerEl = document.getElementById("dir-footer");

    document.querySelectorAll(".mode-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        const mode = tab.dataset.mode;
        setMode(mode);
      });
    });

    document.getElementById("swap-btn").addEventListener("click", swap);
    document.getElementById("from-clear").addEventListener("click", function () { setEndpoint("from", null); });
    document.getElementById("to-clear").addEventListener("click", function () { setEndpoint("to", null); });

    const alt = document.getElementById("alt-toggle");
    alt.addEventListener("change", function () { if (state.from && state.to) calculate(); });

    document.getElementById("print-btn").addEventListener("click", function () { window.print(); });
    document.getElementById("copy-link-btn").addEventListener("click", function () {
      GM.app.copy(location.href, "Directions link copied");
    });

    attachField(fromInput, "from");
    attachField(toInput, "to");

    GM.mapctrl.onRouteSelect(function (index) {
      selectRoute(index);
    });

    document.getElementById("now-label").textContent = "Leave now \u00b7 " + util.fmtClock(new Date());
    document.getElementById("now-btn").addEventListener("click", function () {
      GM.app.toast("Routes use live OpenStreetMap data and depart immediately");
    });
    renderEmpty();

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: "geolocation" }).then(function (status) {
        if (status.state === "granted") {
          locate().then(function (place) {
            if (!state.from && place) {
              setEndpoint("from", place, { silent: true });
              if (state.to) calculate();
            }
          }).catch(function () {});
        }
      }).catch(function () {});
    }
  }

  /* ---- endpoint input with suggestions ---------------------------------- */
  function attachField(input, which) {
    let wrap = document.getElementById("suggest-" + which);
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "suggestions hidden";
      wrap.id = "suggest-" + which;
      wrap.style.top = "102px";
      wrap.style.left = "16px";
      wrap.style.right = "16px";
      wrap.style.position = "absolute";
      wrap.style.zIndex = "20";
      wrap.style.maxHeight = "260px";
      input.closest(".dir-inputs").appendChild(wrap);
    }

    let items = [];
    let index = -1;

    function hide() {
      wrap.classList.add("hidden");
      wrap.innerHTML = "";
      items = [];
      index = -1;
    }

    function paint() {
      Array.prototype.forEach.call(wrap.children, function (child, i) {
        child.classList.toggle("is-active", i === index);
      });
    }

    function render(list, extra) {
      items = extra ? [extra].concat(list) : list;
      index = -1;
      wrap.innerHTML = "";
      if (!items.length) {
        wrap.innerHTML = '<div class="sugg-empty">No matches</div>';
      }
      items.forEach(function (item, i) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "sugg";
        button.innerHTML =
          '<span class="sugg-ic">' + GM.icon(item.icon || GM.places.iconFor(item)) + "</span>" +
          '<span class="sugg-text">' +
            '<span class="sugg-title">' + util.escapeHtml(item.name) + "</span>" +
            '<span class="sugg-sub">' + util.escapeHtml(item.context || item.type || "") + "</span>" +
          "</span>";
        button.addEventListener("mousedown", function (event) {
          event.preventDefault();
          pick(item);
        });
        button.addEventListener("mousemove", function () { index = i; paint(); });
        wrap.appendChild(button);
      });
      wrap.classList.remove("hidden");
    }

    function pick(item) {
      input.value = item.name;
      hide();
      if (item.useLocation) {
        setEndpoint(which, null, { silent: true });
        locate().then(function (place) {
          if (place) setEndpoint(which, place);
        }).catch(function (error) {
          GM.app.toast(error.message || "Location unavailable");
        });
        return;
      }
      setEndpoint(which, item);
    }

    const lookup = util.debounce(async function (query) {
      try {
        const list = await GM.api.search(query, 5);
        if (input.value.trim() === query) render(list, null);
      } catch (error) {
        /* keep the field usable while offline */
      }
    }, 340);

    input.addEventListener("input", function () {
      const query = input.value.trim();
      toggleClear(which, !!query);
      const dirty = which === "from" ? state.from : state.to;
      if (dirty && dirty.name !== input.value) setEndpoint(which, null, { silent: true });
      if (query.length >= 3) {
        lookup(query);
      } else if (query.length === 0) {
        render([], { name: "Your location", context: "Use current position", useLocation: true, icon: "locate" });
      } else {
        hide();
      }
    });

    input.addEventListener("focus", function () {
      if (!input.value.trim()) {
        render([], { name: "Your location", context: "Use current position", useLocation: true, icon: "locate" });
      }
    });

    input.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (wrap.classList.contains("hidden") || !items.length) return;
        event.preventDefault();
        index += event.key === "ArrowDown" ? 1 : -1;
        if (index >= items.length) index = 0;
        if (index < 0) index = items.length - 1;
        paint();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (items.length) pick(items[index >= 0 ? index : 0]);
        else if (input.value.trim()) lookup(input.value.trim());
      } else if (event.key === "Escape") {
        hide();
      }
    });

    input.addEventListener("blur", function () {
      setTimeout(hide, 140);
    });
  }

  function toggleClear(which, show) {
    const button = document.getElementById(which + "-clear");
    if (button) button.classList.toggle("hidden", !show);
  }

  /* ---- endpoints --------------------------------------------------------- */
  function setEndpoint(which, place, options) {
    options = options || {};
    const key = which === "from" ? "from" : "to";
    state[key] = place;
    const input = which === "from" ? fromInput : toInput;
    if (place) input.value = place.name || "";
    toggleClear(which, !!place || !!input.value.trim());

    if (place) {
      if (which === "from") GM.mapctrl.setPin("origin", { lat: place.lat, lng: place.lon });
      else GM.mapctrl.setPin("dest", { lat: place.lat, lng: place.lon });
    } else if (which === "from") {
      GM.mapctrl.setPin("origin", null);
    } else if (which === "to") {
      GM.mapctrl.setPin("dest", null);
    }

    if (state.from && state.to) calculate();
    else renderEmpty();
  }

  function setDestination(place) {
    state.open = true;
    setEndpoint("to", place);
    GM.app.openPanel("directions");
    if (state.to) GM.mapctrl.flyTo(place.lat, place.lon, 14);
  }

  function setOrigin(place) {
    state.open = true;
    setEndpoint("from", place);
    GM.app.openPanel("directions");
  }

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    document.querySelectorAll(".mode-tab").forEach(function (tab) {
      const isActive = tab.dataset.mode === mode;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    if (state.from && state.to) calculate();
  }

  function swap() {
    const from = state.from;
    const to = state.to;
    fromInput.value = to ? to.name : "";
    toInput.value = from ? from.name : "";
    state.from = to;
    state.to = from;
    GM.mapctrl.setPin("origin", from ? { lat: from.lat, lng: from.lon } : null);
    GM.mapctrl.setPin("dest", to ? { lat: to.lat, lng: to.lon } : null);
    toggleClear("from", !!fromInput.value);
    toggleClear("to", !!toInput.value);
    if (state.from && state.to) calculate();
    else renderEmpty();
  }

  /* ---- geolocation ------------------------------------------------------- */
  function locate() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject(new Error("Geolocation is not available in this browser"));
        return;
      }
      GM.app.setLocating(true);
      navigator.geolocation.getCurrentPosition(function (position) {
        const coords = position.coords;
        GM.app.setLocating(false);
        GM.mapctrl.setMe({ lat: coords.latitude, lng: coords.longitude }, coords.accuracy);
        const place = {
          name: "Your location",
          context: coords.latitude.toFixed(5) + ", " + coords.longitude.toFixed(5),
          lat: coords.latitude,
          lon: coords.longitude,
          icon: "locate",
          useLocation: true,
          tags: {}
        };
        GM.api.reverse(coords.latitude, coords.longitude).then(function (found) {
          if (found) {
            place.name = "Your location";
            place.context = found.context || found.name || place.context;
          }
          resolve(place);
        }).catch(function () { resolve(place); });
      }, function (error) {
        GM.app.setLocating(false);
        const message = error && error.code === 1
          ? "Location permission denied"
          : "Could not determine your location";
        reject(new Error(message));
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    });
  }

  /* ---- routing ----------------------------------------------------------- */
  async function calculate() {
    if (!state.from || !state.to) { renderEmpty(); return; }
    state.open = true;
    routesEl.innerHTML = skeletonRoutes();
    stepsEl.innerHTML = "";
    footerEl.hidden = true;
    GM.app.setBusy(true);

    const profile = cfg.profiles[state.mode];
    let data = null;
    state.usedFallback = false;

    try {
      data = await GM.api.route(profile, state.from, state.to, document.getElementById("alt-toggle").checked);
    } catch (error) {
      if (profile !== "driving") {
        try {
          data = await GM.api.route("driving", state.from, state.to, false);
          state.usedFallback = true;
        } catch (secondError) {
          showError(secondError.message);
          GM.app.setBusy(false);
          return;
        }
      } else {
        showError(error.message);
        GM.app.setBusy(false);
        return;
      }
    }

    state.routes = data.routes;
    state.active = 0;
    draw();
    renderCards();
    renderSteps();
    footerEl.hidden = false;
    GM.app.setBusy(false);
    GM.app.setUrl({ route: routeState() });
    GM.app.hintGone();

    if (state.usedFallback) {
      GM.app.toast("This travel mode is not on the public OSRM server: showing the driving network instead");
    }
  }

  function showError(message) {
    routesEl.innerHTML =
      '<div class="dir-empty">' + GM.icon("pin") +
        "<div>" + util.escapeHtml(message || "No route found") + "</div>" +
      "</div>";
    stepsEl.innerHTML = "";
  }

  function skeletonRoutes() {
    return '<div class="route-card"><div class="route-main">' +
      '<div class="skeleton" style="height:18px;width:44%;margin-bottom:8px"></div>' +
      '<div class="skeleton" style="height:12px;width:70%"></div>' +
    "</div></div>";
  }

  function routeState() {
    return {
      from: state.from ? [state.from.lat, state.from.lon, state.from.name] : null,
      to: state.to ? [state.to.lat, state.to.lon, state.to.name] : null,
      mode: state.mode
    };
  }

  function selectRoute(index) {
    if (index === state.active || !state.routes[index]) return;
    state.active = index;
    draw();
    renderCards();
    renderSteps();
    GM.app.setUrl({ route: routeState() });
  }

  function draw() {
    const data = { routes: state.routes };
    GM.mapctrl.drawRoutes(data, state.active, state.mode);
    GM.mapctrl.fitRoute([80, 80]);
    if (state.from) GM.mapctrl.setPin("origin", { lat: state.from.lat, lng: state.from.lon });
    if (state.to) GM.mapctrl.setPin("dest", { lat: state.to.lat, lng: state.to.lon });
  }

  /* ---- cards ------------------------------------------------------------- */
  function viaName(route) {
    const counts = {};
    route.legs.forEach(function (leg) {
      leg.steps.forEach(function (step) {
        if (!step.name) return;
        counts[step.name] = (counts[step.name] || 0) + step.distance;
      });
    });
    const sorted = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    return sorted[0] || "";
  }

  function renderCards() {
    routesEl.innerHTML = "";
    const fastest = state.routes.reduce(function (best, route, index) {
      return route.duration < state.routes[best].duration ? index : best;
    }, 0);
    const now = Date.now();

    state.routes.forEach(function (route, index) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "route-card" + (index === state.active ? " is-active" : "");
      const via = viaName(route);
      const arrive = new Date(now + route.duration * 1000);
      card.innerHTML =
        '<div class="route-main">' +
          '<div class="route-time' + (index !== fastest ? " alt" : "") + '">' + util.fmtDur(route.duration) + "</div>" +
          '<div class="route-meta">' + util.fmtDist(route.distance) + " \u00b7 " + util.fmtClock(arrive) +
            (state.usedFallback ? " \u00b7 driving network" : "") + "</div>" +
          (via ? '<div class="route-via">via ' + util.escapeHtml(via) + "</div>" : "") +
        "</div>" +
        (index === fastest ? '<span class="route-badge">Fastest</span>' : "");
      card.addEventListener("click", function () { selectRoute(index); });
      routesEl.appendChild(card);
    });
  }

  /* ---- steps ------------------------------------------------------------- */
  function allSteps(route) {
    const steps = [];
    route.legs.forEach(function (leg) { leg.steps.forEach(function (step) { steps.push(step); }); });
    return steps;
  }

  function rotation(modifier) {
    const map = {
      straight: 0,
      "slight left": -38,
      "slight right": 38,
      left: -90,
      right: 90,
      "sharp left": -132,
      "sharp right": 132,
      uturn: 180
    };
    return map[modifier] != null ? map[modifier] : 0;
  }

  function stepIcon(step) {
    const type = step.maneuver.type;
    const modifier = step.maneuver.modifier || "";
    if (type === "arrive") return GM.icon("flag");
    if (type === "roundabout" || type === "rotary" || type === "roundabout turn") return GM.icon("roundabout");
    if (type === "uturn" || modifier === "uturn") return GM.icon("uturn");
    if (type === "depart") {
      const bearing = step.maneuver.bearing_after || 0;
      return '<svg class="ic" style="transform:rotate(' + bearing + 'deg)" aria-hidden="true"><use href="#i-turn"></use></svg>';
    }
    return '<svg class="ic" style="transform:rotate(' + rotation(modifier) + 'deg)" aria-hidden="true"><use href="#i-turn"></use></svg>';
  }

  function modifierWords(modifier) {
    if (!modifier) return "";
    if (modifier === "uturn") return "a U-turn";
    if (modifier === "straight") return "straight";
    return modifier;
  }

  function instruction(step, next) {
    const maneuver = step.maneuver || {};
    const type = maneuver.type;
    const modifier = maneuver.modifier || "";
    const name = step.name || "";
    const onto = name ? " onto " + name : "";
    const road = name ? " on " + name : "";

    switch (type) {
      case "depart":
        return "Head " + util.compass(maneuver.bearing_after || 0) + road;
      case "arrive":
        return "Arrive at your destination";
      case "turn":
        if (modifier === "straight") return "Continue straight" + onto;
        if (modifier === "uturn") return "Make a U-turn" + onto;
        return "Turn " + modifier + onto;
      case "new name":
        return "Continue" + road;
      case "continue":
        if (modifier === "uturn") return "Make a U-turn" + onto;
        return "Continue " + (modifierWords(modifier) || "straight") + road;
      case "merge":
        return "Merge " + (modifier || "straight") + onto;
      case "fork":
        return "Keep " + (modifier || "straight") + onto;
      case "end of road":
        return "At the end of the road, turn " + (modifier || "left") + onto;
      case "roundabout":
      case "rotary":
        return "At the roundabout, take exit " + (maneuver.exit || 1) + onto;
      case "roundabout turn":
        return "At the roundabout, turn " + (modifier || "left") + onto;
      case "exit roundabout":
      case "exit rotary":
        return "Exit the roundabout" + onto;
      case "on ramp":
        return "Take the ramp" + (modifier ? " " + modifier : "") + onto;
      case "off ramp":
        return "Take the exit" + (modifier ? " " + modifier : "") + onto;
      case "ferry":
        return "Take the ferry" + onto;
      case "notification":
        return step.name || "Continue";
      default:
        return (next && next.name ? "Continue onto " + next.name : "Continue" + road);
    }
  }

  function stepSub(step) {
    const bits = [];
    if (step.ref) bits.push(step.ref);
    if (step.destinations) bits.push(step.destinations);
    return bits.join(" \u00b7 ");
  }

  function renderSteps() {
    const route = state.routes[state.active];
    stepsEl.innerHTML = "";
    if (!route) return;

    const steps = allSteps(route);
    const head = document.createElement("div");
    head.className = "steps-head";
    const modeWord = state.mode === "foot" ? "walking" : state.mode === "bike" ? "cycling" : "driving";
    head.innerHTML = "<span>Steps \u00b7 " + modeWord + (state.usedFallback ? " (driving network)" : "") + "</span><span>" +
      util.fmtDur(route.duration) + "</span>";
    stepsEl.appendChild(head);

    steps.forEach(function (step, index) {
      const next = steps[index + 1];
      if (step.distance < 1 && step.maneuver.type === "new name") return;
      const row = document.createElement("button");
      row.type = "button";
      row.className = "step";
      const text = instruction(step, next);
      const sub = stepSub(step);
      row.innerHTML =
        '<span class="step-ic">' + stepIcon(step) + "</span>" +
        '<span class="step-main">' +
          '<span class="step-text">' + util.escapeHtml(text) + "</span>" +
          (sub ? '<span class="step-sub">' + util.escapeHtml(sub) + "</span>" : "") +
        "</span>" +
        '<span class="step-dist">' + (step.distance > 0 ? util.fmtDist(step.distance) : "") + "</span>";

      row.addEventListener("click", function () {
        const loc = step.maneuver.location;
        GM.mapctrl.flyTo(loc[1], loc[0], 17);
        Array.prototype.forEach.call(stepsEl.querySelectorAll(".step"), function (other) {
          other.classList.remove("is-active");
        });
        row.classList.add("is-active");
      });
      stepsEl.appendChild(row);
    });
  }

  function renderEmpty() {
    routesEl.innerHTML =
      '<div class="dir-empty">' + GM.icon("directions") +
        "<div>Choose a starting point and a destination to see routes, distances and turn-by-turn steps.</div>" +
      "</div>";
    stepsEl.innerHTML = "";
    footerEl.hidden = true;
  }

  /* ---- external hooks ---------------------------------------------------- */
  function maybeHandleMapClick(latlng) {
    if (!state.open) return false;
    if (!state.to) {
      setEndpoint("to", { name: "Dropped pin", context: latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5), lat: latlng.lat, lon: latlng.lng });
      return true;
    }
    if (!state.from) {
      setEndpoint("from", { name: "Dropped pin", context: latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5), lat: latlng.lat, lon: latlng.lng });
      return true;
    }
    return false;
  }

  function restore(route) {
    if (!route) return;
    state.open = true;
    if (route.mode && cfg.profiles[route.mode]) setMode(route.mode);
    if (route.from) {
      setEndpoint("from", { name: route.from[2] || "Start", lat: Number(route.from[0]), lon: Number(route.from[1]) }, { silent: true });
    }
    if (route.to) {
      setEndpoint("to", { name: route.to[2] || "Destination", lat: Number(route.to[0]), lon: Number(route.to[1]) }, { silent: true });
    }
    GM.app.openPanel("directions");
  }

  function open() {
    state.open = true;
    GM.app.openPanel("directions");
    fromInput.focus();
  }

  function close() {
    state.open = false;
  }

  function reset() {
    state.from = null;
    state.to = null;
    state.routes = [];
    fromInput.value = "";
    toInput.value = "";
    GM.mapctrl.clearRoutes();
    GM.mapctrl.clearPins();
    renderEmpty();
  }

  return {
    init: init,
    open: open,
    close: close,
    reset: reset,
    setDestination: setDestination,
    setOrigin: setOrigin,
    setMode: setMode,
    calculate: calculate,
    maybeHandleMapClick: maybeHandleMapClick,
    restore: restore,
    state: state
  };
})();
