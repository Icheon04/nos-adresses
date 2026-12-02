// Fonction Supabase « partage » : appelée par le Raccourci iOS « Let's Eat » depuis la feuille de partage d'Instagram.
// Elle range le lien du post dans la boîte de l'app (table inbox) et répond par un texte court, affiché en notification.
// L'app ouvre ensuite chaque post reçu et lance l'IA pour retrouver les lieux.
//
// Appel : GET /functions/v1/partage?cle=<lien personnel>&url=<lien du post>   (&essai=1 pour tester sans rien ranger)
// Le lien du post peut arriver non encodé (avec « ? » ou « & ») : on le cherche dans toute l'adresse appelée.
// Pas de connexion Google ici : le lien personnel (créé dans Réglages de l'app) sert de clé.
// À déployer avec la vérification JWT désactivée (voir supabase/config.toml).
import postgres from "npm:postgres@3.4.5";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const decode = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };

// Lien Instagram ramené à sa forme courte (sans ?igsh=… ni nom de compte), sinon le premier lien trouvé.
export function postUrl(raw: string): string | null {
  const ig = raw.match(/instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]+)/);
  if (ig) return `https://www.instagram.com/${ig[1] === "reels" ? "reel" : ig[1]}/${ig[2]}/`;
  const any = raw.match(/https?:\/\/[^\s"'<>]+/);
  return any ? any[0].slice(0, 2000) : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url);
  const cle = ((u.searchParams.get("cle") || "").match(UUID) || [""])[0];
  const essai = u.searchParams.get("essai") === "1";
  if (!cle) return text("Let's Eat : lien personnel invalide. Recopiez-le depuis Réglages de l'app.", 400);
  // Tout ce qui suit « url= » (encodé ou non), plus le corps éventuel.
  const apres = req.url.includes("url=") ? req.url.slice(req.url.indexOf("url=") + 4) : "";
  const corps = req.method === "POST" ? await req.text().catch(() => "") : "";
  const lien = essai ? "essai" : postUrl(decode(apres) + " " + corps);
  if (!lien) return text("Let's Eat : aucun lien reçu. Partagez le post depuis Instagram (avion en papier, puis Partager).", 400);
  try {
    const [{ n }] = await sql`select public.inbox_add(${cle}::uuid, ${lien}, ${essai}) as n`;
    if (essai) return text("Le lien fonctionne ✓");
    const attente = Number(n) > 1 ? ` (${n} posts en attente)` : "";
    return text(`✅ Envoyé à Let's Eat${attente}. Ouvrez l'app pour choisir les lieux.`);
  } catch (e) {
    const m = String((e as Error).message || e);
    if (m.includes("lien inconnu")) return text("Let's Eat : ce lien personnel n'existe plus. Recopiez le nouveau depuis Réglages de l'app.", 404);
    console.error(e);
    return text("Let's Eat : envoi impossible pour le moment, réessayez.", 500);
  }
});
