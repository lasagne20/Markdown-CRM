/**
 * Obsidian CRM Bridge - background Thunderbird
 *
 * Le plugin Obsidian CRM fait tourner un petit serveur HTTP local
 * (127.0.0.1:4590). Ce script le sonde toutes les 1,5 s :
 *
 *  - commande { to, subject, body } recue :
 *    - un mail existe deja avec ce contact (recu OU envoye, le plus
 *      recent) -> messenger.compose.beginReply : vraie reponse dans le
 *      fil (In-Reply-To/References corrects), corps du template injecte
 *      AU-DESSUS du texte cite
 *    - aucun historique -> nouveau message pre-rempli (nouveau fil)
 */

const POLL_URL = 'http://127.0.0.1:4590/poll';
const POLL_INTERVAL_MS = 1500;

let polling = false;

async function poll() {
  try {
    const res = await fetch(POLL_URL, { cache: 'no-store' });
    if (res.ok) {
      const cmd = await res.json();
      if (cmd && cmd.to) {
        await handleSend(cmd);
      }
    }
  } catch (e) {
    // Obsidian ou le plugin CRM n'est pas lance : silencieux
  }
  setTimeout(poll, POLL_INTERVAL_MS);
}

/** Le message le plus recent echange avec cette adresse (recu ou envoye). */
async function findLatestMessage(address) {
  const candidates = [];
  for (const queryInfo of [{ to: address }, { from: address }]) {
    try {
      const page = await messenger.messages.query(queryInfo);
      if (page && page.messages) {
        candidates.push(...page.messages);
      }
    } catch (e) {
      console.error('Obsidian CRM Bridge: messages.query a echoue', e);
    }
  }
  if (!candidates.length) { return null; }
  candidates.sort((a, b) => {
    const da = a.date && a.date.getTime ? a.date.getTime() : 0;
    const db = b.date && b.date.getTime ? b.date.getTime() : 0;
    return db - da;
  });
  return candidates[0];
}

async function handleSend(cmd) {
  let last = null;
  try {
    last = await findLatestMessage(cmd.to);
  } catch (e) {
    console.error('Obsidian CRM Bridge: recherche du fil a echoue', e);
  }

  if (last) {
    const tab = await messenger.compose.beginReply(last.id);
    await injectBody(tab, cmd.body);
  } else {
    await messenger.compose.beginNew({
      to: cmd.to,
      subject: cmd.subject || '',
      body: textToHtml(cmd.body || '')
    });
  }
}

/** Injecte le corps du template au-dessus du texte cite de la reponse. */
async function injectBody(tab, body) {
  try {
    const details = await messenger.compose.getComposeDetails(tab.id);
    if (details.isPlainText) {
      await messenger.compose.setComposeDetails(tab.id, {
        plainTextBody: (body || '') + '\n\n' + (details.plainTextBody || '')
      });
    } else {
      await messenger.compose.setComposeDetails(tab.id, {
        body: textToHtml(body || '') + (details.body || '')
      });
    }
  } catch (e) {
    console.error('Obsidian CRM Bridge: injection du corps a echoue', e);
  }
}

function textToHtml(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line) => (line ? '<p>' + escapeHtml(line) + '</p>' : '<p><br></p>'))
    .join('');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

if (!polling) {
  polling = true;
  poll();
}
