/* ---------------------------- Ajustes ------------------------- */

function recoveryText() {
  try {
    return localStorage.getItem(RECOVERY_KEY) || '';
  } catch (err) {
    return '';
  }
}

function viewSettings() {
  const lastBackup = state.settings.lastBackupAt;
  const totalStudents = state.students.length;
  const totalEvals = state.evaluations.length;

  return {
    title: 'Ajustes',
    html:
      pageHead('Ajustes', 'Personaliza la app y protege tus datos.', '') +
      '<section class="panel">' +
      sectionHead('Tu autoescuela', '', '', 'Aparecerá en la cabecera de la app') +
      '<form id="settings-form">' +
      '<div class="form-grid">' +
      '<label class="field"><span>Nombre de la autoescuela</span><input type="text" name="schoolName" maxlength="80" placeholder="Ej. Autoescuela El Volante" value="' + esc(state.settings.schoolName) + '"></label>' +
      '<label class="field"><span>Tu nombre</span><input type="text" name="instructorName" maxlength="60" placeholder="Ej. Carlos" value="' + esc(state.settings.instructorName) + '"></label>' +
      '</div>' +
      '<div class="field"><span>Tema</span><div class="theme-options">' +
      [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([value, label]) =>
        '<label class="theme-opt"><input type="radio" name="theme" value="' + value + '"' + ((state.settings.theme || 'auto') === value ? ' checked' : '') + '><span>' + label + '</span></label>'
      ).join('') +
      '</div></div>' +
      '<div class="form-actions"><button type="submit" class="btn primary">Guardar ajustes</button></div>' +
      '</form>' +
      '</section>' +
      '<section class="panel">' +
      sectionHead('Copia de seguridad', '', '', 'Todo se guarda en este dispositivo. Exporta a menudo.') +
      '<div class="data-row">' +
      '<div class="data-icon">' + icon('database') + '</div>' +
      '<div class="data-main"><strong>' + plural(totalStudents, 'alumno', 'alumnos') + ' · ' + plural(totalEvals, 'evaluación', 'evaluaciones') + '</strong>' +
      '<span>' + (lastBackup ? 'Última copia: ' + fmtDate(lastBackup, 'full') : 'Todavía no has hecho ninguna copia') + '</span></div>' +
      '</div>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn primary" data-action="export">' + icon('download') + 'Descargar copia</button>' +
      '<button type="button" class="btn ghost" data-action="import">' + icon('upload') + 'Restaurar copia</button>' +
      '<input type="file" id="import-file" accept=".json,application/json" hidden>' +
      '</div>' +
      '<p class="hint">La copia incluye alumnos, evaluaciones, simulaciones, lugares, examinadores, ajustes y rutas GPS. Restaurarla sustituye los datos actuales.</p>' +
      (recoveryText() ? '<p class="hint">Hay una copia de recuperación de unos datos que no se pudieron leer.</p>' +
        '<div class="btn-row"><button type="button" class="btn ghost" data-action="export-recovery">' + icon('download') + 'Exportar copia de recuperación</button></div>' : '') +
      '</section>' +
      securitySettingsHtml() +
      '<section class="panel">' +
      sectionHead('Datos de ejemplo', '', '', 'Para probar la app sin riesgo') +
      '<p class="panel-text">Carga una autoescuela ficticia con alumnos y evaluaciones para ver cómo funcionan las estadísticas y las recomendaciones.</p>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn soft" data-action="load-demo">' + icon('sparkles') + 'Cargar datos de ejemplo</button>' +
      '<button type="button" class="btn ghost danger-text" data-action="clear-data">' + icon('trash') + 'Borrar todos los datos</button>' +
      '</div>' +
      '</section>' +
      '<section class="panel" id="update-panel">' +
      sectionHead('Actualizaciones', '', '', 'Se comprueba automáticamente al iniciar la app') +
      '<p class="panel-text">Versión instalada: <strong>v' + esc(installedVersionName()) + '</strong></p>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn primary" data-action="check-update"' + (isUpdateBusy() ? ' disabled' : '') + '>' + icon('refresh') + 'Buscar actualización</button>' +
      '</div>' +
      '<div id="update-status" class="update-status" aria-live="polite">' + updateStatusHtml() + '</div>' +
      '</section>' +
      '<section class="panel about">' +
      '<div class="about-logo">' + logoMark() + '</div>' +
      '<div><strong>Evaluación Prácticas</strong><p>Versión ' + esc(APP_VERSION_NAME) + ' · Funciona sin conexión una vez cargada. Sin cuentas, sin publicidad y sin enviar datos a ningún servidor.</p>' +
      '<p class="tiny">Los datos viven en el almacenamiento del navegador de este dispositivo. Si borras los datos del navegador o desinstalas la app, se perderán: descarga una copia de vez en cuando.</p></div>' +
      '</section>'
  };
}

