/* Nos adresses : carte partagée des lieux repérés sur Instagram. */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const PALETTE = ['#0f766e', '#c2410c', '#7c3aed', '#be123c', '#1d4ed8', '#a16207', '#15803d', '#db2777', '#0e7490', '#4d7c0f'];

  // ---------- Stockage ----------
  // Deux modes : "local" (cet appareil uniquement) et "partagé" (Supabase, si config.js est rempli).
  const LOCAL_KEY = 'nos-adresses.places.v1';
  const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

  const store = {
    mode: sb ? 'shared' : 'local',
    session: null,
    async init() {
      if (!sb) return;
      const { data } = await sb.auth.getSession();
      this.session = data.session;
      sb.auth.onAuthStateChange((_e, s) => { this.session = s; refresh(); renderAccount(); });
    },
    get ready() { return this.mode === 'local' || !!this.session; },
    async list() {
      if (this.mode === 'local') {
        try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch (e) { return []; }
      }
      if (!this.session) return [];
      const { data, error } = await sb.from('places').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async save(p) {
      if (this.mode === 'local') {
        const all = await this.list();
        const i = all.findIndex((x) => x.id === p.id);
        if (i >= 0) all[i] = p; else all.unshift(p);
        localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
        return p;
      }
      const row = { ...p, added_by: p.added_by || (this.session && this.session.user.email) };
      const { data, error } = await sb.from('places').upsert(row).select().single();
      if (error) throw error;
      return data;
    },
    async remove(id) {
      if (this.mode === 'local') {
        const all = (await this.list()).filter((x) => x.id !== id);
        localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
        return;
      }
      const { error } = await sb.from('places').delete().eq('id', id);
      if (error) throw error;
    },
    subscribe(cb) {
      if (!sb) return;
      sb.channel('places-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'places' }, cb)
        .subscribe();
    },
  };

  // ---------- État ----------
  let places = [];
  let filter = null; // nom de collection ou null
  let view = 'map';
  let draft = null;  // {lat, lng} du lieu en cours d'ajout
  let picking = false;
  let current = null; // lieu affiché en détail

  // ---------- Carte ----------
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView(CFG.defaultCenter || [48.8566, 2.3522], CFG.defaultZoom || 12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap',
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let draftMarker = null;

  function colorFor(name) {
    if (!name) return '#64748b';
    let h = 0;
    for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function pinIcon(color, extra) {
    return L.divIcon({
      className: '', iconSize: [26, 26], iconAnchor: [13, 30],
      html: `<div class="pin ${extra || ''}" style="background:${color};position:relative"></div>`,
    });
  }

  function visible() { return places.filter((p) => !filter || (p.collection || 'Sans collection') === filter); }

  function renderMap(fit) {
    layer.clearLayers();
    const pts = [];
    for (const p of visible()) {
      if (typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(colorFor(p.collection), p.visited ? 'visited' : ''), title: p.name });
      m.on('click', () => openDetail(p));
      m.addTo(layer);
      pts.push([p.lat, p.lng]);
    }
    if (fit && pts.length) map.fitBounds(pts, { padding: [50, 50], maxZoom: 15 });
  }

  function renderFilters() {
    const nav = $('filters');
    const names = [...new Set(places.map((p) => p.collection || 'Sans collection'))].sort((a, b) => a.localeCompare(b, 'fr'));
    nav.textContent = '';
    if (names.length < 2) { filter = null; return; }
    const mk = (label, value, color) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip';
      b.setAttribute('aria-pressed', String(filter === value));
      if (color) { const s = document.createElement('span'); s.className = 'sw'; s.style.background = color; b.append(s); }
      b.append(label);
      b.onclick = () => { filter = filter === value ? null : value; renderAll(true); };
      nav.append(b);
    };
    mk('Tout', null);
    names.forEach((n) => mk(n, n, colorFor(n === 'Sans collection' ? '' : n)));
    // datalist
    const dl = $('collections-list'); dl.textContent = '';
    names.filter((n) => n !== 'Sans collection').forEach((n) => { const o = document.createElement('option'); o.value = n; dl.append(o); });
  }

  function renderList() {
    const el = $('list'); el.textContent = '';
    const items = visible();
    if (!items.length) {
      const d = document.createElement('p'); d.className = 'empty';
      d.textContent = places.length ? 'Aucun lieu dans cette collection.' : 'Aucun lieu pour l\'instant. Touchez « + Ajouter un post » pour enregistrer le premier.';
      el.append(d); return;
    }
    for (const p of items) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'list-item';
      const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = colorFor(p.collection);
      const txt = document.createElement('span');
      const t = document.createElement('div'); t.className = 't'; t.textContent = p.name + (p.visited ? '  ✓' : '');
      const s = document.createElement('div'); s.className = 's'; s.textContent = [p.collection, p.address].filter(Boolean).join(' · ');
      txt.append(t, s);
      if (typeof p.lat !== 'number') { const n = document.createElement('div'); n.className = 'nopin'; n.textContent = 'Pas encore placé sur la carte'; txt.append(n); }
      b.append(sw, txt);
      b.onclick = () => openDetail(p);
      el.append(b);
    }
  }

  function renderAll(fit) {
    $('count').textContent = places.length ? `${places.length} lieu${places.length > 1 ? 'x' : ''}` : '';
    renderFilters(); renderMap(fit); renderList();
  }

  async function refresh(fit) {
    try {
      places = await store.list();
      renderAll(fit);
    } catch (e) { toast('Impossible de charger les adresses : ' + (e.message || e)); }
    renderBanner();
  }

  function renderBanner() {
    const b = $('mode-banner');
    b.textContent = '';
    if (store.mode === 'local') {
      b.append('Mode test : les adresses restent sur ce téléphone uniquement. ');
      b.hidden = false;
    } else if (!store.session) {
      b.append('Connectez-vous pour voir la carte partagée. ');
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Se connecter';
      btn.onclick = () => openSheet('sheet-settings');
      b.append(btn); b.hidden = false;
    } else b.hidden = true;
  }

  // ---------- Feuilles ----------
  function openSheet(id) { $(id).hidden = false; if (id === 'sheet-settings') renderAccount(); }
  function closeSheet(id) { $(id).hidden = true; if (id === 'sheet-add') clearDraft(); }
  document.querySelectorAll('.sheet').forEach((s) => {
    s.addEventListener('click', (e) => { if (e.target === s || e.target.hasAttribute('data-close')) closeSheet(s.id); });
  });

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------- Instagram ----------
  // Accepte les liens /p/, /reel/, /reels/, /tv/ (avec ou sans paramètres de partage).
  function parseInstagram(text) {
    if (!text) return null;
    const m = String(text).match(/https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (!m) return null;
    const kind = m[1] === 'reels' ? 'reel' : m[1];
    return { kind, code: m[2], url: `https://www.instagram.com/${kind}/${m[2]}/` };
  }

  // Cherche une adresse plausible dans une légende collée.
  function guessAddress(caption) {
    if (!caption) return null;
    const lines = caption.split(/\n|•|\|/).map((l) => l.trim()).filter(Boolean);
    const pinLine = lines.find((l) => /📍|📌|adresse\s*:|address\s*:/i.test(l));
    if (pinLine) return pinLine.replace(/.*?(📍|📌|adresse\s*:|address\s*:)\s*/i, '').replace(/[#@]\S+/g, '').trim() || null;
    const street = /\b\d{1,4}\s?(bis|ter)?,?\s+(rue|avenue|av\.|boulevard|bd|place|quai|allée|impasse|chemin|cours|passage|route|square)\b[^\n]*/i;
    const s = caption.match(street);
    if (s) return s[0].replace(/[#@]\S+/g, '').trim();
    const cp = caption.match(/[^\n,]*\b\d{5}\s+[A-ZÀ-Ü][\wÀ-ÿ' -]+/);
    return cp ? cp[0].trim() : null;
  }

  let embedLoading = null;
  function loadEmbedScript() {
    if (window.instgrm) return Promise.resolve();
    if (!embedLoading) {
      embedLoading = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.async = true; s.src = 'https://www.instagram.com/embed.js';
        s.onload = res; s.onerror = rej; document.body.append(s);
      });
    }
    return embedLoading;
  }

  // ---------- Ajout / modification ----------
  function setDraft(lat, lng) {
    draft = { lat, lng };
    if (draftMarker) draftMarker.setLatLng([lat, lng]);
    else draftMarker = L.marker([lat, lng], { icon: pinIcon('#111', 'draft'), draggable: true }).addTo(map)
      .on('dragend', (e) => { const ll = e.target.getLatLng(); draft = { lat: ll.lat, lng: ll.lng }; showCoords(); });
    showCoords();
  }
  function clearDraft() { draft = null; if (draftMarker) { map.removeLayer(draftMarker); draftMarker = null; } }
  function showCoords() { $('coords').textContent = draft ? `Repère : ${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}` : 'Pas encore de repère'; }

  function openAdd(prefill) {
    const f = prefill || {};
    $('add-title').textContent = f.id ? 'Modifier le lieu' : 'Ajouter un post';
    $('f-id').value = f.id || '';
    $('f-url').value = f.url || '';
    $('f-name').value = f.name || '';
    $('f-caption').value = f.caption || '';
    $('f-address').value = f.address || '';
    $('f-collection').value = f.collection || (filter && filter !== 'Sans collection' ? filter : '');
    $('f-note').value = f.note || '';
    $('f-visited').checked = !!f.visited;
    ['url-msg', 'caption-msg', 'geo-msg'].forEach((id) => { $(id).textContent = ''; $(id).classList.remove('err'); });
    $('geo-results').textContent = '';
    clearDraft();
    if (typeof f.lat === 'number') setDraft(f.lat, f.lng); else showCoords();
    checkUrl();
    if (f.caption) onCaption();
    openSheet('sheet-add');
  }

  function checkUrl() {
    const v = $('f-url').value.trim(); const msg = $('url-msg');
    msg.classList.remove('err');
    if (!v) { msg.textContent = ''; return; }
    const ig = parseInstagram(v);
    if (ig) { $('f-url').value = ig.url; msg.textContent = ig.kind === 'reel' ? 'Réel Instagram reconnu.' : 'Post Instagram reconnu.'; }
    else { msg.textContent = 'Ce lien ne ressemble pas à un post Instagram. Il sera quand même gardé.'; msg.classList.add('err'); }
  }
  $('f-url').addEventListener('change', checkUrl);
  $('f-url').addEventListener('paste', () => setTimeout(checkUrl, 0));

  $('btn-paste').onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      const ig = parseInstagram(t);
      if (ig) { $('f-url').value = ig.url; checkUrl(); }
      else if (t) {
        // Peut-être une légende copiée : on la met dans le champ légende.
        if (t.length > 40) { $('f-caption').value = t; onCaption(); toast('Texte collé dans la légende'); }
        else { $('f-url').value = t; checkUrl(); }
      } else toast('Le presse-papiers est vide');
    } catch (e) {
      $('f-url').focus();
      toast('Touchez le champ puis « Coller »');
    }
  };

  function onCaption() {
    const g = guessAddress($('f-caption').value); const msg = $('caption-msg');
    msg.textContent = '';
    if (g) {
      msg.textContent = `Adresse trouvée dans la légende : « ${g} ». `;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'link-btn'; b.textContent = 'Utiliser';
      b.onclick = () => { $('f-address').value = g; msg.textContent = ''; geocode(); };
      msg.append(b);
    }
  }
  $('f-caption').addEventListener('input', () => { clearTimeout(onCaption._t); onCaption._t = setTimeout(onCaption, 300); });

  // Nominatim : une requête par clic (pas d'autocomplétion, conformément à leurs règles d'usage).
  async function geocode() {
    const q = $('f-address').value.trim() || $('f-name').value.trim();
    const box = $('geo-results'); const msg = $('geo-msg');
    box.textContent = ''; msg.classList.remove('err');
    if (!q) { msg.textContent = 'Saisissez une adresse ou un nom de lieu.'; return; }
    msg.textContent = 'Recherche…';
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=0&accept-language=fr&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data.length) { msg.textContent = 'Aucun résultat. Essayez avec la ville, ou placez le repère à la main.'; return; }
      msg.textContent = data.length > 1 ? 'Choisissez le bon résultat :' : '';
      data.forEach((r, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = r.display_name;
        b.onclick = () => {
          box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
          b.setAttribute('aria-pressed', 'true');
          setDraft(parseFloat(r.lat), parseFloat(r.lon));
          if (!$('f-address').value.trim()) $('f-address').value = r.display_name;
          map.setView([parseFloat(r.lat), parseFloat(r.lon)], 16);
        };
        box.append(b);
        if (i === 0) b.click();
      });
    } catch (e) {
      msg.textContent = 'La recherche d\'adresse ne répond pas. Réessayez ou placez le repère à la main.'; msg.classList.add('err');
    }
  }
  $('btn-geocode').onclick = geocode;
  $('f-address').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); geocode(); } });

  $('btn-pick-map').onclick = () => {
    picking = true; $('sheet-add').hidden = true; $('place-hint').hidden = false;
    if (view !== 'map') toggleView();
  };
  $('btn-cancel-place').onclick = () => { picking = false; $('place-hint').hidden = true; $('sheet-add').hidden = false; };
  map.on('click', (e) => {
    if (!picking) return;
    setDraft(e.latlng.lat, e.latlng.lng);
    picking = false; $('place-hint').hidden = true; $('sheet-add').hidden = false;
  });

  $('form-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('f-name').value.trim();
    if (!name) { $('f-name').focus(); return; }
    const id = $('f-id').value || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    const old = places.find((p) => p.id === id) || {};
    const p = {
      ...old, id, name,
      url: $('f-url').value.trim() || null,
      address: $('f-address').value.trim() || null,
      collection: $('f-collection').value.trim() || null,
      note: $('f-note').value.trim() || null,
      visited: $('f-visited').checked,
      lat: draft ? draft.lat : null, lng: draft ? draft.lng : null,
      created_at: old.created_at || new Date().toISOString(),
    };
    const btn = $('btn-save'); btn.disabled = true;
    try {
      await store.save(p);
      closeSheet('sheet-add');
      await refresh();
      if (typeof p.lat === 'number') map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15));
      toast(p.lat == null ? 'Enregistré, sans repère sur la carte' : 'Lieu ajouté à la carte');
    } catch (err) { toast('Échec de l\'enregistrement : ' + (err.message || err)); }
    finally { btn.disabled = false; }
  });

  // ---------- Détail ----------
  function openDetail(p) {
    current = p;
    $('d-name').textContent = p.name;
    const chip = $('d-collection'); chip.textContent = p.collection || 'Sans collection';
    chip.style.borderColor = colorFor(p.collection); chip.style.color = colorFor(p.collection);
    $('d-address').textContent = p.address || (typeof p.lat === 'number' ? '' : 'Pas d\'adresse');
    $('d-note').textContent = p.note || '';
    const dir = $('d-directions');
    if (typeof p.lat === 'number') {
      dir.href = `https://maps.apple.com/?daddr=${p.lat},${p.lng}&q=${encodeURIComponent(p.name)}`; dir.hidden = false;
    } else dir.hidden = true;
    const ig = $('d-insta');
    if (p.url && /^https:\/\//.test(p.url)) { ig.href = p.url; ig.hidden = false; } else ig.hidden = true;
    $('d-confirm').hidden = true; $('d-delete').hidden = false;
    const box = $('d-embed'); box.textContent = '';
    const parsed = parseInstagram(p.url);
    if (parsed) {
      const bq = document.createElement('blockquote');
      bq.className = 'instagram-media';
      bq.setAttribute('data-instgrm-permalink', parsed.url + '?utm_source=ig_embed');
      bq.setAttribute('data-instgrm-version', '14');
      const a = document.createElement('a'); a.href = parsed.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Chargement du post Instagram…';
      bq.append(a); box.append(bq);
      loadEmbedScript().then(() => window.instgrm && window.instgrm.Embeds.process()).catch(() => { a.textContent = 'Voir le post sur Instagram'; });
    }
    openSheet('sheet-detail');
    if (typeof p.lat === 'number' && view === 'map') map.panTo([p.lat, p.lng]);
  }
  $('d-edit').onclick = () => { const p = current; closeSheet('sheet-detail'); openAdd(p); };
  $('d-delete').onclick = () => { $('d-delete').hidden = true; $('d-confirm').hidden = false; };
  $('d-delete-no').onclick = () => { $('d-delete').hidden = false; $('d-confirm').hidden = true; };
  $('d-delete-yes').onclick = async () => {
    try { await store.remove(current.id); closeSheet('sheet-detail'); await refresh(); toast('Lieu supprimé'); }
    catch (e) { toast('Échec de la suppression : ' + (e.message || e)); }
  };

  // ---------- Vue liste / carte ----------
  function toggleView() {
    view = view === 'map' ? 'list' : 'map';
    $('list').hidden = view !== 'list';
    $('btn-view').textContent = view === 'map' ? 'Liste' : 'Carte';
    $('btn-view').setAttribute('aria-label', view === 'map' ? 'Afficher la liste' : 'Afficher la carte');
    if (view === 'map') setTimeout(() => map.invalidateSize(), 0);
  }
  $('btn-view').onclick = toggleView;
  $('btn-add').onclick = () => {
    if (!store.ready) { openSheet('sheet-settings'); return; }
    openAdd();
  };
  $('btn-settings').onclick = () => openSheet('sheet-settings');

  // ---------- Réglages / compte ----------
  function renderAccount() {
    const box = $('s-account'); box.textContent = '';
    const p = document.createElement('p'); p.className = 'hint';
    if (store.mode === 'local') {
      p.textContent = 'Mode test : les adresses sont enregistrées sur ce téléphone seulement. Le partage entre vos deux téléphones s\'active une fois la base partagée configurée.';
      box.append(p); $('form-login').hidden = true; return;
    }
    if (store.session) {
      p.textContent = `Connecté : ${store.session.user.email}. La carte est partagée.`;
      const out = document.createElement('button'); out.type = 'button'; out.className = 'secondary'; out.textContent = 'Se déconnecter';
      out.onclick = async () => { await sb.auth.signOut(); };
      box.append(p, out); $('form-login').hidden = true;
    } else { $('form-login').hidden = false; }
  }
  $('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('login-msg'); msg.textContent = 'Connexion…'; msg.classList.remove('err');
    const { error } = await sb.auth.signInWithPassword({ email: $('l-email').value.trim(), password: $('l-pass').value });
    if (error) { msg.textContent = 'E-mail ou mot de passe incorrect.'; msg.classList.add('err'); return; }
    msg.textContent = ''; closeSheet('sheet-settings'); refresh(true);
  });

  $('btn-export').onclick = async () => {
    const json = JSON.stringify(places, null, 1);
    try { await navigator.clipboard.writeText(json); $('backup-msg').textContent = `${places.length} lieux copiés dans le presse-papiers.`; }
    catch (e) { $('import-box').hidden = false; $('import-text').value = json; $('import-text').select(); $('backup-msg').textContent = 'Copie automatique refusée : le texte est sélectionné ci-dessus, copiez-le.'; }
  };
  $('btn-import-toggle').onclick = () => { $('import-box').hidden = !$('import-box').hidden; };
  $('btn-import').onclick = async () => {
    const msg = $('backup-msg');
    try {
      const arr = JSON.parse($('import-text').value);
      if (!Array.isArray(arr)) throw new Error('format');
      let n = 0;
      for (const r of arr) {
        if (!r || !r.name) continue;
        await store.save({
          id: r.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + n)),
          name: String(r.name), url: r.url || null, address: r.address || null, collection: r.collection || null,
          note: r.note || null, visited: !!r.visited,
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
    await store.init();
    await refresh(true);
    store.subscribe(() => refresh());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    // Lien reçu en paramètre (?url=… ou ?text=…), par ex. depuis un Raccourci iOS.
    const params = new URLSearchParams(location.search);
    const incoming = params.get('url') || params.get('text') || params.get('title');
    if (incoming) {
      history.replaceState(null, '', location.pathname);
      const ig = parseInstagram(incoming);
      if (store.ready) openAdd({ url: ig ? ig.url : incoming, caption: ig ? '' : incoming });
    }
  }
  start();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // Exposé pour les tests.
  window.__nosAdresses = { parseInstagram, guessAddress };
})();
