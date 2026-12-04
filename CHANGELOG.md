# Historique des versions

Toutes les fonctionnalités de Let's Eat, version par version. La plus récente est en haut.

## 1.6.0 (04/12/2026)

### Une IA beaucoup moins chère
- L'IA qui lit les légendes Instagram passe de Claude Opus 5.5 à **Claude Haiku 5.5**, un modèle environ 40 fois moins cher, largement suffisant pour repérer des noms de restaurants et des adresses dans un texte ou une capture.
- L'enquête sur le web (quand Google ne trouve pas un lieu) se lance moins souvent : seulement si Google ne trouve rien, trouve un nom différent, ou si l'IA ne connaît pas la ville. Avant, elle partait aussi pour les lieux que Google avait pourtant bien trouvés.
- Chaque enquête fait au plus 2 recherches web au lieu de 3 (chaque recherche coûte 1 centime).
- Résultat attendu : plusieurs fois moins cher. La lecture de la légende ne coûte presque plus rien ; ce qui reste, ce sont surtout les recherches web (1 centime chacune), d'où les deux changements ci-dessus.
- Pour revenir à un modèle plus puissant sans changer le code, on peut ajouter dans Supabase le secret CLAUDE_MODEL (lecture de la légende) ou CLAUDE_MODEL_ENQUETE (enquête web), par exemple « claude-sonnet-5-5 ».

## 1.5.0 (03/12/2026)

### Catégories entièrement personnalisables, propres à chaque liste
- Chaque liste a sa propre rubrique « Catégories », partagée avec les personnes de la liste. On l'ouvre avec la pastille « ✎ Modifier » au bout des filtres, « ✎ Gérer » dans le formulaire d'un lieu, ou Réglages > Catégories.
- Pour chaque catégorie : changer le nom, l'icône de la pastille (un emoji, deux lettres ou une image de la photothèque) et la couleur. Un aperçu montre la pastille avant d'enregistrer.
- Supprimer une catégorie (avec confirmation) : ses lieux restent sur la carte, sans catégorie.
- Fusionner deux catégories : il suffit de renommer l'une avec le nom de l'autre.
- Changer l'ordre avec les flèches : c'est l'ordre des filtres sur la carte.
- Le nombre de lieux s'affiche à côté de chaque catégorie.
- Classement automatique : chaque catégorie peut être reliée à un type de lieu Google (restaurant, dessert, bar…). À l'ajout, l'app choisit seulement parmi les catégories de la liste, jamais une catégorie qui n'existe pas.
- Les catégories actuelles sont reprises automatiquement à la première ouverture, avec leur emoji et leur couleur.
- Choisir « aucune catégorie » à la main pour un lieu est respecté : le classement automatique n'y touche plus.

## 1.4.0 (03/12/2026)

- Correctif : changer la catégorie d'un lieu s'enregistre maintenant à coup sûr. Avant, si la base n'avait pas encore la colonne « category » (ou après une petite erreur réseau), le changement était ignoré sans prévenir. L'app range maintenant la catégorie dans l'ancienne colonne des collections tant que la nouvelle n'existe pas.
- Nouvelle fenêtre « Catégories » pour les gérer : renommer une catégorie (tous ses lieux suivent, renommer vers un nom existant fusionne les deux) et en créer une nouvelle. On l'ouvre avec la pastille « ✎ Modifier » au bout des filtres, ou dans Réglages > Catégories.
- Dans le formulaire d'un lieu, « ✎ Renommer » est toujours visible à côté de « + Nouvelle ».
- Un lieu qui n'avait qu'une ancienne collection la garde comme catégorie.

## 1.3.0 (03/12/2026)

- Les collections disparaissent : il n'y a plus qu'une seule façon de ranger les lieux, la **Catégorie**, et une seule ligne de filtres sur la carte.
- Les catégories sont modifiables, directement dans le formulaire d'ajout ou de modification d'un lieu : « + Nouvelle » pour en créer une, « ✎ Renommer » pour changer le nom de celle choisie (tous ses lieux suivent). On peut mettre un emoji au début du nom, il s'affiche dans le repère.
- Une catégorie de base renommée (par exemple « Desserts » devenue « Sucré ») reste choisie automatiquement pour les nouveaux lieux du même type.
- Les repères et la liste prennent la couleur de la catégorie.
- Nouvelle pastille « Cacher les testés » au début des filtres : masque les lieux déjà testés sur la carte et dans la liste. Le choix est gardé à la prochaine ouverture.
- Les anciennes collections restent enregistrées dans la base, mais ne sont plus affichées.

## 1.2.0 (03/12/2026)

- Le bouton Réglages en haut à droite affiche maintenant la photo de profil du compte Google.
- Sans photo de profil (ou si elle ne charge pas), il affiche l'initiale du prénom, comme avant.

## 1.1.0 (03/12/2026)

### Catégories de lieu
- Chaque lieu a maintenant une catégorie : 🍽️ Restaurants, 🍰 Desserts, ☕ Cafés, 🍸 Bars, 🎡 Activités, 🛍️ Boutiques, 🛏️ Hôtels ou 📍 Autres.
- Nouvelle ligne de pastilles sur la carte pour filtrer par catégorie. Elle se combine avec le filtre par collection (par exemple : les desserts de la collection « Week-end Lyon »).
- La catégorie est choisie toute seule à l'ajout, d'après le type du lieu sur Google (glacier, musée, bar…), même quand l'IA ajoute plusieurs lieux d'un post. On peut la changer à la main dans le formulaire.
- Les lieux déjà enregistrés reçoivent leur catégorie automatiquement à l'ouverture de l'app.
- L'emoji de la catégorie s'affiche dans le repère sur la carte et dans la liste, la catégorie sur la fiche du lieu.
- La recherche trouve aussi les lieux par catégorie (taper « dessert », par exemple).
- Les collections proposées par défaut ne sont plus des types de lieu (Favoris, Week-end…), pour ne pas faire doublon avec les catégories.

## 1.0.0 (03/12/2026)

Première version complète, telle qu'elle tourne sur https://letseat.satria.fr.

### L'application
- Application web installable sur iPhone (« Sur l'écran d'accueil » depuis Safari), sans App Store, avec une icône et un écran plein.
- Interface façon iPhone, en mode clair et sombre.
- Adresse propre : letseat.satria.fr (hébergée sur GitHub Pages, en HTTPS).
- Guide d'utilisation affiché à la première ouverture, puis toujours disponible dans Réglages, rubrique « Aide ».
- Numéro de version affiché en bas des Réglages.

### Carte et lieux
- Carte Google Maps en plein écran, avec un repère coloré par collection.
- Recherche d'un lieu par son nom (Google Places) : adresse, note Google, horaires et photo se remplissent tout seuls. On peut aussi placer le repère à la main.
- Fiche de chaque lieu : photo, adresse, horaires, post Instagram intégré, note perso, bouton Itinéraire, lien Google Maps, modification et suppression.
- Collections (Restaurants, Bars…) avec filtres, recherche dans ses adresses et vue en liste.
- Case « Déjà testé » pour séparer les lieux faits de ceux à essayer.
- Position actuelle : point bleu suivi en continu, avec cercle de précision.
- Sauvegarde : copier toutes les adresses et les réimporter.

### Comptes et partage
- Connexion avec son compte Google (via Supabase), données sauvegardées en ligne.
- Chaque personne a sa liste « Mes adresses » et peut en créer d'autres.
- Partage d'une liste par e-mail Google : l'invité la rejoint à sa prochaine connexion. Les changements s'affichent en direct chez tout le monde.

### Ajouter un post Instagram avec l'IA
- Coller le lien d'un post ou d'un réel Instagram, puis sa légende : l'IA trouve tous les lieux cités, pas seulement le premier.
- Chaque lieu trouvé reçoit un niveau de confiance (Sûr, Probable, Incertain), avec d'autres propositions Google si besoin. On coche ceux à garder.
- Capture d'écran du post : l'IA lit le lieu tagué, le compte et l'enseigne.
- Quand la légende ne donne pas d'adresse claire, l'IA enquête sur le web (compte, marque, site) pour retrouver le lieu.
- Un lieu déjà enregistré est signalé pour éviter les doublons.
- Bandeau de chargement qui dit ce que l'IA est en train de faire.

### Raccourci iOS « Let's Eat »
- Depuis Instagram, bouton Partager puis « Let's Eat » : le post est envoyé à l'app sans l'ouvrir.
- File d'attente jusqu'à 200 posts par personne, sans expiration, doublons fusionnés.
- À l'ouverture, l'app affiche « N posts envoyés depuis Instagram » et les traite un par un, IA déjà lancée.

### Alertes de proximité
- Bandeau dans l'app quand une adresse pas encore testée est à quelques minutes à pied (5, 10, 15 ou 20 min, au choix).
- App fermée : un Raccourci iOS envoie une notification, au plus une fois toutes les 12 heures par lieu.
