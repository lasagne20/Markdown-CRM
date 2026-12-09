/**
 * Obsidian CRM Bridge - background Thunderbird
 *
 * Le plugin Obsidian CRM fait tourner un petit serveur HTTP local
 * (127.0.0.1:4590). Ce script le sonde toutes les 500 ms :
 *
 *  - commande { to, subject, body } recue :
 *    - un mail existe deja avec ce contact (recu OU envoye, le plus
 *      recent) -> messenger.compose.beginReply : vraie reponse dans le
 *      fil (In-Reply-To/References corrects), corps du template injecte
 *      AU-DESSUS du texte cite
 *    - aucun historique -> nouveau message pre-rempli (nouveau fil)
 *
 * Robustesse de la boucle de sondage : l'envoi est DETACHE du sondage
 * (fire-and-forget) — un appel compose.beginReply/getComposeDetails qui
 * reste pendu ne doit JAMAIS arreter le cycle — et le fetch est limite
 * dans le temps (AbortController) car une connection morte peut aussi
 * geler la boucle.
 */

const POLL_URL = 'http://127.0.0.1:4590/poll';
const POLL_INTERVAL_MS = 500;
const FETCH_TIMEOUT_MS = 4000;

let polling = false;

async function poll() {
  try {
    // AbortController : une connection morte ne doit pas geler le cycle
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(POLL_URL, { cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const cmd = await res.json();
      if (cmd && cmd.to) {
        // Fire-and-forget : l'ouverture de la fenêtre Thunderbird ne
        // doit jamais bloquer le prochain sondage. Un await ici tuait
        // la boucle si beginReply restait pendu.
        handleSend(cmd).catch((e) => {
          console.error('Obsidian CRM Bridge: handleSend a echoue', e);
        });
      }
    }
  } catch (e) {
    // Obsidian ou le plugin CRM n'est pas lance, ou fetch interrompu :
    // silencieux, le cycle continue
  }
  setTimeout(poll, POLL_INTERVAL_MS);
}

/** Le message le plus recent echange avec cette adresse (recu ou envoye). */
async function findLatestMessage(address) {
  const candidates = [];
  // Recus de ce contact : "author" (cle documentee de toutes les
  // versions). Envoyes a ce contact : "to" (support recent ; si la
  // version de Thunderbird ne le connait pas, l'erreur est isolee et
  // on garde les recus).
  for (const queryInfo of [{ to: address }, { author: address }]) {
    try {
      const page = await messenger.messages.query(queryInfo);
      if (page && page.messages) {
        candidates.push(...page.messages);
      }
    } catch (e) {
      console.error('Obsidian CRM Bridge: messages.query a echoue pour', queryInfo, e);
    }
  }
  if (!candidates.length) {
    console.log('Obsidian CRM Bridge: aucun mail precedent avec ' + address + ', nouveau fil');
    return null;
  }
  candidates.sort((a, b) => {
    const da = a.date && a.date.getTime ? a.date.getTime() : 0;
    const db = b.date && b.date.getTime ? b.date.getTime() : 0;
    return db - da;
  });
  console.log('Obsidian CRM Bridge: ' + candidates.length + ' mails trouves avec ' + address);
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
    try {
      const tab = await messenger.compose.beginReply(last.id);
      await injectBody(tab, cmd.body);
      await focusCompose(tab);
      console.log('Obsidian CRM Bridge: reponse ouverte pour ' + cmd.to);
      return;
    } catch (e) {
      // Repli : la reponse dans le fil a echoue, on ouvre un nouveau
      // message pre-rempli plutot que de perdre l'envoi
      console.error('Obsidian CRM Bridge: beginReply a echoue, nouveau message', e);
    }
  }

  const tab = await messenger.compose.beginNew({
    to: cmd.to,
    subject: cmd.subject || '',
    body: textToHtml(cmd.body || '')
  });
  await focusCompose(tab);
  console.log('Obsidian CRM Bridge: nouveau message ouvert pour ' + cmd.to);
}

/**
 * Amene la fenetre de composition au premier plan : sans cela Thunderbird
 * l'ouvre en arriere-plan (derriere Obsidian) et elle reste invisible
 * jusqu'a ce qu'on la cherche. drawAttention la fait clignoter dans la
 * barre des taches si Windows bloque le vol de focus.
 */
async function focusCompose(tab) {
  try {
    if (tab && tab.windowId != null) {
      await messenger.windows.update(tab.windowId, {
        focused: true,
        drawAttention: true
      });
    }
    if (tab && tab.id != null) {
      try {
        await messenger.tabs.update(tab.id, { active: true });
      } catch (e) { /* compose dans une fenetre dediee : rien a activer */ }
    }
  } catch (e) {
    console.error('Obsidian CRM Bridge: impossible de mettre la fenetre au premier plan', e);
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
