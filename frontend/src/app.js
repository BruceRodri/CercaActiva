import { supabase, supabaseConfigured } from "./lib/supabase.js";
import { getCurrentProfile, registerCitizen, signIn, signOut } from "./services/auth.api.js";
import { createRequest, findMyRequestByCode, listHistory, respondToRequest } from "./services/requests.api.js";

const storeKey = "cercaactiva-requests-v3";
const roleKey = "cercaactiva-demo-role-v1";
const stagingMode = import.meta.env.VITE_APP_MODE === "staging";
let requests = stagingMode ? [] : loadRequests();
let currentRole = stagingMode ? "citizen" : loadRole();
let currentProfile = null;
let toastTimer;
let map;
let marker;
let overviewMap;
let overviewUserMarker;
let requestWatchId = null;
let overviewWatchId = null;
let pickedPoint = null;
const dialog = document.querySelector("#requestDialog");
const authDialog = document.querySelector("#authDialog");
const brigades = {
  emergency: { label: "Brigada de emergencia", topics: ["Inundación o deslizamiento", "Daños en vivienda o infraestructura", "Apoyo comunitario después de una emergencia", "Prevención y preparación ante emergencias"] },
  "social-health": { label: "Brigada social y de salud", topics: ["Consulta de salud general", "Atención odontológica", "Vacunación y prevención", "Acompañamiento a personas mayores", "Apoyo social a familias"] },
  "neighborhood-security": { label: "Brigada barrial de seguridad ciudadana", topics: ["Organizar una reunión de seguridad barrial", "Solicitar taller de prevención", "Reportar luminaria o espacio público inseguro", "Coordinar una red de contacto vecinal"] }
};

function loadRequests() { try { return JSON.parse(localStorage.getItem(storeKey) || "[]"); } catch (_) { return []; } }
function loadRole() { try { return localStorage.getItem(roleKey) === "admin" ? "admin" : "citizen"; } catch (_) { return "citizen"; } }
function saveRequests() { try { localStorage.setItem(storeKey, JSON.stringify(requests)); } catch (_) { showToast("No se pudo guardar en este navegador."); } }
function statusLabel(status) { return ({ received: "Recibida", review: "En revisión", accepted: "Aceptada · en coordinación", unavailable: "No aceptada · sin disponibilidad", scheduled: stagingMode ? "Cita confirmada" : "Cita confirmada · demo", attended: stagingMode ? "Atendida" : "Atendida · demo" })[status] || "Recibida"; }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function locationText(item) { return item.reference || `${Number(item.lat).toFixed(4)}, ${Number(item.lng).toFixed(4)}`; }
function dateText(value) { return value ? new Date(value).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }) : "Fecha no disponible"; }
function historyEvents(item) {
  if (item.events?.length) return item.events.map(event => ({ title: ({ received: "Solicitud registrada", accepted: "Solicitud aceptada", unavailable: "No aceptada · sin disponibilidad", scheduled: "Atención programada", attended: "Atención marcada como realizada", details_updated: "Detalles actualizados" })[event.event_type] || "Actualización del caso", date: event.created_at, detail: event.message }));
  const events = [{ title: "Solicitud registrada", date: item.createdAt, detail: `Código ${item.code}` }];
  if (["accepted", "unavailable", "scheduled", "attended"].includes(item.status)) events.push({ title: item.status === "unavailable" ? "No aceptada · sin disponibilidad" : "Solicitud aceptada", date: item.adminRespondedAt, detail: item.status === "unavailable" ? "No se registró disponibilidad para atender." : "El equipo registró una respuesta." });
  if (["scheduled", "attended"].includes(item.status)) events.push({ title: "Atención programada", date: item.confirmedAt, detail: [item.provider, item.dateLabel, item.place].filter(Boolean).join(" · ") || "Confirmación registrada" });
  if (item.status === "attended") events.push({ title: "Atención marcada como realizada", date: item.attendedAt, detail: "Estado registrado en la demostración." });
  return events;
}
function renderHistory() {
  const list = document.querySelector("#historyList");
  if (!list) return;
  const search = document.querySelector("#historySearch").value.trim().toLocaleLowerCase("es");
  const status = document.querySelector("#historyStatus").value;
  const filtered = requests.filter(item => {
    const text = [item.code, item.service?.[0], item.service?.[1], item.name, item.description, item.reference, locationText(item), item.provider, item.place].join(" ").toLocaleLowerCase("es");
    const matchesStatus = status === "all" || (status === "accepted" ? ["accepted", "scheduled", "attended"].includes(item.status) : status === "scheduled" ? ["scheduled", "attended"].includes(item.status) : item.status === status);
    return matchesStatus && text.includes(search);
  });
  document.querySelector("#historyCount").textContent = requests.length;
  if (!filtered.length) {
    list.innerHTML = `<div class="history-empty"><span>⌕</span><b>${requests.length ? "No hay coincidencias" : "Todavía no hay solicitudes"}</b><p>${requests.length ? "Prueba con otro código, tema o estado." : "Cuando se registre un caso, aquí aparecerá su ficha completa y seguimiento."}</p></div>`;
    return;
  }
  list.innerHTML = filtered.map(item => {
    const events = historyEvents(item);
    const statusClass = item.status === "scheduled" || item.status === "attended" ? "is-scheduled" : item.status === "unavailable" ? "is-unavailable" : item.status === "accepted" ? "is-accepted" : "is-pending";
    return `<article class="history-card"><div class="history-card-head"><div><span class="history-code">${escapeHtml(item.code)}</span><span class="history-date">Registrada ${escapeHtml(dateText(item.createdAt))}</span></div><span class="history-status ${statusClass}">${escapeHtml(statusLabel(item.status))}</span></div><div class="history-summary"><div><small>BRIGADA</small><b>${escapeHtml(item.service?.[0] || item.category || "Brigada")}</b></div><div><small>TEMA</small><b>${escapeHtml(item.service?.[1] || "Solicitud comunitaria")}</b></div><div><small>UBICACIÓN MARCADA</small><b>${escapeHtml(locationText(item))}</b><small class="history-coords">${Number.isFinite(Number(item.lat)) ? `${Number(item.lat).toFixed(5)}, ${Number(item.lng).toFixed(5)}` : "Coordenadas no disponibles"}</small></div><div><small>SOLICITANTE</small><b>${escapeHtml(item.name || "No indicó nombre")}</b></div></div>${item.description ? `<p class="history-description"><b>Detalle:</b> ${escapeHtml(item.description)}</p>` : ""}<div class="history-timeline"><h3>Seguimiento del caso</h3><ol>${events.map((event, index) => `<li class="${index === events.length - 1 ? "is-current" : ""}"><span class="timeline-dot"></span><div><b>${escapeHtml(event.title)}</b><small>${escapeHtml(dateText(event.date))}</small>${event.detail ? `<p>${escapeHtml(event.detail)}</p>` : ""}</div></li>`).join("")}</ol></div></article>`;
  }).join("");
}

function showView(name) {
  const adminViews = ["admin", "coordinar"];
  const citizenViews = ["solicitar", "solicitudes"];
  if (adminViews.includes(name) && currentRole !== "admin") { if (stagingMode && !currentProfile) authDialog.showModal(); else showToast("Esta sección requiere una cuenta administradora autorizada."); name = "inicio"; }
  if (citizenViews.includes(name) && currentRole !== "citizen") { if (stagingMode && !currentProfile) authDialog.showModal(); else showToast("Esta sección está disponible en el perfil Ciudadano."); name = "admin"; }
  document.querySelectorAll("[data-view-panel]").forEach(panel => { panel.hidden = panel.dataset.viewPanel !== name; });
  document.querySelectorAll(".topnav [data-view]").forEach(link => link.classList.toggle("nav-active", link.dataset.view === name));
  document.querySelector(".topnav").classList.remove("open");
  document.querySelector("#menuToggle").setAttribute("aria-expanded", "false");
  closeRoleMenu();
  if (name !== "inicio") stopOverviewLocationWatch();
  if (name === "inicio") renderHome();
  if (name === "admin") renderAdmin();
  if (name === "coordinar") renderPending();
  if (name === "historial") renderHistory();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "inicio" && overviewMap) setTimeout(() => overviewMap.invalidateSize(), 80);
}
function renderHome() {
  document.querySelector("#requestCount").textContent = requests.length;
  const recent = document.querySelector("#recentList");
  if (!requests.length) {
    recent.innerHTML = '<div class="recent-empty"><span>⌖</span><b>Tu historial empieza aquí</b><small>Al registrar una solicitud, verás aquí su estado y el punto marcado.</small><button class="button button-outline" id="emptyRequest" data-role="citizen">Hacer mi primera solicitud →</button></div>';
    document.querySelector("#emptyRequest").hidden = currentRole !== "citizen";
    document.querySelector("#emptyRequest").addEventListener("click", () => showView("solicitar"));
    return;
  }
  recent.innerHTML = requests.slice(0, 4).map(item => `<article class="recent-item"><span class="recent-status ${item.status === "scheduled" ? "is-scheduled" : ""}"></span><div><b>${escapeHtml(item.service[1])}</b><small>${escapeHtml(locationText(item))}</small></div><span class="recent-label">${statusLabel(item.status)}</span></article>`).join("");
}

function openRequest(brigadeKey = "emergency") {
  if (stagingMode && !currentProfile) { authDialog.showModal(); return; }
  if (currentRole !== "citizen") return showToast("Cambia al perfil Ciudadano para crear una solicitud.");
  stopRequestLocationWatch();
  document.querySelector("#requestFormView").hidden = false;
  document.querySelector("#successView").hidden = true;
  document.querySelector("#requestName").value = "";
  document.querySelector("#requestDescription").value = "";
  document.querySelector("#requestPlace").value = "";
  pickedPoint = null;
  document.querySelector("#requestLat").value = "";
  document.querySelector("#requestLng").value = "";
  document.querySelector("#locationCoordinates").textContent = "Aún no has marcado una ubicación.";
  if (marker && map) { map.removeLayer(marker); marker = null; }
  document.querySelector(`input[name="brigade"][value="${brigadeKey}"]`).checked = true;
  updateSubtopics();
  dialog.showModal();
  setTimeout(initMap, 100);
}
function selectedBrigade() { return document.querySelector('input[name="brigade"]:checked')?.value || "emergency"; }
function updateSubtopics() {
  const key = selectedBrigade();
  const select = document.querySelector("#requestSubtopic");
  select.innerHTML = brigades[key].topics.map(topic => `<option>${escapeHtml(topic)}</option>`).join("");
  document.querySelector("#emergencyNotice").hidden = key !== "emergency";
}
function setLocation(latlng, source = "map") {
  if (source === "map") stopRequestLocationWatch();
  pickedPoint = { lat: latlng.lat, lng: latlng.lng };
  document.querySelector("#requestLat").value = latlng.lat.toFixed(6);
  document.querySelector("#requestLng").value = latlng.lng.toFixed(6);
  document.querySelector("#locationCoordinates").textContent = source === "gps"
    ? `Mi ubicación en vivo: ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`
    : `Punto marcado: ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
  if (marker) marker.setLatLng(latlng);
  else marker = L.marker(latlng).addTo(map);
}
function initMap() {
  if (!window.L) {
    document.querySelector("#locationCoordinates").textContent = "No se pudo cargar el mapa. Revisa tu conexión a internet.";
    return;
  }
  if (!map) {
    map = L.map("locationMap").setView([-0.2522, -79.1879], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    map.on("click", event => setLocation(event.latlng));
  }
  map.invalidateSize();
}
function initOverviewMap() {
  const status = document.querySelector("#overviewLocationStatus");
  if (!window.L) { status.textContent = "El mapa requiere conexión a internet."; return; }
  if (!overviewMap) {
    const santoDomingo = [-0.2522, -79.1879];
    overviewMap = L.map("overviewMap", { scrollWheelZoom: false }).setView(santoDomingo, 9);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(overviewMap);
    L.marker(santoDomingo).addTo(overviewMap).bindTooltip("Santo Domingo de los Tsáchilas", { permanent: true, direction: "top", offset: [0, -8] }).openTooltip();
    overviewMap.on("click", event => {
      overviewMap.setView(event.latlng, Math.max(overviewMap.getZoom(), 12));
      status.textContent = `Punto del territorio: ${event.latlng.lat.toFixed(4)}, ${event.latlng.lng.toFixed(4)}`;
    });
  }
  setTimeout(() => overviewMap.invalidateSize(), 80);
}
function stopRequestLocationWatch() {
  if (requestWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(requestWatchId);
  requestWatchId = null;
  const button = document.querySelector("#locateMe");
  if (button) { button.setAttribute("aria-pressed", "false"); button.innerHTML = "⌖ Mi ubicación"; }
}
function stopOverviewLocationWatch() {
  if (overviewWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(overviewWatchId);
  overviewWatchId = null;
  const button = document.querySelector("#overviewLocateMe");
  if (button) { button.setAttribute("aria-pressed", "false"); button.innerHTML = "⌖ Mi ubicación"; }
}
function startRequestLocationWatch() {
  if (!map) return showToast("El mapa aún se está cargando. Intenta de nuevo en un momento.");
  if (!navigator.geolocation) return showToast("Este navegador no permite compartir ubicación.");
  if (requestWatchId !== null) { stopRequestLocationWatch(); document.querySelector("#locationCoordinates").textContent = "Seguimiento detenido. Puedes marcar el lugar manualmente."; return; }
  const button = document.querySelector("#locateMe");
  button.setAttribute("aria-pressed", "true");
  button.innerHTML = "⌖ Siguiendo ubicación";
  document.querySelector("#locationCoordinates").textContent = "Buscando tu ubicación actual…";
  requestWatchId = navigator.geolocation.watchPosition(position => {
    const point = { lat: position.coords.latitude, lng: position.coords.longitude };
    map.setView([point.lat, point.lng], Math.max(map.getZoom(), 16), { animate: true });
    setLocation(point, "gps");
  }, () => {
    stopRequestLocationWatch();
    document.querySelector("#locationCoordinates").textContent = "No pudimos acceder a tu ubicación. Marca el punto directamente en el mapa.";
    showToast("Revisa el permiso de ubicación del navegador.");
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
}
function startOverviewLocationWatch() {
  if (!navigator.geolocation) { document.querySelector("#overviewLocationStatus").textContent = "Este navegador no permite compartir ubicación."; return; }
  if (overviewWatchId !== null) { stopOverviewLocationWatch(); document.querySelector("#overviewLocationStatus").textContent = "Seguimiento detenido. Explora Santo Domingo en el mapa."; return; }
  const button = document.querySelector("#overviewLocateMe");
  const status = document.querySelector("#overviewLocationStatus");
  button.setAttribute("aria-pressed", "true"); button.innerHTML = "⌖ Siguiendo ubicación";
  status.textContent = "Buscando tu ubicación actual…";
  overviewWatchId = navigator.geolocation.watchPosition(position => {
    const point = [position.coords.latitude, position.coords.longitude];
    overviewMap.setView(point, 14, { animate: true });
    if (overviewUserMarker) overviewUserMarker.setLatLng(point);
    else overviewUserMarker = L.circleMarker(point, { radius: 8, color: "#fff", weight: 3, fillColor: "#286b51", fillOpacity: 1 }).addTo(overviewMap).bindTooltip("Tu ubicación", { direction: "top", offset: [0, -8] });
    status.textContent = "Tu ubicación se actualiza mientras mantienes el seguimiento activo.";
  }, () => {
    stopOverviewLocationWatch();
    status.textContent = "No pudimos acceder a tu ubicación. Revisa el permiso del navegador.";
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
}
function generateCode() { let code; do { code = `CA-${Math.floor(1000 + Math.random() * 9000)}`; } while (requests.some(item => item.code === code)); return code; }

function renderLookup(item) {
  const result = document.querySelector("#lookupResult");
  if (!item) { result.innerHTML = '<p class="lookup-empty">No encontramos ese código en este navegador. Revisa que lo escribiste bien.</p>'; return; }
  const scheduled = item.status === "scheduled" || item.status === "attended";
  const accepted = item.status === "accepted";
  const explanation = scheduled
    ? `Proveedor ingresado: <b>${escapeHtml(item.provider)}</b><br>Fecha: <b>${escapeHtml(item.dateLabel)}</b><br>Lugar de atención: <b>${escapeHtml(item.place)}</b>`
    : accepted ? "La administración aceptó coordinar esta solicitud. Aún falta registrar proveedor, fecha y lugar para confirmar la atención."
    : item.status === "unavailable" ? "La administración registró que no hay disponibilidad para atenderla por ahora. Si es una emergencia, llama al 9-1-1."
    : "Tu solicitud sigue registrada. Aún no hay un proveedor, fecha y lugar confirmados; consulta de nuevo más adelante.";
  result.innerHTML = `<div class="lookup-ticket"><div class="ticket-top"><span class="ticket-status ${scheduled || accepted ? "ticket-confirmed" : ""}"><i></i>${statusLabel(item.status)}</span></div><h4>${escapeHtml(item.service?.[0] || item.category || "Brigada")} · ${escapeHtml(item.service?.[1] || "Solicitud")}</h4><p>Ubicación: <b>${escapeHtml(locationText(item))}</b><br>${explanation}</p><small>Código ${escapeHtml(item.code)} · registrada ${item.createdAt ? new Date(item.createdAt).toLocaleDateString("es-EC") : ""}</small></div>`;
}
function renderPending() {
  const list = document.querySelector("#pendingRequests");
  const pending = requests.filter(item => ["received", "review", "accepted"].includes(item.status));
  if (!pending.length) { list.innerHTML = '<div class="no-pending">No hay solicitudes aceptadas o pendientes para programar.</div>'; return; }
  const rows = pending.map(item => {
    const code = escapeHtml(item.code);
    const category = escapeHtml(item.service?.[0] || "Brigada");
    const topic = escapeHtml(item.service?.[1] || "Solicitud");
    const place = escapeHtml(locationText(item));
    const actionLabel = item.status === "accepted" ? "Programar atención" : "Registrar respuesta";
    return '<article class="pending-item"><div><b>' + category + ' · ' + topic + '</b><small>' + code + ' · ' + place + ' · ' + statusLabel(item.status) + '</small></div><button class="button button-outline schedule-action" data-code="' + code + '">' + actionLabel + '</button></article>';
  }).join("");
  list.innerHTML = `<h3>Solicitudes que requieren respuesta <span>${pending.length}</span></h3>${rows}`;
  list.querySelectorAll(".schedule-action").forEach(button => button.addEventListener("click", () => {
    document.querySelector("#scheduleTicket").value = button.dataset.code;
    document.querySelector("#scheduleForm").hidden = false;
    document.querySelector("#scheduleForm").scrollIntoView({ behavior: "smooth", block: "center" });
  }));
}

function renderAdmin() {
  const queue = document.querySelector("#adminQueue");
  const awaiting = requests.filter(item => ["received", "review"].includes(item.status));
  const accepted = requests.filter(item => ["accepted", "scheduled", "attended"].includes(item.status));
  document.querySelector("#adminTotal").textContent = requests.length;
  document.querySelector("#adminPending").textContent = awaiting.length;
  document.querySelector("#adminAccepted").textContent = accepted.length;
  document.querySelector("#adminQueueCount").textContent = `${requests.length} ${requests.length === 1 ? "caso" : "casos"}`;
  if (!requests.length) {
    queue.innerHTML = `<div class="admin-empty"><span>✓</span><b>Aún no hay solicitudes</b><p>${stagingMode ? "Cuando un ciudadano envíe un caso, aparecerá aquí para su revisión." : "Cuando una persona registre un caso en este navegador, aparecerá aquí para su revisión."}</p></div>`;
    return;
  }
  queue.innerHTML = requests.map(item => {
    const code = escapeHtml(item.code);
    const pending = ["received", "review"].includes(item.status);
    const acceptedState = ["accepted", "scheduled", "attended"].includes(item.status);
    const response = item.status === "scheduled" || item.status === "attended"
      ? `<p class="admin-response">Atención registrada: ${escapeHtml(item.provider)} · ${escapeHtml(item.dateLabel)} · ${escapeHtml(item.place)}</p>`
      : item.status === "unavailable" ? '<p class="admin-response admin-response-muted">No aceptada por falta de disponibilidad.</p>'
      : acceptedState ? '<p class="admin-response">Aceptada. Falta registrar proveedor, fecha y lugar para confirmar una atención.</p>' : "";
    const actions = pending
      ? `<div class="admin-actions"><button class="button button-lime admin-action" data-action="accept" data-code="${code}">Aceptar solicitud</button><button class="admin-action admin-reject" data-action="reject" data-code="${code}">No puedo atender</button></div>`
      : acceptedState && item.status === "accepted" ? `<div class="admin-actions"><button class="button button-outline admin-schedule" data-code="${code}">Programar atención</button></div>` : "";
    const created = item.createdAt ? new Date(item.createdAt).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }) : "";
    return `<article class="admin-request"><div class="admin-request-main"><div class="admin-request-meta"><span class="admin-status ${pending ? "is-pending" : acceptedState ? "is-accepted" : "is-unavailable"}"><i></i>${statusLabel(item.status)}</span><b>${code}</b></div><h3>${escapeHtml(item.service?.[1] || "Solicitud comunitaria")}</h3><p class="admin-request-category">${escapeHtml(item.service?.[0] || item.category || "Brigada")}</p><p class="admin-request-location">⌖ ${escapeHtml(locationText(item))}</p>${item.description ? `<p class="admin-request-description">${escapeHtml(item.description)}</p>` : ""}<small>Recibida ${escapeHtml(created)}${item.name ? ` · ${escapeHtml(item.name)}` : ""}</small>${response}</div>${actions}</article>`;
  }).join("");
  queue.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", async () => {
    const item = requests.find(row => row.code === button.dataset.code);
    if (!item || currentRole !== "admin") return;
    const status = button.dataset.action === "accept" ? "accepted" : "unavailable";
    try {
      if (stagingMode) { await respondToRequest(item.id, { status }); await syncBackendSession(); }
      else { item.status = status; item.adminRespondedAt = new Date().toISOString(); saveRequests(); renderAdmin(); renderHome(); renderHistory(); }
      showToast(stagingMode ? "Respuesta guardada." : status === "accepted" ? "Solicitud aceptada en este navegador." : "Solicitud marcada como no disponible en este navegador.");
    } catch (error) { showToast(error.message || "No se pudo actualizar la solicitud."); }
  }));
  queue.querySelectorAll(".admin-schedule").forEach(button => button.addEventListener("click", () => {
    showView("coordinar");
    document.querySelector("#scheduleTicket").value = button.dataset.code;
    document.querySelector("#scheduleForm").hidden = false;
    document.querySelector("#scheduleForm").scrollIntoView({ behavior: "smooth", block: "center" });
  }));
}

function closeRoleMenu() {
  const menu = document.querySelector("#roleMenu");
  menu.hidden = true;
  document.querySelector("#profileButton").setAttribute("aria-expanded", "false");
  document.querySelector("#roleSwitcher").classList.remove("open");
}
function setRole(role, navigate = true) {
  currentRole = role === "admin" ? "admin" : "citizen";
  if (!stagingMode) { try { localStorage.setItem(roleKey, currentRole); } catch (_) {} }
  const isAdmin = currentRole === "admin";
  document.querySelector("#profileAvatar").textContent = isAdmin ? "A" : "C";
  document.querySelector("#profileName").textContent = stagingMode
    ? (currentProfile?.display_name || currentProfile?.email || "Ingresar")
    : isAdmin ? "Administrador" : "Ciudadano";
  document.querySelectorAll("[data-role]").forEach(element => { element.hidden = element.dataset.role !== currentRole; });
  document.querySelectorAll(".role-choice").forEach(button => button.classList.toggle("is-current", button.id === (isAdmin ? "adminRole" : "citizenRole")));
  document.querySelector("#roleMenuTitle").textContent = stagingMode ? "Cuenta institucional" : "Cambiar perfil de demostración";
  document.querySelectorAll(".role-choice").forEach(button => { button.hidden = stagingMode; });
  document.querySelector("#roleMenuNote").hidden = stagingMode;
  document.querySelector("#authMenuInfo").hidden = !stagingMode;
  if (stagingMode) {
    document.querySelector("#authUserInfo").textContent = currentProfile ? `${currentProfile.display_name || currentProfile.email} · ${isAdmin ? "Administrador" : "Ciudadano"}` : "No has iniciado sesión";
    document.querySelector("#authAction").textContent = currentProfile ? "Cerrar sesión" : "Iniciar sesión";
  }
  closeRoleMenu();
  if (navigate) showView(isAdmin ? "admin" : "inicio");
}

async function syncBackendSession() {
  if (!stagingMode) return;
  if (!supabaseConfigured) throw new Error("Staging requiere VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY.");
  currentProfile = await getCurrentProfile();
  currentRole = currentProfile?.role === "admin" ? "admin" : "citizen";
  setRole(currentRole, false);
  requests = currentProfile ? await listHistory() : [];
  renderHome(); renderAdmin(); renderHistory();
  if (!currentProfile) showView("inicio");
}

function setAuthMode(mode) {
  const register = mode === "register";
  document.querySelector("#signInForm").hidden = register;
  document.querySelector("#registerForm").hidden = !register;
  document.querySelector("#authDialogTitle").textContent = register ? "Crea tu cuenta ciudadana" : "Ingresa a tu cuenta";
  document.querySelector(".auth-dialog-copy").textContent = "Tu cuenta protege tus solicitudes y su ubicación.";
  const feedback = document.querySelector("#authFeedback");
  feedback.hidden = true;
  feedback.textContent = "";
  document.querySelectorAll("[data-auth-mode]").forEach(button => button.classList.toggle("is-active", button.dataset.authMode === mode));
}

document.querySelectorAll(".topnav [data-view]").forEach(link => link.addEventListener("click", event => { event.preventDefault(); showView(link.dataset.view); }));
document.querySelector("#historySearch").addEventListener("input", renderHistory);
document.querySelector("#historyStatus").addEventListener("change", renderHistory);
document.querySelector("#menuToggle").addEventListener("click", event => { closeRoleMenu(); const expanded = document.querySelector(".topnav").classList.toggle("open"); event.currentTarget.setAttribute("aria-expanded", String(expanded)); });
document.querySelector("#profileButton").addEventListener("click", event => {
  document.querySelector(".topnav").classList.remove("open"); document.querySelector("#menuToggle").setAttribute("aria-expanded", "false");
  const menu = document.querySelector("#roleMenu"); menu.hidden = !menu.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!menu.hidden));
  document.querySelector("#roleSwitcher").classList.toggle("open", !menu.hidden);
});
document.querySelector("#citizenRole").addEventListener("click", () => setRole("citizen"));
document.querySelector("#adminRole").addEventListener("click", () => setRole("admin"));
document.querySelectorAll("[data-auth-mode]").forEach(button => button.addEventListener("click", () => setAuthMode(button.dataset.authMode)));
document.querySelector("#authAction").addEventListener("click", async () => {
  closeRoleMenu();
  if (!currentProfile) { setAuthMode("login"); authDialog.showModal(); return; }
  try { await signOut(); currentProfile = null; requests = []; setRole("citizen", false); renderHome(); showView("inicio"); showToast("Sesión cerrada."); }
  catch (error) { showToast(error.message || "No se pudo cerrar la sesión."); }
});
document.querySelector("#signInForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try { await signIn({ email: form.get("email"), password: form.get("password") }); authDialog.close(); await syncBackendSession(); showToast("Sesión iniciada."); }
  catch (error) { showToast(error.message || "No se pudo iniciar sesión."); }
});
document.querySelector("#registerForm").addEventListener("submit", async event => {
  event.preventDefault();
  const element = event.currentTarget;
  const button = element.querySelector("button");
  if (button.disabled) return;
  const form = new FormData(element);
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Creando cuenta...";
  try {
    const result = await registerCitizen({ displayName: form.get("displayName"), email: form.get("email"), password: form.get("password") });
    element.reset();
    if (result.session) { authDialog.close(); await syncBackendSession(); showToast("Cuenta ciudadana creada."); }
    else {
      const email = form.get("email");
      const feedback = document.querySelector("#authFeedback");
      feedback.textContent = `Cuenta creada. Supabase debe enviar un correo de confirmación a ${email}. Revisa también Spam o Correo no deseado; luego vuelve aquí para iniciar sesión.`;
      feedback.hidden = false;
      element.hidden = true;
      document.querySelector("#authDialogTitle").textContent = "Revisa tu correo";
      document.querySelector(".auth-dialog-copy").textContent = "Cuando confirmes tu dirección, podrás iniciar sesión con tu correo y contraseña.";
      document.querySelectorAll("[data-auth-mode]").forEach(button => button.classList.toggle("is-active", button.dataset.authMode === "login"));
      document.querySelector('#signInForm [name="email"]').value = email;
      document.querySelector("#signInForm").hidden = false;
    }
  } catch (error) {
    const feedback = document.querySelector("#authFeedback");
    feedback.textContent = error.status === 429 ? "Se alcanzó el límite de intentos de correo. Espera un momento antes de volver a intentarlo." : (error.message || "No se pudo crear la cuenta. Revisa los datos e inténtalo de nuevo.");
    feedback.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
});
document.addEventListener("click", event => { if (!document.querySelector("#roleSwitcher").contains(event.target)) closeRoleMenu(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeRoleMenu(); });
document.querySelector("#quickRequest").addEventListener("click", () => showView("solicitar"));
document.querySelector("#homeRequest").addEventListener("click", () => showView("solicitar"));
document.querySelector("#heroTrack").addEventListener("click", () => { showView("solicitudes"); document.querySelector("#lookupCode").focus(); });
document.querySelectorAll("[data-open-brigade]").forEach(button => button.addEventListener("click", () => openRequest(button.dataset.openBrigade)));
document.querySelectorAll('input[name="brigade"]').forEach(input => input.addEventListener("change", updateSubtopics));
document.querySelector("#requestForm").addEventListener("submit", async event => {
  event.preventDefault();
  const lat = Number(document.querySelector("#requestLat").value);
  const lng = Number(document.querySelector("#requestLng").value);
  if (!pickedPoint || !Number.isFinite(lat) || !Number.isFinite(lng)) return showToast("Marca en el mapa el lugar aproximado antes de enviar.");
  const brigade = brigades[selectedBrigade()];
  let item;
  const requestData = { brigade_key: selectedBrigade(), brigade_name: brigade.label, subtopic: document.querySelector("#requestSubtopic").value, description: document.querySelector("#requestDescription").value.trim(), citizen_name: document.querySelector("#requestName").value.trim(), latitude: lat, longitude: lng, reference: document.querySelector("#requestPlace").value.trim() };
  stopRequestLocationWatch();
  try {
    if (stagingMode) { item = await createRequest(requestData); await syncBackendSession(); }
    else { item = { code: generateCode(), lat, lng, reference: requestData.reference, category: brigade.label, service: [brigade.label, requestData.subtopic], description: requestData.description, name: requestData.citizen_name, status: "received", createdAt: new Date().toISOString(), provider: "", date: "", dateLabel: "", place: "", demo: true }; requests.unshift(item); saveRequests(); renderHome(); renderHistory(); }
  } catch (error) { showToast(error.message || "No se pudo registrar la solicitud."); return; }
  document.querySelector("#ticketCode").textContent = item.code;
  document.querySelector("#successTitle").textContent = "Solicitud recibida.";
  document.querySelector("#successMessage").textContent = `Registramos “${item.service[1]}”. Aún no es una cita: guarda tu código y consulta si un proveedor confirma la atención.`;
  document.querySelector("#requestFormView").hidden = true; document.querySelector("#successView").hidden = false;
});
document.querySelector("#doneButton").addEventListener("click", async () => { const code = document.querySelector("#ticketCode").textContent; dialog.close(); showView("solicitudes"); document.querySelector("#lookupCode").value = code; const item = requests.find(row => row.code === code); renderLookup(item); });
document.querySelector("#lookupForm").addEventListener("submit", async event => { event.preventDefault(); const code = document.querySelector("#lookupCode").value.trim().toUpperCase(); try { renderLookup(stagingMode ? await findMyRequestByCode(code) : requests.find(item => item.code === code)); } catch (error) { showToast(error.message || "No se pudo consultar el código."); } });
document.querySelector("#openCoordinator").addEventListener("click", () => showView("coordinar"));
document.querySelector("#closeCoordinator").addEventListener("click", () => showView("admin"));
document.querySelector("#scheduleForm").addEventListener("submit", async event => {
  event.preventDefault();
  const item = requests.find(row => row.code === document.querySelector("#scheduleTicket").value);
  if (!item) return showToast("No encontramos la solicitud seleccionada.");
  const date = new Date(document.querySelector("#visitDate").value);
  if (Number.isNaN(date.getTime()) || date <= new Date()) return showToast("Selecciona una fecha futura para la visita.");
  const providerName = document.querySelector("#providerName").value.trim(); const attentionPlace = document.querySelector("#visitPlace").value.trim();
  try {
    if (stagingMode) { await respondToRequest(item.id, { status: "scheduled", providerName, scheduledFor: date.toISOString(), attentionPlace }); await syncBackendSession(); }
    else { item.provider = providerName; item.date = date.toISOString(); item.dateLabel = date.toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }); item.place = attentionPlace; item.status = "scheduled"; item.confirmedAt = new Date().toISOString(); item.demo = true; saveRequests(); renderHome(); renderPending(); renderAdmin(); renderHistory(); }
    document.querySelector("#scheduleForm").reset(); document.querySelector("#scheduleForm").hidden = true; showToast(stagingMode ? "Respuesta registrada." : "Respuesta guardada en este navegador; no se notificó a un proveedor.");
  } catch (error) { showToast(error.message || "No se pudo registrar la confirmación."); }
});
document.querySelector("#resetDemo")?.addEventListener("click", () => { if (!confirm("¿Borrar las solicitudes guardadas en este navegador?")) return; requests = []; saveRequests(); renderHome(); renderPending(); document.querySelector("#lookupResult").innerHTML = ""; showToast("Solicitudes de demostración eliminadas."); });
document.querySelector("#shareButton").addEventListener("click", async () => { const text = "CercaActiva: solicita apoyo comunitario y sigue la respuesta de las brigadas."; try { if (navigator.share) await navigator.share({ title: "CercaActiva", text, url: location.href }); else if (navigator.clipboard) { await navigator.clipboard.writeText(text); showToast("Enlace copiado para compartir."); } } catch (_) {} });
document.querySelectorAll(".plan-interest").forEach(button => button.addEventListener("click", () => {
  try { localStorage.setItem("cercaactiva-plan-interest-v1", JSON.stringify({ plan: button.dataset.plan, selectedAt: new Date().toISOString() })); } catch (_) {}
  showToast(`Plan ${button.dataset.plan}: selección guardada en este navegador. Aún no se procesa ningún pago.`);
}));
document.querySelector("#locateMe").addEventListener("click", startRequestLocationWatch);
document.querySelector("#overviewLocateMe").addEventListener("click", startOverviewLocationWatch);
dialog.addEventListener("close", stopRequestLocationWatch);

function showToast(message) { const toast = document.querySelector("#toast"); toast.textContent = message; toast.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 3300); }
renderHome();
initOverviewMap();
setRole(currentRole, false);
if (stagingMode) {
  document.querySelector(".prototype-note").style.display = "none";
  document.querySelector(".admin-heading .eyebrow").textContent = "ESPACIO DE ADMINISTRACIÓN";
  document.querySelector(".coordinator-notice").textContent = "Las respuestas registradas no envían notificaciones automáticas a brigadas ni familias.";
  document.querySelector("#scheduleForm h3").textContent = "Registrar confirmación del proveedor";
  document.querySelector("#scheduleForm > p").textContent = "Al guardar, el historial registrará proveedor, fecha y lugar.";
  document.querySelector("#scheduleForm > .button").textContent = "Guardar confirmación";
  document.querySelectorAll(".help-items details")[1].querySelector("p").textContent = "Con tu sesión, abre Historial completo para revisar tus casos. El administrador autorizado ve la bandeja de su entidad.";
  if (!supabaseConfigured || !import.meta.env.VITE_API_BASE_URL) showToast("Staging sin configurar: completa las variables de Supabase y la URL de API.");
  else {
    syncBackendSession().then(() => { if (currentRole === "admin" && currentProfile) showView("admin"); }).catch(error => showToast(error.message || "No se pudo conectar con staging."));
    supabase.auth.onAuthStateChange(() => { setTimeout(() => syncBackendSession().catch(error => showToast(error.message || "No se pudo actualizar la sesión.")), 0); });
  }
} else if (currentRole === "admin") showView("admin");
