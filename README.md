# B&B Guest Registration — PoC

Proof of Concept **totalmente locale e gratuita** per registrare gli ospiti di un B&B
partendo dalla foto di un documento d'identità.

- 📷 Il gestore scatta la foto del documento **dallo smartphone**
- 🔍 L'OCR gira **in locale** con [`tesseract.js`](https://github.com/naptha/tesseract.js) — nessuna API a pagamento (OpenAI/Claude), nessun costo, funziona offline
- ✏️ I dati estratti sono **correggibili a mano** prima del salvataggio
- 🔒 Il documento è tenuto **solo in memoria** (multer `memoryStorage`), **mai salvato su disco**

## Requisiti

- Node.js 18+ (consigliato 20+)

## Pannello (senza terminale)

Doppio clic su **`Pannello.cmd`**, oppure sul collegamento *Registrazione Ospiti
B&B* sul desktop. È una finestra a tutto schermo con quattro riquadri grandi,
pensata per essere usata **col dito sul touch screen** del portatile:

| Riquadro | Cosa apre |
|---|---|
| 📷 Registra ospite | La pagina di registrazione (foto documento, MRZ) |
| 🛡️ Alloggiati Web | Portale della Polizia di Stato |
| 🗺️ APT Basilicata | SIST, flussi turistici regionali |
| 💳 Fatture | Fatturazione elettronica Aruba |

In alto una riga sola: se il programma è **pronto** e l'indirizzo da digitare sul
telefono. Nient'altro — chi lo usa non deve gestire il server.

Il pannello **avvia il server da solo** all'apertura e lo tiene nascosto.
Chiudendo la finestra il server **resta acceso**, perché serve al telefono; per
spegnerlo c'è `Ferma.cmd`.

### Perché WPF e non altro

WPF fa parte di Windows, quindi **non c'è niente da installare** e l'impronta
resta modesta (pannello ~130 MB, server ~55 MB). Un guscio tipo Electron
porterebbe centinaia di MB per mostrare quattro riquadri.

Le icone vengono dal font **Segoe MDL2 Assets** di Windows: sono monocromatiche
e si rendono sempre. Le emoji a colori, provate in una versione precedente,
comparivano come rettangoli vuoti.

### Avvio automatico all'accensione

Doppio clic su **`Avvio automatico.cmd`**: lo stesso file attiva e disattiva. Usa
la cartella *Esecuzione automatica* dell'utente, quindi non serve essere
amministratore e si annulla cancellando un file:

```
%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
```

### Solo il server, con la console visibile

`Avvia.cmd` avvia il server in una finestra di console, senza pannello e senza
aprire niente nel browser. Utile per vedere i messaggi in tempo reale.

La finestra nera che resta aperta mostra gli indirizzi da usare dal telefono:
**chiuderla ferma il programma**. In alternativa c'è **`Ferma.cmd`**, utile se la
finestra è finita fra le altre.

## Avvio da terminale

```bash
npm install
npm start
```

All'avvio la console stampa gli indirizzi a cui collegarsi, ad esempio:

```
  Sul PC:            http://localhost:3000
  Dallo SMARTPHONE (stessa rete Wi-Fi), apri uno di questi:
     👉  http://192.168.1.42:3000
```

> Il server è in ascolto su `0.0.0.0:3000`, quindi è raggiungibile da qualsiasi
> device sulla **stessa rete Wi-Fi** usando l'IP locale del PC.

### Trovare manualmente l'IP locale del PC

- **Windows:** `ipconfig` → voce *Indirizzo IPv4*
- **macOS:** `ipconfig getifaddr en0`
- **Linux:** `hostname -I`

Poi apri dal telefono `http://<IP>:3000`.

## Come si usa

1. Apri la pagina dal telefono e tocca **"Scatta foto o carica documento"**
   (si apre direttamente la fotocamera posteriore).
2. Attendi l'analisi OCR: comparirà una scheda con i campi **Nome, Cognome,
   Sesso, Data di nascita, Luogo di nascita, Cittadinanza, Tipo e Numero
   documento**. Sesso, cittadinanza e tipo documento arrivano dalla MRZ e
   servono per la compilazione di Alloggiati Web.
3. Correggi eventuali errori dell'OCR e tocca **"Conferma e Salva"**.
4. L'ospite viene salvato nella lista in memoria.

## API

| Metodo | Rotta            | Descrizione |
|--------|------------------|-------------|
| `GET`  | `/`              | Pagina web mobile-first |
| `POST` | `/api/extract`   | Riceve l'immagine (campo `document`), esegue OCR e restituisce `{ rawText, fields }` |
| `POST` | `/api/guests`    | Salva l'ospite (JSON) in memoria |
| `GET`  | `/api/guests`    | Restituisce la lista degli ospiti (usata dall'estensione Chrome) |
| `GET`  | `/api/indirizzi` | Porta e indirizzi IP locali, mostrati dal pannello |

Esempio:

```bash
curl http://localhost:3000/api/guests
```

## Estensione Chrome — compilazione dei portali

Compila le schedine di **Alloggiati Web** e delle piattaforme **APT** con i dati
di un ospite già registrato, senza ricopiarli a mano.

### Installazione

1. Apri Chrome su `chrome://extensions`
2. Attiva **Modalità sviluppatore** (in alto a destra)
3. **Carica estensione non pacchettizzata** → scegli la cartella `estensione-chrome`

L'estensione legge la lista da `http://localhost:3000`, quindi va installata sul
**PC dove gira il programma**. Se il programma è su un altro computer, imposta
l'indirizzo nelle opzioni dell'estensione.

### Uso

1. Apri il portale e accedi
2. Vai alla pagina di inserimento dati
3. Clicca l'icona dell'estensione e scegli l'ospite dalla lista
4. **Controlla i campi compilati e invia tu il modulo**

L'estensione non invia mai nulla: compila i campi e si ferma.

### Se un campo non viene compilato

I campi vengono riconosciuti dalle etichette, e su un portale mai visto qualcuno
può sfuggire. In quel caso, dalla finestra dell'estensione:

1. **Abbina campi** → scegli il dato (es. "Numero documento")
2. **Indica il campo nella pagina** → tocca il campo giusto del portale

L'abbinamento resta memorizzato per quel sito e vale per tutti gli ospiti
successivi.

## Note

- Al **primo** `/api/extract` Tesseract scarica i dati lingua `ita`+`eng`
  (pochi MB). Dopodiché restano in cache locale e l'OCR funziona offline.
- Lo store ospiti è un **array in memoria**: i dati si azzerano al riavvio del
  server (è una PoC). Per la produzione andrà sostituito con un DB.
- L'estensione Tailwind è caricata via CDN solo per lo stile della pagina.

## Struttura

```
.
├── Pannello.cmd           # Apre il pannello (finestra Windows)
├── Pannello.ps1           # Il pannello: WPF touch, avvia il server e i portali
├── Avvia.cmd              # Solo server, con console visibile
├── Ferma.cmd              # Arresto del server
├── Avvio automatico.cmd   # Attiva/disattiva l'avvio all'accensione
├── package.json
├── server.js              # Express: rotte API + avvio su 0.0.0.0
├── ocr.js                 # Tesseract + parsing tollerante dei campi
├── mrz.js                 # Lettura MRZ (ICAO 9303) con cifre di controllo
├── paesi.js               # Codici ISO della MRZ → nomi paese in italiano
├── public/
│   └── index.html         # Registrazione ospiti, mobile-first (Tailwind CDN)
└── estensione-chrome/     # Estensione per compilare i portali
    ├── manifest.json
    ├── campi.js           # Vocabolario dei campi nei portali italiani
    ├── contenuto.js       # Riconoscimento e compilazione nella pagina
    ├── popup.html/.js     # Lista ospiti e scelta
    └── opzioni.html/.js   # Indirizzo del server
```
