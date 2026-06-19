# 🏫 Mappa delle Scuole — IC / Plesso / Grado

Sito di navigazione in stile **Google Maps** per visualizzare con precisione tutte
le scuole, organizzate per **Istituto Comprensivo → Grado → Plesso**, con i
relativi indirizzi e le indicazioni stradali.

I plessi si trovano prevalentemente nei Municipi IV, V, VI e VII di Roma
(Pietralata, Tor Sapienza, Colli Aniene, Centocelle, Pigneto, Casal Bertone,
Torpignattara) oltre ad alcuni istituti superiori in altre zone.

## ✨ Funzionalità

- **Mappa interattiva** (Leaflet + OpenStreetMap) con marker raggruppati in
  cluster e colorati per grado scolastico.
- **Barra laterale ad albero**: ogni Istituto Comprensivo si espande nei suoi
  gradi (Infanzia, Primaria, Secondaria, Superiore) e plessi.
- **Ricerca istantanea** per nome del plesso, istituto, grado o via.
- **Filtri per grado** con conteggio dei plessi.
- **Popup** per ogni plesso con indirizzo, eventuali note, pulsante
  **🧭 Indicazioni** (Google Maps) e **📍 Mappa**.
- **📍 Vicino a me**: geolocalizzazione del browser, individua e apre la scuola
  più vicina mostrando la distanza.
- **➕ Aggiungi scuola**: inserimento manuale di un nuovo plesso (istituto,
  grado, plesso, indirizzo, nota). La posizione si imposta geocodificando
  l'indirizzo (**🔍 Trova**) oppure **cliccando direttamente sulla mappa**, con
  segnaposto trascinabile per la regolazione fine. Le scuole aggiunte sono
  salvate nel browser (`localStorage`), restano dopo il riavvio e si possono
  rimuovere dal loro popup. *(Restano locali al browser; per renderle permanenti
  per tutti, aggiungile a `scripts/geocode.py` e rigenera i dati.)*
- **Responsive**: barra laterale a scomparsa su smartphone.

## 🗂️ Struttura del progetto

```
index.html              Pagina principale della mappa
css/style.css           Stile dell'interfaccia
js/app.js               Logica (mappa, albero, ricerca, filtri, geolocalizzazione)
data/schools.json       Dati delle scuole geocodificati (sorgente canonica)
data/schools.js         Stessi dati come window.SCHOOLS_DATA (per uso senza server)
data/geocode_cache.json Cache della geocodifica (per ri-esecuzioni veloci)
scripts/geocode.py      Script di geocodifica degli indirizzi (Nominatim/OSM)
vendor/leaflet/         Leaflet + MarkerCluster (vendorizzati, nessuna CDN)
```

## 🚀 Come aprirlo

Apri semplicemente **`index.html`** nel browser: i dati sono inclusi in
`data/schools.js`, quindi funziona anche senza un web server (le uniche risorse
di rete sono le tile della mappa di OpenStreetMap).

In alternativa, servendolo via HTTP:

```bash
python3 -m http.server 8000
# poi vai su http://localhost:8000
```

Pubblicabile così com'è su **GitHub Pages** o qualsiasi hosting statico.

## 🌐 Pubblicazione online (GitHub Pages)

Il repository include un workflow (`.github/workflows/pages.yml`) che pubblica
automaticamente il sito su **GitHub Pages** a ogni push sul branch predefinito.

1. Porta il sito sul branch predefinito (merge della Pull Request).
2. Il workflow parte da solo, abilita Pages (se serve) e pubblica.
3. Il sito sarà online su `https://<utente>.github.io/<repo>/`
   (es. `https://lucaparisilucaparisi-code.github.io/Prove/`).

Pages serve in **HTTPS**, quindi funziona anche la funzione **📍 Vicino a me**
(la geolocalizzazione del browser richiede una connessione sicura). Puoi anche
avviare manualmente la pubblicazione da **Actions → Deploy sito su GitHub Pages
→ Run workflow**.

## 🔄 Aggiornare i dati delle scuole

Gli indirizzi e la classificazione sono definiti nella lista `SCHOOLS` dentro
`scripts/geocode.py`. Dopo una modifica, rigenera i dati con:

```bash
python3 scripts/geocode.py
```

Lo script:

1. normalizza gli indirizzi (abbreviazioni `P.zza`, `V.le`, `L.go`…);
2. li geocodifica via **Nominatim** (rispettando il limite di 1 richiesta/sec),
   con fallback strutturato e validazione nel bounding box di Roma;
3. applica gli **override manuali** (`OVERRIDES`) per gli indirizzi che OSM non
   risolve dal testo grezzo (iniziali puntate, vie con grafia diversa, ecc.);
4. salva la cache e rigenera `data/schools.json` e `data/schools.js`.

Tutti gli 87 plessi attuali sono geocodificati e validati nell'area di Roma.

## 🎨 Colori per grado

| Grado | Colore |
|-------|--------|
| Infanzia | 🟠 arancione |
| Primaria | 🟢 verde |
| Secondaria | 🔵 blu |
| Superiore | 🟣 viola |

## 📜 Crediti

Cartografia © [OpenStreetMap](https://www.openstreetmap.org/copyright) ·
geocoding [Nominatim](https://nominatim.org/) ·
libreria [Leaflet](https://leafletjs.com/) con
[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster).
