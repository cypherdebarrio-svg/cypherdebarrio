(() => {
"use strict";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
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
    sendCode: async email => ok(await sb.auth.signInWithOtp({email, options:{emailRedirectTo: location.origin + location.pathname}})),
    verifyCode: async (email, token) => ok(await sb.auth.verifyOtp({email, token, type:"email"})),
    signOut: async () => { await sb.auth.signOut(); },
    isAdmin: async () => ok(await sb.rpc("is_admin")) === true,
  };
})();
const img = p => !p ? "" : /^https:\/\//i.test(p) ? p : /^assets\/[\w./-]+$/.test(p) ? p : api ? api.publicUrl(p) : "";

const S = {items:[], loaded:false, loadErr:false, scTab:null, admin:false, email:"", subs:[], allItems:[], beats:[], adminBeats:[], subFilter:"recibido", pubFilter:"todo", editing:null, edImgs:[], fromSub:null};

/* ================= rutas ================= */
const VIEWS = ["inicio","cyphers","escena","post","freestyle","enviar","comparte","panel","privacidad"];
function route() {
  const h = (location.hash || "#inicio").slice(1);
  let view = h, postId = null;
  if (h.startsWith("post-")) { view = "post"; postId = h.slice(5); }
  if (!VIEWS.includes(view)) view = "inicio";
  if (view !== "freestyle" && FS.state === "running") FS.pause();
  $$("[data-view]").forEach(s => s.hidden = s.dataset.view !== view);
  const navKey = view === "post" || view === "comparte" ? "escena" : view;
  $$("[data-nav]").forEach(a => a.dataset.nav === navKey ? a.setAttribute("aria-current","page") : a.removeAttribute("aria-current"));
  const noSticky = ["enviar","panel","comparte","freestyle","privacidad"].includes(view);
  $("#sticky").hidden = noSticky; document.body.classList.toggle("has-sticky", !noSticky);
  if (view === "post") renderPost(postId);
  if (view === "panel") enterPanel();
  if (view === "freestyle") FS.loadBeats();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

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
  return href ? `<a class="card" href="${esc(href)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="card">${inner}</div>`;
}
function postTitle(it) { return it.type === "lanzamiento" && it.artist ? `${it.artist}: ${it.title || ""}` : it.title || ""; }
function postCard(it) {
  let ph;
  if (it.type === "agenda" && !it.image) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(it.date || ""); ph = `<div class="date-tile"><b>${m ? +m[3] : "?"}</b><span>${m ? MESES[+m[2]-1] + " " + m[1] : ""}${it.city ? ", " + esc(it.city) : ""}</span></div>`; }
  else ph = thumb(it, it.title || TYPE1[it.type]);
  const meta = [];
  if (it.date) meta.push(fdate(it.date));
  if (it.type === "noticia" && it.author) meta.push("Por " + it.author);
  if ((it.type === "galeria" || it.type === "agenda") && it.city) meta.push(it.city);
  return `<a class="card" href="#post-${esc(it.id)}">${ph}<span class="type" style="margin-top:12px">${esc(TYPE1[it.type] || "")}</span><h3 style="margin-top:4px">${esc(postTitle(it))}</h3><div class="meta">${meta.map(m => `<span>${esc(m)}</span>`).join("")}</div></a>`;
}
function loadingMsg(el, list, emptyText) {
  if (!S.loaded && !S.loadErr) { el.hidden = false; el.textContent = "Cargando…"; }
  else if (S.loadErr) { el.hidden = false; el.innerHTML = `No pudimos cargar los cyphers. Míralos en <a class="link" href="https://www.youtube.com/@cypherdebarrio">YouTube</a>.`; }
  else if (!list.length) { el.hidden = false; el.textContent = emptyText; }
  else el.hidden = true;
}
function renderHome() {
  const cy = cyphers(), feat = cy.find(i => i.featured) || cy[0], F = $("#featured");
  if (feat) {
    const href = safeUrl(feat.url), src = img(feat.image), name = feat.artist || feat.title || "Cypher";
    F.innerHTML = `<a class="feat" ${href ? `href="${esc(href)}" target="_blank" rel="noopener"` : ""}><div class="ph">${src ? `<img src="${esc(src)}" alt="${esc(name)}">` : ""}<span class="play"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="#2457ff"/><path d="M8 6l6 4-6 4z" fill="#fff"/></svg>Ver cypher</span></div><div class="cap"><div><span class="chip">Destacado</span><h2>${esc(name)}</h2></div><span class="muted">${esc([feat.city, fdate(feat.date)].filter(Boolean).join(", "))}</span></div></a>`;
    F.hidden = false;
  } else F.hidden = S.loaded;
  const rest = cy.filter(i => i !== feat).slice(0, 4);
  $("#home-cyphers").innerHTML = rest.map(cypherCard).join("");
  loadingMsg($("#home-cyphers-msg"), rest.length || feat ? [1] : [], "");
  $("#home-cyphers-band").hidden = S.loaded && !rest.length;
  const ps = posts().slice(0, 4);
  $("#home-posts").innerHTML = ps.map(postCard).join("");
  $("#home-posts-band").hidden = !ps.length;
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
  const it = S.items.find(i => i.id === id) || (S.admin ? S.allItems.find(i => i.id === id) : null);
  if (!it) { A.innerHTML = S.loaded ? `<h1>No encontramos esta publicación</h1><p style="margin-top:14px"><a class="link" href="#escena">Ver La escena</a></p>` : `<p class="muted">Cargando…</p>`; return; }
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
  const body = String(it.body || "").split(/\n\s*\n/).filter(s => s.trim()).map(p => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  const link = safeUrl(it.url);
  const photos = it.type === "galeria" ? `<div class="photos">${(it.photos || []).map(img).filter(Boolean).map((s, i) => `<a href="${esc(s)}" target="_blank" rel="noopener"><img src="${esc(s)}" alt="Foto ${i+1}" loading="lazy"></a>`).join("")}</div>` : "";
  A.innerHTML = `<span class="type">${esc(TYPE1[it.type] || "")}${it.status !== "published" ? " (borrador)" : ""}</span><h1 style="font-size:clamp(36px,5vw,56px);margin-top:6px">${esc(postTitle(it))}</h1><div class="meta">${meta.join("")}</div>${hero ? `<img class="hero-img" src="${esc(hero)}" alt="">` : ""}<div class="body">${body}</div>${link ? `<p><a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">${it.type === "agenda" ? "Más información" : it.type === "lanzamiento" ? "Escuchar" : "Ver publicación"}</a></p>` : ""}${photos}`;
}
function renderPublic() { renderHome(); renderCyphers(); renderEscena(); if (location.hash.startsWith("#post-")) renderPost(location.hash.slice(6)); }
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
  if (ev === "SIGNED_IN" && cameFromLink) { history.replaceState(null, "", location.pathname + "#panel"); panelChecked = true; applySession(s); route(); }
});
if (linkError) { history.replaceState(null, "", location.pathname + "#panel"); setTimeout(() => { $("#login").hidden = false; const e = $("#l-err"); e.textContent = "El enlace venció o ya se usó. Pide uno nuevo."; e.hidden = false; }, 300); }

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
    <div class="side"><button class="btn small" type="button" data-ed="${esc(i.id)}">Editar</button>${i.type !== "cypher" ? `<a class="btn small" href="#post-${esc(i.id)}">Ver</a>` : ""}<button class="btn small" type="button" data-del="${esc(i.id)}">Borrar</button></div></div>`;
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
  if (t === "galeria") { d.photos = [...S.edImgs]; d.image = null; } else { d.image = S.edImgs[0] || null; d.photos = []; }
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
  $("#beat-rows").innerHTML = S.adminBeats.length ? S.adminBeats.map(b => `<div class="row"><div><span class="st ${b.active ? "publicado" : "borrador"}">${b.active ? "Visible en el entrenador" : "Oculta"}</span><h3 style="margin-top:6px">${esc(b.name)}</h3><div class="muted" style="font-size:15px">Prod. ${esc(b.producer)}${b.bpm ? `, ${esc(b.bpm)} BPM` : ""}</div><audio controls preload="none" src="${esc(img(b.file_path))}" style="margin-top:10px"></audio></div>
    <div class="side"><button class="btn small" type="button" data-bt="${esc(b.id)}">${b.active ? "Ocultar" : "Mostrar"}</button><button class="btn small" type="button" data-bdel="${esc(b.id)}">Borrar</button></div></div>`).join("")
    : `<div class="empty"><p>Todavía no hay instrumentales. Mientras tanto, el entrenador funciona con palabras y cronómetro.</p></div>`;
}
$("#bt").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#b-err"), ok = $("#b-okmsg"), f = $("#b-file").files[0]; err.hidden = ok.hidden = true;
  const bpm = $("#b-bpm").value ? +$("#b-bpm").value : null;
  if (!val("b-name") || !val("b-prod") || !f) { err.textContent = "Falta el nombre, el productor o el archivo."; err.hidden = false; return; }
  if (!$("#b-ok").checked) { err.textContent = "Confirma que tienes permiso del productor."; err.hidden = false; return; }
  if (f.size > 25 * 1024 * 1024) { err.textContent = "El archivo pesa más de 25 MB."; err.hidden = false; return; }
  if (bpm !== null && (bpm < 40 || bpm > 220)) { err.textContent = "El BPM debe estar entre 40 y 220."; err.hidden = false; return; }
  $("#b-btn").disabled = true; $("#b-btn").textContent = "Subiendo…";
  try {
    const path = await api.upload(f, "beats");
    await api.addBeat({name:val("b-name"), producer:val("b-prod"), bpm, file_path:path, active:true});
    $("#bt").reset(); ok.textContent = "Listo. La pista ya aparece en Practica freestyle."; ok.hidden = false;
    S.adminBeats = await api.listAllBeats(); renderBeatRows(); FS.loaded = false;
  } catch (x) { err.textContent = "No se pudo subir la pista. Revisa que sea MP3 o M4A."; err.hidden = false; }
  $("#b-btn").disabled = false; $("#b-btn").textContent = "Subir instrumental";
});
$("#beat-rows").addEventListener("click", async e => {
  const t = e.target.closest("[data-bt]"), d = e.target.closest("[data-bdel]");
  const id = (t && t.dataset.bt) || (d && d.dataset.bdel); const b = S.adminBeats.find(x => x.id === id); if (!b) return;
  try {
    if (t) { await api.updateBeat(b.id, {active:!b.active}); b.active = !b.active; }
    if (d) {
      if (d.dataset.confirm !== "1") { d.dataset.confirm = "1"; d.textContent = "Toca otra vez para borrar"; return; }
      await api.deleteBeat(b); S.adminBeats = S.adminBeats.filter(x => x !== b);
    }
    renderBeatRows(); FS.loaded = false;
  } catch (x) { pErr("No se pudo cambiar la pista."); }
});

/* ================= Practica freestyle ================= */
const FS = {
  state:"idle", dur:60, every:10, words:[], idx:-1, acc:0, t0:0, clockOn:false, raf:0, beats:[], loaded:false, ctx:null, gain:null, vol:.8,
  audio: $("#fs-audio"),
  async loadBeats() {
    if (this.loaded || !api) { if (!api) this.renderBeats(); return; }
    this.loaded = true;
    try { this.beats = await api.listBeats() || []; } catch (_) { this.beats = []; this.loaded = false; }
    this.renderBeats();
  },
  renderBeats() {
    const sel = $("#fs-beat"), cur = sel.value;
    sel.innerHTML = `<option value="">Sin beat, solo palabras</option>` + this.beats.map(b => `<option value="${esc(b.id)}">${esc(b.name)}, prod. ${esc(b.producer)}${b.bpm ? ` (${esc(b.bpm)} BPM)` : ""}</option>`).join("");
    if (this.beats.some(b => b.id === cur)) sel.value = cur;
    else if (this.beats.length && !this.userPicked) sel.value = this.beats[0].id;
    $("#fs-beatnote").hidden = !!this.beats.length;
    this.setBeat();
  },
  beat() { return this.beats.find(b => b.id === $("#fs-beat").value) || null; },
  setBeat() {
    const b = this.beat();
    $("#fs-beatnow").textContent = b ? `${b.name}, prod. ${b.producer}` : "Sin beat";
    const src = b ? img(b.file_path) : "";
    if (this.audio.getAttribute("src") !== src) { if (src) { this.audio.src = src; this.audio.load(); } else { this.audio.removeAttribute("src"); this.audio.load(); } }
  },
  ensureGain() {
    if (this.ctx || !window.AudioContext && !window.webkitAudioContext) return;
    try {
      const C = window.AudioContext || window.webkitAudioContext; this.ctx = new C();
      const srcNode = this.ctx.createMediaElementSource(this.audio); this.gain = this.ctx.createGain();
      srcNode.connect(this.gain).connect(this.ctx.destination); this.gain.gain.value = this.vol;
    } catch (_) { this.ctx = null; this.gain = null; }
  },
  applyVol() { if (this.gain) this.gain.gain.value = this.vol; else this.audio.volume = this.vol; },
  shuffle() {
    const bank = [...new Set((window.CDB_WORDS || []).map(w => String(w).trim()).filter(Boolean))];
    for (let i = bank.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bank[i], bank[j]] = [bank[j], bank[i]]; }
    this.words = bank.slice(0, Math.ceil(this.dur / this.every) + 1);
  },
  elapsed() { return this.acc + (this.clockOn ? (performance.now() - this.t0) / 1000 : 0); },
  async start() {
    $("#fs-err").hidden = true;
    if (this.state === "idle" || this.state === "done") { this.shuffle(); this.acc = 0; this.idx = -1; this.audio.currentTime = 0; $("#stage").classList.remove("done"); }
    const b = this.beat();
    if (b) {
      this.ensureGain(); this.applyVol();
      try { if (this.ctx && this.ctx.state === "suspended") await this.ctx.resume(); await this.audio.play(); }
      catch (x) { $("#fs-err").textContent = "No se pudo reproducir el beat. Revisa tu conexión o elige Sin beat."; $("#fs-err").hidden = false; return; }
    }
    this.state = "running"; this.t0 = performance.now(); this.clockOn = true;
    this.ui(); this.loop();
  },
  pause() {
    if (this.state !== "running") return;
    this.acc = this.elapsed(); this.clockOn = false; this.audio.pause(); this.state = "paused";
    cancelAnimationFrame(this.raf); this.ui(); this.paint();
  },
  reset() {
    cancelAnimationFrame(this.raf); this.audio.pause(); try { this.audio.currentTime = 0; } catch (_) {}
    this.state = "idle"; this.acc = 0; this.clockOn = false; this.idx = -1; $("#stage").classList.remove("done");
    $("#fs-word").textContent = "Pulsa Empezar"; $("#fs-word").classList.add("idle"); this.ui(); this.paint();
  },
  finish() {
    cancelAnimationFrame(this.raf); this.acc = this.dur; this.clockOn = false; this.audio.pause(); this.state = "done";
    $("#fs-word").textContent = "¡Tiempo!"; $("#fs-word").classList.remove("idle"); $("#stage").classList.add("done"); this.ui(); this.paint();
  },
  loop() {
    const e = this.elapsed();
    if (e >= this.dur) { this.finish(); return; }
    const i = Math.min(Math.floor(e / this.every), this.words.length - 1);
    if (i !== this.idx) { this.idx = i; const w = $("#fs-word"); w.textContent = this.words[i] || ""; w.classList.remove("idle"); }
    this.paint();
    this.raf = requestAnimationFrame(() => this.loop());
  },
  paint() {
    const e = this.state === "idle" ? 0 : Math.min(this.elapsed(), this.dur), left = Math.max(0, Math.ceil(this.dur - e - 1e-6));
    $("#fs-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    $("#fs-prog").style.width = (e / this.dur * 100) + "%";
    $("#fs-wbar").style.width = this.state === "idle" || this.state === "done" ? "0" : ((e % this.every) / this.every * 100) + "%";
  },
  ui() {
    const go = $("#fs-go"), st = this.state;
    go.textContent = st === "running" ? "Pausar" : st === "paused" ? "Seguir" : st === "done" ? "Otra ronda" : "Empezar";
    go.classList.toggle("pause", st === "running");
    $("#fs-state").textContent = {idle:"Listo para arrancar", running:"Rapeando", paused:"En pausa", done:"Ronda terminada"}[st];
    const lock = st === "running" || st === "paused";
    $$("#fs-dur button,#fs-int button").forEach(b => b.disabled = lock);
    $("#fs-beat").disabled = lock;
  },
};
$("#fs-go").addEventListener("click", () => FS.state === "running" ? FS.pause() : FS.start());
$("#fs-reset").addEventListener("click", () => FS.reset());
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
document.addEventListener("keydown", e => {
  if ($("[data-view=freestyle]").hidden || /input|select|textarea/i.test(e.target.tagName)) return;
  if (e.code === "Space") { e.preventDefault(); $("#fs-go").click(); }
});

/* ================= arranque ================= */
FS.paint(); FS.ui(); syncType();
route();
loadPublic();
})();
