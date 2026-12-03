/* Catégories de lieu (Restaurants, Desserts, Cafés… et celles qu'on crée) : devinées depuis le type Google Places ou le nom. */
(function () {
  'use strict';

  const LIST = [
    { id: 'restaurant', label: 'Restaurants', emoji: '🍽️', color: '#e8590c' },
    { id: 'dessert', label: 'Desserts', emoji: '🍰', color: '#d6336c' },
    { id: 'cafe', label: 'Cafés', emoji: '☕', color: '#a0522d' },
    { id: 'bar', label: 'Bars', emoji: '🍸', color: '#7048e8' },
    { id: 'activite', label: 'Activités', emoji: '🎡', color: '#0ca678' },
    { id: 'boutique', label: 'Boutiques', emoji: '🛍️', color: '#1c7ed6' },
    { id: 'hotel', label: 'Hôtels', emoji: '🛏️', color: '#1098ad' },
    { id: 'autre', label: 'Autres', emoji: '📍', color: '#868e96' },
  ];
  const BY_ID = Object.fromEntries(LIST.map((c) => [c.id, c]));

  // Types Google Places (https://developers.google.com/maps/documentation/places/web-service/place-types),
  // testés dans cet ordre : un « dessert_restaurant » est un dessert, un « bar_and_grill » un restaurant.
  const TYPE_RULES = [
    ['dessert', /ice_cream|dessert|bakery|pastry|patisserie|donut|cake|confection|chocolate|candy|cookie|creperie/],
    ['cafe', /^(cafe|coffee_shop|coffee_roastery|tea_house|tea_store|juice_shop|internet_cafe|cat_cafe|dog_cafe)$/],
    ['restaurant', /restaurant|bar_and_grill|food_court|meal_takeaway|meal_delivery|sandwich_shop|deli|diner|bistro|brasserie|steak_house|pizzeria|cafeteria|snack_bar|food$/],
    ['bar', /(^|_)bar$|^pub$|wine_bar|cocktail|night_club|brewery|winery|beer|lounge|karaoke/],
    ['hotel', /lodging|hotel|motel|hostel|inn$|bed_and_breakfast|resort|guest_house|campground|camping|cottage|private_guest_room/],
    ['activite', /tourist_attraction|museum|gallery|park(?!ing)|zoo|aquarium|theater|theatre|cinema|movie|bowling|amusement|escape|spa$|sauna|massage|wellness|gym|fitness|sports|stadium|arena|beach|hiking|landmark|monument|church|temple|mosque|synagogue|castle|palace|observation|garden|plaza|marina|ski|golf|climbing|swimming|casino|concert|event_venue|cultural|historical|visitor_center|playground|water_park|botanical|library|national_park|adventure|tour_agency|cooking_school|art_studio/],
    ['boutique', /store|shop|market|mall|boutique|florist|book|jewelry|clothing|shoe|furniture|gift/],
  ];
  function fromTypes(primary, types) {
    const all = [primary, ...(types || [])].filter(Boolean).map(String);
    for (const t of all) for (const [id, re] of TYPE_RULES) if (re.test(t)) return id;
    return all.length ? 'autre' : null;
  }

  // Sans type Google : on devine d'après le nom du lieu ou de sa collection.
  const WORD_RULES = [
    ['dessert', /glac(e|ier)|gelat|p[aâ]tiss|dessert|cr[eê]pe|gaufre|cookie|donut|chocolat|boulang|cake|bubble ?tea|churros|mochi|sweet/],
    ['cafe', /\bcaf[eé]s?(?![a-zà-ÿ])|coffee|salon de th|\btea\b|brunch|torr[eé]facteur/],
    ['bar', /\bbars?\b|\bpubs?\b|cocktail|\bcave\b|\bvins?\b|wine|bi[eè]re|beer|rooftop|club|speakeasy/],
    ['restaurant', /restau|resto|bistro|brasserie|pizz|burger|sushi|ramen|trattoria|cantine|kitchen|grill|food|tacos|bouillon|cuisine|izakaya|osteria|street ?food|d[iî]ner|d[eé]jeuner/],
    ['hotel', /h[oô]tel|hostel|auberge|airbnb|g[iî]te|chambre d'h[oô]tes|logement|dormir/],
    ['activite', /mus[eé]e|museum|\bparc\b|park|expo|galerie|spa\b|hammam|escape|bowling|cin[eé]ma|th[eé][aâ]tre|plage|beach|rando|activit|visite|[aà] visiter|balade|jardin|ch[aâ]teau|concert|atelier|karting|piscine|vue|panorama/],
    ['boutique', /boutique|shop|concept store|march[eé]|librairie|fleur|friperie|vintage|shopping/],
  ];
  function fromWords(...texts) {
    for (const raw of texts) {
      const s = String(raw || '').toLowerCase();
      if (!s) continue;
      for (const [id, re] of WORD_RULES) if (re.test(s)) return id;
    }
    return null;
  }

  // Les catégories sont enregistrées par leur nom (« Desserts », « Brunch »…), modifiable par l'utilisateur.
  // Les noms de base ont un emoji et une couleur ; un nom perso peut commencer par son propre emoji.
  const PALETTE = ['#e8590c', '#7048e8', '#d6336c', '#1c7ed6', '#0ca678', '#f59f00', '#c2255c', '#1098ad', '#5c940d', '#ae3ec9'];
  const EMOJI_RE = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:[️‍⃣]|\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u;
  const BY_LABEL = Object.fromEntries(LIST.map((c) => [c.label.toLowerCase(), c]));
  const label = (id) => (id && BY_ID[id] ? BY_ID[id].label : null);
  // Valeur enregistrée → nom affiché (la v1.1.0 enregistrait un identifiant : « dessert »).
  const name = (v) => { const s = String(v || '').trim(); return s ? (label(s) || s) : null; };
  function info(n) {
    if (!n) return { name: null, text: '', emoji: '', color: '#8e8e93' };
    const m = n.match(EMOJI_RE);
    const text = m ? n.slice(m[0].length) : n;
    const base = BY_LABEL[text.toLowerCase()];
    const emoji = m ? m[1] : base ? base.emoji : (BY_ID[fromWords(n)] || {}).emoji || '';
    let color = base ? base.color : null;
    if (!color) { let h = 0; for (const c of n.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; color = PALETTE[h % PALETTE.length]; }
    return { name: n, text, emoji, color, label: emoji ? `${emoji} ${text}` : n };
  }

  window.LE_CATEGORIES = {
    defaults: LIST.map((c) => c.label),
    bases: LIST.map((c) => ({ id: c.id, label: c.label, emoji: c.emoji, color: c.color })),
    palette: PALETTE,
    order: (n) => { const i = LIST.findIndex((c) => c.label.toLowerCase() === String(n).toLowerCase()); return i < 0 ? 100 : i; },
    name,
    info,
    // Type de base (restaurant, dessert…) d'après Google, sinon d'après le nom ou l'ancienne collection.
    classifyId(primary, types, p) {
      const t = fromTypes(primary, types);
      return !t || t === 'autre' ? (fromWords(p && p.collection, p && p.name) || t) : t;
    },
    guessId: (p) => (p ? fromWords(p.collection, p.name) : null),
    // Type de base que représente un nom de catégorie (« Desserts », « Glaces », « 🍕 Restos »…).
    baseOf(n) {
      if (!n) return null;
      const t = info(n).text.toLowerCase();
      return (BY_LABEL[t] && BY_LABEL[t].id) || fromWords(t);
    },
  };
})();
