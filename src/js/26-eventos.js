/* ---------------------------- Eventos -------------------------- */

function unsavedDraftMessage() {
  if (draftDirty && draft) return 'Tienes una evaluación sin guardar. Si sales ahora, se perderán los cambios.';
  if (examDirty && examDraft) return 'Tienes una simulación sin guardar. Si sales ahora, se perderán las faltas marcadas.';
  return '';
}

function syncExamField(target) {
  if (!examDraft || !target.matches('[data-exam-field]')) return false;
  const field = target.dataset.examField;
  if (field !== 'date' && field !== 'notes' && field !== 'examinerId') return false;
  examDraft[field] = target.value;
  examDirty = true;
  return true;
}

function discardUnsavedDrafts() {
  stopRouteTracking({ silent: true, refresh: false });
  resetDrafts();
  routeLive = { state: 'idle', message: '' };
  persistDrafts();
}

async function onClick(event) {
  const target = event.target;

  const external = target.closest('a[data-external-link]');
  if (external) {
    openExternalLink(external, event);
    return;
  }

  if (target.matches('[data-backdrop]')) {
    closeModal(false);
    return;
  }

  const scoreBtn = target.closest('[data-score]');
  if (scoreBtn && draft) {
    event.preventDefault();
    const row = scoreBtn.closest('[data-skill]');
    const id = row.dataset.skill;
    const value = Number(scoreBtn.dataset.score);
    if (draft.scores[id] === value) delete draft.scores[id];
    else draft.scores[id] = value;
    draftDirty = true;
    paintScoreRow(row);
    updateEvalSummary();
    return;
  }

  const examStep = target.closest('[data-exam-step]');
  if (examStep && examDraft) {
    event.preventDefault();
    const row = examStep.closest('[data-exam-fault]');
    setExamFault(examStep.dataset.fault, examStep.dataset.sev, Number(examStep.dataset.examStep));
    paintExamRow(row);
    updateExamSummary();
    return;
  }

  const catAction = target.closest('[data-cat-action]');
  if (catAction && draft) {
    event.preventDefault();
    if (catAction.dataset.catAction === 'all-good') setCategory(catAction.dataset.cat, 2);
    else setCategory(catAction.dataset.cat, null);
    return;
  }

  const tipBtn = target.closest('[data-tip-toggle]');
  if (tipBtn) {
    event.preventDefault();
    const wrap = tipBtn.closest('.score-name');
    const tip = wrap ? wrap.querySelector('.skill-tip') : null;
    if (tip) {
      const open = tip.hidden;
      tip.hidden = !open;
      tipBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      tipBtn.classList.toggle('active', open);
    }
    return;
  }

  const durationBtn = target.closest('[data-duration]');
  if (durationBtn && draft) {
    event.preventDefault();
    draft.duration = Number(durationBtn.dataset.duration);
    draftDirty = true;
    const input = $('[data-eval-field="duration"]');
    if (input) input.value = draft.duration;
    $$('.chip-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.duration) === draft.duration));
    return;
  }

  const filterBtn = target.closest('[data-filter]');
  if (filterBtn) {
    event.preventDefault();
    ui.studentFilter = filterBtn.dataset.filter;
    $$('.filter-btn').forEach((b) => b.classList.toggle('active', b.dataset.filter === ui.studentFilter));
    const list = $('#student-list');
    if (list) list.innerHTML = studentListHtml();
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (actionEl) {
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id || '';

    if (action === 'close-modal' || action === 'modal-cancel') {
      event.preventDefault();
      closeModal(false);
      return;
    }
    if (action === 'modal-confirm') {
      event.preventDefault();
      closeModal(true);
      return;
    }
    if (action === 'voice-listen') {
      event.preventDefault();
      voiceStartListening();
      return;
    }
    if (action === 'exam-notes') {
      event.preventDefault();
      openExamNotesModal(id);
      return;
    }
    if (action === 'add-student') {
      event.preventDefault();
      openStudentModal(null);
      return;
    }
    if (action === 'edit-student') {
      event.preventDefault();
      openStudentModal(id);
      return;
    }
    if (action === 'delete-student') {
      event.preventDefault();
      await onDeleteStudent(id, Boolean(actionEl.closest('#student-form')));
      return;
    }
    if (action === 'toggle-archive') {
      event.preventDefault();
      const student = studentById(id);
      if (!student) return;
      const wasArchived = student.archived;
      student.archived = !wasArchived;
      if (!commitState(() => { student.archived = wasArchived; })) return;
      closeModal(false);
      render();
      toast(student.archived ? 'Alumno archivado' : 'Alumno restaurado');
      return;
    }
    if (action === 'delete-eval') {
      event.preventDefault();
      await onDeleteEvaluation(id);
      return;
    }
    if (action === 'delete-simulation') {
      event.preventDefault();
      await onDeleteSimulation(id);
      return;
    }
    if (action === 'delete-place') {
      event.preventDefault();
      await onDeletePlace(id);
      return;
    }
    if (action === 'view-examiner') {
      event.preventDefault();
      ui.examinerView = ui.examinerView === id ? '' : id;
      paintExaminerAnalytics();
      return;
    }
    if (action === 'delete-examiner') {
      event.preventDefault();
      await onDeleteExaminer(id);
      return;
    }
    if (action === 'start-examiner-route') {
      event.preventDefault();
      startExaminerRoute(ui.examinerView);
      return;
    }
    if (action === 'stop-examiner-route') {
      event.preventDefault();
      finishExaminerRoute();
      return;
    }
    if (action === 'next-examiner-exam') {
      event.preventDefault();
      nextExaminerExam();
      return;
    }
    if (action === 'export-exam-routes') {
      event.preventDefault();
      exportExamRoutes();
      return;
    }
    if (action === 'adjust-route') {
      event.preventDefault();
      openRouteReview(id);
      return;
    }
    if (action === 'delete-examiner-route') {
      event.preventDefault();
      await onDeleteExaminerRoute(id);
      return;
    }
    if (action === 'profile-png') {
      event.preventDefault();
      await onProfilePng(actionEl, id);
      return;
    }
    if (action === 'download-report') {
      event.preventDefault();
      downloadReportPng();
      return;
    }
    if (action === 'share-report') {
      event.preventDefault();
      await shareReportPng();
      return;
    }
    if (action === 'export') {
      event.preventDefault();
      await onExport();
      return;
    }
    if (action === 'export-recovery') {
      event.preventDefault();
      downloadFile('evaluacion-practicas-recuperacion-' + todayISO() + '.json', recoveryText(), 'application/json');
      return;
    }
    if (action === 'import') {
      event.preventDefault();
      onImportAction();
      return;
    }
    if (action === 'load-demo') {
      event.preventDefault();
      await onLoadDemo();
      return;
    }
    if (action === 'clear-data') {
      event.preventDefault();
      await onClearData();
      return;
    }
    if (action === 'auto-backup-choose') {
      event.preventDefault();
      window.AndroidAutoBackup.chooseFolder();
      return;
    }
    if (action === 'auto-backup-off') {
      event.preventDefault();
      window.AndroidAutoBackup.disable();
      render();
      toast('Copia automática desactivada. Las copias hechas se conservan.');
      return;
    }
    if (action === 'toggle-lock') {
      event.preventDefault();
      window.AndroidLock.setEnabled(!window.AndroidLock.isEnabled());
      return;
    }
    if (action === 'check-update') {
      event.preventDefault();
      checkForAppUpdate({ manual: true });
      return;
    }
    if (action === 'show-examiner-route') {
      event.preventDefault();
      if (!examinerRouteSession) return;
      ui.examinerView = examinerRouteSession.examinerId;
      navigate('#/examinadores');
      return;
    }
    if (action === 'clear-eval') {
      event.preventDefault();
      if (!draft) return;
      if (Object.keys(draft.scores).length && !(await confirmDialog({
        title: 'Vaciar puntuaciones',
        message: 'Se quitarán todas las habilidades marcadas en esta evaluación.',
        confirmText: 'Vaciar',
        danger: true
      }))) return;
      draft.scores = {};
      draftDirty = true;
      $$('[data-skill]').forEach(paintScoreRow);
      updateEvalSummary();
      persistDrafts();
      return;
    }
    if (action === 'clear-exam') {
      event.preventDefault();
      if (!examDraft) return;
      if (Object.keys(examDraft.faults).length && !(await confirmDialog({
        title: 'Vaciar faltas',
        message: 'Se quitarán todas las faltas marcadas en esta simulación.',
        confirmText: 'Vaciar',
        danger: true
      }))) return;
      examDraft.faults = {};
      examDirty = true;
      $$('[data-exam-fault]').forEach(paintExamRow);
      updateExamSummary();
      persistDrafts();
      return;
    }
    if (action === 'discard-draft' || action === 'discard-exam') {
      event.preventDefault();
      const href = actionEl.getAttribute('href');
      const message = unsavedDraftMessage();
      if (message && !(await confirmDialog({
        title: action === 'discard-exam' ? 'Descartar simulación' : 'Descartar evaluación',
        message,
        confirmText: 'Descartar',
        danger: true
      }))) return;
      discardUnsavedDrafts();
      if (href) navigate(href);
      else render();
      return;
    }
    if (action === 'start-route') {
      event.preventDefault();
      startRouteTracking();
      return;
    }
    if (action === 'stop-route') {
      event.preventDefault();
      stopRouteTracking();
      return;
    }
  }

  const link = target.closest('a[href^="#/"]');
  const unsavedMessage = unsavedDraftMessage();
  if (link && unsavedMessage) {
    const href = link.getAttribute('href');
    if (href === location.hash) return;
    event.preventDefault();
    const ok = await confirmDialog({
      title: 'Salir sin guardar',
      message: unsavedMessage,
      confirmText: 'Salir sin guardar',
      danger: true
    });
    if (ok) {
      discardUnsavedDrafts();
      navigate(href);
    }
  }
}

function onInput(event) {
  const target = event.target;
  if (target.id === 'student-search') {
    ui.studentSearch = target.value;
    const list = $('#student-list');
    if (list) list.innerHTML = studentListHtml();
    return;
  }
  if (target.id === 'eval-search') {
    ui.evalSearch = target.value;
    const list = $('#eval-picker-list');
    if (list) list.innerHTML = evalPickerListHtml();
    return;
  }
  if (target.matches('[data-eval-field]') && draft) {
    const field = target.dataset.evalField;
    draft[field] = target.value;
    draftDirty = true;
    if (field === 'duration') {
      $$('.chip-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.duration) === Number(target.value)));
    }
    return;
  }
  syncExamField(target);
}

function onChange(event) {
  const target = event.target;
  if (target.id === 'import-file') {
    const file = target.files && target.files[0];
    onImportFile(file);
    return;
  }
  if (target.matches('[data-auto-days]')) {
    state.settings.autoBackupDays = Number(target.value) === 1 ? 1 : 7;
    saveState();
    return;
  }
  if (target.matches('input[name="theme"]')) {
    state.settings.theme = target.value;
    saveState();
    applyTheme();
    return;
  }
  if (target.matches('[data-exam-real-start]')) {
    const wrap = $('[data-exam-start-examiner]');
    if (wrap) wrap.hidden = !target.checked;
    if (target.checked && wrap) {
      const select = wrap.querySelector('select');
      if (select) select.focus();
    }
    return;
  }
  if (target.matches('[data-exam-real]') && examDraft) {
    examDraft.isRealExam = Boolean(target.checked);
    examDirty = true;
    const wrap = $('[data-exam-examiner-wrap]');
    if (wrap) wrap.hidden = !examDraft.isRealExam;
    if (examDraft.isRealExam) {
      const select = wrap ? wrap.querySelector('select') : null;
      if (select) select.focus();
    }
    return;
  }
  if (syncExamField(target)) return;
  if (target.matches('[data-examiner-view]')) {
    ui.examinerView = target.value || '';
    paintExaminerAnalytics();
    return;
  }
  if (target.matches('[data-place-id]') && draft) {
    const placeId = target.dataset.placeId;
    const current = Array.isArray(draft.placeIds) ? draft.placeIds : [];
    if (target.checked) {
      if (current.indexOf(placeId) === -1) draft.placeIds = current.concat(placeId);
    } else {
      draft.placeIds = current.filter((id) => id !== placeId);
    }
    draftDirty = true;
    return;
  }
  if (target.matches('[data-eval-field]') && draft) {
    draft[target.dataset.evalField] = target.value;
    draftDirty = true;
  }
}

function onSubmit(event) {
  if (event.target && event.target.id === 'dgt-form') {
    event.preventDefault();
    onExamNotesSubmit(event.target);
    return;
  }
  const form = event.target;
  if (form.id === 'eval-form') {
    event.preventDefault();
    onSaveEvaluation();
    return;
  }
  if (form.id === 'exam-start-form') {
    event.preventDefault();
    onStartSimulation(form);
    return;
  }
  if (form.id === 'exam-form') {
    event.preventDefault();
    onSaveSimulation();
    return;
  }
  if (form.id === 'student-form') {
    event.preventDefault();
    onSaveStudent(form);
    return;
  }
  if (form.id === 'settings-form') {
    event.preventDefault();
    onSaveSettings(form);
    return;
  }
  if (form.id === 'places-form') {
    event.preventDefault();
    onAddPlace(form);
    return;
  }
  if (form.id === 'examiners-form') {
    event.preventDefault();
    onAddExaminer(form);
  }
}

function onKeydown(event) {
  const root = $('#modal-root');
  if (!root || !root.innerHTML) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeModal(false);
    return;
  }
  if (event.key !== 'Tab') return;
  const modal = root.querySelector('.modal');
  if (!modal) return;
  const focusable = $$('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
    .filter((el) => el.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function onHashChange() {
  const unsavedMessage = unsavedDraftMessage();
  if (unsavedMessage && location.hash !== lastRenderedHash) {
    const target = location.hash;
    try {
      history.replaceState(null, '', lastRenderedHash);
    } catch (err) {
      /* Si no se puede restaurar la URL, se pide confirmación igualmente. */
    }
    confirmDialog({
      title: 'Salir sin guardar',
      message: unsavedMessage,
      confirmText: 'Salir sin guardar',
      danger: true
    }).then((ok) => {
      if (!ok) return;
      discardUnsavedDrafts();
      navigate(target);
    });
    return;
  }
  dropUntouchedDrafts();
  if (routeWatch !== null && routeWatch !== undefined) {
    stopRouteTracking({ silent: true, refresh: false });
    routeLive = { state: 'idle', message: '' };
  }
  render();
}

/** Un formulario abierto y sin tocar no se reutiliza otro día con la fecha antigua. */
function dropUntouchedDrafts() {
  const hash = location.hash;
  if (draft && !draftDirty && hash.indexOf('#/evalua') !== 0) draft = null;
  if (examDraft && !examDirty && hash.indexOf('#/simulacion/nueva/') !== 0) clearExamDraft();
}

/* Los borradores sin guardar se copian al dispositivo para sobrevivir a un cierre de la app. */
const DRAFT_KEY = 'rumbo.v1.borrador';

function persistDrafts() {
  try {
    const data = {};
    if (draft && draftDirty) data.draft = draft;
    if (examDraft && examDirty) data.examDraft = examDraft;
    if (data.draft || data.examDraft) localStorage.setItem(DRAFT_KEY, serializeData(data));
    else localStorage.removeItem(DRAFT_KEY);
  } catch (err) {
    /* Sin espacio: el borrador sigue en memoria. */
  }
}

/* La 2.2 guardaba como borrador una clase con ruta abierta sin cambios: se descarta. */
function sameAsSaved(saved) {
  const original = saved.id ? evaluationById(saved.id) : null;
  if (!original) return false;
  const summary = (e) => {
    const route = e.route ? sanitizeRoute(e.route) : null;
    return JSON.stringify([e.date, e.type, Number(e.duration), e.notes || '', String(e.kmInicio == null ? '' : e.kmInicio),
      String(e.kmFin == null ? '' : e.kmFin), Object.keys(e.scores || {}).sort().map((k) => [k, e.scores[k]]),
      (e.placeIds || []).slice().sort(), route ? route.points : null]);
  };
  return summary(saved) === summary(original);
}

/** Devuelve la pantalla a la que volver si había un borrador sin guardar. */
function restoreDrafts() {
  try {
    const data = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!data) return '';
    const saved = data.draft;
    if (saved && studentById(saved.studentId) && (!saved.id || evaluationById(saved.id)) && !sameAsSaved(saved)) {
      const route = saved.route ? sanitizeRoute(saved.route) : null;
      draft = Object.assign({}, saved, { route: route ? Object.assign(route, { enabled: false }) : null });
      draftDirty = true;
      return saved.id ? '#/evaluacion/' + saved.id + '/editar' : '#/evaluar/' + saved.studentId;
    }
    const exam = data.examDraft;
    if (exam && studentById(exam.studentId)) {
      examDraft = exam;
      examDirty = true;
      return '#/simulacion/nueva/' + exam.studentId;
    }
    localStorage.removeItem(DRAFT_KEY);
  } catch (err) {
    console.warn('No se pudo recuperar el borrador.', err);
  }
  return '';
}

function onPopState() {
  if (pendingModalPops > 0) {
    pendingModalPops -= 1;
    if (pendingModalPops === 0 && queuedNavigation) {
      const target = queuedNavigation;
      queuedNavigation = null;
      if (queuedNavTimer) {
        clearTimeout(queuedNavTimer);
        queuedNavTimer = null;
      }
      navigate(target);
    }
    return;
  }
  if (isModalOpen()) closeModal(false, true);
}

