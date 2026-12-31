---
name: release
description: >-
  Publie une nouvelle version du plugin obsidian-CRM : doc, bump de version, changelog, build, commit, tag, push GitHub et création de la release avec assets (store officiel + BRAT).
---

# release

Processus complet de publication d'une version du plugin **obsidian-CRM** (repo GitHub : `lasagne20/obsidian-CRM`).

Dossier du plugin :
```
C:\Users\leodu\Documents\1 - Pro\Test plugin obsidian\.obsidian\plugins\markdown-crm
```

## Prérequis

- Tout le code à publier est **commité** dans le plugin (git status propre sur les sources)
- La lib `markdown-crm` est déjà à jour dans `node_modules` (voir skill `start`) et le build passe : `npm run build`
- Connaître la version cible (ex. 1.0.4 → 1.0.5) et le contenu du changelog

## Étapes

### 0. Documentation (obligatoire, avant le bump)

Lister les changelog des commits depuis le dernier tag (`git log --oneline <dernier tag>..HEAD`) et vérifier que la doc les couvre :

- `README.md` : liste des features (section Rich Interface etc.), installation
- `docs/User-Guide.md` : chaque widget display et chaque option de config nouvelle doit y figurer avec un exemple (config YAML courte)

Si la version ajoute un widget, une option de config ou change un comportement utilisateur → mettre à jour la doc AVANT le bump. Les fichiers modifiés sont commités avec la release (étape 4).

### 0 bis. Validation Obsidian — store communautaire (obligatoire, avant le bump)

Références officielles : Developer policies (docs.obsidian.md/Developer+policies), Plugin guidelines (docs.obsidian.md → Plugins/Releasing/Plugin guidelines), et la validation automatique de la soumission (obsidianmd/obsidian-releases, workflow validate-plugin-entry.yml). Auditer le diff depuis le dernier tag (`git diff <dernier tag>..HEAD -- src main.ts`) :

**Appels réseau (point le plus contrôlé)**
- Uniquement après une action utilisateur (clic bouton, ouverture d'un onglet/rendu demandé) — jamais de polling/timeout automatique
- Passer par `requestUrl` d'Obsidian quand c'est possible (intégrations) ; `fetch` direct accepté pour les API publiques
- Résultats mis en cache quand la même requête se répète entre les rendus (ex. géocoding Nominatim : cache de session dans DynamicMap)
- Erreurs réseau gérées silencieusement (pas de crash), pas de donnée utilisateur envoyée ailleurs que le service explicitement configuré

**Fichiers**
- Écritures uniquement DANS le vault (updateLinksOnRename, fusions data : OK)
- Aucune écriture hors vault, aucun accès disque direct contournant l'API Obsidian

**Code**
- Pas d'usage de l'app global (`window.app`) : uniquement `this.app`
- Pas de `console.log` de debug dans le code publié (warnings/erreurs seulement)
- Pas d'eval, pas d'innerHTML sur du contenu non maîtrisé

**Styles (styles.css du plugin)**
- Auditer `git diff <dernier tag>..HEAD -- styles.css` : chaque NOUVEAU sélecteur doit être scopé sous un conteneur du plugin (`.crm-custom-display`, `.block-language-crm-display`, `.crm-quote-modal`, `.crm-prompt-buttons`, `.crm-data-table-container`, classes `.metadata-object-*` / `.metadata-line` qui sont propres à la lib, etc.)
- AUCUN sélecteur global qui stylle toute l'app : `button`, `input`, `.mod-cta`, `.modal`, `.workspace`, `.suggestion`, classes cœur d'Obsidian stylées sans préfixe conteneur — c'est le type de fuite que la validation du store signale (un `button.mod-cta` global redéfinissait tous les boutons CTA de l'app)
- NE JAMAIS copier un styles.css depuis la lib (elle n'en a pas) : appliquer uniquement les règles ajoutées/modifiées dans celui du plugin (divergence assumée)
- Toute classe rendue par la lib (grep `classList.add` dans src/) doit avoir sa règle dans styles.css
- Grep de contrôle : `grep -nE "^(button|input|body|html|\*|\.mod-|\.workspace|\.modal)" styles.css` → vide (hors commentaires)

**Mécanique de soumission (déjà connue, re-vérifier)**
- Tag de release = version du manifest.json, SANS préfixe « v »
- `main.js` à la racine du repo, `manifest.json` valide (id sans « obsidian », description finissant par une ponctuation), `versions.json` à jour

Tout écart → corriger avant le bump et re-passer les tests (`npm test` lib + plugin, `npx tsc --noEmit`).

### 1. Bump de version

```bash
cd "C:\Users\leodu\Documents\1 - Pro\Test plugin obsidian\.obsidian\plugins\markdown-crm"
npm version <X.Y.Z> --no-git-tag-version
npm run version   # met à jour manifest.json + versions.json via version-bump.mjs
```

Vérifier : `grep version manifest.json` et `cat versions.json`.

### 2. Changelog

Ajouter la section au début de `CHANGELOG.md` (format Keep a Changelog, date du jour) :

```markdown
## [<X.Y.Z>] - <AAAA-MM-JJ>

### ✨ Added / 🐛 Fixed
- ...
```

### 3. Build et dossier release/

```bash
npm run build
cp main.js release/main.js
cp manifest.json release/manifest.json
cp CHANGELOG.md release/CHANGELOG.md
```

(`release/styles.css` : le copier seulement si le CSS a changé)

### 4. Commit et tag

⚠️ **Le tag n'a PAS de préfixe « v »** (`1.1.3`, pas `v1.1.3`) : le store communautaire Obsidian fait correspondre le tag de la release avec la version du manifest.json et rejette un préfixe « v ».

```bash
git add -A
git commit -m "<type>: <résumé> (v<X.Y.Z>)"
git tag -a <X.Y.Z> -m "<X.Y.Z>: <résumé>"
```

### 4 bis. VALIDATION UTILISATEUR (obligatoire)

**Avant de pousser le tag et de créer la release : présenter l'état à l'utilisateur et attendre son feu vert explicite.** Préparer tout (bump, changelog, build, assets release/), puis demander. Ne jamais pousser ni créer la release de sa propre initiative.

### 5. Push (demander l'autorisation utilisateur)

```bash
git push origin main --follow-tags
```

Ne pas pousser sur le remote `serveur` (Synology) sans demande explicite.

### 6. Créer la release GitHub (avec assets)

⚠️ **Un tag seul ne suffit pas** : la mise à jour du store communautaire Obsidian ET de BRAT lit la release GitHub correspondant à la version du manifest — la release avec ses assets est indispensable pour que la mise à jour soit proposée.

Pas de `gh` CLI sur cette machine. Utiliser le script versionné du plugin :

```
scripts/create_release.py
```

(dans le repo obsidian-CRM, à côté de `version-bump.mjs`)

Il extrait automatiquement la section `## [<X.Y.Z>]` du CHANGELOG.md comme description, crée la release et uploade les 3 assets (`main.js`, `manifest.json`, `styles.css`). Idempotent : si la release existe déjà, il complète seulement les assets manquants.

Exécution depuis la racine du plugin :

```bash
export GH_TOKEN=$(printf "protocol=https\nhost=github.com\n" | git credential fill 2>/dev/null | grep "^password=" | cut -d= -f2)
python scripts/create_release.py <X.Y.Z>
```

Note : l'extraction du token et l'appel API déclenchent la confirmation utilisateur du mécanisme d'approbation — c'est normal, relancer.

### 7. Vérification

- La release apparaît sur https://github.com/lasagne20/obsidian-CRM/releases avec les 3 assets (main.js, manifest.json, styles.css)
- Optionnel : zip de distribution dans `github-release/obsidian-crm-v<X.Y.Z>.zip` (PowerShell Compress-Archive de release/main.js, manifest.json, styles.css, CHANGELOG.md)
- Côté utilisateur : dans le vault avec BRAT, lancer **"BRAT: Check for updates to all beta plugins"**

## Points d'attention

- BRAT compare la version de la release GitHub avec celle du manifest installé → la release doit exister et sa version doit être strictement supérieure
- Dans le vault de dev, le plugin est le dossier source lui-même : BRAT n'y propose jamais de mise à jour (déjà à jour par définition)
- `npm run version` fait aussi `git add manifest.json versions.json` : le commit de l'étape 4 inclut ces fichiers
- Si l'API échoue avec 422, vérifier qu'une release n'existe pas déjà pour ce tag (l'étape 6 ne crée pas les doublons mais le script ne gère pas l'idempotence)
