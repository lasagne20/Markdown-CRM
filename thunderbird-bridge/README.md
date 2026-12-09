# Obsidian CRM Bridge (Thunderbird)

Extension Thunderbird qui reçoit les commandes d'envoi de mail du plugin
Obsidian `obsidian-CRM` (commande Ctrl+M « Envoyer un mail au contact
courant »).

## Principe

- Le plugin Obsidian CRM fait tourner un serveur HTTP local sur
  `127.0.0.1:4590` et y met en file les commandes `{ to, subject, body }`.
- Cette extension la sonde toutes les 1,5 s :
  - un mail existe déjà avec ce contact (reçu ou envoyé, le plus récent)
    → **vraie réponse dans le fil** (`compose.beginReply`, entêtes
    `In-Reply-To`/`References` corrects), corps du template injecté
    au-dessus du texte cité ;
  - aucun historique → nouveau message pré-rempli (`compose.beginNew`).

## Build du .xpi

Depuis la racine de Markdown CRM :

```
npm run build:bridge
```

Produit `thunderbird-bridge/obsidian-crm-bridge.xpi` (zip de
`manifest.json` + `background.js`). Puis copier le `.xpi` dans le dossier
du plugin obsidian-CRM.

## Installation (une seule fois, permanente)

1. Thunderbird → Outils → Modules complémentaires et thèmes.
2. Roue dentée (en haut à droite) → **Installer un module depuis un
   fichier...**.
3. Choisir `obsidian-crm-bridge.xpi` → confirmer l'installation.

Thunderbird copie l'extension dans son profil : elle survit aux
redémarrages. Pas de signature requise pour un usage personnel.

## Mise à jour

Réinstaller le `.xpi` par-dessus (même manipulation) uniquement si le
pont change. La logique métier vit côté Obsidian — cette extension ne
fait qu'ouvrir la réponse et injecter le texte.
