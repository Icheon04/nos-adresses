// Fonction Supabase « proches » : appelée par le Raccourci iOS avec la position du téléphone.
// Elle répond en texte simple, prêt à afficher dans une notification :
//   - rien (réponse vide) s'il n'y a aucune adresse à tester à moins de N minutes à pied ;
//   - sinon « Pizzeria X est à 6 min à pied », ou « X (6 min), Y (9 min) et 1 autre à moins de 10 min à pied ».
// Un même lieu n'est signalé qu'une fois toutes les 12 heures (retenu dans la base).
//
// Appel : GET /functions/v1/proches?cle=<lien personnel>&lat=48.85&lng=2.35   (&essai=1 pour tester sans rien retenir)
// Pas de connexion Google ici : le lien personnel (créé dans Réglages de l'app) sert de clé.
// À déployer avec la vérification JWT désactivée (voir supabase/config.toml).
import postgres from "npm:postgres@3.4.5";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1 });

// iPhone en français : la latitude peut arriver avec une virgule (« 48,8566 »).
const num = (v: string | null) => {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Lieu = { name: string; minutes: number };
export function message(lieux: Lieu[], rayon: number): string {
  if (!lieux.length) return "";
  if (lieux.length === 1) return `📍 ${lieux[0].name} est à ${lieux[0].minutes} min à pied. Une adresse repérée sur Instagram !`;
  const premiers = lieux.slice(0, 2).map((l) => `${l.name} (${l.minutes} min)`);
  const reste = lieux.length - 2;
  const liste = reste > 0 ? `${premiers.join(", ")} et ${reste} autre${reste > 1 ? "s" : ""}` : premiers.join(" et ");
  return `📍 ${liste} : ${lieux.length} adresses à moins de ${rayon} min à pied.`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url);
  const cle = (u.searchParams.get("cle") || "").trim();
  const lat = num(u.searchParams.get("lat"));
  const lng = num(u.searchParams.get("lng"));
  const essai = u.searchParams.get("essai") === "1";
  if (!UUID.test(cle)) return text("Let's Eat : lien personnel invalide. Recopiez-le depuis Réglages de l'app.", 400);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return text("Let's Eat : position manquante. Vérifiez la latitude et la longitude dans le Raccourci.", 400);
  try {
    const rows = await sql`select r.name, r.minutes, nk.minutes as rayon
      from public.nearby_for_key(${cle}::uuid, ${lat}, ${lng}, ${essai}) r, public.nearby_keys nk where nk.key = ${cle}::uuid`;
    return text(message(rows as unknown as Lieu[], rows[0]?.rayon ?? 10));
  } catch (e) {
    const m = String((e as Error).message || e);
    if (m.includes("lien inconnu")) return text("Let's Eat : ce lien personnel n'existe plus. Recopiez le nouveau depuis Réglages de l'app.", 404);
    console.error(e);
    return text("", 500); // erreur passagère : pas de notification
  }
});
