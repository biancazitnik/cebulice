import ponudba from "./ponudba.json";

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const paketov = (n) => `${n} ${["paketov", "paket", "paketa", "paketi", "paketi"][n % 100] || "paketov"}`;

const ZASEDENO = `SELECT COALESCE(SUM(p.kolicina), 0) FROM postavke p
  JOIN povprasevanja n ON n.id = p.povprasevanje_id WHERE n.preklicano = 0`;

async function trenutnaPonudba(env) {
  const { results } = await env.DB.prepare(
    `SELECT p.izdelek_id AS id, SUM(p.kolicina) AS n FROM postavke p
     JOIN povprasevanja n ON n.id = p.povprasevanje_id
     WHERE n.preklicano = 0 GROUP BY p.izdelek_id`).all();
  const zasedeno = Object.fromEntries(results.map((r) => [r.id, r.n]));
  return {
    izdelki: ponudba.izdelki.map((i) => ({ ...i, zaloga: i.zaloga === null ? null : Math.max(0, i.zaloga - (zasedeno[i.id] || 0)) })),
  };
}

function preveri(b) {
  const ocisti = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const ime = ocisti(b?.ime), priimek = ocisti(b?.priimek);
  if (!ime || !priimek || ime.length > 60 || priimek.length > 60) return { napaka: "Vpišite ime in priimek." };
  if (typeof b.id !== "string" || !/^[0-9a-f-]{36}$/.test(b.id)) return { napaka: "Neveljavno povpraševanje." };
  if (!Array.isArray(b.postavke) || !b.postavke.length || b.postavke.length > ponudba.izdelki.length)
    return { napaka: "Košarica je prazna." };
  const postavke = [], videni = new Set();
  for (const p of b.postavke) {
    const izdelek = ponudba.izdelki.find((i) => i.id === p?.id);
    if (!izdelek || izdelek.zaloga === null || videni.has(p.id) || !Number.isInteger(p.kolicina) || p.kolicina < 1)
      return { napaka: "Ponudba se je spremenila. Osvežite stran in poskusite znova." };
    videni.add(p.id);
    postavke.push({ izdelek, kolicina: p.kolicina });
  }
  return { id: b.id, ime, priimek, postavke };
}

async function obvesti(env, n) {
  const kljuc = env.RESEND_API_KEY?.trim();
  const naslov = await env.DB.prepare("SELECT vrednost FROM nastavitve WHERE kljuc = 'obvestila_na'").first("vrednost");
  if (!kljuc) throw new Error("Manjka RESEND_API_KEY");
  if (!naslov) throw new Error("Manjka naslov obvestila_na v tabeli nastavitve");
  const skupaj = `${paketov(n.postavke.reduce((s, p) => s + p.kolicina, 0))}, čebulic: ${n.postavke.reduce((s, p) => s + p.kolicina * p.izdelek.vPaketu, 0)}`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${kljuc}`,
      "content-type": "application/json",
      "idempotency-key": n.id,
    },
    body: JSON.stringify({
      from: "Čebulice <onboarding@resend.dev>",
      to: [naslov],
      subject: `Novo povpraševanje: ${n.ime} ${n.priimek}`,
      text: `${n.ime} ${n.priimek} želi:\n\n` +
        n.postavke.map((p) => `${paketov(p.kolicina)}: ${p.izdelek.ime} (po ${p.izdelek.vPaketu} v paketu)`).join("\n") + `\n\nSkupaj: ${skupaj}`,
      html: `<p><b>${esc(n.ime)} ${esc(n.priimek)}</b> želi:</p><table cellpadding="6">` +
        n.postavke.map((p) => `<tr><td align="right"><b>${paketov(p.kolicina)}</b></td><td>${esc(p.izdelek.ime)} (po ${p.izdelek.vPaketu} v paketu)</td></tr>`).join("") +
        `</table><p>Skupaj: ${skupaj}</p>`,
    }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

async function oddaj(req, env) {
  let telo;
  try { telo = await req.json(); } catch { return json({ napaka: "Neveljavno povpraševanje." }, 400); }
  const n = preveri(telo);
  if (n.napaka) return json(n, 400);

  // Ponovno poslano isto povpraševanje (npr. slaba povezava) ne rezervira čebulic dvakrat.
  const obstaja = () => env.DB.prepare("SELECT 1 FROM povprasevanja WHERE id = ?").bind(n.id).first();
  if (await obstaja()) return json({ ok: true });

  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO povprasevanja (id, ime, priimek, ustvarjeno) VALUES (?, ?, ?, ?)")
        .bind(n.id, n.ime, n.priimek, new Date().toISOString()),
      ...n.postavke.map((p) => env.DB.prepare(
        `INSERT INTO postavke (povprasevanje_id, izdelek_id, ime, kolicina, na_zalogi)
         VALUES (?1, ?2, ?3, ?4, ((${ZASEDENO} AND p.izdelek_id = ?2) + ?4 <= ?5))`)
        .bind(n.id, p.izdelek.id, p.izdelek.ime, p.kolicina, p.izdelek.zaloga)),
    ]);
  } catch (e) {
    if (await obstaja()) return json({ ok: true });
    if (!/CHECK/i.test(String(e?.message))) throw e;
    return json({ napaka: "Nekaj paketov je medtem pošlo. Količine v košarici smo prilagodili, preverite jih in oddajte znova.",
      ponudba: await trenutnaPonudba(env) }, 409);
  }

  // Povpraševanje je shranjeno, zato napaka pri mailu ne sme ustaviti oddaje. Razlog ostane v bazi.
  let napaka = null;
  try { await obvesti(env, n); } catch (e) { napaka = String(e?.message || e); console.error("Obvestilo ni bilo poslano:", napaka); }
  try {
    await env.DB.prepare("UPDATE povprasevanja SET mail_poslan = ?, mail_napaka = ? WHERE id = ?")
      .bind(napaka ? 0 : 1, napaka, n.id).run();
  } catch (e) { console.error(e); }
  return json({ ok: true });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    try {
      if (pathname === "/api/ponudba" && req.method === "GET") return json(await trenutnaPonudba(env));
      if (pathname === "/api/povprasevanje" && req.method === "POST") return await oddaj(req, env);
      if (pathname.startsWith("/api/")) return json({ napaka: "Ne obstaja." }, 404);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return json({ napaka: "Prišlo je do napake. Poskusite znova čez nekaj minut." }, 500);
    }
  },
};
