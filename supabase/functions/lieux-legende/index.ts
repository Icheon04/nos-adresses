// Fonction Supabase « lieux-legende » : lit la légende (et les captures d'écran) d'un post Instagram
// et en extrait tous les lieux mentionnés, pour que l'app les cherche ensuite sur Google.
//
// Deux temps, pour ne payer la recherche web que si nécessaire :
//   mode "extraire" (par défaut) : lecture seule de la légende et des images, rapide et peu coûteuse ;
//   mode "enqueter" : appelé par l'app seulement pour les lieux que Google n'a pas trouvés.
//     Claude cherche alors sur le web (compte Instagram, marque, site officiel…) l'adresse exacte.
//
// La clé Claude reste ici, côté serveur (secret ANTHROPIC_API_KEY), jamais dans l'app.
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Modèle : Claude Haiku 5.5, environ 40 fois moins cher qu'Opus et suffisant pour lire une légende.
// Pour changer sans toucher au code : secrets Supabase CLAUDE_MODEL (lecture) et CLAUDE_MODEL_ENQUETE (enquête web),
// par exemple "claude-sonnet-5-5" pour une enquête plus poussée.
const MODEL = Deno.env.get("CLAUDE_MODEL") || "claude-haiku-5-5";
const MODEL_ENQUETE = Deno.env.get("CLAUDE_MODEL_ENQUETE") || MODEL;
// Haiku n'a pas de modèle de secours côté serveur : on ne l'active que pour les autres modèles.
const secours = (model: string) => model.startsWith("claude-haiku")
  ? {}
  : { betas: ["server-side-fallback-2026-07-01"] as any, fallbacks: "default" as const };

const INDICES = `Indices à exploiter, du plus fiable au moins fiable :
1. Une adresse écrite (📍, « adresse : », numéro + rue, code postal).
2. Le lieu tagué par Instagram (sur une capture, c'est la petite ligne sous le nom du compte en haut du post).
3. Le compte qui publie (@pseudo et nom affiché en haut d'une capture) quand c'est le compte de l'établissement.
4. Les @mentions dans la légende : souvent le compte de l'établissement (ex. @cafe.kitsune → « Café Kitsuné »).
5. Ce qu'on voit sur l'image : enseigne, logo, menu, vitrine, gobelet, ticket, texte incrusté.
6. Les hashtags de lieu (#paris, #lyon, #marais…) et le contexte (« à deux pas du Louvre »).`;

const EXTRACT = `Tu lis la légende et, s'il y en a, les captures d'écran d'un post ou réel Instagram, et tu listes TOUS les lieux physiques qu'on peut visiter : restaurants, cafés, bars, boutiques, musées, hôtels, parcs, plages, etc.
${INDICES}
Règles :
- Un post « top 5 », « mes 10 adresses », un carrousel : un élément par lieu, dans l'ordre du post.
- name : le nom de l'établissement (sans emoji ni hashtag).
- city : la ville (ou celle déduite des indices). Vide si vraiment inconnue.
- address : l'adresse seulement si elle est écrite ou visible. N'invente jamais d'adresse.
- query : la meilleure recherche Google Maps pour trouver ce lieu, ex. « Café Kitsuné, 51 galerie de Montpensier, Paris ».
- confidence : "haute" si l'adresse ou le lieu tagué est donné, "moyenne" si nom + ville sont clairs, "basse" si tu devines.
- clue : en quelques mots, l'indice principal utilisé (ex. « adresse dans la légende », « lieu tagué », « compte @xxx », « enseigne sur la photo »).
- N'ajoute pas le créateur du post s'il n'est pas un lieu, ni une marque sans boutique, ni une ville seule.
- Si aucun lieu n'est identifiable, renvoie une liste vide.`;

const INVESTIGATE = `Tu aides à retrouver l'adresse exacte de lieux cités dans un post Instagram, que Google Maps n'a pas trouvés avec la simple recherche par nom.
${INDICES}
Méthode : commence par relire la légende et les images. Puis utilise la recherche web pour vérifier : nom exact de l'établissement derrière un @compte, site officiel, page Google Maps, TheFork, Tripadvisor, articles de presse. Pour une chaîne, choisis l'adresse qui correspond à la ville ou au quartier du post. Fais au plus 2 recherches.
Termine TOUJOURS en appelant l'outil « lieux » une seule fois, avec un élément par lieu demandé (même ordre) :
- name : nom officiel de l'établissement.
- city, address : ville et adresse trouvées (address vide si introuvable, n'invente rien).
- query : la recherche Google Maps la plus précise possible (nom + adresse + ville).
- confidence : "haute" si une source fiable donne l'adresse, "moyenne" si probable, "basse" si tu devines.
- clue : en quelques mots, comment tu l'as trouvé (ex. « site officiel », « compte @xxx », « lieu tagué »).`;

const PLACE = {
  type: "object",
  properties: {
    name: { type: "string" },
    city: { type: "string" },
    address: { type: "string" },
    query: { type: "string" },
    confidence: { type: "string", enum: ["haute", "moyenne", "basse"] },
    clue: { type: "string" },
  },
  required: ["name", "city", "address", "query", "confidence", "clue"],
  additionalProperties: false,
};
const SCHEMA = { type: "object", properties: { places: { type: "array", items: PLACE } }, required: ["places"], additionalProperties: false };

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

type Img = { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/webp"; data: string } };
function readImages(list: unknown): Img[] {
  if (!Array.isArray(list)) return [];
  const out: Img[] = [];
  for (const s of list.slice(0, 4)) {
    const m = String(s).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (m && m[2].length < 2_500_000) out.push({ type: "image", source: { type: "base64", media_type: m[1] as Img["source"]["media_type"], data: m[2] } });
  }
  return out;
}

const clean = (list: unknown) => (Array.isArray(list) ? list : []).slice(0, 20).map((p: any) => ({
  name: String(p?.name || ""), city: String(p?.city || ""), address: String(p?.address || ""),
  query: String(p?.query || ""), confidence: ["haute", "moyenne", "basse"].includes(p?.confidence) ? p.confidence : "basse",
  clue: String(p?.clue || ""),
})).filter((p) => p.name || p.query);

// Temps 1 : lecture de la légende et des images, sans recherche web.
async function extract(client: Anthropic, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: EXTRACT,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    ...secours(MODEL),
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason === "refusal") return [];
  const text = res.content.filter((b) => b.type === "text").map((b: any) => b.text).join("");
  return clean(JSON.parse(text || '{"places":[]}').places);
}

// Temps 2 : enquête sur le web, seulement pour les lieux que Google n'a pas trouvés.
async function investigate(client: Anthropic, content: Anthropic.Beta.BetaContentBlockParam[]) {
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    { type: "web_search_20260209", name: "web_search", max_uses: 2, user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } },
    { name: "lieux", description: "Donne le résultat final : un élément par lieu demandé, dans le même ordre.", strict: true, input_schema: SCHEMA as any },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
  for (let i = 0; i < 5; i++) {
    const res = await client.beta.messages.create({
      model: MODEL_ENQUETE,
      max_tokens: 8000,
      system: INVESTIGATE,
      tools,
      output_config: { effort: "low" },
      ...secours(MODEL_ENQUETE),
      messages,
    });
    const call = res.content.find((b) => b.type === "tool_use" && b.name === "lieux") as any;
    if (call) return clean(call.input?.places);
    if (res.stop_reason === "refusal") return [];
    messages.push({ role: "assistant", content: res.content as any });
    if (res.stop_reason === "pause_turn") continue; // recherche web en cours : on laisse le serveur reprendre
    // Réponse en texte au lieu de l'outil : on lui redemande le format attendu.
    messages.push({ role: "user", content: "Donne maintenant ta réponse en appelant l'outil « lieux »." });
  }
  return [];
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

  let body: { caption?: string; url?: string; images?: unknown; mode?: string; places?: unknown } = {};
  try { body = await req.json(); } catch { /* corps vide */ }
  const url = String(body.url || "").slice(0, 500);
  const images = readImages(body.images);
  let caption = String(body.caption || "").trim().slice(0, 6000);
  let fetched = false;
  if (!caption && url && !images.length) { caption = (await fetchCaption(url)).slice(0, 6000); fetched = !!caption; }
  if (!caption && !images.length) return json({ places: [], needCaption: true });

  let text = `Lien : ${url || "(aucun)"}\n\nLégende :\n${caption || "(non fournie)"}`;
  if (images.length) text += `\n\n${images.length} capture(s) d'écran du post jointe(s).`;
  const investigateMode = body.mode === "enqueter";
  if (investigateMode) {
    const todo = clean(body.places);
    text += todo.length
      ? `\n\nLieux que Google Maps n'a pas trouvés (ou mal) avec la recherche simple :\n${todo.map((p, i) => `${i + 1}. ${p.name}${p.city ? " (" + p.city + ")" : ""}${p.clue ? " — indice : " + p.clue : ""}`).join("\n")}`
      : "\n\nAucun lieu n'a été repéré à la simple lecture : trouve le ou les lieux dont parle ce post.";
  }
  const content: Anthropic.Beta.BetaContentBlockParam[] = [...images, { type: "text", text }];

  const client = new Anthropic({ apiKey: key });
  try {
    const places = investigateMode ? await investigate(client, content) : await extract(client, content);
    return json({ places, caption: fetched ? caption : undefined });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Trop de demandes, réessayez dans une minute." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "La clé Claude est refusée : vérifiez le secret ANTHROPIC_API_KEY." }, 500);
    if (e instanceof Anthropic.APIError) return json({ error: "Claude ne répond pas (" + e.status + ")." }, 502);
    return json({ error: "Lecture de la légende impossible." }, 500);
  }
});
