/* ----------------------------- Lugares -------------------------- */

function viewLugares() {
  const places = state.places;
  return {
    title: 'Lugares',
    html:
      pageHead('Lugares', 'Añade los lugares donde sueles practicar para marcarlos al evaluar cada clase.', '') +
      '<section class="panel">' +
      sectionHead('Nuevo lugar', '', '', 'Se guardan en este dispositivo y se incluyen en tus copias de seguridad') +
      '<form id="places-form" class="places-form">' +
      '<label class="field"><span>Nombre del lugar</span><input type="text" id="place-name" name="placeName" maxlength="120" required placeholder="Ej. Glorieta de Colón" autocomplete="off"></label>' +
      '<button type="submit" class="btn primary">' + icon('plus') + 'Añadir lugar</button>' +
      '</form>' +
      '</section>' +
      '<section class="panel">' +
      sectionHead('Tus lugares', '', '', places.length ? plural(places.length, 'lugar guardado', 'lugares guardados') : '') +
      (places.length
        ? '<div class="place-list">' + places.map((place) =>
            '<div class="place-row">' +
            '<span class="place-index" aria-hidden="true">' + icon('mapPin') + '</span>' +
            '<span class="place-name">' + esc(place.name) + '</span>' +
            '<button type="button" class="icon-btn danger" data-action="delete-place" data-id="' + esc(place.id) + '" aria-label="Eliminar ' + esc(place.name) + '" title="Eliminar">' + icon('trash') + '</button>' +
            '</div>'
          ).join('') + '</div>'
        : emptyState('mapPin', 'Todavía sin lugares', 'Añade calles, glorietas o zonas donde practicas para poder marcarlas en cada evaluación.', '')) +
      '</section>'
  };
}

function onAddPlace(form) {
  const input = form.querySelector('input[name="placeName"]');
  const name = String(input ? input.value : '').trim().slice(0, 120);
  if (!name) {
    toast('Escribe un nombre para el lugar', 'error');
    if (input) input.focus();
    return;
  }
  const lower = name.toLocaleLowerCase('es');
  if (state.places.some((p) => p.name.toLocaleLowerCase('es') === lower)) {
    toast('Ese lugar ya está en la lista', 'error');
    if (input) input.focus();
    return;
  }
  const place = { id: uid('pl'), name, createdAt: new Date().toISOString() };
  state.places.push(place);
  if (!commitState(() => { state.places = state.places.filter((p) => p !== place); })) return;
  render();
  const nextInput = $('#place-name');
  if (nextInput) nextInput.focus();
  toast('Lugar añadido');
}

async function onDeletePlace(id) {
  const place = placeById(id);
  if (!place) return;
  const inUse = state.evaluations.some((e) => Array.isArray(e.placeIds) && e.placeIds.indexOf(id) !== -1);
  const ok = await confirmDialog({
    title: 'Eliminar lugar',
    message: 'Se eliminará «' + place.name + '» de la lista de lugares' + (inUse ? ' y de las evaluaciones que lo tengan marcado' : '') + '.',
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  const previousPlaces = state.places;
  const previousEvalPlaces = state.evaluations.map((e) => ({ evaluation: e, placeIds: Array.isArray(e.placeIds) ? e.placeIds.slice() : null }));
  state.places = state.places.filter((p) => p.id !== id);
  state.evaluations.forEach((e) => {
    if (Array.isArray(e.placeIds)) e.placeIds = e.placeIds.filter((pid) => pid !== id);
  });
  if (!commitState(() => {
    state.places = previousPlaces;
    previousEvalPlaces.forEach((row) => {
      if (row.placeIds) row.evaluation.placeIds = row.placeIds;
    });
  })) return;
  if (draft && Array.isArray(draft.placeIds)) draft.placeIds = draft.placeIds.filter((pid) => pid !== id);
  render();
  toast('Lugar eliminado');
}

