'use strict';

/**
 * Da codice ISO 3166-1 alpha-3 (quello scritto nella MRZ) al nome del paese in
 * italiano.
 *
 * Serve perché i due mondi parlano lingue diverse: la MRZ dice "ROU", mentre
 * Alloggiati Web e i portali APT mostrano "ROMANIA". Salvare il codice grezzo
 * renderebbe il dato inutilizzabile per la compilazione automatica.
 *
 * L'elenco copre l'Europa e le provenienze più frequenti; per un codice non in
 * elenco si restituisce il codice stesso, che è comunque meglio di niente.
 */
const PAESI = {
  ITA: 'ITALIA', ROU: 'ROMANIA', MDA: 'MOLDOVA', ALB: 'ALBANIA', UKR: 'UCRAINA',
  FRA: 'FRANCIA', DEU: 'GERMANIA', ESP: 'SPAGNA', PRT: 'PORTOGALLO', GRC: 'GRECIA',
  GBR: 'REGNO UNITO', IRL: 'IRLANDA', NLD: 'PAESI BASSI', BEL: 'BELGIO', LUX: 'LUSSEMBURGO',
  AUT: 'AUSTRIA', CHE: 'SVIZZERA', POL: 'POLONIA', CZE: 'REPUBBLICA CECA', SVK: 'SLOVACCHIA',
  HUN: 'UNGHERIA', SVN: 'SLOVENIA', HRV: 'CROAZIA', SRB: 'SERBIA', BIH: 'BOSNIA ED ERZEGOVINA',
  MNE: 'MONTENEGRO', MKD: 'MACEDONIA DEL NORD', BGR: 'BULGARIA', GRE: 'GRECIA',
  DNK: 'DANIMARCA', SWE: 'SVEZIA', NOR: 'NORVEGIA', FIN: 'FINLANDIA', ISL: 'ISLANDA',
  EST: 'ESTONIA', LVA: 'LETTONIA', LTU: 'LITUANIA', MLT: 'MALTA', CYP: 'CIPRO',
  RUS: 'RUSSIA', BLR: 'BIELORUSSIA', TUR: 'TURCHIA', SMR: 'SAN MARINO', VAT: 'CITTA DEL VATICANO',
  USA: 'STATI UNITI', CAN: 'CANADA', MEX: 'MESSICO', BRA: 'BRASILE', ARG: 'ARGENTINA',
  COL: 'COLOMBIA', PER: 'PERU', VEN: 'VENEZUELA', ECU: 'ECUADOR', CHL: 'CILE',
  MAR: 'MAROCCO', TUN: 'TUNISIA', DZA: 'ALGERIA', EGY: 'EGITTO', NGA: 'NIGERIA',
  SEN: 'SENEGAL', GHA: 'GHANA', CIV: 'COSTA D AVORIO', ETH: 'ETIOPIA', SOM: 'SOMALIA',
  CHN: 'CINA', JPN: 'GIAPPONE', KOR: 'COREA DEL SUD', IND: 'INDIA', PAK: 'PAKISTAN',
  BGD: 'BANGLADESH', LKA: 'SRI LANKA', PHL: 'FILIPPINE', IDN: 'INDONESIA', THA: 'THAILANDIA',
  VNM: 'VIETNAM', AUS: 'AUSTRALIA', NZL: 'NUOVA ZELANDA', ISR: 'ISRAELE', ARE: 'EMIRATI ARABI UNITI',
  ZAF: 'SUDAFRICA', GEO: 'GEORGIA', ARM: 'ARMENIA', AZE: 'AZERBAIGIAN', KAZ: 'KAZAKISTAN',
};

function nomePaese(codice) {
  if (!codice) return '';
  return PAESI[String(codice).toUpperCase()] || String(codice).toUpperCase();
}

module.exports = { nomePaese, PAESI };
