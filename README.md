# CC-Events (Beta LAN Offline)

Gestionale per sala giochi 100% offline su rete locale (LAN) dedicato a:
- **Warhammer**: segnapunti multi-tavolo touch, vista giocatori (`/play` e `/play/table/<N>`), Undo multi-step, timer globale di sala sincronizzato e ranking **Elo con Margine di Vittoria (MoV)**.
- **Magic: The Gathering (1v1)**: leghe stagionali (con storico completo degli eventi collegati), Draft, Cubo, Costruito, pod seating casuale, pairing svizzeri con backtracking anti-rematch, turni automatici a potenze di 2 e tiebreaker ufficiali (`OMW%`, `GW%`, `OGW%`).
- **Schermi Proiettori Multi-Canale (`/live`)**:
  - `/live/warhammer`: schermo dedicato esclusivamente a Warhammer (tavoli live + timer gigante oppure classifica Elo con paginazione automatica).
  - `/live/magic`: schermo dedicato esclusivamente a Magic (abbinamenti/classifica torneo o classifica lega con paginazione adattiva).
  - `/live/split`: vista combinata 16:9 con Warhammer e Magic affiancati.
  - `/live`: selettore rapido dei canali.

## Requisiti
- **Python 3.11+** (backend FastAPI + Socket.IO in `/server`)
- **Node.js 20+** (build e dev server Vite del frontend React in `/client`)
- Nessun database esterno o connessione Internet a runtime (SQLite locale `server/club.db`, anagrafiche separate per Warhammer e Magic).

## Installazione

```powershell
# 1. Dipendenze frontend e tooling root
npm install

# 2. Ambiente virtuale e dipendenze Python backend
python -m venv server/.venv
server\.venv\Scripts\python.exe -m pip install -r server/requirements.txt
```

## Avvio rapido in sviluppo (Consigliato per test)

```powershell
npm run dev
```
Avvia contemporaneamente:
- Backend Python FastAPI + Socket.IO su `0.0.0.0:3001` (con `--reload`)
- Frontend Vite su `0.0.0.0:5173` (con proxy verso `:3001`)

## Build e Avvio in Produzione (Porta singola `3001` o `80`)

```powershell
npm run build
npm start
```
In modalità produzione, il server Python serve direttamente i file statici compilati di `client/dist` su `http://<IP-LOCALE>:3001`.
Per usare URL senza porta (`http://<IP-LOCALE>`):

```powershell
$env:PORT=80; npm start
```

## Test Automatizzati

```powershell
npm test
```
Esegue tutta la suite `pytest` in `server/tests` (algoritmi Elo MoV, Swiss backtracking, tiebreaker MTG, timer con overtime e API REST + statici PWA).

## Creazione Eseguibile e Installer Windows (`.exe`)

Per distribuire CC-Events su un PC del club senza dover installare Python o Node.js:

```powershell
npm run build:exe
```

Lo script [build-installer.ps1](packaging/build-installer.ps1):
1. Compila il frontend (`npm run build`).
2. Impacchetta server Python + frontend + icona in `packaging/dist/CC-Events/CC-Events.exe` tramite **PyInstaller**.
3. Se **Inno Setup 6** è installato, genera l'installer completo `packaging/output/CC-Events-Setup.exe` con icona sul Desktop e nel Menu Start.

All'avvio da icona, `CC-Events.exe` apre la finestra terminale con i log LAN in tempo reale, lancia automaticamente la Dashboard nel browser e salva il database in `%APPDATA%\CC-Events\club.db` (così aggiornamenti o reinstallazioni non cancellano giocatori, Elo o tornei).

## Connessione Tablet, Telefoni e Proiettori in Rete Locale

1. All'avvio, il terminale stampa automaticamente tutti gli indirizzi LAN rilevati (con nome scheda di rete), l'indirizzo mDNS `.local` e in tempo reale i dispositivi connessi.
2. Apri la Console sul PC server (`http://localhost:3001` o `:5173` in dev) per vedere la dashboard di rete con i **QR Code offline** pronti da inquadrare. I dispositivi collegati da altri IP accedono invece direttamente alle sole tab **Warhammer** e **Magic 1v1**.
3. Indirizzi principali:
   - **Console TO (Tablet):** `http://<IP-LOCALE>:3001` (oppure `http://<nome-pc>.local:3001`)
   - **Giocatori Warhammer (Telefono al tavolo):** `http://<IP-LOCALE>:3001/play` (o `/play/table/<N>`)
   - **Proiettore / TV Warhammer:** `http://<IP-LOCALE>:3001/live/warhammer`
   - **Proiettore / TV Magic:** `http://<IP-LOCALE>:3001/live/magic`
   - **Schermo unico combinato / Hub:** `http://<IP-LOCALE>:3001/live/split` oppure `/live`
4. Se Windows Defender Firewall chiede conferma alla prima esecuzione di Python, consenti l'accesso sulle **reti private**.

## Installazione come App (PWA) su Tablet

Per un indirizzo stabile sui tablet in sala, usa preferibilmente la modalità produzione (`npm run build` seguito da `npm start`), accessibile su `http://<IP-LOCALE>:3001` (o senza `:3001` avviando con `PORT=80`).

- **iPad / iPhone (Safari):**
  1. Apri `http://<IP-LOCALE>:3001` in Safari.
  2. Tocca **Condividi → Aggiungi alla schermata Home**.
  3. L'app si aprirà a schermo intero senza barra del browser, con l'icona del club.

- **Tablet Android / Edge (su LAN HTTP):**
  Su Android l'installazione PWA completa con Service Worker richiede normalmente HTTPS; su rete locale offline è possibile abilitare l'origine LAN del server una sola volta per dispositivo:
  1. Apri `chrome://flags/#unsafely-treat-insecure-origin-as-secure` (o `edge://flags/...`).
  2. Inserisci `http://<IP-LOCALE>:3001` (o `http://<nome-pc>.local:3001`) nel campo di testo e imposta su **Enabled**.
  3. Riavvia il browser (**Relaunch**), riapri l'indirizzo e tocca **Installa App** nella barra in alto (o dal menu `⋮ → Installa app`).
