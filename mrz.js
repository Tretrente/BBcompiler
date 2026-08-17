'use strict';

/**
 * Lettura della MRZ (Machine Readable Zone) dei documenti d'identità.
 *
 * La MRZ è il blocco di righe fitte con i '<' stampato sui documenti secondo
 * lo standard ICAO 9303. A differenza del fronte stampato è pensata per essere
 * letta da una macchina: font monospaziato, nessuna grafica sopra, posizioni
 * fisse e — soprattutto — CIFRE DI CONTROLLO.
 *
 * Le cifre di controllo cambiano la natura del problema: invece di sperare che
 * l'OCR abbia letto bene, possiamo VERIFICARLO. E quando un campo non torna,
 * spesso si può correggere da soli, perché gli errori tipici dell'OCR sono
 * sempre gli stessi (O/0, I/1, S/5...): si prova la sostituzione e si tiene
 * solo quella che fa quadrare la cifra di controllo.
 *
 * Formati gestiti:
 *  - TD1: carte d'identità, 3 righe da 30 caratteri (CIE italiana, CI rumena)
 *  - TD3: passaporti, 2 righe da 44 caratteri
 */

// Caratteri ammessi dallo standard.
const MRZ_CHARS = /^[A-Z0-9<]+$/;

// Errori di lettura tipici dove ci aspettiamo una CIFRA.
const VERSO_CIFRA = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6', T: '7', A: '4' };

// Errori di lettura tipici dove ci aspettiamo una LETTERA.
const VERSO_LETTERA = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B', 6: 'G', 4: 'A' };

/**
 * Valore di un carattere per il calcolo della cifra di controllo:
 * cifre = se stesse, A=10 ... Z=35, riempitivo '<' = 0.
 */
function valoreCarattere(c) {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  if (c === '<') return 0;
  return -1; // carattere non valido
}

/**
 * Cifra di controllo ICAO 9303: pesi 7-3-1 ciclici, somma modulo 10.
 */
function cifraControllo(testo) {
  const pesi = [7, 3, 1];
  let somma = 0;
  for (let i = 0; i < testo.length; i++) {
    const v = valoreCarattere(testo[i]);
    if (v < 0) return -1;
    somma += v * pesi[i % 3];
  }
  return somma % 10;
}

// Coppie di caratteri che l'OCR confonde, in entrambi i versi. Servono a
// generare i tentativi di correzione quando una cifra di controllo non torna.
const CONFUSIONI = {
  '0': ['O', 'D', 'Q'], O: ['0'], D: ['0'], Q: ['0'],
  '1': ['I', 'L'], I: ['1'], L: ['1'],
  '2': ['Z'], Z: ['2'],
  '5': ['S'], S: ['5'],
  '8': ['B'], B: ['8'],
  '6': ['G'], G: ['6'],
  '7': ['T'], T: ['7'],
  '4': ['A'], A: ['4'],
};

/**
 * Verifica un campo contro la sua cifra di controllo. Se non torna, prova a
 * correggere gli errori tipici dell'OCR e ritenta: la cifra di controllo fa da
 * giudice, quindi una correzione accettata è una correzione verificata, non
 * un'ipotesi.
 *
 * @returns {{valore: string, valido: boolean, corretto: boolean}}
 */
function verificaCampo(valore, cifraAttesa, tipo) {
  const attesa = parseInt(cifraAttesa, 10);
  if (Number.isNaN(attesa)) return { valore, valido: false, corretto: false };

  if (cifraControllo(valore) === attesa) {
    return { valore, valido: true, corretto: false };
  }

  // 1) Campo tutto numerico (le date): si può convertire in blocco.
  if (tipo === 'cifre') {
    const candidato = valore.split('').map((c) => VERSO_CIFRA[c] || c).join('');
    if (candidato !== valore && cifraControllo(candidato) === attesa) {
      return { valore: candidato, valido: true, corretto: true };
    }
  }

  // 2) Campo misto (il numero documento): la conversione in blocco romperebbe
  // le parti giuste, quindi si prova UNA sostituzione per volta e si tiene solo
  // quella che fa quadrare il conto.
  for (let i = 0; i < valore.length; i++) {
    for (const alternativa of CONFUSIONI[valore[i]] || []) {
      const candidato = valore.slice(0, i) + alternativa + valore.slice(i + 1);
      if (cifraControllo(candidato) === attesa) {
        return { valore: candidato, valido: true, corretto: true };
      }
    }
  }

  return { valore, valido: false, corretto: false };
}

/**
 * Genera le possibili ricostruzioni di una riga che non ha la lunghezza giusta.
 *
 * È il caso più insidioso: se l'OCR aggiunge o perde UN carattere (tipico:
 * "ID" letto "ITD"), tutti i campi slittano di una posizione e la riga diventa
 * illeggibile pur essendo quasi corretta. Troncarla non serve — bisogna
 * rimettere i caratteri al loro posto.
 */
function variantiRiga(riga, lunghezza) {
  if (riga.length === lunghezza) return [riga];

  const varianti = [];
  if (riga.length > lunghezza) {
    const eccesso = riga.length - lunghezza;
    if (eccesso === 1) {
      // Un carattere di troppo: si prova a toglierlo da ogni posizione.
      for (let i = 0; i < riga.length; i++) {
        varianti.push(riga.slice(0, i) + riga.slice(i + 1));
      }
    } else {
      // Troppi: ci si limita a far scorrere una finestra della lunghezza giusta.
      for (let i = 0; i <= eccesso; i++) varianti.push(riga.slice(i, i + lunghezza));
    }
  } else {
    if (lunghezza - riga.length === 1) {
      for (let i = 0; i <= riga.length; i++) {
        varianti.push(riga.slice(0, i) + '<' + riga.slice(i));
      }
    }
    varianti.push(riga.padEnd(lunghezza, '<'));
  }
  return varianti;
}

/**
 * Sceglie la ricostruzione della riga che soddisfa le sue cifre di controllo.
 * Se nessuna torna si restituisce la prima, così il resto del parsing procede
 * comunque e i controlli segnaleranno il campo come non verificato.
 */
function allineaRiga(riga, lunghezza, verifica) {
  const varianti = variantiRiga(riga, lunghezza);
  for (const variante of varianti) {
    if (verifica(variante)) return variante;
  }
  return varianti[0] || riga.padEnd(lunghezza, '<').slice(0, lunghezza);
}

/**
 * Ripulisce una riga candidata: via gli spazi che l'OCR infila, e i caratteri
 * che non appartengono all'alfabeto MRZ diventano riempitivi.
 */
function normalizzaRiga(riga) {
  return riga
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[«»]/g, '<<')
    .replace(/[‹›〈〉]/g, '<')
    .replace(/[^A-Z0-9<]/g, '<');
}

/**
 * Cerca nel testo OCR le righe che sembrano MRZ. Il criterio è la forma:
 * righe lunghe fatte solo di maiuscole, cifre e riempitivi, con almeno un
 * riempitivo (che sul testo normale non compare mai).
 */
/**
 * Possibili suddivisioni di una riga in segmenti della lunghezza attesa.
 *
 * Con due documenti affiancati nella stessa foto, Tesseract restituisce le due
 * MRZ unite sulla stessa riga: tolti gli spazi si ottiene una riga doppia, che
 * altrimenti verrebbe scartata perché "troppo lunga". Il punto di taglio non è
 * garantito, perché l'OCR può aggiungere o perdere un carattere: si propongono
 * i tagli plausibili e saranno le cifre di controllo a dire qual era giusto.
 */
function segmentazioni(riga, lunghezza) {
  const quanti = Math.round(riga.length / lunghezza);
  if (quanti <= 1) return [[riga]];
  if (quanti > 2) return [[riga]]; // più di due documenti per riga non è gestito

  const varianti = [];
  for (const taglio of [lunghezza, riga.length - lunghezza]) {
    if (taglio > 0 && taglio < riga.length) {
      const variante = [riga.slice(0, taglio), riga.slice(taglio)];
      if (!varianti.some((v) => v[0] === variante[0])) varianti.push(variante);
    }
  }
  return varianti.length > 0 ? varianti : [[riga]];
}

function trovaRigheMrz(rawText, lunghezza) {
  const candidate = [];
  for (const riga of String(rawText).split(/\r?\n/)) {
    // La MRZ è stampata TUTTA IN MAIUSCOLO. Una riga con parecchie minuscole è
    // testo normale: senza questo filtro "Luogo di nascita / Place of birth"
    // diventa "LUOGODINASCITA<PLACEOFBIRTH" (lo slash finisce per sembrare un
    // riempitivo) e si spaccia per una riga MRZ.
    const lettere = (riga.match(/\p{L}/gu) || []).length;
    const minuscole = (riga.match(/\p{Ll}/gu) || []).length;
    if (lettere > 0 && minuscole / lettere > 0.2) continue;

    const pulita = normalizzaRiga(riga);

    // Si accettano sia le righe singole sia quelle doppie, prodotte da due
    // documenti affiancati nello stesso scatto.
    const singola = pulita.length >= lunghezza - 4 && pulita.length <= lunghezza + 6;
    const doppia = pulita.length >= 2 * lunghezza - 8 && pulita.length <= 2 * lunghezza + 12;
    if (!singola && !doppia) continue;
    if (!MRZ_CHARS.test(pulita)) continue;

    // Una riga MRZ ha sempre più di un riempitivo: le righe sono a lunghezza
    // fissa e i campi vuoti vengono riempiti di '<'.
    if ((pulita.match(/</g) || []).length < 2) continue;

    // Si restituiscono le suddivisioni possibili con la loro lunghezza reale:
    // saranno l'allineamento e le cifre di controllo a decidere la forma giusta.
    candidate.push({ varianti: segmentazioni(pulita, lunghezza) });
  }
  return candidate;
}

/**
 * Converte una data MRZ (AAMMGG) in GG/MM/AAAA. Per il secolo si assume che
 * una data di nascita non possa essere nel futuro.
 */
function dataMrz(aammgg, tipo = 'passata') {
  const aa = aammgg.slice(0, 2);
  const mm = aammgg.slice(2, 4);
  const gg = aammgg.slice(4, 6);

  const mese = parseInt(mm, 10);
  const giorno = parseInt(gg, 10);
  if (Number.isNaN(mese) || mese < 1 || mese > 12) return '';
  if (Number.isNaN(giorno) || giorno < 1 || giorno > 31) return '';

  // La MRZ scrive l'anno con due cifre: il secolo si deduce dal significato
  // della data. Una nascita è nel passato, una scadenza nel futuro.
  const annoCorrente = new Date().getFullYear() % 100;
  const anno = parseInt(aa, 10);
  const secolo = tipo === 'futura'
    ? (anno < annoCorrente ? 2100 : 2000)
    : (anno <= annoCorrente ? 2000 : 1900);

  return `${gg}/${mm}/${secolo + anno}`;
}

/**
 * Scompone il campo nomi: "COGNOME<<NOME<SECONDONOME<<<<<".
 */
/**
 * Tipo di documento dal codice nelle prime due posizioni della MRZ:
 * 'P' indica un passaporto, le altre lettere ('I', 'A', 'C') una carta.
 */
function tipoDocumento(codice) {
  return String(codice || '').toUpperCase().startsWith('P') ? 'PASSAPORTO' : "CARTA DI IDENTITA'";
}

function scomponiNomi(campo) {
  const [cognomeRaw = '', nomiRaw = ''] = campo.split('<<');
  const pulisci = (s) => s.replace(/</g, ' ').replace(/\s+/g, ' ').trim();
  return { cognome: pulisci(cognomeRaw), nome: pulisci(nomiRaw) };
}

/**
 * TD1 — carte d'identità: 3 righe da 30.
 *   riga 1: tipo(2) stato(3) numero(9) controllo(1) opzionale(15)
 *   riga 2: nascita(6) controllo(1) sesso(1) scadenza(6) controllo(1)
 *           cittadinanza(3) opzionale(11) controllo_composito(1)
 *   riga 3: cognome<<nomi
 */
function parseTd1(righe) {
  const r1 = allineaRiga(righe[0], 30, (r) => cifraControllo(r.slice(5, 14)) === parseInt(r[14], 10));
  const r2 = allineaRiga(righe[1], 30, (r) =>
    cifraControllo(r.slice(0, 6)) === parseInt(r[6], 10) &&
    cifraControllo(r.slice(8, 14)) === parseInt(r[14], 10));
  const r3 = allineaRiga(righe[2], 30, () => false);

  const numero = verificaCampo(r1.slice(5, 14), r1[14], 'misto');
  const nascita = verificaCampo(r2.slice(0, 6), r2[6], 'cifre');
  const scadenza = verificaCampo(r2.slice(8, 14), r2[14], 'cifre');
  const { cognome, nome } = scomponiNomi(r3);

  // Il controllo composito copre quasi tutta la MRZ: se torna, la lettura è
  // corretta nel suo insieme, non solo campo per campo.
  const composito = r1.slice(5, 30) + r2.slice(0, 7) + r2.slice(8, 15) + r2.slice(18, 29);
  const compositoValido = cifraControllo(composito) === parseInt(r2[29], 10);

  return {
    formato: 'TD1',
    campi: {
      cognome,
      nome,
      dataNascita: dataMrz(nascita.valore),
      numeroDocumento: numero.valore.replace(/</g, ''),
      sesso: r2[7] === '<' ? '' : r2[7],
      statoEmissione: r1.slice(2, 5).replace(/</g, ''),
      cittadinanza: r2.slice(15, 18).replace(/</g, ''),
      tipoDocumento: tipoDocumento(r1.slice(0, 2)),
      dataScadenza: dataMrz(scadenza.valore, 'futura'),
    },
    controlli: {
      numeroDocumento: numero.valido,
      dataNascita: nascita.valido,
      dataScadenza: scadenza.valido,
      composito: compositoValido,
    },
    corretti: [
      numero.corretto ? 'numeroDocumento' : null,
      nascita.corretto ? 'dataNascita' : null,
      scadenza.corretto ? 'dataScadenza' : null,
    ].filter(Boolean),
  };
}

/**
 * TD3 — passaporti: 2 righe da 44.
 *   riga 1: tipo(2) stato(3) cognome<<nomi(39)
 *   riga 2: numero(9) controllo(1) cittadinanza(3) nascita(6) controllo(1)
 *           sesso(1) scadenza(6) controllo(1) personale(14) controllo(1)
 *           controllo_composito(1)
 */
function parseTd3(righe) {
  const r1 = allineaRiga(righe[0], 44, () => false);
  const r2 = allineaRiga(righe[1], 44, (r) =>
    cifraControllo(r.slice(0, 9)) === parseInt(r[9], 10) &&
    cifraControllo(r.slice(13, 19)) === parseInt(r[19], 10));

  const numero = verificaCampo(r2.slice(0, 9), r2[9], 'misto');
  const nascita = verificaCampo(r2.slice(13, 19), r2[19], 'cifre');
  const scadenza = verificaCampo(r2.slice(21, 27), r2[27], 'cifre');
  const { cognome, nome } = scomponiNomi(r1.slice(5));

  const composito = r2.slice(0, 10) + r2.slice(13, 20) + r2.slice(21, 43);
  const compositoValido = cifraControllo(composito) === parseInt(r2[43], 10);

  return {
    formato: 'TD3',
    campi: {
      cognome,
      nome,
      dataNascita: dataMrz(nascita.valore),
      numeroDocumento: numero.valore.replace(/</g, ''),
      sesso: r2[20] === '<' ? '' : r2[20],
      statoEmissione: r1.slice(2, 5).replace(/</g, ''),
      cittadinanza: r2.slice(10, 13).replace(/</g, ''),
      tipoDocumento: tipoDocumento(r1.slice(0, 2)),
      dataScadenza: dataMrz(scadenza.valore, 'futura'),
    },
    controlli: {
      numeroDocumento: numero.valido,
      dataNascita: nascita.valido,
      dataScadenza: scadenza.valido,
      composito: compositoValido,
    },
    corretti: [
      numero.corretto ? 'numeroDocumento' : null,
      nascita.corretto ? 'dataNascita' : null,
      scadenza.corretto ? 'dataScadenza' : null,
    ].filter(Boolean),
  };
}

/**
 * Punto d'ingresso: cerca e decodifica una MRZ nel testo grezzo dell'OCR.
 *
 * @param {string} rawText
 * @returns {object|null} null se nel testo non c'è nessuna MRZ riconoscibile
 */
/**
 * Quanto è credibile una lettura. Serve a scegliere fra più gruppi di righe
 * candidate: non basta che una terna "sembri" una MRZ, deve reggere le cifre
 * di controllo. Senza questo punteggio si rischia di fermarsi sul primo gruppo
 * plausibile e non provare mai quello giusto.
 */
function punteggio(risultato) {
  const c = risultato.controlli;
  return (c.composito ? 4 : 0) + (c.numeroDocumento ? 2 : 0) + (c.dataNascita ? 2 : 0) + (c.dataScadenza ? 1 : 0);
}

/**
 * Costruisce tutte le letture possibili combinando le suddivisioni delle righe.
 *
 * Con documenti affiancati le colonne corrispondono ai documenti: il primo
 * segmento di ogni riga è la carta di sinistra, il secondo quella di destra.
 * Con documenti impilati le righe restano singole e questo si riduce alla
 * finestra scorrevole di prima.
 */
function gruppi(righe, quanteRighe, parser) {
  const risultati = [];

  for (let i = 0; i + quanteRighe - 1 < righe.length; i++) {
    const blocco = righe.slice(i, i + quanteRighe);

    // Prodotto cartesiano delle varianti di suddivisione (al massimo 2 per
    // riga, quindi poche combinazioni).
    const combinazioni = blocco.reduce(
      (acc, riga) => acc.flatMap((parziale) => riga.varianti.map((v) => [...parziale, v])),
      [[]]
    );

    for (const combinazione of combinazioni) {
      const colonne = Math.min(...combinazione.map((v) => v.length));
      for (let colonna = 0; colonna < colonne; colonna++) {
        risultati.push(parser(combinazione.map((v) => v[colonna])));
      }
    }
  }

  return risultati;
}

/**
 * Sceglie le letture da tenere: solo quelle che reggono almeno una cifra di
 * controllo, dalla più affidabile, senza ripetere lo stesso documento (la
 * ricerca produce naturalmente più versioni della stessa MRZ).
 */
function selezionaMigliori(candidati, massimo) {
  const validi = candidati
    .map((c) => ({ c, p: punteggio(c) }))
    .filter((x) => x.p >= 2)
    .sort((a, b) => b.p - a.p);

  const scelti = [];
  const visti = new Set();

  for (const { c } of validi) {
    const chiave = c.campi.numeroDocumento || `${c.campi.cognome}|${c.campi.dataNascita}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    scelti.push(c);
    if (scelti.length >= massimo) break;
  }

  return scelti;
}

/**
 * Decodifica TUTTE le MRZ presenti nel testo: una foto può contenere due
 * documenti, ad esempio quelli di una coppia al check-in.
 *
 * @param {string} rawText
 * @param {number} massimo - quanti documenti al più restituire
 * @returns {object[]} elenco (eventualmente vuoto) delle letture attendibili
 */
function parseMrzTutte(rawText, massimo = 2) {
  if (!rawText || typeof rawText !== 'string') return [];

  const candidati = [
    ...gruppi(trovaRigheMrz(rawText, 30), 3, parseTd1), // carte d'identità
    ...gruppi(trovaRigheMrz(rawText, 44), 2, parseTd3), // passaporti
  ];

  return selezionaMigliori(candidati, massimo);
}

/**
 * Versione a documento singolo, per i casi in cui ne serve uno solo.
 */
function parseMrz(rawText) {
  return parseMrzTutte(rawText, 1)[0] || null;
}

module.exports = { parseMrz, parseMrzTutte, cifraControllo, parseTd1, parseTd3 };
