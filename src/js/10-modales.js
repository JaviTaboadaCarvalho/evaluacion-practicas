/* --------------------------- Modales -------------------------- */

let modalHasEntry = false;
let pendingModalPops = 0;
let queuedNavigation = null;
let queuedNavTimer = null;
let lastFocusedElement = null;
let reportPreviewUrl = '';
let reportPngBlob = null;
let reportPngName = '';
let reportPngTitle = '';

function isModalOpen() {
  const root = $('#modal-root');
  return !!root && root.innerHTML.trim() !== '';
}

function pushModalEntry() {
  if (modalHasEntry || pendingModalPops > 0) return;
  try {
    history.pushState({ rumboModal: true }, '', location.hash);
    modalHasEntry = true;
  } catch (err) {
    modalHasEntry = false;
  }
}

function popModalEntry() {
  if (!modalHasEntry) return;
  modalHasEntry = false;
  pendingModalPops += 1;
  try {
    history.back();
  } catch (err) {
    pendingModalPops = Math.max(0, pendingModalPops - 1);
  }
}

function restoreModalFocus() {
  const el = lastFocusedElement;
  lastFocusedElement = null;
  if (el && document.documentElement.contains(el) && typeof el.focus === 'function') {
    try {
      el.focus({ preventScroll: true });
    } catch (err) {
      try { el.focus(); } catch (inner) { /* sin foco disponible */ }
    }
  }
}

function openModal(html, opts) {
  const options = opts || {};
  if (confirmResolver) {
    const resolve = confirmResolver;
    confirmResolver = null;
    resolve(false);
  }
  if (!isModalOpen()) lastFocusedElement = document.activeElement;
  const root = $('#modal-root');
  root.innerHTML =
    '<div class="modal-backdrop" data-backdrop="1">' +
    '<div class="modal' + (options.small ? ' small' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(options.label || 'Diálogo') + '">' +
    html +
    '</div></div>';
  document.body.classList.add('modal-open');
  pushModalEntry();
  setTimeout(() => {
    const modal = root.querySelector('.modal');
    if (!modal) return;
    const focusable = modal.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
    const fallback = modal.querySelector('button:not([disabled])');
    if (focusable) focusable.focus();
    else if (fallback) fallback.focus();
  }, 70);
}

function closeModal(result, fromHistory) {
  const wasOpen = isModalOpen();
  if (confirmResolver) {
    const resolve = confirmResolver;
    confirmResolver = null;
    resolve(Boolean(result));
  }
  const root = $('#modal-root');
  if (root) root.innerHTML = '';
  if (reportPreviewUrl) {
    try { URL.revokeObjectURL(reportPreviewUrl); } catch (err) { /* sin URL que liberar */ }
    reportPreviewUrl = '';
  }
  reportPngBlob = null;
  document.body.classList.remove('modal-open');
  if (fromHistory) modalHasEntry = false;
  else popModalEntry();
  if (wasOpen) restoreModalFocus();
}

function confirmDialog(opts) {
  const options = Object.assign(
    { title: '¿Estás seguro?', message: '', confirmText: 'Aceptar', cancelText: 'Cancelar', danger: false },
    opts || {}
  );
  return new Promise((resolve) => {
    if (confirmResolver) {
      const previous = confirmResolver;
      confirmResolver = null;
      previous(false);
    }
    openModal(
      '<div class="modal-head"><h2>' + esc(options.title) + '</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
        '<p class="modal-message">' + esc(options.message) + '</p>' +
        '<div class="modal-actions">' +
        '<button type="button" class="btn ghost" data-action="modal-cancel">' + esc(options.cancelText) + '</button>' +
        '<button type="button" class="btn ' + (options.danger ? 'danger' : 'primary') + '" data-action="modal-confirm">' + esc(options.confirmText) + '</button>' +
        '</div>',
      { small: true, label: options.title }
    );
    confirmResolver = resolve;
  });
}


/* ============================================================
   EVALUACIÓN PRÁCTICAS — Vistas principales
   ============================================================ */

const NAV_ITEMS = [
  { path: 'inicio', label: 'Inicio', icon: 'home' },
  { path: 'alumnos', label: 'Alumnos', icon: 'users' },
  { path: 'evaluar', label: 'Evaluar', icon: 'clipboard' },
  { path: 'lugares', label: 'Lugares', icon: 'mapPin' },
  { path: 'examinadores', label: 'Examinadores', tabLabel: 'Examin.', icon: 'user' },
  { path: 'ajustes', label: 'Ajustes', icon: 'settings' }
];

function navIsActive(route, path) {
  if (path === 'inicio') return route.path === 'inicio';
  if (path === 'alumnos') return route.path === 'alumnos' || route.path === 'alumno';
  if (path === 'evaluar') return route.path === 'evaluar' || route.path === 'evaluacion' || route.path === 'simulacion';
  return route.path === path;
}

function shell(content, route) {
  const school = state.settings.schoolName || '';
  const instructor = state.settings.instructorName || '';
  const lastBackup = state.settings.lastBackupAt;
  const backupText = lastBackup ? 'Copia: ' + fmtDate(lastBackup, 'full') : 'Sin copia todavía';
  const schoolCard = school || instructor
    ? '<div class="side-school">' + esc(school || 'Mi autoescuela') + (instructor ? '<span>' + esc(instructor) + '</span>' : '') + '</div>'
    : '<a class="side-school side-school-empty" href="#/ajustes">Configura tu autoescuela<span>Nombre y profesor</span></a>';

  const nav = NAV_ITEMS.map(
    (item) =>
      '<a class="side-link' + (navIsActive(route, item.path) ? ' active' : '') + '" href="#/' + item.path + '">' +
      icon(item.icon) +
      '<span>' + item.label + '</span>' +
      '</a>'
  ).join('');

  const tabs = NAV_ITEMS.map(
    (item) =>
      '<a class="tab' + (navIsActive(route, item.path) ? ' active' : '') + '" href="#/' + item.path + '" aria-label="' + esc(item.label) + '">' +
      icon(item.icon) +
      '<span aria-hidden="true">' + esc(item.tabLabel || item.label) + '</span>' +
      '</a>'
  ).join('');

  return (
    '<div class="app">' +
    '<aside class="sidebar">' +
    '<a class="brand" href="#/inicio">' + logoMark() +
    '<span class="brand-text"><strong>Evaluación</strong><small>Prácticas</small></span></a>' +
    schoolCard +
    '<nav class="side-nav" aria-label="Navegación principal">' + nav + '</nav>' +
    '<div class="side-spacer"></div>' +
    '<div class="side-backup">' +
    '<div class="side-backup-title">' + icon('shield') + 'Tus datos</div>' +
    '<p>' + esc(backupText) + '</p>' +
    '<button type="button" class="btn sm soft full" data-action="export">' + icon('download') + 'Descargar copia</button>' +
    '</div>' +
    '<div class="side-foot">Evaluación Prácticas v' + esc(APP_VERSION_NAME) + ' · Datos en este dispositivo</div>' +
    '</aside>' +
    '<div class="content">' +
    '<header class="topbar">' +
    '<a class="brand mobile-brand" href="#/inicio">' + logoMark() +
    '<span class="brand-text"><strong>Evaluación</strong><small>Prácticas</small></span></a>' +
    '<div class="topbar-actions">' +
    '<span class="today-label">' + esc(fmtDate(todayISO(), 'long')) + '</span>' +
    '<a class="btn primary sm" href="#/evaluar">' + icon('plus') + '<span>Evaluar</span></a>' +
    '</div>' +
    '</header>' +
    '<main class="view" id="view">' + content + '</main>' +
    '</div>' +
    '</div>' +
    '<nav class="tabbar" aria-label="Navegación">' + tabs + '</nav>' +
    voiceButtonHtml(content.indexOf('eval-dock') !== -1)
  );
}

function pageHead(title, subtitle, actions) {
  return (
    '<div class="page-head">' +
    '<div><h1>' + esc(title) + '</h1>' + (subtitle ? '<p class="page-sub">' + subtitle + '</p>' : '') + '</div>' +
    (actions ? '<div class="page-actions">' + actions + '</div>' : '') +
    '</div>'
  );
}

function statCard(iconName, value, label, meta, tone) {
  return (
    '<div class="stat-card">' +
    '<div class="stat-icon ' + (tone || '') + '">' + icon(iconName) + '</div>' +
    '<div class="stat-body"><div class="stat-value">' + esc(value) + '</div><div class="stat-label">' + esc(label) + '</div>' +
    (meta ? '<div class="stat-meta">' + esc(meta) + '</div>' : '') + '</div>' +
    '</div>'
  );
}

