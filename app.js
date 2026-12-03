/* Nos adresses : carte partagée des lieux repérés sur Instagram (Google Maps + Places). */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const svgCheck = '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>';
  const svgPin = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  const svgChev = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

  // ---------- Stockage : local (ce téléphone) ou partagé (Supabase) ----------
  const LOCAL_KEY = 'nos-adresses.places.v1';
  const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;
  const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (e) { return []; } };
  const writeLocal = (a) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(a)); } catch (e) { throw new Error('stockage du téléphone indisponible'); } };

  const LIST_KEY = 'nos-adresses.list.v1';
  const store = {
    mode: sb ? 'shared' : 'local',
    session: null,
    lists: [],
    listId: null,
    async init() {
      if (!sb) return;
      const { data } = await sb.auth.getSession();
      this.session = data.session;
      if (this.session) await this.loadLists();
      sb.auth.onAuthStateChange(async (ev, s) => {
        const changed = (s && s.user.id) !== (this.session && this.session.user.id);
        this.session = s;
        if (!changed) return;
        if (s) await this.loadLists(); else { this.lists = []; this.listId = null; }
        refresh(true); renderAccount(); loadInbox();
      });
    },
    get ready() { return this.mode === 'local' || (!!this.session && !!this.listId); },
    get who() { return this.session ? this.session.user.email : ''; },
    get avatar() { const m = this.session && this.session.user.user_metadata; return (m && (m.avatar_url || m.picture)) || ''; },
    get firstName() { const m = this.session && this.session.user.user_metadata; return (m && (m.given_name || m.full_name || m.name)) || ''; },
    get list() { return this.lists.find((l) => l.id === this.listId) || null; },
    // Accepte les invitations reçues, crée une première liste si besoin, choisit la liste active.
    async loadLists() {
      try { await sb.rpc('accept_invites'); } catch (e) { /* facultatif */ }
      let { data, error } = await sb.from('lists').select('*').order('created_at');
      this.listError = null;
      if (error) { this.listError = error.message; toast('Listes indisponibles : ' + error.message); return; }
      if (!data.length) {
        const r = await sb.from('lists').insert({ name: 'Mes adresses' }).select().single();
        if (r.error) { this.listError = r.error.message; toast('Création de la liste impossible : ' + r.error.message); return; }
        data = [r.data];
      }
      this.lists = data;
      let saved = null; try { saved = localStorage.getItem(LIST_KEY); } catch (e) { /* rien */ }
      this.listId = (data.find((l) => l.id === saved) || data[0]).id;
    },
    setList(id) {
      this.listId = id; try { localStorage.setItem(LIST_KEY, id); } catch (e) { /* rien */ }
    },
    async createList(name) {
      const { data, error } = await sb.from('lists').insert({ name }).select().single();
      if (error) throw error;
      this.lists.push(data); this.setList(data.id); return data;
    },
    async renameList(name) {
      const { error } = await sb.from('lists').update({ name }).eq('id', this.listId);
      if (error) throw error;
      this.list.name = name;
    },
    async members() {
      const [m, i] = await Promise.all([
        sb.from('list_members').select('user_id,email,role').eq('list_id', this.listId),
        sb.from('list_invites').select('email').eq('list_id', this.listId),
      ]);
      if (m.error) throw m.error;
      return { members: m.data || [], invites: (i.data || []).map((x) => x.email) };
    },
    async invite(email) {
      const { error } = await sb.from('list_invites').insert({ list_id: this.listId, email: email.toLowerCase() });
      if (error && error.code !== '23505') throw error;
    },
    async cancelInvite(email) {
      const { error } = await sb.from('list_invites').delete().eq('list_id', this.listId).eq('email', email);
      if (error) throw error;
    },
    async leaveList() {
      const { error } = await sb.from('list_members').delete().eq('list_id', this.listId).eq('user_id', this.session.user.id);
      if (error) throw error;
      await this.loadLists();
    },
    async list_() {
      if (this.mode === 'local') return readLocal();
      if (!this.session || !this.listId) return [];
      const { data, error } = await sb.from('places').select('*').eq('list_id', this.listId).order('created_at', { ascending: false });
      if (error) throw error;
      if (data.length && !('category' in data[0])) this.noCategory = true;
      return data;
    },
    async save(p) {
      if (this.mode === 'local') {
        const all = readLocal(); const i = all.findIndex((x) => x.id === p.id);
        if (i >= 0) all[i] = p; else all.unshift(p);
        writeLocal(all); return p;
      }
      const row = { ...p, list_id: p.list_id || this.listId, added_by: p.added_by || this.who };
      // Base pas encore mise à jour (colonne « category » absente) : la catégorie va dans l'ancienne
      // colonne « collection », qui n'est plus affichée. Rien n'est perdu quand la colonne est ajoutée.
      const noCat = (r) => { const { category, ...rest } = r; return { ...rest, collection: category || null }; };
      let { data, error } = await sb.from('places').upsert(this.noCategory ? noCat(row) : row).select().single();
      if (error && !this.noCategory && /category/i.test(error.message || '')) {
        this.noCategory = true;
        ({ data, error } = await sb.from('places').upsert(noCat(row)).select().single());
      }
      if (error) throw error;
      return data;
    },
    async renameCategory(ids, category) {
      if (!ids.length) return;
      if (this.mode === 'local') {
        const all = readLocal(); all.forEach((x) => { if (ids.includes(x.id)) x.category = category; }); writeLocal(all);
        return;
      }
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await sb.from('places').update(this.noCategory ? { collection: category } : { category }).in('id', ids.slice(i, i + 100));
        if (error) throw error;
      }
    },
    async setCategory(id, category) {
      if (this.mode === 'local') {
        const all = readLocal(); const x = all.find((y) => y.id === id);
        if (x) { x.category = category; writeLocal(all); }
        return;
      }
      const { error } = await sb.from('places').update(this.noCategory ? { collection: category } : { category }).eq('id', id);
      if (error) throw error;
    },
    async setVisited(id, visited) {
      if (this.mode === 'local') {
        const all = readLocal(); const x = all.find((y) => y.id === id);
        if (x) { x.visited = visited; writeLocal(all); }
        return;
      }
      const { error } = await sb.from('places').update({ visited }).eq('id', id);
      if (error) throw error;
    },
    async remove(id) {
      if (this.mode === 'local') { writeLocal(readLocal().filter((x) => x.id !== id)); return; }
      const { error } = await sb.from('places').delete().eq('id', id);
      if (error) throw error;
    },
    // Catégories de la liste (table list_categories). Sans cette table : gardées sur ce téléphone.
    catKey() { return 'nos-adresses.cats.v1.' + (this.mode === 'local' ? 'local' : this.listId); },
    readCatsLocal() { try { return JSON.parse(localStorage.getItem(this.catKey()) || '[]'); } catch (e) { return []; } },
    writeCatsLocal(a) { try { localStorage.setItem(this.catKey(), JSON.stringify(a)); } catch (e) { /* rien */ } },
    async cats_() {
      if (this.mode === 'local' || this.noCatTable) return this.readCatsLocal().sort((a, b) => a.position - b.position);
      if (!this.session || !this.listId) return [];
      const { data, error } = await sb.from('list_categories').select('*').eq('list_id', this.listId).order('position');
      if (error) {
        if (/list_categories|relation|schema cache|does not exist/i.test(error.message || '')) { this.noCatTable = true; return this.cats_(); }
        throw error;
      }
      return data;
    },
    async catSave(c) {
      if (this.mode === 'local' || this.noCatTable) {
        const all = this.readCatsLocal(); const i = all.findIndex((x) => x.id === c.id);
        if (i >= 0) all[i] = c; else all.push(c);
        this.writeCatsLocal(all); return c;
      }
      const { data, error } = await sb.from('list_categories').upsert({ ...c, list_id: this.listId }).select().single();
      if (error) throw error;
      return data;
    },
    async catRemove(id) {
      if (this.mode === 'local' || this.noCatTable) { this.writeCatsLocal(this.readCatsLocal().filter((x) => x.id !== id)); return; }
      const { error } = await sb.from('list_categories').delete().eq('id', id);
      if (error) throw error;
    },
    subscribe(cb, cbCats) {
      if (!sb) return;
      sb.channel('places-live').on('postgres_changes', { event: '*', schema: 'public', table: 'places' }, cb).subscribe();
      sb.channel('cats-live').on('postgres_changes', { event: '*', schema: 'public', table: 'list_categories' }, cbCats).subscribe();
    },
  };

  // ---------- État ----------
  let places = [];
  let query = '';
  let picking = false;
  let current = null;
  let G = null;             // bibliothèques Google chargées
  let map = null;
  let markers = new Map();  // id -> marker
  let draftMarker = null;
  let draft = null;         // {lat, lng, place_id?, name?, address?, photo?, rating?, ratingCount?}
  let sessionToken = null;
  let catFilter = null;     // catégorie filtrée sur la carte ('none' = sans catégorie)
  let selectedCat = null;   // catégorie choisie dans le formulaire
  let catTouched = false;   // choisie à la main : ne plus la remplacer automatiquement
  const CAT = window.LE_CATEGORIES;

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(16) + Math.random().toString(16).slice(2));
  const hasPos = (p) => typeof p.lat === 'number' && typeof p.lng === 'number';
  // ----- Catégories de la liste : { id, name, icon_kind: emoji|letters|image, icon, color, base, position } -----
  let cats = [];
  const sameCat = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const plain = (n) => CAT.info(CAT.name(n)).text; // « 🧁 Sucré » → « Sucré », « dessert » → « Desserts »
  const findCat = (n) => (n ? cats.find((c) => sameCat(c.name, n) || sameCat(c.name, plain(n))) || null : null);
  // Catégorie de la liste qui correspond à un type de base (restaurant, dessert…), ou rien.
  const autoCat = (base) => { const c = base && cats.find((x) => x.base === base); return c ? c.name : null; };
  // Valeur enregistrée sur le lieu : undefined = jamais classé, null = « sans catégorie » choisi.
  function rawCat(p) {
    if (p.category != null) return p.category === '' ? null : p.category;
    if (p.collection != null) return p.collection === '' ? null : p.collection;
    return undefined;
  }
  function catOf(p) {
    const r = rawCat(p);
    if (r === null) return null;
    if (r === undefined) return autoCat(CAT.guessId(p));
    const c = findCat(r); return c ? c.name : CAT.name(r);
  }
  function catInfo(n) {
    const c = findCat(n);
    if (c) return { kind: c.icon_kind || 'emoji', icon: c.icon || '', color: c.color || CAT.info(c.name).color };
    if (!n) return { kind: 'letters', icon: '', color: '#8e8e93' };
    const i = CAT.info(n); return { kind: i.emoji ? 'emoji' : 'letters', icon: i.emoji || i.text.slice(0, 2), color: i.color };
  }
  // Pastille d'une catégorie (repère, liste, filtres) : emoji, 2 lettres ou image sur fond de couleur.
  function paintBadge(e, n, fallback) {
    const i = catInfo(n);
    e.style.background = i.color; e.style.backgroundImage = ''; e.classList.remove('img', 'emo', 'two');
    if (i.kind === 'image' && i.icon) { e.style.backgroundImage = `url("${i.icon.replace(/"/g, '')}")`; e.classList.add('img'); e.textContent = ''; return e; }
    const t = (i.icon || fallback || initial(n)).trim();
    e.textContent = i.kind === 'letters' ? t.slice(0, 2).toUpperCase() : t;
    e.classList.add(i.kind === 'letters' ? (e.textContent.length > 1 ? 'two' : 'one') : 'emo');
    return e;
  }
  const badge = (n, cls, fallback) => paintBadge(el('span', cls || 'cbadge'), n, fallback);
  // Catégories de la liste dans leur ordre, plus celles encore portées par des lieux mais absentes de la liste.
  function categories() {
    const out = cats.map((c) => c.name);
    for (const p of places) { const c = catOf(p); if (c && !out.some((n) => sameCat(n, c))) out.push(c); }
    return out;
  }
  const countOf = (n) => places.filter((p) => sameCat(catOf(p), n)).length;
  const HIDE_KEY = 'nos-adresses.hideVisited.v1';
  let hideVisited = false; try { hideVisited = localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { /* rien */ }
  const initial = (s) => (s || '?').trim().charAt(0).toUpperCase() || '?';
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3000); }

  // ---------- Google Maps ----------
  function loadGoogle() {
    return new Promise((resolve, reject) => {
      if (!CFG.googleMapsApiKey) { reject(new Error('nokey')); return; }
      window.__gmInit = resolve;
      window.gm_authFailure = () => showMapError('La clé Google est refusée', 'Vérifiez que la clé autorise cette adresse et que les API Maps JavaScript et Places (New) sont activées.');
      const s = document.createElement('script');
      const p = new URLSearchParams({ key: CFG.googleMapsApiKey, v: 'weekly', loading: 'async', callback: '__gmInit', language: 'fr', region: 'FR' });
      s.src = 'https://maps.googleapis.com/maps/api/js?' + p; s.async = true;
      s.onerror = () => reject(new Error('load'));
      document.head.append(s);
    });
  }
  function showMapError(title, text) {
    const box = $('map-error'); box.textContent = '';
    const d = el('div'); d.append(el('strong', '', title), el('span', '', text)); box.append(d); box.hidden = false;
  }

  async function initMap() {
    await loadGoogle();
    const [maps, marker, places_, core] = await Promise.all(['maps', 'marker', 'places', 'core'].map((l) => google.maps.importLibrary(l)));
    G = { ...maps, ...marker, ...places_, ...core };
    const opts = {
      center: { lat: (CFG.defaultCenter || [48.8566, 2.3522])[0], lng: (CFG.defaultCenter || [48.8566, 2.3522])[1] },
      zoom: CFG.defaultZoom || 12,
      mapId: CFG.googleMapId || 'DEMO_MAP_ID',
      disableDefaultUI: true, gestureHandling: 'greedy', clickableIcons: false,
    };
    if (G.ColorScheme) opts.colorScheme = G.ColorScheme.FOLLOW_SYSTEM;
    map = new G.Map($('map'), opts);
    map.addListener('click', (e) => {
      if (!picking || !e.latLng) return;
      setDraft({ lat: e.latLng.lat(), lng: e.latLng.lng() });
      endPick(true);
    });
  }

  function pinEl(color, letter, visited, extra) {
    const d = el('div', 'pin' + (extra ? ' ' + extra : ''));
    d.style.background = color; d.textContent = letter;
    if (visited) { const o = el('span', 'ok'); o.innerHTML = svgCheck; d.append(o); }
    return d;
  }
  function pinFor(p) {
    const d = paintBadge(el('div', 'pin'), catOf(p), initial(p.name));
    if (p.visited) { const o = el('span', 'ok'); o.innerHTML = svgCheck; d.append(o); }
    return d;
  }

  // ---------- Rendu ----------
  function visible() {
    const q = query.trim().toLowerCase();
    return places.filter((p) => (!hideVisited || !p.visited)
      && (!catFilter || (catFilter === 'none' ? !catOf(p) : sameCat(catOf(p), catFilter)))
      && (!q || [p.name, p.address, p.note, catOf(p)].some((v) => v && v.toLowerCase().includes(q))));
  }

  function renderMarkers(fit) {
    if (!map) return;
    const shown = new Set();
    const bounds = new G.LatLngBounds(); let n = 0;
    for (const p of visible()) {
      if (!hasPos(p)) continue;
      shown.add(p.id);
      let m = markers.get(p.id);
      if (m) m.map = null;
      m = new G.AdvancedMarkerElement({ map, position: { lat: p.lat, lng: p.lng }, title: p.name, content: pinFor(p) });
      m.addListener('click', () => openDetail(p));
      markers.set(p.id, m);
      bounds.extend({ lat: p.lat, lng: p.lng }); n++;
    }
    for (const [id, m] of markers) if (!shown.has(id)) { m.map = null; markers.delete(id); }
    if (fit && n) {
      if (n === 1) { map.setCenter(bounds.getCenter()); map.setZoom(15); }
      else map.fitBounds(bounds, { top: 140, bottom: 110, left: 40, right: 40 });
    }
  }

  // Filtre par catégorie (Restaurants, Desserts, Activités…) et bouton pour cacher les lieux déjà testés.
  function renderCatFilters() {
    const nav = $('cat-filters'); nav.textContent = '';
    const names = categories().filter((n) => countOf(n) > 0); const none = places.some((p) => !catOf(p));
    if (catFilter && (catFilter === 'none' ? !none : !names.some((n) => sameCat(n, catFilter)))) catFilter = null;
    const anyVisited = places.some((p) => p.visited);
    if (anyVisited || hideVisited) {
      const h = el('button', 'chip hide-visited', hideVisited ? 'Testés cachés' : 'Cacher les testés'); h.type = 'button';
      h.setAttribute('aria-pressed', String(hideVisited));
      h.insertAdjacentHTML('afterbegin', hideVisited
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.2M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4.4-1.2"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/></svg>');
      h.onclick = () => {
        hideVisited = !hideVisited; try { localStorage.setItem(HIDE_KEY, hideVisited ? '1' : '0'); } catch (e) { /* rien */ }
        renderAll(false); toast(hideVisited ? 'Lieux déjà testés cachés' : 'Lieux déjà testés affichés');
      };
      nav.append(h);
    }
    const many = names.length + (none ? 1 : 0) >= 2;
    const mk = (label, value) => {
      const b = el('button', 'chip'); b.type = 'button';
      b.setAttribute('aria-pressed', String(catFilter === value || sameCat(catFilter, value)));
      if (value && value !== 'none') b.append(badge(value, 'cbadge'));
      b.append(label);
      b.onclick = () => { catFilter = catFilter === value ? null : value; renderAll(true); };
      nav.append(b);
    };
    if (many) {
      mk('Tout', null);
      names.forEach((n) => mk(n, n));
      if (none) mk('Sans catégorie', 'none');
    }
    if (!places.length) return;
    const ed = el('button', 'chip edit-cats', '✎ Modifier'); ed.type = 'button';
    ed.onclick = () => openSheet('sheet-cats');
    nav.append(ed);
  }

  function renderList() {
    const box = $('list'); box.textContent = '';
    const items = visible();
    if (!items.length) {
      box.append(el('p', 'empty', places.length ? 'Aucun lieu ne correspond.' : 'Aucun lieu pour l\'instant. Touchez + pour ajouter le premier.'));
      return;
    }
    for (const p of items) {
      const b = el('button', 'row'); b.type = 'button';
      const c = catOf(p);
      const dot = badge(c, 'dot', initial(p.name));
      const body = el('span', 'body');
      body.append(el('div', 't', p.name + (p.visited ? ' ✓' : '')), el('div', 's', [c, p.address].filter(Boolean).join(' · ') || ' '));
      if (!hasPos(p)) body.append(el('div', 'warn', 'Pas encore sur la carte'));
      b.append(dot, body); b.insertAdjacentHTML('beforeend', svgChev);
      b.onclick = () => { closeSheet('sheet-list'); openDetail(p); };
      box.append(b);
    }
  }

  function renderAll(fit) {
    const n = visible().length;
    $('count').textContent = `${n} lieu${n > 1 ? 'x' : ''}`;
    renderCatFilters(); renderMarkers(fit); renderList();
    checkNear();
  }

  async function refresh(fit) {
    try { places = await store.list_(); await loadCats(); renderAll(fit); backfillCategories(); }
    catch (e) { toast('Chargement impossible : ' + (e.message || e)); }
    renderBanner();
  }

  // Donne une catégorie aux lieux qui n'en ont pas encore (type Google, sinon nom ou collection),
  // une seule fois par lieu et par ouverture de l'app.
  const catTried = new Set();
  async function backfillCategories() {
    if (backfillCategories.busy || !store.ready) return;
    // Lieux sans catégorie (ni ancienne collection, qui vaut catégorie) : classés une fois.
    if (!cats.length) return;
    const todo = places.filter((p) => rawCat(p) === undefined && !catTried.has(p.id)).slice(0, 60);
    if (!todo.length) return;
    backfillCategories.busy = true; let changed = 0;
    try {
      for (const p of todo) {
        if (p.place_id && !G) continue; // on attend la carte pour lire le type Google
        catTried.add(p.id);
        let c = null;
        if (p.place_id && G) {
          try {
            const pl = new G.Place({ id: p.place_id });
            await pl.fetchFields({ fields: ['primaryType', 'types'] });
            c = autoCat(CAT.classifyId(pl.primaryType, pl.types, p));
          } catch (e) { /* lieu Google introuvable : on devine */ }
        }
        c = c || autoCat(CAT.guessId(p));
        if (!c) continue;
        await store.setCategory(p.id, c);
        p.category = c; changed++;
      }
    } catch (e) { /* réseau : on réessaiera à la prochaine ouverture */ } finally { backfillCategories.busy = false; }
    if (changed) renderAll(false);
  }

  function renderBanner() {
    const b = $('mode-banner'); b.textContent = '';
    if (store.mode === 'local') { b.append('Mode test : les adresses restent sur ce téléphone.'); b.hidden = false; }
    else if (!store.session) {
      b.append('Connectez-vous avec Google pour voir vos adresses. ');
      const btn = el('button', '', 'Se connecter'); btn.type = 'button'; btn.onclick = () => openSheet('sheet-settings');
      b.append(btn); b.hidden = false;
    } else b.hidden = true;
    $('q').placeholder = store.list ? `Rechercher dans « ${store.list.name} »` : 'Rechercher dans nos adresses';
    renderAvatar();
  }

  // Bouton Réglages : photo de profil Google si elle existe, sinon l'initiale du prénom.
  function renderAvatar() {
    const b = $('btn-settings');
    const letter = store.who ? initial(store.firstName || store.who) : '';
    const showLetter = () => {
      b.classList.remove('has-photo');
      b.textContent = letter;
      if (!letter) b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
    };
    const url = store.who ? store.avatar : '';
    if (!url) return showLetter();
    if (b.querySelector('img') && b.querySelector('img').getAttribute('src') === url) return;
    const img = document.createElement('img');
    img.alt = ''; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
    img.onerror = showLetter;
    img.src = url;
    b.textContent = ''; b.classList.add('has-photo'); b.append(img);
  }

  // ---------- Feuilles ----------
  function openSheet(id) { $(id).hidden = false; if (id === 'sheet-cats') renderCatManage(); if (id === 'sheet-settings') { renderAccount(); renderNearSettings(); renderShareShortcut(); } }
  function closeSheet(id) { $(id).hidden = true; if (id === 'sheet-add') clearDraft(); }
  document.querySelectorAll('.sheet').forEach((s) => {
    s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) closeSheet(s.id); });
  });

  // ---------- Instagram ----------
  function parseInstagram(text) {
    if (!text) return null;
    const m = String(text).match(/https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (!m) return null;
    const kind = m[1] === 'reels' ? 'reel' : m[1];
    return { kind, code: m[2], url: `https://www.instagram.com/${kind}/${m[2]}/` };
  }
  function guessAddress(caption) {
    if (!caption) return null;
    const lines = caption.split(/\n|•|\|/).map((l) => l.trim()).filter(Boolean);
    const pinLine = lines.find((l) => /📍|📌|adresse\s*:|address\s*:/i.test(l));
    if (pinLine) return pinLine.replace(/.*?(📍|📌|adresse\s*:|address\s*:)\s*/i, '').replace(/[#@]\S+/g, '').trim() || null;
    const s = caption.match(/\b\d{1,4}\s?(bis|ter)?,?\s+(rue|avenue|av\.|boulevard|bd|place|quai|allée|impasse|chemin|cours|passage|route|square)\b[^\n]*/i);
    if (s) return s[0].replace(/[#@]\S+/g, '').trim();
    const cp = caption.match(/[^\n,]*\b\d{5}\s+[A-ZÀ-Ü][\wÀ-ÿ' -]+/);
    return cp ? cp[0].trim() : null;
  }
  let embedLoading = null;
  function loadEmbed() {
    if (window.instgrm) return Promise.resolve();
    return embedLoading || (embedLoading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.async = true; s.src = 'https://www.instagram.com/embed.js';
      s.onload = res; s.onerror = rej; document.body.append(s);
    }));
  }

  // ---------- Ajout : recherche de lieu (Places) ----------
  function setDraft(d) {
    draft = { ...(draft || {}), ...d };
    if (!map) return;
    const pos = { lat: draft.lat, lng: draft.lng };
    if (draftMarker) draftMarker.position = pos;
    else {
      draftMarker = new G.AdvancedMarkerElement({ map, position: pos, content: pinEl('#111', '+', false, 'draft'), gmpDraggable: true, zIndex: 999 });
      draftMarker.addListener('dragend', () => { const p = draftMarker.position; draft.lat = typeof p.lat === 'function' ? p.lat() : p.lat; draft.lng = typeof p.lng === 'function' ? p.lng() : p.lng; });
    }
  }
  function clearDraft() { draft = null; if (draftMarker) { draftMarker.map = null; draftMarker = null; } }

  function showPicked() {
    const box = $('place-picked'); box.textContent = '';
    if (!draft) { box.hidden = true; $('place-search').hidden = false; $('name-wrap').hidden = true; return; }
    const ph = el('div', 'ph'); if (draft.photo) ph.style.backgroundImage = `url("${draft.photo.replace(/"/g, '')}")`;
    else ph.innerHTML = svgPin, ph.style.display = 'grid', ph.style.placeItems = 'center';
    const body = el('div', 'body');
    body.append(el('div', 't', $('f-name').value || draft.name || 'Repère placé à la main'));
    body.append(el('div', 's', $('f-address').value || draft.address || `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`));
    if (draft.rating) { const st = el('div', 'stars', `★ ${draft.rating.toFixed(1)} `); st.append(el('span', '', `(${draft.ratingCount || 0} avis)`)); body.append(st); }
    const change = el('button', 'mini', 'Changer'); change.type = 'button';
    change.onclick = () => { clearDraft(); showPicked(); $('f-search').focus(); };
    box.append(ph, body, change);
    box.hidden = false; $('place-search').hidden = true; $('name-wrap').hidden = false;
  }

  async function searchPlaces() {
    const q = $('f-search').value.trim(); const box = $('suggestions'); const msg = $('search-msg');
    msg.textContent = ''; msg.classList.remove('err');
    if (q.length < 3) { box.textContent = ''; return; }
    if (!G) { msg.textContent = 'La carte n\'est pas chargée : placez le repère à la main.'; return; }
    try {
      sessionToken = sessionToken || new G.AutocompleteSessionToken();
      const req = { input: q, sessionToken, language: 'fr', region: 'fr' };
      if (map) req.locationBias = map.getCenter();
      const { suggestions } = await G.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
      if ($('f-search').value.trim() !== q) return; // réponse périmée
      box.textContent = '';
      const preds = (suggestions || []).map((s) => s.placePrediction).filter(Boolean);
      if (!preds.length) { msg.textContent = 'Aucun lieu trouvé. Essayez avec la ville, ou placez le repère à la main.'; return; }
      for (const pr of preds.slice(0, 5)) {
        const b = el('button', 'sugg'); b.type = 'button'; b.setAttribute('role', 'option');
        b.insertAdjacentHTML('afterbegin', svgPin);
        const t = el('span');
        t.append(el('span', 'm', pr.mainText ? pr.mainText.text : pr.text.text), el('span', 's', pr.secondaryText ? pr.secondaryText.text : ''));
        b.append(t);
        b.onclick = () => pickPrediction(pr);
        box.append(b);
      }
      box.append(el('div', 'powered', 'Résultats Google'));
    } catch (e) {
      msg.textContent = 'La recherche Google ne répond pas. Réessayez ou placez le repère à la main.'; msg.classList.add('err');
    }
  }
  const searchDebounced = (() => { let t; return () => { clearTimeout(t); t = setTimeout(searchPlaces, 280); }; })();
  $('f-search').addEventListener('input', searchDebounced);
  $('f-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchPlaces(); } });

  const PLACE_FIELDS = ['id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'photos', 'primaryType', 'types'];
  async function pickPrediction(pr) {
    try {
      const place = pr.toPlace();
      await place.fetchFields({ fields: PLACE_FIELDS });
      sessionToken = null;
      const loc = place.location;
      $('f-name').value = place.displayName || '';
      $('f-address').value = place.formattedAddress || '';
      setDraft({
        lat: loc.lat(), lng: loc.lng(), place_id: place.id, name: place.displayName, address: place.formattedAddress,
        rating: place.rating || null, ratingCount: place.userRatingCount || null,
        photo: place.photos && place.photos[0] ? place.photos[0].getURI({ maxWidth: 300, maxHeight: 300 }) : null,
        category: autoCat(CAT.classifyId(place.primaryType, place.types, { name: place.displayName })),
      });
      if (!catTouched && draft.category) { selectedCat = draft.category; renderCatPicker(); }
      $('suggestions').textContent = '';
      showPicked();
      map.panTo({ lat: draft.lat, lng: draft.lng });
    } catch (e) { toast('Impossible de récupérer ce lieu'); }
  }

  // Légende → lieux (IA dans la fonction Supabase « lieux-legende », puis recherche Google Places)
  // 1) l'IA lit la légende et les captures ; 2) chaque lieu est cherché sur Google ;
  // 3) seulement pour les lieux introuvables ou douteux, l'IA enquête sur le web (compte, marque, site…) ;
  // 4) les lieux déjà dans la liste sont signalés et décochés.
  let aiResults = [];   // [{name, city, address, query, confidence, clue, found, alts, doubt, existing, checked}]
  let aiRun = 0;
  let shots = [];       // captures d'écran du post (data URL JPEG réduites)
  const aiAvailable = () => !!(sb && store.session);
  function updateAiButton() {
    const has = $('f-caption').value.trim().length > 0 || shots.length > 0;
    $('btn-ai').hidden = !aiAvailable() || !has;
    $('btn-shot').hidden = !aiAvailable();
  }
  function onCaption() {
    updateAiButton();
    const msg = $('caption-msg'); msg.textContent = ''; msg.classList.remove('err');
    if (aiAvailable()) return; // l'IA s'en charge avec « Trouver les lieux »
    const g = guessAddress($('f-caption').value);
    if (!g) return;
    msg.append(`Adresse repérée : « ${g} ». `);
    const b = el('button', '', 'Chercher'); b.type = 'button';
    b.onclick = () => { $('f-search').value = g; searchPlaces(); };
    msg.append(b);
  }
  $('f-caption').addEventListener('input', () => { clearTimeout(onCaption.t); onCaption.t = setTimeout(onCaption, 300); });
  $('btn-paste-caption').onclick = async () => {
    try {
      const t = (await navigator.clipboard.readText() || '').trim();
      if (!t) { toast('Le presse-papiers est vide'); return; }
      const ig = parseInstagram(t);
      if (ig && t.length < 120) { $('f-url').value = ig.url; checkUrl(); toast('C\'est le lien du post : copiez maintenant la légende'); return; }
      $('f-caption').value = t; onCaption();
      if (aiAvailable()) findPlaces();
    } catch (e) { $('f-caption').focus(); toast('Touchez le champ, puis « Coller »'); }
  };
  $('btn-ai').onclick = () => findPlaces();

  // Captures d'écran : réduites sur le téléphone avant l'envoi (plus rapide, moins cher).
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image illisible')); };
      img.src = url;
    });
  }
  function renderShots() {
    const box = $('shots'); box.textContent = '';
    shots.forEach((d, i) => {
      const t = el('div', 'shot'); t.style.backgroundImage = `url("${d}")`;
      const x = el('button', 'shot-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Retirer la capture');
      x.onclick = () => { shots.splice(i, 1); renderShots(); updateAiButton(); };
      t.append(x); box.append(t);
    });
    box.hidden = !shots.length;
  }
  $('btn-shot').onclick = () => $('f-shot').click();
  $('f-shot').addEventListener('change', async (e) => {
    const files = [...e.target.files].slice(0, 4 - shots.length); e.target.value = '';
    for (const f of files) { try { shots.push(await shrink(f)); } catch (err) { toast('Image illisible'); } }
    renderShots(); updateAiButton();
    if (shots.length && aiAvailable()) findPlaces();
  });

  function setLoading(text) {
    const box = $('ai-loading'); box.hidden = !text; $('ai-step').textContent = text || '';
    $('btn-ai').disabled = !!text;
  }

  async function callAi(body) {
    const { data, error } = await sb.functions.invoke('lieux-legende', { body });
    if (error) {
      let m = '';
      try { const j = await error.context.json(); m = j.error || ''; } catch (e) { /* rien */ }
      if (!m && /Failed to send|fetch/i.test(error.message || '')) m = 'La recherche automatique n\'est pas encore installée, ou le réseau ne répond pas.';
      throw new Error(m || error.message || 'erreur inconnue');
    }
    return data || { places: [] };
  }

  function toFound(place, fallbackName) {
    const loc = place.location;
    return {
      lat: loc.lat(), lng: loc.lng(), place_id: place.id, name: place.displayName || fallbackName, address: place.formattedAddress || '',
      rating: place.rating || null, ratingCount: place.userRatingCount || null,
      photo: place.photos && place.photos[0] ? place.photos[0].getURI({ maxWidth: 200, maxHeight: 200 }) : null,
      category: autoCat(CAT.classifyId(place.primaryType, place.types, { name: place.displayName || fallbackName })),
    };
  }
  // Cherche un lieu sur Google (3 propositions) et garde en premier celle dont le nom ressemble le plus.
  async function lookup(it) {
    it.found = null; it.alts = []; it.doubt = false;
    const req = { textQuery: it.query || [it.name, it.address, it.city].filter(Boolean).join(', '), fields: PLACE_FIELDS, language: 'fr', maxResultCount: 3 };
    if (!it.city && map) req.locationBias = map.getCenter();
    let res = [];
    try { ({ places: res } = await G.Place.searchByText(req)); } catch (e) { res = []; }
    const all = (res || []).map((p) => toFound(p, it.name));
    if (!all.length) return;
    const best = all.findIndex((f) => sameName(it.name, f.name));
    if (best > 0) all.unshift(all.splice(best, 1)[0]);
    it.found = all[0]; it.alts = all.slice(1);
    it.doubt = best < 0;
  }
  const needsMore = (it) => !it.found || it.doubt || it.confidence === 'basse';
  function finalize(items) {
    const known = new Set(places.map((p) => p.place_id).filter(Boolean));
    for (const it of items) {
      it.existing = !!(it.found && known.has(it.found.place_id));
      it.checked = !!it.found && !it.doubt && !it.existing;
    }
  }

  // auto = lancé tout seul depuis le lien (sans légende) : reste discret en cas d'échec.
  async function findPlaces(auto) {
    if (!aiAvailable()) return;
    const caption = $('f-caption').value.trim(); const url = $('f-url').value.trim();
    if (!caption && !url && !shots.length) { $('f-caption').focus(); return; }
    const run = ++aiRun; const msg = $('caption-msg'); const stale = () => run !== aiRun;
    msg.classList.remove('err'); msg.textContent = '';
    aiResults = []; renderAi();
    setLoading(shots.length ? 'L\'IA lit le post et les captures…' : caption ? 'L\'IA lit la légende…' : 'Lecture du post…');
    try {
      const base = { caption, url, images: shots };
      const out = await callAi(base);
      if (stale()) return;
      if (out.caption && !$('f-caption').value.trim()) { $('f-caption').value = out.caption; updateAiButton(); }
      if (out.needCaption) { msg.textContent = auto ? 'Copiez la légende du post puis touchez « Coller la légende », ou ajoutez une capture d\'écran.' : 'Instagram ne laisse pas lire ce post : collez sa légende ou ajoutez une capture.'; return; }
      if (!G) { msg.textContent = 'La carte n\'est pas chargée : impossible de chercher ces lieux sur Google.'; msg.classList.add('err'); return; }
      let items = out.places || [];

      // Rien dans la légende : l'IA enquête sur tout le post (compte, marque, images…).
      if (!items.length) {
        setLoading('Aucune adresse dans la légende, l\'IA enquête sur le web…');
        items = (await callAi({ ...base, mode: 'enqueter', places: [] })).places || [];
        if (stale()) return;
        if (!items.length) { msg.textContent = 'Aucun lieu trouvé. Ajoutez une capture d\'écran du post, ou cherchez le lieu par son nom ci-dessous.'; return; }
      }

      setLoading(items.length > 1 ? `${items.length} lieux repérés, recherche sur Google…` : '1 lieu repéré, recherche sur Google…');
      await Promise.all(items.map(lookup));
      if (stale()) return;

      // Seulement les lieux introuvables ou douteux : enquête sur le web.
      const todo = items.filter(needsMore);
      if (todo.length) {
        setLoading(todo.length > 1 ? `${todo.length} lieux sans adresse claire, l'IA enquête sur le web…` : 'Adresse pas claire, l\'IA enquête sur le web…');
        try {
          const more = (await callAi({ ...base, mode: 'enqueter', places: todo })).places || [];
          if (stale()) return;
          await Promise.all(todo.map(async (it, i) => {
            const m = more[i]; if (!m || !m.query) return;
            const before = { found: it.found, alts: it.alts, doubt: it.doubt };
            const keepName = it.name;
            Object.assign(it, m, { name: m.name || keepName, searched: true });
            await lookup(it);
            if (!it.found && before.found) Object.assign(it, before); // l'enquête n'a pas fait mieux
          }));
        } catch (e) { /* on garde les premiers résultats */ }
        if (stale()) return;
      }

      finalize(items);
      aiResults = items;
      const missing = items.filter((i) => !i.found).length; const dup = items.filter((i) => i.existing).length;
      const parts = [];
      if (missing) parts.push(`${missing} introuvable${missing > 1 ? 's' : ''} sur Google`);
      if (dup) parts.push(`${dup} déjà dans vos adresses`);
      msg.textContent = parts.length ? parts.join(', ') + '.' : '';
      clearDraft(); showPicked(); renderAi();
    } catch (e) {
      if (stale()) return;
      if (auto) { msg.textContent = 'Collez la légende du post pour retrouver les lieux automatiquement.'; return; }
      msg.textContent = 'Recherche automatique impossible : ' + (e.message || e); msg.classList.add('err');
    } finally { if (!stale()) setLoading(''); }
  }

  // Google renvoie toujours un résultat : on décoche ceux dont le nom ne ressemble pas à celui de la légende.
  const norm = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function sameName(a, b) {
    const A = norm(a); const B = norm(b);
    if (!A || !B) return false;
    if (A.includes(B) || B.includes(A)) return true;
    const stop = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'cafe', 'restaurant', 'bar', 'the', 'and', 'et', 'paris']);
    const wa = A.split(' ').filter((w) => w.length > 2 && !stop.has(w));
    return wa.some((w) => B.split(' ').includes(w));
  }
  const aiChecked = () => aiResults.filter((i) => i.found && i.checked);
  const CONF = { haute: 'Sûr', moyenne: 'Probable', basse: 'Incertain' };
  function renderAi() {
    const box = $('ai-box'); const list = $('ai-list'); list.textContent = '';
    if (!aiResults.length) { box.hidden = true; $('place-search').hidden = !!draft; return; }
    box.hidden = false; $('place-search').hidden = true; $('place-picked').hidden = true; $('name-wrap').hidden = true;
    aiResults.forEach((it) => {
      const row = el('div', 'ai-row' + (it.found && !it.existing ? '' : ' off'));
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = it.checked; cb.disabled = !it.found || it.existing;
      cb.setAttribute('aria-label', it.found ? it.found.name : it.name);
      cb.onchange = () => { it.checked = cb.checked; updateAddMany(); };
      const ph = el('div', 'ph');
      if (it.found && it.found.photo) ph.style.backgroundImage = `url("${it.found.photo.replace(/"/g, '')}")`; else ph.innerHTML = svgPin;
      ph.onclick = () => { if (!cb.disabled) { cb.checked = !cb.checked; cb.onchange(); } };
      const body = el('div', 'body');
      const title = el('div', 't', it.found ? it.found.name : it.name);
      body.append(title);
      if (it.found) {
        body.append(el('div', 's', it.found.address));
        const meta = el('div', 'meta');
        if (it.existing) meta.append(el('span', 'badge done', 'Déjà dans vos adresses'));
        else if (it.doubt) meta.append(el('span', 'badge warn', `À vérifier : le post dit « ${it.name} »`));
        else if (it.confidence) meta.append(el('span', 'badge ' + (it.confidence === 'haute' ? 'ok' : it.confidence === 'basse' ? 'warn' : ''), CONF[it.confidence] || it.confidence));
        if (it.clue && !it.existing) meta.append(el('span', 'clue', (it.searched ? 'Trouvé sur le web : ' : '') + it.clue));
        body.append(meta);
        if (it.alts && it.alts.length && !it.existing && (it.doubt || it.confidence !== 'haute')) {
          const alts = el('div', 'alts'); alts.append(el('span', 'clue', 'Autres propositions :'));
          it.alts.forEach((a, j) => {
            const b = el('button', 'alt', a.name); b.type = 'button'; b.title = a.address;
            b.onclick = () => {
              it.alts[j] = it.found; it.found = a; it.doubt = !sameName(it.name, a.name);
              it.existing = places.some((p) => p.place_id === a.place_id); it.checked = !it.existing; renderAi();
            };
            alts.append(b);
          });
          body.append(alts);
        }
      } else {
        const s = el('div', 's err', 'Introuvable sur Google. ');
        const b = el('button', 'link', 'Chercher à la main'); b.type = 'button';
        b.onclick = () => { aiResults = []; renderAi(); $('f-search').value = [it.name, it.city].filter(Boolean).join(' '); searchPlaces(); };
        s.append(b); body.append(s);
      }
      row.append(cb, ph, body); list.append(row);
    });
    updateAddMany();
  }
  function updateAddMany() {
    const n = aiChecked().length; const b = $('btn-add-many');
    b.hidden = n === 0; b.textContent = n > 1 ? `Ajouter ces ${n} lieux` : 'Ajouter ce lieu';
    $('btn-save').textContent = n > 1 ? `Ajouter (${n})` : 'Enregistrer';
  }
  function resetAi() { aiRun++; aiResults = []; renderAi(); updateAddMany(); setLoading(''); }
  $('btn-ai-other').onclick = () => { resetAi(); showPicked(); $('f-search').focus(); };
  $('btn-add-many').onclick = () => saveMany();

  async function saveMany() {
    const chosen = aiChecked(); if (!chosen.length) return;
    const msg = $('save-msg'); msg.classList.remove('err'); msg.textContent = '';
    const common = {
      url: $('f-url').value.trim() || null,
      note: $('f-note').value.trim() || null, visited: $('f-visited').checked,
    };
    const known = new Set(places.map((p) => p.place_id).filter(Boolean));
    const btns = [$('btn-save'), $('btn-add-many')]; btns.forEach((b) => { b.disabled = true; });
    let n = 0; let skipped = 0; const added = [];
    try {
      for (const it of chosen) {
        const f = it.found;
        if (known.has(f.place_id)) { skipped++; continue; }
        const category = (catTouched ? selectedCat : null) || f.category || autoCat(CAT.guessId({ name: f.name })) || null;
        const p = { ...common, id: uid(), name: f.name, address: f.address || null, lat: f.lat, lng: f.lng, place_id: f.place_id, category, created_at: new Date().toISOString() };
        await store.save(p); known.add(f.place_id); added.push(p); n++;
      }
      closeSheet('sheet-add');
      await refresh();
      inboxDone();
      if (map && added.length === 1) { map.panTo({ lat: added[0].lat, lng: added[0].lng }); if (map.getZoom() < 14) map.setZoom(15); }
      else if (map && added.length > 1) { const bd = new G.LatLngBounds(); added.forEach((p) => bd.extend({ lat: p.lat, lng: p.lng })); map.fitBounds(bd, 80); }
      toast((n > 1 ? `${n} lieux ajoutés` : n === 1 ? 'Ajouté à la carte' : 'Rien de nouveau') + (skipped ? ` (${skipped} déjà dans la liste)` : ''));
    } catch (err) {
      msg.textContent = `Échec après ${n} lieu${n > 1 ? 'x' : ''} : ` + (err.message || err); msg.classList.add('err');
      if (n) refresh();
    } finally { btns.forEach((b) => { b.disabled = false; }); }
  }

  // Placement manuel
  function startPick() {
    picking = true; $('sheet-add').hidden = true; $('pick-hint').hidden = false;
    if (draftMarker) draftMarker.map = map;
  }
  function endPick(placed) {
    picking = false; $('pick-hint').hidden = true; $('sheet-add').hidden = false;
    if (placed) {
      if (!$('f-name').value) $('f-name').value = $('f-search').value.trim();
      showPicked();
    }
  }
  $('btn-pick').onclick = startPick;
  $('btn-cancel-pick').onclick = () => endPick(false);

  // Lien Instagram
  function checkUrl() {
    const v = $('f-url').value.trim(); const msg = $('url-msg'); msg.classList.remove('err');
    if (!v) { msg.textContent = ''; return; }
    const ig = parseInstagram(v);
    if (ig) {
      const changed = $('f-url').value !== ig.url || checkUrl.last !== ig.url;
      $('f-url').value = ig.url; checkUrl.last = ig.url; msg.textContent = ig.kind === 'reel' ? 'Réel reconnu ✓' : 'Post reconnu ✓';
      if (changed && !$('f-id').value && !draft && !aiResults.length && aiAvailable() && !$('f-caption').value.trim()) findPlaces(true);
    }
    else { msg.textContent = 'Ce lien ne ressemble pas à un post Instagram, il sera gardé tel quel.'; msg.classList.add('err'); }
  }
  $('f-url').addEventListener('change', checkUrl);
  $('f-url').addEventListener('paste', () => setTimeout(checkUrl, 0));
  $('btn-paste').onclick = async () => {
    try {
      const t = (await navigator.clipboard.readText() || '').trim();
      if (!t) { toast('Le presse-papiers est vide'); return; }
      const ig = parseInstagram(t);
      if (ig || t.length < 60) { $('f-url').value = ig ? ig.url : t; checkUrl(); }
      else { $('f-caption').value = t; onCaption(); toast('Texte collé dans la légende'); if (aiAvailable()) findPlaces(); }
    } catch (e) { $('f-url').focus(); toast('Touchez le champ, puis « Coller »'); }
  };

  // ---------- Catégories ----------
  // Charge les catégories de la liste. La première fois, elles sont créées à partir de celles
  // déjà portées par les lieux (ou des catégories de base si la liste est vide).
  async function loadCats() {
    try { cats = await store.cats_(); } catch (e) { cats = []; return; }
    if (cats.length || !store.ready) return;
    const key = store.catKey(); loadCats.seeded = loadCats.seeded || new Set();
    if (loadCats.seeded.has(key)) return; loadCats.seeded.add(key);
    const used = [];
    for (const p of places) {
      const r = rawCat(p); const n = r === undefined ? null : r && CAT.name(r);
      if (n && !used.some((u) => sameCat(plain(u), plain(n)))) used.push(n);
    }
    const created = [];
    // Catégories réglées sur ce téléphone avant l'ajout de la table : envoyées telles quelles.
    const local = store.mode === 'shared' && !store.noCatTable ? store.readCatsLocal() : [];
    if (local.length) {
      for (const c of local) { try { created.push(await store.catSave(c)); } catch (e) { /* rien */ } }
      try { cats = await store.cats_(); } catch (e) { cats = created; }
      return;
    }
    const names = used.length ? used : CAT.defaults.filter((d) => d !== 'Autres');
    for (const [i, n] of names.entries()) {
      const inf = CAT.info(n);
      const c = { id: uid(), name: inf.text, icon_kind: inf.emoji ? 'emoji' : 'letters', icon: inf.emoji || inf.text.slice(0, 2), color: inf.color, base: CAT.baseOf(n), position: i };
      try { created.push(await store.catSave(c)); } catch (e) { /* déjà créée par l'autre téléphone */ }
    }
    // Noms avec emoji intégré (« 🧁 Sucré », v1.3) : l'emoji passe dans l'icône, le lieu garde le nom seul.
    for (const n of used) {
      if (plain(n) === n) continue;
      const ids = places.filter((p) => { const r = rawCat(p); return r && CAT.name(r) === n; }).map((p) => p.id);
      try { await store.renameCategory(ids, plain(n)); places.forEach((p) => { if (ids.includes(p.id)) { if (store.noCategory) p.collection = plain(n); else p.category = plain(n); } }); } catch (e) { /* rien */ }
    }
    try { cats = await store.cats_(); } catch (e) { cats = created; }
  }
  function nextPos() { return cats.reduce((m, c) => Math.max(m, c.position || 0), -1) + 1; }
  async function createCat(name) {
    const n = name.trim().replace(/\s+/g, ' ').slice(0, 40);
    const ex = findCat(n); if (ex) return ex;
    const inf = CAT.info(n);
    const c = await store.catSave({ id: uid(), name: inf.text, icon_kind: inf.emoji ? 'emoji' : 'letters', icon: inf.emoji || inf.text.slice(0, 2), color: inf.color, base: CAT.baseOf(n), position: nextPos() });
    cats.push(c); return c;
  }
  // Change la catégorie de tous les lieux qui portent « from » (to = '' : plus de catégorie).
  async function moveCatPlaces(from, to) {
    const ids = places.filter((p) => sameCat(catOf(p), from)).map((p) => p.id);
    await store.renameCategory(ids, to);
    places.forEach((p) => { if (ids.includes(p.id)) { if (store.noCategory) p.collection = to; else p.category = to; } });
    return ids.length;
  }
  function afterCatsChange() {
    if (catFilter && catFilter !== 'none' && !categories().some((n) => sameCat(n, catFilter))) catFilter = null;
    renderAll(false);
    if (!$('sheet-add').hidden) renderCatPicker();
    if (!$('sheet-cats').hidden) renderCatManage();
  }

  // Formulaire : on choisit une catégorie, on en crée une (« + Nouvelle »), « ✎ Gérer » ouvre la rubrique.
  let catEdit = null; // null | 'new'
  function renderCatPicker() {
    const box = $('cat-picker'); box.textContent = '';
    const all = categories();
    if (selectedCat && !all.some((n) => sameCat(n, selectedCat))) all.push(selectedCat);
    for (const n of all) {
      const b = el('button', 'chip'); b.type = 'button';
      b.append(badge(n, 'cbadge'), n);
      b.setAttribute('aria-pressed', String(sameCat(selectedCat, n)));
      b.onclick = () => { selectedCat = sameCat(selectedCat, n) ? null : n; catTouched = true; closeCatEdit(); renderCatPicker(); };
      box.append(b);
    }
    const add = el('button', 'chip', '+ Nouvelle'); add.type = 'button';
    add.onclick = () => { catEdit = 'new'; const inp = $('f-cat-name'); inp.placeholder = 'Nom de la nouvelle catégorie'; inp.value = ''; inp.hidden = false; inp.focus(); };
    box.append(add);
    const ed = el('button', 'chip edit-cats', '✎ Gérer'); ed.type = 'button';
    ed.onclick = () => openSheet('sheet-cats');
    box.append(ed);
  }
  function closeCatEdit() { catEdit = null; $('f-cat-name').hidden = true; }
  async function applyCatEdit() {
    const v = $('f-cat-name').value.trim(); const mode = catEdit;
    closeCatEdit();
    if (!mode || !v) { renderCatPicker(); return; }
    try { const c = await createCat(v); selectedCat = c.name; catTouched = true; afterCatsChange(); }
    catch (e) { toast('Création impossible : ' + (e.message || e)); }
    renderCatPicker();
  }
  $('f-cat-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCatEdit(); } if (e.key === 'Escape') { closeCatEdit(); } });
  $('f-cat-name').addEventListener('change', () => { if (catEdit) applyCatEdit(); });

  // Rubrique « Catégories » : liste (ordre, nombre de lieux) et fiche d'édition de chaque catégorie.
  function renderCatManage() {
    $('cat-editor').hidden = true; $('cat-list-box').hidden = false;
    const box = $('cat-manage'); box.textContent = '';
    const all = categories();
    if (!all.length) box.append(el('p', 'empty', 'Aucune catégorie pour l\'instant.'));
    all.forEach((n, i) => {
      const c = findCat(n);
      const row = el('div', 'row cat-row');
      const main = el('button', 'cat-main'); main.type = 'button';
      const count = countOf(n);
      main.append(badge(n, 'dot', initial(n)), el('span', 'body', n), el('span', 'cnt', count ? `${count} lieu${count > 1 ? 'x' : ''}` : 'vide'));
      main.onclick = () => openCatEditor(c || { name: n, orphan: true });
      row.append(main);
      if (c) {
        const up = el('button', 'mv', '↑'); up.type = 'button'; up.disabled = i === 0; up.setAttribute('aria-label', 'Monter');
        const dn = el('button', 'mv', '↓'); dn.type = 'button'; dn.disabled = i >= cats.length - 1; dn.setAttribute('aria-label', 'Descendre');
        up.onclick = () => moveCat(c, -1); dn.onclick = () => moveCat(c, 1);
        row.append(up, dn);
      }
      box.append(row);
    });
    $('cat-msg').textContent = store.noCatTable && store.mode !== 'local'
      ? 'Les catégories sont gardées sur ce téléphone pour l\'instant : lancez supabase-categories.sql dans Supabase pour les partager avec la liste.' : '';
  }
  async function moveCat(c, d) {
    const list = [...cats].sort((a, b) => a.position - b.position);
    const i = list.findIndex((x) => x.id === c.id); const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    try {
      for (const [k, x] of list.entries()) if (x.position !== k) { x.position = k; await store.catSave(x); }
      cats = list; afterCatsChange();
    } catch (e) { toast('Impossible de déplacer : ' + (e.message || e)); }
  }

  // Fiche d'édition : nom, icône (emoji, 2 lettres ou image), couleur, classement automatique, suppression.
  let editing = null; // copie de la catégorie modifiée
  function openCatEditor(c) {
    const inf = catInfo(c.name);
    editing = c.id ? { ...c } : c.orphan
      ? { id: null, name: c.name, icon_kind: inf.kind, icon: inf.icon, color: inf.color, base: CAT.baseOf(c.name), orphan: true }
      : { id: null, name: '', icon_kind: 'emoji', icon: '', color: null, base: null };
    if (!editing.color) editing.color = CAT.palette[(cats.length) % CAT.palette.length];
    $('cat-list-box').hidden = true; $('cat-editor').hidden = false;
    $('ce-title').textContent = c.id ? 'Modifier la catégorie' : c.orphan ? `« ${c.name} »` : 'Nouvelle catégorie';
    $('ce-name').value = editing.name;
    $('ce-icon').value = editing.icon_kind === 'image' ? '' : (editing.icon || '');
    $('ce-delete').hidden = !c.id && !c.orphan; $('ce-confirm').hidden = true; $('ce-msg').textContent = '';
    const sel = $('ce-base'); sel.textContent = '';
    sel.append(new Option('Jamais (je choisis à la main)', ''));
    CAT.bases.forEach((b) => sel.append(new Option(`${b.emoji} ${b.label}`, b.id)));
    sel.value = editing.base || '';
    renderEditor();
    if (!c.id && !c.orphan) $('ce-name').focus();
  }
  function renderEditor() {
    const e = editing;
    document.querySelectorAll('#ce-kind button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === e.icon_kind)));
    $('ce-icon').hidden = e.icon_kind === 'image';
    $('ce-icon').maxLength = e.icon_kind === 'letters' ? 2 : 8;
    $('ce-icon').placeholder = e.icon_kind === 'letters' ? 'Ex. RS' : 'Un emoji, ex. 🍜';
    $('ce-image-row').hidden = e.icon_kind !== 'image';
    const sw = $('ce-colors'); sw.textContent = '';
    for (const col of CAT.palette.concat(['#a0522d', '#868e96', '#212529'])) {
      const b = el('button', 'swatch'); b.type = 'button'; b.style.background = col; b.setAttribute('aria-label', 'Couleur ' + col);
      b.setAttribute('aria-pressed', String(e.color === col));
      b.onclick = () => { e.color = col; renderEditor(); };
      sw.append(b);
    }
    // Aperçu avec les valeurs en cours
    const prev = $('ce-preview'); prev.textContent = ''; prev.style.cssText = '';
    prev.style.background = e.color;
    prev.classList.remove('img', 'emo', 'two', 'one');
    if (e.icon_kind === 'image' && e.icon && /^data:|^https:/.test(e.icon)) { prev.style.backgroundImage = `url("${e.icon}")`; prev.classList.add('img'); }
    else {
      const t = (e.icon_kind === 'image' ? '' : e.icon || '').trim() || initial(e.name);
      prev.textContent = e.icon_kind === 'letters' ? t.slice(0, 2).toUpperCase() : t;
      prev.classList.add(e.icon_kind === 'letters' ? (prev.textContent.length > 1 ? 'two' : 'one') : 'emo');
    }
  }
  document.querySelectorAll('#ce-kind button').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.kind; if (editing.icon_kind === k) return;
      editing.icon_kind = k;
      if (k === 'letters') editing.icon = ($('ce-name').value || editing.name).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase();
      else if (k === 'emoji') editing.icon = CAT.bases.find((x) => x.id === editing.base)?.emoji || '';
      else editing.icon = editing.image || '';
      $('ce-icon').value = k === 'image' ? '' : editing.icon;
      renderEditor();
    };
  });
  $('ce-icon').addEventListener('input', () => {
    let v = $('ce-icon').value;
    if (editing.icon_kind === 'letters') v = v.replace(/\s/g, '').slice(0, 2).toUpperCase();
    else { const seg = window.Intl && Intl.Segmenter ? [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(v.trim())] : null; if (seg && seg.length) v = seg[seg.length - 1].segment; }
    $('ce-icon').value = v; editing.icon = v; renderEditor();
  });
  $('ce-name').addEventListener('input', () => { if (!editing.icon) renderEditor(); });
  $('ce-base').addEventListener('change', () => { editing.base = $('ce-base').value || null; });
  // Image : réduite à 128 px et enregistrée avec la catégorie.
  $('ce-image').addEventListener('change', () => {
    const f = $('ce-image').files && $('ce-image').files[0]; if (!f) return;
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => {
      const S = 128; const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
      const k = Math.max(S / img.width, S / img.height); const w = img.width * k; const h = img.height * k;
      cv.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      editing.icon = editing.image = cv.toDataURL('image/jpeg', 0.82); URL.revokeObjectURL(url); renderEditor();
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Image illisible'); };
    img.src = url; $('ce-image').value = '';
  });
  $('ce-cancel').onclick = () => renderCatManage();
  $('ce-save').onclick = async () => {
    const e = editing; const msg = $('ce-msg'); msg.textContent = '';
    const name = $('ce-name').value.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!name) { msg.textContent = 'Donnez un nom à la catégorie.'; return; }
    if (e.icon_kind === 'image' && !(e.icon && /^data:|^https:/.test(e.icon))) { msg.textContent = 'Choisissez une image, ou une autre icône.'; return; }
    const oldName = e.id ? cats.find((c) => c.id === e.id).name : e.name;
    const other = cats.find((c) => c.id !== e.id && sameCat(c.name, name));
    const btn = $('ce-save'); btn.disabled = true;
    try {
      if (other) {
        // Nom déjà pris : on fusionne dans l'autre catégorie.
        if (e.mergeOk !== other.id) { e.mergeOk = other.id; msg.textContent = `« ${other.name} » existe déjà : touchez encore Enregistrer pour fusionner les deux (ses lieux y passeront).`; return; }
        const n = oldName ? await moveCatPlaces(oldName, other.name) : 0;
        if (e.id) { await store.catRemove(e.id); cats = cats.filter((c) => c.id !== e.id); }
        if (!other.base && e.base) { other.base = e.base; Object.assign(other, await store.catSave(other)); }
        if (sameCat(catFilter, oldName)) catFilter = other.name;
        toast(`Fusionnée dans « ${other.name} »` + (n ? ` (${n} lieu${n > 1 ? 'x' : ''})` : ''));
      } else {
        const row = { id: e.id || uid(), name, icon_kind: e.icon_kind, icon: (e.icon || '').trim() || null, color: e.color, base: e.base || null, position: e.id ? e.position : nextPos() };
        const saved = await store.catSave(row);
        const i = cats.findIndex((c) => c.id === saved.id); if (i >= 0) cats[i] = saved; else cats.push(saved);
        if (oldName && oldName !== name) {
          const n = await moveCatPlaces(oldName, name);
          if (sameCat(catFilter, oldName)) catFilter = name;
          if (sameCat(selectedCat, oldName)) selectedCat = name;
          toast(`Catégorie enregistrée` + (n ? ` (${n} lieu${n > 1 ? 'x' : ''} renommé${n > 1 ? 's' : ''})` : ''));
        } else toast('Catégorie enregistrée');
      }
      afterCatsChange(); renderCatManage();
    } catch (err) { msg.textContent = 'Échec : ' + (err.message || err); }
    finally { btn.disabled = false; }
  };
  $('ce-delete').onclick = () => {
    const n = countOf(editing.name || '');
    $('ce-confirm-txt').textContent = n ? `Supprimer « ${editing.name} » ? ${n} lieu${n > 1 ? 'x n\'auront' : ' n\'aura'} plus de catégorie (les lieux restent sur la carte).` : `Supprimer « ${editing.name} » ?`;
    $('ce-confirm').hidden = false; $('ce-delete').hidden = true;
  };
  $('ce-no').onclick = () => { $('ce-confirm').hidden = true; $('ce-delete').hidden = false; };
  $('ce-yes').onclick = async () => {
    const e = editing;
    try {
      await moveCatPlaces(e.name, '');
      if (e.id) { await store.catRemove(e.id); cats = cats.filter((c) => c.id !== e.id); }
      if (sameCat(catFilter, e.name)) catFilter = null;
      if (sameCat(selectedCat, e.name)) selectedCat = null;
      toast(`« ${e.name} » supprimée`); afterCatsChange(); renderCatManage();
    } catch (err) { $('ce-msg').textContent = 'Échec : ' + (err.message || err); }
  };
  $('cat-new-btn').onclick = () => openCatEditor({ name: '' });
  $('btn-cats').onclick = () => { closeSheet('sheet-settings'); openSheet('sheet-cats'); };


  function openAdd(p) {
    const f = p || {};
    inboxCur = null; $('inbox-step').hidden = true;
    $('add-title').textContent = f.id ? 'Modifier' : 'Nouveau lieu';
    $('f-id').value = f.id || '';
    $('f-url').value = f.url || '';
    $('f-name').value = f.name || '';
    $('f-address').value = f.address || '';
    $('f-search').value = ''; $('suggestions').textContent = '';
    $('f-caption').value = f.caption || ''; checkUrl.last = null; aiRun++; aiResults = []; $('ai-box').hidden = true; setLoading(''); shots = []; renderShots();
    $('f-note').value = f.note || '';
    $('f-visited').checked = !!f.visited;
    ['url-msg', 'search-msg', 'caption-msg', 'save-msg'].forEach((id) => { $(id).textContent = ''; $(id).classList.remove('err'); });
    selectedCat = f.id ? catOf(f) : (catFilter && catFilter !== 'none' ? catFilter : null);
    catTouched = (f.id && rawCat(f) !== undefined) || (!f.id && !!selectedCat);
    $('f-cat-name').hidden = true;
    clearDraft(); sessionToken = null;
    if (hasPos(f)) setDraft({ lat: f.lat, lng: f.lng, place_id: f.place_id || null, name: f.name, address: f.address });
    showPicked(); renderCatPicker(); checkUrl();
    onCaption(); updateAddMany();
    openSheet('sheet-add');
    if (f.caption && !f.id && aiAvailable()) findPlaces();
  }

  $('form-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('save-msg'); msg.classList.remove('err');
    if (catEdit) await applyCatEdit();
    if (aiChecked().length) { saveMany(); return; }
    const name = ($('f-name').value || (draft && draft.name) || $('f-search').value).trim();
    if (!name) { msg.textContent = 'Choisissez un lieu, ou placez le repère à la main.'; msg.classList.add('err'); $('f-search').focus(); return; }
    const id = $('f-id').value || uid();
    const old = places.find((p) => p.id === id) || {};
    const p = {
      ...old, id, name,
      url: $('f-url').value.trim() || null,
      address: $('f-address').value.trim() || (draft && draft.address) || null,
      // '' = « sans catégorie » choisi à la main (le classement automatique n'y touche plus).
      category: selectedCat || (catTouched ? '' : (draft && draft.category) || autoCat(CAT.guessId({ name, collection: old.collection })) || null),
      note: $('f-note').value.trim() || null,
      visited: $('f-visited').checked,
      lat: draft ? draft.lat : null, lng: draft ? draft.lng : null,
      place_id: draft ? (draft.place_id || null) : null,
      created_at: old.created_at || new Date().toISOString(),
    };
    const btn = $('btn-save'); btn.disabled = true;
    try {
      await store.save(p);
      closeSheet('sheet-add');
      await refresh();
      inboxDone();
      if (hasPos(p) && map) { map.panTo({ lat: p.lat, lng: p.lng }); if (map.getZoom() < 14) map.setZoom(15); }
      toast(hasPos(p) ? 'Ajouté à la carte' : 'Enregistré, sans repère');
    } catch (err) { msg.textContent = 'Échec de l\'enregistrement : ' + (err.message || err); msg.classList.add('err'); }
    finally { btn.disabled = false; }
  });

  // ---------- Fiche ----------
  const WEEK = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  async function openDetail(p) {
    current = p;
    const hero = $('d-photo'); hero.style.backgroundImage = ''; hero.classList.add('none');
    $('d-name').textContent = p.name;
    const pc = catOf(p); const dc = $('d-category'); dc.hidden = !pc; dc.textContent = '';
    if (pc) { dc.append(badge(pc, 'cbadge'), pc); dc.style.color = catInfo(pc).color; }
    showVisited(p);
    $('d-sub').textContent = '';
    $('d-address').textContent = p.address || (hasPos(p) ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : 'Pas d\'adresse');
    $('d-note-row').hidden = !p.note; $('d-note').textContent = p.note || '';
    $('d-by-row').hidden = !p.added_by; $('d-by').textContent = p.added_by || '';
    $('d-hours-row').hidden = true; $('d-web-row').hidden = true;
    const go = $('d-go');
    go.hidden = !hasPos(p);
    if (hasPos(p)) go.href = `https://maps.apple.com/?daddr=${p.lat},${p.lng}&q=${encodeURIComponent(p.name)}`;
    const ig = $('d-insta'); ig.hidden = !(p.url && /^https:\/\//.test(p.url)); if (!ig.hidden) ig.href = p.url;
    const gm = $('d-gmaps');
    gm.hidden = !(p.place_id || hasPos(p));
    gm.href = p.place_id
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${encodeURIComponent(p.place_id)}`
      : (hasPos(p) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : '#');
    $('d-embed').textContent = '';
    $('d-show-post').hidden = !parseInstagram(p.url);
    $('d-confirm').hidden = true; $('d-delete').hidden = false;
    openSheet('sheet-detail');
    if (hasPos(p) && map) map.panTo({ lat: p.lat, lng: p.lng });

    // Infos Google à jour (photo, note, horaires), chargées à l'ouverture.
    if (!p.place_id || !G) return;
    try {
      const place = new G.Place({ id: p.place_id });
      await place.fetchFields({ fields: ['photos', 'rating', 'userRatingCount', 'primaryTypeDisplayName', 'regularOpeningHours', 'utcOffsetMinutes', 'websiteURI', 'businessStatus'] });
      if (current !== p) return;
      if (place.photos && place.photos[0]) {
        hero.style.backgroundImage = `url("${place.photos[0].getURI({ maxWidth: 1000 }).replace(/"/g, '')}")`;
        hero.classList.remove('none');
      }
      const bits = [];
      if (place.rating) bits.push(`★ ${place.rating.toFixed(1)} (${place.userRatingCount || 0} avis)`);
      if (place.primaryTypeDisplayName) bits.push(place.primaryTypeDisplayName);
      if (place.businessStatus === 'CLOSED_PERMANENTLY') bits.push('Fermé définitivement');
      $('d-sub').textContent = bits.join(' · ');
      const oh = place.regularOpeningHours;
      if (oh && oh.weekdayDescriptions && oh.weekdayDescriptions.length) {
        const box = $('d-hours'); box.textContent = '';
        let open = null; try { open = await place.isOpen(); } catch (e) { /* inconnu */ }
        if (open !== null && open !== undefined) { box.append(el('span', open ? 'open' : 'closed', open ? 'Ouvert maintenant' : 'Fermé maintenant'), ' · '); }
        const today = WEEK[new Date().getDay()];
        const line = oh.weekdayDescriptions.find((l) => l.toLowerCase().startsWith(today)) || '';
        box.append(line ? 'Aujourd\'hui ' + line.replace(/^[^:]+:\s*/, '') : '');
        $('d-hours-row').hidden = false;
      }
      if (place.websiteURI && /^https?:\/\//.test(place.websiteURI)) {
        const a = $('d-web'); a.href = place.websiteURI; a.textContent = place.websiteURI.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
        $('d-web-row').hidden = false;
      }
    } catch (e) { /* infos Google facultatives */ }
  }
  $('d-show-post').onclick = () => {
    const parsed = parseInstagram(current && current.url); if (!parsed) return;
    $('d-show-post').hidden = true;
    const bq = el('blockquote', 'instagram-media');
    bq.setAttribute('data-instgrm-permalink', parsed.url + '?utm_source=ig_embed');
    bq.setAttribute('data-instgrm-version', '14');
    const a = el('a', '', 'Chargement du post…'); a.href = parsed.url; a.target = '_blank'; a.rel = 'noopener';
    bq.append(a); $('d-embed').append(bq);
    loadEmbed().then(() => window.instgrm && window.instgrm.Embeds.process()).catch(() => { a.textContent = 'Voir le post sur Instagram'; });
  };
  // Bouton « Testé » de la fiche : bascule et enregistre tout de suite, sans passer par Modifier.
  function showVisited(p) {
    const on = !!p.visited, b = $('d-visit');
    $('d-visited').hidden = !on;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    $('d-visit-label').textContent = on ? 'Testé' : 'Testé ?';
  }
  $('d-visit').onclick = async () => {
    const p = current; if (!p) return;
    const b = $('d-visit'); if (b.disabled) return;
    const was = !!p.visited;
    p.visited = !was; showVisited(p); b.disabled = true;
    try {
      await store.setVisited(p.id, p.visited);
      renderAll();
      toast(p.visited ? 'Marqué comme testé' : 'Retiré des lieux testés');
    } catch (err) {
      p.visited = was; if (current === p) showVisited(p);
      toast('Échec de l\'enregistrement : ' + (err.message || err));
    } finally { b.disabled = false; }
  };
  $('d-edit').onclick = () => { const p = current; closeSheet('sheet-detail'); openAdd(p); };
  $('d-delete').onclick = () => { $('d-delete').hidden = true; $('d-confirm').hidden = false; };
  $('d-delete-no').onclick = () => { $('d-delete').hidden = false; $('d-confirm').hidden = true; };
  $('d-delete-yes').onclick = async () => {
    try { await store.remove(current.id); closeSheet('sheet-detail'); await refresh(); toast('Lieu supprimé'); }
    catch (e) { toast('Échec de la suppression : ' + (e.message || e)); }
  };

  // ---------- Boutons ----------
  $('btn-add').onclick = () => { if (!store.ready) { openSheet('sheet-settings'); return; } openAdd(); };
  $('btn-list').onclick = () => { renderList(); openSheet('sheet-list'); };
  $('btn-settings').onclick = () => openSheet('sheet-settings');
  $('q').addEventListener('input', () => { query = $('q').value; renderAll(false); });
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('q').blur(); renderAll(true); } });
  // Position actuelle : point bleu suivi en continu, avec cercle de précision.
  let me = null;           // {lat, lng, acc}
  let meMarker = null, meCircle = null, watchId = null, centerNext = false;
  function showMe(pos) {
    me = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
    $('btn-locate').classList.add('on');
    checkNear();
    if (!map) return;
    const p = { lat: me.lat, lng: me.lng };
    if (!meMarker) {
      meMarker = new G.AdvancedMarkerElement({ map, position: p, content: el('div', 'me-dot'), title: 'Vous êtes ici', zIndex: 1000 });
      meCircle = new G.Circle({ map, center: p, radius: me.acc, clickable: false, strokeColor: '#0a84ff', strokeOpacity: .35, strokeWeight: 1, fillColor: '#0a84ff', fillOpacity: .12 });
    } else { meMarker.position = p; meCircle.setCenter(p); meCircle.setRadius(me.acc); }
    if (centerNext) { centerNext = false; map.panTo(p); if (map.getZoom() < 15) map.setZoom(15); }
  }
  function startWatch(center) {
    if (!navigator.geolocation) { toast('Localisation indisponible'); return; }
    centerNext = center;
    if (watchId !== null) { if (center && me) showMe({ coords: { latitude: me.lat, longitude: me.lng, accuracy: me.acc } }); return; }
    watchId = navigator.geolocation.watchPosition(showMe, (err) => {
      navigator.geolocation.clearWatch(watchId); watchId = null; $('btn-locate').classList.remove('on');
      if (center) toast(err.code === 1 ? 'Autorisez la localisation : Réglages > Confidentialité > Service de localisation > Safari' : 'Position introuvable pour le moment');
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 });
  }
  $('btn-locate').onclick = () => startWatch(true);
  // Si la localisation est déjà autorisée, afficher le point bleu dès l'ouverture (sans déplacer la carte).
  async function autoLocate() {
    try { const st = await navigator.permissions.query({ name: 'geolocation' }); if (st.state === 'granted') startWatch(false); } catch (e) { /* non pris en charge */ }
  }

  // ---------- À proximité ----------
  // Dans l'app : bandeau avec l'adresse pas encore testée la plus proche, à moins de N minutes à pied.
  // App fermée : iOS ne laisse pas une app web suivre la position en arrière-plan, donc un Raccourci iOS
  // (automatisation) envoie la position à la fonction Supabase « proches », qui répond par le texte de la notification.
  const NEAR_KEY = 'nos-adresses.near.min.v1';
  const M_PER_MIN = 70; // à vol d'oiseau, détours des rues compris (≈ 85 m de trajet par minute)
  let nearMin = 10;
  try { nearMin = Number(localStorage.getItem(NEAR_KEY)) || 10; } catch (e) { /* rien */ }
  const nearHidden = new Set();
  let nearFirst = null;
  function distM(a, b) {
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(h));
  }
  const walkMin = (m) => Math.max(1, Math.round(m / M_PER_MIN));
  function nearby() {
    if (!me) return [];
    return places.filter((p) => hasPos(p) && !p.visited)
      .map((p) => ({ p, m: distM(me, p) }))
      .filter((x) => x.m <= nearMin * M_PER_MIN)
      .sort((a, b) => a.m - b.m);
  }
  function checkNear() {
    const box = $('near'); if (!box) return;
    const list = nearby().filter((x) => !nearHidden.has(x.p.id));
    if (!list.length) { box.hidden = true; nearFirst = null; return; }
    nearFirst = list[0].p;
    $('near-name').textContent = nearFirst.name;
    const more = list.length - 1;
    $('near-sub').textContent = `À ${walkMin(list[0].m)} min à pied` + (more ? ` · et ${more} autre${more > 1 ? 's' : ''} près d'ici` : ' · pas encore testé');
    box.hidden = false;
  }
  $('near-open').onclick = () => { if (nearFirst) openDetail(nearFirst); };
  $('near-x').onclick = () => { nearby().forEach((x) => nearHidden.add(x.p.id)); checkNear(); };

  function renderNearSettings() {
    const pick = $('near-radius'); pick.textContent = '';
    for (const n of [5, 10, 15, 20]) {
      const c = btn(`${n} min à pied`, 'chip', async () => {
        nearMin = n; try { localStorage.setItem(NEAR_KEY, String(n)); } catch (e) { /* rien */ }
        nearHidden.clear(); checkNear(); renderNearSettings();
        if (sb && store.session) await sb.from('nearby_keys').update({ minutes: n }).eq('user_id', store.session.user.id);
      });
      c.setAttribute('aria-pressed', String(n === nearMin)); pick.append(c);
    }
    renderShortcut();
  }

  async function renderShortcut() {
    const box = $('near-shortcut'); box.textContent = '';
    box.append(el('p', 'hint', 'Dans l\'app : un bandeau s\'affiche en haut de la carte. App fermée : iOS ne permet pas à une app web de suivre votre position, mais un Raccourci iOS peut le faire à votre place et vous envoyer une notification.'));
    if (store.mode === 'local' || !store.session) { box.append(el('p', 'hint', 'Connectez-vous pour activer la notification app fermée.')); return; }
    const { data, error } = await sb.from('nearby_keys').select('key,minutes').eq('user_id', store.session.user.id).maybeSingle();
    if (error) { box.append(el('p', 'hint err', 'Notifications indisponibles : ' + (/nearby_keys/.test(error.message) ? 'relancez supabase.sql dans Supabase.' : error.message))); return; }
    if (!data) {
      box.append(btn('Activer la notification app fermée', 'big', async () => {
        const r = await sb.from('nearby_keys').insert({ minutes: nearMin });
        if (r.error) toast('Activation impossible : ' + r.error.message); else renderShortcut();
      }));
      return;
    }
    if (data.minutes !== nearMin) sb.from('nearby_keys').update({ minutes: nearMin }).eq('key', data.key).then(() => {});
    const link = `${CFG.supabaseUrl}/functions/v1/proches?cle=${data.key}&lat=`;
    const inp = el('input', 'near-link'); inp.type = 'text'; inp.readOnly = true; inp.value = link; inp.id = 'near-link'; inp.setAttribute('aria-label', 'Lien personnel');
    const msg = el('p', 'hint');
    const row = el('div', 'field-row wrap');
    row.append(
      btn('Copier le lien', 'mini', async () => {
        try { await navigator.clipboard.writeText(link); msg.textContent = 'Lien copié.'; } catch (e) { inp.select(); msg.textContent = 'Sélectionnez le lien et copiez-le.'; }
      }),
      btn('Tester ici', 'mini', () => testShortcut(link, msg)),
      btn('Nouveau lien', 'mini', async () => {
        await sb.from('nearby_keys').delete().eq('key', data.key);
        await sb.from('nearby_keys').insert({ minutes: nearMin });
        toast('Nouveau lien créé : mettez à jour le Raccourci'); renderShortcut();
      }),
    );
    const steps = el('ol', 'steps');
    [
      'Ouvrez l\'app Raccourcis, onglet « Automatisation », puis « + ».',
      'Choisissez quand vérifier : « App » (quand Instagram, Plans ou Google Maps est ouvert) ou « Heure de la journée » (par exemple 12 h et 19 h). Cochez « Exécuter immédiatement », puis « Nouveau raccourci vide ».',
      'Ajoutez l\'action « Obtenir l\'emplacement actuel ».',
      'Ajoutez l\'action « Texte » et collez le lien. Juste après « lat= », touchez « Emplacement actuel » au-dessus du clavier, puis touchez la variable et choisissez « Latitude ». Tapez « &lng= » et ajoutez de la même façon « Longitude ».',
      'Ajoutez « Obtenir le contenu de l\'URL » (il prend le Texte tout seul).',
      'Ajoutez « Si » : « Contenu de l\'URL » « a une valeur », puis dedans « Afficher la notification » avec « Contenu de l\'URL ».',
    ].forEach((t) => steps.append(el('li', '', t)));
    box.append(el('span', 'group-label sub', 'Votre lien personnel'), inp, row, msg, steps,
      el('p', 'hint', 'Le Raccourci ne prévient que s\'il y a une adresse pas encore testée assez près, et une seule fois toutes les 12 heures par lieu. Ne partagez pas ce lien.'));
  }

  function testShortcut(link, msg) {
    msg.classList.remove('err'); msg.textContent = 'Test en cours…';
    const run = async (lat, lng) => {
      try {
        const r = await fetch(`${link}${lat}&lng=${lng}&essai=1`);
        const t = (await r.text()).trim();
        if (!r.ok && !t) throw new Error(String(r.status));
        msg.textContent = t ? 'Le Raccourci afficherait : ' + t : `Le lien fonctionne. Rien à moins de ${nearMin} min à pied d'ici, donc pas de notification.`;
        if (!r.ok) msg.classList.add('err');
      } catch (e) {
        msg.classList.add('err');
        msg.textContent = 'La fonction « proches » ne répond pas : installez-la dans Supabase (voir LISEZMOI), vérification JWT désactivée.';
      }
    };
    if (me) { run(me.lat, me.lng); return; }
    if (!navigator.geolocation) { msg.textContent = 'Localisation indisponible.'; return; }
    navigator.geolocation.getCurrentPosition((p) => run(p.coords.latitude, p.coords.longitude),
      () => { msg.classList.add('err'); msg.textContent = 'Autorisez la localisation pour tester.'; }, { timeout: 15000, maximumAge: 60000 });
  }


  // ---------- Raccourci « Let's Eat » (feuille de partage d'Instagram) ----------
  // Le Raccourci envoie le lien du post à la fonction Supabase « partage », qui le range dans la table inbox.
  // Ici : un bandeau « N posts envoyés depuis Instagram » ; chaque post s'ouvre avec l'IA déjà lancée,
  // et une fois enregistré (ou ignoré) le suivant s'ouvre tout seul.
  let inbox = [];      // [{id, url, created_at}] du plus ancien au plus récent
  let inboxCur = null; // post en cours de traitement
  async function loadInbox() {
    if (!sb || !store.session) { inbox = []; renderInbox(); return; }
    const { data, error } = await sb.from('inbox').select('id,url,created_at').order('created_at');
    inbox = error ? [] : data; renderInbox();
  }
  function renderInbox() {
    const box = $('inbox'); if (!box) return;
    const n = inbox.length;
    box.hidden = !n || !store.ready;
    $('inbox-name').textContent = n > 1 ? `${n} posts envoyés depuis Instagram` : '1 post envoyé depuis Instagram';
  }
  function processInbox() {
    if (!inbox.length || !store.ready) return;
    const it = inbox[0];
    const ig = parseInstagram(it.url);
    openAdd({ url: ig ? ig.url : it.url });
    inboxCur = it;
    $('inbox-pos').textContent = inbox.length > 1 ? `Envoyé depuis Instagram · 1 sur ${inbox.length}` : 'Envoyé depuis Instagram';
    $('inbox-step').hidden = false;
  }
  async function inboxDone(next = true) {
    const it = inboxCur; if (!it) return;
    inboxCur = null; $('inbox-step').hidden = true;
    inbox = inbox.filter((x) => x.id !== it.id); renderInbox();
    await sb.from('inbox').delete().eq('id', it.id);
    if (next && inbox.length) setTimeout(processInbox, 900);
  }
  $('inbox-open').onclick = processInbox;
  $('inbox-skip').onclick = async () => {
    const more = inbox.length > 1;
    if (!more) closeSheet('sheet-add');
    await inboxDone(false);
    if (more) processInbox(); else toast('Post ignoré');
  };

  async function renderShareShortcut() {
    const box = $('share-shortcut'); if (!box) return; box.textContent = '';
    box.append(el('p', 'hint', 'Le plus simple : un Raccourci iOS « Let\'s Eat ». Dans Instagram, avion en papier, puis « Partager » et « Let\'s Eat » : le post arrive ici, l\'IA retrouve les lieux, il ne reste qu\'à cocher.'));
    if (store.mode === 'local' || !store.session) { box.append(el('p', 'hint', 'Connectez-vous pour créer le Raccourci.')); return; }
    const { data, error } = await sb.from('share_keys').select('key').eq('user_id', store.session.user.id).maybeSingle();
    if (error) { box.append(el('p', 'hint err', 'Raccourci indisponible : ' + (/share_keys/.test(error.message) ? 'relancez supabase.sql dans Supabase.' : error.message))); return; }
    if (!data) {
      box.append(btn('Créer mon lien pour le Raccourci', 'big', async () => {
        const r = await sb.from('share_keys').insert({});
        if (r.error) toast('Création impossible : ' + r.error.message); else renderShareShortcut();
      }));
      return;
    }
    const link = `${CFG.supabaseUrl}/functions/v1/partage?cle=${data.key}&url=`;
    const inp = el('input', 'near-link'); inp.type = 'text'; inp.readOnly = true; inp.value = link; inp.setAttribute('aria-label', 'Lien personnel du Raccourci');
    const msg = el('p', 'hint');
    const row = el('div', 'field-row wrap');
    row.append(
      btn('Copier le lien', 'mini', async () => {
        try { await navigator.clipboard.writeText(link); msg.textContent = 'Lien copié.'; } catch (e) { inp.select(); msg.textContent = 'Sélectionnez le lien et copiez-le.'; }
      }),
      btn('Tester', 'mini', async () => {
        msg.classList.remove('err'); msg.textContent = 'Test en cours…';
        try {
          const r = await fetch(`${CFG.supabaseUrl}/functions/v1/partage?cle=${data.key}&essai=1`);
          const t = (await r.text()).trim();
          if (!r.ok) throw new Error(t || String(r.status));
          msg.textContent = t;
        } catch (e) { msg.classList.add('err'); msg.textContent = 'La fonction « partage » ne répond pas : installez-la dans Supabase (voir LISEZMOI), vérification JWT désactivée.'; }
      }),
      btn('Nouveau lien', 'mini', async () => {
        await sb.from('share_keys').delete().eq('key', data.key);
        await sb.from('share_keys').insert({});
        toast('Nouveau lien créé : mettez à jour le Raccourci'); renderShareShortcut();
      }),
    );
    const steps = el('ol', 'steps');
    [
      'Touchez « Copier le lien » ci-dessus.',
      'Ouvrez l\'app Raccourcis, onglet « Raccourcis », touchez « + ». Touchez le nom en haut et appelez-le « Let\'s Eat ».',
      'Touchez ⓘ en bas (ou le nom en haut, puis « Détails ») et activez « Afficher dans la feuille de partage ». Un bloc « Recevoir … de la Feuille de partage » apparaît : touchez « Continuer » à droite de « Si aucune entrée » et choisissez « Obtenir le presse-papiers ».',
      'Ajoutez l\'action « Texte ». Collez le lien, puis juste après « url= », touchez « Entrée du raccourci » au-dessus du clavier.',
      'Ajoutez l\'action « Obtenir le contenu de l\'URL » (elle prend le Texte toute seule).',
      'Ajoutez l\'action « Afficher la notification » et mettez-y « Contenu de l\'URL ». Touchez OK.',
      'Dans Instagram : avion en papier sous le post, puis « Partager » (ou « Plus »), et « Let\'s Eat » dans la liste. La première fois, touchez « Toujours autoriser ».',
    ].forEach((t) => steps.append(el('li', '', t)));
    box.append(el('span', 'group-label sub', 'Votre lien personnel'), inp, row, msg, steps,
      el('p', 'hint', 'Chacun crée son propre Raccourci depuis son téléphone. Les posts envoyés s\'affichent en haut de la carte à la prochaine ouverture de l\'app. Ne partagez pas ce lien.'));
  }

  // ---------- Réglages ----------
  async function signInGoogle() {
    const msg = $('login-msg'); msg.textContent = 'Ouverture de Google…'; msg.classList.remove('err');
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) { msg.textContent = 'Connexion Google impossible : ' + error.message; msg.classList.add('err'); }
  }
  $('btn-google').onclick = signInGoogle;

  function btn(label, cls, fn) { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b; }

  async function renderAccount() {
    const box = $('s-account'); box.textContent = '';
    const lists = $('s-lists'); lists.textContent = ''; lists.hidden = true;
    if (store.mode === 'local') {
      box.append(el('span', 'group-label', 'Partage'), el('p', 'hint', 'Mode test : les adresses sont enregistrées sur ce téléphone seulement. Le partage s\'active dès que la base partagée est configurée.'));
      $('form-login').hidden = true; return;
    }
    if (!store.session) { box.append(el('span', 'group-label', 'Compte')); $('form-login').hidden = false; return; }
    $('form-login').hidden = true;
    box.append(el('span', 'group-label', 'Compte'), el('p', '', store.who), btn('Se déconnecter', 'mini', () => sb.auth.signOut()));
    if (!store.list) {
      lists.hidden = false;
      lists.append(el('span', 'group-label', 'Mes listes'), el('p', 'hint err', 'Vos listes n\'ont pas pu être chargées' + (store.listError ? ' : ' + store.listError : '.')),
        btn('Réessayer', 'mini', async () => { await store.loadLists(); refresh(true); renderAccount(); renderBanner(); }));
      return;
    }

    // Listes : choisir, créer, renommer
    lists.hidden = false;
    lists.append(el('span', 'group-label', 'Mes listes'));
    const pick = el('div', 'coll-picker');
    for (const l of store.lists) {
      const c = btn(l.name, 'chip', () => { store.setList(l.id); refresh(true); renderAccount(); });
      c.setAttribute('aria-pressed', String(l.id === store.listId)); pick.append(c);
    }
    pick.append(btn('+ Nouvelle liste', 'chip', () => { newRow.hidden = false; newIn.focus(); }));
    lists.append(pick);
    const newRow = el('div', 'field-row'); newRow.hidden = true;
    const newIn = el('input'); newIn.type = 'text'; newIn.id = 'new-list'; newIn.placeholder = 'Nom de la liste';
    newRow.append(newIn, btn('Créer', 'mini', async () => {
      const v = newIn.value.trim(); if (!v) return;
      try { await store.createList(v); refresh(true); renderAccount(); } catch (e) { toast('Création impossible : ' + e.message); }
    }));
    lists.append(newRow);

    // Partage de la liste active
    const cur = store.list;
    const head = el('div', 'list-head');
    head.append(el('strong', '', cur.name), btn('Renommer', 'link', () => { renRow.hidden = false; renIn.value = cur.name; renIn.focus(); }));
    lists.append(head);
    const renRow = el('div', 'field-row'); renRow.hidden = true;
    const renIn = el('input'); renIn.type = 'text'; renIn.id = 'rename-list';
    renRow.append(renIn, btn('OK', 'mini', async () => {
      const v = renIn.value.trim(); if (!v) return;
      try { await store.renameList(v); renderAccount(); renderBanner(); } catch (e) { toast('Renommage impossible : ' + e.message); }
    }));
    lists.append(renRow);

    const who = el('div', 'members'); lists.append(who);
    try {
      const { members, invites } = await store.members();
      for (const m of members) {
        const r = el('div', 'member');
        r.append(el('span', '', (m.email || 'Membre') + (m.user_id === store.session.user.id ? ' (vous)' : '')), el('span', 'hint', m.role === 'owner' ? 'Propriétaire' : 'Membre'));
        who.append(r);
      }
      for (const e of invites) {
        const r = el('div', 'member');
        r.append(el('span', '', e), btn('Annuler l\'invitation', 'link', async () => { await store.cancelInvite(e).catch(() => {}); renderAccount(); }));
        who.append(r);
      }
    } catch (e) { who.append(el('p', 'hint err', 'Membres indisponibles : ' + e.message)); }

    const inv = el('div', 'field-row');
    const invIn = el('input'); invIn.type = 'email'; invIn.id = 'invite-email'; invIn.placeholder = 'E-mail Google à inviter'; invIn.autocomplete = 'off';
    const invMsg = el('p', 'hint');
    inv.append(invIn, btn('Partager', 'mini', async () => {
      const v = invIn.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { invMsg.textContent = 'Saisissez une adresse e-mail valide.'; invMsg.classList.add('err'); return; }
      try { await store.invite(v); renderAccount(); toast(`${v} peut maintenant rejoindre la liste`); }
      catch (e) { invMsg.textContent = 'Partage impossible : ' + e.message; invMsg.classList.add('err'); }
    }));
    lists.append(inv, invMsg, el('p', 'hint', 'La personne voit la liste dès qu\'elle se connecte avec ce compte Google. Aucun e-mail n\'est envoyé : prévenez-la.'));
    if (store.lists.length > 1) {
      lists.append(btn('Quitter cette liste', 'link danger', async () => {
        try { await store.leaveList(); refresh(true); renderAccount(); renderBanner(); } catch (e) { toast('Impossible de quitter : ' + e.message); }
      }));
    }
  }
  $('btn-export').onclick = async () => {
    const json = JSON.stringify(places, null, 1);
    try { await navigator.clipboard.writeText(json); $('backup-msg').textContent = `${places.length} lieux copiés dans le presse-papiers.`; }
    catch (e) { $('import-box').hidden = false; $('import-text').value = json; $('import-text').select(); $('backup-msg').textContent = 'Copie automatique refusée : le texte est sélectionné ci-dessus.'; }
  };
  $('btn-import-toggle').onclick = () => { $('import-box').hidden = !$('import-box').hidden; };
  $('btn-import').onclick = async () => {
    const msg = $('backup-msg');
    try {
      const arr = JSON.parse($('import-text').value); if (!Array.isArray(arr)) throw new Error();
      let n = 0;
      for (const r of arr) {
        if (!r || !r.name) continue;
        await store.save({
          id: r.id || uid(), name: String(r.name), url: r.url || null, address: r.address || null, collection: r.collection || null,
          category: CAT.name(r.category),
          note: r.note || null, visited: !!r.visited, place_id: r.place_id || null,
          lat: typeof r.lat === 'number' ? r.lat : null, lng: typeof r.lng === 'number' ? r.lng : null,
          created_at: r.created_at || new Date().toISOString(),
        });
        n++;
      }
      msg.textContent = `${n} lieux importés.`; $('import-text').value = ''; refresh(true);
    } catch (e) { msg.textContent = 'Ce texte n\'est pas un export valide.'; }
  };

  // ---------- Démarrage ----------
  async function start() {
    renderBanner();
    const mapReady = initMap().catch((e) => {
      if (e.message === 'nokey') showMapError('Carte non configurée', 'Ajoutez la clé Google Maps dans config.js.');
      else showMapError('La carte ne se charge pas', 'Vérifiez la connexion internet, puis rouvrez l\'app.');
    });
    await store.init();
    renderBanner();
    places = await store.list_().catch(() => []);
    await loadCats();
    renderAll(false);
    await mapReady;
    autoLocate();
    renderAll(true);
    backfillCategories();
    store.subscribe(() => refresh(), async () => { await loadCats(); renderAll(false); });
    loadInbox();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); loadInbox(); } });
    const params = new URLSearchParams(location.search);
    const incoming = params.get('url') || params.get('text') || params.get('title');
    if (incoming) {
      history.replaceState(null, '', location.pathname);
      const ig = parseInstagram(incoming);
      if (store.ready) openAdd({ url: ig ? ig.url : incoming, caption: ig ? '' : incoming });
    }
  }
  start();

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__nosAdresses = { parseInstagram, guessAddress };
})();
