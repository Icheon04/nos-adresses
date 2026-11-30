// Réglages de l'application.
// Laisser supabaseUrl et supabaseAnonKey vides = mode test (données sur le téléphone uniquement).
// Les remplir (projet Supabase, voir supabase.sql) = carte partagée entre vos deux téléphones.
window.APP_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  defaultCenter: [48.8566, 2.3522], // Paris, à changer pour votre ville
  defaultZoom: 12,
};
