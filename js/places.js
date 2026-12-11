/* Place search, suggestions, place details and nearby (Overpass) results. */
window.GM = window.GM || {};

GM.places = (function () {
  const cfg = GM.config;
  const util = GM.util;

  const state = {
    results: [],
    place: null,
    suggestionItems: [],
    suggestionIndex: -1,
    nearbyCategory: null,
    previewMap: null,
    lastQuery: ""
  };

  let input, clearBtn, spinner, suggestionBox;

  function init() {
    input = document.getElementById("search-input");
    clearBtn = document.getElementById("clear-btn");
    spinner = document.getElementById("search-spinner");
    suggestionBox = document.getElementById("suggestions");

    const suggest = util.debounce(function () {
      const q = input.value.trim();
      if (q.length < 3) { hideSuggestions(); return; }
      loadSuggestions(q);
    }, 320);

    input.addEventListener("input", function () {
      clearBtn.classList.toggle("hidden", !input.value);
      suggest();
    });

    input.addEventListener("focus", function () {
      if (input.value.trim().length >= 3 && suggestionBox.children.length) showSuggestions();
    });

    input.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (suggestionBox.classList.contains("hidden")) return;
        event.preventDefault();
        moveSuggestion(event.key === "ArrowDown" ? 1 : -1);
      } else if (event.key === "Enter") {
        const active = state.suggestionItems[state.suggestionIndex];
        if (active && !suggestionBox.classList.contains("hidden")) {
          event.preventDefault();
          choose(active);
        } else {
          hideSuggestions();
          runSearch(input.value);
        }
      } else if (event.key === "Escape") {
        hideSuggestions();
        input.blur();
      }
    });

    clearBtn.addEventListener("click", function () {
      input.value = "";
      clearBtn.classList.add("hidden");
      hideSuggestions();
      input.focus();
    });

    document.addEventListener("click", function (event) {
      if (!event.target.closest(".search-shell")) hideSuggestions();
    });

    GM.mapctrl.onPoiSelect(function (item) {
      GM.mapctrl.focusPoi(item);
      GM.mapctrl.flyTo(item.lat, item.lon, 17);
      showPoiPopup(item);
      GM.app.hintGone();
    });
  }

  function setLoading(on) {
    spinner.classList.toggle("hidden", !on);
  }

  /* ---- suggestions ------------------------------------------------------- */
  async function loadSuggestions(query) {
    setLoading(true);
    try {
      const items = await GM.api.search(query, 6);
      if (input.value.trim() !== query) return;
      renderSuggestions(items, query);
    } catch (error) {
      renderSuggestions([], query);
    } finally {
      setLoading(false);
    }
  }

  function renderSuggestions(items, query) {
    state.suggestionItems = items;
    state.suggestionIndex = -1;
    suggestionBox.innerHTML = "";
    if (!items.length) {
      suggestionBox.innerHTML = '<div class="sugg-empty">No matches for &ldquo;' + util.escapeHtml(query) + '&rdquo;</div>';
      showSuggestions();
      return;
    }
    items.forEach(function (item, index) {
      const button = document.createElement("button");
      button.className = "sugg";
      button.type = "button";
      button.setAttribute("role", "option");
      button.innerHTML =
        '<span class="sugg-ic">' + GM.icon(iconFor(item)) + "</span>" +
        '<span class="sugg-text">' +
          '<span class="sugg-title">' + util.escapeHtml(item.name) + "</span>" +
          '<span class="sugg-sub">' + util.escapeHtml(item.context || labelFor(item)) + "</span>" +
        "</span>";
      button.addEventListener("click", function () { choose(item); });
      button.addEventListener("mousemove", function () {
        if (state.suggestionIndex !== index) {
          state.suggestionIndex = index;
          highlightSuggestion();
        }
      });
      suggestionBox.appendChild(button);
    });
    showSuggestions();
  }

  function highlightSuggestion() {
    Array.prototype.forEach.call(suggestionBox.children, function (child, index) {
      child.classList.toggle("is-active", index === state.suggestionIndex);
    });
  }

  function moveSuggestion(direction) {
    const max = state.suggestionItems.length - 1;
    if (max < 0) return;
    state.suggestionIndex += direction;
    if (state.suggestionIndex > max) state.suggestionIndex = 0;
    if (state.suggestionIndex < 0) state.suggestionIndex = max;
    highlightSuggestion();
  }

  function showSuggestions() {
    suggestionBox.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  }

  function hideSuggestions() {
    suggestionBox.classList.add("hidden");
    input.setAttribute("aria-expanded", "false");
    state.suggestionIndex = -1;
  }

  function choose(item) {
    input.value = item.name;
    clearBtn.classList.remove("hidden");
    hideSuggestions();
    suggestionBox.innerHTML = "";
    GM.app.addRecent(item);
    showPlace(item, { fly: true, record: true });
  }

  /* ---- search ------------------------------------------------------------ */
  async function runSearch(query) {
    const q = String(query || "").trim();
    if (!q) {
      GM.app.toast("Type a place name, address or postcode");
      return;
    }
    hideSuggestions();
    suggestionBox.innerHTML = "";
    GM.app.setBusy(true);
    setLoading(true);
    try {
      const items = await GM.api.search(q, 12);
      state.lastQuery = q;
      if (!items.length) {
        GM.app.toast('No places found for "' + q + '"');
        return;
      }
      if (items.length === 1) {
        showPlace(items[0], { fly: true });
      } else {
        state.results = items;
        showList(items.length + " results", q, items, {
          onSelect: function (item) {
            GM.app.addRecent(item);
            showPlace(item, { fly: true });
          }
        });
        GM.mapctrl.showResults(items, function (item) {
          GM.app.addRecent(item);
          showPlace(item, { fly: true });
        });
        GM.mapctrl.fitItems(items, [80, 80]);
      }
      GM.app.addRecent({ name: q, lat: null, lon: null, query: true });
      GM.app.setUrl({ q: q });
      GM.app.hintGone();
    } catch (error) {
      GM.app.toast(error.message || "Search failed");
    } finally {
      setLoading(false);
      GM.app.setBusy(false);
    }
  }

  /* ---- list view --------------------------------------------------------- */
  function showList(title, subtitle, items, options) {
    options = options || {};
    document.getElementById("list-title").textContent = title;
    const sub = document.getElementById("list-sub");
    sub.textContent = subtitle || "";
    const container = document.getElementById("list-items");
    container.innerHTML = "";

    if (!items.length) {
      container.innerHTML = '<div class="result-more">Nothing here yet.</div>';
    }

    items.forEach(function (item) {
      const row = document.createElement("button");
      row.className = "result";
      row.type = "button";
      row.innerHTML =
        '<span class="result-ic">' + GM.icon(item.icon || iconFor(item)) + "</span>" +
        '<span class="result-main">' +
          '<span class="result-title">' + util.escapeHtml(item.name || "Unnamed place") + "</span>" +
          '<span class="result-sub">' + util.escapeHtml(item.context || labelFor(item)) + "</span>" +
        "</span>" +
        (item.side ? '<span class="result-side">' + util.escapeHtml(item.side) + "</span>" : "");
      row.addEventListener("click", function () {
        if (options.onSelect) options.onSelect(item, row);
      });
      container.appendChild(row);
    });

    GM.app.openPanel("list");
    document.getElementById("panel").scrollTop = 0;
  }

  /* ---- place view -------------------------------------------------------- */
  function showPlace(item, options) {
    options = options || {};
    state.place = item;
    state.nearbyCategory = null;

    document.getElementById("place-title").textContent = item.name || "Dropped pin";
    document.getElementById("place-sub").textContent = item.context || labelFor(item);

    if (options.fly) GM.mapctrl.flyTo(item.lat, item.lon, options.zoom || 16);
    GM.mapctrl.clearPois();
    const pinned = GM.mapctrl.focusResult(item.id);
    GM.mapctrl.setPin("dest", pinned ? null : { lat: item.lat, lng: item.lon });

    renderBody(item);
    renderPreview(item);
    updateSaveButton(item);
    buildNearbySection(item);
    GM.app.openPanel("place");
    GM.app.setUrl({ place: item });

    if (options.record) GM.app.addRecent(item);
  }

  function labelFor(item) {
    const type = (item.type || "").replace(/_/g, " ");
    if (type) return type.charAt(0).toUpperCase() + type.slice(1);
    return "OpenStreetMap place";
  }

  function iconFor(item) {
    const key = (item.category || "") + " " + (item.type || "");
    if (/restaurant|fast_food/.test(key)) return "food";
    if (/cafe|coffee/.test(key)) return "cafe";
    if (/bar|pub|biergarten/.test(key)) return "bar";
    if (/hotel|guest_house|hostel|apartment/.test(key)) return "bed";
    if (/supermarket|convenience|bakery|greengrocer|shop/.test(key)) return "cart";
    if (/fuel|charging_station/.test(key)) return "fuel";
    if (/pharmacy|hospital|clinic|doctors/.test(key)) return "cross";
    if (/atm|bank/.test(key)) return "bank";
    if (/parking/.test(key)) return "parking";
    if (/attraction|museum|viewpoint|artwork|tourism/.test(key)) return "star";
    if (/park|garden|wood/.test(key)) return "tree";
    if (/highway|road|street|residential/.test(key)) return "pin";
    return "pin";
  }

  function renderBody(item) {
    const body = document.getElementById("place-body");
    const tags = item.tags || {};
    const rows = [];

    if (item.displayName) {
      rows.push(detail("pin", "Address", util.escapeHtml(item.displayName)));
    } else if (item.context) {
      rows.push(detail("pin", "Address", util.escapeHtml(item.context)));
    }

    rows.push(detail("layers", "Category", util.escapeHtml(humanCategory(item))));

    if (tags.opening_hours) rows.push(detail("clock", "Hours", escapeAndBreak(tags.opening_hours)));
    if (tags.phone || tags["contact:phone"]) rows.push(linkRow("phone", "Phone", "tel:" + (tags.phone || tags["contact:phone"]), tags.phone || tags["contact:phone"]));
    if (tags.website || tags["contact:website"]) {
      const url = tags.website || tags["contact:website"];
      rows.push(linkRow("globe", "Website", /^https?:/i.test(url) ? url : "https://" + url, url.replace(/^https?:\/\//, "")));
    }
    if (tags.cuisine) rows.push(detail("food", "Cuisine", util.escapeHtml(tags.cuisine.replace(/;/g, ", "))));
    if (tags.wheelchair) rows.push(detail("check", "Wheelchair", util.escapeHtml(tags.wheelchair)));
    if (tags.wikipedia) {
      const title = String(tags.wikipedia).split(":").slice(1).join(":");
      rows.push(linkRow("globe", "Wikipedia", "https://wikipedia.org/wiki/" + encodeURIComponent(title || tags.wikipedia), title || tags.wikipedia));
    }

    rows.push(
      '<div class="detail-row">' +
        '<span class="ic">' + GM.icon("locate") + "</span>" +
        '<span class="detail-text"><span class="detail-label">Coordinates</span>' +
          item.lat.toFixed(5) + ", " + item.lon.toFixed(5) +
          ' <button class="text-btn" id="copy-coords" style="height:24px;padding:0 8px">' + GM.icon("copy") + "Copy</button>" +
        "</span>" +
      "</div>"
    );

    body.innerHTML =
      rows.join("") +
      '<div class="section-title">Nearby places <span class="muted">OpenStreetMap</span></div>' +
      '<div class="chips-scroll" id="nearby-chips"></div>' +
      '<div id="nearby-results"></div>';

    const copyBtn = document.getElementById("copy-coords");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        GM.app.copy(item.lat.toFixed(6) + ", " + item.lon.toFixed(6), "Coordinates copied");
      });
    }
  }

  function detail(iconName, label, html) {
    return '<div class="detail-row">' +
      GM.icon(iconName) +
      '<span class="detail-text"><span class="detail-label">' + util.escapeHtml(label) + "</span>" + html + "</span>" +
    "</div>";
  }

  function linkRow(iconName, label, href, text) {
    return '<div class="detail-row">' +
      GM.icon(iconName) +
      '<span class="detail-text"><span class="detail-label">' + util.escapeHtml(label) + "</span>" +
        '<a href="' + util.escapeHtml(href) + '" target="_blank" rel="noopener nofollow">' + util.escapeHtml(text) + "</a>" +
      "</span>" +
    "</div>";
  }

  function escapeAndBreak(value) {
    return util.escapeHtml(String(value).replace(/;/g, ";<br>"));
  }

  function humanCategory(item) {
    const raw = [item.category, item.type].filter(Boolean).join(" ");
    const spaced = raw.replace(/[\/_]/g, " ").replace(/\s+/g, " ").trim();
    return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "Place";
  }

  function renderPreview(item) {
    const container = document.getElementById("place-preview");
    if (state.previewMap) {
      state.previewMap.remove();
      state.previewMap = null;
    }
    container.innerHTML = "";
    container.hidden = false;

    const base = GM.mapctrl.currentBase();
    const style = {
      version: 8,
      sources: {
        base: {
          type: "raster",
          tiles: [base.url],
          tileSize: 256,
          maxzoom: base.maxZoom
        }
      },
      layers: [{ id: "base", type: "raster", source: "base" }]
    };

    try {
      const mini = new maplibregl.Map({
        container: container,
        style: style,
        center: [item.lon, item.lat],
        zoom: 15,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0
      });
      container.classList.toggle("map-night", !!base.night);

      const pin = document.createElement("div");
      pin.className = "gm-pin-wrap";
      pin.innerHTML = '<div class="gm-dot"></div>';
      new maplibregl.Marker({ element: pin, anchor: "center" })
        .setLngLat([item.lon, item.lat])
        .addTo(mini);

      state.previewMap = mini;
    } catch (error) {
      container.hidden = true;
    }
  }

  function updateSaveButton(item) {
    const saved = GM.app.isSaved(item);
    const button = document.getElementById("place-save");
    const action = document.querySelector('.action[data-act="save"]');
    if (button) {
      button.classList.toggle("is-saved", saved);
      button.style.color = saved ? "#fbbc04" : "";
      const use = button.querySelector("use");
      if (use) use.style.fill = saved ? "#fbbc04" : "none";
    }
    if (action) {
      action.classList.toggle("is-saved", saved);
      action.querySelector("span:last-child").textContent = saved ? "Saved" : "Save";
    }
  }

  /* ---- nearby ------------------------------------------------------------ */
  function buildNearbySection(item) {
    const chips = document.getElementById("nearby-chips");
    const results = document.getElementById("nearby-results");
    results.innerHTML = "";
    chips.innerHTML = "";
    cfg.categories.forEach(function (category) {
      const chip = document.createElement("button");
      chip.className = "cat-chip";
      chip.type = "button";
      chip.innerHTML = GM.icon(category.icon) + "<span>" + util.escapeHtml(category.label) + "</span>";
      chip.addEventListener("click", function () {
        const isActive = chip.classList.contains("is-active");
        Array.prototype.forEach.call(chips.children, function (c) { c.classList.remove("is-active"); });
        if (isActive) {
          state.nearbyCategory = null;
          results.innerHTML = "";
          GM.mapctrl.clearPois();
          return;
        }
        chip.classList.add("is-active");
        state.nearbyCategory = category.id;
        loadNearby(item, category);
      });
      chips.appendChild(chip);
    });
  }

  async function loadNearby(item, category) {
    const results = document.getElementById("nearby-results");
    results.innerHTML = '<div class="result-more">Searching OpenStreetMap for ' + util.escapeHtml(category.label.toLowerCase()) + "&hellip;</div>";

    const radius = 1200;
    try {
      const items = await GM.api.nearby(item.lat, item.lon, category, radius);
      items.forEach(function (poi) {
        poi.icon = category.icon;
        poi.distance = util.haversine([item.lat, item.lon], [poi.lat, poi.lon]);
      });
      items.sort(function (a, b) { return a.distance - b.distance; });
      items.slice(0, 25).forEach(function (poi) { poi.side = util.fmtDist(poi.distance); });

      if (!items.length) {
        results.innerHTML = '<div class="result-more">No ' + util.escapeHtml(category.label.toLowerCase()) + " mapped within 1.2 km.</div>";
        GM.mapctrl.clearPois();
        return;
      }

      GM.mapctrl.showPois(items.slice(0, 25));

      results.innerHTML = "";
      items.slice(0, 25).forEach(function (poi) {
        const row = document.createElement("button");
        row.className = "result";
        row.type = "button";
        row.innerHTML =
          '<span class="result-ic">' + GM.icon(category.icon) + "</span>" +
          '<span class="result-main">' +
            '<span class="result-title">' + util.escapeHtml(poi.name) + "</span>" +
            '<span class="result-sub">' + util.escapeHtml(poi.context || category.label) + "</span>" +
          "</span>" +
          '<span class="result-side">' + util.escapeHtml(util.fmtDist(poi.distance)) + "</span>";
        row.addEventListener("click", function () {
          GM.mapctrl.focusPoi(poi);
          GM.mapctrl.flyTo(poi.lat, poi.lon, 18);
          showPoiPopup(poi);
        });
        results.appendChild(row);
      });
    } catch (error) {
      results.innerHTML = '<div class="result-more">' + util.escapeHtml(error.message || "Nearby search failed") + "</div>";
    }
  }

  function showPoiPopup(poi) {
    const map = GM.mapctrl.map();
    const tags = poi.tags || {};
    const bits = [];
    if (poi.context) bits.push(util.escapeHtml(poi.context));
    if (tags.opening_hours) bits.push(util.escapeHtml(tags.opening_hours));
    if (poi.distance != null) bits.push(util.fmtDist(poi.distance) + " away");

    const html =
      "<b>" + util.escapeHtml(poi.name) + "</b>" +
      (bits.length ? '<div style="color:#5f6368;margin-top:2px">' + bits.join(" &middot; ") + "</div>" : "") +
      '<div class="popup-actions">' +
        '<button class="popup-link" data-popup="dir">Directions</button>' +
        '<button class="popup-link" data-popup="place">Details</button>' +
      "</div>";

    const popup = new maplibregl.Popup({ closeButton: true, offset: 14, maxWidth: "280px", className: "gm-popup" })
      .setLngLat([poi.lon, poi.lat])
      .setHTML(html)
      .addTo(map);

    const el = popup.getElement();
    if (el) {
      el.querySelector('[data-popup="dir"]').addEventListener("click", function () {
        GM.directions.setDestination({ name: poi.name, lat: poi.lat, lon: poi.lon, context: poi.context });
        popup.remove();
      });
      el.querySelector('[data-popup="place"]').addEventListener("click", function () {
        showPlace(poi, { fly: false });
        popup.remove();
      });
    }
  }

  /* ---- reverse geocode --------------------------------------------------- */
  async function showDroppedPin(latlng) {
    GM.mapctrl.setPin("dest", latlng);
    GM.app.setBusy(true);
    try {
      const place = await GM.api.reverse(latlng.lat, latlng.lng);
      const item = place || {
        name: "Dropped pin",
        context: latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5),
        displayName: "",
        lat: latlng.lat,
        lon: latlng.lng,
        tags: {},
        type: "",
        category: ""
      };
      showPlace(item, { fly: false });
    } catch (error) {
      GM.app.toast(error.message || "Could not look up this location");
    } finally {
      GM.app.setBusy(false);
    }
  }

  return {
    init: init,
    search: runSearch,
    showPlace: showPlace,
    showList: showList,
    showDroppedPin: showDroppedPin,
    showPoiPopup: showPoiPopup,
    iconFor: iconFor,
    updateSaveButton: updateSaveButton,
    currentPlace: function () { return state.place; },
    input: function () { return input; }
  };
})();
