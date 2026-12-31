const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.resolve(__dirname, '..');
const TMP = process.env.RUMBO_TMP || path.join(os.tmpdir(), 'rumbo-e2e');
fs.mkdirSync(TMP, { recursive: true });
const PORT = Number(process.env.RUMBO_CDP_PORT || 9333);
const PROFILE = path.join(TMP, 'edge-test-profile-' + Date.now());
const APP_URL = 'file:///' + ROOT.replace(/\\/g, '/') + '/index.html';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function getJson(url, method) {
  const res = await fetch(url, { method: method || 'GET' });
  return res.json();
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const edge = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-features=msEdgeSplashScreen', '--user-data-dir=' + PROFILE,
    '--remote-debugging-port=' + PORT, '--window-size=1280,900', 'about:blank'
  ], { stdio: 'ignore' });

  let page;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await getJson('http://127.0.0.1:' + PORT + '/json/list');
      page = list.find((t) => t.type === 'page');
      if (page) break;
    } catch (e) { /* waiting */ }
    await sleep(250);
  }
  if (!page) throw new Error('No se pudo conectar a Edge');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) events.push(msg);
  };
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) {
      throw new Error('Page exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result.value;
  }
  async function waitFor(expression, timeout, label) {
    const start = Date.now();
    while (Date.now() - start < (timeout || 8000)) {
      const v = await evaluate('Boolean(' + expression + ')');
      if (v) return true;
      await sleep(100);
    }
    throw new Error('Timeout waiting for: ' + (label || expression));
  }

  const results = [];
  function check(name, cond, extra) {
    results.push({ name, pass: Boolean(cond), extra: extra || '' });
    console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  }

  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.navigate', { url: APP_URL });
    await waitFor('document.readyState === "complete" && typeof render === "function"', 10000, 'app loaded');
    await sleep(300);

    // Capture console/page errors
    const errors = [];
    events.filter((e) => e.method === 'Runtime.exceptionThrown').forEach((e) => errors.push(JSON.stringify(e.params.exceptionDetails)));

    // 1) Fresh state and Lugares view
    await evaluate('state = freshState(); draft = null; lastRenderedHash = "#/inicio"; location.hash = "#/lugares"; render();');
    let info = await evaluate('({ title: document.title, hasForm: Boolean(document.querySelector("#places-form")), hasEmpty: Boolean(document.querySelector(".empty")), navActive: (document.querySelector(".side-link.active") || {}).textContent, navCount: document.querySelectorAll(".side-nav .side-link").length, tabCount: document.querySelectorAll(".tabbar .tab").length, sideLabels: Array.from(document.querySelectorAll(".side-nav .side-link span")).map((el) => el.textContent), tabLabels: Array.from(document.querySelectorAll(".tabbar .tab span:last-child")).map((el) => el.textContent), tabAria: Array.from(document.querySelectorAll(".tabbar .tab")).map((el) => el.getAttribute("aria-label")) })');
    check('Lugares view loads with form and empty state', info.hasForm && info.hasEmpty, info);
    check('Nav active is Lugares and nav contains 6 items with Examinadores tab', info.navActive === 'Lugares' && info.navCount === 6 && info.tabCount === 6 && info.sideLabels.includes('Examinadores') && info.tabLabels.includes('Examin.') && info.tabAria.includes('Examinadores'), { navActive: info.navActive, navCount: info.navCount, tabCount: info.tabCount, sideLabels: info.sideLabels, tabLabels: info.tabLabels, tabAria: info.tabAria });

    // 2) Add places through the actual form
    const placeNames = ['Glorieta de Colón', 'Parking en batería', 'Calle con obras', 'Incorporación a autovía', 'Zona escolar'];
    for (const name of placeNames) {
      await evaluate('document.querySelector("#place-name").value = ' + JSON.stringify(name) + '; document.querySelector("#places-form").requestSubmit();');
      await sleep(120);
    }
    info = await evaluate('({ count: state.places.length, rows: document.querySelectorAll(".place-row").length, saved: JSON.parse(localStorage.getItem("evaluacion-practicas-v1") || localStorage.getItem(Object.keys(localStorage)[0]) || "{}").places, focusId: document.activeElement && document.activeElement.id })');
    check('Adding 5 places persists in state and list', info.count === 5 && info.rows === 5, { count: info.count, rows: info.rows, focusId: info.focusId });
    check('Places stored in localStorage', Array.isArray(info.saved) && info.saved.length === 5, info.saved && info.saved.map((p) => p.name));

    // duplicate rejection
    await evaluate('document.querySelector("#place-name").value = "  glorieta de colón  "; document.querySelector("#places-form").requestSubmit();');
    await sleep(150);
    info = await evaluate('({ count: state.places.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Duplicate place is rejected', info.count === 5 && /ya está en la lista/.test(info.toast), info);

    // empty submit rejection
    await evaluate('document.querySelector("#place-name").value = "   "; document.querySelector("#places-form").requestSubmit();');
    await sleep(100);
    info = await evaluate('state.places.length');
    check('Empty place name is rejected', info === 5, info);

    // 3) Create student through actual modal form
    await evaluate('navigate("#/alumnos");');
    await sleep(200);
    await evaluate('document.querySelector("[data-action=\\"add-student\\"]").click();');
    await waitFor('document.querySelector("#student-form")', 3000, 'student modal');
    await evaluate('document.querySelector("#student-name").value = "Lucía Fernández"; document.querySelector("[name=phone]").value = "612 345 678"; document.querySelector("#student-form").requestSubmit();');
    await waitFor('state.students.length === 1 && location.hash.indexOf("#/alumno/") === 0', 4000, 'student saved');
    await sleep(250);
    const studentId = await evaluate('state.students[0].id');
    check('Student created and profile opens', Boolean(studentId), studentId);

    // 4) Eval form places grid
    await evaluate('navigate("#/evaluar/" + state.students[0].id);');
    await waitFor('document.querySelector("#eval-form")', 3000, 'eval form');
    info = await evaluate(`(() => {
      const grid = document.querySelector('.places-grid');
      const checks = Array.from(document.querySelectorAll('[data-place-id]'));
      const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
      return { gridExists: Boolean(grid), checks: checks.length, cols, labels: Array.from(document.querySelectorAll('.place-check span')).map(s => s.textContent) };
    })()`);
    check('Eval form shows 5 place checkboxes in 4-column grid', info.gridExists && info.checks === 5 && info.cols === 4, info);

    // Toggle checkboxes
    await evaluate('document.querySelectorAll("[data-place-id]")[0].click(); document.querySelectorAll("[data-place-id]")[2].click();');
    info = await evaluate('({ placeIds: draft.placeIds, dirty: draftDirty, checked: document.querySelectorAll("[data-place-id]:checked").length })');
    check('Checking places updates draft.placeIds', info.placeIds.length === 2 && info.checked === 2 && info.dirty === true, info);

    // Score and submit evaluation
    await evaluate('document.querySelector("[data-skill=\\"doc\\"] [data-score=\\"2\\"]").click();');
    await evaluate('document.getElementById("eval-form").requestSubmit();');
    await waitFor('state.evaluations.length === 1 && location.hash.indexOf("#/alumno/") === 0', 4000, 'evaluation saved');
    await sleep(300);
    info = await evaluate('({ placeIds: state.evaluations[0].placeIds, placesText: (document.querySelector(".history-places") || {}).textContent || "", toast: (document.querySelector("#toast-root .toast") || {}).textContent || "", evalFormGone: !document.querySelector("#eval-form") })');
    check('Evaluation saves selected places', Array.isArray(info.placeIds) && info.placeIds.length === 2, info.placeIds);
    check('History item displays selected places', /Glorieta de Colón/.test(info.placesText) && /Calle con obras/.test(info.placesText), info.placesText);
    check('Evaluation saved and navigated to profile', info.evalFormGone, info.toast);

    // Edit evaluation pre-checks existing places
    const evalId = await evaluate('state.evaluations[0].id');
    await evaluate('navigate("#/evaluacion/" + state.evaluations[0].id + "/editar");');
    await waitFor('document.querySelector("#eval-form")', 3000, 'edit form');
    info = await evaluate('({ checked: document.querySelectorAll("[data-place-id]:checked").length, draftIds: draft.placeIds.slice() })');
    check('Editing evaluation restores checked places', info.checked === 2 && info.draftIds.length === 2, info);
    // leave edit without saving (go back to profile discarding)
    await evaluate('draftDirty = false; draft = null; navigate("#/alumno/" + state.students[0].id);');
    await waitFor('document.querySelector("[data-action=\\"profile-png\\"]")', 3000, 'profile png button');
    info = await evaluate('({ buttons: Array.from(document.querySelectorAll(".profile-actions .btn")).map(b => b.textContent.trim()) })');
    check('Profile has Informe button', info.buttons.some((t) => t === 'Informe'), info.buttons);

    info = await evaluate(`(async () => {
      const calls = [];
      window.AndroidApp = { shareWhatsApp: (name, data, phone) => { calls.push({ name, size: data.length, phone }); return true; } };
      const s = state.students[0];
      const phone = s.phone; s.phone = '612 345 678';
      await onProfilePng(null, s.id);
      s.phone = phone; delete window.AndroidApp;
      return { calls, modal: Boolean(document.querySelector('.report-preview-wrap')) };
    })()`);
    check('Informe goes straight to WhatsApp on Android', info.calls.length === 1 && info.calls[0].phone === '34612345678' && info.calls[0].size > 1000 && /\.png$/.test(info.calls[0].name) && !info.modal, info);

    info = await evaluate(`(async () => {
      const id = state.students[0].id;
      openStudentModal(id);
      document.querySelector('#student-form [name="birthDate"]').value = '2004-05-17';
      onSaveStudent(document.querySelector('#student-form'));
      await new Promise((r) => setTimeout(r, 300));
      return { saved: JSON.parse(localStorage.getItem(STORAGE_KEY)).students.find((s) => s.id === id).birthDate, shown: document.querySelector('.profile-meta').textContent };
    })()`);
    check('Student form saves and shows the birth date', info.saved === '2004-05-17' && /Nacido el 17/.test(info.shown), info);

    // 5) Generate PNG via actual button click
    await evaluate('document.querySelector("[data-action=\\"profile-png\\"]").click();');
    await waitFor('Boolean(document.querySelector(".report-preview-wrap img")) && Boolean(reportPngBlob)', 15000, 'report modal');
    info = await evaluate(`(async () => {
      await new Promise((resolve) => {
        const img = document.querySelector('.report-preview-wrap img');
        if (img.complete && img.naturalWidth) return resolve();
        img.onload = resolve; img.onerror = resolve; setTimeout(resolve, 3000);
      });
      const img = document.querySelector('.report-preview-wrap img');
      const buf = new Uint8Array(await reportPngBlob.arrayBuffer());
      const sig = Array.from(buf.slice(0, 8));
      const dv = new DataView(buf.buffer);
      const pngW = dv.getUint32(16), pngH = dv.getUint32(20);
      const dataUrl = await blobToDataUrl(reportPngBlob);
      const buttons = Array.from(document.querySelectorAll('#modal-root .modal-actions .btn')).map(b => b.textContent.trim());
      return {
        blobType: reportPngBlob.type, blobSize: reportPngBlob.size, sig, pngW, pngH,
        imgComplete: img.complete, imgNaturalW: img.naturalWidth, imgNaturalH: img.naturalHeight,
        previewSrcPrefix: (img.getAttribute('src') || '').slice(0, 5),
        fileName: reportPngName, buttons, modalTitle: (document.querySelector('#modal-root h2') || {}).textContent,
        dataUrl
      };
    })()`);
    check('PNG blob has valid PNG signature and type', info.blobType === 'image/png' && info.blobSize > 10000 && JSON.stringify(info.sig) === JSON.stringify([137, 80, 78, 71, 13, 10, 26, 10]), { size: info.blobSize, sig: info.sig, pngW: info.pngW, pngH: info.pngH });
    check('PNG preview image loads in report modal', info.imgComplete && info.imgNaturalW > 0 && info.imgNaturalH > 0, { w: info.imgNaturalW, h: info.imgNaturalH, prefix: info.previewSrcPrefix });
    check('Report modal has preview, download and close actions', info.buttons.length >= 2 && info.buttons.some((t) => /Descargar PNG/.test(t)), info.buttons);
    check('Report PNG dimensions are 2x-scale or capped sane', info.pngW >= 700 && info.pngH >= 500 && info.pngW <= 4000 && info.pngH <= 16000, { pngW: info.pngW, pngH: info.pngH });

    fs.writeFileSync(path.join(TMP, 'report-preview.png'), Buffer.from(info.dataUrl.split(',')[1], 'base64'));
    console.log('PNG saved:', path.join(TMP, 'report-preview.png'), info.blobSize, 'bytes');

    // Screenshot modal
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(TMP, 'report-modal-screenshot.png'), Buffer.from(shot.data, 'base64'));

    // Close modal cleanup
    await evaluate('document.querySelector("#modal-root [data-action=\\"close-modal\\"]").click();');
    await sleep(300);
    info = await evaluate('({ modalHtml: document.querySelector("#modal-root").innerHTML.length, blob: reportPngBlob, url: reportPreviewUrl })');
    check('Closing modal clears report blob/URL', info.modalHtml === 0 && info.blob === null && info.url === '', info);

    // 6) Delete place flow with confirm and eval cleanup
    await evaluate('navigate("#/lugares");');
    await sleep(250);
    const deleteId = await evaluate('state.places[0].id');
    await evaluate('document.querySelector("[data-action=\\"delete-place\\"][data-id=\\"" + state.places[0].id + "\\"]").click();');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'confirm dialog');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await sleep(600);
    info = await evaluate('({ places: state.places.length, evalPlaceIds: state.evaluations[0].placeIds, rows: document.querySelectorAll(".place-row").length })');
    check('Deleting place removes it from places and evaluations', info.places === 4 && info.rows === 4 && info.evalPlaceIds.length === 1, info);

    // 7) Persistence round-trip and legacy compatibility
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const normalized = normalizeState(saved);
      const legacy = normalizeState({ settings: {}, students: saved.students, evaluations: saved.evaluations.map(e => { const c = Object.assign({}, e); delete c.placeIds; return c; }) });
      const oldEval = legacy.evaluations[0];
      return {
        places: normalized.places.length,
        evalPlaceIds: normalized.evaluations[0].placeIds,
        legacyPlaces: legacy.places.length,
        legacyEvalPlaceIds: oldEval.placeIds,
        storageKey: STORAGE_KEY
      };
    })()`);
    check('normalizeState round-trip keeps places and placeIds', info.places === 4 && info.evalPlaceIds.length === 1, info);
    check('Legacy backup without places loads cleanly', info.legacyPlaces === 0 && Array.isArray(info.legacyEvalPlaceIds) && info.legacyEvalPlaceIds.length === 0, info);

    // 8) Export payload includes places via onExport interception (downloadFile stub)
    info = await evaluate(`(() => {
      window.__exported = null;
      const orig = downloadFile;
      downloadFile = function (filename, content) { window.__exported = { filename, content }; };
      const p = onExport();
      downloadFile = orig;
      return p.then(() => {
        const payload = JSON.parse(window.__exported.content);
        return { hasPlaces: Array.isArray(payload.places), placesCount: payload.places.length, evalPlaceIds: payload.evaluations[0].placeIds };
      });
    })()`);
    check('Export backup payload includes places', info.hasPlaces && info.placesCount === 4 && info.evalPlaceIds.length === 1, info);

    // 9) Demo data includes places and placeIds
    info = await evaluate(`(() => {
      const demo = demoState();
      return { places: demo.places.length, evalPlaceIds: demo.evaluations.filter(e => e.placeIds && e.placeIds.length).length, totalEvals: demo.evaluations.length };
    })()`);
    check('Demo data includes places and selections', info.places === 6 && info.evalPlaceIds > 0, info);

    // 10) Narrow viewport layout: 2-column places grid
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await evaluate('state = demoState(); draft = null; navigate("#/evaluar/" + state.students[0].id);');
    await waitFor('document.querySelector(".places-grid")', 3000, 'eval form after demo');
    info = await evaluate(`(() => { const g = document.querySelector('.places-grid'); return getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length; })()`);
    check('Mobile viewport places grid falls back to 2 columns', info === 2, info);
    await send('Emulation.clearDeviceMetricsOverride');

    // 11) Old evaluation page remains free of page errors
    await evaluate('state = demoState(); draft = null; navigate("#/alumno/" + state.students[0].id);');
    await waitFor('document.querySelector("[data-action=\\"profile-png\\"]")', 3000, 'demo profile');
    await evaluate('document.querySelector("[data-action=\\"profile-png\\"]").click();');
    await waitFor('Boolean(document.querySelector(".report-preview-wrap img")) && Boolean(reportPngBlob)', 15000, 'demo report modal');
    info = await evaluate(`(async () => {
      const img = document.querySelector('.report-preview-wrap img');
      await new Promise((resolve) => { if (img.complete && img.naturalWidth) return resolve(); img.onload = resolve; img.onerror = resolve; setTimeout(resolve, 3000); });
      const dataUrl = await blobToDataUrl(reportPngBlob);
      return { size: reportPngBlob.size, nw: img.naturalWidth, nh: img.naturalHeight, dataUrl };
    })()`);
    fs.writeFileSync(path.join(TMP, 'report-demo.png'), Buffer.from(info.dataUrl.split(',')[1], 'base64'));
    check('Demo profile report generates and loads', info.size > 10000 && info.nw > 0, { size: info.size, nw: info.nw, nh: info.nh });

    // Dark theme report check
    await evaluate('state.settings.theme = "dark"; applyTheme(); closeModal(false);');
    await sleep(200);
    await evaluate('openStudentModal(state.students[0].id); closeModal(false); navigate("#/alumno/" + state.students[0].id);');
    await sleep(250);
    await evaluate('document.querySelector("[data-action=\\"profile-png\\"]").click();');
    await waitFor('Boolean(document.querySelector(".report-preview-wrap img")) && Boolean(reportPngBlob)', 15000, 'dark report modal');
    info = await evaluate(`(async () => {
      const img = document.querySelector('.report-preview-wrap img');
      await new Promise((resolve) => { if (img.complete && img.naturalWidth) return resolve(); img.onload = resolve; img.onerror = resolve; setTimeout(resolve, 3000); });
      const dataUrl = await blobToDataUrl(reportPngBlob);
      return { size: reportPngBlob.size, nw: img.naturalWidth, nh: img.naturalHeight, theme: document.documentElement.getAttribute('data-theme'), dataUrl };
    })()`);
    fs.writeFileSync(path.join(TMP, 'report-demo-dark.png'), Buffer.from(info.dataUrl.split(',')[1], 'base64'));
    check('Dark theme demo report generates', info.size > 10000 && info.nw > 0 && info.theme === 'dark', { size: info.size, nw: info.nw, nh: info.nh });

    // 12) Examinadores: CRUD, validations and analytics
    await evaluate('closeModal(false); state = freshState(); draft = null; examDraft = null; draftDirty = false; examDirty = false; ui.examinerView = ""; saveState(); lastRenderedHash = "#/inicio"; navigate("#/examinadores");');
    await waitFor('document.querySelector("#examiners-form")', 4000, 'examinadores view');
    info = await evaluate('({ title: document.title, navActive: (document.querySelector(".side-link.active") || {}).textContent, hasForm: Boolean(document.querySelector("#examiners-form")), empty: Boolean(document.querySelector(".empty")), hasAnalytics: Boolean(document.querySelector("#examiner-analytics")), rows: document.querySelectorAll(".place-row").length })');
    check('Examinadores view loads with add form and empty state', info.title === 'Examinadores · Evaluación Prácticas' && info.navActive === 'Examinadores' && info.hasForm && info.empty && !info.hasAnalytics && info.rows === 0, info);

    await evaluate('document.querySelector("#examiner-name").value = "Ana Torres"; document.querySelector("#examiners-form").requestSubmit();');
    await sleep(120);
    info = await evaluate('({ count: state.examiners.length, rows: document.querySelectorAll(".place-row").length, viewId: ui.examinerView, firstId: state.examiners[0] && state.examiners[0].id, savedFocus: document.activeElement && document.activeElement.id, saved: JSON.parse(localStorage.getItem(STORAGE_KEY)).examiners.length })');
    check('Adding an examiner persists, selects it and refocuses input', info.count === 1 && info.rows === 1 && info.viewId === info.firstId && info.saved === 1 && info.savedFocus === 'examiner-name', info);

    await evaluate('document.querySelector("#examiner-name").value = "  ana torres  "; document.querySelector("#examiners-form").requestSubmit();');
    await sleep(150);
    info = await evaluate('({ count: state.examiners.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Duplicate examiner name is rejected case-insensitively', info.count === 1 && /ya está en la lista/.test(info.toast), info);

    await evaluate('document.querySelector("#examiner-name").value = "   "; document.querySelector("#examiners-form").requestSubmit();');
    await sleep(150);
    info = await evaluate('({ count: state.examiners.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Blank examiner name is rejected with message', info.count === 1 && /Escribe el nombre/.test(info.toast), info);

    for (const name of ['Luis Prado', 'Marta Ibáñez']) {
      await evaluate('document.querySelector("#examiner-name").value = ' + JSON.stringify(name) + '; document.querySelector("#examiners-form").requestSubmit();');
      await sleep(120);
    }
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      return {
        examiners: state.examiners.map((x) => x.name),
        saved: saved.examiners.length,
        rows: document.querySelectorAll('.place-row').length,
        cards: document.querySelectorAll('.examiner-card').length,
        options: Array.from(document.querySelectorAll('[data-examiner-view] option')).map((o) => o.textContent),
        viewValue: document.querySelector('[data-examiner-view]').value,
        viewId: ui.examinerView,
        panels: panels.length,
        detailName: (((panels[1] || document).querySelector('.examiner-detail-head h2')) || {}).textContent || '',
        detailText: ((panels[1] || {}).textContent || ''),
        activeCards: Array.from(document.querySelectorAll('.examiner-card.active')).map((c) => c.dataset.id)
      };
    })()`);
    check('Three examiners listed, stored, and shown as analytics cards', info.examiners.length === 3 && info.saved === 3 && info.rows === 3 && info.cards === 3 && info.options.length === 4 && info.options[0] === 'Todos los examinadores', info);
    check('Newest examiner is selected with empty-analytics explanation', info.viewValue === info.viewId && info.detailName === 'Marta Ibáñez' && /Sin exámenes reales/.test(info.detailText) && /Todavía no hay exámenes reales asignados/.test(info.detailText) && info.activeCards.length === 1, { viewValue: info.viewValue, detailName: info.detailName, activeCards: info.activeCards });

    const anaId = await evaluate('state.examiners[0].id');
    const luisId = await evaluate('state.examiners[1].id');
    const martaId = await evaluate('state.examiners[2].id');
    await evaluate('(() => { const sel = document.querySelector("[data-examiner-view]"); sel.value = ' + JSON.stringify(anaId) + '; sel.dispatchEvent(new Event("change", { bubbles: true })); })()');
    info = await evaluate(`(() => {
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      return {
        viewId: ui.examinerView, viewValue: document.querySelector('[data-examiner-view]').value,
        detailName: (panels[1] && panels[1].querySelector('.examiner-detail-head h2') || {}).textContent || '',
        activeCards: Array.from(document.querySelectorAll('.examiner-card.active')).map((c) => c.dataset.id),
        pressed: Array.from(document.querySelectorAll('.examiner-card')).map((c) => [c.dataset.id, c.getAttribute('aria-pressed')])
      };
    })()`);
    check('Selecting an examiner in dropdown shows their detail panel', info.viewId === anaId && info.viewValue === anaId && info.detailName === 'Ana Torres' && info.activeCards.length === 1 && info.activeCards[0] === anaId, info);

    await evaluate('document.querySelector(\'.examiner-card[data-id="' + anaId + '"]\').click();');
    await sleep(100);
    info = await evaluate('({ viewId: ui.examinerView, panels: document.querySelectorAll("#examiner-analytics > section.panel").length, activeCards: document.querySelectorAll(".examiner-card.active").length, selectValue: document.querySelector("[data-examiner-view]").value, globalText: ((Array.from(document.querySelectorAll("#examiner-analytics > section.panel")).pop() || {}).textContent || "") })');
    check('Clicking active examiner card collapses detail and shows global summary', info.viewId === '' && info.panels === 2 && info.activeCards === 0 && info.selectValue === '' && /Evaluación conjunta/.test(info.globalText) && /Sin exámenes reales/.test(info.globalText), info);

    // 13) Create two students through the real modal form
    await evaluate('navigate("#/alumnos");');
    await waitFor('document.querySelector("[data-action=\\"add-student\\"]")', 3000, 'students view');
    let studentCount = 0;
    for (const name of ['Elena Ruiz', 'Javier Gil']) {
      await evaluate('document.querySelector("[data-action=\\"add-student\\"]").click();');
      await waitFor('document.querySelector("#student-form")', 3000, 'student modal');
      await evaluate('document.querySelector("#student-name").value = ' + JSON.stringify(name) + '; document.querySelector("#student-form").requestSubmit();');
      studentCount += 1;
      await waitFor('state.students.length === ' + studentCount + ' && !document.querySelector("#student-form")', 4000, 'student saved ' + name);
      await sleep(150);
      if (studentCount < 2) {
        await evaluate('navigate("#/alumnos");');
        await waitFor('document.querySelector("[data-action=\\"add-student\\"]")', 3000, 'students view again');
      }
    }
    check('Two students exist for simulations', (await evaluate('state.students.length')) === 2, await evaluate('state.students.map((s) => s.name)'));

    // 14) Simulation hub real-exam toggle and validation
    await evaluate('navigate("#/simulacion");');
    await waitFor('document.querySelector("#exam-start-form")', 3000, 'exam hub');
    info = await evaluate(`(() => {
      const cb = document.querySelector('#exam-start-form [data-exam-real-start]');
      const wrap = document.querySelector('[data-exam-start-examiner]');
      return {
        hasCb: Boolean(cb), disabled: cb.disabled, checked: cb.checked,
        wrapHidden: wrap.hidden, wrapDisplay: getComputedStyle(wrap).display,
        selectOptions: wrap.querySelectorAll('select option').length,
        selectName: wrap.querySelector('select').name
      };
    })()`);
    check('Exam start form has enabled real-exam checkbox with hidden examiner select', info.hasCb && !info.disabled && !info.checked && info.wrapHidden && info.wrapDisplay === 'none' && info.selectOptions === 4 && info.selectName === 'examinerId', info);

    await evaluate('document.querySelector("[data-exam-real-start]").click();');
    await sleep(80);
    info = await evaluate(`(() => {
      const wrap = document.querySelector('[data-exam-start-examiner]');
      const sel = wrap.querySelector('select');
      return { hidden: wrap.hidden, display: getComputedStyle(wrap).display, focused: document.activeElement === sel, options: Array.from(sel.options).map((o) => o.textContent) };
    })()`);
    check('Checking real exam reveals and focuses examiner dropdown', !info.hidden && info.display !== 'none' && info.focused && info.options.length === 4 && info.options[1] === 'Ana Torres', info);

    await evaluate('document.querySelector("#exam-start-form").requestSubmit();');
    await sleep(200);
    info = await evaluate('({ hash: location.hash, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "", examDraft: examDraft })');
    check('Starting a real exam without examiner is blocked', info.hash === '#/simulacion' && /Elige un examinador/.test(info.toast) && info.examDraft === null, info);

    // 15) Real exam flow end-to-end assigned to Ana
    await evaluate('(() => { const s = document.querySelector("[data-exam-start-examiner] select"); s.value = ' + JSON.stringify(anaId) + '; document.querySelector("#exam-start-form").requestSubmit(); })()');
    await waitFor('location.hash.indexOf("#/simulacion/nueva/") === 0 && Boolean(document.querySelector("#exam-form"))', 4000, 'exam form open');
    await sleep(250);
    info = await evaluate(`(() => {
      const cb = document.querySelector('#exam-form [data-exam-real]');
      const wrap = document.querySelector('[data-exam-examiner-wrap]');
      const sel = document.querySelector('[data-exam-field="examinerId"]');
      return {
        draftReal: examDraft.isRealExam, draftExaminer: examDraft.examinerId, draftStudent: examDraft.studentId,
        cbChecked: cb.checked, wrapHidden: wrap.hidden, wrapDisplay: getComputedStyle(wrap).display,
        selValue: sel.value, selOptions: sel.options.length, startStudentId: state.students[0].id
      };
    })()`);
    check('Real-exam draft carries examiner into exam form with visible select', info.draftReal === true && info.draftExaminer === anaId && info.draftStudent === info.startStudentId && info.cbChecked && !info.wrapHidden && info.wrapDisplay !== 'none' && info.selValue === anaId && info.selOptions === 4, info);

    await evaluate(`window.__t = (() => {
      const all = EXAM_FAULTS;
      const f2 = all.find((f) => f.sev.includes('deficiente'));
      const f1 = all.find((f) => f.sev.includes('leve') && f.id !== f2.id);
      const f3 = all.find((f) => f.sev.includes('leve') && f.id !== f2.id && f.id !== f1.id);
      const fe = all.find((f) => f.sev.includes('eliminatoria'));
      return { f1: f1.id, f2: f2.id, f3: f3.id, fe: fe.id, f1name: f1.name, f2name: f2.name, f1catName: f1.catName, f2catName: f2.catName, feCatName: fe.catName, feName: fe.name };
    })()`);
    const examStep = async (fid, sev, times) => {
      for (let i = 0; i < times; i++) {
        await evaluate(`document.querySelector('[data-exam-fault="${fid}"] [data-exam-step="1"][data-sev="${sev}"]').click();`);
      }
    };

    await examStep(await evaluate('window.__t.f1'), 'leve', 1);
    await examStep(await evaluate('window.__t.f2'), 'deficiente', 1);
    await examStep(await evaluate('window.__t.f3'), 'leve', 1);
    await evaluate('(() => { const s = document.querySelector("[data-exam-field=\\"examinerId\\"]"); s.value = ' + JSON.stringify(luisId) + '; s.dispatchEvent(new Event("change", { bubbles: true })); })()');
    info = await evaluate('({ examiner: examDraft.examinerId, dirty: examDirty })');
    check('Changing examiner select in exam form syncs draft', info.examiner === luisId && info.dirty === true, info);
    await evaluate('(() => { const s = document.querySelector("[data-exam-field=\\"examinerId\\"]"); s.value = ' + JSON.stringify(anaId) + '; s.dispatchEvent(new Event("change", { bubbles: true })); const n = document.querySelector("[data-exam-field=\\"notes\\"]"); n.value = "Lluvia intensa"; n.dispatchEvent(new Event("input", { bubbles: true })); })()');
    info = await evaluate('({ examiner: examDraft.examinerId, notes: examDraft.notes, faults: JSON.parse(JSON.stringify(examDraft.faults)), chipText: (document.querySelector("[data-exam-totals]") || {}).textContent || "", preview: (document.querySelector("[data-exam-result]") || {}).textContent || "", badge: (document.querySelector("[data-exam-preview-badge]") || {}).textContent || "" })');
    const tInfo = await evaluate('window.__t');
    check('Marking faults updates exam draft, totals and APTO preview', info.faults[tInfo.f1].leve === 1 && info.faults[tInfo.f2].deficiente === 1 && info.faults[tInfo.f3].leve === 1 && /2 leves/.test(info.chipText) && /1 deficiente/.test(info.chipText) && info.preview === 'APTO' && info.badge === 'APTO' && info.examiner === anaId && info.notes === 'Lluvia intensa', { faults: info.faults, chipText: info.chipText, preview: info.preview, examiner: info.examiner, notes: info.notes });

    await evaluate('document.querySelector("#exam-form").requestSubmit();');
    await waitFor('state.simulations.length === 1 && location.hash.indexOf("#/simulacion/resultado/") === 0', 4000, 'real exam saved');
    await sleep(250);
    info = await evaluate(`(() => {
      const sim = state.simulations[0];
      const meta = document.querySelector('.exam-review-meta');
      return {
        isRealExam: sim.isRealExam, examinerId: sim.examinerId, result: sim.result, notes: sim.notes,
        saved: JSON.parse(localStorage.getItem(STORAGE_KEY)).simulations.length,
        metaText: meta ? meta.textContent.replace(/\\s+/g, ' ').trim() : '',
        badge: (document.querySelector('.exam-review-meta .badge') || {}).textContent || '',
        title: document.title
      };
    })()`);
    check('Real exam saves with examiner, faults, notes and result badge', info.isRealExam === true && info.examinerId === anaId && info.result === 'apto' && info.notes === 'Lluvia intensa' && info.saved === 1, info);
    check('Result view shows Examen real badge and examiner name', /Examen real/.test(info.metaText) && /Ana Torres/.test(info.metaText) && info.badge === 'Examen real' && /Elena Ruiz/.test(info.title), info);

    // 16) In-form real-exam toggle, save validation, and Luis NO APTO exam
    await evaluate('navigate("#/simulacion");');
    await waitFor('document.querySelector("#exam-start-form")', 3000, 'exam hub again');
    await evaluate('document.querySelector("#exam-start-form").requestSubmit();');
    await waitFor('location.hash.indexOf("#/simulacion/nueva/") === 0 && Boolean(document.querySelector("#exam-form"))', 4000, 'normal exam form');
    await sleep(220);
    info = await evaluate('({ draftReal: examDraft.isRealExam, draftExaminer: examDraft.examinerId, cbChecked: document.querySelector("[data-exam-real]").checked, wrapHidden: document.querySelector("[data-exam-examiner-wrap]").hidden, wrapDisplay: getComputedStyle(document.querySelector("[data-exam-examiner-wrap]")).display })');
    check('Normal simulation opens with real-exam unchecked and examiner hidden', info.draftReal === false && info.draftExaminer === '' && !info.cbChecked && info.wrapHidden && info.wrapDisplay === 'none', info);

    await evaluate('document.querySelector("[data-exam-real]").click();');
    await sleep(80);
    info = await evaluate('({ draftReal: examDraft.isRealExam, hidden: document.querySelector("[data-exam-examiner-wrap]").hidden, display: getComputedStyle(document.querySelector("[data-exam-examiner-wrap]")).display, focused: document.activeElement === document.querySelector("[data-exam-field=\\"examinerId\\"]") })');
    check('Toggling real exam inside form reveals and focuses examiner select', info.draftReal === true && !info.hidden && info.display !== 'none' && info.focused, info);

    await examStep(await evaluate('window.__t.fe'), 'eliminatoria', 1);
    await evaluate('document.querySelector("#exam-form").requestSubmit();');
    await sleep(200);
    info = await evaluate('({ sims: state.simulations.length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "", hash: location.hash, onForm: Boolean(document.querySelector("#exam-form")), preview: (document.querySelector("[data-exam-result]") || {}).textContent || "" })');
    check('Saving real exam without examiner is blocked on form', info.sims === 1 && /Elige un examinador/.test(info.toast) && info.onForm && info.hash.indexOf('#/simulacion/nueva/') === 0 && info.preview === 'NO APTO', info);

    await evaluate('(() => { const s = document.querySelector("[data-exam-field=\\"examinerId\\"]"); s.value = ' + JSON.stringify(luisId) + '; s.dispatchEvent(new Event("change", { bubbles: true })); document.querySelector("#exam-form").requestSubmit(); })()');
    await waitFor('state.simulations.length === 2 && location.hash.indexOf("#/simulacion/resultado/") === 0', 4000, 'luis exam saved');
    await sleep(220);
    info = await evaluate('(() => { const sim = state.simulations[1]; return { isRealExam: sim.isRealExam, examinerId: sim.examinerId, result: sim.result, meta: (document.querySelector(".exam-review-meta") || {}).textContent || "" }; })()');
    check('In-form real exam saves assigned to Luis as NO APTO', info.isRealExam === true && info.examinerId === luisId && info.result === 'no-apto' && /Luis Prado/.test(info.meta) && /NO APTO|Examen real/.test(info.meta), info);

    // 17) Practice exam without examiner should not count in analytics
    await evaluate('navigate("#/simulacion");');
    await waitFor('document.querySelector("#exam-start-form")', 3000, 'hub for practice');
    await evaluate('document.querySelector("#exam-start-form").requestSubmit();');
    await waitFor('location.hash.indexOf("#/simulacion/nueva/") === 0 && Boolean(document.querySelector("#exam-form"))', 4000, 'practice form');
    await sleep(220);
    await examStep(await evaluate('window.__t.fe'), 'eliminatoria', 1);
    await evaluate('document.querySelector("#exam-form").requestSubmit();');
    await waitFor('state.simulations.length === 3 && location.hash.indexOf("#/simulacion/resultado/") === 0', 4000, 'practice saved');
    await sleep(220);
    info = await evaluate('(() => { const sim = state.simulations[2]; return { isRealExam: sim.isRealExam, examinerId: sim.examinerId, result: sim.result, meta: (document.querySelector(".exam-review-meta") || {}).textContent || "", badge: Boolean(document.querySelector(".exam-review-meta .badge")) }; })()');
    check('Practice simulation saves without real exam or examiner', info.isRealExam === false && info.examinerId === null && info.result === 'no-apto' && !/Examen real/.test(info.meta) && !info.badge, info);

    await evaluate('navigate("#/simulacion");');
    await waitFor('document.querySelectorAll(".exam-list-item").length === 3', 3000, 'hub list 3 items');
    info = await evaluate(`(() => {
      const items = Array.from(document.querySelectorAll('.exam-list-item')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim());
      return { count: items.length, withReal: items.filter((t) => /Examen real/.test(t)).length, items };
    })()`);
    check('Hub list marks only real exams and names their examiner', info.count === 3 && info.withReal === 2 && info.items.some((t) => /Examen real · Ana Torres/.test(t)) && info.items.some((t) => /Examen real · Luis Prado/.test(t)), info);

    // 18) Analytics per examiner and global
    await evaluate('navigate("#/examinadores");');
    await waitFor('document.querySelector("#examiner-analytics") && document.querySelectorAll(".examiner-card").length === 3', 4000, 'analytics view');
    await evaluate('document.querySelector(\'.examiner-card[data-id="' + anaId + '"]\').click();');
    await sleep(140);
    info = await evaluate(`(() => {
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      const detail = panels[1] || document.createElement('div');
      const cards = Array.from(document.querySelectorAll('.examiner-card')).map((c) => ({
        id: c.dataset.id, badge: (c.querySelector('.badge') || {}).textContent || '',
        pressed: c.getAttribute('aria-pressed'), text: c.textContent.replace(/\\s+/g, ' ').trim()
      }));
      return {
        panels: panels.length, viewId: ui.examinerView,
        detailName: (detail.querySelector('.examiner-detail-head h2') || {}).textContent || '',
        detailBadge: (detail.querySelector('.examiner-detail-head .badge') || {}).textContent || '',
        tendency: (detail.querySelector('.examiner-tendency') || {}).textContent || '',
        metrics: Array.from(detail.querySelectorAll('.examiner-metric')).map((m) => ((m.querySelector('b') || {}).textContent || '') + ' ' + ((m.querySelector('span') || {}).textContent || '')),
        rankFirst: (detail.querySelector('.fault-rank-row .fault-rank-main strong') || {}).textContent || '',
        rankRows: detail.querySelectorAll('.fault-rank-row').length,
        rankSub: (detail.querySelector('.fault-rank-row .fault-rank-main span') || {}).textContent || '',
        severityLegend: Array.from(detail.querySelectorAll('.sev-legend-item')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
        sevBars: Array.from(detail.querySelectorAll('.sev-mix span')).map((el) => el.style.width),
        sevColors: Array.from(detail.querySelectorAll('.sev-mix span')).map((el) => getComputedStyle(el).backgroundColor),
        sevDots: Array.from(detail.querySelectorAll('.sev-dot')).map((el) => getComputedStyle(el).backgroundColor),
        sevDividers: Array.from(detail.querySelectorAll('.sev-mix span + span')).map((el) => getComputedStyle(el).boxShadow),
        catRows: Array.from(detail.querySelectorAll('.cat-tendency-row')).map((r) => r.textContent.replace(/\\s+/g, ' ').trim()),
        headings: Array.from(detail.querySelectorAll('.mini-title')).map((h) => h.textContent),
        cards
      };
    })()`);
    check('Ana detail shows Exigente badge, tendency, metrics and fault ranking', info.detailName === 'Ana Torres' && info.detailBadge === 'Exigente' && /Se fija sobre todo en «/.test(info.tendency) && info.tendency.includes(tInfo.f1catName) && info.tendency.includes('La falta que más penaliza es ' + tInfo.f2 + ' ' + tInfo.f2name + '.') && info.tendency.includes('Predominan las faltas leves (2).') && info.tendency.includes('Más de la mitad de sus exámenes terminan en APTO.'), info.tendency);
    check('Ana metrics and fault ranking reflect her 3 faults', info.metrics.join(' | ') === ['1 Exámenes reales', '100% Tasa de APTO', '3 Faltas por examen', tInfo.f2 + ' Falta más penalizada'].join(' | ') && info.rankFirst === tInfo.f2 + ' ' + tInfo.f2name && info.rankRows === 3 && /1 marca/.test(info.rankSub), { metrics: info.metrics, rankFirst: info.rankFirst, rankRows: info.rankRows, rankSub: info.rankSub });
    check('Ana severity mix and category tendencies render', info.severityLegend.some((t) => /^Leve 2/.test(t)) && info.severityLegend.some((t) => /^Deficiente 1/.test(t)) && info.severityLegend.some((t) => /^Eliminatoria 0/.test(t)) && info.sevBars.length === 3 && info.catRows.length >= 1 && info.headings.includes('Faltas que más penaliza') && info.headings.includes('Reparto por gravedad') && info.headings.includes('Áreas con más peso'), { severityLegend: info.severityLegend, sevBars: info.sevBars, catRows: info.catRows, headings: info.headings });
    check('Examiner severity colors clearly distinguish light yellow, red and gray', info.sevColors.length === 3 && new Set(info.sevColors).size === 3 && info.sevDots.join('|') === info.sevColors.join('|') && info.sevColors.every((c) => ['rgb(242, 201, 76)', 'rgb(198, 40, 40)', 'rgb(107, 114, 128)', 'rgb(255, 215, 94)', 'rgb(255, 90, 82)', 'rgb(154, 167, 184)'].includes(c)) && info.sevDividers.length === 2 && info.sevDividers.every((s) => s !== 'none'), { sevColors: info.sevColors, sevDots: info.sevDots, sevDividers: info.sevDividers });
    const cardSummary = info.cards.map((c) => ({ id: c.id, badge: c.badge, pressed: c.pressed, text: c.text }));
    check('Examiner cards show tendency badges and per-examiner metrics', cardSummary.length === 3 && cardSummary[0].badge === 'Exigente' && cardSummary[0].pressed === 'true' && cardSummary[1].badge === 'Benevolente' && cardSummary[1].pressed === 'false' && cardSummary[2].badge === '' && /Sin exámenes reales/.test(cardSummary[2].text) && /3.*faltas\/ex\./i.test(cardSummary[0].text.replace(/\s+/g, ' ')), cardSummary);

    await evaluate('document.querySelector(\'.examiner-card[data-id="' + luisId + '"]\').click();');
    await sleep(120);
    info = await evaluate(`(() => {
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      const detail = panels[1] || document.createElement('div');
      const cards = Array.from(document.querySelectorAll('.examiner-card')).map((c) => ({ id: c.dataset.id, badge: (c.querySelector('.badge') || {}).textContent || '', pressed: c.getAttribute('aria-pressed') }));
      return {
        viewId: ui.examinerView, selectValue: document.querySelector('[data-examiner-view]').value,
        detailName: (detail.querySelector('.examiner-detail-head h2') || {}).textContent || '',
        detailBadge: (detail.querySelector('.examiner-detail-head .badge') || {}).textContent || '',
        tendency: (detail.querySelector('.examiner-tendency') || {}).textContent || '',
        metrics: Array.from(detail.querySelectorAll('.examiner-metric')).map((m) => ((m.querySelector('b') || {}).textContent || '') + ' ' + ((m.querySelector('span') || {}).textContent || '')),
        rankFirst: (detail.querySelector('.fault-rank-row .fault-rank-main strong') || {}).textContent || '',
        legend: Array.from(detail.querySelectorAll('.sev-legend-item')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
        cards
      };
    })()`);
    check('Luis detail shows Benevolente tendency and NO APTO exam summary', info.viewId === luisId && info.selectValue === luisId && info.detailName === 'Luis Prado' && info.detailBadge === 'Benevolente' && info.tendency.includes('Se fija sobre todo en «' + tInfo.feCatName + '».') && info.tendency.includes('La falta que más penaliza es ' + tInfo.fe + ' ' + tInfo.feName + '.') && info.tendency.includes('Predominan las faltas eliminatorias (1).') && info.tendency.includes('La mayoría de sus exámenes terminan en NO APTO.'), info.tendency);
    check('Luis metrics, ranking and severity legend computed correctly', info.metrics.join(' | ') === ['1 Exámenes reales', '0% Tasa de APTO', '1 Faltas por examen', tInfo.fe + ' Falta más penalizada'].join(' | ') && info.rankFirst === tInfo.fe + ' ' + tInfo.feName && info.legend.some((t) => /^Eliminatoria 1/.test(t)) && info.cards[0].pressed === 'false' && info.cards[1].pressed === 'true', { metrics: info.metrics, rankFirst: info.rankFirst, legend: info.legend });

    await evaluate('document.querySelector(\'.examiner-card[data-id="' + martaId + '"]\').click();');
    await sleep(120);
    info = await evaluate(`(() => {
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      const detail = panels[1] || document.createElement('div');
      return {
        detailName: (detail.querySelector('.examiner-detail-head h2') || {}).textContent || '',
        badge: (detail.querySelector('.examiner-detail-head .badge') || {}).textContent || '',
        text: detail.textContent.replace(/\\s+/g, ' ').trim(),
        metrics: detail.querySelectorAll('.examiner-metric').length,
        rankRows: detail.querySelectorAll('.fault-rank-row').length
      };
    })()`);
    check('Examiner without real exams shows empty detail state', info.detailName === 'Marta Ibáñez' && info.badge === '' && /Sin exámenes reales/.test(info.text) && /Todavía no hay exámenes reales asignados/.test(info.text) && info.metrics === 0 && info.rankRows === 0, info);

    await evaluate('(() => { const sel = document.querySelector("[data-examiner-view]"); sel.value = ""; sel.dispatchEvent(new Event("change", { bubbles: true })); })()');
    await sleep(120);
    info = await evaluate(`(() => {
      const panels = Array.from(document.querySelectorAll('#examiner-analytics > section.panel'));
      const global = panels[panels.length - 1];
      return {
        panels: panels.length, viewId: ui.examinerView, selectValue: document.querySelector('[data-examiner-view]').value,
        activeCards: document.querySelectorAll('.examiner-card.active').length,
        statValues: Array.from(global.querySelectorAll('.stat-value')).map((v) => v.textContent),
        statLabels: Array.from(global.querySelectorAll('.stat-label')).map((v) => v.textContent),
        rankFirst: (global.querySelector('.fault-rank-row .fault-rank-main strong') || {}).textContent || '',
        rankRows: global.querySelectorAll('.fault-rank-row').length,
        legend: Array.from(global.querySelectorAll('.sev-legend-item')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
        headings: Array.from(global.querySelectorAll('.examiner-table th')).map((th) => th.textContent.trim()),
        comparisonRows: Array.from(global.querySelectorAll('.examiner-table tbody tr')).map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent.trim())),
        hasGlobalTitle: /Evaluación conjunta/.test(global.textContent)
      };
    })()`);
    check('Global analytics aggregate only real exams and exclude practice exam', info.panels === 2 && info.viewId === '' && info.selectValue === '' && info.activeCards === 0 && info.hasGlobalTitle && JSON.stringify(info.statValues) === JSON.stringify(['2', '50%', '2']) && JSON.stringify(info.statLabels) === JSON.stringify(['Exámenes reales', 'Tasa de APTO', 'Faltas por examen']), { statValues: info.statValues, statLabels: info.statLabels, panels: info.panels });
    check('Global severity mix excludes the practice exam', info.legend.some((t) => /^Eliminatoria 1\b/.test(t)) && info.legend.some((t) => /^Leve 2\b/.test(t)) && info.legend.some((t) => /^Deficiente 1\b/.test(t)), info.legend);
    const expectedComparison = [
      ['Ana Torres', '1', '100%', '3', tInfo.f2 + ' ' + tInfo.f2name],
      ['Luis Prado', '1', '0%', '1', tInfo.fe + ' ' + tInfo.feName],
      ['Marta Ibáñez', '0', '—', '—', '—']
    ];
    check('Global comparison table lists all examiners with metrics', info.headings.length === 5 && JSON.stringify(info.comparisonRows) === JSON.stringify(expectedComparison) && info.rankFirst === tInfo.fe + ' ' + tInfo.feName && info.rankRows === 4, { headings: info.headings, comparisonRows: info.comparisonRows, rankFirst: info.rankFirst, rankRows: info.rankRows });

    // 19) Reload persistence
    await send('Page.reload');
    await sleep(800);
    await waitFor('typeof state !== "undefined" && document.readyState === "complete" && document.querySelectorAll(".examiner-card").length === 3', 8000, 'examiner analytics after reload');
    info = await evaluate('({ hash: location.hash, examiners: state.examiners.map((x) => x.name), sims: state.simulations.length, real: state.simulations.filter((s) => s.isRealExam).length, cards: document.querySelectorAll(".examiner-card").length, compRows: document.querySelectorAll(".examiner-table tbody tr").length, tabs: document.querySelectorAll(".tabbar .tab").length, viewId: ui.examinerView, statValues: Array.from(document.querySelectorAll("#examiner-analytics .stat-value")).map((v) => v.textContent) })');
    check('Examiners and real-exam analytics persist across reload', info.examiners.length === 3 && info.sims === 3 && info.real === 2 && info.cards === 3 && info.compRows === 3 && info.tabs === 6 && info.viewId === '' && JSON.stringify(info.statValues) === JSON.stringify(['2', '50%', '2']), info);

    // 20) Export payload includes examiners and simulations
    info = await evaluate(`(() => {
      window.__exported = null;
      window.__exportContent = '';
      const orig = downloadFile;
      downloadFile = function (filename, content) { window.__exported = { filename, content }; };
      return onExport().then(() => {
        downloadFile = orig;
        window.__exportContent = window.__exported.content;
        const payload = JSON.parse(window.__exported.content);
        return {
          filename: window.__exported.filename,
          examiners: payload.examiners.map((x) => x.name),
          simulations: payload.simulations.length,
          real: payload.simulations.filter((s) => s.isRealExam && s.examinerId).length,
          practice: payload.simulations.filter((s) => !s.isRealExam).length,
          contentLength: window.__exportContent.length
        };
      });
    })()`);
    check('Export backup payload includes examiners and simulations', /^evaluacion-practicas-copia-\d{4}-\d{2}-\d{2}\.json$/.test(info.filename) && info.examiners.length === 3 && info.simulations === 3 && info.real === 2 && info.practice === 1 && info.contentLength > 500, info);

    // 21) Import round-trip through onImportFile with confirm dialog
    await evaluate('(function () { window.__importDone = false; onImportFile(new File([window.__exportContent], "copia.json", { type: "application/json" })).then(function () { window.__importDone = true; }); return true; })();');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'import confirm dialog');
    info = await evaluate('({ title: (document.querySelector("#modal-root h2") || {}).textContent || "", message: (document.querySelector("#modal-root .modal-message") || {}).textContent || "" })');
    check('Import confirmation summarizes backup contents', info.title === 'Restaurar copia' && /2 alumnos/.test(info.message) && /0 evaluaciones/.test(info.message), info);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__importDone === true && location.hash === "#/inicio"', 4000, 'import finished');
    await sleep(200);
    info = await evaluate('({ hash: location.hash, examiners: state.examiners.map((x) => x.name), sims: state.simulations.length, real: state.simulations.filter((s) => s.isRealExam && examinerById(s.examinerId)).length, toast: (document.querySelector("#toast-root .toast") || {}).textContent || "" })');
    check('Imported backup restores examiners and real exam links', info.hash === '#/inicio' && info.examiners.length === 3 && info.sims === 3 && info.real === 2 && /Copia restaurada/.test(info.toast), info);

    // 22) Normalization of examiner data and legacy backups
    info = await evaluate(`(() => {
      const src = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const exA = src.examiners[0], exB = src.examiners[1];
      const legacy = normalizeState({ settings: {}, students: src.students, evaluations: src.evaluations });
      const raw = {
        settings: {}, students: src.students, evaluations: [],
        examiners: [
          { id: exA.id, name: exA.name },
          { id: 'dup-1', name: '  ' + exA.name.toUpperCase() + ' ' },
          { id: exB.id, name: exB.name },
          { id: 'bad', name: '   ' }
        ],
        simulations: src.simulations.map((s) => Object.assign({}, s)).concat([
          { id: 'orphan-real', studentId: src.students[0].id, date: todayISO(), faults: {}, isRealExam: true, examinerId: 'missing' },
          { id: 'dup-ref', studentId: src.students[0].id, date: todayISO(), faults: {}, isRealExam: true, examinerId: 'dup-1' },
          { id: 'nul', studentId: src.students[0].id, date: todayISO(), faults: {}, isRealExam: false, examinerId: exA.id }
        ])
      };
      const n = normalizeState(raw);
      const orphan = n.simulations.find((s) => s.id === 'orphan-real');
      const dupRef = n.simulations.find((s) => s.id === 'dup-ref');
      const nul = n.simulations.find((s) => s.id === 'nul');
      return {
        legacyExaminers: legacy.examiners.length, legacySims: legacy.simulations.length,
        names: n.examiners.map((x) => x.name), keptId: n.examiners[0] && n.examiners[0].id,
        dupRefExaminer: dupRef && dupRef.examinerId, dupRefReal: dupRef && dupRef.isRealExam,
        orphanReal: orphan && orphan.isRealExam, orphanExaminer: orphan && orphan.examinerId,
        nulReal: nul && nul.isRealExam, nulExaminer: nul && nul.examinerId,
        realCount: n.simulations.filter((s) => s.isRealExam).length
      };
    })()`);
    check('normalizeState dedupes examiners and remaps simulation references', info.names.length === 2 && info.names[0] === 'Ana Torres' && info.names[1] === 'Luis Prado' && info.dupRefReal === true && info.dupRefExaminer === info.keptId, info);
    check('normalizeState drops orphan examiner links and keeps real exams valid', info.orphanReal === false && info.orphanExaminer === null && info.nulReal === false && info.nulExaminer === null && info.realCount === 3 && info.legacyExaminers === 0 && info.legacySims === 0, info);

    // 23) Delete examiner with cancel then confirm conversion
    await evaluate('ui.examinerView = ' + JSON.stringify(luisId) + '; navigate("#/examinadores");');
    await waitFor('document.querySelector("#examiner-analytics")', 3000, 'examinadores again');
    await evaluate('document.querySelector(\'[data-action="delete-examiner"][data-id="' + luisId + '"]\').click();');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete examiner dialog');
    info = await evaluate('({ title: (document.querySelector("#modal-root h2") || {}).textContent || "", message: (document.querySelector("#modal-root .modal-message") || {}).textContent || "" })');
    check('Delete examiner dialog explains real exam conversion', info.title === 'Eliminar examinador' && /Luis Prado/.test(info.message) && /1 examen real dejará de estar asociado y pasará a ser una simulación normal/.test(info.message), info);
    await evaluate('document.querySelector("[data-action=\\"modal-cancel\\"]").click();');
    await sleep(300);
    info = await evaluate('({ examiners: state.examiners.length, luis: Boolean(examinerById(' + JSON.stringify(luisId) + ')), modal: document.querySelector("#modal-root").innerHTML.length })');
    check('Cancelling examiner deletion keeps examiner', info.examiners === 3 && info.luis && info.modal === 0, info);

    await evaluate('document.querySelector(\'[data-action="delete-examiner"][data-id="' + luisId + '"]\').click();');
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete examiner dialog again');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('state.examiners.length === 2', 4000, 'examiner deleted');
    await sleep(220);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const luisSim = state.simulations[1];
      const anaSim = state.simulations[0];
      const practice = state.simulations[2];
      return {
        names: state.examiners.map((x) => x.name),
        savedExaminers: saved.examiners.length,
        luisSimReal: luisSim.isRealExam, luisSimExaminer: luisSim.examinerId, luisSimResult: luisSim.result,
        anaSimReal: anaSim.isRealExam, anaSimExaminer: anaSim.examinerId,
        practiceReal: practice.isRealExam, practiceExaminer: practice.examinerId,
        viewId: ui.examinerView,
        cards: document.querySelectorAll('.examiner-card').length,
        panels: document.querySelectorAll('#examiner-analytics > section.panel').length,
        activeCards: document.querySelectorAll('.examiner-card.active').length,
        statValues: Array.from(document.querySelectorAll('#examiner-analytics .stat-value')).map((v) => v.textContent),
        compRows: Array.from(document.querySelectorAll('.examiner-table tbody tr')).map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent.trim())),
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('Deleting examiner converts their real exam into a normal simulation', info.names.length === 2 && info.names[0] === 'Ana Torres' && info.names[1] === 'Marta Ibáñez' && info.savedExaminers === 2 && info.luisSimReal === false && info.luisSimExaminer === null && info.luisSimResult === 'no-apto' && info.anaSimReal === true && info.anaSimExaminer === anaId && info.practiceReal === false && info.practiceExaminer === null && info.viewId === '' && info.toast === 'Examinador eliminado', info);
    check('Analytics after deletion reflect one real exam and two examiners', info.cards === 2 && info.panels === 2 && info.activeCards === 0 && JSON.stringify(info.statValues) === JSON.stringify(['1', '100%', '3']) && info.compRows.length === 2 && info.compRows[0][0] === 'Ana Torres' && info.compRows[0][1] === '1' && info.compRows[1][0] === 'Marta Ibáñez' && info.compRows[1][1] === '0', { statValues: info.statValues, compRows: info.compRows });

    info = await evaluate(`(() => { const id = state.simulations[1].id; navigate('#/simulacion/resultado/' + id); return true; })()`);
    await waitFor('document.querySelector(".exam-review-meta")', 3000, 'converted result view');
    info = await evaluate('({ meta: (document.querySelector(".exam-review-meta") || {}).textContent || "", badge: document.querySelectorAll(".exam-review-meta .badge").length })');
    check('Converted simulation result no longer shows Examen real', !/Examen real/.test(info.meta) && !/Luis Prado/.test(info.meta) && info.badge === 0 && /Elena Ruiz/.test(info.meta), info);

    // 24) Responsive layout: desktop split, mobile 375x667 and landscape 667x375
    await evaluate('state = demoState(); ui.examinerView = state.examiners[0].id; examDraft = null; examDirty = false; saveState(); navigate("#/examinadores");');
    await waitFor('document.querySelectorAll(".examiner-card").length === 3 && Boolean(document.querySelector("#examiner-analytics"))', 4000, 'demo analytics desktop');
    info = await evaluate(`(() => {
      const split = document.querySelector('#examiner-analytics .examiner-split');
      const wrap = document.querySelector('.table-wrap');
      return { splitCols: getComputedStyle(split).gridTemplateColumns.split(' ').filter(Boolean).length, tableCount: document.querySelectorAll('.examiner-table tbody tr').length, wrapOverflow: getComputedStyle(wrap).overflowX, windowW: window.innerWidth, docScrollW: document.documentElement.scrollWidth };
    })()`);
    check('Desktop Examinadores analytics uses two-column split without page overflow', info.splitCols === 2 && info.tableCount === 3 && info.splitCols >= 2 && info.docScrollW <= info.windowW + 1, info);

    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
    await sleep(200);
    info = await evaluate(`(() => {
      const split = document.querySelector('#examiner-analytics .examiner-split');
      const metrics = document.querySelector('#examiner-analytics .examiner-metrics');
      const cards = document.querySelector('#examiner-analytics .examiner-cards');
      const tabbar = document.querySelector('.tabbar');
      const tabs = Array.from(document.querySelectorAll('.tabbar .tab'));
      const tabRects = tabs.map((t) => { const r = t.getBoundingClientRect(); return { right: Math.round(r.right), width: Math.round(r.width), sw: t.scrollWidth, cw: t.clientWidth, label: t.querySelector('span:last-child').textContent }; });
      const offenders = Array.from(document.querySelectorAll('#examiner-analytics .panel, #examiner-analytics .panel *'))
        .filter((el) => !el.closest('.table-wrap'))
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1); })
        .slice(0, 5)
        .map((el) => el.className + ':' + Math.round(el.getBoundingClientRect().right));
      return {
        innerW: window.innerWidth, innerH: window.innerHeight,
        docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth,
        splitCols: getComputedStyle(split).gridTemplateColumns.split(' ').filter(Boolean).length,
        metricCols: getComputedStyle(metrics).gridTemplateColumns.split(' ').filter(Boolean).length,
        cardCols: getComputedStyle(cards).gridTemplateColumns.split(' ').filter(Boolean).length,
        tabbarScrollW: tabbar.scrollWidth, tabbarClientW: tabbar.clientWidth,
        tabCount: tabs.length, tabRects, offenders
      };
    })()`);
    check('375px mobile: 6-tab bar fits without clipping or horizontal scroll', info.tabCount === 6 && info.tabbarScrollW <= info.tabbarClientW + 1 && info.tabRects.every((t) => t.right <= info.innerW + 1 && t.sw <= t.cw + 1 && t.width >= 40) && info.docScrollW <= info.innerW + 1, info);
    check('375px mobile: analytics stack into one column with 2 metric columns and no overflow', info.splitCols === 1 && info.metricCols === 2 && info.cardCols === 1 && info.offenders.length === 0 && info.docScrollW <= info.innerW + 1, { splitCols: info.splitCols, metricCols: info.metricCols, cardCols: info.cardCols, offenders: info.offenders, docScrollW: info.docScrollW });

    // Mobile: real-exam form controls fit
    await evaluate('examDraft = null; examDirty = false; navigate("#/simulacion");');
    await waitFor('document.querySelector("#exam-start-form")', 3000, 'mobile hub');
    info = await evaluate(`(() => {
      document.querySelector('[data-exam-real-start]').click();
      const wrap = document.querySelector('[data-exam-start-examiner]');
      const r = wrap.getBoundingClientRect();
      const form = document.querySelector('#exam-start-form').getBoundingClientRect();
      return { hidden: wrap.hidden, wrapRight: Math.round(r.right), wrapW: Math.round(r.width), formRight: Math.round(form.right), innerW: window.innerWidth, docScrollW: document.documentElement.scrollWidth, controls: Array.from(document.querySelectorAll('#exam-start-form input, #exam-start-form select, #exam-start-form button')).map((el) => { const b = el.getBoundingClientRect(); return { tag: el.tagName, type: el.type || '', right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height), labelH: Math.round((el.closest('.check-line') || el).getBoundingClientRect().height) }; }) };
    })()`);
    check('375px mobile: exam start real-exam controls fit the viewport', !info.hidden && info.wrapRight <= info.innerW + 1 && info.wrapW > 150 && info.docScrollW <= info.innerW + 1 && info.controls.every((c) => c.right <= info.innerW + 1 && (c.type === 'checkbox' ? c.labelH >= 32 : c.h >= 32)), info);

    info = await evaluate(`(() => {
      const items = Array.from(document.querySelectorAll('.exam-list-item'));
      const first = items[0] || null;
      const firstMain = first ? first.querySelector('.exam-list-main') : null;
      const firstCounts = first ? first.querySelector('.exam-review-counts') : null;
      const offenders = items
        .flatMap((el) => [el].concat(Array.from(el.querySelectorAll('*'))))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
        })
        .slice(0, 5)
        .map((el) => (typeof el.className === 'string' ? el.className : el.tagName) + ':' + Math.round(el.getBoundingClientRect().right));
      const mainRect = firstMain ? firstMain.getBoundingClientRect() : null;
      const countsRect = firstCounts ? firstCounts.getBoundingClientRect() : null;
      return {
        count: items.length,
        innerW: window.innerWidth,
        docScrollW: document.documentElement.scrollWidth,
        display: first ? getComputedStyle(first).display : '',
        structure: items.every((el) => el.querySelector('.exam-list-title strong') && el.querySelector('.exam-list-meta') && el.querySelector('.exam-list-pill') && el.querySelector('.exam-list-chev') && el.querySelector('.exam-review-counts')),
        stacked: Boolean(mainRect && countsRect && countsRect.top >= mainRect.bottom - 1),
        offenders
      };
    })()`);
    check('375px mobile: saved simulation results stack into cards without overflow', info.count >= 3 && info.structure && info.display === 'grid' && info.stacked && info.offenders.length === 0 && info.docScrollW <= info.innerW + 1, info);

    await evaluate('document.querySelector("#exam-start-form [data-exam-start-examiner] select").value = state.examiners[0].id; document.querySelector("#exam-start-form").requestSubmit();');
    await waitFor('Boolean(document.querySelector("#exam-form"))', 3000, 'mobile exam form');
    await sleep(250);
    info = await evaluate(`(() => {
      const wrap = document.querySelector('[data-exam-examiner-wrap]');
      const sel = document.querySelector('[data-exam-field="examinerId"]');
      const r = wrap.getBoundingClientRect();
      return { wrapRight: Math.round(r.right), wrapW: Math.round(r.width), hidden: wrap.hidden, display: getComputedStyle(wrap).display, selW: Math.round(sel.getBoundingClientRect().width), innerW: window.innerWidth, docScrollW: document.documentElement.scrollWidth };
    })()`);
    check('375px mobile: real-exam toggle and examiner select fit exam form', !info.hidden && info.display !== 'none' && info.wrapRight <= info.innerW + 1 && info.wrapW > 200 && info.selW > 150 && info.docScrollW <= info.innerW + 1, info);
    await evaluate('examDirty = false; examDraft = null; navigate("#/examinadores");');
    await sleep(250);

    await send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 2, mobile: true });
    await sleep(200);
    info = await evaluate(`(() => {
      const tabbar = document.querySelector('.tabbar');
      const tabs = Array.from(document.querySelectorAll('.tabbar .tab'));
      return {
        innerW: window.innerWidth, innerH: window.innerHeight,
        docScrollW: document.documentElement.scrollWidth,
        tabbarScrollW: tabbar.scrollWidth, tabbarClientW: tabbar.clientWidth,
        tabCount: tabs.length,
        maxTabRight: Math.max.apply(null, tabs.map((t) => Math.round(t.getBoundingClientRect().right))),
        clipped: tabs.filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.querySelector('span:last-child').textContent),
        panels: document.querySelectorAll('#examiner-analytics > section.panel').length
      };
    })()`);
    check('667x375 landscape: tab bar and analytics fit without overflow', info.tabCount === 6 && info.tabbarScrollW <= info.tabbarClientW + 1 && info.maxTabRight <= info.innerW + 1 && info.clipped.length === 0 && info.docScrollW <= info.innerW + 1 && info.panels >= 2, info);

    // Dark theme analytics renders
    await evaluate('state.settings.theme = "dark"; saveState(); applyTheme();');
    await sleep(150);
    info = await evaluate('({ theme: document.documentElement.getAttribute("data-theme"), cards: document.querySelectorAll(".examiner-card").length, panels: document.querySelectorAll("#examiner-analytics > section.panel").length, docScrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })');
    check('Dark theme renders demo examiner analytics on landscape mobile', info.theme === 'dark' && info.cards === 3 && info.panels === 3 && info.docScrollW <= info.innerW + 1, info);
    await send('Emulation.clearDeviceMetricsOverride');
    await evaluate('state.settings.theme = "auto"; saveState(); applyTheme();');
    await sleep(150);

    // 25) Evaluar categories, profile simulation button and places attendance box
    await evaluate('state = demoState(); draft = null; draftDirty = false; examDraft = null; examDirty = false; ui.examinerView = ""; saveState(); navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form"))', 3000, 'eval form for categories');
    info = await evaluate(`(() => {
      const groups = Array.from(document.querySelectorAll('.skill-group')).map((g) => ({
        cat: g.dataset.cat,
        name: (g.querySelector('.group-name') || {}).textContent || '',
        skills: Array.from(g.querySelectorAll('.score-row .score-name > span')).map((s) => s.textContent),
        badge: (g.querySelector('.group-badge') || {}).textContent || ''
      }));
      const aco = groups.find((g) => g.cat === 'acondicionamientos');
      const glo = groups.find((g) => g.cat === 'glorietas');
      const text = document.querySelector('#eval-form').textContent;
      return { groups: groups.length, acoName: aco && aco.name, gloSkills: glo && glo.skills, badge: glo && glo.badge, hasOld: /Acondicionamientos/.test(text), hasNew: /Glorietas Partidas/.test(text) };
    })()`);
    check('Evaluar: Acondicionamientos renamed to Glorietas Partidas', info.acoName === 'Glorietas Partidas' && !info.hasOld && info.hasNew, info);
    check('Evaluar: Glorietas includes Reanudación as sixth skill', info.gloSkills.length === 6 && info.gloSkills.includes('Reanudación') && /\/(6)$/.test(info.badge), info);
    await evaluate('document.querySelector(\'[data-skill="glo_reanudacion"] [data-score="2"]\').click();');
    info = await evaluate('({ val: draft.scores.glo_reanudacion, badge: (document.querySelector(\'[data-cat="glorietas"] [data-cat-count]\') || {}).textContent || "" })');
    check('Evaluar: new Reanudación skill can be scored', info.val === 2 && info.badge === '1/6', info);

    await evaluate('draft = null; draftDirty = false; navigate("#/alumno/demo-lucia");');
    await waitFor('Boolean(document.querySelector(".place-counts-panel"))', 3000, 'demo profile places');
    info = await evaluate(`(() => {
      const actions = Array.from(document.querySelectorAll('.profile-actions .btn')).map((b) => ({ text: b.textContent.trim(), href: b.getAttribute('href') }));
      const panel = document.querySelector('.place-counts-panel');
      const summary = panel ? panel.querySelector('summary') : null;
      const cards = Array.from(document.querySelectorAll('.place-counts-panel .place-count-card')).map((c) => ({ id: c.dataset.placeId, name: (c.querySelector('strong') || {}).textContent || '', times: (c.querySelector('.place-count-times') || {}).textContent || '', zero: c.classList.contains('zero') }));
      return {
        actions,
        idxEval: actions.findIndex((a) => /Nueva evaluación/.test(a.text)),
        idxSim: actions.findIndex((a) => /Simulación de examen/.test(a.text)),
        simHref: (actions.find((a) => /Simulación de examen/.test(a.text)) || {}).href || '',
        panelTitle: (document.querySelector('.place-counts-panel h2') || {}).textContent || '',
        isDetails: Boolean(panel && panel.tagName === 'DETAILS'),
        hasSummary: Boolean(summary),
        summaryText: summary ? summary.textContent.replace(/\\s+/g, ' ').trim() : '',
        open: panel && 'open' in panel ? panel.open : null,
        manageLink: Boolean(document.querySelector('.place-counts-panel a[href="#/lugares"]')),
        cards
      };
    })()`);
    check('Profile has Simulación de examen button directly below Nueva evaluación', info.idxEval === 0 && info.idxSim === 1 && info.simHref === '#/simulacion/nueva/demo-lucia', { actions: info.actions, idxEval: info.idxEval, idxSim: info.idxSim });
    check('Profile places section is a collapsible menu closed by default', info.isDetails && info.hasSummary && info.open === false && /Lugares/.test(info.summaryText) && info.manageLink, { isDetails: info.isDetails, hasSummary: info.hasSummary, open: info.open, summaryText: info.summaryText, manageLink: info.manageLink });
    check('Profile places box lists places from fewest to most visits', info.panelTitle === 'Lugares' && info.cards.length === 6 && info.cards.map((c) => c.name).join('|') === 'Rotonda del puente|Zona escolar|Glorieta de Colón|Incorporación a autovía|Calle con obras|Parking en batería' && info.cards.map((c) => c.times).join('|') === '0 veces|0 veces|2 veces|2 veces|4 veces|4 veces' && info.cards[0].zero && info.cards[1].zero && !info.cards[2].zero, info.cards);
    await evaluate('document.querySelector(".place-counts-panel > summary").click();');
    await sleep(140);
    info = await evaluate(`(() => {
      const panel = document.querySelector('.place-counts-panel');
      const card = panel ? panel.querySelector('.place-count-card') : null;
      const r = card ? card.getBoundingClientRect() : null;
      return { open: panel ? panel.open : null, cardW: r ? Math.round(r.width) : 0, cardH: r ? Math.round(r.height) : 0 };
    })()`);
    check('Profile places menu opens on summary click and reveals the cards', info.open === true && info.cardW > 0 && info.cardH > 0, info);

    await evaluate('document.querySelector(\'.profile-actions a[href="#/simulacion/nueva/demo-lucia"]\').click();');
    await waitFor('Boolean(document.querySelector("#exam-form")) && location.hash === "#/simulacion/nueva/demo-lucia"', 4000, 'simulation from profile');
    info = await evaluate('({ hash: location.hash, draftStudent: examDraft && examDraft.studentId, name: (document.querySelector(".eval-student strong") || {}).textContent || "", examForm: Boolean(document.querySelector("#exam-form")) })');
    check('Profile Simulación de examen button opens exam simulation for that student', info.hash === '#/simulacion/nueva/demo-lucia' && info.draftStudent === 'demo-lucia' && info.name === 'Lucía Fernández' && info.examForm, info);

    await evaluate('examDraft = null; examDirty = false; navigate("#/alumno/demo-sofia");');
    await waitFor('Boolean(document.querySelector(".place-counts-panel"))', 3000, 'sofa profile places');
    info = await evaluate('({ cards: document.querySelectorAll(".place-count-card").length, zero: document.querySelectorAll(".place-count-card.zero").length, times: Array.from(document.querySelectorAll(".place-count-times")).map((e) => e.textContent) })');
    check('Profile places box shows 0 veces for a student with no classes', info.cards === 6 && info.zero === 6 && info.times.every((t) => t === '0 veces'), info);

    await evaluate('state = freshState(); state.students.push({ id: "st-sin-lugares", name: "Sin Lugares", phone: "", permit: "B", startDate: todayISO(), notes: "", archived: false, createdAt: new Date().toISOString() }); saveState(); navigate("#/alumno/st-sin-lugares");');
    await waitFor('Boolean(document.querySelector(".place-counts-panel"))', 3000, 'no places profile');
    info = await evaluate('({ cards: document.querySelectorAll(".place-count-card").length, empty: /Aún no hay lugares guardados/.test((document.querySelector(".place-counts-panel") || {}).textContent || ""), link: Boolean(document.querySelector(\'.place-counts-panel a[href="#/lugares"]\')) })');
    check('Profile places box shows empty hint and link when no places exist', info.cards === 0 && info.empty && info.link, info);

    // 25b) Weakness ordering: home common focuses and student focus list sorted by faults descending
    await evaluate('state = demoState(); draft = null; draftDirty = false; examDraft = null; examDirty = false; saveState(); navigate("#/inicio");');
    await waitFor('document.querySelectorAll(".weak-item").length === 4', 3000, 'home common focuses');
    info = await evaluate(`(() => {
      const items = Array.from(document.querySelectorAll('.weak-item')).map((el) => ({
        name: (el.querySelector('.weak-title strong') || {}).textContent || '',
        count: ((el.querySelector('.mini-count') || {}).textContent || '').trim()
      }));
      return { items, faults: items.map((it) => parseInt(it.count, 10)) };
    })()`);
    check('Home Focos comunes lists weaknesses from most to fewest faults', JSON.stringify(info.faults) === JSON.stringify([5, 5, 4, 4]) && info.items[0].name === 'Separación Frontal' && info.items[1].name === 'Observación' && info.items[3].name === 'Documentación y permisos', info);

    await evaluate('navigate("#/alumno/demo-ainhoa");');
    await waitFor('document.querySelectorAll(".focus-list li").length === 3', 3000, 'Ainhoa focus list');
    info = await evaluate(`(() => {
      const items = Array.from(document.querySelectorAll('.focus-list li')).map((el) => ({
        name: (el.querySelector('.focus-title strong') || {}).textContent || '',
        cat: (el.querySelector('.focus-title span') || {}).textContent || '',
        count: ((el.querySelector('.focus-count') || {}).textContent || '').trim()
      }));
      return { items, faults: items.map((it) => parseInt(it.count, 10)) };
    })()`);
    check('Student Dónde centrarte lists weaknesses from most to fewest faults', JSON.stringify(info.faults) === JSON.stringify([5, 2, 2]) && info.items[0].name === 'Separación Frontal' && info.items[1].name === 'Posición' && info.items[2].name === 'Documentación y permisos', info);

    // 26) GPS route recording inside evaluation form
    await evaluate(`(() => {
      window.__origGeo = navigator.geolocation || null;
      window.__gpsMock = {
        nextId: 1,
        watchers: {},
        cleared: [],
        opts: null,
        watchPosition(ok, err, opts) {
          const id = this.nextId++;
          this.watchers[id] = { ok, err };
          this.opts = opts || null;
          return id;
        },
        clearWatch(id) {
          this.cleared.push(id);
          delete this.watchers[id];
        },
        getCurrentPosition() {}
      };
      window.__gps = window.__gpsMock;
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: window.__gpsMock });
      state = demoState(); draft = null; draftDirty = false; examDraft = null; examDirty = false; saveState();
      navigate('#/evaluar/demo-lucia');
    })()`);
    await waitFor('Boolean(document.querySelector("#eval-form"))', 4000, 'eval form for GPS');

    info = await evaluate(`(() => {
      const form = document.querySelector('#eval-form');
      const btns = Array.from(form.querySelectorAll('[data-route-panel] .route-actions > *'));
      return { labels: btns.map((el) => el.textContent.trim()), disabled: btns.map((el) => Boolean(el.disabled)), toggle: Boolean(form.querySelector('[data-route-toggle]')), status: Boolean(form.querySelector('[data-route-status]')) };
    })()`);
    check('GPS: eval form shows exactly four route buttons even without points', JSON.stringify(info.labels) === JSON.stringify(['Iniciar grabación', 'Parar grabación', 'Abrir en gpx.studio', 'Abrir en Google Maps (aprox.)']) && JSON.stringify(info.disabled) === JSON.stringify([false, true, true, true]) && !info.toggle && info.status, info);

    info = await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const status = (document.querySelector('[data-route-status]') || {}).textContent || '';
      return {
        watchers: Object.keys(__gps.watchers).length,
        highAcc: Boolean(__gps.opts && __gps.opts.enableHighAccuracy),
        timeout: __gps.opts ? __gps.opts.timeout : 0,
        enabled: Boolean(draft && draft.route && draft.route.enabled),
        points: draft && draft.route && Array.isArray(draft.route.points) ? draft.route.points.length : -1,
        dirty: draftDirty,
        status,
        watch: Boolean(routeWatch)
      };
    })()`);
    check('GPS: start button begins watchPosition with high accuracy and waits for signal', info.watchers === 1 && info.highAcc && info.timeout > 0 && info.enabled && info.points === 0 && info.dirty && /Buscando se/.test(info.status) && info.watch, info);

    info = await evaluate(`(() => {
      const key = Object.keys(__gps.watchers)[0];
      __gps.watchers[key].ok({ coords: { latitude: 28.1234, longitude: -15.436, accuracy: 8.44 }, timestamp: 1700000000000 });
      const r = draft.route;
      const url = buildRouteGoogleUrl(r);
      const u = new URL(url);
      const link = document.querySelector('[data-route-panel] a[data-route-google]');
      return {
        points: r.points.length,
        p: r.points[0],
        dirty: draftDirty,
        panelText: (document.querySelector('[data-route-panel]') || {}).textContent || '',
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        hasRutaLink: /\\/\\/(www\\.)?google\\.com\\/maps\\/dir\\/\\?api=1/.test(url),
        origin: u.searchParams.get('origin'),
        destination: u.searchParams.get('destination'),
        waypoints: u.searchParams.get('waypoints'),
        hrefMatch: Boolean(link && link.getAttribute('href') === url),
        target: link ? link.getAttribute('target') : '',
        rel: link ? (link.getAttribute('rel') || '') : '',
        hint: ((document.querySelector('[data-route-panel] .route-hint') || {}).textContent || ''),
        buttons: document.querySelectorAll('[data-route-panel] .route-actions > *').length,
        gpxStudio: Boolean(document.querySelector('[data-route-panel] a[data-route-gpxstudio]')),
        gpx: buildRouteGpx(r)
      };
    })()`);
    check('GPS: first fix is stored sanitized and Google Maps link points origin to destination', info.points === 1 && info.p && info.p.lat === 28.1234 && info.p.lng === -15.436 && info.p.acc === 8.4 && info.p.t === 1700000000000 && info.dirty, { points: info.points, p: info.p, dirty: info.dirty });
    check('GPS: route panel shows 1 punto, both map links and the approximation notice', /1 punto/.test(info.panelText) && info.hasRutaLink && info.origin === '28.123400,-15.436000' && info.waypoints === null && info.hrefMatch && info.target === '_blank' && /noopener/.test(info.rel) && info.buttons === 4 && info.gpxStudio && /aproxima/.test(info.hint), info);
    check('GPS: GPX builder emits valid trkpt for the recorded point', /<gpx /.test(info.gpx) && (info.gpx.match(/<trkpt /g) || []).length === 1 && /lat="28\.123400"/.test(info.gpx) && /lon="-15\.436000"/.test(info.gpx), info.gpx.slice(0, 200));
    info = await evaluate(`(() => {
      const opened = [];
      window.AndroidApp = { openUrl: (u) => { opened.push(u); return true; } };
      const hrefs = ['data-route-gpxstudio', 'data-route-google'].map((attr) => {
        const a = document.querySelector('[data-route-panel] a[' + attr + ']');
        a.click();
        return a.getAttribute('href');
      });
      delete window.AndroidApp;
      return { opened, hrefs, hash: location.hash, recording: routeWatch !== null };
    })()`);
    check('GPS: on Android both map links open through AndroidApp.openUrl without stopping the recording', info.opened.length === 2 && JSON.stringify(info.opened) === JSON.stringify(info.hrefs) && info.recording && info.hash.indexOf('#/evaluar/') === 0, info);

    info = await evaluate(`(() => {
      const key = Object.keys(__gps.watchers)[0];
      __gps.watchers[key].ok({ coords: { latitude: 28.124, longitude: -15.4355, accuracy: 6.1 }, timestamp: 1700000004000 });
      __gps.watchers[key].ok({ coords: { latitude: 28.1246, longitude: -15.435, accuracy: 7.2 }, timestamp: 1700000008000 });
      const r = draft.route;
      const url = buildRouteGoogleUrl(r);
      const u = new URL(url);
      const gpx = buildRouteGpx(r);
      const link = document.querySelector('[data-route-panel] a[data-route-google]');
      return {
        points: r.points.length,
        times: r.points.map((p) => p.t),
        panelText: (document.querySelector('[data-route-panel]') || {}).textContent || '',
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        origin: u.searchParams.get('origin'),
        destination: u.searchParams.get('destination'),
        waypoints: u.searchParams.get('waypoints'),
        hrefMatch: Boolean(link && link.getAttribute('href') === url),
        gpxCount: (gpx.match(/<trkpt /g) || []).length,
        summary: formatRouteSummary(r),
        distance: Math.round(routeDistanceM(r.points))
      };
    })()`);
    check('GPS: subsequent fixes accumulate and Google URL includes origin, waypoints and destination', info.points === 3 && info.origin === '28.123400,-15.436000' && info.destination === '28.124600,-15.435000' && info.waypoints === '28.124000,-15.435500' && info.hrefMatch && info.gpxCount === 3, { points: info.points, origin: info.origin, destination: info.destination, waypoints: info.waypoints, hrefMatch: info.hrefMatch, gpxCount: info.gpxCount });
    check('GPS: live panel shows 3 puntos and positive distance', /3 puntos/.test(info.panelText) && info.distance > 120 && info.distance < 220 && info.summary.indexOf('3 puntos') === 0 && /\d/.test(info.summary) && /Grabando ruta/.test(info.status), { panelText: info.panelText.slice(0, 200), summary: info.summary, distance: info.distance, status: info.status });

    info = await evaluate(`(() => {
      document.querySelector('[data-action="stop-route"]').click();
      return {
        watchers: Object.keys(__gps.watchers).length,
        cleared: __gps.cleared.length,
        watch: Boolean(routeWatch),
        hasRoute: Boolean(draft.route),
        enabled: draft.route ? Boolean(draft.route.enabled) : null,
        points: draft.route ? draft.route.points.length : 0,
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        stillHasLink: Boolean(document.querySelector('[data-route-panel] a[data-route-google]'))
      };
    })()`);
    check('GPS: stop button stops watch but keeps recorded points paused with link available', info.watchers === 0 && info.cleared >= 1 && info.watch === false && info.hasRoute && info.enabled === false && info.points === 3 && /Grabación parada/.test(info.status) && info.stillHasLink, info);

    info = await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      __gps.watchers[key].ok({ coords: { latitude: 28.1252, longitude: -15.4342, accuracy: 5 }, timestamp: 1700000016000 });
      return {
        watchers: Object.keys(__gps.watchers).length,
        points: draft.route ? draft.route.points.length : 0,
        enabled: Boolean(draft.route && draft.route.enabled),
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        last: draft.route && draft.route.points[draft.route.points.length - 1]
      };
    })()`);
    check('GPS: start again resumes recording and appends to existing route', info.watchers === 1 && info.points === 4 && info.enabled && /Grabando ruta/.test(info.status) && info.last && info.last.lat === 28.1252, { watchers: info.watchers, points: info.points, enabled: info.enabled, last: info.last });

    await evaluate('draft.route = null; refreshRoutePanel();');

    info = await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      const before = __gps.cleared.length;
      __gps.watchers[key].err({ code: 1, message: 'User denied Geolocation' });
      return {
        watchers: Object.keys(__gps.watchers).length,
        cleared: __gps.cleared.length - before,
        watch: Boolean(routeWatch),
        hasRoute: Boolean(draft.route),
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    check('GPS: permission denied stops tracking, shows Spanish error and returns to stopped', info.watchers === 0 && info.cleared >= 1 && info.watch === false && info.hasRoute === false && /Permiso de ubicaci\u00f3n denegado/.test(info.status) && /Permiso de ubicaci\u00f3n denegado/.test(info.toast), info);

    info = await evaluate(`(() => {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
      document.querySelector('[data-action="start-route"]').click();
      const res = {
        hasRoute: Boolean(draft.route),
        watch: Boolean(routeWatch),
        status: (document.querySelector('[data-route-status]') || {}).textContent || '',
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: window.__gpsMock });
      return res;
    })()`);
    check('GPS: unsupported device shows Spanish message without crashing or starting a watch', info.hasRoute === false && info.watch === false && /no permite|no disponible/i.test(info.status || info.toast), info);

    await evaluate(`(() => {
      draft = null; draftDirty = false; routeLive = { state: 'idle', message: '' };
      navigate('#/evaluar/demo-lucia');
      window.__beforeIds = state.evaluations.map((e) => e.id).concat();
    })()`);
    await waitFor('Boolean(document.querySelector("#eval-form [data-action=start-route]"))', 3000, 'fresh eval form for GPS save');
    await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      const w = __gps.watchers[key];
      w.ok({ coords: { latitude: 28.13, longitude: -15.44, accuracy: 9 }, timestamp: 1700000100000 });
      w.ok({ coords: { latitude: 28.1306, longitude: -15.4395, accuracy: 7 }, timestamp: 1700000104000 });
      w.ok({ coords: { latitude: 28.1312, longitude: -15.439, accuracy: 6 }, timestamp: 1700000108000 });
      document.querySelector('[data-skill="doc"] [data-score="2"]').click();
    })()`);
    const clearedBeforeSave = await evaluate('__gps.cleared.length');
    await evaluate('document.querySelector("#eval-form").requestSubmit();');
    await waitFor('location.hash === "#/alumno/demo-lucia" && !document.querySelector("#eval-form")', 4000, 'profile after saving GPS eval');
    info = await evaluate(`(() => {
      const saved = state.evaluations.find((e) => __beforeIds.indexOf(e.id) === -1);
      const stored = JSON.parse(localStorage.getItem('rumbo.v1'));
      const storedSaved = stored.evaluations.find((e) => e.id === saved.id);
      const route = saved.route || null;
      const url = route ? buildRouteGoogleUrl(route) : '';
      const item = Array.from(document.querySelectorAll('.history-item')).find((el) => el.querySelector('.history-route'));
      const link = item ? item.querySelector('.history-route a[data-route-google]') : null;
      const u = url ? new URL(url) : null;
      return {
        found: Boolean(saved),
        route,
        storageRoute: sanitizeRoute(storedSaved.route),
        clearedDelta: __gps.cleared.length - ${clearedBeforeSave},
        watchers: Object.keys(__gps.watchers).length,
        watch: Boolean(routeWatch),
        draftNull: draft === null && draftDirty === false,
        historyRow: Boolean(item),
        historyText: item ? item.querySelector('.history-route').textContent : '',
        linkHref: link ? link.getAttribute('href') : '',
        linkTarget: link ? link.getAttribute('target') : '',
        linkRel: link ? (link.getAttribute('rel') || '') : '',
        origin: u ? u.searchParams.get('origin') : '',
        destination: u ? u.searchParams.get('destination') : ''
      };
    })()`);
    check('GPS: saving evaluation persists sanitized route and stops tracking', info.found && info.route && info.route.points.length === 3 && info.route.enabled === undefined && typeof info.route.startedAt === 'number' && typeof info.route.endedAt === 'number' && info.route.endedAt >= info.route.startedAt && info.storageRoute && info.storageRoute.points.length === 3 && info.clearedDelta >= 1 && info.watchers === 0 && info.watch === false && info.draftNull, { route: info.route && { startedAt: info.route.startedAt, endedAt: info.route.endedAt, points: info.route.points && info.route.points.length, enabled: info.route.enabled }, clearedDelta: info.clearedDelta, watchers: info.watchers, watch: info.watch, draftNull: info.draftNull, storageRoute: Boolean(info.storageRoute) });

    check('GPS: profile history shows route row with external Google Maps link', info.historyRow && /Ruta GPS/.test(info.historyText) && /3 puntos/.test(info.historyText) && info.linkHref.indexOf('https://www.google.com/maps/dir/?api=1') === 0 && info.linkTarget === '_blank' && /noopener/.test(info.linkRel) && info.origin === '28.130000,-15.440000' && info.destination === '28.131200,-15.439000', { historyRow: info.historyRow, historyText: info.historyText, linkHref: info.linkHref, target: info.linkTarget, rel: info.linkRel, origin: info.origin, destination: info.destination });

    const savedEvalId = await evaluate('state.evaluations.find((e) => __beforeIds.indexOf(e.id) === -1).id');
    await evaluate('navigate("#/evaluacion/' + savedEvalId + '/editar")');
    await waitFor('Boolean(document.querySelector("#eval-form"))', 3000, 'edit eval with saved route');
    info = await evaluate(`(() => ({
      points: draft.route ? draft.route.points.length : 0,
      enabled: draft.route ? Boolean(draft.route.enabled) : null,
      watchers: Object.keys(__gps.watchers).length,
      watch: Boolean(routeWatch),
      panelText: (document.querySelector('[data-route-panel]') || {}).textContent || '',
      linkHref: ((document.querySelector('[data-route-panel] a[data-route-google]') || {}).getAttribute ? document.querySelector('[data-route-panel] a[data-route-google]').getAttribute('href') : '')
    }))()`);
    check('GPS: editing saved evaluation loads route paused without restarting GPS', info.points === 3 && info.enabled === false && info.watchers === 0 && info.watch === false && /3 puntos/.test(info.panelText) && info.linkHref.indexOf('https://www.google.com/maps/dir/?api=1') === 0, info);

    info = await evaluate(`(() => {
      const base = { id: 's1', name: 'Test', phone: '', permit: 'B', startDate: '', notes: '', archived: false, createdAt: '2026-01-01T00:00:00.000Z' };
      const mk = (route) => normalizeState({ students: [base], evaluations: [
        { id: 'e1', studentId: 's1', date: '2026-01-02', type: 'circulacion', duration: 45, notes: '', scores: { doc: 2 }, placeIds: [], route }
      ] }).evaluations[0];
      const legacy = mk(undefined);
      const dirty = mk({ startedAt: 'x', endedAt: 1700000020000, points: [
        { lat: 28.123456789, lng: -15.436789123, acc: 5.55, t: 1700000000000 },
        { lat: 999, lng: 0, t: 1 },
        { lat: 10, lng: -200, t: 1 },
        { lat: 'abc', lng: 5, t: 1 },
        null,
        { lat: 28.2, lng: -15.5, acc: -3, t: 'nope' }
      ] });
      const bad = mk({ points: 'nope' });
      const manyRaw = { points: Array.from({ length: 3500 }, (_, i) => ({ lat: 28 + i * 0.00001, lng: -15.4, t: 1700000000000 + i * 1000 })) };
      const many = mk(manyRaw);
      return { legacyRoute: legacy.route, dirty: dirty.route, badRoute: bad.route, manyCount: many.route ? many.route.points.length : 0, legacyScores: legacy.scores };
    })()`);
    check('GPS: normalizeState sanitizes route points, keeps long routes without truncation and keeps legacy backups valid', info.legacyRoute === null && info.badRoute === null && info.legacyScores && info.legacyScores.doc === 2 && info.dirty && info.dirty.points.length === 2 && info.dirty.points[0].lat === 28.123457 && info.dirty.points[0].lng === -15.436789 && info.dirty.points[0].acc === 5.6 && info.dirty.startedAt === 1700000000000 && info.dirty.endedAt === 1700000020000 && info.dirty.points[1].acc === null && info.dirty.points[1].t === null && info.manyCount === 3500, { legacyRoute: info.legacyRoute, dirty: info.dirty && { startedAt: info.dirty.startedAt, endedAt: info.dirty.endedAt, points: info.dirty.points }, badRoute: info.badRoute, manyCount: info.manyCount });

    info = await evaluate(`(() => {
      const demo = demoState();
      const withRoute = demo.evaluations.filter((e) => e.route && Array.isArray(e.route.points) && e.route.points.length >= 2);
      const first = withRoute[0] || null;
      const url = first ? buildRouteGoogleUrl(first.route) : '';
      return { total: demo.evaluations.length, withRoute: withRoute.length, students: Array.from(new Set(withRoute.map((e) => e.studentId))), urlOk: url.indexOf('https://www.google.com/maps/dir/?api=1') === 0 && /[?&]origin=/.test(url) && /[?&]destination=/.test(url), normalized: Boolean(first && first.route.points.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))) };
    })()`);
    check('GPS: demo data includes normalized sample routes with Google Maps links', info.withRoute >= 1 && info.withRoute <= info.total && info.urlOk && info.normalized, info);

    await evaluate('draft = null; draftDirty = false; routeLive = { state: "idle", message: "" }; navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form [data-action=start-route]"))', 3000, 'fresh form for cleanup tests');
    info = await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      __gps.watchers[key].ok({ coords: { latitude: 28.14, longitude: -15.45, accuracy: 10 }, timestamp: 1700000200000 });
      const before = __gps.cleared.length;
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      return {
        clearedDelta: __gps.cleared.length - before,
        watchers: Object.keys(__gps.watchers).length,
        watch: Boolean(routeWatch),
        points: draft && draft.route ? draft.route.points.length : 0,
        enabled: draft && draft.route ? Boolean(draft.route.enabled) : null
      };
    })()`);
    check('GPS: pagehide stops active tracking while keeping captured points', info.clearedDelta >= 1 && info.watchers === 0 && info.watch === false && info.points === 1 && info.enabled === false, info);

    info = await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.141, longitude: -15.451, accuracy: 10 }, timestamp: 1700000204000 });
      const before = __gps.cleared.length;
      const link = document.querySelector('[data-action="discard-draft"]');
      if (link) link.click();
      return { watchers: Object.keys(__gps.watchers).length, before };
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'discard draft confirmation');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('location.hash === "#/alumno/demo-lucia" && !document.querySelector("#eval-form")', 4000, 'profile after discard-draft');
    info = await evaluate(`({ clearedDelta: __gps.cleared.length - ${info.before}, watchers: Object.keys(__gps.watchers).length, watch: Boolean(routeWatch), draftNull: draft === null && draftDirty === false })`);
    check('GPS: discard-draft link stops tracking and clears the draft', info.clearedDelta >= 1 && info.watchers === 0 && info.watch === false && info.draftNull, info);

    await evaluate('navigate("#/ajustes")');
    await waitFor('Boolean(document.querySelector("#settings-form"))', 3000, 'settings view for backup hint');
    info = await evaluate('({ hint: (document.querySelector(".hint") && Array.from(document.querySelectorAll(".panel .hint")).map((el) => el.textContent).join(" ")) || "", text: document.body.textContent })');
    check('GPS: settings backup hint mentions rutas GPS', /La copia incluye[^.]*rutas GPS/.test(info.text), { hint: info.hint.slice(0, 240) });

    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
    await evaluate('draft = null; draftDirty = false; navigate("#/evaluar/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#eval-form [data-action=start-route]"))', 3000, 'mobile eval form for GPS');
    await evaluate(`(() => {
      document.querySelector('[data-action="start-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      __gps.watchers[key].ok({ coords: { latitude: 28.15, longitude: -15.46, accuracy: 8 }, timestamp: 1700000300000 });
      __gps.watchers[key].ok({ coords: { latitude: 28.1508, longitude: -15.4592, accuracy: 8 }, timestamp: 1700000305000 });
      __gps.watchers[key].ok({ coords: { latitude: 28.1515, longitude: -15.4585, accuracy: 7 }, timestamp: 1700000310000 });
    })()`);
    info = await evaluate(`(() => {
      const doc = document.documentElement;
      const toggle = document.querySelector('[data-action="start-route"]');
      const panel = document.querySelector('[data-route-panel]');
      const rects = panel ? Array.from(panel.querySelectorAll('a, button')).map((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), text: el.textContent.trim() }; }) : [];
      const tr = toggle ? toggle.getBoundingClientRect() : null;
      return { innerW: window.innerWidth, scrollW: doc.scrollWidth, toggleVisible: Boolean(tr && tr.width > 0 && tr.height > 0 && tr.right <= window.innerWidth + 1), rects, actions: rects.length, panelVisible: Boolean(panel && panel.querySelector('a[data-route-google]')) };
    })()`);
    check('GPS: mobile 375px eval form with route panel has no horizontal overflow', info.scrollW <= info.innerW + 1 && info.toggleVisible && info.panelVisible && info.actions === 4 && info.rects.every((r) => r.left >= 0 && r.right <= info.innerW + 1), { innerW: info.innerW, scrollW: info.scrollW, toggleVisible: info.toggleVisible, actions: info.actions, rects: info.rects });
    await send('Emulation.clearDeviceMetricsOverride');
    await evaluate(`(() => {
      discardUnsavedDrafts();
      routeLive = { state: 'idle', message: '' };
      try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: window.__origGeo }); } catch (err) {}
      try { delete navigator.clipboard; } catch (err) {}
      state = demoState(); saveState(); navigate('#/inicio');
    })()`);

    // 27) GPS continuous sampling (5 s or 10 m), stationary duplicate filter and GPX Track export
    info = await evaluate(`(() => {
      if (typeof shouldAppendRoutePoint !== 'function' || typeof pickRouteWaypoints !== 'function') return { missing: true };
      const mk = (lat, lng, t, acc) => ({ lat, lng, acc: acc === undefined ? 5 : acc, t });
      const first = mk(28.1, -15.4, 1000);
      const jitter = mk(28.10005, -15.40005, 5000);
      const moved = mk(28.1005, -15.4002, 9000);
      const rapid = mk(28.1012, -15.4008, 9400);
      const stationary = mk(28.1005, -15.4002, 15000);
      const slowEarly = mk(28.10055, -15.40025, 11200);
      const slowLater = mk(28.10055, -15.40025, 14400);
      const lowAcc = mk(28.1015, -15.4015, 20000, 120);
      const samples = [
        shouldAppendRoutePoint([], first),
        shouldAppendRoutePoint([first], jitter),
        shouldAppendRoutePoint([first], moved),
        shouldAppendRoutePoint([first, moved], rapid),
        shouldAppendRoutePoint([first, moved], stationary),
        shouldAppendRoutePoint([first, moved], slowEarly),
        shouldAppendRoutePoint([first, moved], slowLater),
        shouldAppendRoutePoint([first, moved], lowAcc)
      ];
      const manyPoints = [{ lat: 28.1, lng: -15.4, acc: 5, t: 1000 }];
      for (let i = 1; i < 80; i += 1) {
        manyPoints.push({ lat: 28.1 + i * 0.0006, lng: -15.4 + (i % 5) * 0.0004, acc: 4, t: 1000 + i * 4000 });
      }
      const route = { points: manyPoints.concat([{ lat: 428, lng: 0, t: 1 }, { lat: 28.2, lng: -200, t: 2 }]), startedAt: 1000, endedAt: 1000 + 79 * 4000 };
      const url = buildRouteGoogleUrl(route);
      const u = new URL(url);
      const wp = u.searchParams.get('waypoints') || '';
      const wpList = wp ? wp.split('|') : [];
      const gpx = buildRouteGpx(route);
      const gpxTrack = { startedAt: 1700000000000, endedAt: 1700000010000, points: [
        { lat: 28.1, lng: -15.4, acc: 5, t: 1700000000000 },
        { lat: 28.1005, lng: -15.4005, acc: 5, t: null },
        { lat: 28.101, lng: -15.401, acc: 5, t: 1700000010000 }
      ] };
      const trackGpx = buildRouteGpx(gpxTrack);
      const timeTags = (trackGpx.match(/<time>/g) || []).length;
      return {
        missing: false,
        samples,
        urlLen: url.length,
        origin: u.searchParams.get('origin'),
        destination: u.searchParams.get('destination'),
        waypointCount: wpList.length,
        dupCount: wpList.filter((c, i) => wpList.indexOf(c) !== i).length,
        waypointOk: wpList.every((c) => /^-?\\d+\\.\\d{6},-?\\d+\\.\\d{6}$/.test(c)),
        gpxCount: (gpx.match(/<trkpt /g) || []).length,
        hasPointCap: typeof ROUTE_MAX_POINTS !== 'undefined',
        maxWaypoints: ROUTE_MAX_WAYPOINTS,
        trackOk: (trackGpx.match(/<trk>/g) || []).length === 1 &&
          (trackGpx.match(/<trkseg>/g) || []).length === 1 &&
          (trackGpx.match(/<trkpt /g) || []).length === 3 &&
          timeTags === 3 &&
          !/<wpt\\b/.test(trackGpx) && !/<rtept\\b/.test(trackGpx) &&
          trackGpx.indexOf('<time>2023-11-14T22:13:20.000Z</time>') !== -1 &&
          trackGpx.indexOf('<time>2023-11-14T22:13:25.000Z</time>') !== -1 &&
          trackGpx.indexOf('<time>2023-11-14T22:13:30.000Z</time>') !== -1,
        trackGpx
      };
    })()`);
    check('GPS sampling accepts first point and 10 m movement, rejects stationary duplicates, sub-10 m jitter, jumps and low accuracy', !info.missing && JSON.stringify(info.samples) === JSON.stringify([true, false, true, false, false, false, false, false]), info.samples);
    check('GPS Google URL caps unique waypoints at Google Maps limit while GPX keeps full unlimited track points', !info.missing && info.hasPointCap === false && info.maxWaypoints > 0 && info.maxWaypoints <= 8 && info.waypointCount > 0 && info.waypointCount <= info.maxWaypoints && info.dupCount === 0 && info.waypointOk && info.urlLen < 1200 && info.origin === '28.100000,-15.400000' && info.gpxCount === 80, info);
    check('GPS GPX export is a single Track with timed trkpt and no wpt/rtept', !info.missing && info.trackOk, info.trackGpx);

    // 28) Examiner routes: independent GPS recording, collapsible date-grouped history and actions
    await evaluate(`(() => {
      window.__origGeoExm = navigator.geolocation || null;
      __gps.nextId = 1;
      __gps.watchers = {};
      __gps.cleared = [];
      __gps.opts = null;
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: __gps });
      state = demoState();
      ui.examinerView = state.examiners[0].id;
      draft = null; draftDirty = false; routeLive = { state: 'idle', message: '' };
      examDraft = null; examDirty = false;
      if (typeof cancelExaminerRouteSession === 'function') cancelExaminerRouteSession({ refresh: false });
      saveState();
      navigate('#/examinadores');
    })()`);
    await waitFor('document.querySelectorAll(".examiner-card").length === 3 && Boolean(document.querySelector("#examiner-analytics"))', 4000, 'examiner routes view');
    const todayRoute = await evaluate('todayISO()');
    const yesterdayRoute = await evaluate('isoDaysAgo(1)');

    info = await evaluate(`(() => {
      const btn = document.querySelector('[data-action="start-examiner-route"]');
      const panel = document.querySelector('[data-examiner-route-panel]');
      const details = document.querySelector('[data-examiner-routes]');
      return {
        hasBtn: Boolean(btn),
        btnText: btn ? btn.textContent.trim() : '',
        panel: Boolean(panel),
        inDetail: Boolean(btn && btn.closest('section.panel') && btn.closest('section.panel').contains(panel)),
        draftNull: draft === null,
        routes: state.examinerRoutes.length,
        demoRoutes: state.examinerRoutes.filter((r) => r.examinerId === ui.examinerView).length,
        historyCollapsed: Boolean(details && details.tagName === 'DETAILS' && details.open === false),
        dateGroups: details ? details.querySelectorAll('[data-examiner-route-date]').length : 0
      };
    })()`);
    check('Examiner detail panel has an independent GPS recording button and collapsed route history', info.hasBtn && /Iniciar grabación/.test(info.btnText) && info.panel && info.inDetail && info.draftNull && info.routes >= 2 && info.demoRoutes >= 1 && info.historyCollapsed && info.dateGroups >= 1, info);

    info = await evaluate(`(() => {
      const btn = document.querySelector('[data-action="start-examiner-route"]');
      if (!btn) return { missing: true };
      const before = { evals: state.evaluations.length, sims: state.simulations.length, routes: state.examinerRoutes.length, draft: draft };
      btn.click();
      const status = (document.querySelector('[data-examiner-route-status]') || {}).textContent || '';
      return {
        missing: false,
        watchers: Object.keys(__gps.watchers).length,
        highAcc: Boolean(__gps.opts && __gps.opts.enableHighAccuracy),
        timeout: __gps.opts ? __gps.opts.timeout : 0,
        status,
        active: Boolean(typeof examinerRouteSession !== 'undefined' && examinerRouteSession),
        sessionExaminer: typeof examinerRouteSession !== 'undefined' && examinerRouteSession ? examinerRouteSession.examinerId : null,
        selected: ui.examinerView,
        draftUnchanged: draft === before.draft && draft === null,
        evalsDelta: state.evaluations.length - before.evals,
        simsDelta: state.simulations.length - before.sims,
        routesDelta: state.examinerRoutes.length - before.routes,
        stopBtn: Boolean(document.querySelector('[data-action="stop-examiner-route"]')),
        startBtn: Boolean(document.querySelector('[data-action="start-examiner-route"]:not([disabled])'))
      };
    })()`);
    check('Examiner GPS recording starts independent of evaluation draft, evaluations and simulations', !info.missing && info.watchers === 1 && info.highAcc && info.timeout > 0 && /Buscando se/.test(info.status) && info.active && info.sessionExaminer === info.selected && info.draftUnchanged && info.evalsDelta === 0 && info.simsDelta === 0 && info.routesDelta === 0 && info.stopBtn && !info.startBtn, info);

    info = await evaluate(`(() => {
      const key = Object.keys(__gps.watchers)[0];
      if (!key) return { missing: true };
      const w = __gps.watchers[key];
      w.ok({ coords: { latitude: 28.16, longitude: -15.47, accuracy: 6 }, timestamp: 1700001000000 });
      w.ok({ coords: { latitude: 28.16005, longitude: -15.47005, accuracy: 6 }, timestamp: 1700001004000 });
      w.ok({ coords: { latitude: 28.1608, longitude: -15.4692, accuracy: 5 }, timestamp: 1700001008000 });
      const points = examinerRouteSession && examinerRouteSession.route ? examinerRouteSession.route.points.length : -1;
      const status = (document.querySelector('[data-examiner-route-status]') || {}).textContent || '';
      const panelText = (document.querySelector('[data-examiner-route-panel]') || {}).textContent || '';
      return { missing: false, points, status, panelText, draftNull: draft === null };
    })()`);
    check('Examiner GPS recording applies sparse sampling and updates the live panel', !info.missing && info.points === 2 && /Grabando ruta GPS del examinador/.test(info.status) && /2 puntos/.test(info.panelText) && info.draftNull, info);

    const savedRouteInfo = await evaluate(`(() => {
      const before = { evals: state.evaluations.length, sims: state.simulations.length, routes: state.examinerRoutes.length };
      const btn = document.querySelector('[data-action="stop-examiner-route"]');
      if (!btn) return { missing: true };
      btn.click();
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const rows = state.examinerRoutes.filter((r) => r.examinerId === ui.examinerView);
      const newest = rows.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.route.startedAt).localeCompare(String(a.route.startedAt)))[0] || null;
      const details = document.querySelector('[data-examiner-routes]');
      const groups = details ? Array.from(details.querySelectorAll('[data-examiner-route-date]')).map((el) => ({ date: el.dataset.examinerRouteDate, rows: el.querySelectorAll('.examiner-route-row').length, text: el.textContent.replace(/\\s+/g, ' ').trim() })) : [];
      const row = newest ? document.querySelector('[data-examiner-route-id="' + newest.id + '"]') : null;
      const google = row ? row.querySelector('a[data-route-google]') : null;
      const url = newest ? buildRouteGoogleUrl(newest.route) : '';
      return {
        missing: false,
        watchers: Object.keys(__gps.watchers).length,
        cleared: __gps.cleared.length,
        sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null,
        routesDelta: state.examinerRoutes.length - before.routes,
        evalsDelta: state.evaluations.length - before.evals,
        simsDelta: state.simulations.length - before.sims,
        savedRoutes: Array.isArray(saved.examinerRoutes) ? saved.examinerRoutes.length : -1,
        newestId: newest ? newest.id : '',
        newestOk: Boolean(newest && newest.date === todayISO() && newest.route && newest.route.points.length === 2 && newest.route.enabled === undefined && typeof newest.route.startedAt === 'number' && typeof newest.route.endedAt === 'number' && newest.examinerId === ui.examinerView),
        details: Boolean(details && details.tagName === 'DETAILS'),
        open: details ? details.open : null,
        summary: details && details.querySelector('summary') ? details.querySelector('summary').textContent.replace(/\\s+/g, ' ').trim() : '',
        groups,
        row: Boolean(row),
        google: google ? google.getAttribute('href') : '',
        url,
        target: google ? google.getAttribute('target') : '',
        rel: google ? (google.getAttribute('rel') || '') : '',
        hrefMatch: Boolean(google && google.getAttribute('href') === url),
        studio: Boolean(row && row.querySelector('a[data-route-gpxstudio]')),
        del: Boolean(row && row.querySelector('[data-action="delete-examiner-route"]')),
        startBack: Boolean(document.querySelector('[data-action="start-examiner-route"]:not([disabled])')),
        status: (document.querySelector('[data-examiner-route-status]') || {}).textContent || '',
        toast: (document.querySelector('#toast-root .toast') || {}).textContent || ''
      };
    })()`);
    const savedExaminerRouteId = savedRouteInfo.newestId || '';
    check('Examiner stop/save persists an independent sanitized route, stops GPS and restores start button', !savedRouteInfo.missing && savedRouteInfo.watchers === 0 && savedRouteInfo.cleared >= 1 && savedRouteInfo.sessionNull && savedRouteInfo.routesDelta === 1 && savedRouteInfo.evalsDelta === 0 && savedRouteInfo.simsDelta === 0 && savedRouteInfo.savedRoutes === savedRouteInfo.savedRoutes && savedRouteInfo.savedRoutes >= 1 && savedRouteInfo.newestOk && savedRouteInfo.startBack && savedRouteInfo.status.trim() === '' && /Ruta del examinador guardada/.test(savedRouteInfo.toast), savedRouteInfo);
    check('Examiner route history is collapsed and grouped by date with gpx.studio, Google and delete actions', savedRouteInfo.details && savedRouteInfo.open === false && /Historial de rutas/.test(savedRouteInfo.summary) && savedRouteInfo.groups.length >= 2 && savedRouteInfo.groups[0].date === todayRoute && savedRouteInfo.groups[0].rows >= 1 && savedRouteInfo.groups.some((g) => g.date === yesterdayRoute) && savedRouteInfo.row && savedRouteInfo.hrefMatch && savedRouteInfo.url.indexOf('https://www.google.com/maps/dir/?api=1') === 0 && savedRouteInfo.target === '_blank' && /noopener/.test(savedRouteInfo.rel) && savedRouteInfo.studio && savedRouteInfo.del, savedRouteInfo);

    await evaluate(`(() => {
      const newest = state.examinerRoutes.find((r) => r.id === ${JSON.stringify(savedExaminerRouteId)});
      if (!newest) return false;
      state.examinerRoutes.push({ id: 'exr-extra-today', examinerId: newest.examinerId, date: newest.date, route: cloneRoute(newest.route), createdAt: new Date().toISOString() });
      saveState();
      paintExaminerAnalytics();
      return true;
    })()`);
    info = await evaluate(`(() => {
      const details = document.querySelector('[data-examiner-routes]');
      const groups = details ? Array.from(details.querySelectorAll('[data-examiner-route-date]')).map((el) => ({ date: el.dataset.examinerRouteDate, rows: el.querySelectorAll('.examiner-route-row').length })) : [];
      return { open: details ? details.open : null, groups, todayRows: groups[0] ? groups[0].rows : 0, selectedRoutes: state.examinerRoutes.filter((r) => r.examinerId === ui.examinerView).length };
    })()`);
    check('Examiner history groups multiple routes on the same date under one date section', info.open === false && info.groups.length === 2 && info.groups[0].date === todayRoute && info.groups[0].rows === 2 && info.groups[1].date === yesterdayRoute && info.groups[1].rows === 1 && info.selectedRoutes === 3, info);

    const deleteExpr = "document.querySelector('[data-action=\"delete-examiner-route\"][data-id=\"exr-extra-today\"]').click();";
    await evaluate(deleteExpr);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete examiner route dialog');
    info = await evaluate(`({ title: (document.querySelector('#modal-root h2') || {}).textContent || '', message: (document.querySelector('#modal-root .modal-message') || {}).textContent || '' })`);
    check('Delete examiner route asks for confirmation in Spanish', info.title === 'Eliminar ruta GPS' && /Se eliminará esta ruta GPS/.test(info.message), info);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await sleep(250);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const details = document.querySelector('[data-examiner-routes]');
      return { exists: state.examinerRoutes.some((r) => r.id === 'exr-extra-today'), savedExists: (saved.examinerRoutes || []).some((r) => r.id === 'exr-extra-today'), count: state.examinerRoutes.length, savedCount: (saved.examinerRoutes || []).length, groups: details ? details.querySelectorAll('[data-examiner-route-date]').length : 0, todayRows: details && details.querySelector('[data-examiner-route-date]') ? details.querySelector('[data-examiner-route-date]').querySelectorAll('.examiner-route-row').length : 0, toast: (document.querySelector('#toast-root .toast') || {}).textContent || '' };
    })()`);
    check('Deleting an examiner route removes only that route and persists the change', !info.exists && !info.savedExists && info.count === 3 && info.savedCount === 3 && info.groups === 2 && info.todayRows === 1 && /Ruta eliminada/.test(info.toast), info);

    // 29) Examiner route export, normalization and import
    info = await evaluate(`(() => {
      window.__routesExported = null;
      const orig = downloadFile;
      downloadFile = function (filename, content) { window.__routesExported = { filename, content }; };
      const p = onExport();
      downloadFile = orig;
      return p.then(() => {
        const payload = JSON.parse(window.__routesExported.content);
        const list = Array.isArray(payload.examinerRoutes) ? payload.examinerRoutes : [];
        return { hasRoutes: Array.isArray(payload.examinerRoutes), count: list.length, stateCount: state.examinerRoutes.length, sample: list[0] ? { examinerId: list[0].examinerId, date: list[0].date, points: list[0].route && sanitizeRoute(list[0].route).points.length } : null };
      });
    })()`);
    check('Export backup payload includes examiner GPS routes', info.hasRoutes && info.count === info.stateCount && info.count === 3 && info.sample && info.sample.examinerId && info.sample.date && info.sample.points >= 2, info);

    info = await evaluate(`(() => {
      const base = { students: [{ id: 's1', name: 'Test', permit: 'B' }], evaluations: [], examiners: [{ id: 'x1', name: 'Ana' }, { id: 'x2', name: 'Luis' }] };
      const legacy = normalizeState(base);
      const dirty = normalizeState(Object.assign({}, base, { examinerRoutes: [
        { id: 'r1', examinerId: 'x1', date: '2026-01-02', createdAt: '2026-01-02T10:00:00.000Z', route: { startedAt: 1700000000000, endedAt: 1700000009000, points: [{ lat: 28.1234567, lng: -15.4367894, acc: 5.55, t: 1700000000000 }, { lat: 28.124, lng: -15.4355, t: 1700000004000 }, { lat: 999, lng: 0, t: 1 }, null ] } },
        { id: 'r2', examinerId: 'missing', date: '2026-01-02', route: { points: [{ lat: 28.1, lng: -15.4, t: 1 }] } },
        { id: 'r3', examinerId: 'x2', date: '2026-01-03', route: { points: [] } },
        { id: 'r1', examinerId: 'x2', date: '2026-01-04', route: { points: [{ lat: 28.2, lng: -15.5, t: 2 }] } },
        { id: 'r4', examinerId: 'x2', date: 'nope', route: { startedAt: 1700000000000, points: [{ lat: 28.3, lng: -15.6, t: 1700000000000 }] } }
      ] }));
      return {
        legacy: legacy.examinerRoutes,
        count: dirty.examinerRoutes.length,
        first: dirty.examinerRoutes[0],
        ids: dirty.examinerRoutes.map((r) => r.id),
        orphan: dirty.examinerRoutes.some((r) => r.examinerId === 'missing'),
        fallbackDate: dirty.examinerRoutes.length > 2 ? dirty.examinerRoutes[2].date : '',
        expectedFallback: localISO(new Date(1700000000000))
      };
    })()`);
    check('normalizeState keeps valid examiner routes, sanitizes points and drops orphan or empty routes', Array.isArray(info.legacy) && info.legacy.length === 0 && info.count === 3 && info.first && info.first.points === 2 && info.first.route.points.length === 2 && info.first.route.points[0].lat === 28.123457 && info.first.route.points[0].lng === -15.436789 && info.first.route.points[0].acc === 5.6 && info.first.route.startedAt === 1700000000000 && info.first.route.endedAt === 1700000009000 && JSON.stringify(info.ids) === JSON.stringify(['r1', 'r1-2', 'r4']) && !info.orphan && info.fallbackDate === info.expectedFallback, info);

    // Start a live session then import a backup with examiner routes; import must cancel recording and restore routes.
    info = await evaluate(`(() => {
      const btn = document.querySelector('[data-action="start-examiner-route"]');
      if (!btn) return { missing: true };
      btn.click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.17, longitude: -15.48, accuracy: 6 }, timestamp: 1700002000000 });
      return { missing: false, watchers: Object.keys(__gps.watchers).length, active: Boolean(typeof examinerRouteSession !== 'undefined' && examinerRouteSession) };
    })()`);
    check('Examiner recording active before backup import', !info.missing && info.watchers === 1 && info.active, info);
    const importRoutesCount = await evaluate('state.examinerRoutes.length');
    await evaluate(`(() => {
      const data = { app: 'evaluacion-practicas', version: APP_VERSION, settings: state.settings, students: state.students, evaluations: state.evaluations, places: state.places, examiners: state.examiners, simulations: state.simulations, examinerRoutes: state.examinerRoutes };
      window.__routesImportDone = false;
      onImportFile(new File([JSON.stringify(data)], 'rutas-copia.json', { type: 'application/json' })).then(() => { window.__routesImportDone = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'import routes confirm dialog');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('location.hash === "#/inicio" && window.__routesImportDone === true', 4000, 'import routes done');
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { count: state.examinerRoutes.length, savedCount: (saved.examinerRoutes || []).length, watchers: Object.keys(__gps.watchers).length, cleared: __gps.cleared.length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, live: typeof examinerRouteLive !== 'undefined' ? examinerRouteLive : null, valid: state.examinerRoutes.every((r) => r && r.route && r.route.points.length >= 2 && r.examinerId) };
    })()`);
    check('Import restores examiner routes, persists them and cancels active examiner GPS recording', info.count === importRoutesCount && info.count === 3 && info.savedCount === 3 && info.watchers === 0 && info.cleared >= 1 && info.sessionNull && info.valid, info);

    // 30) Examiner route cleanup on navigation, pagehide, examiner deletion, clear data and demo load
    await evaluate('ui.examinerView = state.examiners[0].id; navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("[data-action=\\"start-examiner-route\\"]"))', 4000, 'examiner route cleanup view');
    info = await evaluate(`(() => {
      const before = state.examinerRoutes.length;
      const btn = document.querySelector('[data-action="start-examiner-route"]');
      if (!btn) return { missing: true };
      btn.click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.18, longitude: -15.49, accuracy: 6 }, timestamp: 1700003000000 });
      window.__cleanupBefore = before;
      navigate('#/inicio');
      return { missing: false, watchers: Object.keys(__gps.watchers).length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, routes: state.examinerRoutes.length, before };
    })()`);
    await sleep(250);
    info = await evaluate(`({ watchers: Object.keys(__gps.watchers).length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, routesUnchanged: state.examinerRoutes.length === window.__cleanupBefore, hash: location.hash })`);
    const pill = await evaluate('Boolean(document.querySelector("#recording-pill"))');
    check('Navigating away keeps the examiner GPS recording and shows a reminder', info.hash === '#/inicio' && info.watchers === 1 && !info.sessionNull && pill, info);
    await evaluate('cancelExaminerRouteSession({ refresh: false })');

    await evaluate('ui.examinerView = state.examiners[0].id; navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("[data-action=\\"start-examiner-route\\"]"))', 4000, 'examiner route pagehide view');
    await evaluate(`(() => {
      const btn = document.querySelector('[data-action="start-examiner-route"]');
      if (!btn) return false;
      btn.click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.19, longitude: -15.5, accuracy: 6 }, timestamp: 1700004000000 });
      window.__pagehideBefore = state.examinerRoutes.length;
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      return true;
    })()`);
    info = await evaluate(`({ watchers: Object.keys(__gps.watchers).length, cleared: __gps.cleared.length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, added: state.examinerRoutes.length - window.__pagehideBefore })`);
    check('pagehide stops the examiner GPS watch and saves the recorded points', info.watchers === 0 && info.cleared >= 1 && info.sessionNull && info.added === 1, info);

    info = await evaluate(`(() => {
      const target = state.examiners[2];
      const keeper = state.examinerRoutes.find((r) => r.examinerId === state.examiners[1].id);
      state.examinerRoutes.push({ id: 'exr-marta-demo', examinerId: target.id, date: todayISO(), route: cloneRoute(keeper.route), createdAt: new Date().toISOString() });
      saveState();
      ui.examinerView = target.id;
      render();
      return { targetId: target.id, keeperId: keeper.id, targetRoutes: state.examinerRoutes.filter((r) => r.examinerId === target.id).length };
    })()`);
    await waitFor('Boolean(document.querySelector("[data-action=\\"start-examiner-route\\"]"))', 4000, 'delete examiner with route view');
    await evaluate(`document.querySelector('[data-action="start-examiner-route"]').click();`);
    await evaluate(`(() => {
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.2, longitude: -15.51, accuracy: 6 }, timestamp: 1700005000000 });
      return Object.keys(__gps.watchers).length;
    })()`);
    await evaluate("document.querySelector('[data-action=\"delete-examiner\"][data-id=" + JSON.stringify(info.targetId) + "]').click();");
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'delete examiner with routes dialog');
    info = await evaluate(`({ message: (document.querySelector('#modal-root .modal-message') || {}).textContent || '', title: (document.querySelector('#modal-root h2') || {}).textContent || '' })`);
    check('Delete examiner dialog mentions examiner GPS routes when present', info.title === 'Eliminar examinador' && /1 ruta GPS/.test(info.message), info);
    const deleteTargetId = await evaluate('state.examiners[2].id');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('state.examiners.length === 2', 4000, 'examiner with routes deleted');
    await sleep(200);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { martaRoutes: state.examinerRoutes.filter((r) => r.examinerId === ${JSON.stringify(deleteTargetId)}).length, martaSaved: (saved.examinerRoutes || []).filter((r) => r.examinerId === ${JSON.stringify(deleteTargetId)}).length, otherRoutes: state.examinerRoutes.filter((r) => r.examinerId !== ${JSON.stringify(deleteTargetId)}).length, watched: Object.keys(__gps.watchers).length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, cleared: __gps.cleared.length };
    })()`);
    check('Deleting an examiner cancels their active GPS session and removes their routes only', info.martaRoutes === 0 && info.martaSaved === 0 && info.otherRoutes === 4 && info.watched === 0 && info.sessionNull && info.cleared >= 1, info);

    await evaluate('ui.examinerView = state.examiners[0].id; render();');
    await waitFor('Boolean(document.querySelector("[data-action=\\"start-examiner-route\\"]"))', 3000, 'examiner view before clear');
    await evaluate(`(() => {
      document.querySelector('[data-action="start-examiner-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.21, longitude: -15.52, accuracy: 6 }, timestamp: 1700006000000 });
      window.__clearDone = false;
      onClearData().then(() => { window.__clearDone = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'clear data dialog');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('document.querySelector(".modal-head h2") && document.querySelector(".modal-head h2").textContent === "Confirma otra vez"', 3000, 'second clear confirm');
    await sleep(150);
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__clearDone === true && state.students.length === 0 && state.examiners.length === 0', 4000, 'clear data done');
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { routes: state.examinerRoutes.length, savedRoutes: (saved.examinerRoutes || []).length, watchers: Object.keys(__gps.watchers).length, cleared: __gps.cleared.length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, live: typeof examinerRouteLive !== 'undefined' ? examinerRouteLive : null };
    })()`);
    check('Clear all data removes examiner routes and cancels active examiner recording', info.routes === 0 && info.savedRoutes === 0 && info.watchers === 0 && info.cleared >= 1 && info.sessionNull, info);

    info = await evaluate(`(() => {
      state = demoState(); saveState();
      const demoRoutes = state.examinerRoutes.map((r) => ({ examinerId: r.examinerId, date: r.date, points: r.route.points.length, urlOk: buildRouteGoogleUrl(r.route).indexOf('https://www.google.com/maps/dir/?api=1') === 0 }));
      return { demoRoutes };
    })()`);
    check('Demo data includes valid examiner sample routes', info.demoRoutes.length >= 2 && info.demoRoutes.every((r) => r.examinerId && r.date && r.points >= 2 && r.urlOk), info);

    await evaluate('ui.examinerView = state.examiners[0].id; navigate("#/examinadores");');
    await waitFor('Boolean(document.querySelector("[data-action=\\"start-examiner-route\\"]"))', 3000, 'examiner view before demo reload');
    await evaluate(`(() => {
      document.querySelector('[data-action="start-examiner-route"]').click();
      const key = Object.keys(__gps.watchers)[0];
      if (key) __gps.watchers[key].ok({ coords: { latitude: 28.22, longitude: -15.53, accuracy: 6 }, timestamp: 1700007000000 });
      window.__demoDone = false;
      onLoadDemo().then(() => { window.__demoDone = true; });
      return true;
    })()`);
    await waitFor('document.querySelector("[data-action=\\"modal-confirm\\"]")', 3000, 'demo reload confirm dialog');
    await evaluate('document.querySelector("[data-action=\\"modal-confirm\\"]").click();');
    await waitFor('window.__demoDone === true && location.hash === "#/inicio" && state.examiners.length === 3', 4000, 'demo reload done');
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { routes: state.examinerRoutes.length, savedRoutes: (saved.examinerRoutes || []).length, watchers: Object.keys(__gps.watchers).length, cleared: __gps.cleared.length, sessionNull: typeof examinerRouteSession !== 'undefined' && examinerRouteSession === null, expectedDemo: demoState().examinerRoutes.length };
    })()`);
    check('Loading demo data cancels active examiner recording and replaces examiner routes with demo routes', info.routes >= 2 && info.routes === info.expectedDemo && info.savedRoutes === info.routes && info.watchers === 0 && info.cleared >= 1 && info.sessionNull, info);

    await evaluate(`(() => {
      try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: window.__origGeoExm }); } catch (err) {}
      try { delete navigator.clipboard; } catch (err) {}
      if (typeof cancelExaminerRouteSession === 'function') cancelExaminerRouteSession({ refresh: false });
      state = demoState(); saveState();
    })()`);

    // 31) Student email field: modal, save, edit, search, persistence and normalization
    await evaluate(`(() => {
      state = freshState(); draft = null; draftDirty = false; examDraft = null; examDirty = false; ui.studentSearch = '';
      saveState();
      navigate('#/alumnos');
    })()`);
    await waitFor('Boolean(document.querySelector("[data-action=\\"add-student\\"]"))', 4000, 'students view for email test');
    await evaluate('document.querySelector("[data-action=\\"add-student\\"]").click();');
    await waitFor('document.querySelector("#student-form")', 3000, 'student modal for email test');
    info = await evaluate(`(() => {
      const input = document.querySelector('#student-form input[name="email"]');
      const label = input ? input.closest('label') : null;
      return {
        exists: Boolean(input),
        type: input ? input.type : '',
        maxLength: input ? input.maxLength : 0,
        value: input ? input.value : null,
        label: label ? label.textContent.replace(/\\s+/g, ' ').trim() : '',
        formFields: Array.from(document.querySelectorAll('#student-form [name]')).map((el) => el.name)
      };
    })()`);
    check('Student modal has optional Email field with label and maxlength', info.exists && info.type === 'email' && info.maxLength === 120 && info.value === '' && /Email/.test(info.label) && info.formFields.includes('email'), info);

    await evaluate(`(() => {
      document.querySelector('#student-name').value = 'Elena Prueba';
      document.querySelector('#student-form [name="phone"]').value = '600 111 222';
      document.querySelector('#student-form [name="email"]').value = 'elena@example.com';
      document.querySelector('#student-form').requestSubmit();
    })()`);
    await waitFor('state.students.length === 1 && location.hash.indexOf("#/alumno/") === 0', 4000, 'student with email saved');
    await sleep(200);
    info = await evaluate(`(() => {
      const s = state.students[0];
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const link = document.querySelector('.profile-meta a.meta-link[href^="mailto:"]');
      const normalized = normalizeState({ students: [{ id: 'x1', name: 'Legacy', email: '  legacy@example.com  ' }, { id: 'x2', name: 'Sin correo' }] }).students;
      const longEmail = normalizeState({ students: [{ id: 'x3', name: 'Largo', email: '  ' + 'a'.repeat(150) + '@x.com  ' }] }).students[0].email;
      return {
        email: s.email,
        savedEmail: (saved.students[0] || {}).email,
        mailto: link ? link.getAttribute('href') : '',
        mailText: link ? link.textContent.trim() : '',
        legacyEmail: normalized[0].email,
        missingEmail: normalized[1].email,
        longLength: longEmail.length,
        longTrimmed: longEmail === longEmail.trim()
      };
    })()`);
    check('Creating a student stores trimmed email, shows mailto on profile and persists', info.email === 'elena@example.com' && info.savedEmail === 'elena@example.com' && info.mailto === 'mailto:elena@example.com' && info.mailText.includes('elena@example.com'), info);
    check('normalizeState trims legacy emails, defaults missing to empty and caps length at 120', info.legacyEmail === 'legacy@example.com' && info.missingEmail === '' && info.longLength === 120 && info.longTrimmed, info);

    await evaluate('document.querySelector("[data-action=\\"edit-student\\"]").click();');
    await waitFor('document.querySelector("#student-form")', 3000, 'edit student modal');
    info = await evaluate(`(() => {
      const input = document.querySelector('#student-form input[name="email"]');
      return { value: input ? input.value : null, name: (document.querySelector('#student-name') || {}).value };
    })()`);
    check('Edit student modal is prefilled with the saved email', info.value === 'elena@example.com' && info.name === 'Elena Prueba', info);
    await evaluate(`(() => {
      document.querySelector('#student-form [name="email"]').value = 'elena.nueva@example.com';
      document.querySelector('#student-form').requestSubmit();
    })()`);
    await waitFor('state.students[0].email === "elena.nueva@example.com" && !document.querySelector("#student-form")', 4000, 'student email edited');
    await sleep(200);
    info = await evaluate(`(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const link = document.querySelector('.profile-meta a.meta-link[href^="mailto:"]');
      return { email: state.students[0].email, savedEmail: (saved.students[0] || {}).email, href: link ? link.getAttribute('href') : '' };
    })()`);
    check('Editing student email updates state, profile and storage', info.email === 'elena.nueva@example.com' && info.savedEmail === 'elena.nueva@example.com' && info.href === 'mailto:elena.nueva@example.com', info);

    await evaluate('navigate("#/alumnos");');
    await waitFor('Boolean(document.querySelector("#student-search"))', 3000, 'students list for email search');
    info = await evaluate(`(() => {
      const input = document.querySelector('#student-search');
      const placeholder = input.getAttribute('placeholder') || '';
      input.value = 'elena.nueva@';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const byEmail = Array.from(document.querySelectorAll('.student-card h3')).map((el) => el.textContent.trim());
      const cardsByEmail = document.querySelectorAll('.student-card').length;
      input.value = 'noexiste@example.com';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const noResult = document.querySelectorAll('.student-card').length;
      const emptyText = (document.querySelector('#student-list .empty') || {}).textContent || '';
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const restored = document.querySelectorAll('.student-card').length;
      return { placeholder, byEmail, cardsByEmail, noResult, emptyText, restored };
    })()`);
    check('Student search matches email and shows placeholder mentioning email', /email/i.test(info.placeholder) && info.cardsByEmail === 1 && info.byEmail[0] === 'Elena Prueba', info);
    check('Student email search with no match shows empty state and clearing restores list', info.noResult === 0 && /Sin resultados/.test(info.emptyText) && info.restored === 1, info);

    await send('Page.reload');
    await sleep(900);
    await waitFor('typeof state !== "undefined" && state.students.length === 1', 8000, 'email persisted after reload');
    info = await evaluate(`(() => {
      const s = state.students[0];
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return { email: s.email, savedEmail: (saved.students[0] || {}).email, hash: location.hash, cards: document.querySelectorAll('.student-card').length };
    })()`);
    check('Student email persists across reload from localStorage', info.email === 'elena.nueva@example.com' && info.savedEmail === 'elena.nueva@example.com' && info.hash === '#/alumnos' && info.cards === 1, info);

    // 32) Evaluation km fields, class type select and normalization
    await evaluate(`(() => {
      state = demoState(); saveState(); draft = null; draftDirty = false; examDraft = null; examDirty = false; ui.studentSearch = '';
      navigate('#/evaluar/demo-lucia');
    })()`);
    await waitFor('Boolean(document.querySelector("#eval-form"))', 4000, 'eval form for km fields');
    info = await evaluate(`(() => {
      const fields = Array.from(document.querySelectorAll('#eval-form .meta-grid > label')).map((label) => {
        const input = label.querySelector('input, select');
        return {
          text: (label.querySelector('span') || {}).textContent.trim(),
          tag: input ? input.tagName.toLowerCase() : '',
          type: input ? input.type : '',
          field: input ? (input.dataset.evalField || '') : '',
          min: input ? input.getAttribute('min') : null,
          max: input ? input.getAttribute('max') : null,
          step: input ? input.getAttribute('step') : null,
          value: input ? input.value : ''
        };
      });
      const typeSelect = document.querySelector('[data-eval-field="type"]');
      const typeOptions = typeSelect ? Array.from(typeSelect.options).map((o) => ({ value: o.value, label: o.textContent.trim() })) : [];
      return {
        fields,
        typeOptions,
        typeKeys: Object.keys(TYPES),
        selectText: typeSelect ? typeSelect.textContent : '',
        demoTypes: Array.from(new Set(state.evaluations.map((e) => e.type))).sort()
      };
    })()`);
    const expectedMetaLabels = ['Fecha', 'km Inicio', 'km fin', 'Tipo de clase', 'Duración'];
    check('Eval form shows km Inicio and km fin immediately below Fecha', info.fields.length === 5 && JSON.stringify(info.fields.map((f) => f.text)) === JSON.stringify(expectedMetaLabels) && info.fields[0].field === 'date' && info.fields[1].field === 'kmInicio' && info.fields[2].field === 'kmFin' && info.fields[3].field === 'type' && info.fields[4].field === 'duration', info.fields);
    check('km inputs are numeric with min/max/step and empty by default', info.fields[1].type === 'number' && info.fields[2].type === 'number' && info.fields[1].value === '' && info.fields[2].value === '' && [info.fields[1], info.fields[2]].every((f) => f.min === '0' && f.max === '999999' && f.step === '0.1'), info.fields.slice(1, 3));
    check('Class type select only offers Circulación and Maniobras (no Examen simulado)', JSON.stringify(info.typeKeys) === JSON.stringify(['circulacion', 'maniobras']) && JSON.stringify(info.typeOptions) === JSON.stringify([{ value: 'circulacion', label: 'Circulación' }, { value: 'maniobras', label: 'Maniobras' }]) && !/examen/i.test(info.selectText) && info.demoTypes.every((t) => t === 'circulacion' || t === 'maniobras'), { typeOptions: info.typeOptions, typeKeys: info.typeKeys, demoTypes: info.demoTypes });

    await evaluate(`(() => {
      const setField = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); };
      setField('[data-eval-field="kmInicio"]', '1234.5');
      setField('[data-eval-field="kmFin"]', '1260.25');
      const typeSel = document.querySelector('[data-eval-field="type"]');
      typeSel.value = 'maniobras';
      typeSel.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-skill="doc"] [data-score="2"]').click();
      window.__evalCountBefore = state.evaluations.length;
      document.querySelector('#eval-form').requestSubmit();
    })()`);
    await waitFor('state.evaluations.length === window.__evalCountBefore + 1 && location.hash === "#/alumno/demo-lucia"', 5000, 'evaluation with km saved');
    await sleep(250);
    info = await evaluate(`(() => {
      const created = state.evaluations[state.evaluations.length - 1];
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const savedEval = saved.evaluations.find((e) => e.id === created.id) || {};
      window.__newEvalId = created.id;
      const item = Array.from(document.querySelectorAll('.history-item')).find((el) => el.querySelector('a[href="#/evaluacion/' + created.id + '/editar"]'));
      const kmText = item && item.querySelector('.history-km') ? item.querySelector('.history-km').textContent.replace(/\\s+/g, ' ').trim() : '';
      return {
        id: created.id,
        kmInicio: created.kmInicio,
        kmFin: created.kmFin,
        type: created.type,
        savedKmInicio: savedEval.kmInicio,
        savedKmFin: savedEval.kmFin,
        savedType: savedEval.type,
        kmText,
        hasItem: Boolean(item)
      };
    })()`);
    check('Saving evaluation persists kmInicio, kmFin and class type', Boolean(info.id) && info.kmInicio === 1234.5 && info.kmFin === 1260.25 && info.type === 'maniobras' && info.savedKmInicio === 1234.5 && info.savedKmFin === 1260.25 && info.savedType === 'maniobras', info);
    check('History item displays saved km range', info.hasItem && /km 1234\.5 → 1260\.25/.test(info.kmText), info.kmText);

    await evaluate('navigate("#/evaluacion/" + window.__newEvalId + "/editar");');
    await waitFor('Boolean(document.querySelector("#eval-form"))', 4000, 'edit form for km restore');
    info = await evaluate(`(() => ({
      kmInicio: document.querySelector('[data-eval-field="kmInicio"]').value,
      kmFin: document.querySelector('[data-eval-field="kmFin"]').value,
      type: document.querySelector('[data-eval-field="type"]').value,
      typeLabel: document.querySelector('[data-eval-field="type"]').selectedOptions[0] ? document.querySelector('[data-eval-field="type"]').selectedOptions[0].textContent.trim() : ''
    }))()`);
    check('Editing evaluation restores km fields and class type', info.kmInicio === '1234.5' && info.kmFin === '1260.25' && info.type === 'maniobras' && info.typeLabel === 'Maniobras', info);
    await evaluate(`(() => {
      const el = document.querySelector('[data-eval-field="kmFin"]');
      el.value = '1261.8';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#eval-form').requestSubmit();
    })()`);
    await waitFor('state.evaluations.some((e) => e.id === window.__newEvalId && e.kmFin === 1261.8) && location.hash === "#/alumno/demo-lucia"', 5000, 'evaluation km edited');
    await sleep(250);
    info = await evaluate(`(() => {
      const created = state.evaluations.find((e) => e.id === window.__newEvalId);
      const item = Array.from(document.querySelectorAll('.history-item')).find((el) => el.querySelector('a[href="#/evaluacion/' + window.__newEvalId + '/editar"]'));
      const kmText = item && item.querySelector('.history-km') ? item.querySelector('.history-km').textContent.replace(/\\s+/g, ' ').trim() : '';
      return { kmFin: created.kmFin, kmText };
    })()`);
    check('Editing km fin updates saved evaluation and history display', info.kmFin === 1261.8 && /km 1234\.5 → 1261\.8/.test(info.kmText), info);

    info = await evaluate(`(() => ({
      comma: sanitizeKmValue('12,5'),
      dot: sanitizeKmValue(' 42.25 '),
      zero: sanitizeKmValue(0),
      empty: sanitizeKmValue(''),
      nil: sanitizeKmValue(null),
      undef: sanitizeKmValue(undefined),
      neg: sanitizeKmValue(-1),
      nan: sanitizeKmValue('abc'),
      inf: sanitizeKmValue(Infinity),
      cap: sanitizeKmValue(12345678),
      round: sanitizeKmValue('1.239')
    }))()`);
    check('sanitizeKmValue normalizes comma decimals, blanks invalid values and caps at 999999', info.comma === 12.5 && info.dot === 42.25 && info.zero === 0 && info.empty === '' && info.nil === '' && info.undef === '' && info.neg === '' && info.nan === '' && info.inf === '' && info.cap === 999999 && info.round === 1.24, info);

    info = await evaluate(`(() => {
      const legacy = normalizeState({
        students: [{ id: 's1', name: 'Legacy Uno' }],
        evaluations: [
          { id: 'le1', studentId: 's1', date: '2025-02-01', type: 'examen', duration: 45, kmInicio: '55,5', kmFin: '-3', scores: { doc: 1 } },
          { id: 'le2', studentId: 's1', date: '2025-02-02', type: 'maniobras', duration: 45, scores: { doc: 2 } },
          { id: 'le3', studentId: 's1', date: '2025-02-03', type: 'circulacion', duration: 45, kmInicio: '0', kmFin: '9999999', scores: { doc: 2 } }
        ]
      });
      const evs = legacy.evaluations;
      const demoStudentsWithEmail = demoState().students.every((s) => typeof s.email === 'string' && s.email.indexOf('@') > 0);
      return {
        types: evs.map((e) => e.type),
        kmInicio: evs.map((e) => e.kmInicio),
        kmFin: evs.map((e) => e.kmFin),
        demoStudentsWithEmail
      };
    })()`);
    check('normalizeState maps legacy Examen type to circulacion and sanitizes km fields', JSON.stringify(info.types) === JSON.stringify(['circulacion', 'maniobras', 'circulacion']) && JSON.stringify(info.kmInicio) === JSON.stringify([55.5, '', 0]) && JSON.stringify(info.kmFin) === JSON.stringify(['', '', 999999]) && info.demoStudentsWithEmail, info);

    await evaluate('draft = null; draftDirty = false; navigate("#/alumno/demo-marcos");');
    await waitFor('document.querySelectorAll(".history-item").length >= 5', 4000, 'demo profile without km fields');
    info = await evaluate('({ items: document.querySelectorAll(".history-item").length, kmBlocks: document.querySelectorAll(".history-km").length })');
    check('Evaluations without km values hide the history km block', info.items >= 5 && info.kmBlocks === 0, info);

    // 33) Skill categories order and new Incorporaciones Aceleración category
    await evaluate('draft = null; draftDirty = false; examDraft = null; examDirty = false; navigate("#/evaluar/demo-sofia");');
    await waitFor('Boolean(document.querySelector("#eval-form"))', 4000, 'eval form for categories');
    info = await evaluate(`(() => {
      const groups = Array.from(document.querySelectorAll('#eval-form .skill-group')).map((g) => ({
        id: g.dataset.cat,
        name: (g.querySelector('.group-name') || {}).textContent.trim(),
        badge: (g.querySelector('.group-badge') || {}).textContent.replace(/\\s+/g, ' ').trim(),
        skillCount: g.querySelectorAll('[data-skill]').length
      }));
      const inca = document.querySelector('.skill-group[data-cat="inca_aceleracion"]');
      const incaSkills = inca ? Array.from(inca.querySelectorAll('[data-skill]')).map((el) => ({
        id: el.dataset.skill,
        name: (el.querySelector('.score-name > span') || {}).textContent.trim()
      })) : [];
      return {
        groups,
        incaSkills,
        openIndexes: Array.from(document.querySelectorAll('#eval-form .skill-group')).map((g, i) => (g.open ? i : -1)).filter((i) => i >= 0),
        categoriesCount: CATEGORIES.length,
        skillsCount: SKILLS.length
      };
    })()`);
    const expectedCategories = [
      ['preparacion', 'Preparación y Seguridad'],
      ['control', 'Control del vehículo'],
      ['mandos', 'Uso de los mandos del vehículo'],
      ['incorporacion', 'Incorporación a la circulación'],
      ['senales', 'Obediencia de Señales'],
      ['progresion', 'Progresión Normal'],
      ['intersecciones', 'Intersecciones'],
      ['glorietas', 'Glorietas'],
      ['acondicionamientos', 'Glorietas Partidas'],
      ['carriles', 'Cambios de Carril'],
      ['laterales', 'Desplazamientos Laterales'],
      ['sentido', 'Cambios de Sentido'],
      ['inca_aceleracion', 'Incorporaciones Aceleración'],
      ['adelantamientos', 'Adelantamientos'],
      ['peatones', 'Paso de Peatones'],
      ['ciclistas', 'Ciclistas y Peatones'],
      ['est_linea', 'Estacionamiento en Línea'],
      ['est_bateria', 'Estacionamiento en Batería'],
      ['est_oblicuo', 'Estacionamiento en Oblicuo']
    ];
    check('Skill categories render in the exact requested order with names', info.groups.length === 19 && JSON.stringify(info.groups.map((g) => [g.id, g.name])) === JSON.stringify(expectedCategories) && info.categoriesCount === 19, info.groups.map((g) => g.id + ':' + g.name));
    check('Category badges match skill counts and only first category starts open', info.groups.every((g) => g.skillCount > 0 && g.badge === '0/' + g.skillCount) && JSON.stringify(info.openIndexes) === JSON.stringify([0]), info.groups.map((g) => g.badge));
    check('Incorporaciones Aceleración contains Observación, Señalización, Velocidad and Ejecución', JSON.stringify(info.incaSkills) === JSON.stringify([
      { id: 'inca_observacion', name: 'Observación' },
      { id: 'inca_senalizacion', name: 'Señalización' },
      { id: 'inca_velocidad', name: 'Velocidad' },
      { id: 'inca_ejecucion', name: 'Ejecución' }
    ]), info.incaSkills);

    info = await evaluate(`(() => {
      const group = document.querySelector('.skill-group[data-cat="inca_aceleracion"]');
      const ids = ['inca_observacion', 'inca_senalizacion', 'inca_velocidad', 'inca_ejecucion'];
      group.querySelector('[data-cat-action="all-good"]').click();
      const afterAll = {
        badge: group.querySelector('.group-badge').textContent.trim(),
        values: ids.map((id) => draft.scores[id]),
        dirty: draftDirty
      };
      group.querySelector('[data-cat-action="clear"]').click();
      const afterClear = {
        badge: group.querySelector('.group-badge').textContent.trim(),
        cleared: ids.every((id) => draft.scores[id] === undefined)
      };
      return { afterAll, afterClear };
    })()`);
    check('New category tools mark all four skills Bien and clear them', info.afterAll.badge === '4/4' && JSON.stringify(info.afterAll.values) === JSON.stringify([2, 2, 2, 2]) && info.afterAll.dirty && info.afterClear.badge === '0/4' && info.afterClear.cleared, info);
    await evaluate('draft = null; draftDirty = false;');

    // 34) Exam simulation fault categories updates
    await evaluate('state = demoState(); saveState(); examDraft = null; examDirty = false; navigate("#/simulacion/nueva/demo-lucia");');
    await waitFor('Boolean(document.querySelector("#exam-form"))', 4000, 'exam form for updated faults');
    info = await evaluate(`(() => {
      const ids = ['2.5', '2.6', '4.2', '4.6', '11.5.1', '11.5.2', '11.5.4', '11.5.5', '14.2'];
      const rows = {};
      const map = {};
      ids.forEach((id) => {
        const row = document.querySelector('#exam-form [data-exam-fault="' + id + '"]');
        rows[id] = row ? {
          name: (row.querySelector('.exam-name') || {}).textContent.trim(),
          labels: Array.from(row.querySelectorAll('.exam-mark-label')).map((el) => el.textContent.trim())
        } : null;
        const f = EXAM_MAP.get(id);
        map[id] = f ? { name: f.name, sev: f.sev.slice() } : null;
      });
      const formText = (document.querySelector('#exam-form') || {}).textContent || '';
      const catText = JSON.stringify(EXAM_CATEGORIES);
      return {
        rows,
        map,
        forbiddenInForm: /Tacógrafo|Marcas blancas|Otras marcas e inscripciones blancas|Marcas de otros colores/.test(formText),
        forbiddenInData: /Tacógrafo|Marcas blancas|Otras marcas e inscripciones blancas|Marcas de otros colores/.test(catText)
      };
    })()`);
    check('Instalación del Vehículo removes Tacógrafo and keeps Otros sistemas de seguridad at 2.6', info.rows['2.5'] === null && info.map['2.5'] === null && info.rows['2.6'] && info.rows['2.6'].name === 'Otros sistemas de seguridad' && JSON.stringify(info.rows['2.6'].labels) === JSON.stringify(['Leve']) && JSON.stringify(info.map['2.6']) === JSON.stringify({ name: 'Otros sistemas de seguridad', sev: ['leve'] }), info.rows['2.5']);
    check('Progresión Normal 4.2 and 4.6 only allow Leve and Deficiente', info.rows['4.2'] && info.rows['4.2'].name === 'Separación Frontal' && JSON.stringify(info.rows['4.2'].labels) === JSON.stringify(['Leve', 'Deficiente']) && JSON.stringify(info.rows['4.6']) === JSON.stringify({ name: 'Observación y valoración del entorno', labels: ['Leve', 'Deficiente'] }) && JSON.stringify(info.map['4.2']) === JSON.stringify({ name: 'Separación Frontal', sev: ['leve', 'deficiente'] }) && JSON.stringify(info.map['4.6']) === JSON.stringify({ name: 'Observación y valoración del entorno', sev: ['leve', 'deficiente'] }), { r42: info.rows['4.2'], r46: info.rows['4.6'] });
    check('Obediencia de Señales 11.5.1/11.5.2/11.5.5 names updated and 11.5.4 is Deficiente/Eliminatoria', info.rows['11.5.1'] && info.rows['11.5.1'].name === 'Marcas longitudinales' && info.rows['11.5.2'] && info.rows['11.5.2'].name === 'Marcas transversales' && info.rows['11.5.4'] && info.rows['11.5.4'].name === 'Flechas y cebreados' && JSON.stringify(info.rows['11.5.4'].labels) === JSON.stringify(['Deficiente', 'Eliminatoria']) && info.rows['11.5.5'] && info.rows['11.5.5'].name === 'Otras marcas' && JSON.stringify(info.map['11.5.4']) === JSON.stringify({ name: 'Flechas y cebreados', sev: ['deficiente', 'eliminatoria'] }), { r1151: info.rows['11.5.1'], r1152: info.rows['11.5.2'], r1154: info.rows['11.5.4'], r1155: info.rows['11.5.5'] });
    check('Señales Acústicas 14.2 allows Leve and Eliminatoria (no Deficiente)', info.rows['14.2'] && info.rows['14.2'].name === 'Señales Acústicas' && JSON.stringify(info.rows['14.2'].labels) === JSON.stringify(['Leve', 'Eliminatoria']) && JSON.stringify(info.map['14.2']) === JSON.stringify({ name: 'Señales Acústicas', sev: ['leve', 'eliminatoria'] }), info.rows['14.2']);
    check('Exam form and data contain no removed legacy fault names', !info.forbiddenInForm && !info.forbiddenInData, { forbiddenInForm: info.forbiddenInForm, forbiddenInData: info.forbiddenInData });

    info = await evaluate(`(async () => {
      const btn142 = document.querySelector('[data-exam-fault="14.2"] [data-exam-mark="eliminatoria"] [data-exam-step="1"]');
      const btn114Def = document.querySelector('[data-exam-fault="11.5.4"] [data-exam-mark="deficiente"] [data-exam-step="1"]');
      const btn114Elim = document.querySelector('[data-exam-fault="11.5.4"] [data-exam-mark="eliminatoria"] [data-exam-step="1"]');
      const resultBefore = (document.querySelector('[data-exam-result]') || {}).textContent.trim();
      if (btn142) btn142.click();
      const after142 = {
        count: examDraft.faults['14.2'] ? examDraft.faults['14.2'].eliminatoria : null,
        preview: (document.querySelector('[data-exam-result]') || {}).textContent.trim()
      };
      const clear = document.querySelector('[data-action="clear-exam"]');
      if (clear) clear.click();
      const confirmClear = document.querySelector('[data-action="modal-confirm"]');
      if (confirmClear) confirmClear.click();
      await new Promise((done) => setTimeout(done, 300));
      const afterClear = { faults: Object.keys(examDraft.faults).length, preview: (document.querySelector('[data-exam-result]') || {}).textContent.trim() };
      if (btn114Def) btn114Def.click();
      const afterDef = { count: examDraft.faults['11.5.4'] ? examDraft.faults['11.5.4'].deficiente : null, preview: (document.querySelector('[data-exam-result]') || {}).textContent.trim() };
      if (btn114Elim) btn114Elim.click();
      const afterElim = { count: examDraft.faults['11.5.4'] ? examDraft.faults['11.5.4'].eliminatoria : null, preview: (document.querySelector('[data-exam-result]') || {}).textContent.trim() };
      return { resultBefore, after142, afterClear, afterDef, afterElim, buttons: [Boolean(btn142), Boolean(btn114Def), Boolean(btn114Elim)], deficientMark142: Boolean(document.querySelector('[data-exam-fault="14.2"] [data-exam-mark="deficiente"]')) };
    })()`);
    check('New fault severities drive exam preview: 14.2 and 11.5.4 eliminatorias mark NO APTO', info.buttons.every(Boolean) && !info.deficientMark142 && info.resultBefore === 'APTO' && info.after142.count === 1 && info.after142.preview === 'NO APTO' && info.afterClear.faults === 0 && info.afterClear.preview === 'APTO' && info.afterDef.count === 1 && info.afterDef.preview === 'APTO' && info.afterElim.count === 1 && info.afterElim.preview === 'NO APTO', info);

    await evaluate(`(() => {
      examDraft = null; examDirty = false; draft = null; draftDirty = false; ui.studentSearch = '';
      state = demoState(); saveState(); navigate('#/inicio');
    })()`);
    await sleep(200);

    // Regresiones de la revisión 2.2
    info = await evaluate(`(() => {
      const points = [];
      for (let i = 0; i < 2000; i += 1) points.push({ lat: Number((28.1 + i * 0.00012).toFixed(6)), lng: -15.4, acc: 6.5, t: 1700000000000 + i * 6000 });
      state = demoState();
      const base = state.evaluations[0];
      for (let i = 0; i < 100; i += 1) state.evaluations.push(Object.assign({}, base, { id: 'big-' + i, route: { points, startedAt: points[0].t, endedAt: points[1999].t } }));
      const saved = saveState();
      const back = loadState().evaluations.find((e) => e.id === 'big-99');
      const size = serializeData(state).length;
      state = demoState(); saveState();
      return { saved, size, same: JSON.stringify(back.route.points) === JSON.stringify(points) };
    })()`);
    check('100 classes with 2000-point routes fit in storage and round-trip exactly', info.saved && info.same && info.size < 4000000, info);

    info = await evaluate(`(async () => {
      let file = '';
      window.AndroidStore = { load: () => file, save: (json) => { file = json; return true; } };
      state = demoState();
      const migratedFrom = Boolean(localStorage.getItem(STORAGE_KEY));
      const saved = saveState();
      const out = { migratedFrom, saved, inFile: file.length > 100, localGone: !localStorage.getItem(STORAGE_KEY), reload: loadState().students.length };
      window.AndroidStore.save = () => false;
      out.failed = saveState();
      delete window.AndroidStore;
      saveState();
      return out;
    })()`);
    check('Android native store saves to file, drops the old browser copy and reports failures', info.saved && info.inFile && info.localGone && info.reload === 5 && info.failed === false, info);
    events.splice(0, events.length, ...events.filter((e) => !(e.method === 'Runtime.consoleAPICalled' && /No se pudo guardar/.test(String(e.params.args[0] && e.params.args[0].value)))));

    // Regresión 2.4: con una ruta revisada, al reabrir la app no se cargaban los datos
    await evaluate(`(() => {
      state = demoState();
      const t = Date.now() - 600000;
      state.examinerRoutes = [{ id: 'reviewed', examinerId: state.examiners[0].id, date: todayISO(), route: { points: [{ lat: 40, lng: -3, acc: 5, t }, { lat: 40.001, lng: -3, acc: 5, t: t + 60000 }], startedAt: t, endedAt: t + 60000 }, points: 2, createdAt: new Date().toISOString(), studentName: '', destination: '', startT: t, cutT: t + 60000, reviewedAt: new Date().toISOString() }];
      saveState();
    })()`);
    await send('Page.reload');
    await sleep(1500);
    info = await evaluate(`({ students: state.students.length, routes: state.examinerRoutes.length, cutT: state.examinerRoutes[0] && state.examinerRoutes[0].cutT, warning: startupWarning })`);
    check('A reviewed exam route survives closing and reopening the app', info.students === 5 && info.routes === 1 && info.cutT > 0 && !info.warning, info);

    await evaluate(`(() => { draft = null; draftDirty = false; examDraft = null; examDirty = false; state = demoState(); saveState(); navigate('#/evaluar/demo-lucia'); })()`);
    await waitFor('document.querySelector("#eval-form")', 4000, 'draft form');
    await evaluate(`document.querySelector('[data-skill] [data-score="2"]').click();`);
    info = await evaluate(`(() => {
      const stored = localStorage.getItem('rumbo.v1.borrador') || '';
      draft = null; draftDirty = false;
      const hash = restoreDrafts();
      const out = { stored: stored.length > 0, hash, scores: draft ? Object.keys(draft.scores).length : 0, dirty: draftDirty };
      resetDrafts();
      out.cleared = !localStorage.getItem('rumbo.v1.borrador');
      return out;
    })()`);
    check('Unsaved evaluation draft is copied to storage and can be restored', info.stored && info.hash === '#/evaluar/demo-lucia' && info.scores === 1 && info.dirty && info.cleared, info);

    info = await evaluate(`(() => {
      const e = state.evaluations[0];
      e.route = { points: [{ lat: 40, lng: -3, acc: 5, t: 1700000000000 }, { lat: 40.001, lng: -3, acc: 5, t: 1700000060000 }] };
      draft = null; ensureDraft(e.studentId, e.id); persistDrafts();
      const out = { untouched: !localStorage.getItem('rumbo.v1.borrador') };
      /* Borrador falso dejado por la 2.2: se descarta y no tapa la simulación a medias. */
      localStorage.setItem('rumbo.v1.borrador', serializeData({ draft, examDraft: { studentId: e.studentId, date: todayISO(), notes: '', faults: {} } }));
      draft = null;
      out.hash = restoreDrafts();
      out.noDraft = draft === null;
      resetDrafts();
      return out;
    })()`);
    check('Untouched class with a route is not treated as an unsaved draft', info.untouched && info.noDraft && info.hash.indexOf('#/simulacion/nueva/') === 0, info);

    info = await evaluate(`(() => {
      state = demoState();
      const s = state.students[0];
      Object.assign(s, { dni: '12345678Z', examDate: todayISO() });
      const ids = () => simulationsFor(s.id).map((x) => x.id);
      state.simulations = state.simulations.filter((x) => x.studentId !== s.id);
      const add = (n, faults) => state.simulations.push({ id: 'rd' + n, studentId: s.id, date: isoDaysAgo(10 - n), faults, createdAt: String(n) });
      add(1, {}); add(2, {});
      const few = examReadiness(s.id).level;
      add(3, {});
      const green = examReadiness(s.id).level;
      add(4, { '15.3': { eliminatoria: 1 } });
      const red = examReadiness(s.id);
      add(5, {});
      const amber = examReadiness(s.id).level;
      const kept = normalizeState(JSON.parse(serializeData(state))).students[0];
      saveState(); navigate('#/alumno/' + s.id); render();
      const panel = document.querySelector('#readiness-panel');
      const clone = document.querySelector('#view').cloneNode(true);
      clone.querySelectorAll(REPORT_HIDDEN).forEach((n) => n.remove());
      ui.studentSearch = '12345678z';
      const found = filteredStudents().length;
      ui.studentSearch = '';
      return { few, green, red: red.level, fault: red.faults[0] && red.faults[0].fault.id, amber, dni: kept.dni, exam: kept.examDate === todayISO(),
        panel: Boolean(panel), private: !/12345678Z|Listo para|Casi listo/.test(clone.textContent), found, home: upcomingExamsHtml().includes('Examen hoy') };
    })()`);
    check('DNI, exam date and exam readiness work and stay out of the student report', info.few === 'gray' && info.green === 'green' && info.red === 'red' && info.fault === '15.3' && info.amber === 'amber' && info.dni === '12345678Z' && info.exam && info.panel && info.private && info.found === 1 && info.home, info);

    info = await evaluate(`(() => {
      const written = [];
      let lastAt = 0;
      window.AndroidAutoBackup = { status: () => JSON.stringify({ folder: 'Copias', lastAt }), write: (name, json) => { written.push([name, json.includes('"students"')]); lastAt = Date.now(); return true; } };
      window.AndroidLock = { isAvailable: () => true, isEnabled: () => false, setEnabled: () => {} };
      state = demoState();
      const first = runAutoBackup(false);
      const again = runAutoBackup(false);
      state.students = [];
      const empty = runAutoBackup(true);
      state = demoState();
      const html = securitySettingsHtml();
      delete window.AndroidAutoBackup; delete window.AndroidLock;
      return { first, again, empty, written, html: html.includes('Copia automática') && html.includes('Activar bloqueo'), web: securitySettingsHtml() === '' };
    })()`);
    check('Automatic backup runs only when due and never with empty data; lock setting appears only on Android', info.first && !info.again && !info.empty && info.written.length === 1 && /^evaluacion-practicas-auto-\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(info.written[0][0]) && info.written[0][1] && info.html && info.web, info);

    info = await evaluate(`(async () => {
      state = demoState();
      state.students[0].notes = 'NOTA-PRIVADA';
      state.students[0].phone = '612345678';
      saveState();
      navigate('#/alumno/' + state.students[0].id);
      await new Promise((done) => setTimeout(done, 300));
      let svg = '';
      const original = window.loadReportImage;
      window.loadReportImage = (markup) => { svg = markup; return original(markup); };
      await generateProfilePng();
      window.loadReportImage = original;
      const body = svg.slice(svg.indexOf(']]></style>'));
      return { length: body.length, leaks: ['NOTA-PRIVADA', '612 345 678', 'tel:', 'Eliminar alumno', '<button'].filter((x) => body.indexOf(x) !== -1) };
    })()`);
    check('Student report PNG has no private notes, contact data or buttons', info.length > 500 && info.leaks.length === 0, info);
    await evaluate(`(() => { state = demoState(); saveState(); navigate('#/inicio'); })()`);
    await sleep(200);

    // Revisión de rutas de examen
    {
      await evaluate(`(() => {
        state = demoState(); state.examinerRoutes = []; saveState();
        ui.examinerView = state.examiners[0].id; navigate('#/examinadores');
        return true;
      })()`);
      await waitFor('document.querySelector("#next-exam-student")', 4000, 'examiner view');
      let info = await evaluate(`(() => {
        const field = document.querySelector('#next-exam-student');
        field.value = 'Alumno Uno'; field.dispatchEvent(new Event('input', { bubbles: true }));
        const t0 = new Date('2026-05-04T09:00:00').getTime();
        examinerRouteSession = { examinerId: ui.examinerView, studentName: nextExamStudent, route: { points: [], startedAt: t0, endedAt: null } };
        for (let i = 0; i <= 150; i++) examinerRouteSession.route.points.push({ lat: 40.4 + Math.sin(i / 25) * 0.008 + i * 0.00005, lng: -3.7 + i * 0.00015, acc: 5, t: t0 + i * 10000 });
        nextExaminerExam();
        const row = state.examinerRoutes[0];
        return { rows: state.examinerRoutes.length, student: row && row.studentName, recording: Boolean(examinerRouteSession), empty: examinerRouteSession.route.points.length, next: examinerRouteSession.studentName, pending: Boolean(document.querySelector('#pending-routes')) };
      })()`);
      check('Siguiente examen saves the route and keeps recording', info.rows === 1 && info.student === 'Alumno Uno' && info.recording && info.empty === 0 && info.next === '' && info.pending, info);
      await evaluate('cancelExaminerRouteSession({ refresh: false }); document.querySelector(\'#pending-routes [data-action="adjust-route"]\').click();');
      await waitFor('document.querySelector("#review-map-wrap svg")', 4000, 'route review');
      info = await evaluate(`(() => {
        const row = state.examinerRoutes[0];
        const before = routeReview.cutT - routeReview.startT;
        const estimated = routeReview.estimated;
        document.querySelector('[data-review-nudge="15"]').click();
        const moved = routeReview.cutT - routeReview.startT;
        const points = row.route.points.length;
        document.querySelector('#review-destination').value = 'Estación';
        document.querySelector('[data-review-save="close"]').click();
        const saved = normalizeState(JSON.parse(serializeData(backupPayload()))).examinerRoutes[0];
        return { before, estimated, moved, points, after: saved.route.points.length, destination: saved.destination, cut: saved.cutT - saved.route.startedAt, reviewed: Boolean(saved.reviewedAt), pending: pendingExamRoutes().length };
      })()`);
      check('Route review estimates minute 10, saves the correction and keeps the original points', info.estimated && info.before === 600000 && info.moved === 620000 && info.after === info.points && info.destination === 'Estación' && info.cut === 620000 && info.reviewed && info.pending === 0, info);
      info = await evaluate(`(async () => {
        state.examinerRoutes[0].studentName = 'Alumno Uno';
        const text = JSON.stringify(examRoutesPayload());
        const data = JSON.parse(text);
        let rejected = false;
        try { await restoreBackupText(text); } catch (err) { rejected = true; }
        return { routes: data.routes.length, points: data.routes[0].points.length, destination: data.routes[0].destination, names: text.includes('Alumno Uno') || text.includes(state.examiners[0].name), rejected, button: Boolean(document.querySelector('[data-action="export-exam-routes"]')) };
      })()`);
      check('Route export has reviewed routes without names and cannot replace app data', info.routes === 1 && info.points === 151 && info.destination === 'Estación' && !info.names && info.rejected && info.button, info);
      await sleep(300);
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
      await evaluate('document.querySelector("#toast-root").innerHTML = ""; openRouteReview(state.examinerRoutes[0].id);');
      await sleep(800);
      let shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('/tmp/review.png', Buffer.from(shot.data, 'base64'));
      await evaluate('closeModal(false)');
      await sleep(300);
      await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 2, mobile: true });
      await evaluate('startExaminerRoute(state.examiners[0].id); navigate("#/inicio");');
      await sleep(500);
      shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('/tmp/pill.png', Buffer.from(shot.data, 'base64'));
      await evaluate('cancelExaminerRouteSession({ refresh: false })');
      await send('Emulation.clearDeviceMetricsOverride');
    }


    {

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

    }

    // Console errors check
    const thrown = events.filter((e) => e.method === 'Runtime.exceptionThrown');
    check('No uncaught page exceptions during test', thrown.length === 0, thrown.map((e) => e.params.exceptionDetails.text + ' ' + (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || '')));
    const consoleErrors = events.filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error');
    check('No console errors during test', consoleErrors.length === 0, consoleErrors.map((e) => e.params.args.map((a) => a.value || a.description).join(' ')));

    const failed = results.filter((r) => !r.pass);
    console.log('\nSUMMARY:', results.length - failed.length + '/' + results.length, 'passed');
    if (failed.length) {
      console.log('FAILED:', failed.map((f) => f.name + ' :: ' + JSON.stringify(f.extra)).join('\n'));
      process.exitCode = 1;
    }
  } finally {
    try { ws.close(); } catch (e) {}
    try { edge.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch((err) => {
  console.error('TEST HARNESS ERROR:', err);
  process.exit(2);
});
