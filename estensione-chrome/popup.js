/**
 * Finestra dell'estensione: scarica la lista ospiti dal server locale e, al
 * clic su un ospite, la passa allo script iniettato nella pagina del portale.
 *
 * La richiesta al server DEVE partire da qui e non dalla pagina del portale:
 * uno script iniettato eredita le regole di origine del sito ospitante e la
 * chiamata verrebbe bloccata, mentre la finestra dell'estensione ha il
 * permesso esplicito dichiarato nel manifest.
 */

const SERVER_PREDEFINITO = 'http://localhost:3000';

const el = (id) => document.getElementById(id);
let ospiti = [];

function mostraMessaggio(testo, tipo = 'errore') {
  const box = el('messaggio');
  box.textContent = testo;
  box.className = 'messaggio ' + tipo;
  box.style.display = 'block';
}

function nascondiMessaggio() {
  el('messaggio').style.display = 'none';
}

async function indirizzoServer() {
  const dati = await chrome.storage.local.get('server');
  return dati.server || SERVER_PREDEFINITO;
}

async function schedaAttiva() {
  const [scheda] = await chrome.tabs.query({ active: true, currentWindow: true });
  return scheda;
}

// ---------- lista ospiti ----------

async function caricaOspiti() {
  nascondiMessaggio();
  const server = await indirizzoServer();

  try {
    const risposta = await fetch(`${server}/api/guests`, { cache: 'no-store' });
    if (!risposta.ok) throw new Error('risposta ' + risposta.status);
    ospiti = await risposta.json();
  } catch (_) {
    mostraMessaggio(
      `Impossibile leggere la lista da ${server}. Controlla che il programma sia avviato ` +
      `(npm start) e, se usi un altro indirizzo, impostalo nelle opzioni dell'estensione.`
    );
    ospiti = [];
  }

  disegnaLista();
}

function disegnaLista() {
  const filtro = el('ricerca').value.trim().toLowerCase();
  const lista = el('lista');
  lista.innerHTML = '';

  const visibili = ospiti.filter((o) =>
    !filtro || `${o.cognome} ${o.nome}`.toLowerCase().includes(filtro));

  if (visibili.length === 0) {
    const vuoto = document.createElement('li');
    vuoto.className = 'dettaglio';
    vuoto.textContent = ospiti.length === 0
      ? 'Nessun ospite registrato: registrane uno dalla pagina del programma.'
      : 'Nessun ospite corrisponde alla ricerca.';
    lista.appendChild(vuoto);
    return;
  }

  for (const ospite of visibili) {
    const voce = document.createElement('li');
    const bottone = document.createElement('button');

    const nome = document.createElement('div');
    nome.className = 'nome';
    nome.textContent = `${ospite.cognome} ${ospite.nome}`.trim() || `Ospite #${ospite.id}`;

    const dettaglio = document.createElement('div');
    dettaglio.className = 'dettaglio';
    dettaglio.textContent = [
      ospite.dataNascita, ospite.luogoNascita, ospite.cittadinanza, ospite.numeroDocumento,
    ].filter(Boolean).join(' · ') || 'nessun dato aggiuntivo';

    bottone.appendChild(nome);
    bottone.appendChild(dettaglio);
    bottone.addEventListener('click', () => compila(ospite));
    voce.appendChild(bottone);
    lista.appendChild(voce);
  }
}

// ---------- compilazione ----------

/**
 * Inietta lo script in tutti i frame della pagina attiva ed esegue una funzione
 * in CIASCUNO, restituendo un risultato per frame.
 *
 * Molti portali regionali tengono il modulo dentro un iframe. Con la vecchia
 * messaggistica il frame principale — che non ha campi — poteva rispondere per
 * primo e il risultato del frame giusto andava perso, facendo sembrare che
 * l'estensione non funzionasse.
 */
async function eseguiInOgniFrame(funzione, argomento) {
  const scheda = await schedaAttiva();
  if (!scheda || !/^https?:/.test(scheda.url || '')) {
    throw new Error('Apri prima la pagina del portale in cui inserire i dati.');
  }

  await chrome.scripting.executeScript({
    target: { tabId: scheda.id, allFrames: true },
    files: ['campi.js', 'contenuto.js'],
  });

  const esiti = await chrome.scripting.executeScript({
    target: { tabId: scheda.id, allFrames: true },
    func: (nome, arg) => (window.__bbCompila ? window.__bbCompila[nome](arg) : null),
    args: [funzione, argomento ?? null],
  });

  return esiti.map((e) => e.result).filter(Boolean);
}

async function compila(ospite) {
  nascondiMessaggio();
  try {
    const esiti = await eseguiInOgniFrame('compila', ospite);

    // Il modulo vero è nel frame che ha compilato di più: gli altri frame
    // (intestazioni, menu, banner) restituiscono zero campi.
    const esito = esiti.sort((a, b) => b.compilati.length - a.compilati.length)[0];

    if (!esito || esito.compilati.length === 0) {
      mostraMessaggio(
        'Nessun campo riconosciuto in questa pagina. Usa "Abbina campi" per indicarli una volta sola.',
        'avviso'
      );
      return;
    }

    const testo = `Compilati: ${esito.compilati.join(', ')}.` +
      (esito.mancanti.length ? ` Non trovati: ${esito.mancanti.join(', ')}.` : '');
    mostraMessaggio(testo, esito.mancanti.length ? 'avviso' : 'ok');
  } catch (errore) {
    mostraMessaggio(errore.message || 'Impossibile comunicare con la pagina del portale.');
  }
}

// ---------- abbinamento manuale dei campi ----------

function preparaApprendimento() {
  const scelta = el('campo-da-imparare');
  for (const campo of CAMPI_OSPITE) {
    const opzione = document.createElement('option');
    opzione.value = campo.chiave;
    opzione.textContent = campo.etichetta;
    scelta.appendChild(opzione);
  }

  el('mostra-apprendi').addEventListener('click', () => {
    const pannello = el('apprendi');
    pannello.style.display = pannello.style.display === 'block' ? 'none' : 'block';
  });

  el('diagnostica').addEventListener('click', async () => {
    try {
      const esiti = await eseguiInOgniFrame('diagnostica');
      // Si riportano TUTTI i frame, anche quelli vuoti: sapere che il modulo sta
      // in un iframe è parte della diagnosi.
      const rapporto = [
        `SITO: ${esiti[0] ? esiti[0].sito : '?'}`,
        `FRAME ANALIZZATI: ${esiti.length}`,
        `ABBINAMENTI GIA' IMPARATI: ${JSON.stringify((esiti[0] && esiti[0].imparati) || {})}`,
        '',
        ...esiti.map((e) => e.rapporto),
      ].join('\n');

      await navigator.clipboard.writeText(rapporto);
      const conCampi = esiti.filter((e) => e.quantiCampi > 0).length;
      mostraMessaggio(
        `Diagnostica copiata: ${esiti.length} frame, ${conCampi} con campi compilabili. Incollala per farti aiutare.`,
        'ok'
      );
    } catch (errore) {
      mostraMessaggio(errore.message || 'Impossibile leggere i campi della pagina.');
    }
  });

  el('avvia-apprendimento').addEventListener('click', async () => {
    try {
      // L'apprendimento si attiva in tutti i frame: quello in cui l'utente
      // toccherà il campo salverà l'abbinamento.
      await eseguiInOgniFrame('impara', scelta.value);
      // La finestra va chiusa: l'utente deve poter toccare la pagina sotto.
      window.close();
    } catch (errore) {
      mostraMessaggio(errore.message || 'Impossibile attivare l\'abbinamento.');
    }
  });
}

el('ricerca').addEventListener('input', disegnaLista);
el('aggiorna').addEventListener('click', caricaOspiti);
preparaApprendimento();
caricaOspiti();
