/**
 * Script iniettato nella pagina del portale (Alloggiati Web, APT, ...).
 *
 * Non conosce i portali: li deduce. Per ogni campo del modulo ricostruisce
 * l'etichetta che l'utente vede e la confronta con il vocabolario in campi.js.
 * Quando il riconoscimento sbaglia — e su un portale sconosciuto succede —
 * c'è la modalità apprendimento: si tocca il campo giusto, si dice cosa
 * contiene, e l'abbinamento resta memorizzato per quel sito.
 *
 * NON invia mai il modulo: compila e basta. La revisione e l'invio restano
 * sempre in mano al gestore.
 */

(() => {
  // Lo script può essere iniettato più volte (una per clic sull'icona):
  // la seconda volta si limita a riusare quanto già presente.
  if (window.__bbCompilaAttivo) return;
  window.__bbCompilaAttivo = true;

  const CHIAVE_MAPPATURE = 'mappature';

  // ---------- utilità ----------

  /** Toglie accenti e uniforma, per confrontare etichette scritte in modi diversi. */
  function normalizza(testo) {
    return String(testo || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      // I nomi tecnici dei campi sono quasi sempre in camelCase
      // ("comuneNascita", "numDoc"): senza spezzarli in parole nessun sinonimo
      // potrebbe mai corrispondere, perché "comunenascita" non contiene
      // "comune nascita". Va fatto PRIMA di abbassare le maiuscole.
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Ricostruisce l'etichetta di un campo guardando dove i portali la mettono:
   * <label for>, il testo attorno, aria-label, il segnaposto, e in ultimo
   * name/id (che spesso contengono il nome del campo, es. "txtCognome").
   */
  // Attributi che, quando ci sono, dicono con certezza a cosa serve il campo.
  const ATTRIBUTI_PARLANTI = ['name', 'id', 'formcontrolname', 'ng-reflect-name', 'data-name', 'data-field', 'data-testid'];

  function fontiEtichetta(elemento) {
    const precise = [];
    const contesto = [];

    // --- fonti PRECISE: riguardano solo questo campo ---
    if (elemento.id) {
      const label = document.querySelector(`label[for="${CSS.escape(elemento.id)}"]`);
      if (label) precise.push(label.textContent);
    }
    const riferita = elemento.getAttribute('aria-labelledby');
    if (riferita) {
      for (const id of riferita.split(/\s+/)) {
        const nodo = document.getElementById(id);
        if (nodo) precise.push(nodo.textContent);
      }
    }
    if (elemento.getAttribute('aria-label')) precise.push(elemento.getAttribute('aria-label'));
    if (elemento.placeholder) precise.push(elemento.placeholder);
    if (elemento.title) precise.push(elemento.title);
    for (const attributo of ATTRIBUTI_PARLANTI) {
      const valore = elemento.getAttribute(attributo);
      if (valore) precise.push(valore);
    }

    // --- fonti di CONTESTO: testo attorno, può appartenere ai campi vicini ---
    const labelPadre = elemento.closest('label');
    if (labelPadre) contesto.push(labelPadre.textContent);

    // L'etichetta è spesso un elemento FRATELLO dentro un contenitore comune
    // (<p><label>Cognome</label><input></p>, oppure <mat-label> di Angular).
    // Si risale di qualche livello invece di fissare un elenco di contenitori:
    // ogni portale usa il suo, e indovinarlo non funziona.
    let antenato = elemento.parentElement;
    for (let livello = 0; livello < 3 && antenato; livello++) {
      const etichettaVicina = antenato.querySelector('mat-label, legend, label, .label, .control-label');
      if (etichettaVicina) { contesto.push(etichettaVicina.textContent); break; }
      antenato = antenato.parentElement;
    }

    // Testo della cella precedente: vale SOLO per i moduli a tabella, dove
    // l'etichetta sta davvero nella cella accanto.
    //
    // Prima si accettava anche un <div> generico, e il fratello precedente
    // poteva essere un'intera sezione della pagina: il suo testo finiva nel
    // contesto e faceva agganciare campi completamente scorrelati (un "Numero
    // telefono" si prendeva il luogo di nascita). Il limite di lunghezza è la
    // seconda difesa: un'etichetta vera è corta.
    const cella = elemento.closest('td, th');
    if (cella && cella.previousElementSibling) {
      const testo = cella.previousElementSibling.textContent.trim();
      if (testo.length <= 60) contesto.push(testo);
    }

    return {
      precisa: normalizza(precise.join(' | ')),
      contesto: normalizza(contesto.join(' | ')),
    };
  }

  /** Solo per la diagnostica leggibile. */
  function etichettaDi(elemento) {
    const f = fontiEtichetta(elemento);
    return [f.precisa, f.contesto].filter(Boolean).join(' ~ ');
  }

  /** Campi del modulo compilabili e visibili. */
  function campiDellaPagina() {
    const selettore = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=password]), select, textarea';
    return Array.from(document.querySelectorAll(selettore)).filter((e) => {
      if (e.disabled || e.readOnly) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  /** Selettore stabile per ricordare un campo tra una visita e l'altra. */
  function selettoreDi(elemento) {
    if (elemento.id) return `#${CSS.escape(elemento.id)}`;
    if (elemento.name) return `${elemento.tagName.toLowerCase()}[name="${CSS.escape(elemento.name)}"]`;

    const percorso = [];
    let nodo = elemento;
    while (nodo && nodo.nodeType === 1 && percorso.length < 5) {
      const fratelli = Array.from(nodo.parentNode ? nodo.parentNode.children : []);
      const indice = fratelli.indexOf(nodo) + 1;
      percorso.unshift(`${nodo.tagName.toLowerCase()}:nth-child(${indice})`);
      nodo = nodo.parentElement;
    }
    return percorso.join(' > ');
  }

  // ---------- riconoscimento automatico ----------

  /**
   * Punteggio di compatibilità fra un campo della pagina e un dato dell'ospite.
   * Un sinonimo trovato come parola intera vale più di uno trovato dentro
   * un'altra parola, così "cognome" non fa punti sul campo "nome".
   */
  function valuta(testo, campo) {
    if (!testo) return 0;
    let migliore = 0;
    for (const sinonimo of campo.sinonimi) {
      const s = normalizza(sinonimo);
      if (!testo.includes(s)) continue;
      const parolaIntera = new RegExp(`(^|\\s)${s}(\\s|$)`).test(testo);
      migliore = Math.max(migliore, parolaIntera ? 10 + s.length : 3 + s.length);
    }
    return migliore;
  }

  function punteggio(fonti, campo) {
    // Le esclusioni si applicano alle fonti PRECISE, che descrivono solo questo
    // campo. Applicarle anche al contesto era un errore: il testo attorno
    // contiene spesso l'etichetta del campo vicino, e bastava un "Cognome"
    // accanto per far scartare il campo "Nome".
    const daEsaminare = fonti.precisa || fonti.contesto;
    for (const escluso of campo.esclusi) {
      if (daEsaminare.includes(normalizza(escluso))) return 0;
    }

    // Una corrispondenza su una fonte precisa vale il doppio di una trovata nel
    // testo attorno, che potrebbe appartenere a un altro campo.
    const precisa = valuta(fonti.precisa, campo);
    if (precisa > 0) return precisa * 2;
    return valuta(fonti.contesto, campo);
  }

  /**
   * Abbina i dati dell'ospite ai campi della pagina. Ogni campo viene usato una
   * volta sola: si assegnano prima gli abbinamenti più sicuri.
   */
  function riconosciCampi() {
    const elementi = campiDellaPagina().map((e) => ({ elemento: e, fonti: fontiEtichetta(e) }));
    const proposte = [];

    for (const campo of CAMPI_OSPITE) {
      for (const { elemento, fonti } of elementi) {
        const p = punteggio(fonti, campo);
        if (p > 0) proposte.push({ chiave: campo.chiave, elemento, p });
      }
    }

    proposte.sort((a, b) => b.p - a.p);

    const abbinamenti = {};
    const usati = new Set();
    for (const proposta of proposte) {
      if (abbinamenti[proposta.chiave] || usati.has(proposta.elemento)) continue;
      abbinamenti[proposta.chiave] = proposta.elemento;
      usati.add(proposta.elemento);
    }
    return abbinamenti;
  }

  // ---------- compilazione ----------

  /**
   * Scrive il valore simulando una digitazione reale.
   *
   * Assegnare .value e basta non basta sui portali costruiti con framework
   * moderni: senza gli eventi 'input' e 'change' il campo risulta visivamente
   * pieno ma la pagina continua a considerarlo vuoto, e l'invio fallisce.
   */
  function scriviValore(elemento, valore, alternative) {
    if (!elemento || !valore) return false;

    if (elemento.tagName === 'SELECT') {
      // Su un menu il valore va trovato fra le opzioni esistenti. Ogni portale
      // scrive le stesse cose a modo suo ("M" / "Maschio" / "Male"), quindi si
      // provano tutte le forme note prima di arrendersi.
      const forme = [valore, ...((alternative && alternative[valore]) || [])];
      let opzione = null;
      for (const forma of forme) {
        const atteso = normalizza(forma);
        opzione = Array.from(elemento.options).find((o) =>
          normalizza(o.textContent) === atteso || normalizza(o.value) === atteso);
        if (opzione) break;
      }
      // Ultimo tentativo: un'opzione che inizi come il valore cercato
      // ("CARTA DI IDENTITA' ELETTRONICA" per "CARTA DI IDENTITA'").
      if (!opzione) {
        const atteso = normalizza(valore);
        opzione = Array.from(elemento.options).find((o) => normalizza(o.textContent).startsWith(atteso));
      }
      if (!opzione) return false;
      elemento.value = opzione.value;
    } else {
      // Il setter nativo aggira le proprietà ridefinite da React & co.
      const prototipo = elemento.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(prototipo.prototype, 'value').set;
      setter.call(elemento, valore);
    }

    elemento.dispatchEvent(new Event('input', { bubbles: true }));
    elemento.dispatchEvent(new Event('change', { bubbles: true }));
    elemento.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function evidenzia(elemento, colore) {
    const precedente = elemento.style.outline;
    elemento.style.outline = `3px solid ${colore}`;
    elemento.style.outlineOffset = '1px';
    setTimeout(() => { elemento.style.outline = precedente; }, 2500);
  }

  async function mappatureSalvate() {
    const dati = await chrome.storage.local.get(CHIAVE_MAPPATURE);
    return (dati[CHIAVE_MAPPATURE] || {})[location.hostname] || {};
  }

  async function salvaMappatura(chiave, selettore) {
    const dati = await chrome.storage.local.get(CHIAVE_MAPPATURE);
    const tutte = dati[CHIAVE_MAPPATURE] || {};
    tutte[location.hostname] = { ...(tutte[location.hostname] || {}), [chiave]: selettore };
    await chrome.storage.local.set({ [CHIAVE_MAPPATURE]: tutte });
  }

  /**
   * Compila la pagina con i dati dell'ospite. Le mappature imparate per questo
   * sito hanno la precedenza sul riconoscimento automatico.
   */
  async function compila(ospite) {
    const automatici = riconosciCampi();
    const imparati = await mappatureSalvate();

    const esito = { compilati: [], mancanti: [] };

    for (const campo of CAMPI_OSPITE) {
      const valore = ospite[campo.chiave];
      if (!valore) { esito.mancanti.push(campo.etichetta + ' (dato assente)'); continue; }

      let elemento = null;
      if (imparati[campo.chiave]) {
        try { elemento = document.querySelector(imparati[campo.chiave]); } catch (_) { elemento = null; }
      }
      if (!elemento) elemento = automatici[campo.chiave];

      if (elemento && scriviValore(elemento, valore, campo.alternative)) {
        evidenzia(elemento, '#16a34a');
        esito.compilati.push(campo.etichetta);
      } else {
        esito.mancanti.push(campo.etichetta);
      }
    }

    return esito;
  }

  // ---------- modalità apprendimento ----------

  let apprendimento = null;

  function avviaApprendimento(chiave) {
    fermaApprendimento();

    const campo = CAMPI_OSPITE.find((c) => c.chiave === chiave);
    const avviso = document.createElement('div');
    avviso.textContent = `Tocca il campo del portale che contiene "${campo.etichetta}" (Esc per annullare)`;
    Object.assign(avviso.style, {
      position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)',
      background: '#1d4ed8', color: '#fff', padding: '10px 16px', borderRadius: '10px',
      font: '14px system-ui, sans-serif', zIndex: '2147483647', boxShadow: '0 4px 12px rgba(0,0,0,.3)',
    });
    document.body.appendChild(avviso);

    const suPassaggio = (e) => {
      if (e.target && e.target.matches('input, select, textarea')) evidenzia(e.target, '#1d4ed8');
    };

    const suClic = async (e) => {
      if (!e.target.matches('input, select, textarea')) return;
      e.preventDefault();
      e.stopPropagation();
      await salvaMappatura(chiave, selettoreDi(e.target));
      evidenzia(e.target, '#16a34a');
      avviso.textContent = `"${campo.etichetta}" abbinato. Verrà ricordato per ${location.hostname}.`;
      avviso.style.background = '#16a34a';
      setTimeout(fermaApprendimento, 1800);
    };

    const suTasto = (e) => { if (e.key === 'Escape') fermaApprendimento(); };

    document.addEventListener('mouseover', suPassaggio, true);
    document.addEventListener('click', suClic, true);
    document.addEventListener('keydown', suTasto, true);

    apprendimento = () => {
      document.removeEventListener('mouseover', suPassaggio, true);
      document.removeEventListener('click', suClic, true);
      document.removeEventListener('keydown', suTasto, true);
      avviso.remove();
    };
  }

  function fermaApprendimento() {
    if (apprendimento) { apprendimento(); apprendimento = null; }
  }

  /** Elenca cosa l'estensione vede in questa pagina, con i punteggi. */
  async function diagnostica() {
    const trovati = riconosciCampi();
    const assegnati = new Map(Object.entries(trovati).map(([k, e]) => [e, k]));

    const righe = campiDellaPagina().map((elemento) => {
      const fonti = fontiEtichetta(elemento);
      const punteggi = CAMPI_OSPITE
        .map((c) => `${c.chiave}:${punteggio(fonti, c)}`)
        .filter((t) => !t.endsWith(':0'))
        .join(' ');
      return [
        `campo: ${selettoreDi(elemento)}`,
        `  precisa : ${fonti.precisa || '(vuota)'}`,
        `  contesto: ${fonti.contesto || '(vuoto)'}`,
        `  abbinato: ${assegnati.get(elemento) || '—'}${punteggi ? '   [' + punteggi + ']' : ''}`,
      ].join('\n');
    });

    return {
      sito: location.hostname,
      inIframe: window.top !== window.self,
      quantiCampi: righe.length,
      imparati: await mappatureSalvate(),
      rapporto: righe.length === 0
        ? `FRAME ${location.href}\n  nessun campo compilabile`
        : `FRAME ${location.href}\nCAMPI TROVATI: ${righe.length}\n\n${righe.join('\n\n')}`,
    };
  }

  // ---------- interfaccia per la finestra dell'estensione ----------

  /*
   * Le funzioni si espongono su window invece di rispondere a un messaggio.
   *
   * Motivo: chrome.tabs.sendMessage recapita a TUTTI i frame ma consegna una
   * sola risposta, la prima che arriva. Sui portali che tengono il modulo dentro
   * un iframe rispondeva il frame principale — che di campi non ne ha — e il
   * risultato del frame giusto veniva buttato via. Con executeScript su tutti i
   * frame invece si ottiene un risultato per frame e si sceglie quello buono.
   */
  window.__bbCompila = {
    compila,
    diagnostica,
    impara: (chiave) => { avviaApprendimento(chiave); return true; },
  };
})();
