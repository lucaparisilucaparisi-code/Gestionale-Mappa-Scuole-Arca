/* ===========================================================================
   Mappa delle Scuole — logica applicativa
   Richiede: window.SCHOOLS_DATA (data/schools.js), Leaflet, MarkerCluster.
   =========================================================================== */
(function () {
    "use strict";

    // ---- Configurazione gradi (ordine, colori, tinte) ----------------------
    var GRADI = {
        "Infanzia":   { color: "#f59e0b", tint: "#fef3e2", order: 1 },
        "Primaria":   { color: "#16a34a", tint: "#e6f4ea", order: 2 },
        "Secondaria": { color: "#2563eb", tint: "#e8f0fe", order: 3 },
        "Superiore":  { color: "#7c3aed", tint: "#f1e9fd", order: 4 }
    };
    function gradoColor(g) { return (GRADI[g] || {}).color || "#1a73e8"; }

    // ---- Dati --------------------------------------------------------------
    var CUSTOM_KEY = "scuole_custom_v1";
    var DATA = ((window.SCHOOLS_DATA && window.SCHOOLS_DATA.scuole) || []).slice();
    DATA.forEach(function (r, i) { r._id = i; });
    var nextId = DATA.length;

    // scuole aggiunte manualmente dall'utente (persistite nel browser)
    function loadCustom() {
        try { return JSON.parse(localStorage.getItem(CUSTOM_KEY)) || []; }
        catch (e) { return []; }
    }
    function saveCustom() {
        var list = DATA.filter(function (r) { return r._custom; }).map(function (r) {
            return {
                ic: r.ic, grado: r.grado, plesso: r.plesso, indirizzo: r.indirizzo,
                nota: r.nota, lat: r.lat, lon: r.lon
            };
        });
        try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (e) {}
    }
    loadCustom().forEach(function (c) {
        c._custom = true;
        c._id = nextId++;
        DATA.push(c);
    });

    if (!DATA.length) {
        document.getElementById("tree").innerHTML =
            '<p class="empty">Dati non disponibili. Esegui <code>python3 scripts/geocode.py</code>.</p>';
        return;
    }

    // ---- Stato -------------------------------------------------------------
    var state = {
        query: "",
        gradi: new Set(Object.keys(GRADI)),   // gradi attivi
        openICs: new Set(),
        userLatLng: null
    };

    // ---- Utility -----------------------------------------------------------
    function norm(s) {
        return (s || "").toString().toLowerCase()
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    function esc(s) {
        return (s || "").replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function highlight(text, q) {
        if (!q) return esc(text);
        var n = norm(text), nq = norm(q), idx = n.indexOf(nq);
        if (idx < 0) return esc(text);
        return esc(text.slice(0, idx)) + "<mark>" +
               esc(text.slice(idx, idx + q.length)) + "</mark>" +
               esc(text.slice(idx + q.length));
    }
    function haversine(a, b) {
        var R = 6371, toR = Math.PI / 180;
        var dLat = (b.lat - a.lat) * toR, dLon = (b.lng - a.lng) * toR;
        var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(a.lat * toR) * Math.cos(b.lat * toR) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
    }
    function fmtDist(km) { return km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(1) + " km"; }

    // =======================================================================
    // MAPPA
    // =======================================================================
    var map = L.map("map", { zoomControl: true, attributionControl: true })
        .setView([41.892, 12.545], 13);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    map.zoomControl.setPosition("bottomright");

    var cluster = L.markerClusterGroup({
        showCoverageOnHover: false,
        maxClusterRadius: 45,
        spiderfyDistanceMultiplier: 1.6
    });
    map.addLayer(cluster);

    function makeIcon(grado) {
        return L.divIcon({
            className: "",
            html: '<div class="pin-marker" style="--grado-color:' + gradoColor(grado) +
                  '"><div class="pin-body"></div></div>',
            iconSize: [26, 26],
            iconAnchor: [13, 24],
            popupAnchor: [0, -22]
        });
    }

    function popupHTML(r) {
        var color = gradoColor(r.grado);
        var dir = "https://www.google.com/maps/dir/?api=1&destination=" + r.lat + "," + r.lon;
        var view = "https://www.google.com/maps/search/?api=1&query=" + r.lat + "," + r.lon;
        var dist = state.userLatLng
            ? '<p class="pop-note">📏 ' + fmtDist(haversine(state.userLatLng,
                  { lat: r.lat, lng: r.lon })) + ' da te</p>' : "";
        return '' +
            '<span class="pop-grado" style="--grado-color:' + color + '">' + esc(r.grado) + '</span>' +
            (r._custom ? '<span class="custom-tag">aggiunta manualmente</span>' : "") +
            '<h3 class="pop-name">' + esc(r.plesso) + '</h3>' +
            '<p class="pop-ic">' + esc(r.ic) + '</p>' +
            '<p class="pop-addr"><span class="i">📍</span><span>' + esc(r.indirizzo) + '</span></p>' +
            (r.nota ? '<p class="pop-note">ℹ️ ' + esc(r.nota) + '</p>' : "") +
            dist +
            '<div class="pop-actions">' +
                '<a class="primary" target="_blank" rel="noopener" href="' + dir + '">🧭 Indicazioni</a>' +
                '<a target="_blank" rel="noopener" href="' + view + '">📍 Mappa</a>' +
            '</div>' +
            (r._custom ? '<div class="pop-actions"><button type="button" class="danger" data-remove="1">🗑️ Rimuovi</button></div>' : "");
    }

    // crea (o ricrea) il marker per un record e lo memorizza in r._marker
    function createMarker(r) {
        var m = L.marker([r.lat, r.lon], { icon: makeIcon(r.grado), title: r.plesso + " — " + r.ic });
        m.bindPopup(popupHTML(r), { closeButton: true, maxWidth: 300 });
        m.on("popupopen", function () {
            m.setPopupContent(popupHTML(r));  // aggiorna distanza se geolocalizzato
            var el = m.getPopup().getElement();
            var rm = el && el.querySelector("[data-remove]");
            if (rm) rm.addEventListener("click", function () { removeCustom(r); });
        });
        r._marker = m;
        return m;
    }
    DATA.forEach(createMarker);

    // rimuove una scuola aggiunta manualmente
    function removeCustom(r) {
        if (!r._custom) return;
        if (!window.confirm('Rimuovere "' + r.plesso + '" (' + r.ic + ')?')) return;
        cluster.removeLayer(r._marker);
        var i = DATA.indexOf(r);
        if (i >= 0) DATA.splice(i, 1);
        if (activeId === r._id) activeId = null;
        saveCustom();
        refreshAux();
        render();
    }

    function focusRecord(r) {
        if (!state.gradi.has(r.grado)) { // riattiva il grado se filtrato via
            toggleGrado(r.grado, true);
        }
        var m = r._marker;
        map.setView(m.getLatLng(), Math.max(map.getZoom(), 16), { animate: true });
        cluster.zoomToShowLayer(m, function () {
            m.openPopup();
            var el = m.getElement();
            if (el) {
                var p = el.querySelector(".pin-marker");
                if (p) { p.classList.add("highlight"); setTimeout(function () { p.classList.remove("highlight"); }, 700); }
            }
        });
        markActive(r._id);
        if (window.matchMedia("(max-width: 760px)").matches) setSidebar(false);
    }

    // =======================================================================
    // SIDEBAR / ALBERO
    // =======================================================================
    var treeEl = document.getElementById("tree");
    var emptyEl = document.getElementById("empty");

    function matches(r, q) {
        if (!q) return true;
        var hay = norm(r.plesso + " " + r.ic + " " + r.grado + " " + r.indirizzo);
        return hay.indexOf(norm(q)) >= 0;
    }

    function filtered() {
        return DATA.filter(function (r) {
            return state.gradi.has(r.grado) && matches(r, state.query);
        });
    }

    function buildTree(records) {
        // raggruppa: IC -> grado -> [plessi]
        var byIC = {};
        records.forEach(function (r) {
            (byIC[r.ic] = byIC[r.ic] || []).push(r);
        });
        var ics = Object.keys(byIC).sort(function (a, b) {
            return a.localeCompare(b, "it");
        });

        var frag = document.createDocumentFragment();
        ics.forEach(function (ic) {
            var recs = byIC[ic];
            var group = document.createElement("div");
            group.className = "ic-group";
            var isOpen = state.openICs.has(ic) || !!state.query;
            if (isOpen) group.classList.add("open");

            var header = document.createElement("button");
            header.className = "ic-header";
            header.setAttribute("type", "button");
            header.innerHTML =
                '<span class="ic-caret">▶</span>' +
                '<span class="ic-name">' + highlight(ic, state.query) + '</span>' +
                '<span class="ic-badge">' + recs.length + '</span>';
            header.addEventListener("click", function () {
                if (group.classList.toggle("open")) state.openICs.add(ic);
                else state.openICs.delete(ic);
            });
            group.appendChild(header);

            var children = document.createElement("div");
            children.className = "ic-children";

            // ordina per grado poi per plesso
            recs.sort(function (a, b) {
                var ga = (GRADI[a.grado] || {}).order || 9, gb = (GRADI[b.grado] || {}).order || 9;
                return ga - gb || a.plesso.localeCompare(b.plesso, "it");
            });

            var lastGrado = null;
            recs.forEach(function (r) {
                if (r.grado !== lastGrado) {
                    lastGrado = r.grado;
                    var gl = document.createElement("div");
                    gl.className = "grado-label";
                    gl.style.setProperty("--grado-color", gradoColor(r.grado));
                    gl.textContent = r.grado;
                    children.appendChild(gl);
                }
                var btn = document.createElement("button");
                btn.className = "plesso";
                btn.setAttribute("type", "button");
                btn.dataset.id = r._id;
                btn.style.setProperty("--grado-color", gradoColor(r.grado));
                var distBadge = state.userLatLng
                    ? ' · ' + fmtDist(haversine(state.userLatLng, { lat: r.lat, lng: r.lon }))
                    : "";
                btn.innerHTML =
                    '<span class="pin"></span>' +
                    '<span class="plesso-body">' +
                        '<span class="plesso-name">' + highlight(r.plesso, state.query) +
                            (r._custom ? '<span class="custom-tag">manuale</span>' : "") + '</span>' +
                        '<span class="plesso-addr">' + highlight(r.indirizzo, state.query) + distBadge + '</span>' +
                    '</span>';
                btn.addEventListener("click", function () { focusRecord(r); });
                children.appendChild(btn);
            });

            group.appendChild(children);
            frag.appendChild(group);
        });

        treeEl.innerHTML = "";
        treeEl.appendChild(frag);
        emptyEl.hidden = records.length > 0;
    }

    var activeId = null;
    function markActive(id) {
        activeId = id;
        Array.prototype.forEach.call(treeEl.querySelectorAll(".plesso.active"),
            function (e) { e.classList.remove("active"); });
        var el = treeEl.querySelector('.plesso[data-id="' + id + '"]');
        if (el) { el.classList.add("active"); el.scrollIntoView({ block: "nearest" }); }
    }

    // =======================================================================
    // RENDER GLOBALE (mappa + albero + stat)
    // =======================================================================
    function render() {
        var recs = filtered();
        cluster.clearLayers();
        cluster.addLayers(recs.map(function (r) { return r._marker; }));
        buildTree(recs);
        if (activeId != null) markActive(activeId);
        updateStats(recs);
    }

    function updateStats(recs) {
        var ics = {};
        recs.forEach(function (r) { ics[r.ic] = 1; });
        document.getElementById("foot-count").textContent =
            recs.length + " plessi · " + Object.keys(ics).length + " istituti";
    }

    // =======================================================================
    // FILTRI GRADO (chip)
    // =======================================================================
    var filtersEl = document.getElementById("filters");
    var countByGrado = {};
    DATA.forEach(function (r) { countByGrado[r.grado] = (countByGrado[r.grado] || 0) + 1; });

    function toggleGrado(g, force) {
        var on = (typeof force === "boolean") ? force : !state.gradi.has(g);
        if (on) state.gradi.add(g); else state.gradi.delete(g);
        var chip = filtersEl.querySelector('[data-grado="' + g + '"]');
        if (chip) chip.setAttribute("aria-pressed", on ? "true" : "false");
        render();
    }

    Object.keys(GRADI).sort(function (a, b) { return GRADI[a].order - GRADI[b].order; })
        .forEach(function (g) {
            if (!countByGrado[g]) return;
            var chip = document.createElement("button");
            chip.className = "chip";
            chip.type = "button";
            chip.dataset.grado = g;
            chip.setAttribute("aria-pressed", "true");
            chip.style.setProperty("--chip-color", GRADI[g].color);
            chip.style.setProperty("--chip-tint", GRADI[g].tint);
            chip.innerHTML = '<span class="dot"></span>' + g +
                ' <span class="chip-n">' + countByGrado[g] + '</span>';
            chip.addEventListener("click", function () { toggleGrado(g); });
            filtersEl.appendChild(chip);
        });

    // =======================================================================
    // RICERCA
    // =======================================================================
    var searchEl = document.getElementById("search");
    var clearEl = document.getElementById("search-clear");
    searchEl.addEventListener("input", function () {
        state.query = searchEl.value.trim();
        clearEl.hidden = !state.query;
        render();
    });
    clearEl.addEventListener("click", function () {
        searchEl.value = ""; state.query = ""; clearEl.hidden = true;
        searchEl.focus(); render();
    });

    // =======================================================================
    // TOOLBAR: vicino a me / reset
    // =======================================================================
    var allBounds = L.latLngBounds(DATA.map(function (r) { return [r.lat, r.lon]; }));
    var userMarker = null, userCircle = null;

    document.getElementById("btn-reset").addEventListener("click", function () {
        map.fitBounds(L.latLngBounds(DATA.map(function (r) { return [r.lat, r.lon]; })).pad(0.08));
    });

    document.getElementById("btn-locate").addEventListener("click", function () {
        var btn = this;
        if (!navigator.geolocation) { alert("Geolocalizzazione non supportata dal browser."); return; }
        btn.textContent = "📍 …";
        navigator.geolocation.getCurrentPosition(function (pos) {
            var ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
            state.userLatLng = ll;
            if (userMarker) map.removeLayer(userMarker);
            if (userCircle) map.removeLayer(userCircle);
            userMarker = L.circleMarker(ll, {
                radius: 8, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1
            }).addTo(map).bindPopup("La tua posizione");
            userCircle = L.circle(ll, {
                radius: pos.coords.accuracy || 50, color: "#1a73e8", weight: 1,
                fillColor: "#1a73e8", fillOpacity: .08
            }).addTo(map);

            // scuola più vicina
            var nearest = null, best = Infinity;
            DATA.forEach(function (r) {
                if (!state.gradi.has(r.grado)) return;
                var d = haversine(ll, { lat: r.lat, lng: r.lon });
                if (d < best) { best = d; nearest = r; }
            });
            btn.textContent = "📍 Vicino a me";
            render();
            if (nearest) {
                map.fitBounds(L.latLngBounds([ll, nearest._marker.getLatLng()]).pad(0.4));
                setTimeout(function () { focusRecord(nearest); }, 300);
            } else {
                map.setView(ll, 15);
            }
        }, function () {
            btn.textContent = "📍 Vicino a me";
            alert("Impossibile ottenere la posizione. Verifica i permessi del browser.");
        }, { enableHighAccuracy: true, timeout: 10000 });
    });

    // =======================================================================
    // TOGGLE SIDEBAR
    // =======================================================================
    var appEl = document.getElementById("app");
    var toggleBtn = document.getElementById("sidebar-toggle");
    function setSidebar(open) {
        appEl.classList.toggle("sidebar-hidden", !open);
        toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
        setTimeout(function () { map.invalidateSize(); }, 300);
    }
    toggleBtn.addEventListener("click", function () {
        setSidebar(appEl.classList.contains("sidebar-hidden"));
    });

    // =======================================================================
    // AGGIUNGI SCUOLA (manuale)
    // =======================================================================
    var addPanel = document.getElementById("add-panel");
    var fIc = document.getElementById("f-ic");
    var fGrado = document.getElementById("f-grado");
    var fPlesso = document.getElementById("f-plesso");
    var fAddr = document.getElementById("f-addr");
    var fNota = document.getElementById("f-nota");
    var fStatus = document.getElementById("f-status");
    var fSave = document.getElementById("f-save");
    var fFind = document.getElementById("f-find");
    var defaultStatus = fStatus.innerHTML;
    var draft = null, draftLatLng = null, addOpen = false;

    // aggiorna datalist degli istituti e i conteggi dei chip dopo add/remove
    function refreshAux() {
        var ics = {}, cnt = {};
        DATA.forEach(function (r) { ics[r.ic] = 1; cnt[r.grado] = (cnt[r.grado] || 0) + 1; });
        document.getElementById("ic-list").innerHTML = Object.keys(ics)
            .sort(function (a, b) { return a.localeCompare(b, "it"); })
            .map(function (ic) { return '<option value="' + esc(ic) + '">'; }).join("");
        Object.keys(GRADI).forEach(function (g) {
            var n = filtersEl.querySelector('[data-grado="' + g + '"] .chip-n');
            if (n) n.textContent = cnt[g] || 0;
        });
    }

    function setStatus(msg, cls) {
        fStatus.innerHTML = msg;
        fStatus.className = "f-status" + (cls ? " " + cls : "");
    }
    function draftIcon() {
        return L.divIcon({
            className: "", html: '<div class="draft-pin"><div class="ring"></div></div>',
            iconSize: [26, 26], iconAnchor: [13, 24]
        });
    }
    function validateForm() {
        var ok = !!(fPlesso.value.trim() && fIc.value.trim() && draftLatLng);
        fSave.disabled = !ok;
        return ok;
    }
    function setDraft(latlng) {
        draftLatLng = latlng;
        if (!draft) {
            draft = L.marker(latlng, { icon: draftIcon(), draggable: true, zIndexOffset: 1000 }).addTo(map);
            draft.on("dragend", function () {
                draftLatLng = draft.getLatLng();
                setStatus("Segnaposto spostato a mano (lat " + draftLatLng.lat.toFixed(5) +
                    ", lng " + draftLatLng.lng.toFixed(5) + ").", "ok");
                validateForm();
            });
        } else {
            draft.setLatLng(latlng);
        }
        validateForm();
    }
    function clearDraft() {
        if (draft) { map.removeLayer(draft); draft = null; }
        draftLatLng = null;
    }
    function openAdd() {
        addOpen = true;
        refreshAux();
        addPanel.hidden = false;
        validateForm();
    }
    function closeAdd() {
        addOpen = false;
        addPanel.hidden = true;
        clearDraft();
        addPanel.reset();
        setStatus(defaultStatus);
        fSave.disabled = true;
    }

    fIc.addEventListener("input", validateForm);
    fPlesso.addEventListener("input", validateForm);

    // clic sulla mappa = posiziona/sposta il segnaposto (solo a pannello aperto)
    map.on("click", function (e) {
        if (!addOpen) return;
        setDraft(e.latlng);
        setStatus("Posizione impostata sulla mappa. Trascina il segnaposto per correggere.", "ok");
    });

    // geocodifica l'indirizzo digitato (Nominatim dal browser)
    fFind.addEventListener("click", function () {
        var addr = fAddr.value.trim();
        if (!addr) { setStatus("Inserisci un indirizzo da cercare.", "err"); return; }
        fFind.disabled = true;
        setStatus("Ricerca in corso…");
        var url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&q=" +
            encodeURIComponent(addr + ", Roma, Italia");
        fetch(url, { headers: { "Accept": "application/json" } })
            .then(function (res) { return res.json(); })
            .then(function (rows) {
                fFind.disabled = false;
                if (!rows || !rows.length) {
                    setStatus("Indirizzo non trovato. Clicca sulla mappa per posizionarlo a mano.", "err");
                    return;
                }
                var it = rows[0], ll = L.latLng(parseFloat(it.lat), parseFloat(it.lon));
                setDraft(ll);
                map.setView(ll, 17);
                setStatus("Trovato: " + esc(it.display_name) +
                    ".<br>Trascina il segnaposto o clicca sulla mappa per correggere.", "ok");
            })
            .catch(function () {
                fFind.disabled = false;
                setStatus("Errore di rete. Clicca sulla mappa per posizionare il segnaposto a mano.", "err");
            });
    });

    // salva la nuova scuola
    addPanel.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!validateForm()) {
            setStatus("Servono Istituto, Plesso e la posizione del segnaposto.", "err");
            return;
        }
        var rec = {
            ic: fIc.value.trim(),
            grado: fGrado.value,
            plesso: fPlesso.value.trim(),
            indirizzo: fAddr.value.trim() ||
                ("Lat " + draftLatLng.lat.toFixed(5) + ", Lng " + draftLatLng.lng.toFixed(5)),
            nota: fNota.value.trim(),
            lat: +draftLatLng.lat.toFixed(6),
            lon: +draftLatLng.lng.toFixed(6),
            _custom: true,
            _id: nextId++
        };
        DATA.push(rec);
        createMarker(rec);
        saveCustom();
        state.gradi.add(rec.grado);
        var chip = filtersEl.querySelector('[data-grado="' + rec.grado + '"]');
        if (chip) chip.setAttribute("aria-pressed", "true");
        state.openICs.add(rec.ic);
        refreshAux();
        closeAdd();
        render();
        focusRecord(rec);
    });

    document.getElementById("btn-add").addEventListener("click", function () {
        if (addOpen) closeAdd(); else openAdd();
    });
    document.getElementById("add-close").addEventListener("click", closeAdd);
    document.getElementById("add-cancel").addEventListener("click", closeAdd);

    // =======================================================================
    // LEGENDA
    // =======================================================================
    var legend = L.control({ position: "topright" });
    legend.onAdd = function () {
        var div = L.DomUtil.create("div", "legend");
        var rows = Object.keys(GRADI)
            .sort(function (a, b) { return GRADI[a].order - GRADI[b].order; })
            .map(function (g) {
                return '<div class="row"><span class="dot" style="background:' +
                    GRADI[g].color + '"></span>' + g + '</div>';
            }).join("");
        div.innerHTML = "<b>Grado</b>" + rows;
        return div;
    };
    legend.addTo(map);

    // =======================================================================
    // AVVIO
    // =======================================================================
    document.getElementById("stats").textContent =
        DATA.length + " plessi · clicca un istituto per espanderlo";
    refreshAux();
    render();
    map.fitBounds(allBounds.pad(0.08));

    // chiudi sidebar di default su mobile
    if (window.matchMedia("(max-width: 760px)").matches) setSidebar(false);
})();
