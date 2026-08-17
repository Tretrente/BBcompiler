'use strict';

const path = require('path');
const os = require('os');
const express = require('express');
const multer = require('multer');

const { extractFromImage } = require('./ocr');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0'; // accessibile dagli altri device sulla rete locale

// Body JSON per /api/guests
app.use(express.json());

// Frontend statico (public/index.html servito su GET /)
app.use(express.static(path.join(__dirname, 'public')));

// Upload in memoria: il documento resta un Buffer, non viene MAI scritto su disco.
// Il frontend ridimensiona già la foto prima di inviarla: questo limite è solo
// una rete di sicurezza per i browser dove il ridimensionamento non è possibile.
const MAX_UPLOAD_MB = 30;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

/**
 * Esegue il middleware multer intercettandone gli errori: senza questo wrapper
 * un file troppo grande arriva all'error handler di Express, che risponde con
 * una pagina HTML 500 e il frontend può solo mostrare un errore generico.
 */
function uploadDocument(req, res, next) {
  upload.single('document')(req, res, (err) => {
    if (!err) return next();

    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `Immagine troppo grande (limite ${MAX_UPLOAD_MB} MB). Riprova con una foto a risoluzione più bassa.`,
      });
    }
    console.error('Errore durante l\'upload:', err);
    return res.status(400).json({ error: 'Errore durante il caricamento dell\'immagine.' });
  });
}

// Lingue OCR selezionabili dal frontend. L'inglese è sempre in coppia perché
// i documenti d'identità europei sono quasi tutti bilingui.
const OCR_LANGS = {
  it: 'ita+eng',
  ro: 'ron+eng',
  en: 'eng',
  fr: 'fra+eng',
  de: 'deu+eng',
  es: 'spa+eng',
};

// "Database" temporaneo in memoria.
const guests = [];
let nextId = 1;

/**
 * Riconosce il formato dell'immagine dai primi byte, senza fidarsi del nome
 * file o del Content-Type dichiarato dal browser.
 *
 * Serve a fermare PRIMA dell'OCR i formati che Tesseract non sa decodificare:
 * senza questo controllo l'utente riceve un errore generico e non capisce che
 * il problema è il formato della foto.
 */
function formatoImmagine(buffer) {
  if (!buffer || buffer.length < 12) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'bmp';
  if (buffer.slice(0, 3).toString('latin1') === 'GIF') return 'gif';
  if (buffer.slice(0, 4).toString('latin1') === 'RIFF' && buffer.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';

  const tiff = buffer.slice(0, 4);
  if (tiff.equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || tiff.equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a]))) return 'tiff';

  // HEIC/HEIF: formato predefinito delle foto iPhone. Riconoscerlo a parte
  // permette di dare un consiglio utile invece di un "formato non valido".
  if (buffer.slice(4, 8).toString('latin1') === 'ftyp') {
    const brand = buffer.slice(8, 12).toString('latin1');
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heic';
    return 'video-o-altro';
  }

  return null;
}

/**
 * POST /api/extract
 * Riceve l'immagine del documento (campo "document"), esegue l'OCR locale
 * con Tesseract e restituisce i campi estratti + il testo grezzo.
 */
app.post('/api/extract', uploadDocument, async (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: 'Nessuna immagine ricevuta (campo "document").' });
  }

  const formato = formatoImmagine(req.file.buffer);
  if (!formato) {
    return res.status(415).json({
      error: 'Il file ricevuto non è un\'immagine riconoscibile. Riprova scattando una nuova foto.',
    });
  }
  if (formato === 'heic' || formato === 'video-o-altro') {
    return res.status(415).json({
      error: 'Formato foto non supportato (HEIC). Sull\'iPhone vai in ' +
        'Impostazioni › Fotocamera › Formati e scegli "Massima compatibilità", ' +
        'oppure riscatta la foto dalla pagina invece di caricarla dalla galleria.',
    });
  }

  // Lingua: normalmente 'auto', e allora la si ricava dal paese scritto nella
  // MRZ. Resta possibile forzarla a mano, utile se la MRZ non è leggibile.
  // Whitelist: il valore finisce in Tesseract, che lo usa per scaricare i dati
  // lingua, quindi non può arrivare grezzo dal client.
  const scelta = (req.body && req.body.lang) || 'auto';
  const lang = scelta === 'auto' ? undefined : (OCR_LANGS[scelta] || OCR_LANGS.it);

  try {
    const risultato = await extractFromImage(req.file.buffer, lang);
    return res.json(risultato);
  } catch (err) {
    console.error('Errore durante l\'OCR:', err);
    return res.status(500).json({ error: 'Errore durante l\'elaborazione OCR del documento.' });
  }
});

/**
 * POST /api/guests
 * Salva un ospite (dati eventualmente corretti a mano dal gestore) nell'array
 * in memoria.
 */
app.post('/api/guests', (req, res) => {
  const {
    nome, cognome, dataNascita, luogoNascita, numeroDocumento,
    sesso, cittadinanza, tipoDocumento,
  } = req.body || {};

  if (!nome && !cognome && !numeroDocumento) {
    return res.status(400).json({
      error: 'Dati insufficienti: indicare almeno nome/cognome o numero documento.',
    });
  }

  const guest = {
    id: nextId++,
    nome: (nome || '').trim(),
    cognome: (cognome || '').trim(),
    dataNascita: (dataNascita || '').trim(),
    luogoNascita: (luogoNascita || '').trim(),
    numeroDocumento: (numeroDocumento || '').trim(),
    // Dati richiesti da Alloggiati Web, ricavati dalla MRZ.
    sesso: (sesso || '').trim().toUpperCase(),
    cittadinanza: (cittadinanza || '').trim(),
    tipoDocumento: (tipoDocumento || '').trim(),
    createdAt: new Date().toISOString(),
  };

  guests.push(guest);
  console.log(`Ospite salvato: #${guest.id} ${guest.cognome} ${guest.nome}`);
  return res.status(201).json(guest);
});

/**
 * GET /api/guests
 * Restituisce la lista degli ospiti salvati (consumata anche dal futuro
 * plugin Chrome).
 */
app.get('/api/guests', (req, res) => {
  res.json(guests);
});

/**
 * GET /api/indirizzi
 * Indirizzi a cui il programma risponde. Usata dalla pagina dei portali per
 * mostrare quello da digitare sul telefono senza doverlo cercare in console.
 */
app.get('/api/indirizzi', (req, res) => {
  res.json({ porta: PORT, locali: indirizziLocali() });
});

// Rete di sicurezza. Normalmente lasciar morire il processo su un'eccezione non
// gestita è la scelta giusta, ma qui il server sta in piedi su un PC di casa e
// nessuno lo riavvia: se cade mentre il gestore registra un ospite, il telefono
// mostra solo "Failed to fetch" e la registrazione si interrompe. Meglio
// registrare l'errore, restare in ascolto e far riprovare l'ospite.
process.on('uncaughtException', (err) => {
  console.error('ECCEZIONE NON GESTITA (il server resta attivo):', err);
});
process.on('unhandledRejection', (err) => {
  console.error('PROMISE RIFIUTATA E NON GESTITA (il server resta attivo):', err);
});

app.listen(PORT, HOST, () => {
  printStartupInstructions(PORT);
});

/**
 * Indirizzi IPv4 della macchina sulla rete locale, esclusi quelli interni.
 *
 * Serve in due punti: il messaggio in console all'avvio e la rotta
 * /api/indirizzi, che permette alla pagina dei portali di mostrare l'indirizzo
 * da digitare sul telefono. L'IP cambia da rete a rete, e cercarlo nella
 * finestra del server — che all'avvio automatico e' ridotta a icona — sarebbe
 * scomodo.
 */
function indirizziLocali() {
  const nets = os.networkInterfaces();
  const indirizzi = [];
  for (const nome of Object.keys(nets)) {
    for (const net of nets[nome] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      // Si scartano gli indirizzi interni (127.0.0.1) e quelli auto-assegnati
      // 169.254.x.x, che appartengono a interfacce non connesse.
      if (isIPv4 && !net.internal && !net.address.startsWith('169.254.')) {
        indirizzi.push(net.address);
      }
    }
  }
  return indirizzi;
}

/**
 * Stampa in console gli indirizzi IP locali della macchina, così l'utente
 * sa cosa digitare sul telefono (stessa rete Wi-Fi).
 */
function printStartupInstructions(port) {
  const localIps = indirizziLocali();

  const line = '='.repeat(60);
  console.log('\n' + line);
  console.log('  🏨  B&B Guest Registration PoC — server avviato');
  console.log(line);
  console.log(`  Sul PC:            http://localhost:${port}`);
  if (localIps.length > 0) {
    console.log('\n  Dallo SMARTPHONE (stessa rete Wi-Fi), apri uno di questi:');
    for (const ip of localIps) {
      console.log(`     👉  http://${ip}:${port}`);
    }
  } else {
    console.log('\n  Nessun IP locale rilevato automaticamente.');
    console.log('  Trova l\'IP del PC e usa http://<IP>:' + port);
    console.log('     • Windows:  ipconfig   (cerca "Indirizzo IPv4")');
    console.log('     • macOS:     ipconfig getifaddr en0');
    console.log('     • Linux:     hostname -I');
  }
  console.log('\n  Nota: al PRIMO utilizzo Tesseract scarica i dati lingua');
  console.log('  (ita+eng). Dopodiché funziona offline.');
  console.log(line + '\n');
}
