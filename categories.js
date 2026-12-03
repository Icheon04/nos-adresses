/* Catégories de lieu (Restaurant, Dessert, Café…) : liste fixe, devinée depuis le type Google Places ou le nom. */
(function () {
  'use strict';

  const LIST = [
    { id: 'restaurant', label: 'Restaurants', emoji: '🍽️' },
    { id: 'dessert', label: 'Desserts', emoji: '🍰' },
    { id: 'cafe', label: 'Cafés', emoji: '☕' },
    { id: 'bar', label: 'Bars', emoji: '🍸' },
    { id: 'activite', label: 'Activités', emoji: '🎡' },
    { id: 'boutique', label: 'Boutiques', emoji: '🛍️' },
    { id: 'hotel', label: 'Hôtels', emoji: '🛏️' },
    { id: 'autre', label: 'Autres', emoji: '📍' },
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

  window.LE_CATEGORIES = {
    list: LIST,
    get: (id) => BY_ID[id] || null,
    valid: (id) => !!BY_ID[id],
    fromTypes,
    // Type Google d'abord ; s'il ne dit rien d'utile, le nom ou la collection.
    classify(primary, types, p) {
      const t = fromTypes(primary, types);
      return !t || t === 'autre' ? (fromWords(p && p.collection, p && p.name) || t) : t;
    },
    // Collection d'abord (« Restaurants », « Bars »…), puis le nom du lieu.
    guess: (p) => (p ? fromWords(p.collection, p.name) : null),
  };
})();
