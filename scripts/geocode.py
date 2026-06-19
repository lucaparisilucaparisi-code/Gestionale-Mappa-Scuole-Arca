#!/usr/bin/env python3
"""
Geocodifica gli indirizzi delle scuole tramite Nominatim (OpenStreetMap)
e produce il file data/schools.json usato dalla mappa.

- Rispetta la usage policy di Nominatim (>= 1 richiesta/secondo, User-Agent dedicato).
- Mantiene una cache (data/geocode_cache.json) per non ri-interrogare indirizzi
  gia' risolti: lo script e' quindi idempotente e veloce sulle ri-esecuzioni.
- Normalizza le abbreviazioni tipiche degli indirizzi romani (P.zza, V.le, L.go...).
- Valida che il risultato cada nel bounding box di Roma; in caso contrario o di
  mancata risoluzione applica gli override manuali definiti in OVERRIDES.

Uso:
    python3 scripts/geocode.py
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
CACHE_PATH = os.path.join(DATA_DIR, "geocode_cache.json")
OUT_PATH = os.path.join(DATA_DIR, "schools.json")

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "ScuoleMunicipioVMap/1.0 (mappa plessi scolastici)"

# Bounding box di Roma (un po' allargato) per validare i risultati.
ROME_BBOX = {"lat_min": 41.70, "lat_max": 42.10, "lon_min": 12.30, "lon_max": 12.80}

# ---------------------------------------------------------------------------
# Dataset: (IC, grado, plesso, indirizzo, nota)
# Gli indirizzi sono quelli forniti; la pulizia per la geocodifica avviene in
# clean_address(). Le voci duplicate (stesso indirizzo con nominativi di persona)
# vengono unite automaticamente in fase di dedup.
# ---------------------------------------------------------------------------
SCHOOLS = [
    # --- Istituti Superiori (voci a se' stanti) -----------------------------
    ("I.S.S. CAVOUR", "Superiore", "CAVOUR", "Via delle Carine, 1", ""),
    ("I.S.S. ELIS", "Superiore", "ELIS", "Via Sandro Sandri, 99", ""),
    ("I.S.S. KANT", "Superiore", "KANT", "Piazza Francesco Zambeccari, 19", ""),
    ("I.I.S. PIRELLI", "Superiore", "PIRELLI", "Via Rocca di Papa, 113", ""),
    ("I.I.S. PIRELLI", "Superiore", "PIRELLI 2", "Via Assisi, 44/46", ""),

    # --- IC ACHILLE TEDESCHI ------------------------------------------------
    ("IC ACHILLE TEDESCHI", "Infanzia", "GUIDO DE RUGGERO", "Via Achille Tedeschi, 75", ""),
    ("IC ACHILLE TEDESCHI", "Primaria", "A. TORRE", "Via A. Torre, 15", ""),
    ("IC ACHILLE TEDESCHI", "Primaria", "GUIDO DE RUGGERO", "Via Achille Tedeschi, 75", ""),
    ("IC ACHILLE TEDESCHI", "Primaria", "MARTIRI DELLA LIBERTA", "Via Bertarelli, 140", ""),
    ("IC ACHILLE TEDESCHI", "Secondaria", "VIA TEDESCHI (ex Radice)", "Via Achille Tedeschi, 85", ""),

    # --- IC BALABANOFF ------------------------------------------------------
    ("IC BALABANOFF", "Primaria", "VIA BALABANOFF", "Via A. Balabanoff, 60/62", ""),
    ("IC BALABANOFF", "Secondaria", "SCALARINI", "Via G. Scalarini, 25", ""),
    ("IC BALABANOFF", "Secondaria", "VIA BALABANOFF", "Via Balabanoff, 60/62", ""),

    # --- IC CELLI -----------------------------------------------------------
    ("IC CELLI", "Primaria", "PICCININI", "Via Filippo Fiorentini, 48", "Entrata da Villa Fassini"),
    ("IC CELLI", "Primaria", "SANTORO", "Via Verdinois, 54", ""),
    ("IC CELLI", "Secondaria", "QUARANTA", "Via Filippo Fiorentini, 48", ""),

    # --- IC GIORGIO PALOMBINI ----------------------------------------------
    ("IC GIORGIO PALOMBINI", "Primaria", "GEMELLARO", "Via Gaetano Giorgio Gemellaro, 47", ""),
    ("IC GIORGIO PALOMBINI", "Primaria", "SACCO", "Piazza Federico Sacco, 11", ""),
    ("IC GIORGIO PALOMBINI", "Primaria", "VIA POMONA", "Via Pomona, 9", ""),
    ("IC GIORGIO PALOMBINI", "Secondaria", "VILLARI (ex Fabiani)", "Via Ramiro Fabiani, 45", ""),

    # --- IC PIERSANTI MATTARELLA -------------------------------------------
    ("IC PIERSANTI MATTARELLA", "Infanzia", "CRIVELLI", "Via Balsamo Crivelli, 66", ""),
    ("IC PIERSANTI MATTARELLA", "Primaria", "RANDACCIO", "Piazza Tommaso de Cristoforis, 8", ""),
    ("IC PIERSANTI MATTARELLA", "Primaria", "SATTA", "Via Sebastiano Satta, 84", ""),
    ("IC PIERSANTI MATTARELLA", "Secondaria", "CASAL BERTONE", "Via Casal Bertone, 91", ""),
    ("IC PIERSANTI MATTARELLA", "Secondaria", "FACCHINETTI", "Via Cipriano Facchinetti, 42", ""),

    # --- IC ANAGNI ----------------------------------------------------------
    ("IC ANAGNI", "Infanzia", "ANAGNI", "Via Anagni, 48", ""),
    ("IC ANAGNI", "Primaria", "ANAGNI", "Via Anagni, 48", ""),
    ("IC ANAGNI", "Primaria", "FIUGGI", "Via Fiuggi, 18", ""),
    ("IC ANAGNI", "Secondaria", "TONIOLO", "Via Anagni, 46", ""),

    # --- IC DAL VERME -------------------------------------------------------
    ("IC DAL VERME", "Primaria", "GIULIO CESARE", "Via Conte di Carmagnola, 27", ""),
    ("IC DAL VERME", "Secondaria", "PIRANESI", "Via Luchino dal Verme, 109", ""),

    # --- IC GENTILESCHI -----------------------------------------------------
    ("IC GENTILESCHI", "Infanzia", "PEZZANI", "Piazza dei Mirti, 31", ""),
    ("IC GENTILESCHI", "Primaria", "CECCONI", "Via dei Glicini, 60", ""),
    ("IC GENTILESCHI", "Primaria", "PEZZANI", "Piazza dei Mirti, 31", ""),
    ("IC GENTILESCHI", "Secondaria", "MASSAIA", "Via Carpineto, 11", ""),

    # --- IC LAPARELLI -------------------------------------------------------
    ("IC LAPARELLI", "Infanzia", "REY", "Via Sestio Menas, 125", ""),
    ("IC LAPARELLI", "Primaria", "DELEDDA", "Via Filarete, 21", ""),
    ("IC LAPARELLI", "Primaria", "MANCINI", "Via Manfroni, 7", ""),
    ("IC LAPARELLI", "Primaria", "REY", "Via Sestio Menas, 125", ""),
    ("IC LAPARELLI", "Secondaria", "BECCADELLI", "Via Beccadelli, 179", "Ingresso Piazza dei Cardinali"),
    ("IC LAPARELLI", "Secondaria", "PAVONI", "Via Laparelli, 60", ""),
    ("IC LAPARELLI", "Secondaria", "SESTIO MENAS", "Via Sestio Menas, 57", ""),

    # --- IC LARGO COCCONI ---------------------------------------------------
    ("IC LARGO COCCONI", "Primaria", "MARCO POLO", "Largo Cocconi, 10", ""),
    ("IC LARGO COCCONI", "Primaria", "TENORE", "Via Michele Tenore, 15", ""),
    ("IC LARGO COCCONI", "Secondaria", "GIOVANNI VERGA", "Via Giovanni Gussone, 5", ""),

    # --- IC MANZI -----------------------------------------------------------
    ("IC MANZI", "Primaria", "DE AMICIS", "Via del Pigneto, 301", ""),
    ("IC MANZI", "Primaria", "TOTI", "Via del Pigneto, 104", ""),
    ("IC MANZI", "Secondaria", "DE MAGISTRIS", "Via De Magistris, 19", ""),
    ("IC MANZI", "Secondaria", "MANZI", "Via del Pigneto, 301", ""),

    # --- IC PARITARI --------------------------------------------------------
    ("IC PARITARIO MARIA IMMACOLATA", "Primaria", "MARIA IMMACOLATA", "Via Tor de' Schiavi, 150", ""),
    ("IC PARITARIO PIO XII", "Infanzia", "PIO XII", "Via Casilina, 767", ""),
    ("IC PARITARIO PIO XII", "Primaria", "PIO XII", "Via Casilina, 767", ""),
    ("IC PARITARIO PIO XII", "Secondaria", "PIO XII", "Via Casilina, 767", ""),
    ("IC PARITARIO SAN BENEDETTO", "Primaria", "SAN BENEDETTO", "Via Tor de' Schiavi, 112", ""),
    ("IC PARITARIO SAN FRANCESCA S. CABRINI", "Primaria", "SAN FRANCESCA", "Via Anagni, 1", ""),
    ("IC PARITARIO SAN FRANCESCA S. CABRINI", "Secondaria", "SAN FRANCESCA", "Via Anagni, 1", ""),

    # --- IC SALACONE --------------------------------------------------------
    ("IC SALACONE", "Infanzia", "GUATTARI", "Via Guattari, 55", ""),
    ("IC SALACONE", "Primaria", "IQBAL MASIH", "Via Ferraironi, 38", ""),
    ("IC SALACONE", "Primaria", "PISACANE", "Via dell'Acqua Bullicante, 30", ""),
    ("IC SALACONE", "Secondaria", "PISACANE", "Via dell'Acqua Bullicante, 30", ""),
    ("IC SALACONE", "Secondaria", "ROSA PARKS", "Via Guattari, 45", ""),

    # --- IC VALENTE ---------------------------------------------------------
    ("IC VALENTE", "Infanzia", "PENAZZATO", "Via D. Penazzato, 72", ""),
    ("IC VALENTE", "Infanzia", "VALENTE", "Via G.B. Valente, 100", ""),
    ("IC VALENTE", "Primaria", "PENAZZATO", "Via D. Penazzato, 72", ""),
    ("IC VALENTE", "Primaria", "VALENTE", "Via G.B. Valente, 100", ""),
    ("IC VALENTE", "Secondaria", "VALENTE", "Via G.B. Valente, 98", ""),

    # --- IC VENEZIA GIULIA --------------------------------------------------
    ("IC VENEZIA GIULIA", "Primaria", "BELLI", "Viale della Venezia Giulia, 50", ""),
    ("IC VENEZIA GIULIA", "Primaria", "GIOVANNI XXIII", "Viale Partenope, 55", ""),
    ("IC VENEZIA GIULIA", "Secondaria", "DIGNANO D'ISTRIA", "Via Dignano d'Istria, 105", ""),
    ("IC VENEZIA GIULIA", "Secondaria", "TORRE ANNUNZIATA", "Via di Torre Annunziata, 10", ""),

    # --- INFANZIA COMUNALE --------------------------------------------------
    ("INFANZIA COMUNALE", "Infanzia", "AIRONE", "Via San Romano, 56", ""),
    ("INFANZIA COMUNALE", "Infanzia", "MARY POPPINS", "Via Cesare Massini, 44", ""),
    ("INFANZIA COMUNALE", "Infanzia", "MESSI D'ORO", "Via Gaetano Giorgio Gemellaro, 47", ""),
    ("INFANZIA COMUNALE", "Infanzia", "ALBERO DEI BAMBINI (5)", "Piazza dei Cardinali, 5", ""),
    ("INFANZIA COMUNALE", "Infanzia", "ALBERO DEI BAMBINI (1)", "Piazza dei Cardinali, 1", ""),
    ("INFANZIA COMUNALE", "Infanzia", "CECCONI", "Via dei Glicini, 60", ""),
    ("INFANZIA COMUNALE", "Infanzia", "DELEDDA", "Via Filarete, 31", ""),
    ("INFANZIA COMUNALE", "Infanzia", "GIARDINO DEI COLORI", "Viale della Venezia Giulia, 72", ""),
    ("INFANZIA COMUNALE", "Infanzia", "GIOVANNI XXIII", "Viale Partenope, 55", ""),
    ("INFANZIA COMUNALE", "Infanzia", "GIULIO CESARE", "Via Conte di Carmagnola, 27", ""),
    ("INFANZIA COMUNALE", "Infanzia", "IL SOLE", "Via di Centocelle, 236", ""),
    ("INFANZIA COMUNALE", "Infanzia", "IL VELIERO VOLANTE", "Via Michele Tenore, 15", ""),
    ("INFANZIA COMUNALE", "Infanzia", "MARCUCCI", "Via G. Fondulo, 58", ""),
    ("INFANZIA COMUNALE", "Infanzia", "PISACANE", "Via dell'Acqua Bullicante, 30", ""),
    ("INFANZIA COMUNALE", "Infanzia", "ROMITI", "Viale della Venezia Giulia, 65", ""),
    ("INFANZIA COMUNALE", "Infanzia", "TOTI", "Via del Pigneto, 104", ""),
    ("INFANZIA COMUNALE", "Infanzia", "TRILUSSA", "Via Fiuggi, 18", ""),
]

# Override manuali (lat, lon) per indirizzi che Nominatim non risolve dal
# testo grezzo (iniziali puntate, vie con grafia diversa in OSM, vie troppo
# corte non indicizzate). Coordinate ricavate da Nominatim/Overpass con il
# nome corretto della via e validate nel quartiere dei plessi vicini.
# Le chiavi devono coincidere con l'output di normalize_query().
OVERRIDES = {
    # "Via A. Balabanoff" -> Via Angelica Balabanoff (Colli Aniene)
    "Via A. Balabanoff, 60": (41.9175884, 12.5726661),
    # "Via A. Torre" -> Via Andrea Torre (Pietralata, NON Torre Angela)
    "Via A. Torre, 15": (41.9147080, 12.5452096),
    # "Via G. Scalarini" -> Via Giuseppe Scalarini
    "Via G. Scalarini, 25": (41.9081463, 12.5687376),
    # OSM: Via Gaetano Giorgio Gemmellaro (doppia m), Pietralata
    "Via Gaetano Giorgio Gemellaro, 47": (41.9210181, 12.5478901),
    # OSM: Piazza Riccardo Balsamo Crivelli (accanto al plesso Satta)
    "Via Balsamo Crivelli, 66": (41.9053936, 12.5500000),
    # OSM: Viale Filarete (non "Via")
    "Via Filarete, 21": (41.8806612, 12.5388818),
    "Via Filarete, 31": (41.8790721, 12.5385959),
    # Via Casilina civico ~767 (Villa Certosa / Torpignattara)
    "Via Casilina, 767": (41.8835335, 12.5322015),
    # "Via dell'Acqua Bullicante" -> Via di Acqua Bullicante (plesso Pisacane)
    "Via dell'Acqua Bullicante, 30": (41.8821782, 12.5438571),
    # "Via D. Penazzato" -> Via Dino Penazzato
    "Via D. Penazzato, 72": (41.8974725, 12.5646585),
    # "Via G.B. Valente" -> Viale Giovanni Battista Valente
    "Via G.B. Valente, 100": (41.8982190, 12.5665398),
    "Via G.B. Valente, 98": (41.8983500, 12.5664000),
    # Via di Torre Annunziata (civico ~10)
    "Via di Torre Annunziata, 10": (41.8907837, 12.5489259),
    # "Piazza dei Cardinali" -> Piazza Giuseppe Cardinali
    "Piazza dei Cardinali, 5": (41.8742979, 12.5451384),
    "Piazza dei Cardinali, 1": (41.8744994, 12.5464602),
    # "Via G. Fondulo" -> Via Gabrino Fondulo (Asilo Marcucci, civico 58)
    "Via G. Fondulo, 58": (41.8864217, 12.5376359),
}

ABBREV = [
    (r"\bP\.?zza\b", "Piazza"),
    (r"\bP\.?za\b", "Piazza"),
    (r"\bV\.?le\b", "Viale"),
    (r"\bL\.?go\b", "Largo"),
    (r"\bL\.go\b", "Largo"),
    (r"\bC\.so\b", "Corso"),
    (r"\bV\.\b", "Via"),
]


def normalize_query(address: str) -> str:
    """Pulisce e normalizza un indirizzo per la geocodifica."""
    q = address.strip()
    for pat, repl in ABBREV:
        q = re.sub(pat, repl, q, flags=re.IGNORECASE)
    # Capitalizza l'iniziale "via" minuscola.
    q = re.sub(r"^via\b", "Via", q)
    # Usa solo il primo numero civico in caso di intervallo "44/46".
    q = re.sub(r"(\d+)\s*/\s*\d+", r"\1", q)
    q = re.sub(r"\s+", " ", q).strip()
    return q


def in_rome(lat: float, lon: float) -> bool:
    return (
        ROME_BBOX["lat_min"] <= lat <= ROME_BBOX["lat_max"]
        and ROME_BBOX["lon_min"] <= lon <= ROME_BBOX["lon_max"]
    )


def nominatim(query: str, structured: bool = False):
    """Interroga Nominatim. Ritorna (lat, lon, display_name) o None."""
    params = {"format": "jsonv2", "limit": "1", "countrycodes": "it"}
    if structured:
        params["street"] = query
        params["city"] = "Roma"
    else:
        params["q"] = f"{query}, Roma RM, Italia"
    url = f"{NOMINATIM_URL}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"    ! errore rete: {exc}", file=sys.stderr)
        return None
    if not data:
        return None
    item = data[0]
    return float(item["lat"]), float(item["lon"]), item.get("display_name", "")


def geocode(address: str, cache: dict):
    """Risolve un indirizzo usando cache, override e Nominatim (free + structured)."""
    query = normalize_query(address)

    if query in OVERRIDES:
        lat, lon = OVERRIDES[query]
        return lat, lon, "override manuale", True

    if query in cache:
        c = cache[query]
        return c["lat"], c["lon"], c.get("display_name", ""), True

    # 1) ricerca free-form
    res = nominatim(query, structured=False)
    time.sleep(1.1)
    # 2) fallback strutturato (solo via, senza civico se serve)
    if not res or not in_rome(res[0], res[1]):
        street_only = re.sub(r",?\s*\d+.*$", "", query)
        res2 = nominatim(street_only, structured=True)
        time.sleep(1.1)
        if res2 and in_rome(res2[0], res2[1]):
            res = res2

    if not res:
        print(f"    ! NESSUN risultato per: {query}", file=sys.stderr)
        return None, None, "", False
    lat, lon, name = res
    if not in_rome(lat, lon):
        print(f"    ! FUORI Roma ({lat},{lon}) per: {query} -> {name}", file=sys.stderr)
        return lat, lon, name, False

    cache[query] = {"lat": lat, "lon": lon, "display_name": name}
    return lat, lon, name, True


def load_json(path, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    return default


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    cache = load_json(CACHE_PATH, {})

    records = []
    seen = {}
    print(f"Geocodifica di {len(SCHOOLS)} voci...\n")
    for ic, grado, plesso, address, nota in SCHOOLS:
        query = normalize_query(address)
        if query not in seen:
            print(f"  -> {query}")
            lat, lon, name, ok = geocode(address, cache)
            seen[query] = (lat, lon, name, ok)
            # Salva la cache progressivamente.
            with open(CACHE_PATH, "w", encoding="utf-8") as fh:
                json.dump(cache, fh, ensure_ascii=False, indent=2)
        lat, lon, name, ok = seen[query]
        records.append(
            {
                "ic": ic,
                "grado": grado,
                "plesso": plesso,
                "indirizzo": address,
                "nota": nota,
                "lat": lat,
                "lon": lon,
                "geocoded": ok,
                "osm_name": name,
            }
        )

    # Dedup: stessa (ic, grado, plesso, indirizzo) -> una sola voce.
    deduped = {}
    for r in records:
        key = (r["ic"], r["grado"], r["plesso"], r["indirizzo"])
        if key not in deduped:
            deduped[key] = r
    records = list(deduped.values())

    failed = [r for r in records if not r["geocoded"]]
    out = {
        "generato": time.strftime("%Y-%m-%d %H:%M:%S"),
        "totale": len(records),
        "non_geocodificati": len(failed),
        "scuole": records,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)

    # Versione JS (window.SCHOOLS_DATA) cosi' la mappa funziona anche aprendo
    # index.html direttamente da file:// senza un web server (niente fetch/CORS).
    js_path = os.path.join(DATA_DIR, "schools.js")
    with open(js_path, "w", encoding="utf-8") as fh:
        fh.write("/* File generato da scripts/geocode.py - non modificare a mano. */\n")
        fh.write("window.SCHOOLS_DATA = ")
        json.dump(out, fh, ensure_ascii=False, indent=2)
        fh.write(";\n")

    print(f"\nScritte {len(records)} voci in {OUT_PATH} e {js_path}")
    if failed:
        print(f"\n{len(failed)} indirizzi NON geocodificati:")
        for r in failed:
            print(f"  - {r['ic']} / {r['plesso']} : {r['indirizzo']}")
    else:
        print("Tutti gli indirizzi sono stati geocodificati nel bounding box di Roma.")


if __name__ == "__main__":
    main()
