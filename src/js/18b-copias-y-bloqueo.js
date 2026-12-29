/* ------------------ Copia automática y bloqueo (Android) ------------------ */

const AUTO_BACKUP_PREFIX = 'evaluacion-practicas-auto-';

function autoBackupStatus() {
  try {
    if (window.AndroidAutoBackup) return JSON.parse(window.AndroidAutoBackup.status());
  } catch (err) {
    console.warn('No se pudo leer el estado de la copia automática.', err);
  }
  return null;
}

/** Guarda una copia en la carpeta elegida si ya toca. Las copias manuales no se tocan. */
function runAutoBackup(force) {
  const status = autoBackupStatus();
  if (!status || !status.folder) return false;
  /* Sin alumnos no se copia: unas copias vacías desplazarían a las buenas. */
  if (storageBlocked || !state.students.length) return false;
  const every = (state.settings.autoBackupDays || 7) * 86400000;
  if (!force && status.lastAt && Date.now() - status.lastAt < every - 3600000) return false;
  const now = new Date();
  const name = AUTO_BACKUP_PREFIX + localISO(now) + '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + '.json';
  let ok = false;
  try {
    ok = window.AndroidAutoBackup.write(name, serializeData(backupPayload())) === true;
  } catch (err) {
    console.warn('No se pudo hacer la copia automática.', err);
  }
  if (ok) {
    state.settings.lastBackupAt = now.toISOString();
    saveState();
  } else {
    toast('No se pudo hacer la copia automática. Vuelve a elegir la carpeta en Ajustes.', 'error');
  }
  return ok;
}

/* Contrato con el puente nativo Android. */
window.rumboAutoBackupFolder = function (status) {
  if (status === 'ok') {
    if (runAutoBackup(true)) toast('Copia automática activada y primera copia guardada');
    else toast('Carpeta guardada');
  } else if (status === 'error') {
    toast('No se puede guardar en esa carpeta. Elige otra.', 'error');
  }
  render();
};

window.rumboLockResult = function (enabled, message) {
  if (message) toast(message, enabled ? undefined : 'error');
  render();
};

function securitySettingsHtml() {
  let html = '';
  const status = autoBackupStatus();
  if (status) {
    const days = state.settings.autoBackupDays || 7;
    html += '<section class="panel" id="auto-backup-panel">' +
      sectionHead('Copia automática', '', '', 'Se hace sola al abrir la app') +
      (status.folder
        ? '<p class="panel-text">Carpeta: <strong>' + esc(status.folder) + '</strong><br>' +
          (status.lastAt ? 'Última: ' + esc(fmtDate(localISO(new Date(status.lastAt)), 'full')) : 'Todavía sin copias') + '</p>' +
          '<label class="field"><span>Cada cuánto</span><select data-auto-days>' +
          [[1, 'Cada día'], [7, 'Cada semana']].map(([v, l]) => '<option value="' + v + '"' + (days === v ? ' selected' : '') + '>' + l + '</option>').join('') +
          '</select></label>' +
          '<div class="btn-row"><button type="button" class="btn ghost" data-action="auto-backup-choose">Cambiar carpeta</button>' +
          '<button type="button" class="btn ghost" data-action="auto-backup-off">Desactivar</button></div>'
        : '<div class="btn-row"><button type="button" class="btn primary" data-action="auto-backup-choose">Elegir carpeta y activar</button></div>') +
      '<p class="hint">Guarda las 8 copias automáticas más recientes y nunca borra las que haces tú. Llevan datos personales sin cifrar. Para no perderlas si pierdes el móvil, pásalas de vez en cuando a otro sitio.</p>' +
      '</section>';
  }
  if (window.AndroidLock) {
    const enabled = window.AndroidLock.isEnabled();
    const available = window.AndroidLock.isAvailable();
    html += '<section class="panel" id="lock-panel">' +
      sectionHead('Bloqueo de la app', '', '', 'Con la huella, PIN o patrón del móvil') +
      (available
        ? '<p class="panel-text">' + (enabled ? 'Activado: se pide al abrir la app y tras un minuto fuera.' : 'Desactivado.') + '</p>' +
          '<div class="btn-row"><button type="button" class="btn ' + (enabled ? 'ghost' : 'primary') + '" data-action="toggle-lock">' + (enabled ? 'Desactivar bloqueo' : 'Activar bloqueo') + '</button></div>'
        : '<p class="panel-text">Para usarlo, pon antes un PIN, patrón o huella en los ajustes del móvil.</p>') +
      '</section>';
  }
  return html;
}

