'use strict';

const Tesseract = require('tesseract.js');

/**
 * Esegue l'OCR su un buffer immagine e prova a estrarre i dati anagrafici
 * di un documento d'identità.
 *
 * Il parsing è volutamente TOLLERANTE: l'OCR grezzo di una foto scattata
 * col telefono contiene spesso errori, righe spurie e caratteri sbagliati.
 * Quando un campo non viene trovato con sufficiente confidenza si ritorna
 * stringa vuota, così il gestore lo corregge a mano dal frontend.
 *
 * @param {Buffer} buffer - immagine del documento (in memoria, mai su disco)
 * @returns {Promise<{rawText: string, fields: object}>}
 */
async function extractFromImage(buffer) {
  // 'ita+eng': documenti italiani, con fallback su termini inglesi
  // (passaporti, carte d'identità in doppia lingua).
  const result = await Tesseract.recognize(buffer, 'ita+eng');
  const rawText = (result && result.data && result.data.text) || '';
  const fields = parseFields(rawText);
  return { rawText, fields };
}

/**
 * Analizza il testo grezzo dell'OCR con regole di stringa e regex.
 * Ritorna SEMPRE un oggetto con tutte le chiavi (stringa vuota se non trovate).
 *
 * @param {string} rawText
 * @returns {{nome: string, cognome: string, dataNascita: string, luogoNascita: string, numeroDocumento: string}}
 */
function parseFields(rawText) {
  const fields = {
    nome: '',
    cognome: '',
    dataNascita: '',
    luogoNascita: '',
    numeroDocumento: '',
  };

  if (!rawText || typeof rawText !== 'string') {
    return fields;
  }

  // Normalizza le righe: rimuove spazi superflui, scarta righe vuote.
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // --- Data di nascita: DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY (anche anno a 2 cifre) ---
  const dateRegex = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/;
  const dateMatch = rawText.match(dateRegex);
  if (dateMatch) {
    const [, dd, mm, yy] = dateMatch;
    const day = dd.padStart(2, '0');
    const month = mm.padStart(2, '0');
    const year = yy.length === 2 ? '19' + yy : yy; // euristica per anno a 2 cifre
    fields.dataNascita = `${day}/${month}/${year}`;
  }

  // --- Cognome / Nome tramite label ---
  const cognome = findLabeledValue(lines, ['cognome', 'surname']);
  if (cognome) fields.cognome = cleanName(cognome);

  const nome = findLabeledValue(lines, ['nome', 'given name', 'given names', 'name']);
  if (nome) fields.nome = cleanName(nome);

  // --- Luogo di nascita tramite label ---
  const luogo = findLabeledValue(lines, [
    'luogo di nascita',
    'luogo e data di nascita',
    'nato a',
    'nata a',
    'place of birth',
  ]);
  if (luogo) {
    // La label "nato a X il DD/MM/YYYY" può contenere anche la data: la tagliamo.
    fields.luogoNascita = cleanName(luogo.replace(dateRegex, '').replace(/\bil\b/i, '').trim());
  }

  // --- Numero documento ---
  fields.numeroDocumento = findDocumentNumber(lines);

  // --- Fallback euristico per nome/cognome se le label non hanno funzionato ---
  if (!fields.cognome || !fields.nome) {
    const upperTokens = extractUppercaseNameTokens(lines);
    if (!fields.cognome && upperTokens[0]) fields.cognome = upperTokens[0];
    if (!fields.nome && upperTokens[1]) fields.nome = upperTokens[1];
  }

  return fields;
}

/**
 * Cerca una riga che inizi (o contenga) una delle label indicate e ne
 * restituisce il valore che segue (dopo ':' o dopo la label stessa).
 * Se il valore è sulla stessa riga della label lo prende da lì, altrimenti
 * prova la riga successiva.
 */
function findLabeledValue(lines, labels) {
  for (let i = 0; i < lines.length; i++) {
    for (const label of labels) {
      // Match della label su confine di parola: evita che "nome" agganci
      // "cognome" e viceversa.
      const re = new RegExp('\\b' + escapeRegExp(label) + '\\b', 'i');
      const m = lines[i].match(re);
      if (m) {
        const idx = m.index + m[0].length;
        // Testo che segue la label sulla stessa riga.
        let after = lines[i].slice(idx).replace(/^[\s:.\-–—]+/, '').trim();
        if (after.length >= 2) {
          return after;
        }
        // Altrimenti prova la riga successiva (label su riga a sé).
        if (lines[i + 1] && lines[i + 1].length >= 2) {
          return lines[i + 1].trim();
        }
      }
    }
  }
  return '';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Cerca il numero di documento vicino a una label; in mancanza usa un
 * fallback: un token alfanumerico maiuscolo isolato di almeno 5 caratteri
 * (tipico di carte d'identità / passaporti, es. CA12345AB, AB1234567).
 */
function findDocumentNumber(lines) {
  const labels = ['numero documento', 'documento', 'carta', 'passaporto', 'passport', 'card no', 'n°', 'nr', 'no.'];
  const tokenRegex = /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{5,}\b/;

  // 1) Vicino a una label
  for (let i = 0; i < lines.length; i++) {
    const lower = lines[i].toLowerCase();
    if (labels.some((lbl) => lower.includes(lbl))) {
      const m = lines[i].toUpperCase().match(tokenRegex);
      if (m) return m[0];
      if (lines[i + 1]) {
        const m2 = lines[i + 1].toUpperCase().match(tokenRegex);
        if (m2) return m2[0];
      }
    }
  }

  // 2) Fallback: primo token alfanumerico "misto" (lettere + cifre) isolato.
  for (const line of lines) {
    const m = line.toUpperCase().match(tokenRegex);
    if (m) return m[0];
  }

  return '';
}

/**
 * Estrae token che sembrano nomi propri: righe fatte di parole tutte
 * maiuscole (l'OCR dei documenti spesso rende nome/cognome in maiuscolo),
 * escludendo parole troppo comuni sui documenti.
 */
function extractUppercaseNameTokens(lines) {
  const stop = new Set([
    'REPUBBLICA', 'ITALIANA', 'CARTA', 'IDENTITA', "IDENTITA'", 'DIDENTITA',
    'COMUNE', 'DOCUMENTO', 'PASSAPORTO', 'PASSPORT', 'NAZIONALITA', 'SESSO',
    'COGNOME', 'NOME', 'SURNAME', 'NAME', 'REPUBLIC', 'CARD',
  ]);
  const tokens = [];
  for (const line of lines) {
    // Solo lettere (anche accentate) e spazi, almeno 2 caratteri.
    if (/^[A-ZÀ-Ü' ]{2,}$/.test(line)) {
      for (const word of line.split(/\s+/)) {
        const w = word.replace(/[^A-ZÀ-Ü']/g, '');
        if (w.length >= 2 && !stop.has(w)) {
          tokens.push(capitalize(w));
        }
      }
    }
    if (tokens.length >= 2) break;
  }
  return tokens;
}

function cleanName(value) {
  return value
    .replace(/[^A-Za-zÀ-ÿ' \-]/g, ' ') // via cifre e simboli spuri
    .replace(/\s+/g, ' ')
    .trim();
}

function capitalize(word) {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

module.exports = { extractFromImage, parseFields };
