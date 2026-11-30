import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/* ================= CONFIG ================= */
const cfg = window.SUPABASE_CONFIG || {};
const configured = Boolean(cfg.url && cfg.anonKey && !String(cfg.url).includes("TU-PROYECTO"));
const sb = configured ? createClient(cfg.url, cfg.anonKey) : null;

/* ================= CATÁLOGO INICIAL ================= */
const CATS = ["Venenos", "Tablas", "Proofing", "Insecticidas", "Equipos"];
const SEED = [
  { id: "p1", name: "Roefin", category: "Venenos", stock: 15, unit: "kg", min: 5 },
  { id: "ven-broditop", name: "Broditop", category: "Venenos", stock: 15, unit: "unidades", min: 0 },
  { id: "ven-harmonix", name: "Harmonix", category: "Venenos", stock: 15, unit: "unidades", min: 0 },
  { id: "tab-univ-p1", name: "Tabla adhesiva universal P1", category: "Tablas", stock: 15, unit: "paquetes", min: 0 },
  { id: "tab-univ-p2", name: "Tabla adhesiva universal P2", category: "Tablas", stock: 15, unit: "paquetes", min: 0 },
  { id: "tab-univ-p9", name: "Tabla adhesiva universal P9", category: "Tablas", stock: 15, unit: "paquetes", min: 0 },
  { id: "ins-ecorex", name: "Ecorex Gel One", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "ins-magnum", name: "Magnum Gel", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "ins-advion", name: "Advion Gel", category: "Insecticidas", stock: 15, unit: "unidades", min: 0 },
  { id: "eq1", name: "Nebulos", category: "Equipos", stock: 3, unit: "equipos", min: 0 },
  { id: "eq2", name: "Pilmic", category: "Equipos", stock: 2, unit: "equipos", min: 0 },
  { id: "eq3", name: "Taladro", category: "Equipos", stock: 1, unit: "equipos", min: 0 }
];

/* ================= ESTADO ================= */
let session = null;
let profile = null;
let admin = false;
let products = [];
let movements = [];
let workers = [];
let cart = [];
let openCat = "";
let currentTab = "material";
let excelStock = loadLS("almacen_excel_stock", null);
let excelWorkbook = null;
let excelFileName = "inventario.xlsx";
let excelSheetName = "Inventario";
let channel = null;

/* ================= UTILIDADES ================= */
const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString("es-ES", { maximumFractionDigits: 3 });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function loadLS(k, f) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } }
function saveLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cuota llena */ } }
function dayKey(iso) { const d = new Date(iso); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); }
const pending = () => movements.filter(m => !m.synced_excel);
const unread = () => movements.filter(m => !m.admin_seen).length;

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
  const { data: p, error } = await sb.from("profiles").select("*").eq("id", s.user.id).single();
  if (error || !p) { showLogin("No se ha podido cargar tu perfil. Contacta con el encargado."); return; }
  profile = p;
  admin = profile.role === "encargado";

  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("userPill").textContent = `${profile.full_name || s.user.email} · ${admin ? "Encargado" : "Trabajador"}`;
  $("addForm").reset();
  $("person").value = profile.full_name || "";

  await refreshData();
  ensureSeed();
  startRealtime();
  render();
  showOffline("");
}

async function refreshData() {
  try {
    const [pr, mv] = await Promise.all([
      sb.from("products").select("*").order("category").order("name"),
      sb.from("movements").select("*").order("created_at", { ascending: false }).limit(500)
    ]);
    if (pr.error) throw pr.error;
    if (mv.error) throw mv.error;
    products = pr.data || [];
    movements = mv.data || [];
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
  $("excelBtn").classList.toggle("hidden", !admin);
  $("inventoryTab").classList.toggle("hidden", !admin);
  $("workersTab").classList.toggle("hidden", !admin);
  $("typeRow").classList.toggle("hidden", !admin);
  $("subtitle").textContent = admin
    ? "Panel del encargado: registra movimientos, consulta el historial y controla el Excel."
    : "Selecciona material y prepara tu retirada. Solo se muestran las existencias de equipos.";

  /* Categorías */
  $("categories").innerHTML = CATS.map(c => {
    const arr = products.filter(p => p.category === c);
    const opened = openCat === c;
    return `<div class="category-menu ${opened ? "open" : ""}"><button class="category-toggle" data-cat="${esc(c)}"><strong>${esc(c)}</strong><span>${arr.length} productos　${opened ? "▴" : "▾"}</span></button>${opened ? `<div class="category-items">${arr.map(p => `<div class="product"><div><strong>${esc(p.name)}</strong><small>${admin || c === "Equipos" ? `${fmt(p.stock)} ${esc(p.unit)} disponibles` : "Seleccionar material"}</small></div><button class="secondary" data-select="${esc(p.id)}">Elegir</button></div>`).join("") || '<div class="empty">Sin productos en esta categoría.</div>'}</div>` : ""}</div>`;
  }).join("");
  document.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => { openCat = openCat === b.dataset.cat ? "" : b.dataset.cat; render(); });
  document.querySelectorAll("[data-select]").forEach(b => b.onclick = () => { $("productSelect").value = b.dataset.select; updateUnit(); $("quantity").focus(); });

  /* Selector de producto */
  const prev = $("productSelect").value;
  $("productSelect").innerHTML = '<option value="">Selecciona un producto</option>' + products.map(p =>
    `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.category)})${admin || p.category === "Equipos" ? ` · ${fmt(p.stock)} ${esc(p.unit)}` : ""}</option>`).join("");
  if (products.some(p => p.id === prev)) $("productSelect").value = prev;
  updateUnit();

  /* Carrito */
  $("cart").innerHTML = cart.length
    ? cart.map((x, i) => `<div class="summaryline"><span>${esc(x.name)} <small>(${x.type === "salida" ? "Salida" : "Entrada"})</small></span><strong>${fmt(x.quantity)} ${esc(x.unit)}</strong><button class="danger" data-remove="${i}">Quitar</button></div>`).join("")
    : '<div class="empty">Todavía no has añadido material.</div>';
  document.querySelectorAll("[data-remove]").forEach(b => b.onclick = () => { cart.splice(Number(b.dataset.remove), 1); render(); });
  $("reviewBtn").disabled = !cart.length;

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
}

function updateUnit() {
  const p = products.find(x => x.id === $("productSelect").value);
  $("unit").value = p?.unit || "";
}

function showTab(t) {
  currentTab = t;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  ["material", "history", "inventory", "workers"].forEach(x => $(x + "View").classList.toggle("hidden", x !== t));
}

/* ================= MOVIMIENTOS ================= */
$("addForm").onsubmit = e => {
  e.preventDefault();
  const p = products.find(x => x.id === $("productSelect").value);
  const qty = Number($("quantity").value);
  const type = admin ? $("movementType").value : "salida";
  const person = $("person").value.trim();
  if (!p || !Number.isFinite(qty) || qty <= 0 || !person) return alert("Comprueba el producto, la cantidad y el nombre.");
  const inCart = cart.filter(x => x.id === p.id && x.type === type).reduce((a, x) => a + x.quantity, 0);
  if (type === "salida" && qty + inCart > p.stock) return alert("No hay existencias suficientes para esa cantidad.");
  cart.push({ id: p.id, name: p.name, quantity: qty, unit: p.unit, type, person, note: $("note").value.trim() });
  $("quantity").value = "";
  $("note").value = "";
  render();
};

$("reviewBtn").onclick = () => {
  if (!cart.length) return;
  const person = cart[0].person;
  if (cart.some(x => x.person !== person)) return alert("Usa el mismo nombre para todos los materiales de un mismo envío.");
  $("summaryPerson").textContent = "Persona: " + person;
  $("summaryLines").innerHTML = cart.map(x => `<div class="summaryline"><span>${esc(x.name)} <small>(${x.type === "salida" ? "Salida" : "Entrada"})</small></span><strong>${fmt(x.quantity)} ${esc(x.unit)}</strong></div>`).join("");
  $("summaryDialog").showModal();
};
$("cancelSummary").onclick = () => $("summaryDialog").close();

$("sendBtn").onclick = async () => {
  $("sendBtn").disabled = true;
  try {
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
    $("addForm").reset();
    if (profile) $("person").value = profile.full_name || "";
    render();
    alert("Movimiento enviado y guardado en el historial del almacén.");
  } catch (e) {
    alert("No se pudo enviar: " + e.message);
  } finally {
    $("sendBtn").disabled = false;
  }
};

/* ================= NOTIFICACIONES ================= */
$("bellBtn").onclick = () => {
  if (!admin) return;
  const recent = movements.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 40);
  $("notificationRows").innerHTML = recent.length
    ? recent.map(m => `<div class="notification-item"><strong>${esc(m.person)} · ${m.type === "salida" ? "Retirada" : "Entrada"}</strong><div>${esc(m.product_name)} — ${fmt(m.quantity)} ${esc(m.unit)}</div><small>${new Date(m.created_at).toLocaleString("es-ES")}</small></div>`).join("")
    : '<div class="empty">Todavía no hay movimientos registrados.</div>';
  $("notificationsDialog").showModal();
};
$("closeNotifications").onclick = async () => {
  $("notificationsDialog").close();
  movements.forEach(m => { m.admin_seen = true; });
  render();
  await sb.from("movements").update({ admin_seen: true }).eq("admin_seen", false);
};

/* ================= EXCEL ================= */
function openExcel() {
  if (!excelWorkbook) { showTab("inventory"); return alert("Adjunta primero tu archivo Excel de Windows (.xlsx) en Existencias / Excel."); }
  const ps = pending();
  if (ps.length) {
    $("pendingDescription").textContent = `${ps.length} movimientos pendientes. Adjunta tu libro Excel de Windows (.xlsx) si todavía no lo has hecho. Si eliges Sí, se actualizará y podrás descargar el libro. Si eliges No, el Excel permanecerá igual y los movimientos seguirán pendientes.`;
    $("excelDialog").showModal();
  } else downloadExcel();
}
$("excelBtn").onclick = openExcel;
$("noExcel").onclick = () => $("excelDialog").close();
$("yesExcel").onclick = async () => {
  if (!excelWorkbook) return alert("Primero adjunta el archivo Excel de Windows (.xlsx).");
  updateAttachedWorkbook();
  const ids = pending().map(m => m.id);
  try {
    if (ids.length) {
      const { error } = await sb.from("movements").update({ synced_excel: true }).in("id", ids);
      if (error) throw error;
      movements.forEach(m => { if (ids.includes(m.id)) m.synced_excel = true; });
    }
    excelStock = Object.fromEntries(products.map(p => [p.id, Number(p.stock)]));
    saveLS("almacen_excel_stock", excelStock);
    $("excelDialog").close();
    render();
    downloadExcel();
  } catch (e) {
    alert("No se pudo actualizar el estado en la nube: " + e.message);
  }
};

function downloadExcel() {
  if (!excelWorkbook) return alert("No hay ningún Excel adjunto. Adjunta primero tu archivo .xlsx.");
  const outName = (excelFileName.replace(/\.(xlsx|xls)$/i, "") || "inventario") + "_actualizado.xlsx";
  XLSX.writeFile(excelWorkbook, outName, { bookType: "xlsx" });
}

function findHeader(headers, candidates) { return headers.findIndex(h => candidates.includes(String(h ?? "").trim().toLowerCase())); }

function updateAttachedWorkbook() {
  const ws = excelWorkbook.Sheets[excelSheetName];
  let rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  if (!rows.length) rows = [["Producto", "Categoría", "Existencias", "Unidad"]];
  const headers = rows[0].map(x => String(x ?? "").trim());
  const normalized = headers.map(x => x.toLowerCase());
  let nameIx = findHeader(normalized, ["producto", "nombre", "material", "articulo", "artículo"]);
  let catIx = findHeader(normalized, ["categoria", "categoría"]);
  let stockIx = findHeader(normalized, ["existencias", "stock", "cantidad", "unidades"]);
  let unitIx = findHeader(normalized, ["unidad", "formato"]);
  if (nameIx < 0) { nameIx = 0; headers[0] = "Producto"; normalized[0] = "producto"; }
  if (catIx < 0) { catIx = headers.length; headers[catIx] = "Categoría"; }
  if (stockIx < 0) { stockIx = headers.length; headers[stockIx] = "Existencias"; }
  if (unitIx < 0) { unitIx = headers.length; headers[unitIx] = "Unidad"; }
  const output = [headers];
  const existing = new Map();
  for (const row of rows.slice(1)) { const n = String(row[nameIx] ?? "").trim().toLowerCase(); if (n) existing.set(n, row.slice()); }
  for (const p of products) {
    const row = existing.get(p.name.toLowerCase()) || [];
    row[nameIx] = p.name; row[catIx] = p.category; row[stockIx] = Number(p.stock); row[unitIx] = p.unit;
    output.push(row);
  }
  excelWorkbook.Sheets[excelSheetName] = XLSX.utils.aoa_to_sheet(output);
  const movementRows = [["Fecha", "Persona", "Producto", "Tipo", "Cantidad", "Unidad", "Nota"]];
  for (const m of movements) movementRows.push([new Date(m.created_at).toLocaleString("es-ES"), m.person, m.product_name, m.type, m.quantity, m.unit, m.note || ""]);
  const movementSheet = XLSX.utils.aoa_to_sheet(movementRows);
  if (excelWorkbook.SheetNames.includes("Movimientos")) excelWorkbook.Sheets["Movimientos"] = movementSheet;
  else XLSX.utils.book_append_sheet(excelWorkbook, movementSheet, "Movimientos");
}

$("importBtn").onclick = () => $("fileInput").click();
$("fileInput").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    if (typeof XLSX === "undefined") throw new Error("No se ha podido cargar el lector de Excel. Comprueba que tienes conexión a Internet.");
    const data = await f.arrayBuffer();
    excelWorkbook = XLSX.read(data, { type: "array" });
    excelFileName = f.name;
    excelSheetName = excelWorkbook.SheetNames.includes("Inventario") ? "Inventario" : excelWorkbook.SheetNames[0];
    const ws = excelWorkbook.Sheets[excelSheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (!rows.length) throw new Error("El Excel no contiene una tabla con encabezados.");
    const headers = rows[0].map(x => String(x ?? "").trim().toLowerCase());
    const nameIx = findHeader(headers, ["producto", "nombre", "material", "articulo", "artículo"]);
    const stockIx = findHeader(headers, ["existencias", "stock", "cantidad", "unidades"]);
    const unitIx = findHeader(headers, ["unidad", "formato"]);
    const catIx = findHeader(headers, ["categoria", "categoría"]);
    if (nameIx < 0 || stockIx < 0) throw new Error("No encuentro las columnas de producto/nombre y existencias/stock. Añade esos encabezados a tu Excel.");

    let imported = 0;
    const newProducts = [];
    const stockUpdates = [];
    const noPending = pending().length === 0;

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
      }
      const value = Number(String(row[stockIx] ?? 0).replace(",", "."));
      if (Number.isFinite(value)) {
        if (noPending && admin) { product.stock = value; stockUpdates.push({ id: product.id, stock: value }); }
        excelStock[product.id] = value;
        imported++;
      }
    }

    if (admin) {
      if (newProducts.length) {
        const { error } = await sb.from("products").upsert(newProducts.map(p => ({ id: p.id, name: p.name, category: p.category, stock: p.stock, unit: p.unit, min: p.min })), { onConflict: "id", ignoreDuplicates: true });
        if (error) throw error;
      }
      if (noPending && stockUpdates.length) {
        for (const s of stockUpdates) {
          const { error } = await sb.from("products").update({ stock: s.stock }).eq("id", s.id);
          if (error) throw error;
        }
      }
    }

    saveLS("almacen_excel_stock", excelStock);
    render();
    alert(`Excel adjuntado correctamente: ${f.name}. Se ha leído la hoja «${excelSheetName}» y ${imported} existencias.`);
  } catch (err) {
    excelWorkbook = null;
    alert(err.message || "No se pudo leer el archivo Excel.");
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
    alert("Cuenta creada correctamente.");
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
};

async function deleteWorker(id, name) {
  if (!confirm(`¿Eliminar la cuenta de ${name}? Dejará de poder entrar al almacén.`)) return;
  try {
    await callWorkers("DELETE", null, `?id=${encodeURIComponent(id)}`);
    await loadWorkers();
    render();
  } catch (err) {
    alert(err.message);
  }
}

/* ================= SESIÓN ================= */
$("logoutBtn").onclick = async () => {
  if (channel) { await channel.unsubscribe(); channel = null; }
  await sb.auth.signOut();
  session = null; profile = null; admin = false;
  products = []; movements = []; workers = []; cart = [];
  $("addForm").reset();
  $("person").value = "";
  showLogin();
};

$("loginForm").onsubmit = async e => {
  e.preventDefault();
  const btn = $("loginBtn");
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Entrando…';
  const { error } = await sb.auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPassword").value });
  btn.disabled = false;
  btn.textContent = "Entrar";
  if (error) showLogin(error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : error.message);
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
