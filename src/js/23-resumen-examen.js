/* ------------------------ Resumen examen ---------------------- */

function paintExamRow(row) {
  if (!examDraft || !row) return;
  const counts = examDraft.faults[row.dataset.examFault] || {};
  $$('[data-exam-mark]', row).forEach((mark) => {
    const count = Number(counts[mark.dataset.examMark] || 0);
    const value = mark.querySelector('[data-exam-count]');
    if (value) value.textContent = String(count);
    mark.classList.toggle('has', count > 0);
  });
}

function examCategoryCount(cat) {
  if (!examDraft) return 0;
  return EXAM_FAULTS.filter((fault) => fault.cat === cat.id && examDraft.faults[fault.id]).reduce((acc, fault) => {
    const row = examDraft.faults[fault.id] || {};
    return acc + EXAM_SEVERITIES.reduce((sum, sev) => sum + (Number(row[sev.id]) || 0), 0);
  }, 0);
}

function updateExamSummary() {
  if (!examDraft) return;
  const totals = examTotals(examDraft.faults);
  const result = examResultFromTotals(totals);
  $$('[data-exam-totals]').forEach((el) => (el.innerHTML = examTotalsChips(totals)));
  $$('[data-exam-result]').forEach((el) => {
    el.textContent = examResultLabel(result);
    el.classList.toggle('apto', result === 'apto');
    el.classList.toggle('no', result !== 'apto');
  });
  $$('[data-exam-preview-badge]').forEach((el) => {
    el.textContent = examResultLabel(result);
    el.classList.toggle('green', result === 'apto');
    el.classList.toggle('red', result !== 'apto');
  });
  EXAM_CATEGORIES.forEach((cat) => {
    const count = examCategoryCount(cat);
    $$('[data-exam-cat-count="' + cat.id + '"]').forEach((el) => (el.textContent = String(count)));
  });
}

function setExamFault(faultId, sev, step) {
  if (!examDraft) return;
  const fault = EXAM_MAP.get(faultId);
  if (!fault || fault.sev.indexOf(sev) === -1) return;
  const row = Object.assign({}, examDraft.faults[faultId] || {});
  const next = clamp((Number(row[sev]) || 0) + step, 0, 99);
  if (next > 0) row[sev] = next;
  else delete row[sev];
  if (Object.keys(row).length) examDraft.faults[faultId] = row;
  else delete examDraft.faults[faultId];
  examDirty = true;
}

function clearExamDraft() {
  examDraft = null;
  examDirty = false;
}

