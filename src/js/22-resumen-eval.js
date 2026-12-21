/* ------------------------ Resumen eval ------------------------ */

function updateEvalSummary() {
  if (!draft) return;
  const values = Object.values(draft.scores).filter((v) => v === 0 || v === 1 || v === 2);
  const total = values.length;
  const fails = values.filter((v) => v === 0).length;
  const weighted = values.reduce((acc, v) => acc + (v === 2 ? 1 : v === 1 ? 0.5 : 0), 0);
  const pct = total ? (weighted / total) * 100 : null;

  $$('[data-eval-count]').forEach((el) => (el.textContent = String(total)));
  $$('[data-eval-fails]').forEach((el) => (el.textContent = String(fails)));
  $$('[data-eval-pct]').forEach((el) => (el.textContent = pct == null ? '—' : Math.round(pct) + '%'));

  CATEGORIES.forEach((cat) => {
    const count = cat.skills.filter((s) => draft.scores[s.id] !== undefined).length;
    $$('[data-cat-count="' + cat.id + '"]').forEach((el) => (el.textContent = count + '/' + cat.skills.length));
  });
}

function paintScoreRow(row) {
  if (!draft || !row) return;
  const id = row.dataset.skill;
  const value = draft.scores[id];
  row.classList.toggle('rated', value !== undefined);
  $$('[data-score]', row).forEach((btn) => {
    const on = Number(btn.dataset.score) === value;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function paintCategory(group) {
  if (!group) return;
  $$('[data-skill]', group).forEach(paintScoreRow);
}

function setCategory(catId, value) {
  const cat = CATEGORIES.find((c) => c.id === catId);
  if (!cat || !draft) return;
  cat.skills.forEach((skill) => {
    if (value === null) delete draft.scores[skill.id];
    else draft.scores[skill.id] = value;
  });
  const group = document.querySelector('.skill-group[data-cat="' + catId + '"]');
  paintCategory(group);
  updateEvalSummary();
  draftDirty = true;
}

