/**
 * Obsidian CRM Bridge v1.3 - background Thunderbird
 *
 * Protocole v2 (requête/réponse) avec le plugin Obsidian CRM :
 *
 *  - GET /poll sur http://127.0.0.1:4590, toutes les 500 ms :
 *    - { type: "history", requestId, address } : la liste des derniers
 *      mails échangés avec l'adresse (RECUS via query author + ENVOYES
 *      via scan des dossiers "sent", indépendant de la version de
 *      Thunderbird) est renvoyée par POST /result { requestId, threads }
 *    - { type: "send", to, subject, body, messageId? } : ouvre la
 *      réponse sur le fil choisi (messageId), injecte le corps du
 *      template au-dessus du texte cité. Sans messageId : nouveau fil.
 *
 * Le premier plan est géré côté plugin : le clic « Envoyer » part
 * d'Obsidian (processus au premier plan), qui lance un script héritant
 * du droit de donner le premier plan à la nouvelle fenêtre de
 * composition. L'extension ne fait qu'un best-effort (focus direct si
 * possible, drawAttention en secours).
 *
 * Robustesse : l'envoi et la recherche sont détachés du cycle de sondage
 * (un appel compose qui reste pendu ne doit jamais arrêter le cycle) et
 * le fetch est limité dans le temps (AbortController).
 */

const BRIDGE_BASE = 'http://127.0.0.1:4590';
const POLL_URL = BRIDGE_BASE + '/poll';
const POLL_INTERVAL_MS = 500;
const FETCH_TIMEOUT_MS = 4000;
const HISTORY_SINCE_MS = 365 * 24 * 3600 * 1000;
const MAX_THREADS = 8;

let polling = false;

async function poll() {
  try {
    // AbortController : une connection morte ne doit pas geler le cycle
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(POLL_URL, { cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const item = await res.json();
      if (item && item.type === 'history') {
        // Requête/réponse, mais détachée du cycle de sondage
        handleHistory(item)
          .then((threads) => postResult(item.requestId, threads))
          .catch((e) => {
            console.error('Obsidian CRM Bridge: handleHistory a echoue', e);
            postResult(item.requestId, []);
          });
      } else if (item && item.type === 'send') {
        // Fire-and-forget : l'ouverture de la fenêtre Thunderbird ne
        // doit jamais bloquer le prochain sondage.
        handleSend(item).catch((e) => {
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

/** Renvoie au pont le résultat d'une requête d'historique. */
async function postResult(requestId, threads) {
  try {
    await fetch(BRIDGE_BASE + '/result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, threads })
    });
  } catch (e) {
    console.error('Obsidian CRM Bridge: postResult a echoue', e);
  }
}

/**
 * Derniers mails échangés avec l'adresse :
 * - recus du contact : query author (clé documentée de toutes versions)
 * - envoyés au contact : scan des dossiers "sent" de chaque compte,
 *   filtrés par destinataire (query "to" n'existe que dans les
 *   versions récentes, le scan marche partout)
 */
async function handleHistory(item) {
  const since = new Date(Date.now() - HISTORY_SINCE_MS);
  const address = String(item.address || '').toLowerCase();
  const candidates = [];
  const seen = new Set();

  // Recus de ce contact
  try {
    const page = await messenger.messages.query({ author: item.address, fromDate: since });
    for (const m of page.messages || []) {
      candidates.push({ m, direction: 'in' });
    }
  } catch (e) {
    console.error('Obsidian CRM Bridge: query author a echoue', e);
  }

  // Envoyes a ce contact : tous les dossiers "sent", tous les comptes
  try {
    const accounts = await messenger.accounts.list(true);
    const sentFolders = [];
    for (const account of accounts || []) {
      collectSentFolders(account.folders || [], sentFolders);
    }
    for (const folder of sentFolders) {
      try {
        const page = await messenger.messages.query({ folderId: folder.id, fromDate: since });
        for (const m of page.messages || []) {
          const recips = String(m.recipients || '').toLowerCase();
          if (recips.includes(address)) {
            candidates.push({ m, direction: 'out' });
          }
        }
      } catch (e) {
        console.error('Obsidian CRM Bridge: scan du dossier envoye a echoue', folder.name, e);
      }
    }
  } catch (e) {
    console.error('Obsidian CRM Bridge: accounts.list a echoue', e);
  }

  candidates.sort((a, b) => {
    const da = a.m.date && a.m.date.getTime ? a.m.date.getTime() : 0;
    const db = b.m.date && b.m.date.getTime ? b.m.date.getTime() : 0;
    return db - da;
  });

  const threads = [];
  for (const c of candidates) {
    if (threads.length >= MAX_THREADS) { break; }
    if (seen.has(c.m.id)) { continue; }
    seen.add(c.m.id);
    threads.push({
      id: c.m.id,
      date: c.m.date ? c.m.date.toISOString() : '',
      subject: c.m.subject || '(sans objet)',
      direction: c.direction
    });
  }
  console.log('Obsidian CRM Bridge: ' + threads.length + ' mails trouves avec ' + item.address);
  return threads;
}

/** Collecte récursive des dossiers de type "sent" (envoyés). */
function collectSentFolders(folder, out) {
  if (!folder) { return; }
  if (Array.isArray(folder)) {
    folder.forEach((f) => collectSentFolders(f, out));
    return;
  }
  if (folder.type === 'sent') { out.push(folder); }
  for (const sub of folder.subFolders || []) {
    collectSentFolders(sub, out);
  }
}

async function handleSend(item) {
  const isGroup = Array.isArray(item.to);

  // Fil choisi dans le modal Obsidian : réponse directe dessus
  if (item.messageId != null) {
    try {
      const tab = await messenger.compose.beginReply(item.messageId);
      await injectBody(tab, item.body);
      await focusCompose(tab);
      console.log('Obsidian CRM Bridge: reponse ouverte (fil choisi) pour ' + item.to);
      return;
    } catch (e) {
      console.error('Obsidian CRM Bridge: beginReply sur le fil choisi a echoue, repli auto', e);
    }
  }

  // Envoi groupe (plusieurs destinataires) : nouveau message direct,
  // jamais de repli sur un fil (on ne peut repondre qu'a un seul fil).
  // beginNew SANS body : en fournissant le corps directement,
  // Thunderbird n'applique pas la signature de l'identite ; on ouvre
  // la composition vide (signature inseree), puis on injecte le
  // template au-dessus, comme pour les reponses.
  if (isGroup) {
    const tab = await messenger.compose.beginNew({
      to: item.to,
      subject: item.subject || ''
    });
    await injectBody(tab, item.body);
    await focusCompose(tab);
    console.log('Obsidian CRM Bridge: nouveau message groupe ouvert (' + item.to.length + ' destinataires)');
    return;
  }

  // Sans fil choisi : le dernier mail échangé, sinon nouveau message
  let last = null;
  try {
    last = await findLatestMessage(item.to);
  } catch (e) {
    console.error('Obsidian CRM Bridge: recherche du fil a echoue', e);
  }

  if (last) {
    try {
      const tab = await messenger.compose.beginReply(last.id);
      await injectBody(tab, item.body);
      await focusCompose(tab);
      console.log('Obsidian CRM Bridge: reponse ouverte pour ' + item.to);
      return;
    } catch (e) {
      console.error('Obsidian CRM Bridge: beginReply a echoue, nouveau message', e);
    }
  }

  // Nouveau fil solo : meme raison que l'envoi groupe — beginNew sans
  // body (la signature est inseree par Thunderbird), puis injection
  const tab = await messenger.compose.beginNew({
    to: item.to,
    subject: item.subject || ''
  });
  await injectBody(tab, item.body);
  await focusCompose(tab);
  console.log('Obsidian CRM Bridge: nouveau message ouvert pour ' + item.to);
}

/** Le message le plus recent echange avec cette adresse (recu ou envoye). */
async function findLatestMessage(address) {
  const threads = await handleHistory({ address });
  if (!threads.length) { return null; }
  return { id: threads[0].id };
}

/** Injecte le corps du template au-dessus du texte cite de la reponse. */
async function injectBody(tab, body) {
  try {
    const details = await messenger.compose.getComposeDetails(tab.id);
    if (details.isPlainText) {
      await messenger.compose.setComposeDetails(tab.id, {
        plainTextBody: stripMarkdown(body || '') + '\n\n' + (details.plainTextBody || '')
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

/**
 * Best-effort : le premier plan reel est donne par le script lance par
 * Obsidian (processus au premier plan au moment du clic). Ici on
 * tente le focus direct et drawAttention (clignotement barre des
 * taches) en secours.
 */
async function focusCompose(tab) {
  try {
    if (tab && tab.windowId != null) {
      await messenger.windows.update(tab.windowId, {
        focused: true,
        drawAttention: true
      });
      return;
    }
  } catch (e) {
    console.error('Obsidian CRM Bridge: focus direct a echoue', e);
  }
  try {
    if (tab && tab.id != null) {
      await messenger.tabs.update(tab.id, { active: true });
    }
  } catch (e) { /* compose dans une fenetre dediee : rien a activer */ }
}

/**
 * Corps markdown du template -> HTML du mail :
 * - lignes vides = separation de paragraphes (comme le rendu Obsidian)
 * - retours a la ligne simples = <br> (pas un <p> par ligne, qui
 *   doublait l'interligne de chaque phrase du template)
 * - **gras** -> <strong>, *italique* -> <em>
 */
function textToHtml(text) {
  const source = String(text || '');
  if (!source.trim()) { return '<p><br></p>'; }
  return source.split(/\r?\n\s*\r?\n/).map((paragraph) => {
    let html = escapeHtml(paragraph.trim()).replace(/\r?\n/g, '<br>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return '<p>' + html + '</p>';
  }).join('');
}

/** Mode texte brut : pas de formatage possible, on retire les marqueurs. */
function stripMarkdown(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');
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
