// Fonction Supabase « lieux-legende » : lit la légende d'un post Instagram et en extrait
// tous les lieux mentionnés (nom + ville), pour que l'app les cherche ensuite sur Google.
// La clé Claude reste ici, côté serveur (secret ANTHROPIC_API_KEY), jamais dans l'app.
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SYSTEM = `Tu lis la légende (et éventuellement le lien) d'un post ou réel Instagram et tu listes TOUS les lieux physiques qu'on peut visiter : restaurants, cafés, bars, boutiques, musées, hôtels, parcs, plages, etc.
Règles :
- Un post « top 5 », « mes 10 adresses », un carrousel : un élément par lieu, dans l'ordre de la légende.
- name : le nom de l'établissement tel qu'écrit (sans emoji ni hashtag). Un @compte peut être le nom du lieu (ex. @cafe.kitsune → « Café Kitsuné »).
- city : la ville (ou le quartier/la ville déduits de l'adresse, d'un hashtag comme #paris, ou du contexte général du post). Vide si vraiment inconnue.
- address : l'adresse si elle est écrite, sinon vide. N'invente jamais d'adresse.
- query : la meilleure recherche Google Maps pour trouver ce lieu, ex. « Café Kitsuné, 51 galerie de Montpensier, Paris ».
- N'ajoute pas le créateur du post, une marque sans lieu, ni une ville seule.
- Si aucun lieu n'est identifiable, renvoie une liste vide.`;

const SCHEMA = {
  type: "object",
  properties: {
    places: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          city: { type: "string" },
          address: { type: "string" },
          query: { type: "string" },
        },
        required: ["name", "city", "address", "query"],
        additionalProperties: false,
      },
    },
  },
  required: ["places"],
  additionalProperties: false,
};

// Bonus : essaie de lire la légende depuis la page d'intégration publique d'Instagram.
// Instagram bloque souvent ces requêtes : en cas d'échec, l'app demande de coller la légende.
async function fetchCaption(url: string): Promise<string> {
  const m = url.match(/instagram\.com\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/);
  if (!m) return "";
  const kind = m[1].startsWith("reel") ? "reel" : m[1];
  try {
    const r = await fetch(`https://www.instagram.com/${kind}/${m[2]}/embed/captioned/`, {
      headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Accept-Language": "fr-FR,fr;q=0.9" },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return "";
    const html = await r.text();
    const c = html.match(/<div class="Caption">([\s\S]*?)<div class="CaptionComments">/);
    if (!c) return "";
    return c[1]
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
      .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/[ \t]+/g, " ").trim();
  } catch {
    return "";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  // Réservé aux utilisateurs connectés à l'app.
  const auth = req.headers.get("Authorization") || "";
  const apikey = req.headers.get("apikey") || "";
  const who = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!who.ok) return json({ error: "Connectez-vous pour utiliser la recherche automatique." }, 401);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "La clé Claude n'est pas encore configurée dans Supabase." }, 500);

  let body: { caption?: string; url?: string } = {};
  try { body = await req.json(); } catch { /* corps vide */ }
  const url = String(body.url || "").slice(0, 500);
  let caption = String(body.caption || "").trim().slice(0, 6000);
  let fetched = false;
  if (!caption && url) { caption = (await fetchCaption(url)).slice(0, 6000); fetched = !!caption; }
  if (!caption) return json({ places: [], needCaption: true });

  const client = new Anthropic({ apiKey: key });
  try {
    const res = await client.beta.messages.create({
      model: Deno.env.get("CLAUDE_MODEL") || "claude-opus-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: `Lien : ${url || "(aucun)"}\n\nLégende :\n${caption}` }],
    });
    if (res.stop_reason === "refusal") return json({ places: [], caption: fetched ? caption : undefined });
    const text = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const out = JSON.parse(text || '{"places":[]}');
    const places = (Array.isArray(out.places) ? out.places : []).slice(0, 20);
    return json({ places, caption: fetched ? caption : undefined });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Trop de demandes, réessayez dans une minute." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "La clé Claude est refusée : vérifiez le secret ANTHROPIC_API_KEY." }, 500);
    if (e instanceof Anthropic.APIError) return json({ error: "Claude ne répond pas (" + e.status + ")." }, 502);
    return json({ error: "Lecture de la légende impossible." }, 500);
  }
});
