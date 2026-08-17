/**
 * Vocabolario dei campi: come si chiamano, sui portali italiani, i dati che
 * abbiamo raccolto dal documento.
 *
 * È l'unico punto da toccare per insegnare all'estensione un nuovo modo di
 * scrivere un'etichetta. Sta in un file a parte perché serve sia allo script
 * iniettato nella pagina sia alla finestra dell'estensione.
 */

// L'ordine conta: 'cognome' va cercato PRIMA di 'nome', perché la parola
// "cognome" contiene "nome" e altrimenti il nome proprio si aggancerebbe
// all'etichetta sbagliata.
const CAMPI_OSPITE = [
  {
    chiave: 'cognome',
    etichetta: 'Cognome',
    sinonimi: ['cognome', 'surname', 'last name', 'family name', 'nume de familie'],
    // Termini che, se presenti, escludono il campo: servono a non confondere
    // due etichette simili.
    esclusi: ['nome proprio', 'first name', 'given name', 'prenume'],
  },
  {
    chiave: 'nome',
    etichetta: 'Nome',
    sinonimi: ['nome', 'first name', 'given name', 'given names', 'prenume', 'nome proprio', 'nome ospite', 'txtnome', 'nomi'],
    esclusi: ['cognome', 'surname', 'last name', 'family name', 'nome utente', 'username', 'nome struttura', 'nome file', 'nome alloggio'],
  },
  {
    chiave: 'sesso',
    etichetta: 'Sesso',
    sinonimi: ['sesso', 'genere', 'sex', 'gender'],
    esclusi: [],
    // Lo stesso dato è scritto in modi diversi da portale a portale: si prova
    // ogni forma finché una corrisponde a un'opzione del menu.
    alternative: { M: ['M', 'MASCHIO', 'MASCHILE', 'UOMO', 'MALE'], F: ['F', 'FEMMINA', 'FEMMINILE', 'DONNA', 'FEMALE'] },
  },
  {
    chiave: 'cittadinanza',
    etichetta: 'Cittadinanza',
    sinonimi: ['cittadinanza', 'nazionalita', 'nationality', 'stato di cittadinanza', 'paese di cittadinanza'],
    esclusi: ['stato di nascita', 'comune di nascita', 'stato di residenza', 'stato rilascio'],
  },
  {
    chiave: 'tipoDocumento',
    etichetta: 'Tipo documento',
    sinonimi: ['tipo documento', 'tipo di documento', 'tipologia documento', 'document type', 'tipo doc'],
    // "Tipo alloggiato" (capofamiglia, membro famiglia, ospite singolo) è un
    // campo dei portali turistici che non ha niente a che vedere col documento.
    esclusi: ['numero', 'estremi', 'tipo alloggiato', 'tipo ospite', 'tipologia alloggiato', 'tipo turismo', 'tipo alloggio'],
    alternative: {
      "CARTA DI IDENTITA'": ["CARTA DI IDENTITA'", 'CARTA DI IDENTITA', 'CARTA IDENTITA', "CARTA D'IDENTITA", 'CARTA IDENTITA ELETTRONICA', 'IDENTITY CARD', 'CI'],
      PASSAPORTO: ['PASSAPORTO', 'PASSAPORTO ORDINARIO', 'PASSPORT', 'PS'],
      PATENTE: ['PATENTE', 'PATENTE DI GUIDA', 'DRIVING LICENCE', 'PA'],
    },
  },
  {
    chiave: 'dataNascita',
    etichetta: 'Data di nascita',
    sinonimi: ['data di nascita', 'data nascita', 'datanascita', 'nato il', 'nata il', 'date of birth', 'birth date', 'dtnascita'],
    esclusi: ['data arrivo', 'data di arrivo', 'data partenza', 'data rilascio', 'data scadenza'],
  },
  {
    chiave: 'luogoNascita',
    etichetta: 'Luogo di nascita',
    sinonimi: ['luogo di nascita', 'luogo nascita', 'comune di nascita', 'comune nascita', 'citta di nascita', 'place of birth', 'localita di nascita'],
    esclusi: ['data', 'provincia', 'stato', 'nazione'],
  },
  {
    chiave: 'numeroDocumento',
    etichetta: 'Numero documento',
    sinonimi: [
      'numero documento', 'n documento', 'nr documento', 'numero carta', 'numero del documento',
      'document number', 'numero identificativo', 'estremi documento', 'numero doc', 'num documento',
      'num doc', 'nr doc', 'n doc', 'doc numero', 'documento', 'numero',
    ],
    esclusi: [
      'tipo documento', 'tipologia documento', 'luogo rilascio', 'rilasciato da', 'data rilascio',
      'data scadenza', 'numero telefono', 'numero civico', 'numero camera', 'numero stanza',
      'numero ospiti', 'numero appartamento', 'numero pratica',
    ],
  },
];

if (typeof module !== 'undefined') module.exports = { CAMPI_OSPITE };
