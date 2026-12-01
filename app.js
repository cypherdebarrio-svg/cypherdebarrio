(() => {
"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtLine = l => { const m = /^(.+?)\s+[—–-]\s+(https:\/\/\S+)$/.exec(l); if (m) return `<a class="link" href="${esc(m[2])}" target="_blank" rel="noopener">${esc(m[1])}</a>`; return esc(l).replace(/https:\/\/[^\s<]+/g, u => `<a class="link" href="${u}" target="_blank" rel="noopener">${u}</a>`); };
const fmtBody = b => String(b || "").split(/\n\s*\n/).filter(s => s.trim()).map(p => `<p>${p.trim().split("\n").map(fmtLine).join("<br>")}</p>`).join("");
const safeUrl = u => typeof u === "string" && /^https:\/\//i.test(u) ? u : "";
const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
const MESES_L = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const fdate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? `${+m[3]} de ${MESES_L[+m[2]-1]} de ${m[1]}` : ""; };
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*6e4).toISOString().slice(0,10); };
const TYPES = {noticia:"Noticias",lanzamiento:"Lanzamientos",agenda:"Agenda",galeria:"Fotogalerías"};
const TYPE1 = {cypher:"Cypher",noticia:"Noticia",lanzamiento:"Lanzamiento",agenda:"Agenda",galeria:"Fotogalería"};
const SUB_STATES = ["recibido","seleccionado","borrador","publicado","descartado"];
const SUB_L = {recibido:"Recibido",seleccionado:"Seleccionado",borrador:"En borrador",publicado:"Publicado",descartado:"Descartado"};
const VIDEO_HOST = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch)\//i;

/* ================= datos (Supabase) ================= */
const cameFromLink = /access_token=|error_description=/.test(location.hash);
const linkError = /error_description=/.test(location.hash);
const api = window.CDB_MOCK_API || (() => {
  const cfg = window.CDB_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return null;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {auth:{flowType:"implicit", detectSessionInUrl:true, persistSession:true}});
  const ok = ({data, error}) => { if (error) throw error; return data; };
  return {
    sb,
    publicUrl: p => sb.storage.from("media").getPublicUrl(p).data.publicUrl,
    listPublished: async () => ok(await sb.from("items").select("*").eq("status","published").order("date",{ascending:false, nullsFirst:false})),
    listAllItems: async () => ok(await sb.from("items").select("*").order("updated_at",{ascending:false})),
    saveItem: async (id, data) => id
      ? ok(await sb.from("items").update(data).eq("id", id).select().single())
      : ok(await sb.from("items").insert(data).select().single()),
    clearFeatured: async exceptId => ok(await sb.from("items").update({featured:false}).eq("featured", true).neq("id", exceptId)),
    deleteItem: async id => ok(await sb.from("items").delete().eq("id", id)),
    submit: async entry => ok(await sb.from("submissions").insert(entry)),
    listSubs: async () => ok(await sb.from("submissions").select("*").order("created_at",{ascending:false}).limit(500)),
    updateSub: async (id, patch) => ok(await sb.from("submissions").update(patch).eq("id", id)),
    listBeats: async () => ok(await sb.from("beats").select("id,name,producer,file_path,bpm").eq("active", true).order("created_at",{ascending:false})),
    listAllBeats: async () => ok(await sb.from("beats").select("*").order("created_at",{ascending:false})),
    addBeat: async b => ok(await sb.from("beats").insert(b)),
    updateBeat: async (id, patch) => ok(await sb.from("beats").update(patch).eq("id", id)),
    deleteBeat: async b => { ok(await sb.from("beats").delete().eq("id", b.id)); await sb.storage.from("media").remove([b.file_path]); },
    upload: async (file, folder) => {
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
      const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}.${ext}`;
      ok(await sb.storage.from("media").upload(path, file, {contentType:file.type, upsert:false}));
      return path;
    },
    session: async () => (await sb.auth.getSession()).data.session,
    onAuth: cb => sb.auth.onAuthStateChange((ev, s) => cb(ev, s)),
    sendCode: async email => ok(await sb.auth.signInWithOtp({email, options:{emailRedirectTo: location.origin + new URL(document.baseURI).pathname}})),
    verifyCode: async (email, token) => ok(await sb.auth.verifyOtp({email, token, type:"email"})),
    signOut: async () => { await sb.auth.signOut(); },
    isAdmin: async () => ok(await sb.rpc("is_admin")) === true,
  };
})();
const img = p => !p ? "" : /^https:\/\//i.test(p) ? p : /^assets\/[\w./-]+$/.test(p) ? p : api ? api.publicUrl(p) : "";

const slugify = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "x";
const itemSlug = it => `${slugify(it.title || it.artist || it.type)}-${String(it.id).slice(0, 6)}`;
const artistSlug = n => slugify(n);
const BASE = new URL(document.baseURI).pathname;
const S = {items:[], loaded:false, loadErr:false, scTab:null, admin:false, email:"", subs:[], allItems:[], beats:[], adminBeats:[], subFilter:"recibido", pubFilter:"todo", editing:null, edImgs:[], fromSub:null};

/* ================= rutas ================= */
const VIEWS = ["inicio","cyphers","artistas","artista","escena","post","freestyle","enviar","comparte","panel","privacidad"];
const LEGACY = {inicio:"", cyphers:"cyphers/", escena:"escena/", freestyle:"freestyle/", enviar:"enviar/", comparte:"comparte/", panel:"panel/", privacidad:"privacidad/"};
let VIEW = "inicio", VIEW_ID = "";
function resolveView() {
  // 1) enlaces viejos con #seccion
  const h = location.hash.slice(1);
  if (h && !/access_token=|error_description=/.test(h)) {
    if (h.startsWith("post-")) { location.replace(BASE + "escena/?p=" + encodeURIComponent(h.slice(5))); return false; }
    if (h in LEGACY) { location.replace(BASE + LEGACY[h]); return false; }
  }
  // 2) la página trae su vista; si no (404), se deduce de la dirección
  let v = document.body.dataset.page || "", id = document.body.dataset.id || "";
  if (!v) {
    const parts = location.pathname.slice(BASE.length).split("/").filter(Boolean);
    if (!parts.length) v = "inicio";
    else if (parts[0] === "escena" && parts[1]) { v = "post"; id = parts[1]; }
    else if (parts[0] === "artistas" && parts[1]) { v = "artista"; id = parts[1]; }
    else v = VIEWS.includes(parts[0]) ? parts[0] : "inicio";
  }
  const q = new URLSearchParams(location.search).get("p");
  if (v === "escena" && q) { v = "post"; id = q; }
  VIEW = VIEWS.includes(v) ? v : "inicio"; VIEW_ID = id; return true;
}
function route() {
  const view = VIEW;
  $$("section[data-view]").forEach(s => s.hidden = s.dataset.view !== view);
  const navKey = view === "post" || view === "comparte" ? "escena" : view === "artistas" || view === "artista" ? "cyphers" : view;
  $$("[data-nav]").forEach(a => a.dataset.nav === navKey ? a.setAttribute("aria-current","page") : a.removeAttribute("aria-current"));
  const noSticky = ["enviar","panel","comparte","freestyle","privacidad"].includes(view);
  $("#sticky").hidden = noSticky; document.body.classList.toggle("has-sticky", !noSticky);
  if (view === "post") renderPost(VIEW_ID);
  if (view === "panel") enterPanel();
  if (view === "freestyle") { FS.loadBeats(); requestAnimationFrame(() => FS.draw(0)); }
}

/* ================= parte pública ================= */
const pub = () => S.items.filter(i => i.status === "published");
const byDate = (a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.created_at || "").localeCompare(String(a.created_at || ""));
const cyphers = () => pub().filter(i => i.type === "cypher").sort(byDate);
const posts = () => pub().filter(i => i.type !== "cypher").sort(byDate);
function thumb(it, label) {
  const src = img(it.image || (it.photos || [])[0]);
  return `<div class="ph">${src ? `<img src="${esc(src)}" alt="${esc(label)}" loading="lazy">` : `<div class="noimg">${esc(label)}</div>`}</div>`;
}
function cypherCard(it) {
  const href = safeUrl(it.url), name = it.artist || it.title || "Cypher";
  const inner = `${thumb(it, name)}<h3>${esc(name)}</h3>${it.title && it.artist ? `<div class="sub">${esc(it.title)}</div>` : ""}<div class="meta">${it.city ? `<span>${esc(it.city)}</span>` : ""}${it.date ? `<span>${esc(fdate(it.date))}</span>` : ""}</div>`;
  const artist = it.artist && VIEW !== "artista" ? `<a class="artist-link" href="artistas/${esc(artistSlug(it.artist))}/">Ver artista →</a>` : "";
  return `<div class="card">${href ? `<a class="card-main" href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="card-main">${inner}</div>`}${artist}</div>`;
}
function postTitle(it) { const t = it.title || ""; return it.type === "lanzamiento" && it.artist && !t.toLowerCase().includes(it.artist.toLowerCase()) ? `${it.artist}: ${t}` : t; }
function postCard(it) {
  let ph;
  if (it.type === "agenda" && !it.image) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(it.date || ""); ph = `<div class="date-tile"><b>${m ? +m[3] : "?"}</b><span>${m ? MESES[+m[2]-1] + " " + m[1] : ""}${it.city ? ", " + esc(it.city) : ""}</span></div>`; }
  else if (!img(it.image || (it.photos || [])[0])) ph = `<div class="ph brand-tile"><img src="assets/logo.png" alt=""><span>${esc(TYPE1[it.type] || "")}</span></div>`;
  else ph = thumb(it, it.title || TYPE1[it.type]);
  const meta = [];
  if (it.date) meta.push(fdate(it.date));
  if (it.type === "noticia" && it.author) meta.push("Por " + it.author);
  if ((it.type === "galeria" || it.type === "agenda") && it.city) meta.push(it.city);
  return `<a class="card" href="escena/${esc(itemSlug(it))}/">${ph}<span class="type" style="margin-top:12px">${esc(TYPE1[it.type] || "")}</span><h3 style="margin-top:4px">${esc(postTitle(it))}</h3><div class="meta">${meta.map(m => `<span>${esc(m)}</span>`).join("")}</div></a>`;
}
function loadingMsg(el, list, emptyText) {
  if (!S.loaded && !S.loadErr) { el.hidden = false; el.textContent = "Cargando…"; }
  else if (S.loadErr) { el.hidden = false; el.innerHTML = `No pudimos cargar los cyphers. Míralos en <a class="link" href="https://www.youtube.com/@cypherdebarrio">YouTube</a>.`; }
  else if (!list.length) { el.hidden = false; el.textContent = emptyText; }
  else el.hidden = true;
}
const DIAS = ["dom","lun","mar","mié","jue","vie","sáb"];
const CREDIT = "Video: Cypher de Barrio";
function archiveCard(it, n) {
  const href = safeUrl(it.url), src = img(it.image), name = it.artist || it.title || "Cypher";
  const meta = [it.city, fdate(it.date)].filter(Boolean).map(m => `<span>${esc(m)}</span>`).join("");
  const pic = `<div class="ph">${src ? `<img src="${esc(src)}" alt="${esc(name)}" width="640" height="360" loading="lazy" decoding="async">` : `<div class="noimg">${esc(name)}</div>`}</div>`;
  const body = `${pic}<span class="no">N.º ${String(n).padStart(2, "0")}</span><h3>${esc(name)}</h3>${it.title && it.artist ? `<div class="sub">${esc(it.title)}</div>` : ""}<div class="meta">${meta}</div><div class="credit">${CREDIT}</div>`;
  const artist = it.artist ? `<a class="artist-link" href="artistas/${esc(artistSlug(it.artist))}/">Perfil de artista →</a>` : "";
  return `<article class="arch">${href ? `<a class="card-main" href="${esc(href)}" target="_blank" rel="noopener">${body}</a>` : `<div class="card-main">${body}</div>`}${artist}</article>`;
}
function dateRow(it) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(it.date || "");
  const dow = m ? DIAS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : "";
  const where = [it.place, it.city].filter(Boolean).join(", ");
  return `<li><a class="date-row" href="escena/${esc(itemSlug(it))}/"><span class="dr-day"><span>${m ? MESES[+m[2] - 1] : ""}</span><b>${m ? +m[3] : "?"}</b><span>${dow}</span></span><span class="dr-info">${it.city ? `<span class="dr-city">${esc(it.city)}</span>` : ""}<strong>${esc(it.title || "Evento")}</strong>${where || it.time ? `<span class="dr-where">${esc([it.place, it.time].filter(Boolean).join(" · "))}</span>` : ""}</span><span class="dr-go" aria-hidden="true">→</span></a></li>`;
}
function renderHome() {
  const now = new Date(); $("#issue").textContent = `${MESES_L[now.getMonth()][0].toUpperCase()}${MESES_L[now.getMonth()].slice(1)} ${now.getFullYear()}`;
  const cy = cyphers(), feat = cy.find(i => i.featured) || cy[0], F = $("#featured");
  if (feat) {
    const href = safeUrl(feat.url), src = img(feat.image), name = feat.artist || feat.title || "Cypher";
    const meta = [feat.city, fdate(feat.date), CREDIT].filter(Boolean).join(" · ");
    const pic = `<div class="ph">${src ? `<img src="${esc(src)}" alt="${esc(name)}" width="640" height="360" fetchpriority="high" decoding="async">` : ""}<span class="play"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="#2457ff"/><path d="M8 6l6 4-6 4z" fill="#fff"/></svg>Ver cypher</span></div>`;
    F.innerHTML = `${href ? `<a class="cover-main" href="${esc(href)}" target="_blank" rel="noopener">` : `<div class="cover-main">`}${pic}<div class="cover-cap"><span class="kick">Cypher destacado</span><h2>${esc(name)}</h2>${feat.title && feat.artist ? `<p class="sub">${esc(feat.title)}</p>` : ""}<p class="credit">${esc(meta)}</p></div>${href ? "</a>" : "</div>"}${feat.artist ? `<a class="artist-link" href="artistas/${esc(artistSlug(feat.artist))}/">Perfil de artista →</a>` : ""}`;
    F.hidden = false;
  } else F.hidden = S.loaded;
  // Próximas fechas: agenda de hoy en adelante, por fecha; si no hay, publicaciones recientes
  const t = today();
  const up = pub().filter(i => i.type === "agenda" && i.date && i.date.slice(0, 10) >= t)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || "").localeCompare(String(b.time || ""))).slice(0, 5);
  const recent = up.length ? [] : posts().slice(0, 4);
  $("#home-dates-title").textContent = up.length || !S.loaded ? "Próximas fechas" : "Publicaciones recientes";
  $("#home-dates").innerHTML = up.map(dateRow).join(""); $("#home-dates").hidden = !up.length;
  $("#home-posts").innerHTML = recent.map(postCard).join(""); $("#home-posts").hidden = !recent.length;
  loadingMsg($("#home-dates-msg"), up.length || recent.length ? [1] : [], "Todavía no hay publicaciones.");
  $("#home-dates-band").hidden = S.loaded && !up.length && !recent.length;
  // Archivo de cyphers
  const rest = cy.filter(i => i !== feat).slice(0, 6);
  $("#home-cyphers").innerHTML = rest.map((it, i) => archiveCard(it, i + 1)).join("");
  loadingMsg($("#home-cyphers-msg"), rest.length || feat ? [1] : [], "");
  $("#home-cyphers-band").hidden = S.loaded && !rest.length;
}
// En el celular, una sola invitación a enviar a la vista: la barra fija se esconde
// cuando hay otro botón de "Envía tu cypher" en pantalla.
if ("IntersectionObserver" in window) {
  const seen = new Set();
  const io = new IntersectionObserver(es => { es.forEach(e => e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)); $("#sticky").classList.toggle("off", seen.size > 0); });
  $$("[data-send]").forEach(el => io.observe(el));
}
function renderCyphers() {
  const q = $("#cy-q").value.trim().toLowerCase();
  const all = cyphers().filter(i => !q || [i.artist, i.title, i.city].join(" ").toLowerCase().includes(q));
  $("#all-cyphers").innerHTML = all.map(cypherCard).join("");
  loadingMsg($("#cy-msg"), all, q ? "No hay cyphers con esa búsqueda." : "Todavía no hay cyphers publicados.");
}
$("#cy-q").addEventListener("input", renderCyphers);
function renderEscena() {
  const ps = posts(), counts = {};
  ps.forEach(p => counts[p.type] = (counts[p.type] || 0) + 1);
  const avail = Object.keys(TYPES).filter(t => counts[t]);
  if (!avail.includes(S.scTab)) S.scTab = avail[0] || null;
  $("#sc-tabs").innerHTML = avail.length > 1 ? avail.map(t => `<button type="button" data-sc="${t}" aria-pressed="${t === S.scTab}">${TYPES[t]}<span class="n">${counts[t]}</span></button>`).join("") : "";
  $("#sc-tabs").hidden = avail.length < 2;
  $("#sc-list").innerHTML = ps.filter(p => p.type === S.scTab).map(postCard).join("");
  $("#sc-empty").hidden = !!avail.length || !S.loaded;
}
$("#sc-tabs").addEventListener("click", e => { const b = e.target.closest("[data-sc]"); if (b) { S.scTab = b.dataset.sc; renderEscena(); } });
function renderPost(id) {
  const A = $("#post");
  const match = i => i.id === id || itemSlug(i) === id || (id.length >= 6 && id.endsWith(String(i.id).slice(0, 6)));
  const it = S.items.find(match) || (S.admin ? S.allItems.find(match) : null);
  if (it) document.title = `${postTitle(it)} | Cypher de Barrio`;
  if (!it) { A.innerHTML = S.loaded ? `<h1>No encontramos esta publicación</h1><p style="margin-top:14px"><a class="link" href="escena/">Ver La escena</a></p>` : `<p class="muted">Cargando…</p>`; return; }
  const meta = [];
  if (it.type === "agenda") {
    if (it.date) meta.push(`<span><b>Fecha:</b> ${esc(fdate(it.date))}${it.time ? ", " + esc(it.time) : ""}</span>`);
    if (it.place || it.city) meta.push(`<span><b>Lugar:</b> ${esc([it.place, it.city].filter(Boolean).join(", "))}</span>`);
  } else {
    if (it.date) meta.push(`<span>${esc(fdate(it.date))}</span>`);
    if (it.author) meta.push(`<span>Por ${esc(it.author)}</span>`);
    if (it.type === "galeria") { if (it.city) meta.push(`<span>${esc(it.city)}</span>`); if (it.photographer) meta.push(`<span>Fotos: ${esc(it.photographer)}</span>`); }
    if (it.source) { const su = safeUrl(it.source_url); meta.push(`<span>Fuente: ${su ? `<a class="link" href="${esc(su)}" target="_blank" rel="noopener">${esc(it.source)}</a>` : esc(it.source)}</span>`); }
  }
  const hero = it.type !== "galeria" ? img(it.image) : "";
  const body = fmtBody(it.body);
  const link = safeUrl(it.url);
  const media = (it.photos || []).map(img).filter(Boolean);
  const isVid = u => /\.(mp4|webm|mov)(\?|$)/i.test(u);
  const photos = media.length ? `${it.type !== "galeria" ? `<h2 style="font-size:28px;margin-top:28px">Fotos y video</h2>` : ""}<div class="photos${it.type !== "galeria" ? " media" : ""}">${media.map((s, i) => isVid(s)
    ? `<video controls playsinline preload="metadata" src="${esc(s)}"${/^assets\//.test(s) ? ` poster="${esc(s.replace(/\.(mp4|webm|mov)$/i, ".jpg"))}"` : ""}></video>`
    : `<a href="${esc(s)}" target="_blank" rel="noopener"><img src="${esc(s)}" alt="Imagen ${i + 1} de ${esc(postTitle(it))}" loading="lazy"></a>`).join("")}</div>` : "";
  A.innerHTML = `<span class="type">${esc(TYPE1[it.type] || "")}${it.status !== "published" ? " (borrador)" : ""}</span><h1 style="font-size:clamp(36px,5vw,56px);margin-top:6px">${esc(postTitle(it))}</h1><div class="meta">${meta.join("")}</div>${hero ? `<img class="hero-img" src="${esc(hero)}" alt="">` : ""}<div class="body">${body}</div>${link ? `<p><a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">${it.type === "agenda" ? "Más información" : it.type === "lanzamiento" ? "Escuchar" : "Ver publicación"}</a></p>` : ""}${photos}`;
}
function renderPublic() { renderHome(); renderCyphers(); renderEscena(); renderArtists(); if (VIEW === "post") renderPost(VIEW_ID); if (VIEW === "artista") renderArtist(VIEW_ID); }

/* ================= artistas ================= */
function artistsIndex() {
  const map = new Map();
  for (const it of cyphers()) {
    if (!it.artist) continue;
    const k = artistSlug(it.artist);
    if (!map.has(k)) map.set(k, {slug:k, name:it.artist, city:it.city || "", cyphers:[], latest:it});
    const a = map.get(k); a.cyphers.push(it); if (!a.city && it.city) a.city = it.city;
  }
  return [...map.values()];
}
function renderArtists() {
  const list = artistsIndex();
  $("#artist-list").innerHTML = list.map(a => `<a class="card" href="artistas/${esc(a.slug)}/">${thumb(a.latest, a.name)}<h3>${esc(a.name)}</h3><div class="meta">${a.city ? `<span>${esc(a.city)}</span>` : ""}<span>${a.cyphers.length} ${a.cyphers.length === 1 ? "cypher" : "cyphers"}</span></div></a>`).join("");
  loadingMsg($("#artist-msg"), list, "Todavía no hay artistas.");
}
function renderArtist(slug) {
  const A = $("#artist"), a = artistsIndex().find(x => x.slug === slug);
  if (!a) { A.innerHTML = S.loaded ? `<h1>No encontramos este artista</h1><p style="margin-top:14px"><a class="link" href="artistas/">Ver todos los artistas</a></p>` : `<p class="muted">Cargando…</p>`; return; }
  document.title = `${a.name}: cyphers y lanzamientos | Cypher de Barrio`;
  const rel = posts().filter(p => (p.artist || "").toLowerCase().includes(a.name.toLowerCase()) || (p.title || "").toLowerCase().includes(a.name.toLowerCase()));
  const src = img(a.latest.image);
  A.innerHTML = `<div class="artist-head"><div class="av">${src ? `<img src="${esc(src)}" alt="">` : esc(a.name.slice(0, 1))}</div><div><span class="type">Artista</span><h1>${esc(a.name)}</h1>${a.city ? `<p class="muted" style="margin:6px 0 0">${esc(a.city)}</p>` : ""}</div></div>
  <h2 style="font-size:32px;margin-bottom:18px">Cyphers</h2><div class="grid">${a.cyphers.map(cypherCard).join("")}</div>
  ${rel.length ? `<h2 style="font-size:32px;margin:40px 0 18px">En La escena</h2><div class="posts">${rel.map(postCard).join("")}</div>` : ""}
  <p class="muted" style="margin-top:36px">¿Eres ${esc(a.name)}? <a class="link" href="comparte/">Escríbenos</a> para completar tu perfil con tus redes y lanzamientos.</p>`;
}
async function loadPublic() {
  if (!api) { S.loadErr = true; renderPublic(); return; }
  try { S.items = await api.listPublished() || []; S.loaded = true; S.loadErr = false; }
  catch (e) { S.loadErr = true; }
  renderPublic();
}

/* ================= formularios públicos ================= */
const DRAFT_KEY = "cdb-envio", draftFields = ["s-name","s-city","s-social","s-email","s-link","s-beat","s-notes"];
try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}"); draftFields.forEach(k => { if (d[k]) $("#" + k).value = d[k]; }); } catch (_) {}
$("#sub-form").addEventListener("input", () => { try { const d = {}; draftFields.forEach(k => d[k] = $("#" + k).value); localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (_) {} });
const val = id => $("#" + id).value.trim();
const isEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const failMsg = () => "No se pudo enviar. Revisa tu conexión e inténtalo otra vez. Si sigue fallando, escríbenos por Instagram a @cypherdebarrio.";

$("#sub-form").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#s-err"), ok = $("#s-ok"), btn = $("#s-btn"); err.hidden = ok.hidden = true;
  const miss = [];
  if (!val("s-name")) miss.push("nombre artístico");
  if (!val("s-city")) miss.push("ciudad");
  if (!val("s-social")) miss.push("usuario en redes");
  if (!isEmail(val("s-email"))) miss.push("un correo válido");
  if (!/^https:\/\/\S+\.\S+/i.test(val("s-link"))) miss.push("el enlace de descarga (empieza por https://)");
  if (!$("#s-perm").checked || !$("#s-auth").checked || !$("#s-priv").checked) miss.push("las tres confirmaciones del final");
  if (miss.length) { err.textContent = "Falta: " + miss.join(", ") + "."; err.hidden = false; err.scrollIntoView({block:"center"}); return; }
  if (!api) { err.textContent = failMsg(); err.hidden = false; return; }
  btn.disabled = true; btn.textContent = "Enviando…";
  try {
    await api.submit({kind:"cypher", name:val("s-name"), city:val("s-city"), social:val("s-social"), email:val("s-email"), link:val("s-link"),
      format:($("input[name=format]:checked") || {}).value || null, beat:val("s-beat") || null, notes:val("s-notes") || null, perm:true, authorized:true, privacy_ok:true});
    $("#sub-form").reset(); try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
    ok.textContent = "Recibido. Vamos a revisar tu video. Si lo seleccionamos, te escribimos antes de publicarlo."; ok.hidden = false;
    ok.scrollIntoView({block:"center"});
  } catch (x) { err.textContent = failMsg(); err.hidden = false; }
  btn.disabled = false; btn.textContent = "Enviar mi cypher";
});

$("#tip-form").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#t-err"), ok = $("#t-ok"), btn = $("#t-btn"); err.hidden = ok.hidden = true;
  const link = val("t-link");
  if (!val("t-name") || !isEmail(val("t-email")) || !val("t-text")) { err.textContent = "Falta tu nombre, un correo válido o qué pasó."; err.hidden = false; return; }
  if (!$("#t-priv").checked) { err.textContent = "Acepta la política de tratamiento de datos para enviar."; err.hidden = false; return; }
  if (link && !/^https:\/\//i.test(link)) { err.textContent = "El enlace debe empezar por https://"; err.hidden = false; return; }
  if (!api) { err.textContent = failMsg(); err.hidden = false; return; }
  btn.disabled = true;
  try {
    await api.submit({kind:"escena", tipo:($("input[name=tkind]:checked") || {}).value || null, name:val("t-name"), email:val("t-email"), city:val("t-city") || null, event_date:val("t-date") || null, message:val("t-text"), link:link || null, privacy_ok:true});
    $("#tip-form").reset(); ok.textContent = "Recibido, gracias. Lo revisamos antes de publicar."; ok.hidden = false;
  } catch (x) { err.textContent = failMsg(); err.hidden = false; }
  btn.disabled = false;
});

/* ================= panel: acceso ================= */
let panelChecked = false;
async function enterPanel() {
  if (!api) { $("#login").hidden = false; $("#l-err").textContent = "El panel no está conectado a la base de datos."; $("#l-err").hidden = false; return; }
  if (panelChecked) return;
  panelChecked = true;
  const s = await api.session().catch(() => null);
  await applySession(s);
}
async function applySession(s) {
  S.email = s && s.user ? s.user.email || "" : "";
  S.admin = !!s && await api.isAdmin().catch(() => false);
  $("#login").hidden = !!s; $("#noaccess").hidden = !s || S.admin; $("#panel-body").hidden = !S.admin;
  $("#who").textContent = s ? S.email : "";
  if (S.admin) { await loadAdmin(); }
}
let loginEmail = "";
$("#l-send").addEventListener("click", async () => {
  const em = $("#l-email").value.trim(), ok = $("#l-ok"), err = $("#l-err"); ok.hidden = err.hidden = true;
  if (!isEmail(em)) { err.textContent = "Escribe un correo válido."; err.hidden = false; return; }
  $("#l-send").disabled = true;
  try { await api.sendCode(em); loginEmail = em; ok.textContent = "Listo. Revisa tu correo (también en Spam) y abre el enlace: entras directo al panel."; ok.hidden = false; }
  catch (x) { err.textContent = /rate|seconds/i.test(x && x.message || "") ? "Pediste muchos accesos seguidos. Espera un minuto e inténtalo otra vez." : "No se pudo mandar el correo. Inténtalo otra vez."; err.hidden = false; }
  $("#l-send").disabled = false;
});
$$("[data-logout]").forEach(b => b.addEventListener("click", async () => { await api.signOut(); await applySession(null); }));
if (api && api.onAuth) api.onAuth((ev, s) => {
  if (ev === "SIGNED_IN" && cameFromLink) { location.replace(BASE + "panel/"); }
});
if (linkError && !location.pathname.includes("/panel")) location.replace(BASE + "panel/?vencido=1");
if (new URLSearchParams(location.search).get("vencido")) { setTimeout(() => { $("#login").hidden = false; const e = $("#l-err"); e.textContent = "El enlace venció o ya se usó. Pide uno nuevo."; e.hidden = false; }, 300); }

/* ================= panel: envíos ================= */
const pErr = t => { const p = $("#p-err"); p.textContent = t; p.hidden = false; clearTimeout(pErr.t); pErr.t = setTimeout(() => p.hidden = true, 6000); };
async function loadAdmin() {
  try {
    const [subs, items, beats] = await Promise.all([api.listSubs(), api.listAllItems(), api.listAllBeats()]);
    S.subs = subs || []; S.allItems = items || []; S.adminBeats = beats || [];
  } catch (x) { pErr("No se pudieron cargar los datos del panel."); }
  renderSubs(); renderPubs(); renderBeatRows();
}
function renderSubs() {
  const counts = {}; SUB_STATES.forEach(k => counts[k] = 0); S.subs.forEach(s => counts[s.status] = (counts[s.status] || 0) + 1);
  $("#pt-new").textContent = counts.recibido ? `(${counts.recibido})` : "";
  $("#sub-filter").innerHTML = [...SUB_STATES, "todos"].map(k => `<button type="button" data-sf="${k}" aria-pressed="${k === S.subFilter}">${k === "todos" ? "Todos" : SUB_L[k]}<span class="n">${k === "todos" ? S.subs.length : counts[k]}</span></button>`).join("");
  const list = S.subs.filter(s => S.subFilter === "todos" || s.status === S.subFilter);
  $("#sub-rows").innerHTML = list.length ? list.map(s => {
    const link = safeUrl(s.link);
    const dl = s.kind === "escena"
      ? [["Tipo", s.tipo], ["Correo", s.email], ["Ciudad", s.city], ["Fecha", fdate(s.event_date)], ["Texto", s.message]]
      : [["Ciudad", s.city], ["Redes", s.social], ["Correo", s.email], ["Formato", s.format], ["Beat", s.beat], ["Notas", s.notes], ["Permiso, autorización y datos", s.perm && s.authorized && s.privacy_ok ? "Sí, confirmados" : "Incompleto"]];
    const item = s.item_id && S.allItems.find(i => i.id === s.item_id);
    const action = item
      ? `<button class="btn small" type="button" data-open="${esc(item.id)}">${item.status === "published" ? "Editar publicación" : "Abrir borrador"}</button>`
      : `<button class="btn small" type="button" data-draft="${esc(s.id)}">Convertir en borrador</button>`;
    return `<div class="row"><div><span class="st ${esc(s.status)}">${esc(SUB_L[s.status] || s.status)}</span> <span class="muted" style="font-size:14px">${s.kind === "escena" ? "Noticia o evento" : "Cypher"}, ${esc(new Date(s.created_at).toLocaleString("es-CO",{dateStyle:"medium",timeStyle:"short"}))}</span><h3 style="margin-top:6px">${esc(s.name)}</h3><dl>${dl.filter(d => d[1]).map(d => `<dt>${d[0]}</dt><dd>${esc(d[1])}</dd>`).join("")}${link ? `<dt>Enlace</dt><dd><a class="link" href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></dd>` : ""}</dl></div>
    <div class="side"><label class="fl" style="font-size:14px">Estado<select data-status="${esc(s.id)}">${SUB_STATES.map(k => `<option value="${k}" ${k === s.status ? "selected" : ""}>${SUB_L[k]}</option>`).join("")}</select></label>${action}</div></div>`;
  }).join("") : `<div class="empty"><p>${S.subs.length ? "No hay envíos en este estado." : "Todavía no han llegado envíos."}</p></div>`;
}
$("#sub-filter").addEventListener("click", e => { const b = e.target.closest("[data-sf]"); if (b) { S.subFilter = b.dataset.sf; renderSubs(); } });
$("#sub-rows").addEventListener("change", async e => {
  const sel = e.target.closest("[data-status]"); if (!sel) return;
  const s = S.subs.find(x => x.id === sel.dataset.status); if (!s) return;
  sel.disabled = true;
  try { await api.updateSub(s.id, {status: sel.value}); s.status = sel.value; renderSubs(); }
  catch (x) { pErr("No se pudo cambiar el estado."); sel.value = s.status; }
  sel.disabled = false;
});
$("#sub-rows").addEventListener("click", async e => {
  const op = e.target.closest("[data-open]");
  if (op) { const it = S.allItems.find(i => i.id === op.dataset.open); if (it) openEditor(it); return; }
  const b = e.target.closest("[data-draft]"); if (!b) return;
  const s = S.subs.find(x => x.id === b.dataset.draft); if (!s) return;
  b.disabled = true;
  const data = s.kind === "escena"
    ? {type:"noticia", status:"draft", title:"", city:s.city, date:s.event_date || today(), body:s.message, source:s.name, source_url:safeUrl(s.link) || null, submission_id:s.id}
    : {type:"cypher", status:"draft", artist:s.name, city:s.city, date:today(), submission_id:s.id};
  try {
    const row = await api.saveItem(null, data);
    await api.updateSub(s.id, {status:"borrador", item_id:row.id});
    s.status = "borrador"; s.item_id = row.id; S.allItems.unshift(row);
    renderSubs(); renderPubs(); openEditor(row);
  } catch (x) { pErr("No se pudo crear el borrador."); b.disabled = false; }
});

/* ================= panel: publicaciones ================= */
function renderPubs() {
  const f = S.pubFilter;
  $("#pub-filter").innerHTML = ["todo","cypher","noticia","galeria","lanzamiento","agenda","borrador"].map(k => `<button type="button" data-pf="${k}" aria-pressed="${k === f}">${k === "todo" ? "Todo" : k === "borrador" ? "Borradores" : TYPE1[k]}</button>`).join("");
  const list = S.allItems.filter(i => f === "todo" || (f === "borrador" ? i.status !== "published" : i.type === f)).sort(byDate);
  $("#pub-rows").innerHTML = list.length ? list.map(i => {
    const st = i.status === "published" ? "publicado" : "borrador", src = img(i.image || (i.photos || [])[0]);
    const name = i.type === "cypher" ? i.artist || i.title : postTitle(i);
    return `<div class="row"><div style="display:flex;gap:14px;align-items:flex-start">${src ? `<img src="${esc(src)}" alt="" style="width:120px;aspect-ratio:16/9;object-fit:cover;border-radius:4px;flex:none">` : ""}<div><span class="st ${st}">${st === "publicado" ? "Publicado" : "Borrador"}</span> <span class="type">${esc(TYPE1[i.type] || "")}</span>${i.featured ? ' <span class="st">Destacado</span>' : ""}<h3 style="margin-top:6px">${esc(name || "Sin título")}</h3><div class="muted" style="font-size:14px">${esc([i.city, fdate(i.date)].filter(Boolean).join(", "))}</div></div></div>
    <div class="side"><button class="btn small" type="button" data-ed="${esc(i.id)}">Editar</button>${i.type !== "cypher" ? `<a class="btn small" href="escena/${esc(itemSlug(i))}/">Ver</a>` : ""}<button class="btn small" type="button" data-del="${esc(i.id)}">Borrar</button></div></div>`;
  }).join("") : `<div class="empty"><p>No hay publicaciones aquí.</p></div>`;
}
$("#pub-filter").addEventListener("click", e => { const b = e.target.closest("[data-pf]"); if (b) { S.pubFilter = b.dataset.pf; renderPubs(); } });
$("#pub-rows").addEventListener("click", async e => {
  const ed = e.target.closest("[data-ed]"), del = e.target.closest("[data-del]");
  if (ed) { const it = S.allItems.find(i => i.id === ed.dataset.ed); if (it) openEditor(it); }
  if (del) {
    if (del.dataset.confirm !== "1") { del.dataset.confirm = "1"; del.textContent = "Toca otra vez para borrar"; setTimeout(() => { if (del.isConnected) { del.dataset.confirm = ""; del.textContent = "Borrar"; } }, 4000); return; }
    del.disabled = true;
    try { await api.deleteItem(del.dataset.del); S.allItems = S.allItems.filter(i => i.id !== del.dataset.del); renderPubs(); loadPublic(); }
    catch (x) { pErr("No se pudo borrar."); del.disabled = false; }
  }
});

/* ================= panel: editor ================= */
const EF = {date:"e-date", artist:"e-artist", title:"e-title", city:"e-city", time:"e-time", place:"e-place", url:"e-url", author:"e-author", source:"e-source", source_url:"e-sourceurl", photographer:"e-photog", body:"e-body"};
function syncType() {
  const t = $("#e-type").value;
  $$("#ed [data-t]").forEach(el => el.hidden = !el.dataset.t.split(" ").includes(t));
  $("#e-title-l").textContent = {cypher:"Título del video (opcional)", noticia:"Titular", lanzamiento:"Nombre del tema o álbum", agenda:"Nombre del evento", galeria:"Evento"}[t];
  $("#e-url-l").textContent = {cypher:"Enlace de la publicación en Instagram, Facebook o YouTube", lanzamiento:"Enlace para escuchar", agenda:"Enlace de entradas o información"}[t] || "Enlace";
  $("#e-img-l").textContent = t === "galeria" ? "Fotos" : t === "cypher" ? "Miniatura (fotograma del video)" : "Imagen principal";
  $("#e-file").multiple = t === "galeria";
  renderEdThumbs();
}
function renderEdThumbs() { $("#e-thumbs").innerHTML = S.edImgs.map((p, i) => `<span><img src="${esc(img(p))}" alt=""><button type="button" class="link" data-rm="${i}" style="font-size:14px">Quitar</button></span>`).join(""); }
$("#e-thumbs").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (b) { S.edImgs.splice(+b.dataset.rm, 1); renderEdThumbs(); } });
$("#e-type").addEventListener("change", () => { if ($("#e-type").value !== "galeria") S.edImgs = S.edImgs.slice(0, 1); syncType(); });
$("#e-file").addEventListener("change", async e => {
  const files = [...e.target.files]; if (!files.length) return;
  const multi = $("#e-type").value === "galeria";
  for (const [n, f] of files.entries()) {
    if (f.size > 25 * 1024 * 1024) { $("#e-up").textContent = f.name + " pesa más de 25 MB."; continue; }
    $("#e-up").textContent = `Subiendo ${n + 1} de ${files.length}…`;
    try { const p = await api.upload(f, multi ? "fotos" : "img"); if (multi) S.edImgs.push(p); else S.edImgs = [p]; renderEdThumbs(); }
    catch (x) { $("#e-up").textContent = "No se pudo subir " + f.name + "."; e.target.value = ""; return; }
  }
  $("#e-up").textContent = ""; e.target.value = "";
});
function openEditor(it) {
  S.editing = it ? it.id : null; S.fromSub = it ? it.submission_id || null : null;
  $("#ed").reset(); $("#e-ok").hidden = $("#e-err").hidden = true;
  $("#e-type").value = it ? it.type : "cypher";
  Object.entries(EF).forEach(([k, el]) => $("#" + el).value = it && it[k] || "");
  $("#e-feat").checked = !!(it && it.featured);
  S.edImgs = it ? (it.type === "galeria" ? [...(it.photos || [])] : it.image ? [it.image] : []) : [];
  const sub = S.fromSub && S.subs.find(s => s.id === S.fromSub);
  $("#e-from").hidden = !sub;
  if (sub) $("#e-from").innerHTML = `Viene del envío de <b>${esc(sub.name)}</b>${safeUrl(sub.link) ? ` · <a class="link" href="${esc(safeUrl(sub.link))}" target="_blank" rel="noopener">descargar video original</a>` : ""}`;
  syncType(); showTab("editor");
}
async function saveItem(status) {
  const err = $("#e-err"), ok = $("#e-ok"); err.hidden = ok.hidden = true;
  const t = $("#e-type").value, d = {type:t, status, updated_at:new Date().toISOString()};
  Object.entries(EF).forEach(([k, el]) => { const f = $("#" + el), w = f.closest("[data-t]"); d[k] = !w || !w.hidden ? f.value.trim() || null : null; });
  if (t === "galeria") { d.photos = [...S.edImgs]; d.image = null; } else { d.image = S.edImgs[0] || null; d.photos = ((S.editing && S.allItems.find(x => x.id === S.editing)) || {}).photos || []; }
  d.featured = t === "cypher" && $("#e-feat").checked;
  for (const k of ["url","source_url"]) if (d[k] && !/^https:\/\//i.test(d[k])) { err.textContent = "Los enlaces deben empezar por https://"; err.hidden = false; return; }
  if (status === "published") {
    const need = t === "cypher" ? (!d.artist ? "el artista" : !d.url ? "el enlace de Instagram, Facebook o YouTube" : "") : (!d.title ? "el título" : "");
    if (need) { err.textContent = "Para publicar falta " + need + "."; err.hidden = false; return; }
    if (t === "cypher" && !VIDEO_HOST.test(d.url)) { err.textContent = "El enlace del cypher tiene que ser de Instagram, Facebook o YouTube."; err.hidden = false; return; }
    if (t === "galeria" && !d.photos.length) { err.textContent = "Para publicar la galería sube al menos una foto."; err.hidden = false; return; }
  }
  if (S.fromSub) d.submission_id = S.fromSub;
  $("#e-pub").disabled = $("#e-draft").disabled = true;
  try {
    const row = await api.saveItem(S.editing, d);
    if (d.featured) await api.clearFeatured(row.id);
    S.editing = row.id;
    const i = S.allItems.findIndex(x => x.id === row.id); if (i >= 0) S.allItems[i] = row; else S.allItems.unshift(row);
    if (S.fromSub) { const st = status === "published" ? "publicado" : "borrador"; await api.updateSub(S.fromSub, {status:st, item_id:row.id}); const s = S.subs.find(x => x.id === S.fromSub); if (s) { s.status = st; s.item_id = row.id; } }
    ok.textContent = status === "published" ? "Publicado. Ya se ve en la web." : "Borrador guardado. Solo tú lo ves."; ok.hidden = false;
    renderSubs(); renderPubs(); loadPublic();
  } catch (x) { err.textContent = "No se pudo guardar. Revisa tu conexión e inténtalo otra vez."; err.hidden = false; }
  $("#e-pub").disabled = $("#e-draft").disabled = false;
}
$("#e-pub").addEventListener("click", () => saveItem("published"));
$("#e-draft").addEventListener("click", () => saveItem("draft"));
$("#e-cancel").addEventListener("click", () => { S.editing = null; S.fromSub = null; S.edImgs = []; showTab("pubs"); });
function showTab(k) { $$("[data-pt]").forEach(b => b.setAttribute("aria-pressed", b.dataset.pt === k)); $$("[data-pp]").forEach(p => p.hidden = p.dataset.pp !== k); }
$$("[data-pt]").forEach(b => b.addEventListener("click", () => b.dataset.pt === "editor" ? openEditor(null) : showTab(b.dataset.pt)));

/* ================= panel: instrumentales ================= */
function renderBeatRows() {
  $("#beat-rows").innerHTML = S.adminBeats.length ? S.adminBeats.map(b => `<div class="row" data-row="${esc(b.id)}"><div><span class="st ${b.active ? "publicado" : "borrador"}">${b.active ? "Visible en el entrenador" : "Oculta"}</span>
    <div class="f" style="background:none;padding:0;margin-top:10px;grid-template-columns:minmax(0,2fr) minmax(0,2fr) minmax(0,1fr)">
     <label>Nombre<input data-f="name" value="${esc(b.name)}" maxlength="120"></label><label>Productor<input data-f="producer" value="${esc(b.producer)}" maxlength="120"></label><label>BPM<input data-f="bpm" type="number" min="40" max="220" value="${esc(b.bpm ?? "")}"></label>
    </div><audio controls preload="none" src="${esc(img(b.file_path))}" style="margin-top:10px"></audio></div>
    <div class="side"><button class="btn small" type="button" data-bsave="${esc(b.id)}">Guardar cambios</button><button class="btn small" type="button" data-bt="${esc(b.id)}">${b.active ? "Ocultar" : "Mostrar"}</button><button class="btn small" type="button" data-bdel="${esc(b.id)}">Borrar</button></div></div>`).join("")
    : `<div class="empty"><p>Todavía no hay instrumentales. Mientras tanto, el entrenador funciona con palabras y cronómetro.</p></div>`;
}
const nameFromFile = n => n.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Beat";
$("#bt").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#b-err"), ok = $("#b-okmsg"), files = [...$("#b-file").files]; err.hidden = ok.hidden = true;
  const bpm = $("#b-bpm").value ? +$("#b-bpm").value : null;
  if (!val("b-prod") || !files.length) { err.textContent = "Falta el productor o los archivos."; err.hidden = false; return; }
  if (!$("#b-ok").checked) { err.textContent = "Confirma que tienes permiso del productor."; err.hidden = false; return; }
  if (bpm !== null && (bpm < 40 || bpm > 220)) { err.textContent = "El BPM debe estar entre 40 y 220."; err.hidden = false; return; }
  const big = files.filter(f => f.size > 25 * 1024 * 1024);
  const good = files.filter(f => f.size <= 25 * 1024 * 1024);
  $("#b-btn").disabled = true;
  let done = 0; const failed = big.map(f => f.name + " (pesa más de 25 MB)");
  for (const f of good) {
    $("#b-btn").textContent = `Subiendo ${done + 1} de ${good.length}…`;
    try {
      const path = await api.upload(f, "beats");
      await api.addBeat({name:nameFromFile(f.name), producer:val("b-prod"), bpm, file_path:path, active:true});
      done++;
    } catch (x) { failed.push(f.name); }
  }
  ok.textContent = `Listo: ${done} ${done === 1 ? "pista subida" : "pistas subidas"}. Ya aparecen en Practica freestyle.`; ok.hidden = !done;
  if (failed.length) { err.textContent = "No se pudieron subir: " + failed.join(", ") + "."; err.hidden = false; }
  if (done) $("#bt").reset();
  try { S.adminBeats = await api.listAllBeats(); } catch (_) {}
  renderBeatRows(); FS.loaded = false;
  $("#b-btn").disabled = false; $("#b-btn").textContent = "Subir instrumentales";
});
$("#beat-rows").addEventListener("click", async e => {
  const t = e.target.closest("[data-bt]"), d = e.target.closest("[data-bdel]"), sv = e.target.closest("[data-bsave]");
  const id = (t && t.dataset.bt) || (d && d.dataset.bdel) || (sv && sv.dataset.bsave); const b = S.adminBeats.find(x => x.id === id); if (!b) return;
  try {
    if (sv) {
      const row = sv.closest("[data-row]"), g = k => row.querySelector(`[data-f=${k}]`).value.trim();
      const bpm = g("bpm") ? +g("bpm") : null;
      if (!g("name") || !g("producer") || (bpm !== null && (bpm < 40 || bpm > 220))) { pErr("Revisa nombre, productor y BPM (entre 40 y 220)."); return; }
      await api.updateBeat(b.id, {name:g("name"), producer:g("producer"), bpm}); Object.assign(b, {name:g("name"), producer:g("producer"), bpm});
      sv.textContent = "Guardado"; setTimeout(() => { if (sv.isConnected) sv.textContent = "Guardar cambios"; }, 2000); FS.loaded = false; return;
    }
    if (t) { await api.updateBeat(b.id, {active:!b.active}); b.active = !b.active; }
    if (d) {
      if (d.dataset.confirm !== "1") { d.dataset.confirm = "1"; d.textContent = "Toca otra vez para borrar"; return; }
      await api.deleteBeat(b); S.adminBeats = S.adminBeats.filter(x => x !== b);
    }
    renderBeatRows(); FS.loaded = false;
  } catch (x) { pErr("No se pudo cambiar la pista."); }
});

/* ================= Practica freestyle ================= */
const RING = 628.32;
const BGS = ["raysben","sceja","jean","rto","mykest","jhose"].map(n => `assets/thumbs/${n}.jpg`);
const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
const FS = {
  state:"idle", dur:60, every:10, words:[], idx:-1, acc:0, t0:0, clockOn:false, raf:0, beats:[], loaded:false,
  ctx:null, gain:null, an:null, freq:null, vol:.8, muted:false, userPicked:false, mode:"libre",
  audio: $("#fs-audio"), cv: $("#fs-viz"),
  async loadBeats() {
    if (!api) { this.renderBeats(); return; }
    if (this.loaded) return;
    this.loaded = true;
    try { this.beats = await api.listBeats() || []; } catch (_) { this.beats = []; this.loaded = false; }
    this.renderBeats();
  },
  renderBeats() {
    const sel = $("#fs-beat"), cur = sel.value;
    sel.innerHTML = `<option value="">Sin beat, solo palabras</option>` + this.beats.map(b => `<option value="${esc(b.id)}">${esc(b.name)}, prod. ${esc(b.producer)}${b.bpm ? ` (${esc(b.bpm)} BPM)` : ""}</option>`).join("");
    if (this.mode === "reto" && this.beats.length) sel.value = this.retoBeat().id;
    else if (this.beats.some(b => b.id === cur)) sel.value = cur;
    else if (this.beats.length && !this.userPicked) sel.value = this.beats[Math.floor(Math.random() * this.beats.length)].id;
    $("#fs-beatnote").hidden = !!this.beats.length;
    this.setBeat(); this.retoNote();
  },
  day() { return new Date().toLocaleDateString("en-CA", {timeZone:"America/Bogota"}); },
  rng(seedStr) { let h = 1779033703 ^ seedStr.length; for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; },
  retoBeat() { const list = [...this.beats].sort((a, b) => String(a.file_path).localeCompare(String(b.file_path))); const r = this.rng("beat-" + this.day()); return list[Math.floor(r() * list.length)]; },
  retoNote() {
    const n = $("#fs-reto"); n.hidden = this.mode !== "reto"; if (n.hidden) return;
    const [y, m, d] = this.day().split("-"), b = this.beats.length ? this.retoBeat() : null;
    n.textContent = `Reto del ${+d} de ${MESES_L[+m - 1]}: 60 segundos, una palabra cada 10 segundos${b ? ` y el beat «${b.name}»` : ""}. Hoy todos rapean las mismas palabras. Mañana cambian.`;
  },
  setMode(m) {
    if (this.state === "running" || this.state === "paused") return;
    this.mode = m; $$("#fs-mode button").forEach(x => x.setAttribute("aria-pressed", x.dataset.v === m));
    if (m === "reto") { this.dur = 60; this.every = 10; $$("#fs-dur button").forEach(x => x.setAttribute("aria-pressed", x.dataset.v === "60")); $$("#fs-int button").forEach(x => x.setAttribute("aria-pressed", x.dataset.v === "10")); }
    this.renderBeats(); this.reset();
  },
  beat() { return this.beats.find(b => b.id === $("#fs-beat").value) || null; },
  setBeat() {
    const b = this.beat();
    $("#fs-beatnow").textContent = b ? `${b.name}, prod. ${b.producer}` : "Sin beat";
    $("#fs-mute").disabled = !b;
    const src = b ? img(b.file_path) : "";
    if (this.audio.getAttribute("src") !== src) { if (src) { this.audio.src = src; this.audio.load(); } else { this.audio.removeAttribute("src"); this.audio.load(); } }
  },
  ensureGraph() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    try {
      this.ctx = new C();
      const src = this.ctx.createMediaElementSource(this.audio);
      this.gain = this.ctx.createGain(); this.an = this.ctx.createAnalyser(); this.an.fftSize = 128; this.an.smoothingTimeConstant = .78;
      src.connect(this.gain); this.gain.connect(this.an); this.an.connect(this.ctx.destination);
      this.freq = new Uint8Array(this.an.frequencyBinCount);
    } catch (_) { this.ctx = null; this.gain = null; this.an = null; }
  },
  applyVol() { const v = this.muted ? 0 : this.vol; if (this.gain) this.gain.gain.value = v; else this.audio.volume = v; },
  shuffle() {
    const bank = [...new Set((window.CDB_WORDS || []).map(w => String(w).trim()).filter(Boolean))];
    const r = this.mode === "reto" ? this.rng("palabras-" + this.day()) : Math.random;
    for (let i = bank.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bank[i], bank[j]] = [bank[j], bank[i]]; }
    this.words = bank.slice(0, Math.ceil(this.dur / this.every) + 1);
  },
  elapsed() { return this.acc + (this.clockOn ? (performance.now() - this.t0) / 1000 : 0); },
  async start() {
    $("#fs-err").hidden = true;
    if (this.state === "idle" || this.state === "done") {
      this.shuffle(); this.acc = 0; this.idx = -1; try { this.audio.currentTime = 0; } catch (_) {}
      $("#stage").classList.remove("done","hot"); $("#fs-share-row").hidden = true;
      $("#fs-bg").src = BGS[Math.floor(Math.random() * BGS.length)];
    }
    const b = this.beat();
    if (b) {
      this.ensureGraph(); this.applyVol();
      try { if (this.ctx && this.ctx.state === "suspended") await this.ctx.resume(); await this.audio.play(); }
      catch (x) { $("#fs-err").textContent = "No se pudo reproducir el beat. Revisa tu conexión o elige Sin beat."; $("#fs-err").hidden = false; return; }
    }
    this.state = "running"; this.t0 = performance.now(); this.clockOn = true;
    this.ui(); this.loop();
  },
  pause() {
    if (this.state !== "running") return;
    this.acc = this.elapsed(); this.clockOn = false; this.audio.pause(); this.state = "paused";
    this.stopTimers(); this.ui(); this.paint(); this.draw(0);
  },
  reset() {
    this.stopTimers(); this.audio.pause(); try { this.audio.currentTime = 0; } catch (_) {}
    this.state = "idle"; this.acc = 0; this.clockOn = false; this.idx = -1;
    $("#stage").classList.remove("done","hot"); $("#fs-share-row").hidden = true;
    const w = $("#fs-word"); w.textContent = "Pulsa Empezar"; w.classList.add("idle"); $("#fs-wn").textContent = "Tu palabra";
    this.ui(); this.paint(); this.draw(0);
  },
  finish() {
    this.stopTimers(); this.acc = this.dur; this.clockOn = false; this.audio.pause(); this.state = "done";
    const w = $("#fs-word"); w.textContent = "¡Tiempo!"; w.classList.remove("idle"); this.swap(w);
    $("#fs-wn").textContent = `Rimaste ${this.idx + 1} ${this.idx ? "palabras" : "palabra"}`;
    $("#stage").classList.remove("hot"); $("#stage").classList.add("done");
    $("#fs-share-row").hidden = false; $("#fs-dl").hidden = true;
    this.ui(); this.paint(); this.draw(0);
  },
  swap(w) { if (reduce) return; w.classList.remove("swap"); void w.offsetWidth; w.classList.add("swap"); },
  loop() {
    // El reloj y las palabras avanzan con un temporizador (sigue aunque el navegador frene la animación);
    // la animación solo dibuja las barras y el pulso.
    clearInterval(this.iv); this.iv = setInterval(() => this.step(), 100);
    const frame = () => { if (this.state !== "running") return; this.step(); this.draw(this.elapsed()); this.raf = requestAnimationFrame(frame); };
    this.raf = requestAnimationFrame(frame); this.step();
  },
  step() {
    if (this.state !== "running") return;
    const e = this.elapsed();
    if (e >= this.dur) { this.finish(); return; }
    const i = Math.min(Math.floor(e / this.every), this.words.length - 1);
    if (i !== this.idx) {
      this.idx = i; const w = $("#fs-word"); w.textContent = this.words[i] || ""; w.classList.remove("idle"); this.swap(w);
      $("#fs-wn").textContent = `Palabra ${i + 1} de ${Math.ceil(this.dur / this.every)}`;
    }
    $("#stage").classList.toggle("hot", this.dur - e <= 10);
    this.paint();
  },
  stopTimers() { cancelAnimationFrame(this.raf); clearInterval(this.iv); },
  paint() {
    const e = this.state === "idle" ? 0 : Math.min(this.elapsed(), this.dur), left = Math.max(0, Math.ceil(this.dur - e - 1e-6));
    $("#fs-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    $("#fs-ring").style.strokeDashoffset = (RING * (e / this.dur)).toFixed(1);
    $("#fs-wbar").style.width = this.state === "running" || this.state === "paused" ? ((e % this.every) / this.every * 100) + "%" : "0";
  },
  draw(e) {
    const cv = this.cv, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const n = W < 520 ? 28 : 56, bw = W / n;
    let lows = 0, vals = new Array(n).fill(0);
    if (this.an && this.state === "running" && this.beat() && !this.audio.paused) {
      this.an.getByteFrequencyData(this.freq);
      for (let k = 0; k < n; k++) vals[k] = this.freq[Math.min(this.freq.length - 1, 1 + Math.floor(Math.pow(k / n, 1.7) * this.freq.length * .7))] / 255;
      lows = (this.freq[1] + this.freq[2] + this.freq[3]) / 765;
    } else if (this.state === "running") {
      const ph = (e * 1.5) % 1; lows = Math.max(0, 1 - ph * 3) * .6;
      for (let k = 0; k < n; k++) vals[k] = .18 + .22 * Math.abs(Math.sin(k * .55 + e * 2.2)) + lows * .4 * Math.exp(-k / 9);
    } else for (let k = 0; k < n; k++) vals[k] = .06 + .05 * Math.abs(Math.sin(k * .7));
    const hot = $("#stage").classList.contains("hot");
    for (let k = 0; k < n; k++) {
      const h = Math.max(3, vals[k] * H * .95);
      g.fillStyle = hot ? `rgba(255,45,61,${.35 + vals[k] * .5})` : `rgba(140,165,255,${.25 + vals[k] * .55})`;
      g.fillRect(k * bw + bw * .18, H - h, bw * .64, h);
    }
    if (!reduce) $("#fs-card").style.setProperty("--kick", (1 + Math.min(.05, lows * .06)).toFixed(3));
  },
  ui() {
    const go = $("#fs-go"), st = this.state;
    $("#fs-go-l").textContent = st === "running" ? "Pausar" : st === "paused" ? "Seguir" : st === "done" ? "Otra ronda" : "Empezar";
    go.classList.toggle("running", st === "running");
    $("#fs-state").textContent = {idle:"Listo", running:"Rapeando", paused:"En pausa", done:"Ronda terminada"}[st];
    const lock = st === "running" || st === "paused";
    $$("#fs-dur button,#fs-int button").forEach(b => b.disabled = lock || this.mode === "reto");
    $("#fs-beat").disabled = lock || (this.mode === "reto" && this.beats.length > 0);
    $$("#fs-mode button").forEach(b => b.disabled = lock);
  },
};
async function shareRound() {
  const used = FS.words.slice(0, Math.max(1, FS.idx + 1)), b = FS.beat(), reto = FS.mode === "reto";
  const [y, m, d] = FS.day().split("-");
  try { await document.fonts.load('400 120px Anton'); } catch (_) {}
  const W = 1080, H = 1920, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, "#0d1a66"); grad.addColorStop(.55, "#000"); grad.addColorStop(1, "#000"); g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(36,87,255,.35)"; for (let i = 0; i < 40; i++) { const h = 60 + Math.abs(Math.sin(i * .7)) * 260; g.fillRect(i * 27 + 2, H - h, 17, h); }
  const logo = new Image(); logo.src = "assets/logo.png"; try { await logo.decode(); g.drawImage(logo, 80, 90, 230, 230 * logo.naturalHeight / logo.naturalWidth); } catch (_) {}
  g.fillStyle = "#fff"; g.textBaseline = "alphabetic";
  g.font = "400 116px Anton, Impact, sans-serif"; g.fillText(reto ? "Reto del día" : "Ronda de freestyle", 80, 470);
  g.font = "700 40px Archivo, sans-serif"; g.fillStyle = "#cfd7ff"; g.fillText(`${+d} de ${MESES_L[+m - 1]} de ${y}  ·  ${FS.dur} segundos`, 80, 540);
  g.fillStyle = "#2457ff"; g.beginPath(); g.roundRect(80, 610, W - 160, 8, 4); g.fill();
  g.fillStyle = "#fff"; g.font = "700 38px Archivo, sans-serif"; g.fillText(`Mis ${used.length} ${used.length === 1 ? "palabra" : "palabras"}`, 80, 700);
  const fs = used.length > 8 ? 74 : 96; g.font = `400 ${fs}px Anton, Impact, sans-serif`;
  let yy = 700 + fs + 20; const col2 = used.length > 6;
  used.forEach((w, i) => { const x = col2 && i >= Math.ceil(used.length / 2) ? 560 : 80; const row = col2 ? i % Math.ceil(used.length / 2) : i; g.fillText(w, x, 700 + fs + 20 + row * (fs + 26), col2 ? 440 : W - 160); });
  g.font = "700 38px Archivo, sans-serif"; g.fillStyle = "#cfd7ff";
  g.fillText(b ? `Beat: ${b.name}, prod. ${b.producer}` : "Sin beat", 80, H - 420, W - 160);
  g.fillStyle = "#fff"; g.font = "400 64px Anton, Impact, sans-serif"; g.fillText(reto ? "¿Te le mides al reto?" : "Practica conmigo", 80, H - 300);
  g.font = "700 40px Archivo, sans-serif"; g.fillText((location.host + BASE + "freestyle").replace(/\/+$/, ""), 80, H - 230);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  const file = new File([blob], "cypher-de-barrio-ronda.png", {type:"image/png"});
  try {
    if (navigator.canShare && navigator.canShare({files:[file]})) { await navigator.share({files:[file], title:"Cypher de Barrio", text:reto ? "Hice el reto del día de freestyle en Cypher de Barrio" : "Mi ronda de freestyle en Cypher de Barrio"}); return; }
  } catch (x) { if (x && x.name === "AbortError") return; }
  const a = $("#fs-dl"); if (a.href.startsWith("blob:")) URL.revokeObjectURL(a.href); a.href = URL.createObjectURL(blob); a.hidden = false; a.click();
}
$("#fs-share").addEventListener("click", shareRound);
$("#fs-mode").addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if (b && !b.disabled) FS.setMode(b.dataset.v); });
(function ticks() {
  let t = "";
  for (let k = 0; k < 60; k++) { const a = k / 60 * Math.PI * 2, big = k % 5 === 0, r1 = big ? 106 : 109, r2 = 116; t += `<line class="${big ? "big" : ""}" x1="${(120 + r1 * Math.cos(a)).toFixed(1)}" y1="${(120 + r1 * Math.sin(a)).toFixed(1)}" x2="${(120 + r2 * Math.cos(a)).toFixed(1)}" y2="${(120 + r2 * Math.sin(a)).toFixed(1)}"/>`; }
  $("#fs-ticks").innerHTML = t;
})();
$("#fs-go").addEventListener("click", () => FS.state === "running" ? FS.pause() : FS.start());
$("#fs-reset").addEventListener("click", () => FS.reset());
$("#fs-mute").addEventListener("click", () => { FS.muted = !FS.muted; $("#fs-mute").setAttribute("aria-pressed", FS.muted); $("#fs-mute-l").textContent = FS.muted ? "Sin sonido" : "Sonido"; FS.applyVol(); });
function seg(id, key) {
  $(id).addEventListener("click", e => {
    const b = e.target.closest("button[data-v]"); if (!b || b.disabled) return;
    $$(id + " button").forEach(x => x.setAttribute("aria-pressed", x === b)); FS[key] = +b.dataset.v; FS.reset();
  });
}
seg("#fs-dur", "dur"); seg("#fs-int", "every");
$("#fs-beat").addEventListener("change", () => { FS.userPicked = true; FS.setBeat(); });
$("#fs-vol").addEventListener("input", e => { FS.vol = +e.target.value / 100; $("#fs-vol-o").textContent = e.target.value + "%"; FS.applyVol(); });
FS.audio.addEventListener("waiting", () => { if (FS.state === "running" && FS.clockOn) { FS.acc = FS.elapsed(); FS.clockOn = false; } });
FS.audio.addEventListener("playing", () => { if (FS.state === "running" && !FS.clockOn) { FS.t0 = performance.now(); FS.clockOn = true; } });
document.addEventListener("visibilitychange", () => { if (document.hidden && FS.state === "running") FS.pause(); });
window.addEventListener("resize", () => { if (FS.state !== "running") FS.draw(0); });
document.addEventListener("keydown", e => {
  if ($("[data-view=freestyle]").hidden || /input|select|textarea|button/i.test(e.target.tagName)) return;
  if (e.code === "Space") { e.preventDefault(); $("#fs-go").click(); }
});

/* ================= arranque ================= */
FS.paint(); FS.ui(); syncType();
if (resolveView()) { route(); loadPublic(); }
})();
