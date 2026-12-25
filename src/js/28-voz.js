/* ------------------------ Control por voz ---------------------- */

// Control por voz implementado pero desactivado. Con VOICE_ENABLED = true la app
// de Android muestra el micrófono y escucha una orden; en el navegador no aparece.
const VOICE_ENABLED = false;
const VOICE_LOCALE = 'es-ES';

const VOICE_STOPWORDS = [
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'lo', 'de', 'del',
  'en', 'a', 'al', 'y', 'o', 'que', 'para', 'por', 'con', 'se', 'mi', 'tu', 'su'
];

const VOICE_REMOVE_VERBS = [
  'quitar', 'quita', 'quitemos', 'eliminar', 'elimina', 'borrar', 'borra',
  'restar', 'resta', 'desmarcar', 'desmarca', 'anular', 'anula', 'limpiar', 'limpia'
];

const VOICE_ADD_VERBS = [
  'anadir', 'anade', 'marcar', 'marca', 'poner', 'pon', 'apuntar', 'apunta',
  'dictar', 'dicta', 'registrar', 'registra'
];

const VOICE_SCORE_WORDS = {
  bien: 2,
  correcto: 2,
  correcta: 2,
  mejorable: 1,
  regular: 1,
  falla: 0,
  fallo: 0,
  mal: 0,
  incorrecto: 0,
  incorrecta: 0
};

const VOICE_SEVERITY_WORDS = {
  leve: 'leve',
  leves: 'leve',
  deficiente: 'deficiente',
  deficientes: 'deficiente',
  eliminatoria: 'eliminatoria',
  eliminatorias: 'eliminatoria',
  eliminatorio: 'eliminatoria'
};

const VOICE_NUMBER_WORDS = {
  cero: '0', uno: '1', un: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5',
  seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', once: '11',
  doce: '12', trece: '13', catorce: '14', quince: '15'
};

const VOICE_NAV_PHRASES = {
  'inicio': { hash: '#/inicio', label: 'Inicio' },
  'pagina principal': { hash: '#/inicio', label: 'Inicio' },
  'principal': { hash: '#/inicio', label: 'Inicio' },
  'alumnos': { hash: '#/alumnos', label: 'Alumnos' },
  'lista de alumnos': { hash: '#/alumnos', label: 'Alumnos' },
  'listado de alumnos': { hash: '#/alumnos', label: 'Alumnos' },
  'evaluar': { hash: '#/evaluar', label: 'Nueva evaluación' },
  'evaluacion': { hash: '#/evaluar', label: 'Nueva evaluación' },
  'evaluaciones': { hash: '#/evaluar', label: 'Nueva evaluación' },
  'nueva evaluacion': { hash: '#/evaluar', label: 'Nueva evaluación' },
  'simulacion': { hash: '#/simulacion', label: 'Simulación Examen' },
  'simulaciones': { hash: '#/simulacion', label: 'Simulación Examen' },
  'simulador': { hash: '#/simulacion', label: 'Simulación Examen' },
  'simulacion nueva': { hash: '#/simulacion', label: 'Simulación Examen' },
  'nueva simulacion': { hash: '#/simulacion', label: 'Simulación Examen' },
  'examen': { hash: '#/simulacion', label: 'Simulación Examen' },
  'examenes': { hash: '#/simulacion', label: 'Simulación Examen' },
  'ajustes': { hash: '#/ajustes', label: 'Ajustes' },
  'configuracion': { hash: '#/ajustes', label: 'Ajustes' },
  'opciones': { hash: '#/ajustes', label: 'Ajustes' },
  'lugares': { hash: '#/lugares', label: 'Lugares' },
  'sitios': { hash: '#/lugares', label: 'Lugares' },
  'examinadores': { hash: '#/examinadores', label: 'Examinadores' },
  'examinador': { hash: '#/examinadores', label: 'Examinadores' }
};

function voiceHas(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function voiceNormalizeTokens(text) {
  return normalizeText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function voiceContentTokens(tokens) {
  return tokens.filter((token) => VOICE_STOPWORDS.indexOf(token) === -1);
}

function voiceCleanTokens(text) {
  let tokens = voiceNormalizeTokens(text);
  if (tokens[0] === 'por' && tokens[1] === 'favor') tokens = tokens.slice(2);
  if (tokens[tokens.length - 2] === 'por' && tokens[tokens.length - 1] === 'favor') tokens = tokens.slice(0, -2);
  if (tokens[0] === 'oye') tokens = tokens.slice(1);
  if (tokens[0] === 'rumbo') tokens = tokens.slice(1);
  return tokens;
}

function voiceTrimLeading(tokens, words) {
  let out = tokens.slice();
  while (out.length && words.indexOf(out[0]) !== -1) out = out.slice(1);
  return out;
}

function voiceMatchTokens(queryTokens, itemTokens) {
  if (!queryTokens.length || !itemTokens.length) return -1;
  const queryKey = queryTokens.slice().sort().join(' ');
  const itemKey = itemTokens.slice().sort().join(' ');
  if (queryKey === itemKey) return 3;
  if (queryTokens.every((token) => itemTokens.indexOf(token) !== -1)) return 2;
  if (itemTokens.every((token) => queryTokens.indexOf(token) !== -1)) return 1;
  return -1;
}

function voiceMatchItems(tokens, items, nameFn) {
  const queryTokens = voiceContentTokens(tokens);
  if (!queryTokens.length || !items.length) return { status: 'none', item: null, items: [] };
  let best = -1;
  const scored = [];
  items.forEach((item) => {
    const itemTokens = voiceContentTokens(voiceNormalizeTokens(nameFn(item)));
    const score = voiceMatchTokens(queryTokens, itemTokens);
    if (score < 0) return;
    scored.push({ item, score });
    if (score > best) best = score;
  });
  const top = scored.filter((row) => row.score === best).map((row) => row.item);
  if (!top.length) return { status: 'none', item: null, items: [] };
  return { status: top.length === 1 ? 'ok' : 'ambiguous', item: top[0], items: top };
}

function voiceFilterByCategory(items, categoryTokens, categoryFn) {
  const hint = voiceContentTokens(categoryTokens);
  if (!hint.length) return items;
  let best = -1;
  const scored = [];
  items.forEach((item) => {
    const catTokens = voiceContentTokens(voiceNormalizeTokens(categoryFn(item) || ''));
    const score = voiceMatchTokens(hint, catTokens);
    if (score < 0) return;
    scored.push({ item, score });
    if (score > best) best = score;
  });
  return scored.filter((row) => row.score === best).map((row) => row.item);
}

function voiceResolveWithCategory(tokens, items, nameFn, categoryFn) {
  const direct = voiceMatchItems(tokens, items, nameFn);
  if (direct.status === 'ok') return direct;
  let fallback = direct;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] !== 'en') continue;
    const main = tokens.slice(0, i);
    const category = tokens.slice(i + 1);
    if (!main.length || !category.length) continue;
    const base = voiceMatchItems(main, items, nameFn);
    if (base.status === 'none') continue;
    const filtered = voiceFilterByCategory(base.items, category, categoryFn);
    if (filtered.length === 1) return { status: 'ok', item: filtered[0], items: filtered };
    if (filtered.length > 1 && fallback.status === 'none') {
      fallback = { status: 'ambiguous', item: filtered[0], items: filtered };
    }
  }
  return fallback;
}

function voiceSpokenFaultId(tokens) {
  const parts = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === 'punto') {
      if (!parts.length) return '';
      continue;
    }
    const digit = /^\d+$/.test(token) ? token : VOICE_NUMBER_WORDS[token];
    if (!digit) return '';
    parts.push(digit);
  }
  if (parts.length < 2) return '';
  return parts.join('.');
}

function voiceStudentNotFound() {
  return { ok: false, type: 'not-found', message: 'No encuentro a ese alumno. Di el nombre completo.' };
}

function voiceStudentAction(queryTokens, students, hashPrefix, verb) {
  const res = voiceMatchItems(queryTokens, students, (s) => s.name);
  if (res.status === 'none') return voiceStudentNotFound();
  if (res.status === 'ambiguous') {
    return {
      ok: false,
      type: 'ambiguous',
      message: 'Hay varios alumnos que coinciden: ' + res.items.map((s) => s.name).join(', ') + '. Di el nombre completo.'
    };
  }
  const student = res.item;
  return {
    ok: true,
    type: 'navigate',
    hash: hashPrefix + student.id,
    studentId: student.id,
    message: verb + ' ' + student.name
  };
}

function voiceScoreCommand(core, removeAction) {
  let work = core.filter((t) => VOICE_REMOVE_VERBS.indexOf(t) === -1 && VOICE_ADD_VERBS.indexOf(t) === -1);
  let value = null;
  let hasScoreWord = false;
  work = work.filter((t) => {
    if (!voiceHas(VOICE_SCORE_WORDS, t)) return true;
    if (!hasScoreWord) {
      value = VOICE_SCORE_WORDS[t];
      hasScoreWord = true;
    }
    return false;
  });
  if (removeAction) value = null;
  work = voiceTrimLeading(work, ['en', 'a', 'al', 'de', 'del', 'la', 'el', 'lo', 'los', 'las', 'un', 'una', 'que', 'como']);
  if (!work.length) return { action: null, hasScoreWord };
  const res = voiceResolveWithCategory(work, SKILLS, (s) => s.name, (s) => s.catName);
  if (res.status === 'none') return { action: null, hasScoreWord };
  if (res.status === 'ambiguous') {
    return {
      action: {
        ok: false,
        type: 'ambiguous',
        message: 'Hay varias habilidades que coinciden: ' + res.items.slice(0, 5).map((s) => s.name + ' (' + s.catName + ')').join(', ') + '. Concreta la categoría.'
      },
      hasScoreWord
    };
  }
  const skill = res.item;
  const label = value === null ? 'sin valorar' : SCORE_LABELS[value];
  return {
    action: {
      ok: true,
      type: 'score',
      skillId: skill.id,
      skillName: skill.name,
      value,
      message: skill.name + ': ' + label
    },
    hasScoreWord
  };
}

function voiceFaultCommand(core, removeAction) {
  let work = core.filter((t) => VOICE_REMOVE_VERBS.indexOf(t) === -1 && VOICE_ADD_VERBS.indexOf(t) === -1);
  let severity = '';
  work = work.filter((t) => {
    if (!voiceHas(VOICE_SEVERITY_WORDS, t)) return true;
    if (!severity) severity = VOICE_SEVERITY_WORDS[t];
    return false;
  });
  work = voiceTrimLeading(work, ['falta', 'faltas', 'una', 'un', 'la', 'el', 'los', 'las', 'lo', 'a', 'al', 'de', 'del', 'en']);
  if (!work.length) {
    return { ok: false, type: 'unknown', message: 'Di el nombre de la falta y su gravedad.' };
  }
  let fault = null;
  const spokenId = voiceSpokenFaultId(work);
  if (spokenId && EXAM_MAP.has(spokenId)) {
    fault = EXAM_MAP.get(spokenId);
  } else {
    const res = voiceResolveWithCategory(work, EXAM_FAULTS, (f) => f.name, (f) => f.catName);
    if (res.status === 'none') return null;
    if (res.status === 'ambiguous') {
      return {
        ok: false,
        type: 'ambiguous',
        message: 'Hay varias faltas que coinciden: ' + res.items.slice(0, 6).map((f) => f.id + ' ' + f.name + ' (' + f.catName + ')').join(', ') + '. Concreta la categoría.'
      };
    }
    fault = res.item;
  }
  if (severity) {
    if (fault.sev.indexOf(severity) === -1) {
      return {
        ok: false,
        type: 'invalid-severity',
        message: 'La falta ' + fault.id + ' ' + fault.name + ' no admite gravedad ' + severity + '. Opciones: ' + fault.sev.join(', ') + '.'
      };
    }
  } else if (fault.sev.length === 1) {
    severity = fault.sev[0];
  } else {
    return {
      ok: false,
      type: 'need-severity',
      message: '¿Gravedad para ' + fault.name + '? Di leve, deficiente o eliminatoria.'
    };
  }
  return {
    ok: true,
    type: 'fault',
    action: removeAction ? 'remove' : 'add',
    faultId: fault.id,
    faultName: fault.name,
    severity,
    message: (removeAction ? 'Quitada' : 'Añadida') + ' falta ' + severity + ': ' + fault.name
  };
}

/**
 * Interpreta una frase dictada y devuelve una acción estructurada sin tocar la
 * interfaz ni el estado. `options` puede incluir `students` y `places`.
 */
function interpretVoiceCommand(rawText, options) {
  const tokens = voiceCleanTokens(rawText);
  if (!tokens.length) {
    return { ok: false, type: 'unknown', message: 'No te he entendido. Di, por ejemplo, «ir al inicio» o «evaluar a Lucía».' };
  }
  const opts = options || {};
  const students = Array.isArray(opts.students) ? opts.students : [];
  const places = Array.isArray(opts.places) ? opts.places : [];

  const joined = tokens.join(' ');
  if (joined === 'atras' || joined === 'volver' || joined === 'volver atras' || joined === 'regresar' || joined === 'ir atras') {
    return { ok: true, type: 'back', message: 'Volviendo atrás' };
  }

  let core = tokens.slice();
  if (core[0] === 'ir' && (core[1] === 'a' || core[1] === 'al' || core[1] === 'para')) core = core.slice(2);
  else if ((core[0] === 'vamos' || core[0] === 've') && core[1] === 'a') core = core.slice(2);
  if (['abre', 'abrir', 'muestra', 'mostrar', 'ver', 'ensename'].indexOf(core[0]) !== -1) core = core.slice(1);
  if (!core.length) {
    return { ok: false, type: 'unknown', message: 'No te he entendido. Di, por ejemplo, «ir al inicio» o «evaluar a Lucía».' };
  }

  const coreKey = core.join(' ');
  if (voiceHas(VOICE_NAV_PHRASES, coreKey)) {
    const route = VOICE_NAV_PHRASES[coreKey];
    return { ok: true, type: 'navigate', hash: route.hash, message: 'Yendo a ' + route.label };
  }

  let evalRest = null;
  if (core[0] === 'evaluar' || core[0] === 'evaluacion' || core[0] === 'evaluaciones' || core[0] === 'clase') {
    evalRest = core.slice(1);
  } else if (core[0] === 'nueva' && (core[1] === 'evaluacion' || core[1] === 'evaluar')) {
    evalRest = core.slice(2);
  }
  if (evalRest) {
    const query = voiceTrimLeading(evalRest, ['a', 'al', 'de', 'del', 'para', 'la', 'el']);
    if (!query.length) return voiceStudentNotFound();
    return voiceStudentAction(query, students, '#/evaluar/', 'Evaluando a');
  }

  let simRest = null;
  if (['simulacion', 'simulaciones', 'simular', 'simulador', 'examen', 'examenes'].indexOf(core[0]) !== -1) {
    simRest = core.slice(1);
  } else if (core[0] === 'nueva' && core[1] === 'simulacion') {
    simRest = core.slice(2);
  }
  if (simRest) {
    let query = simRest.slice();
    if (query[0] === 'nueva' || query[0] === 'nuevo') query = query.slice(1);
    query = voiceTrimLeading(query, ['a', 'al', 'de', 'del', 'para', 'la', 'el']);
    if (!query.length) return voiceStudentNotFound();
    return voiceStudentAction(query, students, '#/simulacion/nueva/', 'Nueva simulación de');
  }

  if (['alumno', 'alumna', 'ficha', 'fichas'].indexOf(core[0]) !== -1) {
    const query = voiceTrimLeading(core.slice(1), ['de', 'del', 'a', 'al', 'la', 'el', 'los', 'las']);
    if (!query.length) return voiceStudentNotFound();
    return voiceStudentAction(query, students, '#/alumno/', 'Abriendo la ficha de');
  }

  const removeAction = core.some((t) => VOICE_REMOVE_VERBS.indexOf(t) !== -1);
  const addAction = core.some((t) => VOICE_ADD_VERBS.indexOf(t) !== -1);
  let placeWork = core.filter((t) => VOICE_REMOVE_VERBS.indexOf(t) === -1 && VOICE_ADD_VERBS.indexOf(t) === -1);
  placeWork = voiceTrimLeading(placeWork, ['el', 'la', 'los', 'las', 'un', 'una']);
  let explicitPlace = false;
  if (['lugar', 'lugares', 'sitio', 'sitios'].indexOf(placeWork[0]) !== -1) {
    explicitPlace = true;
    placeWork = placeWork.slice(1);
  }
  if (explicitPlace || ((addAction || removeAction) && placeWork.length && places.length)) {
    const placeRes = voiceMatchItems(placeWork, places, (p) => p.name);
    if (placeRes.status === 'ok') {
      const place = placeRes.item;
      return {
        ok: true,
        type: 'place',
        action: removeAction ? 'remove' : 'add',
        placeId: place.id,
        placeName: place.name,
        message: (removeAction ? 'Lugar desmarcado: ' : 'Lugar marcado: ') + place.name
      };
    }
    if (explicitPlace) {
      if (placeRes.status === 'ambiguous') {
        return {
          ok: false,
          type: 'ambiguous',
          message: 'Hay varios lugares que coinciden: ' + placeRes.items.map((p) => p.name).join(', ') + '. Concreta el nombre.'
        };
      }
      return { ok: false, type: 'not-found', message: 'No encuentro ese lugar. Revisa los lugares guardados.' };
    }
  }

  const hasSeverity = core.some((t) => voiceHas(VOICE_SEVERITY_WORDS, t));
  const hasScoreWord = core.some((t) => voiceHas(VOICE_SCORE_WORDS, t));

  if (!hasSeverity) {
    const score = voiceScoreCommand(core, removeAction);
    if (score.action) {
      if (score.action.ok || score.hasScoreWord) return score.action;
      if (score.action.type === 'ambiguous') {
        const fault = voiceFaultCommand(core, removeAction);
        if (fault && (fault.ok || fault.type === 'need-severity')) return fault;
        if (!removeAction) return score.action;
        if (fault) return fault;
        return score.action;
      }
    } else if (hasScoreWord) {
      return { ok: false, type: 'not-found', message: 'No encuentro esa habilidad en el catálogo.' };
    }
  }

  const fault = voiceFaultCommand(core, removeAction);
  if (fault) return fault;
  return { ok: false, type: 'unknown', message: 'No te he entendido. Prueba con «ir al inicio», «marcar lugar Explanada» o «carril adecuado leve».' };
}

function voiceNavigateWithGuard(hash, message) {
  const unsaved = unsavedDraftMessage();
  if (!unsaved || hash === location.hash) {
    navigate(hash);
    if (message) toast(message);
    return Promise.resolve(true);
  }
  return confirmDialog({
    title: 'Salir sin guardar',
    message: unsaved,
    confirmText: 'Salir sin guardar',
    danger: true
  }).then((ok) => {
    if (!ok) {
      toast('Navegación cancelada');
      return false;
    }
    discardUnsavedDrafts();
    navigate(hash);
    if (message) toast(message);
    return true;
  });
}

/** Aplica una acción de voz al estado y a la vista actuales. */
async function applyVoiceCommand(action) {
  if (!action || !action.ok) {
    if (action && action.message) toast(action.message, 'error');
    return false;
  }
  if (action.type === 'back') {
    history.back();
    if (action.message) toast(action.message);
    return true;
  }
  if (action.type === 'navigate') {
    return voiceNavigateWithGuard(action.hash, action.message);
  }
  if (action.type === 'place') {
    if (!draft) {
      toast('Abre una evaluación para marcar lugares.', 'error');
      return false;
    }
    const current = Array.isArray(draft.placeIds) ? draft.placeIds : [];
    if (action.action === 'remove') draft.placeIds = current.filter((id) => id !== action.placeId);
    else draft.placeIds = current.indexOf(action.placeId) === -1 ? current.concat(action.placeId) : current.slice();
    draftDirty = true;
    $$('[data-place-id]').forEach((el) => {
      if (el.dataset.placeId === action.placeId) el.checked = action.action !== 'remove';
    });
    toast(action.message);
    return true;
  }
  if (action.type === 'score') {
    if (!draft) {
      toast('Abre una evaluación para puntuar habilidades.', 'error');
      return false;
    }
    if (action.value === null) {
      const nextScores = Object.assign({}, draft.scores);
      delete nextScores[action.skillId];
      draft.scores = nextScores;
    } else {
      draft.scores = Object.assign({}, draft.scores, { [action.skillId]: action.value });
    }
    draftDirty = true;
    const row = document.querySelector('[data-skill="' + action.skillId + '"]');
    if (row) paintScoreRow(row);
    updateEvalSummary();
    toast(action.message);
    return true;
  }
  if (action.type === 'fault') {
    if (!examDraft) {
      toast('Abre una simulación para marcar faltas.', 'error');
      return false;
    }
    setExamFault(action.faultId, action.severity, action.action === 'remove' ? -1 : 1);
    const row = document.querySelector('[data-exam-fault="' + action.faultId + '"]');
    if (row) paintExamRow(row);
    updateExamSummary();
    toast(action.message);
    return true;
  }
  return false;
}

function handleVoiceResult(text) {
  const students = state.students.filter((s) => !s.archived);
  const action = interpretVoiceCommand(text, { students, places: state.places });
  return applyVoiceCommand(action);
}

function voiceUnavailableMessage() {
  if (!VOICE_ENABLED) return 'El control por voz no está activado.';
  if (!window.AndroidVoice || typeof window.AndroidVoice.startListening !== 'function') {
    return 'El control por voz solo está disponible en la app de Android.';
  }
  if (typeof window.AndroidVoice.isAvailable === 'function' && !window.AndroidVoice.isAvailable()) {
    return 'El reconocimiento de voz no está disponible en este dispositivo.';
  }
  return '';
}

/** Botón flotante del micrófono; solo cuando existe el puente nativo. */
function voiceButtonHtml(raised) {
  if (!VOICE_ENABLED || !window.AndroidVoice) return '';
  return '<button type="button" class="voice-fab' + (raised ? ' raised' : '') + '" data-action="voice-listen" aria-label="Control por voz" title="Control por voz">' + icon('mic') + '</button>';
}

/** Inicia una escucha puntual (pulsar para hablar) en Android. */
function voiceStartListening() {
  const reason = voiceUnavailableMessage();
  if (reason) {
    if (typeof toast === 'function') toast(reason, 'error');
    return false;
  }
  try {
    window.AndroidVoice.startListening();
    toast('Escuchando…');
    return true;
  } catch (err) {
    console.warn('No se pudo iniciar el control por voz.', err);
    if (typeof toast === 'function') toast('No se pudo iniciar el control por voz.', 'error');
    return false;
  }
}

function voiceStopListening() {
  if (!window.AndroidVoice || typeof window.AndroidVoice.stopListening !== 'function') return false;
  try {
    window.AndroidVoice.stopListening();
    return true;
  } catch (err) {
    return false;
  }
}

window.rumboVoiceResult = function (text) {
  if (!VOICE_ENABLED) return false;
  return handleVoiceResult(text);
};

window.rumboVoiceError = function (code, message) {
  if (!VOICE_ENABLED) return false;
  const text = typeof message === 'string' && message.trim() ? message.trim() : 'No se pudo usar el reconocimiento de voz.';
  if (typeof toast === 'function') toast(text, 'error');
  return true;
};
