import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/* ================= CONFIG ================= */
const cfg = window.SUPABASE_CONFIG || {};
const configured = Boolean(cfg.url && cfg.anonKey && !String(cfg.url).includes("TU-PROYECTO"));
const sb = configured ? createClient(cfg.url, cfg.anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false
  }
}) : null;

/* ================= CATÁLOGO INICIAL ================= */
const CATS = ["Venenos", "Insecticidas", "Productos químicos", "Trampas", "Tubos para insectocaptores", "Equipos"];
const SEED = [
  { id: "ven-broditop-gel", name: "Broditop Gel", category: "Venenos", stock: 15, unit: "unidades", min: 0 },
  { id: "ven-bloque-parafrina", name: "Bloque Parafrina", category: "Venenos", stock: 15, unit: "unidades", min: 0 },
  { id: "ven-roefin", name: "Roefin", category: "Venenos", stock: 15, unit: "kg", min: 5 },
  { id: "ven-harmonix-pasta", name: "Harmonix Pasta", category: "Venenos", stock: 15, unit: "kg", min: 0 },
  { id: "ins-ecorex-one", name: "Ecorex Gel One", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "ins-advion", name: "Advion Gel", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "ins-magnum", name: "Magnum Gel", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "qui-larvigen", name: "Larvigen", category: "Productos químicos", stock: 15, unit: "unidades", min: 0 },
  { id: "tra-trapper-max", name: "Trapper Max", category: "Trampas", stock: 15, unit: "unidades", min: 0 },
  { id: "tra-monitoreo", name: "Trampas Monitoreo", category: "Trampas", stock: 15, unit: "unidades", min: 0 },
  { id: "tra-mosqueros-con", name: "Mosqueros con atrayente", category: "Trampas", stock: 15, unit: "unidades", min: 0 },
  { id: "tra-mosqueros-sin", name: "Mosqueros sin atrayente", category: "Trampas", stock: 15, unit: "unidades", min: 0 }
];

/* ================= ESTADO ================= */
let session = null;
let profile = null;
let admin = false;
let products = [];
let movements = [];
let workers = [];
let cart = [];
let requests = [];
let openCat = "";
let currentTab = "material";
let excelStock = loadLS("almacen_excel_stock", null);
let channel = null;

/* ================= UTILIDADES ================= */
const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString("es-ES", { maximumFractionDigits: 3 });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&", "<": "<", ">": ">", '"': """, "'": "'" }[c]));
function loadLS(k, f) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } }
function saveLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cuota llena */ } }
function dayKey(iso) { const d = new Date(iso); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); }
const pending = () => movements.filter(m => !m.synced_excel);
const unread = () => movements.filter(m => !m.admin_seen).length;

/* ================= TOAST / NOTIFICACIONES PERSONALIZADAS ================= */
function showToast(message, type = "info", duration = 4000) {
  const container = $("toastContainer") || (() => {
    const div = document.createElement("div");
    div.id = "toastContainer";
    div.style.cssText = "position:fixed;top:80px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:360px;pointer-events:none";
    document.body.appendChild(div);
    return div;
  })();
  const toast = document.createElement("div");
  toast.style.cssText = `
    pointer-events:auto;
    padding:14px 16px;
    border-radius:12px;
    font-size:14px;
    font-weight:500;
    box-shadow:0 10px 30px #1e293b33;
    animation:slideIn .3s ease-out;
    background:${type === "error" ? "#fef2f2" : type === "success" ? "#dcfce7" : "#dbeafe"};
    color:${type === "error" ? "#b91c1c" : type === "success" ? "#166534" : "#1e3a8a"};
    border:1px solid ${type === "error" ? "#fecaca" : type === "success" ? "#86efac" : "#93c5fd"};
  `;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = "slideOut .3s ease-in forwards";
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// Inject keyframes for toast animation
const style = document.createElement("style");
style.textContent = `
  @keyframes slideIn { from { opacity:0; transform:translateX(100%); } to { opacity:1; transform:translateX(0); } }
  @keyframes slideOut { from { opacity:1; transform:translateX(0); } to { opacity:0; transform:translateX(100%); } }
`;
document.head.appendChild(style);

function showConfirm(message) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:#1e293b88;backdrop-filter:blur(3px);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px";
    const dialog = document.createElement("div");
    dialog.style.cssText = `
      background:#fff;border-radius:16px;padding:24px;max-width:400px;width:100%;
      box-shadow:0 20px 50px #1e293b44;
      animation:scaleIn .2s ease-out;
    `;
    dialog.innerHTML = `
      <p style="margin:0 0 20px;font-size:15px;color:#1e293b;line-height:1.5">${message}</p>
      <div style="display:flex;gap:12px;justify-content:flex-end">
        <button id="confirmCancel" style="padding:10px 20px;border-radius:10px;border:1px solid #d1d5db;background:#fff;color:#374151;font-weight:600;cursor:pointer">Cancelar</button>
        <button id="confirmOk" style="padding:10px 20px;border-radius:10px;border:0;background:#dc2626;color:#fff;font-weight:600;cursor:pointer">Eliminar</button>
      </div>
    `;
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    
    const cleanup = (result) => {
      overlay.style.animation = "fadeOut .2s ease-in forwards";
      setTimeout(() => overlay.remove(), 200);
      resolve(result);
    };
    
    dialog.querySelector("#confirmOk").onclick = () => cleanup(true);
    dialog.querySelector("#confirmCancel").onclick = () => cleanup(false);
    overlay.onclick = (e) => { if (e.target === overlay) cleanup(false); };
  });
}

// Add confirm dialog animation
const confirmStyle = document.createElement("style");
confirmStyle.textContent = `
  @keyframes scaleIn { from { opacity:0; transform:scale(0.95); } to { opacity:1; transform:scale(1); } }
  @keyframes fadeOut { from { opacity:1; } to { opacity:0; } }
`;
document.head.appendChild(confirmStyle);

function showOffline(msg) {
  const b = $("offlineBanner");
  if (!msg) { b.classList.add("hidden"); b.textContent = ""; return; }
  b.textContent = msg;
  b.classList.remove("hidden");
}

/* ================= AUTENTICACIÓN ================= */
function showLogin(err) {
  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
  const box = $("loginError");
  if (err) { box.textContent = err; box.classList.remove("hidden"); } else box.classList.add("hidden");
}

async function enterApp(s) {
  session = s;
  // Ensure client has the session
  await sb.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
  const { data: p, error } = await sb.from("profiles").select("*").eq("id", s.user.id).single();
  if (error || !p) {
    /* Sesión inválida (usuario eliminado o sin perfil): la cerramos para no bloquear el login */
    session = null;
    await sb.auth.signOut().catch(() => {});
    showLogin("No se ha podido cargar tu perfil. Contacta con el encargado.");
    return;
  }
  profile = p;
  admin = profile.role === "encargado";

  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("userPill").textContent = `${profile.full_name || s.user.email} · ${admin ? "Encargado" : "Trabajador"}`;

  await refreshData();
  ensureSeed();
  startRealtime();
  render();
  showOffline("");
}

async function refreshData() {
  try {
    const [pr, mv, rq] = await Promise.all([
      sb.from("products").select("*").order("category").order("name"),
      sb.from("movements").select("*").order("created_at", { ascending: false }).limit(500),
      sb.from("requests").select("*").order("created_at", { ascending: false }).limit(200)
    ]);
    if (pr.error) throw pr.error;
    if (mv.error) throw mv.error;
    if (rq.error) throw rq.error;
    products = pr.data || [];
    movements = mv.data || [];
    requests = rq.data || [];
    saveLS("almacen_products_cache", products);
    saveLS("almacen_movements_cache", movements);
    if (admin) await loadWorkers();
    showOffline("");
  } catch (e) {
    products = loadLS("almacen_products_cache", products);
    movements = loadLS("almacen_movements_cache", movements);
    showOffline("Sin conexión con el servidor. Se muestran los últimos datos guardados en este dispositivo.");
  }
  if (!excelStock) excelStock = Object.fromEntries(products.map(p => [p.id, Number(p.stock)]));
}

async function loadWorkers() {
  try {
    const res = await fetch(`${cfg.url}/functions/v1/admin-users`, {
      headers: { Authorization: `Bearer ${session.access_token}` }
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error || "Error al listar trabajadores");
    workers = body;
  } catch (e) {
    workers = [];
    console.warn(e.message);
  }
}

/* Si la base está vacía, se puebla con el catálogo inicial */
async function ensureSeed() {
  if (products.length) return;
  try {
    const { error } = await sb.from("products").upsert(SEED.map(s => ({ ...s })), { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
    await refreshData();
  } catch (e) {
    console.warn("No se pudo sembrar el catálogo:", e.message);
  }
}

/* ================= TIEMPO REAL ================= */
function startRealtime() {
  if (channel) return;
  channel = sb.channel("almacen-db")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "movements" }, ({ new: row }) => {
      if (!movements.some(m => m.id === row.id)) {
        movements.unshift(row);
        if (admin) render();
      }
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "products" }, ({ new: row }) => {
      const i = products.findIndex(p => p.id === row.id);
      if (i >= 0) products[i] = { ...products[i], ...row };
      render();
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "products" }, ({ old: row }) => {
      products = products.filter(p => p.id !== row.id);
      render();
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "requests" }, ({ new: row }) => {
      if (!requests.some(r => r.id === row.id)) {
        requests.unshift(row);
        if (admin) {
          showToast(`Nueva solicitud: ${row.product_name} (${row.quantity} ${row.unit})`, "info", 6000);
          render();
        }
      }
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "requests" }, ({ new: row }) => {
      const i = requests.findIndex(r => r.id === row.id);
      if (i >= 0) requests[i] = { ...requests[i], ...row };
      if (currentTab === "requests") renderRequests();
    })
    .subscribe();
}

/* ================= RENDER ================= */
function render() {
  saveLS("almacen_products_cache", products);
  saveLS("almacen_movements_cache", movements);

  $("statProducts").textContent = products.length;
  $("statUnits").textContent = fmt(products.reduce((a, p) => a + Number(p.stock), 0));
  $("statMovements").textContent = movements.length;
  $("statPending").textContent = pending().length;

  const u = unread();
  $("bellBtn").classList.toggle("hidden", !admin);
  $("bellCount").textContent = u;
  $("bellCount").classList.toggle("hidden", u === 0);

  $("statUnits").parentElement.classList.toggle("hidden", !admin);
  $("statPending").parentElement.classList.toggle("hidden", !admin);
  $("notificationsTab").classList.toggle("hidden", !admin);
  $("inventoryTab").classList.toggle("hidden", !admin);
  $("workersTab").classList.toggle("hidden", !admin);
  if (admin) renderNotifications();
  $("subtitle").textContent = admin
    ? "Panel del encargado: registra movimientos, consulta el historial y controla el Excel."
    : "Selecciona material y prepara tu retirada. Solo se muestran las existencias de equipos.";

  /* Solicitudes subtitle */
  $("requestsSubtitle").textContent = admin
    ? "Solicitudes pendientes de los trabajadores. Puedes marcarlas como completadas al reponer stock."
    : "Solicita material que no tiene stock. El encargado recibirá una notificación.";

  /* Categorías */
  $("categories").innerHTML = CATS.map(c => {
    const arr = products.filter(p => p.category === c);
    const opened = openCat === c;
    return `<div class="category-menu ${opened ? "open" : ""}"><button class="category-toggle" data-cat="${esc(c)}"><strong>${esc(c)}</strong><span>${arr.length} productos　${opened ? "▴" : "▾"}</span></button>${opened ? `<div class="category-items">${arr.map(p => `
      <div class="product-card">
        <div class="product-info">
          <strong>${esc(p.name)}</strong>
          <small>${admin || c === "Equipos" ? `${fmt(p.stock)} ${esc(p.unit)} disponibles` : "Seleccionar material"}</small>
        </div>
        ${(admin || c === "Equipos") ? (p.stock > 0 ? `
        <div class="qty-control" data-id="${esc(p.id)}">
          <button class="qty-btn minus" ${p.stock <= 0 ? "disabled" : ""}>−</button>
          <span class="qty-value">${cart.find(x => x.id === p.id)?.quantity || 0}</span>
          <button class="qty-btn plus" ${p.stock <= 0 ? "disabled" : ""}>+</button>
        </div>
        ` : `
        <button class="request-btn" data-id="${esc(p.id)}" data-name="${esc(p.name)}" data-unit="${esc(p.unit)}">Solicitar</button>
        `)} : ""}
      </div>
    `).join("") || '<div class="empty">Sin productos en esta categoría.</div>'}</div>` : ""}</div>`;
  }).join("");
  document.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => { openCat = openCat === b.dataset.cat ? "" : b.dataset.cat; render(); });
  document.querySelectorAll(".qty-btn").forEach(b => b.onclick = () => changeQty(b.dataset.id, b.classList.contains("plus") ? 1 : -1));
  document.querySelectorAll(".request-btn").forEach(b => b.onclick = () => createRequest(b.dataset.id, b.dataset.name, b.dataset.unit));

  /* Carrito lateral */
  renderCart();
}

  /* Historial agrupado por día */
  const groups = new Map();
  for (const m of movements) {
    const k = dayKey(m.created_at);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  $("historyRows").innerHTML = groups.size
    ? [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, items]) => {
        const [y, mo, da] = key.split("-").map(Number);
        const label = new Date(y, mo - 1, da).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
        return `<tr><td colspan="6" style="padding:0;border:0"><div class="day-group"><div class="day-heading">Movimientos del ${label}</div><table><thead><tr><th>Hora</th><th>Persona</th><th>Producto</th><th>Tipo</th><th>Cantidad</th><th>Estado Excel</th></tr></thead><tbody>${items.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).map(m => `<tr><td>${new Date(m.created_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</td><td>${esc(m.person)}</td><td>${esc(m.product_name)}</td><td>${m.type === "salida" ? "Salida" : "Entrada"}</td><td>${fmt(m.quantity)} ${esc(m.unit)}</td><td><span class="pill">${m.synced_excel ? "Actualizado" : "Pendiente"}</span></td></tr>`).join("")}</tbody></table></div></td></tr>`;
      }).join("")
    : '<tr><td colspan="6">Todavía no hay movimientos.</td></tr>';

  /* Inventario */
  $("inventoryRows").innerHTML = products.map(p =>
    `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td><strong>${fmt(p.stock)}</strong></td><td>${fmt(excelStock?.[p.id] ?? p.stock)}</td><td>${esc(p.unit)}</td></tr>`).join("");

  /* Trabajadores */
  $("workerRows").innerHTML = workers.length
    ? workers.map(w => `<tr><td><strong>${esc(w.full_name)}</strong></td><td>${esc(w.email)}</td><td><span class="pill ${w.role === "encargado" ? "blue" : ""}">${w.role === "encargado" ? "Encargado" : "Trabajador"}</span></td><td>${w.created_at ? new Date(w.created_at).toLocaleDateString("es-ES") : "—"}</td><td>${w.id === session?.user?.id ? '<span class="muted">Tú</span>' : `<button class="danger" data-deluser="${esc(w.id)}" data-username="${esc(w.full_name)}">Eliminar</button>`}</td></tr>`).join("")
    : '<tr><td colspan="5">No se han podido cargar los trabajadores.</td></tr>';
  document.querySelectorAll("[data-deluser]").forEach(b => b.onclick = () => deleteWorker(b.dataset.deluser, b.dataset.username));

  /* Solicitudes */
  renderRequests();
}

function changeQty(productId, delta) {
  const product = products.find(p => p.id === productId);
  if (!product) return;
  const existing = cart.find(x => x.id === productId);
  const currentQty = existing?.quantity || 0;
  const newQty = currentQty + delta;
  if (newQty <= 0) {
    if (existing) cart = cart.filter(x => x.id !== productId);
  } else if (newQty > product.stock) {
    showToast(`No hay existencias suficientes (disponibles: ${fmt(product.stock)} ${product.unit})`, "error");
    return;
  } else {
    if (existing) existing.quantity = newQty;
    else cart.push({ id: productId, name: product.name, quantity: newQty, unit: product.unit, type: "salida", person: profile?.full_name || "", note: "" });
  }
  renderCart();
}

function renderCart() {
  const cartList = $("cartList");
  const cartEmpty = $("cartEmpty");
  const cartFooter = $("cartFooter");
  if (!cart.length) {
    cartEmpty.classList.remove("hidden");
    cartList.classList.add("hidden");
    cartFooter.classList.add("hidden");
    return;
  }
  cartEmpty.classList.add("hidden");
  cartList.classList.remove("hidden");
  cartFooter.classList.remove("hidden");
  cartList.innerHTML = cart.map((x, i) => `
    <div class="cart-item">
      <div class="cart-item-info">
        <strong>${esc(x.name)}</strong>
        <small>${fmt(x.quantity)} ${esc(x.unit)}</small>
      </div>
      <div class="cart-item-qty">
        <button class="qty-btn minus" data-idx="${i}">−</button>
        <span>${fmt(x.quantity)}</span>
        <button class="qty-btn plus" data-idx="${i}">+</button>
      </div>
    </div>
  `).join("");
  cartList.querySelectorAll(".qty-btn").forEach(b => b.onclick = () => {
    const idx = Number(b.dataset.idx);
    const item = cart[idx];
    const product = products.find(p => p.id === item.id);
    if (!product) return;
    if (b.classList.contains("plus")) {
      if (item.quantity >= product.stock) return showToast("No hay más existencias", "error");
      item.quantity++;
    } else {
      item.quantity--;
      if (item.quantity <= 0) cart.splice(idx, 1);
    }
    renderCart();
  });
}

$("reviewBtn").onclick = async () => {
  if (!cart.length) return;
  const person = profile?.full_name || "";
  const note = $("note").value.trim();
  $("reviewBtn").disabled = true;
  try {
    const sentLines = cart.map(x => `<div class="summaryline"><span>${esc(x.name)}</span><strong>${fmt(x.quantity)} ${esc(x.unit)}</strong></div>`).join("");
    for (const x of cart) {
      const { data, error } = await sb.rpc("register_movement", {
        p_product_id: x.id,
        p_quantity: x.quantity,
        p_type: "salida",
        p_person: person,
        p_note: note
      });
      if (error) throw new Error(error.message);
      if (data && !movements.some(m => m.id === data.id)) movements.unshift(data);
      const p = products.find(p => p.id === x.id);
      if (p) p.stock = Number((p.stock - x.quantity).toFixed(4));
    }
    cart = [];
    $("note").value = "";
    render();
    $("confirmLines").innerHTML = sentLines;
    $("confirmDialog").showModal();
  } catch (e) {
    showToast("No se pudo enviar: " + e.message, "error");
  } finally {
    $("reviewBtn").disabled = false;
  }
};

function renderRequests() {
  const list = $("requestsList");
  if (!list) return;
  const userRequests = requests.filter(r => r.user_id === session?.user?.id);
  const allRequests = admin ? requests : userRequests;
  const pendingRequests = allRequests.filter(r => r.status === "pendiente");
  const completedRequests = allRequests.filter(r => r.status === "completada");
  
  let html = "";
  if (admin) {
    if (pendingRequests.length) {
      html += `<h3 style="margin:16px 0 8px;color:#1e3a8a">Pendientes (${pendingRequests.length})</h3>`;
      html += pendingRequests.map(r => `
        <div class="request-item pending">
          <div class="request-info">
            <strong>${esc(r.product_name)}</strong>
            <small>${esc(r.user_name)} · ${fmt(r.quantity)} ${esc(r.unit)} · ${new Date(r.created_at).toLocaleString("es-ES")}</small>
            ${r.note ? `<div class="request-note">${esc(r.note)}</div>` : ""}
          </div>
          <button class="complete-btn" data-id="${r.id}">Marcar completada</button>
        </div>
      `).join("");
    }
    if (completedRequests.length) {
      html += `<h3 style="margin:16px 0 8px;color:#166534">Completadas (${completedRequests.length})</h3>`;
      html += completedRequests.map(r => `
        <div class="request-item completed">
          <div class="request-info">
            <strong>${esc(r.product_name)}</strong>
            <small>${esc(r.user_name)} · ${fmt(r.quantity)} ${esc(r.unit)} · ${new Date(r.created_at).toLocaleString("es-ES")}</small>
          </div>
          <span class="pill green">Completada</span>
        </div>
      `).join("");
    }
  } else {
    if (allRequests.length) {
      html = allRequests.map(r => `
        <div class="request-item ${r.status}">
          <div class="request-info">
            <strong>${esc(r.product_name)}</strong>
            <small>${fmt(r.quantity)} ${esc(r.unit)} · ${new Date(r.created_at).toLocaleString("es-ES")}</small>
            <span class="pill ${r.status === "pendiente" ? "blue" : "green"}">${r.status === "pendiente" ? "Pendiente" : "Completada"}</span>
          </div>
        </div>
      `).join("");
    }
  }
  
  if (!html) {
    html = '<div class="empty">No hay solicitudes.</div>';
  }
  list.innerHTML = html;
  
  list.querySelectorAll(".complete-btn").forEach(b => b.onclick = async () => {
    const reqId = b.dataset.id;
    const req = requests.find(r => r.id === reqId);
    if (!req) return;
    try {
      const { error } = await sb.from("requests").update({ status: "completada" }).eq("id", reqId);
      if (error) throw error;
      req.status = "completada";
      showToast("Solicitud marcada como completada", "success");
      renderRequests();
    } catch (e) {
      showToast("Error: " + e.message, "error");
    }
  });
}

async function createRequest(productId, productName, unit) {
  const confirmed = await showConfirm(`¿Solicitar ${productName}? El encargado recibirá la notificación.`);
  if (!confirmed) return;
  try {
    const { error } = await sb.from("requests").insert({
      product_id: productId,
      product_name: productName,
      unit,
      quantity: 1,
      user_id: session.user.id,
      user_name: profile.full_name,
      status: "pendiente"
    });
    if (error) throw error;
    showToast("Solicitud enviada al encargado", "success");
  } catch (e) {
    showToast("Error al enviar solicitud: " + e.message, "error");
  }
}

function showTab(t) {
  currentTab = t;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  ["material", "history", "inventory", "workers", "notifications", "requests"].forEach(x => $(x + "View").classList.toggle("hidden", x !== t));
  if (t === "notifications") markNotificationsSeen();
  if (t === "requests") renderRequests();
}

/* ================= MOVIMIENTOS ================= */

$("reviewBtn").onclick = () => {
  if (!cart.length) return;
  const person = cart[0].person;
  if (cart.some(x => x.person !== person)) return showToast("Usa el mismo nombre para todos los materiales de un mismo envío.", "error");
  $("summaryPerson").textContent = "Persona: " + person;
  $("summaryLines").innerHTML = cart.map(x => `<div class="summaryline"><span>${esc(x.name)} <small>(${x.type === "salida" ? "Salida" : "Entrada"})</small></span><strong>${fmt(x.quantity)} ${esc(x.unit)}</strong></div>`).join("");
  $("summaryDialog").showModal();
};
$("cancelSummary").onclick = () => $("summaryDialog").close();

$("sendBtn").onclick = async () => {
  $("sendBtn").disabled = true;
  try {
    const sentPerson = cart[0].person;
    const sentLines = cart.map(x => `<div class="summaryline"><span>${esc(x.name)} <small>(${x.type === "salida" ? "Salida" : "Entrada"})</small></span><strong>${fmt(x.quantity)} ${esc(x.unit)}</strong></div>`).join("");
    for (const x of cart) {
      const { data, error } = await sb.rpc("register_movement", {
        p_product_id: x.id,
        p_quantity: x.quantity,
        p_type: x.type,
        p_person: x.person,
        p_note: x.note || ""
      });
      if (error) throw new Error(error.message);
      if (data && !movements.some(m => m.id === data.id)) movements.unshift(data);
      const p = products.find(p => p.id === x.id);
      if (p) p.stock = Number((p.stock + (x.type === "entrada" ? x.quantity : -x.quantity)).toFixed(4));
    }
    cart = [];
    $("summaryDialog").close();
    render();
    /* Popup de confirmación con el resumen de la retirada (sin avisos del navegador) */
    $("confirmPerson").textContent = "Persona: " + sentPerson + " · Movimiento guardado en el historial del almacén.";
    $("confirmLines").innerHTML = sentLines;
    $("confirmDialog").showModal();
  } catch (e) {
    showToast("No se pudo enviar: " + e.message, "error");
  } finally {
    $("sendBtn").disabled = false;
  }
};
$("closeConfirm").onclick = () => $("confirmDialog").close();

/* ================= NOTIFICACIONES (página completa con scroll) ================= */
function renderNotifications() {
  const sorted = movements.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  $("notificationList").innerHTML = sorted.length
    ? sorted.map(m => {
        const p = products.find(x => x.id === m.product_id);
        const d = new Date(m.created_at);
        return `<div class="notification-item ${m.admin_seen ? "" : "unread"}">
          <div class="notif-head">
            <strong>${m.type === "salida" ? "⬇ Salida" : "⬆ Entrada"} · ${esc(m.person)}</strong>
            <span>
              <span class="pill ${m.type === "salida" ? "red" : "green"}">${m.type === "salida" ? "Salida" : "Entrada"}</span>
              <span class="pill ${m.synced_excel ? "green" : ""}">${m.synced_excel ? "Actualizado en Excel" : "Pendiente de Excel"}</span>
              ${m.admin_seen ? "" : '<span class="pill blue">Nuevo</span>'}
            </span>
          </div>
          <div class="notif-grid">
            <div><small>Fecha y hora</small>${d.toLocaleDateString("es-ES")} · ${d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</div>
            <div><small>Producto</small>${esc(m.product_name)}</div>
            <div><small>Categoría</small>${esc(p ? p.category : "—")}</div>
            <div><small>Cantidad</small>${fmt(m.quantity)} ${esc(m.unit)}</div>
            <div><small>Tipo de movimiento</small>${m.type === "salida" ? "Salida de almacén" : "Entrada de almacén"}</div>
            <div><small>Registrado por</small>${esc(m.person)}</div>
          </div>
          ${m.note ? `<div class="notif-note"><strong>Nota:</strong> ${esc(m.note)}</div>` : ""}
        </div>`;
      }).join("")
    : '<div class="empty">Todavía no hay movimientos registrados.</div>';
}

async function markNotificationsSeen() {
  if (!admin || unread() === 0) return;
  movements.forEach(m => { m.admin_seen = true; });
  render();
  await sb.from("movements").update({ admin_seen: true }).eq("admin_seen", false);
}
$("markSeenBtn").onclick = markNotificationsSeen;
$("bellBtn").onclick = () => { if (admin) showTab("notifications"); };

/* ================= EXCEL ================= */
/* Descarga un .xlsx con las unidades actuales de la web (hojas Inventario + Movimientos).
   Al descargar, los movimientos incluidos en el archivo pasan a "Actualizado". */
$("downloadExcelBtn").onclick = async () => {
  try {
    if (typeof XLSX === "undefined") throw new Error("No se ha podido cargar el lector de Excel. Comprueba que tienes conexión a Internet.");
    const wb = XLSX.utils.book_new();

    const invRows = [["Producto", "Categoría", "Existencias", "Unidad"]];
    for (const p of products) invRows.push([p.name, p.category, Number(p.stock), p.unit]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(invRows), "Inventario");

    const movRows = [["Fecha", "Persona", "Producto", "Categoría", "Tipo", "Cantidad", "Unidad", "Nota"]];
    for (const m of movements) {
      const p = products.find(x => x.id === m.product_id);
      movRows.push([
        new Date(m.created_at).toLocaleString("es-ES"), m.person, m.product_name,
        p ? p.category : "", m.type === "salida" ? "Salida" : "Entrada",
        m.quantity, m.unit, m.note || ""
      ]);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(movRows), "Movimientos");

    const outName = `almacen_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, outName, { bookType: "xlsx" });

    const ids = pending().map(m => m.id);
    if (ids.length) {
      const { error } = await sb.from("movements").update({ synced_excel: true }).in("id", ids);
      if (error) throw error;
      movements.forEach(m => { if (ids.includes(m.id)) m.synced_excel = true; });
    }
    excelStock = Object.fromEntries(products.map(p => [p.id, Number(p.stock)]));
    saveLS("almacen_excel_stock", excelStock);
    render();
  } catch (e) {
    showToast("No se pudo descargar el inventario: " + e.message, "error");
  }
};

function findHeader(headers, candidates) { return headers.findIndex(h => candidates.includes(String(h ?? "").trim().toLowerCase())); }

$("importBtn").onclick = () => $("fileInput").click();
$("fileInput").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    if (typeof XLSX === "undefined") throw new Error("No se ha podido cargar el lector de Excel. Comprueba que tienes conexión a Internet.");
    if (pending().length) {
      const confirmed = await showConfirm(`Hay ${pending().length} movimientos pendientes de exportar. Si el archivo no los incluye, subirlo sobrescribirá las existencias. ¿Quieres subirlo igualmente?`);
      if (!confirmed) {
        e.target.value = "";
        return;
      }
    }
    const data = await f.arrayBuffer();
    const wb = XLSX.read(data, { type: "array" });
    const sheetName = wb.SheetNames.includes("Inventario") ? "Inventario" : wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (!rows.length) throw new Error("El Excel no contiene una tabla con encabezados.");
    const headers = rows[0].map(x => String(x ?? "").trim().toLowerCase());
    const nameIx = findHeader(headers, ["producto", "nombre", "material", "articulo", "artículo"]);
    const stockIx = findHeader(headers, ["existencias", "stock", "cantidad", "unidades"]);
    const unitIx = findHeader(headers, ["unidad", "formato"]);
    const catIx = findHeader(headers, ["categoria", "categoría"]);
    if (nameIx < 0 || stockIx < 0) throw new Error("No encuentro las columnas de producto/nombre y existencias/stock. Añade esos encabezados a tu Excel.");

    let updated = 0, created = 0;
    const newProducts = [];
    const stockUpdates = [];

    for (const row of rows.slice(1)) {
      const name = String(row[nameIx] ?? "").trim();
      if (!name) continue;
      let product = products.find(x => x.name.toLowerCase() === name.toLowerCase());
      if (!product) {
        const category = catIx >= 0 && CATS.includes(String(row[catIx])) ? String(row[catIx]) : "Venenos";
        product = {
          id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
          name, category, stock: 0,
          unit: unitIx >= 0 && row[unitIx] ? String(row[unitIx]) : "unidades",
          min: 0
        };
        products.push(product);
        newProducts.push(product);
        created++;
      }
      const value = Number(String(row[stockIx] ?? 0).replace(",", "."));
      if (Number.isFinite(value)) {
        if (Number(product.stock) !== value) stockUpdates.push({ id: product.id, stock: value });
        product.stock = value;
        excelStock[product.id] = value;
        updated++;
      }
    }

    if (newProducts.length) {
      const { error } = await sb.from("products").upsert(newProducts.map(p => ({ id: p.id, name: p.name, category: p.category, stock: p.stock, unit: p.unit, min: p.min })), { onConflict: "id", ignoreDuplicates: true });
      if (error) throw error;
    }
    for (const s of stockUpdates) {
      const { error } = await sb.from("products").update({ stock: s.stock }).eq("id", s.id);
      if (error) throw error;
    }

    saveLS("almacen_excel_stock", excelStock);
    render();
    showToast(`Excel subido correctamente desde «${f.name}» (hoja «${sheetName}»)\n\nProductos actualizados: ${updated}${created ? `\nProductos nuevos creados: ${created}` : ""}`, "success", 8000);
  } catch (err) {
    showToast(err.message || "No se pudo leer el archivo Excel.", "error");
  }
  e.target.value = "";
};

/* ================= TRABAJADORES ================= */
async function callWorkers(method, body, qs = "") {
  const res = await fetch(`${cfg.url}/functions/v1/admin-users${qs}`, {
    method,
    headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Error en la gestión de trabajadores");
  return data;
}

$("workerForm").onsubmit = async e => {
  e.preventDefault();
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    await callWorkers("POST", {
      email: $("workerEmail").value.trim(),
      password: $("workerPassword").value,
      full_name: $("workerName").value.trim(),
      role: $("workerRole").value
    });
    e.target.reset();
    await loadWorkers();
    render();
    showToast("Cuenta creada correctamente.", "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
};

async function deleteWorker(id, name) {
  const confirmed = await showConfirm(`¿Eliminar la cuenta de ${name}? Dejará de poder entrar al almacén.`);
  if (!confirmed) return;
  try {
    await callWorkers("DELETE", null, `?id=${encodeURIComponent(id)}`);
    await loadWorkers();
    render();
  } catch (err) {
    showToast(err.message, "error");
  }
}

/* ================= SESIÓN ================= */
$("logoutBtn").onclick = async () => {
  if (channel) { await channel.unsubscribe(); channel = null; }
  await sb.auth.signOut();
  session = null; profile = null; admin = false;
  products = []; movements = []; workers = []; cart = [];
  showLogin();
};

$("loginForm").onsubmit = async e => {
  e.preventDefault();
  const btn = $("loginBtn");
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Entrando…';
  const { data, error } = await sb.auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPassword").value });
  btn.disabled = false;
  btn.textContent = "Entrar";
  if (error) { showLogin(error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : error.message); return; }
  try { await enterApp(data.session); } catch (e) { showLogin("Error al iniciar sesión: " + e.message); }
};

document.querySelectorAll(".tab").forEach(b => b.onclick = () => {
  if ((b.dataset.tab === "inventory" || b.dataset.tab === "workers") && !admin) return;
  showTab(b.dataset.tab);
});

/* ================= INICIO ================= */
(async function init() {
  if (!configured) {
    $("configWarning").classList.remove("hidden");
    $("loginBtn").disabled = true;
    return;
  }
  const { data: { session: s } } = await sb.auth.getSession();
  if (s) {
    try { await enterApp(s); } catch (e) { showLogin("Error al iniciar sesión: " + e.message); }
  } else {
    showLogin();
  }
  sb.auth.onAuthStateChange(async (_event, s2) => {
    if (s2 && !session) await enterApp(s2).catch(e => showLogin(e.message));
  });
})();
