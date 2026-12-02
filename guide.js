/* Guide d'utilisation : s'ouvre tout seul à la première visite, puis depuis Réglages > Aide. */
(function () {
  'use strict';
  const KEY = 'nos-adresses.guide-vu';
  const $ = (id) => document.getElementById(id);
  const sheet = $('sheet-guide');
  if (!sheet) return;
  const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  function open() {
    // L'installation n'a d'intérêt que dans Safari ; la rubrique proximité seulement si la fonction existe.
    $('g-install').hidden = standalone;
    $('g-near').hidden = !$('s-near');
    $('sheet-settings').hidden = true;
    sheet.hidden = false;
    sheet.querySelector('.sheet-card').scrollTop = 0;
  }
  function seen() { try { localStorage.setItem(KEY, '1'); } catch (e) { /* rien */ } }
  function wasSeen() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }

  // Fermer (✕, « C'est parti » ou toucher le fond) : app.js gère la fermeture des feuilles, on note juste que le guide a été vu.
  sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('[data-close]')) seen(); });
  $('btn-guide').addEventListener('click', open);

  // Première ouverture, sauf retour de connexion Google ou ajout direct par lien partagé.
  const p = new URLSearchParams(location.search);
  const busy = /access_token|code=|error=/.test(location.hash + location.search) || p.has('url') || p.has('text');
  if (!wasSeen() && !busy) open();
  window.__guide = { open };
})();
