# CC-Events (Beta LAN Offline)

Gestionale per sala giochi 100% offline su rete locale (LAN) dedicato a:
- **Warhammer**: segnapunti multi-tavolo touch, Undo multi-step, timer globale di sala sincronizzato e ranking **Elo con Margine di Vittoria (MoV)**.
- **Magic: The Gathering (1v1)**: leghe stagionali, Draft, Cubo, Costruito, pod seating casuale, pairing svizzeri con backtracking anti-rematch e tiebreaker ufficiali (`OMW%`, `GW%`, `OGW%`).
- **Schermi Proiettori Multi-Canale (`/live`)**:
  - `/live/warhammer`: schermo dedicato esclusivamente a Warhammer (tavoli live + timer gigante oppure Top 10 Elo).
  - `/live/magic`: schermo dedicato esclusivamente a Magic (abbinamenti/classifica torneo o classifica lega).
  - `/live/split`: vista combinata 16:9 con Warhammer e Magic affiancati.
  - `/live`: selettore rapido dei canali.

## Requisiti
- Node.js (testato su v24+)
- Nessun database esterno o connessione Internet a runtime (SQLite locale `server/club.db`).

## Installazione

```bash
npm install
```

## Avvio rapido in sviluppo (Consigliato per test)

```bash
npm run dev
```
Avvia contemporaneamente:
- Backend Express + Socket.io su `0.0.0.0:3001`
- Frontend Vite su `0.0.0.0:5173` (con proxy locale verso `:3001`)

## Build e Avvio in Produzione (Porta singola `3001`)

```bash
npm run build
npm start
```
In modalità produzione, il server Express serve direttamente i file statici compilati su `http://<IP-LOCALE>:3001`.

## Trovare l'IP Locale del PC (Windows) e Connettere Tablet / Proiettore

1. All'avvio, il terminale stampa automaticamente gli indirizzi LAN rilevati (es. `http://192.168.1.50:5173`).
2. Oppure esegui nel terminale Windows:
   ```powershell
   ipconfig
   ```
   Cerca la voce **Indirizzo IPv4** della scheda Wi-Fi/Ethernet collegata al router della sala (es. `192.168.1.50`).
3. Apri nei browser dei dispositivi collegati alla stessa rete Wi-Fi:
   - **Console TO (Tablet / Telefono):** `http://<IP-LOCALE>:5173` (o `:3001` in produzione)
   - **Giocatori Warhammer (Telefono al tavolo):** `http://<IP-LOCALE>:5173/play` (oppure `/play/table/<N>` per aprire direttamente il Tavolo `N`)
   - **Proiettore / TV Warhammer:** `http://<IP-LOCALE>:5173/live/warhammer` (o `:3001/live/warhammer`)
   - **Proiettore / TV Magic:** `http://<IP-LOCALE>:5173/live/magic` (o `:3001/live/magic`)
   - **Schermo unico combinato / Hub:** `http://<IP-LOCALE>:5173/live/split` oppure `/live`
   - Se Windows Defender Firewall chiede conferma alla prima esecuzione di Node.js, consenti l'accesso sulle **reti private**.

## Avvio con Backend Python (FastAPI + Socket.IO, alternativo a Node)

Il progetto include una seconda implementazione completa del backend in Python dentro `/server_py` (compatibile al 100% con il frontend React e con lo stesso schema SQLite).

```powershell
# Creazione ambiente virtuale (una sola volta)
python -m venv server_py/.venv
server_py\.venv\Scripts\python.exe -m pip install -r server_py/requirements.txt

# Sviluppo (FastAPI su :3001 + Vite su :5173)
npm run dev:py

# Produzione porta singola (:3001, dopo npm run build)
npm run start:py

# Test Python (pytest)
npm run test:py
```

## Verifica Algoritmi (Elo & Svizzero MTG)

```bash
npm run test:logic
```

## Installazione come App (PWA) su Tablet

Per un indirizzo stabile sui tablet in sala, usa preferibilmente la modalità produzione a porta singola (`npm run build` seguito da `npm start` oppure `npm run start:py`), accessibile su `http://<IP-LOCALE>:3001`.

- **iPad / iPhone (Safari):**
  1. Apri `http://<IP-LOCALE>:3001` in Safari.
  2. Tocca **Condividi → Aggiungi alla schermata Home**.
  3. L'app si aprirà a schermo intero senza barra del browser, con l'icona del club.

- **Tablet Android (Chrome / Edge su LAN HTTP):**
  Su Android l'installazione PWA completa con Service Worker richiede normalmente HTTPS; su rete locale offline è possibile abilitare l'origine LAN del server una sola volta per tablet:
  1. Apri `chrome://flags/#unsafely-treat-insecure-origin-as-secure` in Chrome sul tablet.
  2. Inserisci `http://<IP-LOCALE>:3001` nel campo di testo e imposta il flag su **Enabled**.
  3. Riavvia Chrome (tasto **Relaunch**), apri `http://<IP-LOCALE>:3001` e tocca **Installa App** nella barra in alto (oppure dal menu `⋮ → Installa app`).
