/* ----------------------- Formulario eval ---------------------- */

function ensureDraft(studentId, evaluationId) {
  const key = evaluationId ? 'edit:' + evaluationId : 'new:' + studentId;
  if (draft && draft._key === key) return true;
  if (routeWatch !== null && routeWatch !== undefined) stopRouteTracking({ silent: true, refresh: false });
  let base;
  if (evaluationId) {
    const evaluation = evaluationById(evaluationId);
    if (!evaluation) return false;
    const savedRoute = sanitizeRoute(evaluation.route);
    base = Object.assign({}, evaluation, {
      scores: Object.assign({}, evaluation.scores),
      placeIds: Array.isArray(evaluation.placeIds) ? evaluation.placeIds.slice() : [],
      route: savedRoute ? {
        points: savedRoute.points.map((p) => Object.assign({}, p)),
        startedAt: savedRoute.startedAt,
        endedAt: savedRoute.endedAt,
        enabled: false
      } : null
    });
  } else {
    base = { id: null, studentId, date: todayISO(), type: 'circulacion', duration: 45, kmInicio: '', kmFin: '', notes: '', scores: {}, placeIds: [], route: null };
  }
  draft = Object.assign(base, { _key: key });
  draftDirty = false;
  routeLive = { state: 'idle', message: '' };
  return true;
}

function draftCategoryCount(cat) {
  if (!draft) return 0;
  return cat.skills.filter((s) => draft.scores[s.id] !== undefined).length;
}

function viewEvalForm(studentId, evaluationId) {
  const student = studentById(studentId);
  if (student && student.archived && !evaluationId) {
    return { title: 'Alumno archivado', html: notFoundView('Este alumno está archivado. Restáuralo para registrar nuevas clases.') };
  }
  if (!student || !ensureDraft(studentId, evaluationId)) {
    return { title: 'Evaluación no encontrada', html: notFoundView('No se ha encontrado la evaluación que intentas editar.') };
  }

  const isEdit = Boolean(evaluationId);
  const weak = topWeaknesses(studentId, 2);
  const groups = CATEGORIES.map((cat, index) => {
    const count = draftCategoryCount(cat);
    const open = index === 0 || (isEdit && count > 0);
    return (
      '<details class="skill-group" ' + (open ? 'open' : '') + ' data-cat="' + cat.id + '">' +
      '<summary>' +
      '<span class="group-name">' + esc(cat.name) + '</span>' +
      '<span class="group-badge" data-cat-count="' + cat.id + '">' + count + '/' + cat.skills.length + '</span>' +
      icon('chevronDown', 'group-chev') +
      '</summary>' +
      '<div class="skill-rows">' + cat.skills.map(skillRow).join('') + '</div>' +
      '<div class="group-tools">' +
      '<button type="button" class="link-btn" data-cat-action="all-good" data-cat="' + cat.id + '">' + icon('check') + 'Todo bien</button>' +
      '<button type="button" class="link-btn muted" data-cat-action="clear" data-cat="' + cat.id + '">Limpiar</button>' +
      '</div>' +
      '</details>'
    );
  }).join('');

  return {
    title: isEdit ? 'Editar evaluación' : 'Nueva evaluación',
    html:
      '<a class="back-link" href="#/alumno/' + esc(student.id) + '">' + icon('back') + 'Ficha de ' + esc(student.name.split(/\s+/)[0]) + '</a>' +
      pageHead(
        isEdit ? 'Editar evaluación' : 'Nueva evaluación',
        'Marca Falla, Mejorable o Bien solo en lo que hayas observado. Lo demás puede quedar sin evaluar.',
        ''
      ) +
      '<div class="eval-student">' +
      avatar(student.name, 'lg') +
      '<div><strong>' + esc(student.name) + '</strong><span>' + esc(student.permit) + ' · ' + plural(evaluationsFor(student.id).length, 'clase registrada', 'clases registradas') + '</span></div>' +
      (weak.length ? '<div class="eval-focus">' + icon('target') + '<span>Foco de hoy: <strong>' + weak.map((w) => esc(w.skill.name)).join(' · ') + '</strong></span></div>' : '<span class="badge green">Primera evaluación</span>') +
      '</div>' +
      '<form id="eval-form" novalidate>' +
      '<section class="panel form-panel">' +
      '<div class="meta-grid">' +
      '<label class="field"><span>Fecha</span><input type="date" data-eval-field="date" value="' + esc(draft.date) + '" max="' + todayISO() + '" required></label>' +
      '<label class="field"><span>km Inicio</span><input type="number" data-eval-field="kmInicio" min="0" max="999999" step="0.1" inputmode="decimal" placeholder="0" value="' + esc(draft.kmInicio == null ? '' : draft.kmInicio) + '"></label>' +
      '<label class="field"><span>km fin</span><input type="number" data-eval-field="kmFin" min="0" max="999999" step="0.1" inputmode="decimal" placeholder="0" value="' + esc(draft.kmFin == null ? '' : draft.kmFin) + '"></label>' +
      '<label class="field"><span>Tipo de clase</span><select data-eval-field="type">' +
      Object.keys(TYPES).map((key) => '<option value="' + key + '"' + (draft.type === key ? ' selected' : '') + '>' + TYPES[key].label + '</option>').join('') +
      '</select></label>' +
      '<label class="field"><span>Duración</span><span class="input-suffix"><input type="number" data-eval-field="duration" min="5" max="300" step="5" value="' + esc(draft.duration) + '"><span>min</span></span></label>' +
      '</div>' +
      '<div class="duration-chips">' +
      [45, 60, 90, 120].map((m) => '<button type="button" class="chip-btn' + (Number(draft.duration) === m ? ' active' : '') + '" data-duration="' + m + '">' + m + ' min</button>').join('') +
      '</div>' +
      '</section>' +
      '<section class="panel form-panel">' +
      sectionHead('Lugares', '', '', state.places.length ? 'Marca los lugares donde se practicó la clase' : '') +
      (state.places.length
        ? '<div class="places-grid">' + state.places.map((place) =>
            '<label class="place-check">' +
            '<input type="checkbox" data-place-id="' + esc(place.id) + '"' + (draft.placeIds && draft.placeIds.indexOf(place.id) !== -1 ? ' checked' : '') + '>' +
            '<span>' + esc(place.name) + '</span>' +
            '</label>'
          ).join('') + '</div>'
        : '<p class="hint" style="margin-top:0">Aún no hay lugares guardados. Añádelos desde la sección <strong>Lugares</strong> del menú.</p>') +
      '</section>' +
      '<section class="panel form-panel route-panel">' +
      sectionHead('Ruta GPS', '', '', 'Opcional') +
      '<label class="check-line route-toggle">' +
      '<input type="checkbox" data-route-toggle' + (draft.route && draft.route.enabled && routeWatch !== null && routeWatch !== undefined ? ' checked' : '') + '>' +
      '<span>Grabar ruta GPS de la práctica</span>' +
      '</label>' +
      '<p class="hint">Si lo activas, la app registra los puntos GPS de la clase en este dispositivo y genera un enlace para abrir el recorrido en Google Maps u otra app de mapas. Necesita permiso de ubicación y mantener la app abierta durante la grabación.</p>' +
      '<div class="route-status" data-route-status>' + routeStatusHtml() + '</div>' +
      '<div data-route-panel>' + routePanelHtml() + '</div>' +
      '</section>' +
      '<div class="skills-head"><h2>Habilidades</h2><button type="button" class="link-btn muted" data-action="clear-eval">Vaciar todo</button></div>' +
      '<div class="skill-groups">' + groups + '</div>' +
      '<section class="panel form-panel">' +
      '<label class="field"><span>Notas de la clase <em>(opcional)</em></span>' +
      '<textarea data-eval-field="notes" rows="4" placeholder="Qué ha ido bien, qué repetir, incidencias…">' + esc(draft.notes) + '</textarea></label>' +
      '</section>' +
      '<div class="eval-dock">' +
      '<div class="eval-dock-info"><strong data-eval-count>0</strong> habilidades · <span data-eval-fails>0</span> fallos <span class="dock-sep">·</span> <span>Progreso <b data-eval-pct>—</b></span></div>' +
      '<div class="eval-dock-actions"><a class="btn ghost" href="#/alumno/' + esc(student.id) + '" data-action="discard-draft">Descartar</a>' +
      '<button type="submit" class="btn primary">' + icon('check') + (isEdit ? 'Guardar cambios' : 'Guardar evaluación') + '</button></div>' +
      '</div>' +
      '</form>'
  };
}

function skillRow(skill) {
  const val = draft.scores[skill.id];
  return (
    '<div class="score-row' + (val !== undefined ? ' rated' : '') + '" data-skill="' + skill.id + '">' +
    '<div class="score-name">' +
    '<span>' + esc(skill.name) + '</span>' +
    '<button type="button" class="tip-toggle" data-tip-toggle aria-expanded="false" aria-label="Ver consejo">' + icon('info') + '</button>' +
    '<p class="skill-tip" hidden>' + esc(skill.tip) + '</p>' +
    '</div>' +
    '<div class="score-buttons" role="group" aria-label="' + esc(skill.name) + '">' +
    [0, 1, 2].map((v) =>
      '<button type="button" class="score-btn s' + v + (val === v ? ' is-on' : '') + '" data-score="' + v + '" aria-pressed="' + (val === v) + '">' + SCORE_LABELS[v] + '</button>'
    ).join('') +
    '</div>' +
    '</div>'
  );
}

