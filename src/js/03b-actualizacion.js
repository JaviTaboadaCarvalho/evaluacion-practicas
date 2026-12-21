/* ------------------------ Actualizaciones ---------------------- */

// Repositorio de GitHub desde el que se publican los APK (GitHub Releases).
const UPDATE_REPO = 'JaviTaboadaCarvalho/evaluacion-practicas';
const UPDATE_RELEASES_URL = 'https://github.com/JaviTaboadaCarvalho/evaluacion-practicas/releases/latest';

// Estado de la última comprobación/descarga (se pinta en Ajustes).
let updateStatus = { state: 'idle', message: '', progress: 0 };
let updateCheckWasManual = false;
let lastUpdateToastKey = '';

function hasNativeUpdater() {
  return Boolean(window.AndroidUpdater && typeof window.AndroidUpdater.check === 'function');
}

function installedVersionName() {
  if (hasNativeUpdater() && typeof window.AndroidUpdater.getVersionName === 'function') {
    try {
      const value = String(window.AndroidUpdater.getVersionName() || '').trim();
      if (value) return value;
    } catch (err) {
      /* Se usa la versión compilada en la web. */
    }
  }
  return APP_VERSION_NAME;
}

function installedVersionCode() {
  if (hasNativeUpdater() && typeof window.AndroidUpdater.getVersionCode === 'function') {
    try {
      const value = Number(window.AndroidUpdater.getVersionCode());
      if (value > 0) return value;
    } catch (err) {
      /* Se usa la versión compilada en la web. */
    }
  }
  return APP_VERSION_CODE;
}

function isUpdateBusy() {
  const state = updateStatus && updateStatus.state;
  return state === 'checking' || state === 'downloading' || state === 'permission' || state === 'installing';
}

function updateStatusInfo() {
  const status = updateStatus || {};
  const state = String(status.state || 'idle');
  const progress = clamp(Math.round(Number(status.progress) || 0), 0, 100);
  const rawMessage = String(status.message || '').slice(0, 300);
  if (state === 'idle') {
    return { state: state, text: 'Comprobación automática al iniciar la app.', progress: 0, showBar: false };
  }
  let text = rawMessage;
  if (state === 'downloading' && progress > 0 && text.indexOf(progress + '%') === -1) {
    text += ' (' + progress + '%)';
  }
  return { state: state, text: text, progress: progress, showBar: state === 'downloading' };
}

function updateStatusHtml() {
  const info = updateStatusInfo();
  const iconName = info.state === 'error' || info.state === 'unsupported' || info.state === 'permission'
    ? 'alert'
    : (info.state === 'up-to-date' || info.state === 'installed' ? 'check' : 'refresh');
  let html =
    '<div class="update-status-line ' + esc(info.state) + '">' +
    icon(iconName) +
    '<span>' + esc(info.text) + '</span>' +
    '</div>';
  if (info.state === 'unsupported') {
    html += '<a class="update-link" href="' + UPDATE_RELEASES_URL + '" target="_blank" rel="noopener noreferrer">Abrir GitHub Releases</a>';
  }
  if (info.showBar) {
    html += '<div class="update-progress"><span style="width:' + info.progress + '%"></span></div>';
  }
  return html;
}

function paintUpdateStatus() {
  const box = $('#update-status');
  if (box) box.innerHTML = updateStatusHtml();
  const button = $('[data-action="check-update"]');
  if (button) button.disabled = isUpdateBusy();
}

function checkForAppUpdate(options) {
  const opts = options || {};
  const manual = Boolean(opts.manual);
  if (isUpdateBusy()) return false;
  if (!hasNativeUpdater()) {
    if (manual) {
      updateCheckWasManual = true;
      window.rumboUpdateStatus(
        'unsupported',
        'La actualización automática solo está disponible en la app Android. Descarga la última versión desde GitHub Releases.',
        0
      );
    }
    return false;
  }
  updateCheckWasManual = manual;
  lastUpdateToastKey = '';
  updateStatus = {
    state: 'checking',
    message: manual ? 'Buscando actualizaciones…' : 'Comprobando si hay una versión nueva…',
    progress: 0
  };
  paintUpdateStatus();
  try {
    window.AndroidUpdater.check(manual);
    return true;
  } catch (err) {
    window.rumboUpdateStatus('error', 'No se pudo iniciar la comprobación de actualizaciones.', 0);
    return false;
  }
}

function startAutoUpdateCheck() {
  if (!hasNativeUpdater()) return false;
  if (isUpdateBusy()) return false;
  return checkForAppUpdate({ manual: false });
}

/* Contrato con el puente nativo Android: no cambiar este nombre. */
window.rumboUpdateStatus = function (state, message, progress) {
  const allowed = ['checking', 'downloading', 'up-to-date', 'error', 'permission', 'installing', 'installed', 'cancelled', 'unsupported'];
  const nextState = allowed.indexOf(String(state)) !== -1 ? String(state) : 'error';
  const text = String(message == null ? '' : message).trim().slice(0, 300) || 'No se pudo completar la actualización.';
  const pct = clamp(Math.round(Number(progress) || 0), 0, 100);
  const manual = updateCheckWasManual;
  updateStatus = { state: nextState, message: text, progress: pct };
  paintUpdateStatus();

  const shouldToast =
    nextState === 'downloading' ||
    nextState === 'permission' ||
    nextState === 'installing' ||
    nextState === 'installed' ||
    manual;
  if (shouldToast) {
    const key = nextState + '|' + text;
    if (key !== lastUpdateToastKey) {
      lastUpdateToastKey = key;
      const type = nextState === 'error' || nextState === 'unsupported' || nextState === 'permission' ? 'error' : '';
      toast(text, type);
    }
  }
  if (nextState === 'up-to-date' || nextState === 'error' || nextState === 'installed' || nextState === 'cancelled' || nextState === 'unsupported') {
    updateCheckWasManual = false;
  }
  return updateStatus;
};
