/* -------------------------- Examinadores ------------------------ */

const EXAM_SEV_WEIGHT = { leve: 1, deficiente: 2, eliminatoria: 3 };

function realExamSimulations() {
  return state.simulations.filter((sim) => sim.isRealExam && examinerById(sim.examinerId));
}

function simulationsForExaminer(examinerId) {
  return state.simulations.filter((sim) => sim.isRealExam && sim.examinerId === examinerId);
}

function fmtAvg(value) {
  return value == null ? '—' : value.toLocaleString('es-ES', { maximumFractionDigits: 1 });
}

function examAggregate(sims) {
  const totals = { leve: 0, deficiente: 0, eliminatoria: 0 };
  const faultMap = new Map();
  const catMap = new Map();
  let apto = 0;
  sims.forEach((sim) => {
    if (sim.result === 'apto') apto += 1;
    Object.keys(sim.faults || {}).forEach((fid) => {
      const fault = EXAM_MAP.get(fid);
      if (!fault) return;
      const row = sim.faults[fid] || {};
      let entry = faultMap.get(fid);
      if (!entry) {
        entry = { fault, counts: { leve: 0, deficiente: 0, eliminatoria: 0 }, marks: 0, weight: 0 };
        faultMap.set(fid, entry);
      }
      let catEntry = catMap.get(fault.cat);
      if (!catEntry) {
        catEntry = { cat: fault.cat, name: fault.catName, marks: 0, weight: 0 };
        catMap.set(fault.cat, catEntry);
      }
      EXAM_SEVERITIES.forEach((sev) => {
        const n = Math.max(0, Math.floor(Number(row[sev.id]) || 0));
        if (!n) return;
        entry.counts[sev.id] += n;
        entry.marks += n;
        entry.weight += n * EXAM_SEV_WEIGHT[sev.id];
        catEntry.marks += n;
        catEntry.weight += n * EXAM_SEV_WEIGHT[sev.id];
        totals[sev.id] += n;
      });
    });
  });
  const totalMarks = totals.leve + totals.deficiente + totals.eliminatoria;
  const faults = Array.from(faultMap.values()).sort((a, b) =>
    b.weight - a.weight || b.marks - a.marks || a.fault.id.localeCompare(b.fault.id, 'es', { numeric: true })
  );
  const cats = Array.from(catMap.values()).sort((a, b) => b.weight - a.weight || b.marks - a.marks);
  return {
    sims,
    exams: sims.length,
    apto,
    aptoPct: sims.length ? (apto / sims.length) * 100 : null,
    totals,
    totalMarks,
    faults,
    cats,
    avgMarks: sims.length ? totalMarks / sims.length : null,
    topFault: faults[0] || null,
    topCat: cats[0] || null
  };
}

function examinerStrictness(agg, globalAgg) {
  if (!agg.exams || !globalAgg || !globalAgg.avgMarks) return null;
  const ratio = agg.avgMarks / globalAgg.avgMarks;
  if (ratio >= 1.25) return { label: 'Exigente', tone: 'red', text: 'Marca más faltas por examen que la media del conjunto.' };
  if (ratio <= 0.75) return { label: 'Benevolente', tone: 'green', text: 'Marca menos faltas por examen que la media del conjunto.' };
  return { label: 'Equilibrado', tone: 'blue', text: 'Su volumen de faltas por examen está en la media del conjunto.' };
}

function examinerTendency(agg) {
  if (!agg.exams) return 'Todavía no hay exámenes reales asignados a este examinador.';
  const parts = [];
  if (agg.topCat) parts.push('Se fija sobre todo en «' + agg.topCat.name + '».');
  if (agg.topFault) parts.push('La falta que más penaliza es ' + agg.topFault.fault.id + ' ' + agg.topFault.fault.name + '.');
  const dominant = EXAM_SEVERITIES.map((sev) => ({ sev, count: agg.totals[sev.id] })).sort((a, b) => b.count - a.count)[0];
  if (dominant && dominant.count) parts.push('Predominan las faltas ' + dominant.sev.plural + ' (' + dominant.count + ').');
  if (agg.aptoPct > 50) parts.push('Más de la mitad de sus exámenes terminan en APTO.');
  else if (agg.aptoPct === 50) parts.push('La mitad de sus exámenes terminan en APTO.');
  else parts.push('La mayoría de sus exámenes terminan en NO APTO.');
  return parts.join(' ');
}

function examSeverityMixHtml(agg) {
  if (!agg.totalMarks) return '<p class="hint" style="margin-top:0">Sin faltas registradas.</p>';
  return (
    '<div class="sev-mix">' +
    EXAM_SEVERITIES.map((sev) => {
      const pct = (agg.totals[sev.id] / agg.totalMarks) * 100;
      return '<span class="sev-' + sev.id + '" style="width:' + pct.toFixed(1) + '%" title="' + esc(sev.label + ': ' + agg.totals[sev.id]) + '"></span>';
    }).join('') +
    '</div>' +
    '<div class="sev-legend">' +
    EXAM_SEVERITIES.map((sev) => {
      const pct = Math.round((agg.totals[sev.id] / agg.totalMarks) * 100);
      return '<span class="sev-legend-item"><i class="sev-dot ' + sev.id + '"></i>' + esc(sev.label) + ' <b>' + agg.totals[sev.id] + '</b> · ' + pct + '%</span>';
    }).join('') +
    '</div>'
  );
}

function examFaultRankHtml(agg, limit) {
  const rows = agg.faults.slice(0, limit || 5);
  if (!rows.length) return '<p class="hint" style="margin-top:0">Sin faltas registradas en los exámenes reales.</p>';
  const max = rows[0].weight || 1;
  return (
    '<div class="fault-rank">' +
    rows.map((row, index) => {
      const pct = Math.max(6, (row.weight / max) * 100);
      return (
        '<div class="fault-rank-row">' +
        '<span class="fault-rank-num">' + (index + 1) + '</span>' +
        '<div class="fault-rank-main"><strong>' + esc(row.fault.id + ' ' + row.fault.name) + '</strong>' +
        '<span>' + esc(row.fault.catName) + ' · ' + plural(row.marks, 'marca', 'marcas') + '</span></div>' +
        '<div class="fault-rank-bar"><span style="width:' + pct.toFixed(1) + '%"></span></div>' +
        '<span class="fault-rank-chips">' +
        EXAM_SEVERITIES.filter((sev) => row.counts[sev.id] > 0).map((sev) =>
          '<span class="exam-total ' + sev.id + ' has" title="' + esc(sev.label) + '">' + row.counts[sev.id] + '</span>'
        ).join('') +
        '</span>' +
        '</div>'
      );
    }).join('') +
    '</div>'
  );
}

function examCategoryTendencyHtml(agg) {
  const rows = agg.cats.slice(0, 4);
  if (!rows.length) return '<p class="hint" style="margin-top:0">Sin áreas con faltas.</p>';
  const total = agg.totalMarks || 1;
  return (
    '<div class="cat-tendency">' +
    rows.map((row) => {
      const pct = (row.marks / total) * 100;
      return (
        '<div class="cat-tendency-row">' +
        '<span class="cat-tendency-name">' + esc(row.name) + '</span>' +
        '<span class="cat-tendency-bar"><span style="width:' + pct.toFixed(1) + '%"></span></span>' +
        '<span class="cat-tendency-val">' + Math.round(pct) + '%</span>' +
        '</div>'
      );
    }).join('') +
    '</div>'
  );
}

function examinerComparisonHtml() {
  if (!state.examiners.length) return '';
  return (
    '<div class="table-wrap"><table class="examiner-table">' +
    '<thead><tr><th>Examinador</th><th>Exámenes</th><th>APTO</th><th>Faltas/examen</th><th>Falta más penalizada</th></tr></thead>' +
    '<tbody>' +
    state.examiners.map((ex) => {
      const agg = examAggregate(simulationsForExaminer(ex.id));
      return (
        '<tr>' +
        '<td><strong>' + esc(ex.name) + '</strong></td>' +
        '<td>' + agg.exams + '</td>' +
        '<td>' + (agg.aptoPct == null ? '—' : Math.round(agg.aptoPct) + '%') + '</td>' +
        '<td>' + fmtAvg(agg.avgMarks) + '</td>' +
        '<td>' + (agg.topFault ? esc(agg.topFault.fault.id + ' ' + agg.topFault.fault.name) : '—') + '</td>' +
        '</tr>'
      );
    }).join('') +
    '</tbody></table></div>'
  );
}

function examinerCardsHtml(selectedId, globalAgg) {
  return (
    '<div class="examiner-cards">' +
    state.examiners.map((ex) => {
      const agg = examAggregate(simulationsForExaminer(ex.id));
      const strict = examinerStrictness(agg, globalAgg);
      const active = selectedId === ex.id;
      return (
        '<button type="button" class="examiner-card' + (active ? ' active' : '') + '" data-action="view-examiner" data-id="' + esc(ex.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<span class="examiner-card-head">' +
        '<span class="examiner-card-avatar" aria-hidden="true">' + esc(initials(ex.name)) + '</span>' +
        '<span class="examiner-card-name">' + esc(ex.name) + '</span>' +
        (strict ? '<span class="badge ' + strict.tone + '">' + esc(strict.label) + '</span>' : '') +
        '</span>' +
        '<span class="examiner-card-metrics">' +
        '<span><b>' + agg.exams + '</b> ' + plural(agg.exams, 'examen', 'exámenes') + '</span>' +
        '<span><b>' + (agg.aptoPct == null ? '—' : Math.round(agg.aptoPct) + '%') + '</b> APTO</span>' +
        '<span><b>' + fmtAvg(agg.avgMarks) + '</b> faltas/ex.</span>' +
        '</span>' +
        '<span class="examiner-card-foot">' + (agg.topFault ? 'Más penaliza: ' + esc(agg.topFault.fault.id + ' ' + agg.topFault.fault.name) : 'Sin exámenes reales') + '</span>' +
        '</button>'
      );
    }).join('') +
    '</div>'
  );
}

function examinerDetailHtml(examiner, agg, globalAgg) {
  const strict = examinerStrictness(agg, globalAgg);
  return (
    '<section class="panel">' +
    '<div class="examiner-detail-head">' +
    avatar(examiner.name, 'lg') +
    '<div><h2>' + esc(examiner.name) + '</h2><span>' + plural(agg.exams, 'examen real', 'exámenes reales') + ' · ' + plural(agg.totalMarks, 'falta marcada', 'faltas marcadas') + '</span></div>' +
    (strict ? '<span class="badge ' + strict.tone + '">' + esc(strict.label) + '</span>' : '') +
    '</div>' +
    '<p class="examiner-tendency">' + esc(examinerTendency(agg)) + '</p>' +
    (strict ? '<p class="hint" style="margin-top:0">' + esc(strict.text) + '</p>' : '') +
    (agg.exams
      ? '<div class="examiner-metrics">' +
        '<div class="examiner-metric"><b>' + agg.exams + '</b><span>Exámenes reales</span></div>' +
        '<div class="examiner-metric"><b>' + (agg.aptoPct == null ? '—' : Math.round(agg.aptoPct) + '%') + '</b><span>Tasa de APTO</span></div>' +
        '<div class="examiner-metric"><b>' + fmtAvg(agg.avgMarks) + '</b><span>Faltas por examen</span></div>' +
        '<div class="examiner-metric"><b>' + (agg.topFault ? esc(agg.topFault.fault.id) : '—') + '</b><span>Falta más penalizada</span></div>' +
        '</div>' +
        '<div class="examiner-split">' +
        '<div><h3 class="mini-title">Faltas que más penaliza</h3>' + examFaultRankHtml(agg, 6) + '</div>' +
        '<div><h3 class="mini-title">Reparto por gravedad</h3>' + examSeverityMixHtml(agg) +
        '<h3 class="mini-title">Áreas con más peso</h3>' + examCategoryTendencyHtml(agg) + '</div>' +
        '</div>'
      : emptyState('chart', 'Sin exámenes reales', 'Marca una simulación como examen real y asígnala a ' + esc(examiner.name) + ' para ver sus tendencias.', '')) +
    examinerRoutePanelHtml(examiner.id) +
    examinerRoutesHistoryHtml(examiner.id) +
    '</section>'
  );
}

function globalAnalyticsHtml(agg) {
  return (
    '<section class="panel">' +
    sectionHead('Evaluación conjunta', '', '', 'Resumen de todos los exámenes reales registrados') +
    (agg.exams
      ? '<div class="stats-grid">' +
        statCard('clipboard', String(agg.exams), 'Exámenes reales', plural(agg.exams, 'prueba evaluada', 'pruebas evaluadas'), 'blue') +
        statCard('check', agg.aptoPct == null ? '—' : Math.round(agg.aptoPct) + '%', 'Tasa de APTO', plural(agg.apto, 'apto', 'aptos') + ' de ' + agg.exams, 'green') +
        statCard('chart', fmtAvg(agg.avgMarks), 'Faltas por examen', plural(agg.totalMarks, 'marca total', 'marcas totales'), 'amber') +
        '</div>' +
        '<div class="examiner-split">' +
        '<div><h3 class="mini-title">Faltas más penalizadas del conjunto</h3>' + examFaultRankHtml(agg, 6) + '</div>' +
        '<div><h3 class="mini-title">Reparto por gravedad</h3>' + examSeverityMixHtml(agg) +
        '<h3 class="mini-title">Áreas con más peso</h3>' + examCategoryTendencyHtml(agg) + '</div>' +
        '</div>' +
        (state.examiners.length > 1 ? '<h3 class="mini-title">Comparativa por examinador</h3>' + examinerComparisonHtml() : '')
      : emptyState('chart', 'Sin exámenes reales', 'Cuando marques simulaciones como «examen real» y les asignes un examinador, aquí verás las tendencias del conjunto.', '')) +
    '</section>'
  );
}

function examinerAnalyticsHtml() {
  if (!state.examiners.length) {
    return '<section class="panel">' + emptyState('user', 'Sin examinadores', 'Añade un examinador para poder asignarlo a los exámenes reales.', '') + '</section>';
  }
  const globalAgg = examAggregate(realExamSimulations());
  const selected = examinerById(ui.examinerView);
  return (
    '<section class="panel">' +
    sectionHead('Resumen por examinador', '', '', 'Toca un examinador para ver su análisis detallado') +
    examinerCardsHtml(selected ? selected.id : '', globalAgg) +
    '</section>' +
    (selected ? examinerDetailHtml(selected, examAggregate(simulationsForExaminer(selected.id)), globalAgg) : '') +
    globalAnalyticsHtml(globalAgg)
  );
}

function viewExaminadores() {
  const examiners = state.examiners;
  const realCount = realExamSimulations().length;
  return {
    title: 'Examinadores',
    html:
      pageHead('Examinadores', 'Gestiona quién evalúa los exámenes reales y descubre qué faltas penaliza más cada uno.', '') +
      '<div id="pending-wrap">' + pendingRoutesPanelHtml() + exportRoutesPanelHtml() + '</div>' +
      '<section class="panel">' +
      sectionHead('Nuevo examinador', '', '', 'Se guardan en este dispositivo y se incluyen en tus copias de seguridad') +
      '<form id="examiners-form" class="places-form">' +
      '<label class="field"><span>Nombre del examinador</span><input type="text" id="examiner-name" name="examinerName" maxlength="120" required placeholder="Ej. Ana Torres" autocomplete="off"></label>' +
      '<button type="submit" class="btn primary">' + icon('plus') + 'Añadir examinador</button>' +
      '</form>' +
      '</section>' +
      '<section class="panel">' +
      sectionHead('Tus examinadores', '', '', examiners.length ? plural(examiners.length, 'examinador guardado', 'examinadores guardados') : '') +
      (examiners.length
        ? '<div class="place-list">' + examiners.map((ex) =>
            '<div class="place-row">' +
            '<span class="place-index" aria-hidden="true">' + icon('user') + '</span>' +
            '<span class="place-name">' + esc(ex.name) + '</span>' +
            '<button type="button" class="icon-btn danger" data-action="delete-examiner" data-id="' + esc(ex.id) + '" aria-label="Eliminar ' + esc(ex.name) + '" title="Eliminar">' + icon('trash') + '</button>' +
            '</div>'
          ).join('') + '</div>'
        : emptyState('user', 'Todavía sin examinadores', 'Añade a las personas que evalúan los exámenes reales para analizar sus tendencias.', '')) +
      '</section>' +
      (examiners.length
        ? '<section class="panel">' +
          sectionHead('Análisis de exámenes reales', '', '', realCount ? plural(realCount, 'examen real registrado', 'exámenes reales registrados') : 'Sin exámenes reales todavía') +
          '<div class="examiner-toolbar"><label class="field"><span>Ver evaluación de</span><select data-examiner-view>' +
          '<option value="">Todos los examinadores</option>' +
          examiners.map((ex) => '<option value="' + esc(ex.id) + '"' + (ui.examinerView === ex.id ? ' selected' : '') + '>' + esc(ex.name) + '</option>').join('') +
          '</select></label></div>' +
          '</section>' +
          '<div id="examiner-analytics">' + examinerAnalyticsHtml() + '</div>'
        : '')
  };
}

function onAddExaminer(form) {
  const input = form.querySelector('input[name="examinerName"]');
  const name = String(input ? input.value : '').trim().slice(0, 120);
  if (!name) {
    toast('Escribe el nombre del examinador', 'error');
    if (input) input.focus();
    return;
  }
  const lower = name.toLocaleLowerCase('es');
  if (state.examiners.some((x) => x.name.toLocaleLowerCase('es') === lower)) {
    toast('Ese examinador ya está en la lista', 'error');
    if (input) input.focus();
    return;
  }
  const examiner = { id: uid('exm'), name, createdAt: new Date().toISOString() };
  state.examiners.push(examiner);
  if (!commitState(() => { state.examiners = state.examiners.filter((x) => x !== examiner); })) return;
  ui.examinerView = examiner.id;
  render();
  const nextInput = $('#examiner-name');
  if (nextInput) nextInput.focus();
  toast('Examinador añadido');
}

async function onDeleteExaminer(id) {
  const examiner = examinerById(id);
  if (!examiner) return;
  const assigned = simulationsForExaminer(id).length;
  const routeCount = state.examinerRoutes.filter((r) => r && r.examinerId === id).length;
  const ok = await confirmDialog({
    title: 'Eliminar examinador',
    message: 'Se eliminará «' + examiner.name + '» de la lista' +
      (assigned ? ' y ' + plural(assigned, 'examen real dejará de estar asociado y pasará a ser una simulación normal', 'exámenes reales dejarán de estar asociados y pasarán a ser simulaciones normales') : '') +
      (routeCount ? ' y ' + plural(routeCount, 'ruta GPS guardada', 'rutas GPS guardadas') + ' de su historial' : '') + '.',
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  const previousExaminers = state.examiners;
  const previousSims = state.simulations.map((sim) => ({ sim, isRealExam: sim.isRealExam, examinerId: sim.examinerId }));
  const previousRoutes = state.examinerRoutes;
  if (examinerRouteSession && examinerRouteSession.examinerId === id) cancelExaminerRouteSession({ refresh: false });
  state.examiners = state.examiners.filter((x) => x.id !== id);
  state.examinerRoutes = state.examinerRoutes.filter((r) => r && r.examinerId !== id);
  state.simulations.forEach((sim) => {
    if (sim.examinerId === id) {
      sim.examinerId = null;
      sim.isRealExam = false;
    }
  });
  if (!commitState(() => {
    state.examiners = previousExaminers;
    state.examinerRoutes = previousRoutes;
    previousSims.forEach((row) => {
      row.sim.isRealExam = row.isRealExam;
      row.sim.examinerId = row.examinerId;
    });
  })) return;
  if (ui.examinerView === id) ui.examinerView = '';
  render();
  toast('Examinador eliminado');
}

async function onDeleteExaminerRoute(id) {
  const row = state.examinerRoutes.find((r) => r && r.id === id);
  if (!row) return;
  const ok = await confirmDialog({
    title: 'Eliminar ruta GPS',
    message: 'Se eliminará esta ruta GPS del ' + fmtDate(row.date, 'full') + '. Esta acción no se puede deshacer.',
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  const previous = state.examinerRoutes;
  state.examinerRoutes = state.examinerRoutes.filter((r) => r && r.id !== id);
  if (!commitState(() => { state.examinerRoutes = previous; })) return;
  if ($('#examiner-analytics')) paintExaminerAnalytics();
  else render();
  toast('Ruta eliminada');
}

function paintExaminerAnalytics() {
  const select = $('[data-examiner-view]');
  if (select) select.value = ui.examinerView || '';
  const wrap = $('#examiner-analytics');
  if (wrap) wrap.innerHTML = examinerAnalyticsHtml();
  const pending = $('#pending-wrap');
  if (pending) pending.innerHTML = pendingRoutesPanelHtml() + exportRoutesPanelHtml();
  paintRecordingPill();
}

