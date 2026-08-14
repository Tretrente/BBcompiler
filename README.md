# B&B Guest Registration — PoC

Proof of Concept **totalmente locale e gratuita** per registrare gli ospiti di un B&B
partendo dalla foto di un documento d'identità.

- 📷 Il gestore scatta la foto del documento **dallo smartphone**
- 🔍 L'OCR gira **in locale** con [`tesseract.js`](https://github.com/naptha/tesseract.js) — nessuna API a pagamento (OpenAI/Claude), nessun costo, funziona offline
- ✏️ I dati estratti sono **correggibili a mano** prima del salvataggio
- 🔒 Il documento è tenuto **solo in memoria** (multer `memoryStorage`), **mai salvato su disco**

## Requisiti

- Node.js 18+ (consigliato 20+)

## Installazione ed avvio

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
   Data di nascita, Luogo di nascita, Numero documento**.
3. Correggi eventuali errori dell'OCR e tocca **"Conferma e Salva"**.
4. L'ospite viene salvato nella lista in memoria.

## API

| Metodo | Rotta            | Descrizione |
|--------|------------------|-------------|
| `GET`  | `/`              | Pagina web mobile-first |
| `POST` | `/api/extract`   | Riceve l'immagine (campo `document`), esegue OCR e restituisce `{ rawText, fields }` |
| `POST` | `/api/guests`    | Salva l'ospite (JSON) in memoria |
| `GET`  | `/api/guests`    | Restituisce la lista degli ospiti (usata dal futuro plugin Chrome) |

Esempio:

```bash
curl http://localhost:3000/api/guests
```

## Note

- Al **primo** `/api/extract` Tesseract scarica i dati lingua `ita`+`eng`
  (pochi MB). Dopodiché restano in cache locale e l'OCR funziona offline.
- Lo store ospiti è un **array in memoria**: i dati si azzerano al riavvio del
  server (è una PoC). Per la produzione andrà sostituito con un DB.
- L'estensione Tailwind è caricata via CDN solo per lo stile della pagina.

## Struttura

```
.
├── package.json
├── server.js          # Express: rotte API + avvio su 0.0.0.0
├── ocr.js             # Tesseract + parsing tollerante dei campi
└── public/
    └── index.html     # Frontend mobile-first (Tailwind CDN)
```
