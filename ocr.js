'use strict';

const Tesseract = require('tesseract.js');

const { parseMrz, parseMrzTutte } = require('./mrz');
const { nomePaese } = require('./paesi');

// Quanti documenti cercare nella stessa foto: il caso reale è la coppia che si
// presenta al check-in con le due carte affiancate.
const MAX_DOCUMENTI = 2;

// Alfabeto della MRZ: limitare i caratteri ammessi elimina in partenza gran
// parte degli errori di lettura (niente più 'à' o '§' dove può esserci solo
// una lettera maiuscola, una cifra o un riempitivo).
const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';

// Lingua di partenza: il gestore è in Italia, quindi i documenti italiani sono
// il caso più frequente e conviene che siano quelli a non pagare passate extra.
const LINGUA_BASE = 'ita+eng';

// Stato di emissione del documento (codice ISO a 3 lettere presente nella MRZ)
// e lingua Tesseract corrispondente. L'inglese resta sempre in coppia perché i
// documenti d'identità europei sono quasi tutti bilingui.
const LINGUA_PER_PAESE = {
  ITA: 'ita+eng',
  ROU: 'ron+eng', MDA: 'ron+eng',
  FRA: 'fra+eng', BEL: 'fra+eng', LUX: 'fra+eng',
  DEU: 'deu+eng', AUT: 'deu+eng', CHE: 'deu+eng',
  ESP: 'spa+eng',
  PRT: 'por+eng', BRA: 'por+eng',
  NLD: 'nld+eng',
  POL: 'pol+eng',
  HUN: 'hun+eng',
  CZE: 'ces+eng', SVK: 'slk+eng',
  HRV: 'hrv+eng', SVN: 'slv+eng',
  BGR: 'bul+eng',
  UKR: 'ukr+eng',
  GRC: 'ell+eng',
  ALB: 'sqi+eng',
  TUR: 'tur+eng',
  GBR: 'eng', IRL: 'eng', USA: 'eng', CAN: 'eng', AUS: 'eng',
};

// I worker Tesseract sono costosi da avviare (caricano i dati lingua): senza
// cache ogni foto pagherebbe quel costo da capo. Si tiene la promessa, non il
// worker, così due richieste in parallelo non ne creano due.
const workers = new Map();

function getWorker(chiave, lang, parametri) {
  if (!workers.has(chiave)) {
    workers.set(chiave, (async () => {
      // L'errorHandler è OBBLIGATORIO, non un extra: senza, quando Tesseract
      // non riesce a leggere un'immagine, oltre a rifiutare la promise rilancia
      // l'errore dentro il gestore eventi del worker. Lì nessun try/catch può
      // intercettarlo, diventa un'eccezione non gestita e Node TERMINA IL
      // PROCESSO — il server muore e il telefono vede "Failed to fetch".
      const worker = await Tesseract.createWorker(lang, undefined, {
        errorHandler: (err) => {
          console.error(`Tesseract (${chiave}) ha segnalato un errore:`, err);
        },
      });
      if (parametri) await worker.setParameters(parametri);
      return worker;
    })());
  }
  return workers.get(chiave);
}

async function riconosci(buffer, chiave, lang, parametri, opzioni) {
  const worker = await getWorker(chiave, lang, parametri);
  const { data } = await worker.recognize(buffer, opzioni || {});
  return (data && data.text) || '';
}

// 'rotateAuto' raddrizza l'inclinazione di pochi gradi tipica di una foto a
// mano libera. NON serve per gli orientamenti a 90°: quella rotazione è affidata
// al client, perché Leptonica ruota dentro il riquadro originale e a 90°
// ritaglierebbe via metà immagine.
const RADDRIZZA = { rotateAuto: true };

// Parole che compaiono sui documenti d'identità, in tutte le lingue gestite.
// Servono a capire se una lettura ha senso: su un'immagine orientata male
// l'OCR produce caratteri a caso e non ne trova nessuna.
const PAROLE_DOCUMENTO = [
  'COGNOME', 'SURNAME', 'NUME', 'PRENUME', 'NOME', 'NAME', 'NASCITA', 'NASTERE',
  'BIRTH', 'NAISSANCE', 'IDENTITA', 'IDENTITY', 'IDENTITATE', 'CARTA', 'CARD',
  'CARTE', 'REPUBBLICA', 'ROMANIA', 'ITALIANA', 'SCADENZA', 'EXPIRY', 'SESSO',
  'SEX', 'CITTADINANZA', 'NATIONALITY', 'CETATENIE', 'LUOGO', 'PLACE', 'SERIA', 'CNP',
];

/**
 * Quanto "ha senso" una lettura. Una MRZ che supera le cifre di controllo è la
 * prova definitiva; in mancanza si contano le parole tipiche di un documento.
 */
function qualitaLettura(rawText, mrz) {
  if (mrz && mrz.controlli.composito) return 100;

  let punti = 0;
  if (mrz) {
    punti += 20;
    for (const valido of Object.values(mrz.controlli)) if (valido) punti += 10;
  }

  const testo = fold(rawText).toUpperCase();
  for (const parola of PAROLE_DOCUMENTO) {
    if (testo.includes(parola)) punti += 4;
  }
  return punti;
}

// Sopra questo punteggio la lettura è considerata riuscita e il client smette
// di provare altri orientamenti.
const QUALITA_SUFFICIENTE = 20;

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
async function extractFromImage(buffer, lang) {
  // Senza lingua indicata si va in automatico: si legge il documento con la
  // lingua di base, si ricava il paese dalla MRZ e, se serve, si rilegge il
  // fronte nella lingua giusta.
  const automatico = !lang;
  const linguaIniziale = lang || LINGUA_BASE;

  let rawText = await riconosci(buffer, 'normale:' + linguaIniziale, linguaIniziale, null, RADDRIZZA);
  let documenti = parseMrzTutte(rawText, MAX_DOCUMENTI);
  let mrz = documenti[0] || null;

  // Se la MRZ non è stata trovata, o è stata letta male, si ritenta con un
  // riconoscimento dedicato: solo l'alfabeto MRZ e la pagina trattata come un
  // blocco unico di testo. Costa una seconda passata, quindi si fa solo quando
  // la prima non ha già dato una lettura verificata.
  if ((!mrz || !mrz.controlli.composito) && sembraEsserciMrz(rawText)) {
    const rawMrz = await riconosci(buffer, 'mrz', 'eng', {
      tessedit_char_whitelist: MRZ_WHITELIST,
      tessedit_pageseg_mode: '6',
    }, RADDRIZZA);
    const dedicati = parseMrzTutte(rawMrz, MAX_DOCUMENTI);
    // Si preferisce la passata dedicata se trova più documenti o una lettura
    // verificata dove prima non c'era.
    if (dedicati.length > documenti.length || (dedicati[0] && (!mrz || dedicati[0].controlli.composito))) {
      documenti = dedicati;
      mrz = documenti[0] || mrz;
    }
  }

  const paese = mrz ? (mrz.campi.statoEmissione || mrz.campi.cittadinanza) : '';
  let linguaUsata = linguaIniziale;

  // La MRZ non dipende dalla lingua (è solo A-Z, cifre e riempitivi), quindi a
  // questo punto il paese lo conosciamo già. La lingua serve solo per il FRONTE
  // stampato — in pratica per il luogo di nascita, che nella MRZ non c'è.
  if (automatico && paese && LINGUA_PER_PAESE[paese] && LINGUA_PER_PAESE[paese] !== linguaIniziale) {
    const linguaPaese = LINGUA_PER_PAESE[paese];
    try {
      rawText = await riconosci(buffer, 'normale:' + linguaPaese, linguaPaese, null, RADDRIZZA);
      linguaUsata = linguaPaese;
    } catch (err) {
      // Dati lingua non scaricabili (es. macchina offline): si tiene la prima
      // lettura, che è comunque utilizzabile.
      console.warn(`Lingua ${linguaPaese} non disponibile, si prosegue con ${linguaIniziale}:`, err.message);
    }
  }

  const qualita = qualitaLettura(rawText, mrz);
  return {
    rawText,
    persone: costruisciPersone(rawText, documenti),
    // 'qualita' dice al client se vale la pena riprovare con la foto ruotata:
    // il server vede una sola immagine per volta e non sa come sia orientata.
    qualita,
    sufficiente: qualita >= QUALITA_SUFFICIENTE,
    lettura: { paese, linguaUsata, automatico },
  };
}

/**
 * La seconda passata OCR costa quanto la prima, e su una macchina lenta si
 * sente. Ha senso solo se nel testo c'è traccia di una MRZ: se il gestore ha
 * fotografato il fronte del documento non serve a nulla.
 *
 * Il criterio è volutamente generoso — riempitivi consecutivi oppure una riga
 * lunga di soli caratteri MRZ — perché il costo di una passata inutile è molto
 * minore di quello di una MRZ non letta.
 */
function sembraEsserciMrz(rawText) {
  // Tre riempitivi di fila sono la firma inconfondibile di una MRZ: nel testo
  // normale non capitano, e nemmeno nel rumore prodotto dall'OCR su
  // un'immagine girata.
  if (/<{3,}/.test(rawText)) return true;

  // In alternativa due o più righe lunghe fatte solo di caratteri MRZ. Il
  // criterio è volutamente stretto: prima bastava UNA riga di 15 caratteri, e
  // così la passata extra partiva anche su letture illeggibili, dove non poteva
  // servire a nulla — solo secondi buttati su una macchina lenta.
  const righeMrz = String(rawText)
    .split(/\r?\n/)
    .filter((riga) => /^[A-Z0-9<]{20,}$/.test(riga.replace(/\s+/g, '')));

  return righeMrz.length >= 2;
}

const CAMPI_VUOTI = {
  nome: '', cognome: '', dataNascita: '', luogoNascita: '',
  numeroDocumento: '', sesso: '', cittadinanza: '', tipoDocumento: '',
};

/**
 * Compone l'elenco delle persone trovate nella foto.
 *
 * Con UN solo documento si combina la MRZ con quanto letto dal fronte, così il
 * luogo di nascita (che nella MRZ non esiste) viene comunque compilato.
 *
 * Con DUE documenti il testo del fronte non è più attribuibile: non c'è modo di
 * sapere quale luogo di nascita appartisca a chi, quindi si usano solo i dati
 * della MRZ e il luogo resta da inserire a mano. Meglio un campo vuoto che un
 * dato assegnato alla persona sbagliata.
 */
function costruisciPersone(rawText, documenti) {
  if (documenti.length <= 1) {
    const mrz = documenti[0] || null;
    return [{
      fields: unisciConMrz(parseFields(rawText), mrz),
      mrz: riepilogoMrz(mrz),
    }];
  }

  return documenti.map((documento) => ({
    fields: unisciConMrz({ ...CAMPI_VUOTI }, documento),
    mrz: { ...riepilogoMrz(documento), luogoDaCompilare: true },
  }));
}

/**
 * Sovrascrive i campi letti dal fronte con quelli della MRZ, ma SOLO dove la
 * cifra di controllo conferma la lettura. Un campo MRZ non verificato non vale
 * più di uno letto dal fronte, quindi non lo sostituisce.
 *
 * Il luogo di nascita non è nella MRZ: quello resta sempre dal fronte.
 */
function unisciConMrz(fields, mrz) {
  if (!mrz) return fields;

  const uniti = { ...fields };

  if (mrz.controlli.dataNascita) uniti.dataNascita = mrz.campi.dataNascita;
  if (mrz.controlli.numeroDocumento) uniti.numeroDocumento = mrz.campi.numeroDocumento;

  // ATTENZIONE: lo standard NON prevede cifre di controllo su nomi, sesso e
  // cittadinanza — nel TD1 il controllo composito copre le righe 1 e 2 ma
  // saltando proprio la posizione del sesso e quelle della cittadinanza, e la
  // riga dei nomi non è coperta affatto. Il composito valido quindi non
  // "verifica" questi campi: dice che la MRZ è stata letta pulita, il che li
  // rende molto più affidabili del fronte. Restano da ricontrollare a occhio.
  if (mrz.controlli.composito) {
    if (mrz.campi.cognome) uniti.cognome = mrz.campi.cognome;
    if (mrz.campi.nome) uniti.nome = mrz.campi.nome;
    if (mrz.campi.sesso) uniti.sesso = mrz.campi.sesso;
    if (mrz.campi.cittadinanza) uniti.cittadinanza = nomePaese(mrz.campi.cittadinanza);
    if (mrz.campi.tipoDocumento) uniti.tipoDocumento = mrz.campi.tipoDocumento;
  }

  return uniti;
}

/**
 * Riepilogo per il frontend: serve a dire al gestore QUALI campi sono
 * verificati e quali vanno ricontrollati a mano.
 */
function riepilogoMrz(mrz) {
  if (!mrz) return { trovata: false };
  return {
    trovata: true,
    formato: mrz.formato,
    verificata: mrz.controlli.composito,
    controlli: mrz.controlli,
    corretti: mrz.corretti,
    cittadinanza: mrz.campi.cittadinanza,
    sesso: mrz.campi.sesso,
    dataScadenza: mrz.campi.dataScadenza,
  };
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
    fields.dataNascita = formatDate(dateMatch);
  }

  // --- Cognome / Nome tramite label ---
  // I documenti sono spesso multilingue, quindi ogni campo elenca le sue
  // etichette in più lingue ed esclude quelle del campo "gemello": sulla carta
  // rumena "Nume/Nom/Last name" e "Prenume/Prénom/First name" si somigliano
  // troppo per essere distinte dalla sola label.
  const COGNOME_LABELS = ['cognome', 'surname', 'last name', 'family name', 'nume de familie', 'nume', 'nom'];
  const NOME_LABELS = ['prenume', 'prenom', 'given names', 'given name', 'first name', 'nome', 'name'];
  // Nelle esclusioni vanno SOLO le etichette inequivocabili dell'altro campo:
  // "Nume/Nom/Last name" contiene "name", ma è la riga del cognome, e scartarla
  // per quel motivo farebbe perdere il campo.
  const SOLO_COGNOME = ['cognome', 'surname', 'last name', 'family name', 'nume de familie'];
  const SOLO_NOME = ['prenume', 'prenom', 'given name', 'given names', 'first name'];

  const cognome = findLabeledValue(lines, COGNOME_LABELS, SOLO_NOME);
  if (cognome) fields.cognome = cleanName(cognome);

  const nome = findLabeledValue(lines, NOME_LABELS, SOLO_COGNOME);
  if (nome) fields.nome = cleanName(nome);

  // --- Luogo di nascita tramite label ---
  const luogo = findLabeledValue(lines, [
    'luogo di nascita',
    'luogo e data di nascita',
    'nato a',
    'nata a',
    'place of birth',
    'loc nastere',
    'locul nasterii',
    'lieu de naissance',
  ]);
  let dateFromBirthLine = false;
  if (luogo) {
    // La riga "MILANO (MI) 18/06/2000" contiene anche la data: quella è di
    // sicuro la data di NASCITA, più affidabile della prima data trovata nel
    // testo (che può essere emissione o scadenza del documento).
    const birthDate = luogo.match(dateRegex);
    if (birthDate) {
      fields.dataNascita = formatDate(birthDate);
      dateFromBirthLine = true;
    }
    // Dal luogo togliamo data, sigla provincia tra parentesi e la "il" di
    // "nato a X il DD/MM/YYYY".
    fields.luogoNascita = cleanName(
      luogo
        .replace(dateRegex, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\bil\b/i, '')
        .trim()
    );
  }

  // --- Numero documento ---
  fields.numeroDocumento = findDocumentNumber(lines);

  // --- CNP rumeno: sulla carta d'identità rumena la data di nascita NON è
  // stampata come campo a sé, è codificata nel CNP (S AA MM GG ...). Il CNP
  // batte la data "generica" trovata nel testo (che lì è la validità), ma non
  // quella letta sulla riga del luogo di nascita, altrettanto affidabile. ---
  if (!dateFromBirthLine) {
    const fromCnp = birthDateFromCnp(rawText);
    if (fromCnp) fields.dataNascita = fromCnp;
  }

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
function findLabeledValue(lines, labels, exclude = []) {
  for (let i = 0; i < lines.length; i++) {
    // Le righe che contengono una label "concorrente" vanno saltate del tutto:
    // sui documenti multilingue "Nume/Nom/Last name" contiene "name", che
    // altrimenti verrebbe scambiata per l'etichetta del nome proprio.
    const folded = fold(lines[i]);
    if (exclude.some((lbl) => matchLabel(folded, lbl))) continue;

    for (const label of labels) {
      // Match della label su confine di parola: evita che "nome" agganci
      // "cognome" e viceversa.
      const m = matchLabel(folded, label);
      if (!m) continue;

      const idx = m.index + m[0].length;
      // Testo che segue la label sulla stessa riga. Sui documenti bilingui la
      // riga è "COGNOME/SURNAME": va scartato anche lo slash, altrimenti il
      // valore diventa la traduzione inglese dell'etichetta.
      const after = lines[i].slice(idx).replace(/^[\s:.\-–—\/|\\]+/, '').trim();
      if (after.length >= 2 && !isLabelOnly(after)) {
        return after;
      }

      // Valore su riga a sé: salta le righe fatte di sole etichette (es. la
      // traduzione inglese stampata su riga separata).
      for (let j = i + 1; j < lines.length && j <= i + 3; j++) {
        const candidate = lines[j].trim();
        if (candidate.length >= 2 && !isLabelOnly(candidate)) {
          return candidate;
        }
      }
    }
  }
  return '';
}

// Parole che sui documenti compaiono solo come etichetta. I documenti sono
// spesso multilingue (italiano, inglese, francese, rumeno), quindi l'elenco
// copre tutte le lingue che possiamo incontrare sulla stessa riga.
const LABEL_WORDS = new Set([
  // italiano
  'COGNOME', 'NOME', 'NOMI', 'LUOGO', 'DATA', 'NASCITA', 'NATO', 'NATA',
  'SESSO', 'CITTADINANZA', 'NAZIONALITA', 'STATURA', 'RESIDENZA', 'COMUNE',
  'NUMERO', 'DOCUMENTO', 'CARTA', 'IDENTITA', 'EMISSIONE', 'SCADENZA',
  'VALIDITA', 'REPUBBLICA', 'ITALIANA', 'ITALIA',
  // inglese
  'SURNAME', 'NAME', 'NAMES', 'GIVEN', 'FIRST', 'LAST', 'FAMILY', 'PLACE',
  'DATE', 'BIRTH', 'SEX', 'NATIONALITY', 'HEIGHT', 'RESIDENCE', 'DOCUMENT',
  'CARD', 'IDENTITY', 'ISSUE', 'ISSUING', 'EXPIRY', 'REPUBLIC', 'ITALY',
  // francese
  'PRENOM', 'LIEU', 'NAISSANCE', 'NATIONALITE', 'SEXE', 'ADRESSE', 'CARTE',
  'IDENTITE', 'VALABLE', 'DELIVRE',
  // rumeno
  'NUME', 'PRENUME', 'LOC', 'NASTERE', 'NASTERII', 'CETATENIE', 'DOMICILIU',
  'SERIA', 'EMISA', 'VALABILITATE', 'ROMANIA', 'IDENTITATE', 'CNP',
  // parole di servizio
  'DI', 'DE', 'DU', 'LA', 'E', 'A', 'IL', 'OF', 'AND', 'THE', 'NR', 'NO',
]);

/**
 * True se il testo è composto SOLO da parole d'etichetta: serve a riconoscere
 * "SURNAME" o "PLACE AND DATE OF BIRTH" come intestazioni e non come valori.
 */
function isLabelOnly(text) {
  const words = fold(text)
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return true; // nessuna lettera: non è un valore utile
  return words.every((w) => LABEL_WORDS.has(w));
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sostituisce le lettere accentate con la lettera base MANTENENDO la stessa
 * lunghezza della stringa: così gli indici trovati sul testo normalizzato
 * valgono anche sull'originale, e "NAȘTERE" resta confrontabile con
 * "nastere" senza perdere la posizione dei caratteri.
 */
function fold(str) {
  return Array.from(str)
    .map((ch) => {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      return base.length > 0 ? base[0] : ch;
    })
    .join('');
}

/**
 * Cerca una label (confronto senza accenti e senza distinzione di maiuscole)
 * su confine di parola. Ritorna il match, con .index valido anche sulla riga
 * originale grazie a fold().
 */
function matchLabel(foldedLine, label) {
  const re = new RegExp('\\b' + escapeRegExp(fold(label)) + '\\b', 'i');
  return foldedLine.match(re);
}

/**
 * Normalizza un match di data in DD/MM/YYYY.
 */
function formatDate(match) {
  const [, dd, mm, yy] = match;
  const day = dd.padStart(2, '0');
  const month = mm.padStart(2, '0');
  const year = yy.length === 2 ? '19' + yy : yy; // euristica per anno a 2 cifre
  return `${day}/${month}/${year}`;
}

/**
 * Cerca il numero di documento vicino a una label; in mancanza usa un
 * fallback: un token alfanumerico maiuscolo isolato di almeno 5 caratteri
 * (tipico di carte d'identità / passaporti, es. CA12345AB, AB1234567).
 */
function findDocumentNumber(lines) {
  const labels = ['numero documento', 'documento', 'carta', 'passaporto', 'passport', 'card no', 'n°', 'nr', 'no.'];
  const tokenRegex = /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{5,}\b/;
  // Numero della Carta d'Identità Elettronica: 2 lettere, 5 cifre, 2 lettere
  // (es. CA12345BX). L'OCR ci infila spazi in punti imprevedibili — anche in
  // mezzo alle cifre — quindi li tolleriamo ovunque e li togliamo dal risultato.
  const cieRegex = /\b[A-Z]{2}(?:\s*\d){5}\s*[A-Z]{2}\b/;

  // Carta d'identità rumena: "SERIA XX NR 123456" (2 lettere + 6 cifre).
  // Anche qui l'OCR sparge spazi ovunque, pure dentro "NR" e dentro le cifre.
  const seriaRegex = /\bSERIA\s*([A-Z]{2})\s*(?:N\s*R\.?|NUMAR)?((?:\s*\d){6})\b/;

  // 0) Formati noti, i più affidabili quando ci sono
  for (const line of lines) {
    const upper = fold(line).toUpperCase();

    const seria = upper.match(seriaRegex);
    if (seria) return seria[1] + seria[2].replace(/\s+/g, '');

    const cie = upper.match(cieRegex);
    if (cie) return cie[0].replace(/\s+/g, '');
  }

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
  // Alle etichette note si aggiungono le varianti che l'OCR produce spesso.
  const stop = new Set([...LABEL_WORDS, "IDENTITA'", 'DIDENTITA', 'PASSAPORTO', 'PASSPORT']);
  const tokens = [];
  for (const line of lines) {
    // Solo lettere maiuscole (anche accentate) e spazi, almeno 2 caratteri.
    if (/^[\p{Lu}' ]{2,}$/u.test(line)) {
      for (const word of line.split(/\s+/)) {
        const w = fold(word).replace(/[^\p{Lu}']/gu, '');
        if (w.length >= 2 && !stop.has(w)) {
          tokens.push(capitalize(w));
        }
      }
    }
    if (tokens.length >= 2) break;
  }
  return tokens;
}

/**
 * Estrae la data di nascita dal CNP rumeno (13 cifre): la prima indica secolo
 * e sesso, poi AAMMGG. Es. 2000614... => 14/06/2000.
 */
function birthDateFromCnp(rawText) {
  const secoli = { 1: 1900, 2: 1900, 3: 1800, 4: 1800, 5: 2000, 6: 2000 };
  const re = /\b([1-6])(\d{2})(\d{2})(\d{2})\d{6}\b/g;

  let m;
  while ((m = re.exec(rawText)) !== null) {
    const [, s, yy, mm, dd] = m;
    const month = parseInt(mm, 10);
    const day = parseInt(dd, 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue; // non è un CNP

    const year = secoli[s] + parseInt(yy, 10);
    return `${dd}/${mm}/${year}`;
  }
  return '';
}

function cleanName(value) {
  const cleaned = value
    .replace(/[^\p{L}' \-]/gu, ' ') // via cifre e simboli spuri, lettere accentate salve
    .replace(/\s+/g, ' ')
    .trim();
  return stripNoiseTokens(cleaned);
}

/**
 * I nomi sui documenti sono stampati in MAIUSCOLO. Se accanto al valore l'OCR
 * ha infilato scarti minuscoli presi dalla grafica della carta (es.
 * "rs AILIOAE" invece di "AILIOAE"), quelli si possono scartare senza rischio.
 * Se invece il valore non ha nessun token maiuscolo lungo, si lascia tutto:
 * vuol dire che l'OCR ha reso il nome in minuscolo o in Maiuscoletto.
 */
function stripNoiseTokens(value) {
  const tokens = value.split(' ').filter(Boolean);
  const hasUpperToken = tokens.some((t) => t.length >= 3 && t === t.toUpperCase());
  if (!hasUpperToken) return value;

  const kept = tokens.filter((t) => t === t.toUpperCase());
  return kept.length > 0 ? kept.join(' ') : value;
}

function capitalize(word) {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

module.exports = { extractFromImage, parseFields };
