/**
 * Pagina opzioni: indirizzo del server da cui leggere la lista ospiti.
 *
 * Se l'indirizzo non è localhost bisogna chiedere a Chrome il permesso per
 * quell'origine: il manifest dichiara solo localhost, tutto il resto passa dai
 * permessi facoltativi, che l'utente concede esplicitamente.
 */

const campo = document.getElementById('server');
const esito = document.getElementById('esito');

chrome.storage.local.get('server').then((dati) => {
  campo.value = dati.server || 'http://localhost:3000';
});

function mostra(testo, classe) {
  esito.textContent = testo;
  esito.className = 'esito ' + classe;
}

document.getElementById('salva').addEventListener('click', async () => {
  let indirizzo;
  try {
    indirizzo = new URL(campo.value.trim());
  } catch (_) {
    mostra('Indirizzo non valido. Esempio: http://192.168.1.15:3000', 'errore');
    return;
  }

  const origine = `${indirizzo.protocol}//${indirizzo.host}/*`;
  const locale = ['localhost', '127.0.0.1'].includes(indirizzo.hostname);

  if (!locale) {
    const concesso = await chrome.permissions.request({ origins: [origine] });
    if (!concesso) {
      mostra('Permesso negato: senza non è possibile leggere la lista da quel computer.', 'errore');
      return;
    }
  }

  await chrome.storage.local.set({ server: indirizzo.origin });
  mostra(`Salvato: la lista verrà letta da ${indirizzo.origin}`, 'ok');
});
