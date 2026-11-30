# Nos adresses (prototype)

Carte partagée des lieux repérés sur Instagram, pour deux iPhone. Application web installable (PWA) : pas d'App Store.

## Ce que fait la v1
- Ajouter un lieu à partir du lien d'un post ou d'un réel Instagram (bouton « Coller »).
- Coller la légende du post : l'app y repère une adresse (ligne avec 📍, « 12 rue … », code postal + ville).
- Chercher l'adresse (OpenStreetMap / Nominatim) et choisir le bon résultat, ou placer le repère à la main sur la carte. Le repère se déplace au doigt.
- Ranger par collection (Restaurants, Bars…), filtrer, cocher « Déjà testé », ajouter une note.
- Fiche du lieu : post Instagram intégré, bouton Itinéraire (Plans d'Apple), modification, suppression.
- Vue liste, sauvegarde/import JSON.

## Deux modes
- **Mode test** (par défaut, `config.js` vide) : les données restent sur le téléphone.
- **Mode partagé** : remplir `config.js` avec un projet Supabase gratuit. Les deux comptes voient et modifient la même carte, mise à jour en direct.

## Activer le mode partagé (Supabase, gratuit)
1. Créer un compte sur supabase.com, puis un projet (région Europe).
2. SQL Editor > New query : coller le contenu de `supabase.sql`, puis Run.
3. Authentication > Users > Add user : créer vos deux comptes (e-mail + mot de passe, cocher « Auto confirm »).
4. Authentication > Sign In / Providers : désactiver « Allow new users to sign up » (personne d'autre ne peut créer de compte).
5. Project Settings > API : copier « Project URL » et la clé « anon public » dans `config.js`.

## Installer sur iPhone
L'app doit être servie en HTTPS (GitHub Pages, Netlify, Cloudflare Pages…).
1. Ouvrir l'adresse dans **Safari**.
2. Bouton Partager > « Sur l'écran d'accueil ».
3. Ouvrir l'icône « Nos adresses », se connecter (mode partagé).

## Ajouter un post depuis Instagram
Sous le post : avion en papier > « Copier le lien ». Dans l'app : « + Ajouter un post » > « Coller ».

Optionnel, Raccourci iOS dans la feuille de partage : action « Ouvrir les URL » avec `https://VOTRE-ADRESSE/?url=` suivi de l'entrée du raccourci. Limite iOS : il s'ouvre dans Safari et non dans l'app de l'écran d'accueil, donc utile seulement en mode partagé (connexion faite une fois dans Safari).

## Limites connues
- Instagram ne fournit ni les collections enregistrées ni, de façon fiable, le lieu tagué : l'adresse est confirmée à la main.
- Nominatim : usage personnel modéré, une recherche par clic.
- Si Instagram bloque l'intégration du post, le lien « Ouvrir sur Instagram » reste disponible.
