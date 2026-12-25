/* ------------------------ Nota de examen (DGT) ------------------------ */

// Desactivada mientras la web de la DGT no funcione. Para activarla: true.
let dgtNotesEnabled = false;

const DGT_NOTES_URL = 'https://sedeapl.dgt.gob.es/WEB_NOTP_CONSULTA/consultaNota.faces';

function normalizeDni(value) {
  return String(value == null ? '' : value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9);
}

function isValidDni(value) {
  return /^([0-9]{8}|[XYZ][0-9]{7})[A-Z]$/.test(value);
}

function dgtDate(iso) {
  const parts = String(iso || '').split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : '';
}

/**
 * Se ejecuta DENTRO de la página de la DGT (la app Android la inyecta como
 * texto): no puede usar nada del resto de la aplicación. Rellena los campos
 * localizándolos por su etiqueta y devuelve cuántos ha rellenado. No envía.
 */
function dgtAutofill(data) {
  const controls = Array.from(document.querySelectorAll('input, select'))
    .filter((el) => ['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio'].indexOf(el.type) === -1);
  const used = [];
  const describe = (el) => {
    const labels = Array.from(el.labels || []).map((l) => l.textContent).join(' ');
    return [labels, el.id, el.name, el.title, el.placeholder, el.getAttribute('aria-label')].join(' ').toLowerCase();
  };
  const find = (pattern, wanted) => controls.find((el) => used.indexOf(el) === -1 && (!wanted || el.tagName === wanted) && pattern.test(describe(el)));
  const set = (el, value) => {
    if (!el) return false;
    el.value = value;
    used.push(el);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  const dateValue = (el, iso, text) => (el && el.type === 'date' ? iso : text);
  let filled = 0;
  const birth = find(/nacim/, 'INPUT');
  if (set(birth, dateValue(birth, data.birthDate, data.birthText))) filled += 1;
  const exam = find(/examen/, 'INPUT');
  if (set(exam, dateValue(exam, data.examDate, data.examText))) filled += 1;
  if (set(find(/nif|nie|dni/, 'INPUT'), data.dni)) filled += 1;
  const select = find(/clase|permiso/, 'SELECT');
  if (select) {
    const clean = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const target = clean(data.permit);
    const options = Array.from(select.options);
    const option = options.find((o) => clean(o.value) === target || clean(o.text) === target) ||
      options.find((o) => clean(String(o.text).split(/[\s\-(]/)[0]) === target);
    if (option && set(select, option.value)) filled += 1;
  }
  return filled;
}

function examNotesButtonHtml(id) {
  return '<button type="button" class="btn soft" data-action="exam-notes" data-id="' + esc(id) + '"' +
    (dgtNotesEnabled ? '' : ' disabled') + '>' + icon('search') + (dgtNotesEnabled ? 'Nota Examen' : 'Nota Examen (no disponible)') + '</button>';
}

function openExamNotesModal(id) {
  const s = studentById(id);
  if (!s || !dgtNotesEnabled) return;
  openModal(
    '<div class="modal-head"><h2>Nota Examen</h2>' +
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
    '<p class="modal-message">Consulta en la DGT la nota de ' + esc(s.name) + '. Necesita conexión a internet.</p>' +
    '<form id="dgt-form" data-id="' + esc(s.id) + '">' +
    '<label class="field"><span>DNI / NIE *</span><input type="text" name="dni" required maxlength="12" autocomplete="off" placeholder="12345678Z" value="' + esc(s.dni || '') + '"></label>' +
    '<label class="field"><span>Permiso que quiere ver</span><select name="permit">' +
    permitOptions(s.permit).map((p) => '<option value="' + esc(p) + '"' + (s.permit === p ? ' selected' : '') + '>' + esc(p) + '</option>').join('') +
    '</select></label>' +
    '<div class="form-grid">' +
    '<label class="field"><span>Fecha de nacimiento *</span><input type="date" name="birthDate" required max="' + todayISO() + '" value="' + esc(s.birthDate || '') + '"></label>' +
    '<label class="field"><span>Fecha del examen *</span><input type="date" name="examDate" required max="' + todayISO() + '" value="' + todayISO() + '"></label>' +
    '</div>' +
    '<div class="modal-actions"><span class="spacer"></span>' +
    '<button type="button" class="btn ghost" data-action="close-modal">Cancelar</button>' +
    '<button type="submit" class="btn primary">Consultar en la DGT</button></div>' +
    '</form>',
    { label: 'Nota Examen' }
  );
}

function onExamNotesSubmit(form) {
  const s = studentById(form.dataset.id);
  if (!s) return;
  const fd = new FormData(form);
  const dni = normalizeDni(fd.get('dni'));
  if (!isValidDni(dni)) {
    toast('Revisa el DNI / NIE: 8 números y una letra, o X/Y/Z, 7 números y una letra.', 'error');
    return;
  }
  const birthDate = String(fd.get('birthDate') || '');
  const examDate = String(fd.get('examDate') || '');
  if (!birthDate || !examDate) {
    toast('Indica la fecha de nacimiento y la del examen.', 'error');
    return;
  }
  const previous = { dni: s.dni, birthDate: s.birthDate };
  s.dni = dni;
  s.birthDate = birthDate;
  if (!commitState(() => { Object.assign(s, previous); })) return;
  const data = {
    dni,
    permit: String(fd.get('permit') || s.permit),
    birthDate,
    birthText: dgtDate(birthDate),
    examDate,
    examText: dgtDate(examDate)
  };
  const summary = 'DNI ' + data.dni + ' · Permiso ' + data.permit + ' · Nacimiento ' + data.birthText + ' · Examen ' + data.examText;

  if (window.AndroidApp && typeof window.AndroidApp.openDgtNotes === 'function') {
    closeModal(false);
    const script = '(' + dgtAutofill.toString() + ')(' + JSON.stringify(data) + ')';
    if (!window.AndroidApp.openDgtNotes(DGT_NOTES_URL, script, summary)) toast('No se pudo abrir la web de la DGT.', 'error');
    return;
  }

  // Un navegador no permite rellenar otra web: se muestran los datos para copiarlos.
  openModal(
    '<div class="modal-head"><h2>Datos para la DGT</h2>' +
    '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
    '<p class="modal-message">En el navegador hay que escribirlos en la web de la DGT. En la app de Android se rellenan solos.</p>' +
    '<dl class="dgt-data">' +
    [['DNI / NIE', data.dni], ['Permiso', data.permit], ['Fecha de nacimiento', data.birthText], ['Fecha del examen', data.examText]]
      .map((row) => '<dt>' + row[0] + '</dt><dd>' + esc(row[1]) + '</dd>').join('') +
    '</dl>' +
    '<div class="modal-actions"><span class="spacer"></span>' +
    '<a class="btn primary" href="' + DGT_NOTES_URL + '" target="_blank" rel="noopener">Abrir web de la DGT</a></div>',
    { label: 'Datos para la DGT' }
  );
}
