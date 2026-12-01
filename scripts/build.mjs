// Genera el sitio estático en _site/ con una página por sección, publicación y artista.
// Lo corre GitHub Actions en cada cambio y cada 30 minutos (ver .github/workflows/pages.yml).
// Uso local: node scripts/build.mjs   (variables opcionales: SITE_ORIGIN, SITE_BASE, ITEMS_JSON)
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "_site");
const cname = fs.existsSync(path.join(ROOT, "CNAME")) ? fs.readFileSync(path.join(ROOT, "CNAME"), "utf8").trim() : "";
const ORIGIN = process.env.SITE_ORIGIN || (cname ? `https://${cname}` : "https://cypherdebarrio-svg.github.io");
const BASE = process.env.SITE_BASE || (cname ? "/" : "/cypherdebarrio/");
const SITE = ORIGIN + BASE;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtLine = l => { const m = /^(.+?)\s+[—–-]\s+(https:\/\/\S+)$/.exec(l); if (m) return `<a class="link" href="${esc(m[2])}" target="_blank" rel="noopener">${esc(m[1])}</a>`; return esc(l).replace(/https:\/\/[^\s<]+/g, u => `<a class="link" href="${u}" target="_blank" rel="noopener">${u}</a>`); };
const fmtBody = b => String(b || "").split(/\n\s*\n/).filter(s => s.trim()).map(p => `<p>${p.trim().split("\n").map(fmtLine).join("<br>")}</p>`).join("");
const slugify = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "x";
const itemSlug = it => `${slugify(it.title || it.artist || it.type)}-${String(it.id).slice(0, 6)}`;
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const fdate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? `${+m[3]} de ${MESES[+m[2] - 1]} de ${m[1]}` : ""; };
const TYPE1 = {cypher:"Cypher", noticia:"Noticia", lanzamiento:"Lanzamiento", agenda:"Agenda", galeria:"Fotogalería"};
const abs = p => !p ? "" : /^https:\/\//.test(p) ? p : /^assets\//.test(p) ? SITE + p : "";
const short = (t, n = 155) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s\S*$/, "") + "…" : t; };
const postTitle = it => { const t = it.title || ""; return it.type === "lanzamiento" && it.artist && !t.toLowerCase().includes(it.artist.toLowerCase()) ? `${it.artist}: ${t}` : t; };

// ---------- datos ----------
async function loadItems() {
  if (process.env.ITEMS_JSON) return JSON.parse(fs.readFileSync(process.env.ITEMS_JSON, "utf8"));
  const cfg = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
  const url = (cfg.match(/supabaseUrl:\s*"([^"]+)"/) || [])[1], key = (cfg.match(/supabaseAnonKey:\s*"([^"]+)"/) || [])[1];
  if (!url || !key) return [];
  try {
    const r = await fetch(`${url}/rest/v1/items?select=*&status=eq.published&order=date.desc.nullslast`, {headers:{apikey:key}});
    if (!r.ok) throw new Error(r.status + " " + await r.text());
    return await r.json();
  } catch (e) { console.warn("Sin datos de Supabase:", e.message); return []; }
}

// ---------- archivos ----------
function copy(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) { fs.mkdirSync(dst, {recursive:true}); for (const f of fs.readdirSync(src)) copy(path.join(src, f), path.join(dst, f)); }
  else fs.copyFileSync(src, dst);
}
function write(rel, html) { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), {recursive:true}); fs.writeFileSync(f, html); }

const TEMPLATE = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
function page({rel, view, id = "", title, desc, image, noindex, prerender = {}, jsonld}) {
  const url = SITE + rel;
  let h = TEMPLATE
    .replace(/<base href="[^"]*">/, `<base href="${esc(BASE)}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`)
    .replace(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${esc(url)}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">\n<meta property="og:url" content="${esc(url)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`)
    .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image || SITE + "assets/thumbs/raysben.jpg")}">`)
    .replace(/<body data-page="[^"]*" data-id="[^"]*">/, `<body data-page="${esc(view)}" data-id="${esc(id)}">`)
    .replace(/<section data-view="([a-z]+)"( hidden)?/g, (m, v) => `<section data-view="${v}"${v === view ? "" : " hidden"}`);
  if (noindex) h = h.replace("</head>", `<meta name="robots" content="noindex">\n</head>`);
  if (jsonld) h = h.replace("</head>", `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>\n</head>`);
  for (const [sel, html] of Object.entries(prerender)) h = h.replace(sel, sel.replace(/><\/(article|div)>$/, `>${html}</$1>`));
  write(rel + (rel.endsWith(".html") ? "" : "index.html"), h);
  return url;
}

// ---------- prerender ----------
function articleHtml(it) {
  const meta = [];
  if (it.type === "agenda") { if (it.date) meta.push(`<span><b>Fecha:</b> ${esc(fdate(it.date))}${it.time ? ", " + esc(it.time) : ""}</span>`); if (it.place || it.city) meta.push(`<span><b>Lugar:</b> ${esc([it.place, it.city].filter(Boolean).join(", "))}</span>`); }
  else { if (it.date) meta.push(`<span>${esc(fdate(it.date))}</span>`); if (it.author) meta.push(`<span>Por ${esc(it.author)}</span>`); if (it.source) meta.push(`<span>Fuente: ${esc(it.source)}</span>`); }
  const body = fmtBody(it.body);
  const hero = it.type !== "galeria" && abs(it.image) ? `<img class="hero-img" src="${esc(abs(it.image))}" alt="">` : "";
  return `<span class="type">${esc(TYPE1[it.type] || "")}</span><h1 style="font-size:clamp(36px,5vw,56px);margin-top:6px">${esc(postTitle(it))}</h1><div class="meta">${meta.join("")}</div>${hero}<div class="body">${body}</div>`;
}

// ---------- construir ----------
const items = await loadItems();
fs.rmSync(OUT, {recursive:true, force:true}); fs.mkdirSync(OUT, {recursive:true});
for (const f of ["app.js", "styles.css", "words.js", "config.js", "vendor", "assets"]) copy(path.join(ROOT, f), path.join(OUT, f));
if (cname) fs.writeFileSync(path.join(OUT, "CNAME"), cname + "\n");
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");

const urls = [];
const add = (u, lastmod, prio) => urls.push({u, lastmod, prio});
const D = "Cyphers, noticias y fotos de la escena del rap. Envía tu cypher gratis y practica freestyle con beats.";
add(page({rel:"", view:"inicio", title:"Cypher de Barrio: cyphers, noticias y freestyle", desc:D}), null, "1.0");
add(page({rel:"cyphers/", view:"cyphers", title:"Cyphers | Cypher de Barrio", desc:"Sesiones de rap y freestyle grabadas con artistas que vienen subiendo, en Colombia y Latinoamérica."}), null, "0.9");
add(page({rel:"artistas/", view:"artistas", title:"Artistas | Cypher de Barrio", desc:"Raperos y freestylers que han pasado por los cyphers de Cypher de Barrio."}), null, "0.8");
add(page({rel:"escena/", view:"escena", title:"La escena: noticias, lanzamientos y agenda de rap | Cypher de Barrio", desc:"Noticias de batallas, lanzamientos, fechas y fotos de la escena del rap y la música urbana."}), null, "0.9");
add(page({rel:"freestyle/", view:"freestyle", title:"Practica freestyle con beats y palabras | Cypher de Barrio", desc:"Entrenador de freestyle gratis: cronómetro de 30, 60 o 120 segundos, palabras aleatorias, beats de Cypher de Barrio y reto del día."}), null, "0.9");
add(page({rel:"enviar/", view:"enviar", title:"Envía tu cypher gratis | Cypher de Barrio", desc:"Mándanos tu video de rap o freestyle. Si lo seleccionamos, lo publicamos con tu crédito en Instagram, Facebook y YouTube."}), null, "0.8");
add(page({rel:"comparte/", view:"comparte", title:"Comparte una noticia o un evento | Cypher de Barrio", desc:"Cuéntanos qué pasa en la escena de tu ciudad."}), null, "0.5");
add(page({rel:"privacidad/", view:"privacidad", title:"Política de tratamiento de datos | Cypher de Barrio", desc:"Cómo usamos los datos de quienes envían cyphers y noticias."}), null, "0.2");
page({rel:"panel/", view:"panel", title:"Panel | Cypher de Barrio", desc:"Panel del equipo.", noindex:true});
page({rel:"404.html", view:"", title:"Cypher de Barrio", desc:D, noindex:true});

for (const it of items.filter(i => i.type !== "cypher")) {
  const rel = `escena/${itemSlug(it)}/`, title = `${postTitle(it)} | Cypher de Barrio`, desc = short(it.body) || D, image = abs(it.image) || abs((it.photos || []).find(p => /\.(jpe?g|png|webp)$/i.test(p)));
  const jsonld = it.type === "agenda"
    ? {"@context":"https://schema.org", "@type":"Event", name:it.title, startDate:it.date, description:desc, image:image || undefined, eventAttendanceMode:"https://schema.org/OfflineEventAttendanceMode", location:{"@type":"Place", name:it.place || it.city, address:it.city}, url:it.url || SITE + rel}
    : {"@context":"https://schema.org", "@type":"NewsArticle", headline:postTitle(it), datePublished:it.date, dateModified:(it.updated_at || it.date || "").slice(0, 10), image:image ? [image] : undefined, author:{"@type":"Organization", name:it.author || "Cypher de Barrio"}, publisher:{"@type":"Organization", name:"Cypher de Barrio", logo:{"@type":"ImageObject", url:SITE + "assets/logo.png"}}, mainEntityOfPage:SITE + rel};
  add(page({rel, view:"post", id:itemSlug(it), title, desc, image, jsonld, prerender:{'<article class="article" id="post"></article>':articleHtml(it)}}), (it.updated_at || it.date || "").slice(0, 10), "0.7");
}

const artists = new Map();
for (const it of items.filter(i => i.type === "cypher" && i.artist)) { const k = slugify(it.artist); if (!artists.has(k)) artists.set(k, {name:it.artist, city:it.city, list:[]}); artists.get(k).list.push(it); }
for (const [slug, a] of artists) {
  const rel = `artistas/${slug}/`, desc = `${a.name}${a.city ? `, de ${a.city},` : ""} en Cypher de Barrio: ${a.list.length} ${a.list.length === 1 ? "cypher" : "cyphers"} y lanzamientos.`;
  const pre = `<div class="artist-head"><div><span class="type">Artista</span><h1>${esc(a.name)}</h1></div></div><ul>${a.list.map(c => `<li><a href="${esc(c.url)}">${esc(c.title || "Cypher")}</a> ${esc(fdate(c.date))}</li>`).join("")}</ul>`;
  add(page({rel, view:"artista", id:slug, title:`${a.name}: cyphers y lanzamientos | Cypher de Barrio`, desc, image:abs(a.list[0].image), prerender:{'<div id="artist"></div>':pre},
    jsonld:{"@context":"https://schema.org", "@type":"Person", name:a.name, homeLocation:a.city ? {"@type":"Place", name:a.city} : undefined, url:SITE + rel}}), null, "0.6");
}

write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(x => `  <url><loc>${esc(x.u)}</loc>${x.lastmod ? `<lastmod>${x.lastmod}</lastmod>` : ""}<priority>${x.prio}</priority></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nDisallow: ${BASE}panel/\nSitemap: ${SITE}sitemap.xml\n`);
console.log(`Sitio generado en _site para ${SITE}: ${urls.length} páginas en el sitemap (${items.length} publicaciones, ${artists.size} artistas).`);
