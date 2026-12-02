# Nos adresses

Carte partagée des lieux repérés sur Instagram, pour deux iPhone. Application web installable (PWA) : pas d'App Store.

## Ce que fait l'app
La liste complète des fonctionnalités, version par version, est dans [CHANGELOG.md](CHANGELOG.md).

- Ajouter un lieu à partir du lien d'un post ou d'un réel Instagram (bouton « Coller »).
- Coller la légende du post : l'app y repère une adresse (ligne avec 📍, « 12 rue … », code postal + ville).
- Chercher le lieu par son nom (Google Places) : adresse, note, photo et horaires se remplissent seuls. Ou placer le repère à la main sur la carte.
- Ranger par collection (Restaurants, Bars…), filtrer, cocher « Déjà testé », ajouter une note.
- Fiche du lieu : post Instagram intégré, bouton Itinéraire (Plans d'Apple), modification, suppression.
- Vue liste, sauvegarde/import JSON.

## Clé Google Maps (obligatoire)
1. console.cloud.google.com : créer un projet, lui associer un compte de facturation, créer un budget avec alerte.
2. Bibliothèque : activer « Maps JavaScript API » et « Places API (New) ».
3. Identifiants : créer une clé API, la restreindre aux sites `https://letseat.satria.fr/*` (et `https://icheon04.github.io/*`) et à ces deux API.
4. Gestion des cartes : créer un ID de carte (JavaScript, vectoriel).
5. Mettre la clé et l'ID de carte dans `config.js` (`googleMapsApiKey`, `googleMapId`).

## Deux modes
- **Mode test** (par défaut, `config.js` vide) : les données restent sur le téléphone.
- **Mode partagé** : remplir `config.js` avec un projet Supabase gratuit. Les deux comptes voient et modifient la même carte, mise à jour en direct.

## Activer le partage (Supabase + connexion Google)
1. supabase.com : créer un projet (région Europe).
2. SQL Editor : coller `supabase.sql`, puis Run (tables listes, membres, invitations, lieux et règles d'accès).
3. Google Cloud (même projet que la clé Maps) > Google Auth Platform : Branding, Audience « Externe » publiée, client OAuth « Application Web » avec l'origine `https://letseat.satria.fr` et l'URI de redirection `https://<projet>.supabase.co/auth/v1/callback`.
4. Supabase > Authentication > Sign In / Providers > Google : activer, coller l'ID client et le secret. Laisser les inscriptions ouvertes.
5. Supabase > Authentication > URL Configuration : Site URL `https://letseat.satria.fr`, Redirect URLs `https://letseat.satria.fr/**`.
6. Mettre le Project URL et la clé anon (ou publishable) dans `config.js`.

Chaque compte Google obtient sa liste « Mes adresses ». Réglages > Mes listes permet de créer d'autres listes et de les partager en saisissant l'e-mail Google d'une autre personne : elle rejoint la liste à sa prochaine connexion.

## Installer sur iPhone
L'app doit être servie en HTTPS (GitHub Pages, Netlify, Cloudflare Pages…).
1. Ouvrir l'adresse dans **Safari**.
2. Bouton Partager > « Sur l'écran d'accueil ».
3. Ouvrir l'icône « Nos adresses », se connecter (mode partagé).

## Ajouter un post depuis Instagram
Sous le post : avion en papier > « Copier le lien ». Dans l'app : « + Ajouter un post » > « Coller ».

### En un geste : Raccourci iOS « Let's Eat »
iOS ne laisse pas une app web apparaître dans la feuille de partage, et un Raccourci ne sait pas ouvrir l'app de l'écran d'accueil (seulement Safari, où il faudrait se reconnecter). Le Raccourci envoie donc le lien du post à la fonction Supabase `partage`, qui le range dans la table `inbox`. À la prochaine ouverture, l'app affiche « N posts envoyés depuis Instagram » : chaque post s'ouvre avec l'IA déjà lancée, et après « Ajouter » (ou « Ignorer ce post ») le suivant s'ouvre tout seul.

Installation (une fois) :
1. SQL Editor : relancer `supabase.sql` (ajoute les tables `share_keys`, `inbox` et la fonction `inbox_add`).
2. Edge Functions > Deploy a new function > Via Editor : nom `partage`, coller `supabase/functions/partage/index.ts`, Deploy. Puis **désactiver « Verify JWT »** dans ses réglages. En ligne de commande : `supabase functions deploy partage`.
3. Sur chaque iPhone : Réglages de l'app > Ajouter depuis Instagram > « Créer mon lien pour le Raccourci », « Tester », puis suivre les étapes affichées.

Autre possibilité, sans fonction Supabase : action « Ouvrir les URL » avec `https://VOTRE-ADRESSE/?url=` suivi de l'entrée du raccourci (s'ouvre dans Safari, pas dans l'app de l'écran d'accueil).

## Alerte quand on passe près d'une adresse
- **App ouverte** : un bandeau en haut de la carte montre l'adresse pas encore testée la plus proche (rayon réglable dans Réglages > À proximité : 5, 10, 15 ou 20 min à pied).
- **App fermée** : iOS ne laisse pas une app web suivre la position en arrière-plan ni créer des zones de géorepérage. On passe donc par un Raccourci iOS (automatisation) qui envoie la position à la fonction Supabase `proches` ; elle répond par le texte de la notification, ou rien s'il n'y a rien autour. Un lieu n'est signalé qu'une fois toutes les 12 heures.

Installation (une fois) :
1. SQL Editor : relancer `supabase.sql` (ajoute la table `nearby_keys` et la fonction `nearby_for_key`).
2. Edge Functions > Deploy a new function > Via Editor : nom `proches`, coller `supabase/functions/proches/index.ts`, Deploy. Puis dans les réglages de la fonction, **désactiver « Verify JWT »** (le Raccourci n'est pas connecté avec Google : c'est le lien personnel qui sert de clé). En ligne de commande : `supabase functions deploy proches` (lit `supabase/config.toml`).
3. Dans l'app : Réglages > À proximité > « Activer la notification app fermée », « Tester ici », puis suivre les étapes affichées pour créer l'automatisation dans l'app Raccourcis.

## Limites connues
- Instagram ne fournit ni les collections enregistrées ni, de façon fiable, le lieu tagué : l'adresse est confirmée à la main.
- Les infos Google (photo, note, horaires) sont rechargées à l'ouverture de chaque fiche : seuls l'identifiant Google du lieu, le nom, l'adresse et la position sont enregistrés.
- Si Instagram bloque l'intégration du post, le lien « Ouvrir sur Instagram » reste disponible.
