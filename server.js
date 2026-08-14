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
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB, sufficiente per una foto
});

// "Database" temporaneo in memoria.
const guests = [];
let nextId = 1;

/**
 * POST /api/extract
 * Riceve l'immagine del documento (campo "document"), esegue l'OCR locale
 * con Tesseract e restituisce i campi estratti + il testo grezzo.
 */
app.post('/api/extract', upload.single('document'), async (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: 'Nessuna immagine ricevuta (campo "document").' });
  }

  try {
    const { rawText, fields } = await extractFromImage(req.file.buffer);
    return res.json({ rawText, fields });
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
  const { nome, cognome, dataNascita, luogoNascita, numeroDocumento } = req.body || {};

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

app.listen(PORT, HOST, () => {
  printStartupInstructions(PORT);
});

/**
 * Stampa in console gli indirizzi IP locali della macchina, così l'utente
 * sa cosa digitare sul telefono (stessa rete Wi-Fi).
 */
function printStartupInstructions(port) {
  const nets = os.networkInterfaces();
  const localIps = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      // Solo IPv4 non interni (esclude 127.0.0.1)
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) {
        localIps.push(net.address);
      }
    }
  }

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
