
    const __version = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

    // ============================================================
    // Extended audit tests (bugs + multi-entity coverage)
    // ============================================================

    // 40) Route recording: unlimited points, 5 s / 10 m sampling and stationary duplicate filter
    info = await evaluate(`(() => {
      state = freshState();
      draft = { id: null, studentId: 'x', route: { enabled: true, points: [] }, placeIds: [], scores: {} };
      draftDirty = false;
      routeLive = { state: 'idle', message: '' };
      const base = 1700000000000;
      for (let i = 0; i < 3500; i += 1) {
        draft.route.points.push({ lat: 28.1 + i * 0.0001, lng: -15.4 - i * 0.0001, acc: 5, t: base + i * 5000 });
      }
      const firstBefore = JSON.stringify(draft.route.points[0]);
      const lastBefore = draft.route.points[draft.route.points.length - 1];
      addRoutePoint({ coords: { latitude: lastBefore.lat, longitude: lastBefore.lng, accuracy: 5 }, timestamp: lastBefore.t + 5000 });
      const afterRejected = { length: draft.route.points.length, first: JSON.stringify(draft.route.points[0]), dirty: draftDirty };
      const newLat = lastBefore.lat + 0.001;
      addRoutePoint({ coords: { latitude: newLat, longitude: lastBefore.lng, accuracy: 6 }, timestamp: lastBefore.t + 5000 });
      const pts = draft.route.points;
      const last = pts[pts.length - 1];
      const sanitized = sanitizeRoute(draft.route);
      const exSessionBefore = examinerRouteSession;
      examinerRouteSession = {
        examinerId: 'ex',
        route: { points: draft.route.points.slice(0, 3500).map((p) => Object.assign({}, p)), startedAt: base, endedAt: base + 3500 * 5000 }
      };
      const exFirst = JSON.stringify(examinerRouteSession.route.points[0]);
      const exLast = examinerRouteSession.route.points[examinerRouteSession.route.points.length - 1];
      addExaminerRoutePoint({ coords: { latitude: exLast.lat + 0.001, longitude: exLast.lng, accuracy: 5 }, timestamp: exLast.t + 5000 });
      const exLength = examinerRouteSession.route.points.length;
      const exFirstKept = JSON.stringify(examinerRouteSession.route.points[0]) === exFirst;
      examinerRouteSession = exSessionBefore;
      return {
        rejectedLength: afterRejected.length,
        rejectedDirty: afterRejected.dirty,
        firstStillThere: afterRejected.first === firstBefore,
        firstKeptAfterAppend: pts[0].t === base && JSON.stringify(pts[0]) === firstBefore,
        lengthAfterValid: pts.length,
        appended: last.t === lastBefore.t + 5000 && last.acc === 6 && last.lat === roundTo(newLat, 6) && last.lng === roundTo(lastBefore.lng, 6),
        dirty: draftDirty,
        sanitizedCount: sanitized ? sanitized.points.length : 0,
        exLength,
        exFirstKept,
        hasCap: typeof ROUTE_MAX_POINTS !== 'undefined'
      };
    })()`);
    check('Route: unlimited recording keeps 3500 points and rejects stationary duplicate after 5 s', info.rejectedLength === 3500 && info.firstStillThere && info.rejectedDirty === false && info.hasCap === false, info);
    check('Route: accepted fix appends beyond 3500 points without evicting the oldest point', info.firstKeptAfterAppend && info.lengthAfterValid === 3501 && info.appended && info.dirty === true && info.sanitizedCount === 3501, info);
    check('Examiner route: unlimited recording appends beyond 3500 points without evicting the oldest point', info.exLength === 3501 && info.exFirstKept, info);
    await evaluate('draft = null; draftDirty = false; routeLive = { state: "idle", message: "" }; examinerRouteSession = null;');

    // 40b) Continuous GPS polling loop (5 s) with high accuracy and timer cleanup on stop
    info = await evaluate(`(() => {
      const prevGeo = navigator.geolocation;
      const hadGeo = Object.prototype.hasOwnProperty.call(navigator, 'geolocation');
      const prevSetInterval = window.setInterval;
      const prevClearInterval = window.clearInterval;
      const hadGps = Object.prototype.hasOwnProperty.call(window, 'AndroidGps');
      const prevGps = window.AndroidGps;
      const intervals = [];
      const cleared = [];
      const pollOpts = [];
      const geoMock = {
        watchPosition: function () { return 501; },
        clearWatch: function () {},
        getCurrentPosition: function (ok, err, opts) {
          pollOpts.push(opts || null);
          window.__pollOk = ok;
        }
      };
      window.setInterval = function (fn, ms) { intervals.push({ fn: fn, ms: ms }); return 777; };
      window.clearInterval = function (id) { cleared.push(id); };
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geoMock });
      try { delete window.AndroidGps; } catch (err) {}
      state = freshState();
      draft = { id: null, studentId: 'x', route: null, placeIds: [], scores: {} };
      draftDirty = false;
      routeLive = { state: 'idle', message: '' };
      routePollTimer = null;
      routeWatch = null;
      const result = {};
      try {
        result.started = startRouteTracking();
        result.timerAfterStart = routePollTimer;
        result.ms = intervals.length ? intervals[0].ms : 0;
        if (intervals.length) intervals[0].fn();
        if (typeof window.__pollOk === 'function') {
          window.__pollOk({ coords: { latitude: 28.3, longitude: -15.6, accuracy: 4 }, timestamp: 1700000000000 });
        }
        result.pollCalls = pollOpts.length;
        result.highAcc = Boolean(pollOpts[0] && pollOpts[0].enableHighAccuracy);
        result.pointsAfterPoll = draft.route ? draft.route.points.length : 0;
        stopRouteTracking({ silent: true });
        result.cleared = cleared;
        result.timerAfterStop = routePollTimer;
        result.watchAfterStop = routeWatch;
      } finally {
        window.setInterval = prevSetInterval;
        window.clearInterval = prevClearInterval;
        if (hadGeo) {
          try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: prevGeo }); } catch (err) {}
        } else {
          try { delete navigator.geolocation; } catch (err) {}
        }
        if (hadGps) window.AndroidGps = prevGps;
        try { delete window.__pollOk; } catch (err) {}
        draft = null; draftDirty = false; routeLive = { state: 'idle', message: '' };
        routeWatch = null; routePollTimer = null;
      }
      return result;
    })()`);
    check('GPS loop polls every 5 s with high accuracy and clears the timer on stop', info.started === true && info.timerAfterStart === 777 && info.ms === 5000 && info.pollCalls === 1 && info.highAcc && info.pointsAfterPoll === 1 && info.cleared.indexOf(777) !== -1 && info.timerAfterStop === null && info.watchAfterStop === null, info);

    // 41) Examiner route save failure reports error and removes the row
    await evaluate('state = demoState(); saveState(); ui.examinerView = state.examiners[0].id; navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("#examiner-analytics"))', 3000, 'examiner analytics for save-failure test');
    info = await evaluate(`(() => {
      const before = state.examinerRoutes.length;
      const exId = state.examiners[0].id;
      examinerRouteSession = {
        examinerId: exId,
        route: { points: [
          { lat: 28.15, lng: -15.46, acc: 5, t: 1700000000000 },
          { lat: 28.151, lng: -15.459, acc: 5, t: 1700000005000 }
        ], startedAt: 1700000000000, endedAt: 1700000005000 }
      };
      const origSave = saveState;
      saveState = () => false;
      try {
        finishExaminerRoute();
      } finally {
        saveState = origSave;
      }
      return {
        before,
        after: state.examinerRoutes.length,
        sessionNull: examinerRouteSession === null,
        examinedRoutes: state.examinerRoutes.filter((r) => r.examinerId === exId).length,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Examiner route: save failure shows error toast instead of saved', info.after === info.before && info.sessionNull && /No se pudo guardar la ruta GPS del examinador/.test(info.toast) && !/guardada/.test(info.toast), info);

    // 42) Unsaved simulation guard on hash navigation (cancel and confirm)
    await evaluate('state = demoState(); saveState(); draft = null; draftDirty = false; clearExamDraft(); navigate("#/simulacion/nueva/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#exam-form")) && examDraft !== null && examDraft.studentId === "demo-lucia"', 4000, 'simulation form for hash guard');
    await evaluate('(() => { const step = document.querySelector(\'[data-exam-fault="14.2"] [data-exam-step="1"][data-sev="eliminatoria"]\'); if (step) step.click(); return Boolean(step); })()');
    info = await evaluate('({ dirty: examDirty, faults: examDraft ? Object.keys(examDraft.faults).length : 0, preview: (document.querySelector("[data-exam-result]") || {}).textContent || "" })');
    check('Simulation form marks draft dirty when a fault is marked', info.dirty === true && info.faults === 1, info);
    await evaluate('location.hash = "#/inicio";');
    await sleep(450);
    info = await evaluate(`({
      hash: location.hash,
      modalTitle: (document.querySelector('#modal-root h2') || {}).textContent || '',
      modalMsg: (document.querySelector('#modal-root .modal-message') || {}).textContent || '',
      confirm: Boolean(document.querySelector('[data-action="modal-confirm"]')),
      cancel: Boolean(document.querySelector('[data-action="modal-cancel"]'))
    })`);
    check('Leaving dirty simulation via hash opens unsaved confirm with simulation message', info.modalTitle === 'Salir sin guardar' && /simulación/.test(info.modalMsg) && info.confirm && info.cancel && info.hash === '#/simulacion/nueva/demo-lucia', info);
    await evaluate('(() => { const b = document.querySelector(\'[data-action="modal-cancel"]\'); if (b) b.click(); return Boolean(b); })()');
    await sleep(400);
    info = await evaluate('({ hash: location.hash, examDraft: examDraft !== null, examDirty: examDirty, modal: Boolean(document.querySelector("#modal-root .modal")) })');
    check('Cancelling dirty simulation guard keeps draft and current hash', info.hash === '#/simulacion/nueva/demo-lucia' && info.examDraft && info.examDirty && !info.modal, info);
    await evaluate('location.hash = "#/inicio";');
    await sleep(450);
    await evaluate('(() => { const b = document.querySelector(\'[data-action="modal-confirm"]\'); if (b) b.click(); return Boolean(b); })()');
    await sleep(900);
    info = await evaluate('({ hash: location.hash, examDraftNull: examDraft === null, examDirty: examDirty, hasForm: Boolean(document.querySelector("#exam-form")) })');
    check('Confirming dirty simulation guard discards draft and navigates', info.hash === '#/inicio' && info.examDraftNull && info.examDirty === false && !info.hasForm, info);

    // 43) Unsaved evaluation guard plus exam draft cleanup on confirm
    await evaluate('state = demoState(); saveState(); clearExamDraft(); draft = null; draftDirty = false; navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form")) && draft !== null && draft.studentId === "demo-lucia"', 4000, 'eval form for hash guard');
    await evaluate('document.querySelector(\'[data-skill="doc"] [data-score="2"]\').click();');
    info = await evaluate('({ dirty: draftDirty, keys: Object.keys(draft.scores).length })');
    check('Scoring a skill marks evaluation draft dirty', info.dirty === true && info.keys === 1, info);
    await evaluate('location.hash = "#/inicio";');
    await sleep(450);
    info = await evaluate(`({
      hash: location.hash,
      title: (document.querySelector('#modal-root h2') || {}).textContent || '',
      msg: (document.querySelector('#modal-root .modal-message') || {}).textContent || '',
      cancel: Boolean(document.querySelector('[data-action="modal-cancel"]'))
    })`);
    check('Leaving dirty evaluation via hash opens unsaved confirm', info.title === 'Salir sin guardar' && /evaluación/.test(info.msg) && info.cancel && info.hash === '#/evaluar/demo-lucia', info);
    await evaluate('(() => { const b = document.querySelector(\'[data-action="modal-cancel"]\'); if (b) b.click(); return Boolean(b); })()');
    await sleep(400);
    info = await evaluate('({ hash: location.hash, draft: draft !== null, dirty: draftDirty, modal: Boolean(document.querySelector("#modal-root .modal")) })');
    check('Cancelling unsaved evaluation keeps draft and hash', info.hash === '#/evaluar/demo-lucia' && info.draft && info.dirty && !info.modal, info);
    await evaluate('examDraft = { studentId: "demo-lucia", date: todayISO(), notes: "", faults: {}, isRealExam: false, examinerId: "" }; examDirty = true; location.hash = "#/inicio";');
    await sleep(450);
    await evaluate('(() => { const b = document.querySelector(\'[data-action="modal-confirm"]\'); if (b) b.click(); return Boolean(b); })()');
    await sleep(900);
    info = await evaluate('({ hash: location.hash, draftNull: draft === null, draftDirty: draftDirty, examDraftNull: examDraft === null, examDirty: examDirty })');
    check('Confirming unsaved guard discards both evaluation and simulation drafts', info.hash === '#/inicio' && info.draftNull && info.draftDirty === false && info.examDraftNull && info.examDirty === false, info);

    // 44) Data replacement clears stale simulation drafts
    await evaluate(`(() => {
      state = demoState(); saveState(); draft = null; draftDirty = false;
      examDraft = { studentId: 'demo-lucia', date: todayISO(), notes: '', faults: {}, isRealExam: false, examinerId: '' }; examDirty = true;
      window.__demoStale = false;
      navigate('#/inicio');
      return true;
    })()`);
    await sleep(200);
    await evaluate('(() => { onLoadDemo().then(() => { window.__demoStale = true; }); return true; })()');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'demo confirm for stale exam draft');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__demoStale === true', 5000, 'demo reload stale draft');
    info = await evaluate('({ examDraftNull: examDraft === null, examDirty: examDirty })');
    check('Loading demo data clears stale simulation draft', info.examDraftNull && info.examDirty === false, info);

    for (const way of ['cancel', 'back']) {
      await evaluate(`(() => { state = demoState(); saveState(); window.__clearKept = false; onClearData().then(() => { window.__clearKept = true; }); return true; })()`);
      await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'first clear confirm');
      await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
      await waitFor('document.querySelector(".modal-head h2") && document.querySelector(".modal-head h2").textContent === "Confirma otra vez"', 3000, 'second clear confirm');
      await sleep(200);
      await evaluate(way === 'back' ? 'history.back();' : 'document.querySelector("[data-action=\\"modal-cancel\\"]").click();');
      await waitFor('window.__clearKept === true', 4000, 'clear cancelled with ' + way);
      await sleep(150);
      const kept = await evaluate('({ students: state.students.length, saved: JSON.parse(localStorage.getItem(STORAGE_KEY)).students.length, modal: Boolean(document.querySelector("[data-action=\\"modal-confirm\\"]")) })');
      check('Second confirmation ' + way + ' keeps all data', kept.students > 0 && kept.saved === kept.students && !kept.modal, kept);
    }

    await evaluate(`(() => {
      state = demoState(); saveState();
      examDraft = { studentId: 'demo-lucia', date: todayISO(), notes: '', faults: {}, isRealExam: false, examinerId: '' }; examDirty = true;
      window.__clearStale = false;
      onClearData().then(() => { window.__clearStale = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'clear confirm for stale exam draft');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('document.querySelector(".modal-head h2") && document.querySelector(".modal-head h2").textContent === "Confirma otra vez"', 3000, 'second clear confirm');
    await sleep(150);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__clearStale === true', 5000, 'clear stale draft done');
    info = await evaluate('({ examDraftNull: examDraft === null, examDirty: examDirty, students: state.students.length })');
    check('Clearing all data clears stale simulation draft', info.examDraftNull && info.examDirty === false && info.students === 0, info);

    await evaluate(`(() => {
      state = demoState(); saveState(); draft = null; draftDirty = false;
      examDraft = { studentId: 'demo-lucia', date: todayISO(), notes: '', faults: {}, isRealExam: false, examinerId: '' }; examDirty = true;
      window.__delStudentStale = false;
      onDeleteStudent('demo-lucia').then(() => { window.__delStudentStale = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete student confirm for stale exam draft');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__delStudentStale === true && studentById("demo-lucia") === null', 5000, 'delete student stale draft done');
    info = await evaluate('({ examDraftNull: examDraft === null, examDirty: examDirty, exists: Boolean(studentById("demo-lucia")) })');
    check('Deleting an active student clears stale simulation draft', info.examDraftNull && info.examDirty === false && !info.exists, info);

    await evaluate(`(() => {
      state = demoState(); saveState(); draft = null; draftDirty = false;
      examDraft = { studentId: 'demo-lucia', date: todayISO(), notes: '', faults: {}, isRealExam: false, examinerId: '' }; examDirty = true;
      window.__importStale = false;
      const backup = { app: 'evaluacion-practicas', version: 1, students: [], evaluations: [], settings: {}, places: [], examiners: [], simulations: [], examinerRoutes: [] };
      onImportFile(new File([JSON.stringify(backup)], 'vacia.json', { type: 'application/json' })).then(() => { window.__importStale = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'import confirm for stale exam draft');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__importStale === true', 5000, 'import stale draft done');
    info = await evaluate('({ examDraftNull: examDraft === null, examDirty: examDirty, students: state.students.length })');
    check('Restoring a backup clears stale simulation draft', info.examDraftNull && info.examDirty === false && info.students === 0, info);

    // 45) examResultReason messages match the exam rules
    info = await evaluate(`({
      apto: examResultReason({ leve: 9, deficiente: 0, eliminatoria: 0 }),
      elim: examResultReason({ leve: 0, deficiente: 0, eliminatoria: 1 }),
      margen: examResultReason({ leve: 4, deficiente: 1, eliminatoria: 0 }),
      supera: examResultReason({ leve: 5, deficiente: 2, eliminatoria: 0 })
    })`);
    check('examResultReason explains APTO within 9 leves boundary', info.apto === 'Dentro del máximo de 9 faltas leves.', info);
    check('examResultReason explains eliminatoria, margin and excess', info.elim === 'Incluye al menos una falta eliminatoria.' && info.margen === 'Dentro del margen de 4 faltas leves y 1 deficiente.' && info.supera === 'Supera los máximos permitidos.', info);

    // 46) Multi-student management: create 3, edit, archive, filter, search
    await evaluate(`(() => {
      state = freshState(); draft = null; draftDirty = false; clearExamDraft(); ui.studentSearch = ''; ui.studentFilter = 'active';
      saveState(); navigate('#/alumnos');
      return true;
    })()`);
    await waitFor('Boolean(document.querySelector("[data-action=\\"add-student\\"]"))', 4000, 'students list for multi-student');
    const multiStudents = [
      { name: 'Alumno Uno', phone: '600111222', email: 'uno@example.com', permit: 'B', startDate: await evaluate('todayISO()'), notes: 'Primero' },
      { name: 'Alumno Dos', phone: '600333444', email: 'dos@example.com', permit: 'A2', startDate: await evaluate('todayISO()'), notes: 'Segundo' },
      { name: 'Alumno Tres', phone: '600555666', email: 'tres@example.com', permit: 'B', startDate: await evaluate('todayISO()'), notes: 'Tercero' }
    ];
    for (const s of multiStudents) {
      await evaluate('navigate("#/alumnos");');
      await waitFor('Boolean(document.querySelector("[data-action=\\"add-student\\"]"))', 4000, 'students list add button');
      await evaluate('document.querySelector("[data-action=\\"add-student\\"]").click();');
      await waitFor('Boolean(document.querySelector("#student-form"))', 3000, 'student modal multi');
      await evaluate(`(() => {
        document.querySelector('#student-name').value = ${JSON.stringify(s.name)};
        document.querySelector('#student-form [name="phone"]').value = ${JSON.stringify(s.phone)};
        document.querySelector('#student-form [name="email"]').value = ${JSON.stringify(s.email)};
        document.querySelector('#student-form [name="permit"]').value = ${JSON.stringify(s.permit)};
        document.querySelector('#student-form [name="startDate"]').value = ${JSON.stringify(s.startDate)};
        document.querySelector('#student-form [name="notes"]').value = ${JSON.stringify(s.notes)};
        document.querySelector('#student-form').requestSubmit();
      })()`);
      await waitFor('!document.querySelector("#student-form") && location.hash.indexOf("#/alumno/") === 0', 5000, 'student saved ' + s.name);
      await sleep(250);
    }
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return {
        count: state.students.length,
        names: state.students.map((s) => s.name),
        emails: state.students.map((s) => s.email),
        permits: state.students.map((s) => s.permit),
        savedCount: saved.students.length,
        hash: location.hash
      };
    })()`);
    check('Three students created via modal persist into state and storage', info.count === 3 && info.savedCount === 3 && info.names.join('|') === 'Alumno Uno|Alumno Dos|Alumno Tres' && info.emails.join('|') === 'uno@example.com|dos@example.com|tres@example.com' && info.permits.join('|') === 'B|A2|B', info);

    await evaluate('navigate("#/alumno/" + state.students[0].id);');
    await waitFor('Boolean(document.querySelector("[data-action=\\"edit-student\\"]"))', 3000, 'student profile for edit');
    await evaluate('document.querySelector("[data-action=\\"edit-student\\"]").click();');
    await waitFor('Boolean(document.querySelector("#student-form"))', 3000, 'edit student modal multi');
    await evaluate(`(() => {
      document.querySelector('#student-form [name="phone"]').value = '699888777';
      document.querySelector('#student-form [name="notes"]').value = 'Notas actualizadas';
      document.querySelector('#student-form').requestSubmit();
    })()`);
    await waitFor('!document.querySelector("#student-form") && state.students[0].phone === "699888777"', 5000, 'student edited multi');
    await sleep(300);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { phone: state.students[0].phone, notes: state.students[0].notes, savedPhone: saved.students[0].phone, savedNotes: saved.students[0].notes };
    })()`);
    check('Editing a student updates phone and notes in state and storage', info.phone === '699888777' && info.notes === 'Notas actualizadas' && info.savedPhone === '699888777' && info.savedNotes === 'Notas actualizadas', info);

    await evaluate('navigate("#/alumno/" + state.students[1].id);');
    await waitFor('Boolean(document.querySelector("[data-action=\\"edit-student\\"]"))', 3000, 'second student profile');
    await evaluate('document.querySelector("[data-action=\\"edit-student\\"]").click();');
    await waitFor('Boolean(document.querySelector("#student-form"))', 3000, 'second student edit modal');
    await evaluate('document.querySelector("#student-form [data-action=\\"toggle-archive\\"]").click();');
    await waitFor('state.students[1].archived === true && !document.querySelector("#student-form")', 4000, 'student archived');
    await sleep(300);
    info = await evaluate('({ archived: state.students[1].archived, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Archiving a student persists flag and shows toast', info.archived === true && /Alumno archivado/.test(info.toast), info);

    await evaluate('navigate("#/alumnos");');
    await waitFor('Boolean(document.querySelector("#student-search"))', 3000, 'students list for filters');
    info = await evaluate(`(() => {
      const count = () => document.querySelectorAll('.student-card').length;
      const out = { active: count() };
      document.querySelector('[data-filter="archived"]').click();
      out.archived = count();
      out.archivedNames = Array.from(document.querySelectorAll('.student-card h3')).map((el) => el.textContent.trim());
      document.querySelector('[data-filter="all"]').click();
      out.all = count();
      const input = document.querySelector('#student-search');
      input.value = 'dos@example';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      out.searchEmail = count();
      out.searchNames = Array.from(document.querySelectorAll('.student-card h3')).map((el) => el.textContent.trim());
      input.value = '699888';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      out.searchPhone = count();
      out.searchPhoneNames = Array.from(document.querySelectorAll('.student-card h3')).map((el) => el.textContent.trim());
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      out.restored = count();
      return out;
    })()`);
    check('Student filters and search cover active/archived/all, email and phone', info.active === 2 && info.archived === 1 && info.archivedNames[0] === 'Alumno Dos' && info.all === 3 && info.searchEmail === 1 && info.searchNames[0] === 'Alumno Dos' && info.searchPhone === 1 && info.searchPhoneNames[0] === 'Alumno Uno' && info.restored === 3, info);

    // 46b) Botones de archivar y eliminar al final de la ficha
    await evaluate('state = demoState(); saveState(); navigate("#/alumno/" + state.students[0].id);');
    await waitFor('Boolean(document.querySelector("#view .profile-danger"))', 3000, 'profile end buttons');
    info = await evaluate(`(() => {
      const box = document.querySelector('#view .profile-danger');
      return { last: box === document.querySelector('#view').lastElementChild, labels: Array.from(box.querySelectorAll('button')).map((b) => b.textContent.trim()) };
    })()`);
    check('Profile ends with archive and delete buttons', info.last && info.labels.join('|') === 'Archivar alumno|Eliminar alumno', info);
    await evaluate('document.querySelector(".profile-danger [data-action=toggle-archive]").click();');
    await waitFor('state.students[0].archived === true && /Restaurar alumno/.test(document.querySelector(".profile-danger").textContent)', 4000, 'archived from profile end');
    await evaluate('document.querySelector(".profile-danger [data-action=delete-student]").click();');
    await waitFor('Boolean(document.querySelector("[data-action=modal-cancel]"))', 3000, 'delete confirm from profile');
    await evaluate('document.querySelector("[data-action=modal-cancel]").click();');
    await sleep(300);
    info = await evaluate('({ modal: isModalOpen(), hash: location.hash, id: state.students[0].id })');
    check('Cancelling delete from the profile stays on the profile without opening the editor', info.modal === false && info.hash === '#/alumno/' + info.id, info);
    const doomedId = info.id;
    await evaluate('state.simulations.push({ id: "sim_doomed", studentId: state.students[0].id, date: "2026-12-01", faults: {} });');
    await evaluate('document.querySelector(".profile-danger [data-action=delete-student]").click();');
    await waitFor('Boolean(document.querySelector("[data-action=modal-confirm]"))', 3000, 'delete confirm again');
    await evaluate('document.querySelector("[data-action=modal-confirm]").click();');
    await waitFor('location.hash === "#/alumnos"', 4000, 'deleted from profile');
    info = await evaluate(`({ student: state.students.some((s) => s.id === '${doomedId}'), evals: state.evaluations.some((e) => e.studentId === '${doomedId}'), sims: state.simulations.some((e) => e.studentId === '${doomedId}') })`);
    check('Deleting from the profile removes the student, classes and simulations', !info.student && !info.evals && !info.sims, info);

    // 46c) Control por voz: botón solo con puente nativo
    await evaluate('state = demoState(); saveState(); navigate("#/inicio"); render();');
    check('Voice button is hidden without the Android bridge', await evaluate('!document.querySelector(".voice-fab")'));
    await evaluate('window.__voiceStarts = 0; window.AndroidVoice = { isAvailable: () => true, startListening: () => { window.__voiceStarts += 1; }, stopListening: () => {} }; render();');
    check('Disabled voice control shows no button even with the Android bridge', await evaluate('!document.querySelector(".voice-fab") && voiceStartListening() === false && window.__voiceStarts === 0'));
    check('Disabled voice control ignores dictated results', await evaluate('window.rumboVoiceResult("ir a alumnos") === false && location.hash === "#/inicio"'));
    await evaluate('delete window.AndroidVoice; render();');

    // 46d) Nota Examen (DGT)
    await evaluate('state = demoState(); saveState(); navigate("#/alumno/" + state.students[0].id); render();');
    await waitFor('Boolean(document.querySelector("[data-action=exam-notes]"))', 3000, 'exam notes button');
    check('Exam notes button is shown but not operative', await evaluate('document.querySelector("[data-action=exam-notes]").disabled && !isModalOpen()'));
    await evaluate('dgtNotesEnabled = true; render();');
    check('Exam notes button sits right after the simulation button', await evaluate('document.querySelector("[data-action=exam-notes]").previousElementSibling.textContent.trim() === "Simulación de examen"'));
    await evaluate('window.__dgt = null; window.__realApp = window.AndroidApp; window.AndroidApp = { openDgtNotes: (url, script, summary) => { window.__dgt = { url, script, summary }; return true; } };');
    await evaluate('document.querySelector("[data-action=exam-notes]").click();');
    await waitFor('Boolean(document.querySelector("#dgt-form"))', 3000, 'exam notes form');
    await evaluate('const f = document.querySelector("#dgt-form"); f.dni.value = "12345678-z"; f.birthDate.value = "2000-05-09"; f.examDate.value = "2026-12-01"; f.requestSubmit();');
    await waitFor('Boolean(window.__dgt)', 3000, 'bridge called');
    info = await evaluate('({ url: window.__dgt.url, summary: window.__dgt.summary, dni: state.students[0].dni, birth: state.students[0].birthDate, saved: normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY))).students[0].dni })');
    check('Exam notes saves DNI and birth date and opens the DGT', info.url.indexOf('https://sedeapl.dgt.gob.es/') === 0 && info.dni === '12345678Z' && info.birth === '2000-05-09' && info.saved === '12345678Z' && /09\/05\/2000/.test(info.summary), info);
    info = await evaluate(`(() => {
      const box = document.createElement('div');
      box.innerHTML = '<label for="a">NIF/NIE</label><input id="a"><label for="b">Fecha de examen</label><input id="b"><label for="c">Clase de permiso</label><select id="c"><option value="">-</option><option value="1">A2</option><option value="2">B</option></select><label for="d">Fecha de nacimiento</label><input id="d">';
      document.body.appendChild(box);
      const filled = eval(window.__dgt.script);
      const out = { filled, a: box.querySelector('#a').value, b: box.querySelector('#b').value, c: box.querySelector('#c').value, d: box.querySelector('#d').value };
      box.remove();
      return out;
    })()`);
    check('DGT autofill script fills the four fields by their labels', info.filled === 4 && info.a === '12345678Z' && info.b === '01/12/2026' && info.c === '2' && info.d === '09/05/2000', info);
    await evaluate('window.AndroidApp = window.__realApp; dgtNotesEnabled = false; render();');

    // 47) Places: add, duplicate, delete in-use cleans evaluations and draft
    await evaluate(`(() => {
      state = demoState(); saveState(); ui.studentSearch = ''; ui.studentFilter = 'active'; draft = null; draftDirty = false; clearExamDraft();
      navigate('#/lugares');
      return true;
    })()`);
    await waitFor('Boolean(document.querySelector("#places-form"))', 3000, 'places view multi');
    const placesBase = await evaluate('state.places.length');
    await evaluate('document.querySelector("#place-name").value = "Circuito Norte"; document.querySelector("#places-form").requestSubmit();');
    await sleep(150);
    await evaluate('document.querySelector("#place-name").value = "Zona Sur"; document.querySelector("#places-form").requestSubmit();');
    await sleep(150);
    await evaluate('document.querySelector("#place-name").value = "   "; document.querySelector("#places-form").requestSubmit();');
    await sleep(120);
    info = await evaluate('({ count: state.places.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Adding two places works and blank name is rejected with toast', info.count === placesBase + 2 && /Escribe un nombre para el lugar/.test(info.toast), info);
    await evaluate('document.querySelector("#place-name").value = "  zona sur  "; document.querySelector("#places-form").requestSubmit();');
    await sleep(120);
    info = await evaluate('({ count: state.places.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Duplicate place name is rejected case-insensitively', info.count === placesBase + 2 && /Ese lugar ya está en la lista/.test(info.toast), info);
    const p1 = await evaluate('(state.places.find((p) => p.name === "Circuito Norte") || {}).id');
    const p2 = await evaluate('(state.places.find((p) => p.name === "Zona Sur") || {}).id');
    const evalCountBase = await evaluate('state.evaluations.length');

    await evaluate('navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form")) && draft && draft._key === "new:demo-lucia"', 4000, 'eval form for multi-place');
    await evaluate(`(() => { document.querySelector('[data-place-id="${p1}"]').click(); document.querySelector('[data-place-id="${p2}"]').click(); document.querySelector('[data-skill="doc"] [data-score="1"]').click(); })()`);
    info = await evaluate('({ placeIds: draft.placeIds.slice().sort(), dirty: draftDirty })');
    check('Evaluation draft records multiple selected places', info.dirty === true && info.placeIds.length === 2 && info.placeIds.indexOf(p1) !== -1 && info.placeIds.indexOf(p2) !== -1, { info, p1, p2 });
    await evaluate('document.querySelector("#eval-form").requestSubmit();');
    await waitFor('state.evaluations.length === ' + (evalCountBase + 1) + ' && location.hash === "#/alumno/demo-lucia"', 5000, 'evaluation with two places saved');
    await sleep(300);
    const savedEvalId = await evaluate('state.evaluations[state.evaluations.length - 1].id');
    info = await evaluate('(() => { const e = state.evaluations[state.evaluations.length - 1]; return { id: e.id, placeIds: e.placeIds, isNew: e.id === ' + JSON.stringify(savedEvalId) + ' }; })()');
    check('Evaluation with two places is saved with both place ids', info.placeIds.length === 2 && info.placeIds.indexOf(p1) !== -1 && info.placeIds.indexOf(p2) !== -1, info);

    await evaluate('navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form")) && draft && draft._key === "new:demo-lucia"', 4000, 'fresh eval draft for place deletion');
    await evaluate(`document.querySelector('[data-place-id="${p1}"]').click();`);
    info = await evaluate('({ placeIds: draft.placeIds.slice() })');
    check('New evaluation draft selects the place before deletion', info.placeIds.length === 1 && info.placeIds[0] === p1, info);
    await evaluate('(function () { window.__placeDone = false; onDeletePlace(' + JSON.stringify(p1) + ').then(function () { window.__placeDone = true; }); return true; })()');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'place delete confirm');
    info = await evaluate('({ title: (document.querySelector("#modal-root h2") || {}).textContent || "" })');
    check('Deleting an in-use place confirms with cleanup message', /Eliminar lugar/.test(info.title), info);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__placeDone === true', 5000, 'place deleted');
    await sleep(350);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const ev = state.evaluations.find((e) => e.id === ${JSON.stringify(savedEvalId)}) || {};
      const savedEv = (saved.evaluations || []).find((e) => e.id === ${JSON.stringify(savedEvalId)}) || {};
      return {
        placeRemoved: !state.places.some((p) => p.id === ${JSON.stringify(p1)}),
        placeStillListed: state.places.some((p) => p.id === ${JSON.stringify(p2)}),
        evalPlaceIds: ev.placeIds || [],
        savedEvalPlaceIds: savedEv.placeIds || [],
        draftPlaceIds: draft && Array.isArray(draft.placeIds) ? draft.placeIds.slice() : null,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Deleting an in-use place cleans evaluations, draft, storage and shows toast', info.placeRemoved && info.placeStillListed && info.evalPlaceIds.length === 1 && info.evalPlaceIds[0] === p2 && info.savedEvalPlaceIds.length === 1 && info.savedEvalPlaceIds[0] === p2 && info.draftPlaceIds !== null && info.draftPlaceIds.indexOf(p1) === -1 && /Lugar eliminado/.test(info.toast), info);

    // 48) Delete evaluation from profile and simulation from result view
    await evaluate('clearExamDraft(); draft = null; draftDirty = false; navigate("#/alumno/demo-lucia");');
    await waitFor(`Boolean(document.querySelector('[data-action="delete-eval"][data-id="${savedEvalId}"]'))`, 4000, 'history delete button');
    await evaluate(`document.querySelector('[data-action="delete-eval"][data-id="${savedEvalId}"]').click();`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete evaluation confirm');
    info = await evaluate('({ title: (document.querySelector("#modal-root h2") || {}).textContent || "" })');
    check('Delete evaluation dialog asks for confirmation', /Eliminar evaluación/.test(info.title), info);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('!state.evaluations.some((e) => e.id === ' + JSON.stringify(savedEvalId) + ')', 5000, 'evaluation deleted');
    await sleep(400);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return {
        exists: state.evaluations.some((e) => e.id === ${JSON.stringify(savedEvalId)}),
        savedExists: (saved.evaluations || []).some((e) => e.id === ${JSON.stringify(savedEvalId)}),
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Deleting evaluation removes it from state and storage with toast', !info.exists && !info.savedExists && /Evaluación eliminada/.test(info.toast), info);

    const simToDelete = await evaluate('state.simulations[0].id');
    const simsBefore = await evaluate('state.simulations.length');
    await evaluate('navigate("#/simulacion/resultado/" + state.simulations[0].id);');
    await waitFor('Boolean(document.querySelector(\'[data-action="delete-simulation"]\'))', 3000, 'simulation result for delete');
    await evaluate('document.querySelector("[data-action=\\"delete-simulation\\"]").click();');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete simulation confirm');
    info = await evaluate('({ title: (document.querySelector("#modal-root h2") || {}).textContent || "" })');
    check('Delete simulation dialog asks for confirmation', /Eliminar simulación/.test(info.title), info);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('state.simulations.length === ' + (simsBefore - 1), 5000, 'simulation deleted');
    await sleep(500);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { exists: state.simulations.some((s) => s.id === ${JSON.stringify(simToDelete)}), savedCount: (saved.simulations || []).length, stateCount: state.simulations.length, toast: (document.querySelector('#toast-root .toast') || {}).textContent || '' };
    })()`);
    check('Deleting simulation removes it from state and storage with toast', !info.exists && info.stateCount === simsBefore - 1 && info.savedCount === simsBefore - 1 && /Simulación eliminada/.test(info.toast), info);

    // 49) Two examiners with real exams and one practice exam excluded from analytics
    await evaluate('clearExamDraft(); state = freshState(); draft = null; draftDirty = false; ui.examinerView = ""; saveState(); navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("#examiners-form"))', 4000, 'examiners view multi');
    for (const name of ['Elena A', 'Marco B']) {
      await evaluate('document.querySelector("#examiner-name").value = ' + JSON.stringify(name) + '; document.querySelector("#examiners-form").requestSubmit();');
      await sleep(150);
    }
    info = await evaluate('({ count: state.examiners.length, names: state.examiners.map((x) => x.name), viewId: ui.examinerView, viewMatches: ui.examinerView === (state.examiners[1] || {}).id, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Two examiners added via form with second selected', info.count === 2 && info.names.join('|') === 'Elena A|Marco B' && info.viewMatches && /Examinador añadido/.test(info.toast), info);
    const elenaId = await evaluate('state.examiners[0].id');
    const marcoId = await evaluate('state.examiners[1].id');

    await evaluate('navigate("#/alumnos");');
    await waitFor('Boolean(document.querySelector("[data-action=\\"add-student\\"]"))', 3000, 'students list for examiners exam flow');
    await evaluate('document.querySelector("[data-action=\\"add-student\\"]").click();');
    await waitFor('Boolean(document.querySelector("#student-form"))', 3000, 'student modal for exam flow');
    await evaluate('document.querySelector("#student-name").value = "Piloto Prueba"; document.querySelector("#student-form").requestSubmit();');
    await waitFor('!document.querySelector("#student-form") && state.students.length === 1 && location.hash.indexOf("#/alumno/") === 0', 5000, 'student created for exam flow');
    await sleep(300);

    const takeExam = async (opts) => {
      await evaluate('navigate("#/simulacion");');
      await waitFor('Boolean(document.querySelector("#exam-start-form"))', 4000, 'exam hub for takeExam');
      if (opts.real) {
        await evaluate('document.querySelector("[data-exam-real-start]").click();');
        await sleep(80);
        await evaluate('(() => { const s = document.querySelector("[data-exam-start-examiner] select"); s.value = ' + JSON.stringify(opts.examinerId) + '; document.querySelector("#exam-start-form").requestSubmit(); })()');
      } else {
        await evaluate('document.querySelector("#exam-start-form").requestSubmit();');
      }
      await waitFor('location.hash.indexOf("#/simulacion/nueva/") === 0 && Boolean(document.querySelector("#exam-form"))', 5000, 'exam form for takeExam');
      await sleep(220);
      if (opts.fault) {
        await evaluate('document.querySelector(\'[data-exam-fault="14.2"] [data-exam-step="1"][data-sev="eliminatoria"]\').click();');
        await sleep(80);
      }
      await evaluate('document.querySelector("#exam-form").requestSubmit();');
      await waitFor('state.simulations.length === ' + opts.expectCount + ' && location.hash.indexOf("#/simulacion/resultado/") === 0', 5000, 'exam saved for takeExam');
      await sleep(250);
    };

    await takeExam({ real: true, examinerId: elenaId, fault: true, expectCount: 1 });
    info = await evaluate('(() => { const sim = state.simulations[0]; return { real: sim.isRealExam, examinerId: sim.examinerId, result: sim.result, meta: (document.querySelector(".exam-review-meta") || {}).textContent || "" }; })()');
    check('Real exam assigned to first examiner saves NO APTO', info.real === true && info.examinerId === elenaId && info.result === 'no-apto' && /Elena A/.test(info.meta), info);

    await takeExam({ real: true, examinerId: marcoId, fault: false, expectCount: 2 });
    info = await evaluate('(() => { const sim = state.simulations[1]; return { real: sim.isRealExam, examinerId: sim.examinerId, result: sim.result, meta: (document.querySelector(".exam-review-meta") || {}).textContent || "" }; })()');
    check('Real exam assigned to second examiner with no faults saves APTO', info.real === true && info.examinerId === marcoId && info.result === 'apto' && /Marco B/.test(info.meta), info);

    await takeExam({ real: false, fault: true, expectCount: 3 });
    info = await evaluate('(() => { const sim = state.simulations[2]; return { real: sim.isRealExam, examinerId: sim.examinerId, result: sim.result }; })()');
    check('Practice exam saves without examiner and is NO APTO', info.real === false && info.examinerId === null && info.result === 'no-apto', info);

    await evaluate('navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("#examiner-analytics")) && document.querySelectorAll(".examiner-card").length === 2', 4000, 'analytics with two examiners');
    info = await evaluate(`({
      realSims: realExamSimulations().length,
      elenaSims: simulationsForExaminer(${JSON.stringify(elenaId)}).length,
      marcoSims: simulationsForExaminer(${JSON.stringify(marcoId)}).length,
      totalSims: state.simulations.length,
      statValues: Array.from(document.querySelectorAll('#examiner-analytics .stat-value')).map((v) => v.textContent),
      cards: document.querySelectorAll('.examiner-card').length
    })`);
    check('Examiner analytics count only real exams assigned to valid examiners', info.realSims === 2 && info.elenaSims === 1 && info.marcoSims === 1 && info.totalSims === 3 && info.cards === 2 && JSON.stringify(info.statValues) === JSON.stringify(['2', '50%', '0,5']), info);

    // 50) Corrupted storage is backed up and recovers to fresh state
    info = await evaluate(`(() => {
      const prevRaw = localStorage.getItem(STORAGE_KEY);
      const prevRecovery = localStorage.getItem(RECOVERY_KEY);
      localStorage.removeItem(RECOVERY_KEY);
      localStorage.setItem(STORAGE_KEY, '{corrupto');
      let warningBefore = null;
      try { warningBefore = String(startupWarning || ''); } catch (err) {}
      const result = loadState();
      const backup = localStorage.getItem(RECOVERY_KEY);
      const warning = String(startupWarning || '');
      const fresh = Boolean(result && Array.isArray(result.students) && Array.isArray(result.evaluations) && result.students.length === 0 && result.evaluations.length === 0);
      if (prevRaw === null) localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, prevRaw);
      if (prevRecovery === null) localStorage.removeItem(RECOVERY_KEY); else localStorage.setItem(RECOVERY_KEY, prevRecovery);
      try { startupWarning = warningBefore; } catch (err) {}
      return { backup, warning, fresh };
    })()`);
    check('Corrupted storage is backed up to recovery key and returns fresh state', info.backup === '{corrupto' && info.fresh && /No se pudo leer el estado guardado/.test(info.warning), info);

    // 51) Settings form saves school, instructor and theme
    await evaluate('state = demoState(); saveState(); navigate("#/ajustes");');
    await waitFor('Boolean(document.querySelector("#settings-form"))', 3000, 'settings form');
    await evaluate(`(() => {
      document.querySelector('#settings-form [name="schoolName"]').value = 'Autoescuela Norte';
      document.querySelector('#settings-form [name="instructorName"]').value = 'Marta';
      const dark = document.querySelector('#settings-form input[name="theme"][value="dark"]');
      dark.click();
      document.querySelector('#settings-form').requestSubmit();
    })()`);
    await sleep(250);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return {
        school: state.settings.schoolName, instructor: state.settings.instructorName, theme: state.settings.theme,
        savedSchool: saved.settings.schoolName, savedInstructor: saved.settings.instructorName, savedTheme: saved.settings.theme,
        dataTheme: document.documentElement.getAttribute('data-theme'),
        colorScheme: document.documentElement.style.colorScheme,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Settings form persists school, instructor and dark theme', info.school === 'Autoescuela Norte' && info.instructor === 'Marta' && info.theme === 'dark' && info.savedSchool === 'Autoescuela Norte' && info.savedInstructor === 'Marta' && info.savedTheme === 'dark' && info.dataTheme === 'dark' && info.colorScheme === 'dark' && /Ajustes guardados/.test(info.toast), info);

    // 52) Backup banner, rumboBackupResult contract and onExport payload/date
    info = await evaluate(`(() => {
      state = demoState(); state.settings.lastBackupAt = null; state.settings.theme = 'auto'; saveState();
      navigate('#/inicio');
      return true;
    })()`);
    await waitFor('Boolean(document.querySelector(".banner"))', 4000, 'home backup banner');
    info = await evaluate('({ banner: (document.querySelector(".banner") || {}).textContent || "", exportBtn: Boolean(document.querySelector(".banner [data-action=\\"export\\"]")) })');
    check('Home shows backup reminder banner when no backup exists', /Todavía no has descargado/.test(info.banner) && info.exportBtn, info);

    info = await evaluate(`(() => {
      window.rumboBackupResult('ok');
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const afterOk = { lastBackupAt: state.settings.lastBackupAt, savedLastBackupAt: saved.settings.lastBackupAt, toast: (document.querySelector('#toast-root .toast') || {}).textContent || '', banner: Boolean(document.querySelector('.banner')) };
      window.rumboBackupResult('error');
      const afterFail = { lastBackupAt: state.settings.lastBackupAt, toast: (document.querySelector('#toast-root .toast') || {}).textContent || '' };
      return { afterOk, afterFail };
    })()`);
    check('rumboBackupResult ok stores date, removes banner and toasts success', info.afterOk.lastBackupAt && info.afterOk.lastBackupAt === info.afterOk.savedLastBackupAt && /Copia de seguridad guardada/.test(info.afterOk.toast) && !info.afterOk.banner, info.afterOk);
    check('rumboBackupResult error keeps date and toasts failure', info.afterFail.lastBackupAt === info.afterOk.lastBackupAt && /No se guardó la copia/.test(info.afterFail.toast), info.afterFail);

    info = await evaluate(`(async () => {
      window.__exported = null;
      const orig = downloadFile;
      downloadFile = function (filename, content) { window.__exported = { filename, content }; };
      state.settings.lastBackupAt = null;
      try { await onExport(); } finally { downloadFile = orig; }
      const payload = JSON.parse(window.__exported.content);
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return {
        filename: window.__exported.filename,
        app: payload.app, version: payload.version,
        students: payload.students.length, places: payload.places.length, examiners: payload.examiners.length,
        simulations: payload.simulations.length, examinerRoutes: payload.examinerRoutes.length,
        lastBackupAt: state.settings.lastBackupAt, savedLastBackupAt: saved.settings.lastBackupAt,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Export writes full payload, updates lastBackupAt and toasts', /^evaluacion-practicas-copia-\d{4}-\d{2}-\d{2}\.json$/.test(info.filename) && info.app === 'evaluacion-practicas' && info.version === 1 && info.students === 5 && info.places === 6 && info.examiners === 3 && info.simulations === 9 && info.examinerRoutes >= 2 && Boolean(info.lastBackupAt) && info.lastBackupAt === info.savedLastBackupAt && /Copia de seguridad descargada/.test(info.toast), info);

    // 53) Invalid backup file is rejected without touching current state
    info = await evaluate(`(() => {
      state = demoState(); saveState();
      window.__badImport = false;
      onImportFile(new File(['{no es json'], 'roto.json', { type: 'application/json' })).then(() => { window.__badImport = true; });
      return true;
    })()`);
    await waitFor('window.__badImport === true', 4000, 'invalid import rejected');
    info = await evaluate('({ students: state.students.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "", modal: Boolean(document.querySelector("#modal-root .modal")) })');
    check('Corrupted backup import is rejected with error toast and no dialog', info.students === 5 && /No se pudo leer la copia/.test(info.toast) && !info.modal, info);

    // 53b) Native backup read decodes BOM bytes, restores data and import action uses native picker
    info = await evaluate(`(() => {
      state = demoState(); saveState();
      window.__prevBackup = window.AndroidBackup;
      window.__picked = 0;
      window.AndroidBackup = { pickBackup: function () { window.__picked += 1; } };
      onImportAction();
      const backup = {
        app: 'evaluacion-practicas', version: 1,
        settings: { schoolName: 'Nativa', instructorName: 'Ana', theme: 'dark', lastBackupAt: null },
        students: [{ id: 'st_n1', name: 'Alumno Nativo', phone: '', email: '', permit: 'B', startDate: '', notes: '', archived: false, createdAt: '2026-01-01T00:00:00.000Z' }],
        evaluations: [], places: [], examiners: [], simulations: [], examinerRoutes: []
      };
      const bytes = new TextEncoder().encode('\\uFEFF' + JSON.stringify(backup));
      let bin = '';
      for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
      window.rumboBackupRead('ok', 'copia-bom.json', btoa(bin), '');
      return { picked: window.__picked };
    })()`);
    check('Import action uses native AndroidBackup.pickBackup when available', info.picked === 1, info);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'native import confirm dialog');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('state.students.length === 1 && state.students[0].name === "Alumno Nativo" && location.hash === "#/inicio"', 4000, 'native import finished');
    info = await evaluate(`(() => {
      const out = {
        students: state.students.length,
        name: state.students[0] && state.students[0].name,
        school: state.settings.schoolName,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
      if (window.__prevBackup === undefined) delete window.AndroidBackup;
      else window.AndroidBackup = window.__prevBackup;
      delete window.__prevBackup;
      return out;
    })()`);
    check('Native backup read decodes BOM and restores data', info.students === 1 && info.name === 'Alumno Nativo' && info.school === 'Nativa' && /Copia restaurada/.test(info.toast), info);

    info = await evaluate(`(() => {
      window.rumboBackupRead('error', '', '', 'el archivo está vacío');
      return { toast: (document.querySelector('#toast-root .toast') || {}).textContent || '' };
    })()`);
    check('Native backup read error reports clear message', /No se pudo leer la copia: el archivo está vacío/.test(info.toast), info);

    // 54) CSP meta blocks network and allows hashed inline scripts
    info = await evaluate(`(() => {
      const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      const content = meta ? meta.getAttribute('content') : '';
      return {
        exists: Boolean(meta),
        defaultNone: /default-src 'none'/.test(content),
        scriptHashes: (content.match(/sha256-/g) || []).length,
        connectNone: /connect-src 'none'/.test(content),
        styleInline: /style-src 'unsafe-inline'/.test(content),
        img: /img-src 'self' data: blob:/.test(content)
      };
    })()`);
    check('CSP meta blocks network and allows hashed inline scripts', info.exists && info.defaultNone && info.scriptHashes === 2 && info.connectNone && info.styleInline && info.img, info);

    // 55) Native Android file bridge saves GPX and PNG via SAF callback
    info = await evaluate(`(async () => {
      const prevBackup = window.AndroidBackup;
      const calls = [];
      window.AndroidBackup = {
        saveFile: function (name, mime, b64) { calls.push({ name: name, mime: mime, b64: b64 }); }
      };
      const native = downloadFile('ruta-test.gpx', '<gpx>á</gpx>', 'application/gpx+xml');
      const decoded = calls[0] ? new TextDecoder().decode(Uint8Array.from(atob(calls[0].b64), (c) => c.charCodeAt(0))) : '';
      window.rumboFileResult('ok', 'ruta-test.gpx');
      const okToast = (document.querySelector('#toast-root .toast') || {}).textContent || '';
      window.rumboFileResult('cancel', 'ruta-test.gpx');
      const cancelToast = (document.querySelector('#toast-root .toast') || {}).textContent || '';
      const prevBlob = reportPngBlob;
      const prevName = reportPngName;
      reportPngBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' });
      reportPngName = 'informe-test.png';
      await downloadReportPng();
      const pngCall = calls[calls.length - 1];
      reportPngBlob = prevBlob;
      reportPngName = prevName;
      if (prevBackup === undefined) delete window.AndroidBackup;
      else window.AndroidBackup = prevBackup;
      return {
        native: native,
        calls: calls.length,
        gpxName: calls[0] && calls[0].name,
        gpxMime: calls[0] && calls[0].mime,
        decoded: decoded,
        okToast: okToast,
        cancelToast: cancelToast,
        pngName: pngCall && pngCall.name,
        pngMime: pngCall && pngCall.mime,
        pngB64: pngCall && pngCall.b64
      };
    })()`);
    check('Native AndroidBackup.saveFile saves GPX as UTF-8 base64 and reports result', info.native === true && info.gpxName === 'ruta-test.gpx' && info.gpxMime === 'application/gpx+xml' && info.decoded === '<gpx>á</gpx>' && /Archivo guardado: ruta-test\.gpx/.test(info.okToast) && /No se guardó el archivo/.test(info.cancelToast), info);
    check('Native AndroidBackup.saveFile saves PNG report blob as image/png', info.pngName === 'informe-test.png' && info.pngMime === 'image/png' && info.pngB64 === 'iVBORw0KGgo=', { pngName: info.pngName, pngMime: info.pngMime, pngB64: info.pngB64 });

    // 56) Native AndroidGps bridge records evaluation and examiner routes
    info = await evaluate(`(() => {
      const prevGps = window.AndroidGps;
      const stats = { starts: 0, stops: 0 };
      window.AndroidGps = {
        start: function () { stats.starts += 1; return true; },
        stop: function () { stats.stops += 1; }
      };
      state = freshState();
      state.students = [{ id: 'st_gps', name: 'GPS Test', archived: false }];
      state.examiners = [{ id: 'exm_gps', name: 'Examinador GPS' }];
      draft = { id: null, studentId: 'st_gps', route: null, placeIds: [], scores: {} };
      draftDirty = false;
      routeLive = { state: 'idle', message: '' };
      const started = startRouteTracking();
      const watchAfterStart = routeWatch;
      window.rumboGpsUpdate({ latitude: 28.1234567, longitude: -15.4567891, accuracy: 6.5, timestamp: 1700000000000 });
      window.rumboGpsUpdate({ latitude: 28.1234567, longitude: -15.4567891, accuracy: 6.5, timestamp: 1700000005000 });
      window.rumboGpsUpdate({ latitude: 28.1244567, longitude: -15.4567891, accuracy: 6.5, timestamp: 1700000006000 });
      window.rumboGpsUpdate({ latitude: 28.1304567, longitude: -15.4567891, accuracy: 6.5, timestamp: 1700000006500 });
      window.rumboGpsUpdate({ latitude: 28.1254567, longitude: -15.4567891, accuracy: 6.5, timestamp: 1700000012000 });
      const points = draft.route ? draft.route.points.map((p) => ({ lat: p.lat, lng: p.lng, acc: p.acc, t: p.t })) : [];
      const live = routeLive.state;
      stopRouteTracking();
      const afterStop = {
        watch: routeWatch,
        enabled: draft.route && draft.route.enabled,
        ended: Boolean(draft.route && draft.route.endedAt),
        live: routeLive.state
      };
      draft = { id: null, studentId: 'st_gps', route: null, placeIds: [], scores: {} };
      draftDirty = false;
      routeLive = { state: 'idle', message: '' };
      startRouteTracking();
      window.rumboGpsError(1, 'Permiso denegado');
      const errState = {
        watch: routeWatch,
        route: draft.route,
        live: routeLive.state,
        message: routeLive.message,
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
      examinerRouteSession = null;
      examinerRouteLive = { state: 'idle', message: '' };
      const startedEx = startExaminerRoute('exm_gps');
      window.rumboGpsUpdate({ latitude: 28.2, longitude: -15.5, accuracy: 5, timestamp: 1700000100000 });
      window.rumboGpsUpdate({ latitude: 28.201, longitude: -15.5, accuracy: 5, timestamp: 1700000106000 });
      const exPoints = examinerRouteSession ? examinerRouteSession.route.points.length : 0;
      const exWatch = examinerRouteWatch;
      finishExaminerRoute();
      const exSaved = state.examinerRoutes.filter((r) => r.examinerId === 'exm_gps').length;
      const finalStops = stats.stops;
      if (prevGps === undefined) delete window.AndroidGps;
      else window.AndroidGps = prevGps;
      draft = null;
      draftDirty = false;
      routeWatch = null;
      examinerRouteWatch = null;
      examinerRouteSession = null;
      return {
        started: started, watchAfterStart: watchAfterStart, points: points, live: live,
        afterStop: afterStop, stats: stats, errState: errState, startedEx: startedEx,
        exPoints: exPoints, exWatch: exWatch, exSaved: exSaved, finalStops: finalStops
      };
    })()`);
    check('Native GPS start uses AndroidGps and stores filtered evaluation points', info.started === true && info.watchAfterStart === 'native' && info.points.length === 3 && info.points[0].lat === 28.123457 && info.points[0].lng === -15.456789 && info.points[0].acc === 6.5 && info.points[0].t === 1700000000000 && info.points[1].lat === 28.124457 && info.points[1].t === 1700000006000 && info.points[2].lat === 28.125457 && info.points[2].t === 1700000012000 && info.live === 'recording' && info.afterStop.watch === null && info.afterStop.enabled === false && info.afterStop.ended === true && info.afterStop.live === 'paused', info);
    check('Native GPS error stops tracking and clears empty route with permission toast', info.errState.watch === null && info.errState.route === null && info.errState.live === 'error' && /Permiso de ubicación denegado/.test(info.errState.message) && /Permiso de ubicación denegado/.test(info.errState.toast), info.errState);
    check('Native GPS records examiner route, saves it and stops service', info.startedEx === true && info.exWatch === 'native' && info.exPoints === 2 && info.exSaved === 1 && info.finalStops === 3, info);

    // 57) commitState rollback, resetDrafts and saveState failure handling
    info = await evaluate(`(() => {
      const prevSet = Storage.prototype.setItem;
      const prevErr = console.error;
      let rollbacks = 0;
      let result = {};
      let toastText = '';
      console.error = function () {};
      try {
        Storage.prototype.setItem = function () { throw new Error('cuota'); };
        const ok = commitState(() => { rollbacks += 1; });
        const ok2 = saveState();
        toastText = (document.querySelector('#toast-root .toast') || {}).textContent || '';
        result = { ok: ok, ok2: ok2, rollbacks: rollbacks };
      } finally {
        Storage.prototype.setItem = prevSet;
        console.error = prevErr;
      }
      draft = { id: 'x' };
      draftDirty = true;
      examDraft = { studentId: 's' };
      examDirty = true;
      resetDrafts();
      const cleared = { draft: draft, dirty: draftDirty, exam: examDraft, examDirty: examDirty };
      return { result: result, toastText: toastText, cleared: cleared };
    })()`);
    check('commitState runs rollback and saveState reports storage failure', info.result.ok === false && info.result.ok2 === false && info.result.rollbacks === 1 && /No se pudo guardar/.test(info.toastText), info);
    check('resetDrafts clears evaluation and simulation drafts', info.cleared.draft === null && info.cleared.dirty === false && info.cleared.exam === null && info.cleared.examDirty === false, info.cleared);

    // 58) GitHub updater: settings panel, manual check and status callbacks
    await evaluate(`(() => {
      window.__prevUpdater = window.AndroidUpdater;
      window.__updateCalls = [];
      window.AndroidUpdater = {
        getVersionName: function () { return APP_VERSION_NAME; },
        getVersionCode: function () { return APP_VERSION_CODE; },
        check: function (manual) { window.__updateCalls.push(manual); }
      };
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      navigate('#/ajustes');
      return true;
    })()`);
    await waitFor('Boolean(document.querySelector("#update-panel"))', 4000, 'settings update panel');
    info = await evaluate(`(() => {
      const panel = document.querySelector('#update-panel');
      const btn = document.querySelector('[data-action="check-update"]');
      const link = panel ? panel.querySelector('a[href="' + UPDATE_RELEASES_URL + '"]') : null;
      const about = document.querySelector('.about');
      const sideFoot = document.querySelector('.side-foot');
      const initial = {
        hasPanel: Boolean(panel),
        text: panel ? panel.textContent : '',
        btnText: btn ? btn.textContent : '',
        btnDisabled: btn ? btn.disabled : null,
        link: link ? link.getAttribute('href') : '',
        about: about ? about.textContent : '',
        sideFoot: sideFoot ? sideFoot.textContent : '',
        appVersionName: APP_VERSION_NAME,
        appVersionCode: APP_VERSION_CODE
      };
      btn.click();
      const during = {
        calls: window.__updateCalls.slice(),
        state: updateStatus.state,
        disabled: document.querySelector('[data-action="check-update"]').disabled,
        statusText: document.querySelector('#update-status').textContent
      };
      document.querySelector('[data-action="check-update"]').click();
      const afterSecond = window.__updateCalls.slice();
      return { initial: initial, during: during, afterSecond: afterSecond };
    })()`);
    check('Settings shows update panel with version and manual button', info.initial.hasPanel === true && info.initial.appVersionName === __version.versionName && info.initial.appVersionCode === __version.versionCode && info.initial.text.includes('Versión instalada') && info.initial.text.includes(__version.versionName) && !info.initial.text.includes('(código') && !info.initial.text.includes('Si hay un APK') && info.initial.btnText.includes('Buscar actualización') && info.initial.btnDisabled === false && info.initial.link === '' && info.initial.about.includes('Versión ' + __version.versionName) && info.initial.sideFoot.includes('v' + __version.versionName), info.initial);
    check('Manual update check calls native bridge once and disables button while busy', info.during.calls.length === 1 && info.during.calls[0] === true && info.during.state === 'checking' && info.during.disabled === true && info.afterSecond.length === 1, { during: info.during, afterSecond: info.afterSecond });

    info = await evaluate(`(() => {
      const toastRoot = document.querySelector('#toast-root');
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('downloading', 'Descargando actualización…', 42);
      const bar = document.querySelector('#update-status .update-progress span');
      const downloading = {
        state: updateStatus.state,
        progress: updateStatus.progress,
        statusText: document.querySelector('#update-status').textContent,
        barWidth: bar ? bar.style.width : '',
        toast: toastRoot.textContent,
        disabled: document.querySelector('[data-action="check-update"]').disabled
      };
      window.rumboUpdateStatus('up-to-date', 'Ya tienes la última versión (v' + APP_VERSION_NAME + ').', 0);
      const upToDate = {
        state: updateStatus.state,
        statusText: document.querySelector('#update-status').textContent,
        toast: toastRoot.textContent,
        disabled: document.querySelector('[data-action="check-update"]').disabled
      };
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      const autoStarted = startAutoUpdateCheck();
      const autoLastCall = window.__updateCalls[window.__updateCalls.length - 1];
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('up-to-date', 'Ya tienes la última versión.', 0);
      const autoUpToDateToast = toastRoot.textContent;
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      checkForAppUpdate({ manual: false });
      window.rumboUpdateStatus('downloading', 'Nueva versión disponible: descargando actualización…', 10);
      const autoDownloadToast = toastRoot.textContent;
      window.rumboUpdateStatus('downloading', 'Nueva versión disponible: descargando actualización…', 50);
      const autoDownloadToast2 = toastRoot.textContent;
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('error', 'Sin conexión con GitHub', 0);
      const autoErrorToast = toastRoot.textContent;
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      checkForAppUpdate({ manual: true });
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('error', 'Sin conexión con GitHub', 0);
      const manualError = {
        state: updateStatus.state,
        toast: toastRoot.textContent,
        disabled: document.querySelector('[data-action="check-update"]').disabled
      };
      updateStatus = { state: 'idle', message: '', progress: 0 };
      checkForAppUpdate({ manual: true });
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('permission', 'Activa la instalación de apps desconocidas', 0);
      const permissionToast = toastRoot.textContent;
      toastRoot.innerHTML = '';
      window.rumboUpdateStatus('installing', 'Instalador abierto', 0);
      const installing = {
        toast: toastRoot.textContent,
        state: updateStatus.state,
        disabled: document.querySelector('[data-action="check-update"]').disabled
      };
      return {
        downloading: downloading, upToDate: upToDate, autoStarted: autoStarted, autoLastCall: autoLastCall,
        autoUpToDateToast: autoUpToDateToast, autoDownloadToast: autoDownloadToast, autoDownloadToast2: autoDownloadToast2,
        autoErrorToast: autoErrorToast, manualError: manualError, permissionToast: permissionToast, installing: installing
      };
    })()`);
    check('Update status shows download progress, up-to-date state and manual toasts', info.downloading.state === 'downloading' && info.downloading.progress === 42 && /42%/.test(info.downloading.statusText) && info.downloading.barWidth === '42%' && /Descargando actualización/.test(info.downloading.toast) && info.downloading.disabled === true && info.upToDate.state === 'up-to-date' && /Ya tienes la última versión/.test(info.upToDate.statusText) && /Ya tienes la última versión/.test(info.upToDate.toast) && info.upToDate.disabled === false, info);
    check('Auto check is silent unless a new version is downloading', info.autoStarted === true && info.autoLastCall === false && info.autoUpToDateToast === '' && /Nueva versión disponible/.test(info.autoDownloadToast) && info.autoDownloadToast2 === info.autoDownloadToast && info.autoErrorToast === '', { autoStarted: info.autoStarted, autoLastCall: info.autoLastCall, autoUpToDateToast: info.autoUpToDateToast, autoDownloadToast: info.autoDownloadToast, autoDownloadToast2: info.autoDownloadToast2, autoErrorToast: info.autoErrorToast });
    check('Manual update errors, permission and installer states notify the user', info.manualError.state === 'error' && /Sin conexión con GitHub/.test(info.manualError.toast) && info.manualError.disabled === false && /apps desconocidas/.test(info.permissionToast) && /Instalador abierto/.test(info.installing.toast) && info.installing.state === 'installing' && info.installing.disabled === true, { manualError: info.manualError, permissionToast: info.permissionToast, installing: info.installing });

    // 59) Browser fallback when native updater is unavailable
    info = await evaluate(`(() => {
      const toastRoot = document.querySelector('#toast-root');
      delete window.AndroidUpdater;
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      toastRoot.innerHTML = '';
      const browserResult = checkForAppUpdate({ manual: true });
      const unsupported = {
        result: browserResult,
        state: updateStatus.state,
        statusText: document.querySelector('#update-status').textContent,
        link: Boolean(document.querySelector('#update-status a[href="' + UPDATE_RELEASES_URL + '"]')),
        toast: toastRoot.textContent,
        auto: startAutoUpdateCheck()
      };
      window.AndroidUpdater = window.__prevUpdater;
      if (window.__prevUpdater === undefined) delete window.AndroidUpdater;
      updateStatus = { state: 'idle', message: '', progress: 0 };
      updateCheckWasManual = false;
      delete window.__prevUpdater;
      delete window.__updateCalls;
      navigate('#/inicio');
      return { unsupported: unsupported };
    })()`);
    check('Browser fallback explains updater is Android-only and links to GitHub releases', info.unsupported.result === false && info.unsupported.state === 'unsupported' && /solo está disponible en la app Android/.test(info.unsupported.statusText) && info.unsupported.link === true && /app Android/.test(info.unsupported.toast) && info.unsupported.auto === false, info.unsupported);

    // 60) Dos pestañas abiertas: lo que guarda una no lo borra la otra
    {
      await evaluate(`(() => { state = demoState(); saveState(); navigate('#/inicio'); return true; })()`);
      const tab = await getJson('http://127.0.0.1:' + PORT + '/json/new?' + APP_URL, 'PUT');
      const tabWs = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { tabWs.onopen = resolve; tabWs.onerror = reject; });
      let tabSeq = 0;
      const inTab = (expression) => new Promise((resolve) => {
        const id = ++tabSeq;
        const onMessage = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.id !== id) return;
          tabWs.removeEventListener('message', onMessage);
          resolve(msg.result && msg.result.result ? msg.result.result.value : undefined);
        };
        tabWs.addEventListener('message', onMessage);
        tabWs.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
      });
      for (let i = 0; i < 50 && !(await inTab(`typeof state === 'object' && state.students.length === 5`)); i++) await sleep(100);
      const before = await evaluate(`(() => {
        const n = state.evaluations.length;
        const base = state.evaluations.find((e) => e.route);
        state.evaluations.push(Object.assign({}, base, { id: 'dos-pestanas' }));
        saveState();
        return n;
      })()`);
      await sleep(400);
      const other = await inTab(`(() => { state.places.push({ id: 'lugar-2', name: 'Otra pestaña', createdAt: new Date().toISOString() }); saveState(); return state.evaluations.length; })()`);
      await sleep(400);
      info = await evaluate(`(() => {
        const saved = normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
        const ev = saved.evaluations.find((e) => e.id === 'dos-pestanas');
        return { total: saved.evaluations.length, route: Boolean(ev && ev.route && ev.route.points.length), place: state.places.some((p) => p.id === 'lugar-2') };
      })()`);
      check('Two open tabs: saving in one keeps what the other saved', other === before + 1 && info.total === before + 1 && info.route && info.place, { before, other, info });
      tabWs.close();
      await fetch('http://127.0.0.1:' + PORT + '/json/close/' + tab.id);
    }

    // Cleanup for final console-error checks
    await evaluate(`(() => {
      try { clearExamDraft(); } catch (err) {}
      draft = null; draftDirty = false;
      state = demoState(); state.settings.theme = 'auto'; state.settings.lastBackupAt = null; saveState();
      applyTheme(); ui.studentSearch = ''; ui.studentFilter = 'active'; ui.examinerView = '';
      navigate('#/inicio');
      return true;
    })()`);
    await sleep(300);
