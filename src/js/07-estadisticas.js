/* ------------------------- Estadísticas ------------------------ */

function evalPercent(evaluation) {
  const values = Object.values((evaluation && evaluation.scores) || {}).filter((v) => v === 0 || v === 1 || v === 2);
  if (!values.length) return null;
  const weighted = values.reduce((acc, v) => acc + (v === 2 ? 1 : v === 1 ? 0.5 : 0), 0);
  return (weighted / values.length) * 100;
}

function evalCounts(evaluation) {
  const values = Object.values((evaluation && evaluation.scores) || {});
  return {
    total: values.length,
    falla: values.filter((v) => v === 0).length,
    mejorable: values.filter((v) => v === 1).length,
    bien: values.filter((v) => v === 2).length
  };
}

function skillStats(studentId) {
  const rows = new Map();
  SKILLS.forEach((skill) => {
    rows.set(skill.id, { skill, count: 0, falla: 0, mejorable: 0, bien: 0, sum: 0, students: new Set() });
  });
  const list = studentId ? state.evaluations : activeEvaluations();
  list.forEach((e) => {
    if (studentId && e.studentId !== studentId) return;
    Object.keys(e.scores || {}).forEach((id) => {
      const val = e.scores[id];
      const row = rows.get(id);
      if (!row || (val !== 0 && val !== 1 && val !== 2)) return;
      row.count += 1;
      row.sum += val;
      row.students.add(e.studentId);
      if (val === 0) row.falla += 1;
      else if (val === 1) row.mejorable += 1;
      else row.bien += 1;
    });
  });
  return Array.from(rows.values())
    .filter((row) => row.count > 0)
    .map((row) => ({
      skill: row.skill,
      count: row.count,
      falla: row.falla,
      mejorable: row.mejorable,
      bien: row.bien,
      avg: row.sum / row.count,
      weakness: (row.falla * 2 + row.mejorable) / (row.count * 2),
      students: row.students.size
    }));
}

function categoryStats(studentId) {
  const stats = skillStats(studentId);
  return CATEGORIES.map((cat) => {
    const rows = stats.filter((s) => s.skill.cat === cat.id);
    const count = rows.reduce((a, r) => a + r.count, 0);
    const falla = rows.reduce((a, r) => a + r.falla, 0);
    const mejorable = rows.reduce((a, r) => a + r.mejorable, 0);
    const bien = rows.reduce((a, r) => a + r.bien, 0);
    const pct = count ? ((bien + mejorable * 0.5) / count) * 100 : null;
    return { cat, rows, count, falla, mejorable, bien, pct };
  });
}

function studentProgress(studentId) {
  const stats = skillStats(studentId);
  let total = 0;
  let weighted = 0;
  stats.forEach((s) => {
    total += s.count;
    weighted += s.bien + s.mejorable * 0.5;
  });
  return total ? (weighted / total) * 100 : null;
}

function topWeaknesses(studentId, limit) {
  const max = limit || 3;
  return skillStats(studentId)
    .filter((s) => s.count > 0 && (s.falla > 0 || s.mejorable > 0))
    .sort((a, b) => {
      const qa = a.count >= 2 ? 1 : 0;
      const qb = b.count >= 2 ? 1 : 0;
      return b.falla - a.falla || b.weakness - a.weakness || qb - qa || a.skill.name.localeCompare(b.skill.name, 'es');
    })
    .slice(0, max);
}

/* Hay habilidades con el mismo nombre en varios apartados: se indica cuál es. */
function skillLabel(skill) {
  const same = CATEGORIES.filter((c) => c.skills.some((s) => s.name === skill.name));
  if (same.length < 2) return skill.name;
  const own = same.find((c) => c.skills.some((s) => s.id === skill.id));
  return own ? skill.name + ' (' + own.name + ')' : skill.name;
}

function globalWeaknesses(limit) {
  return skillStats(null)
    .filter((s) => s.falla > 0 || s.mejorable > 0)
    .sort((a, b) => b.falla - a.falla || b.weakness - a.weakness || b.students - a.students || a.skill.name.localeCompare(b.skill.name, 'es'))
    .slice(0, limit || 4);
}

function studentHours(studentId) {
  return evaluationsFor(studentId).reduce((acc, e) => acc + (Number(e.duration) || 0), 0);
}

function studentTrend(studentId) {
  return evaluationsFor(studentId)
    .slice()
    .reverse()
    .map((e) => ({ date: e.date, value: evalPercent(e) }))
    .filter((p) => p.value !== null);
}

function trendDelta(points) {
  if (!points || points.length < 2) return null;
  const recent = points.slice(-3).map((p) => p.value);
  const previous = points.slice(-6, -3).map((p) => p.value);
  if (!previous.length) return null;
  return mean(recent) - mean(previous);
}

function attentionList() {
  return activeStudents()
    .map((student) => {
      const evals = evaluationsFor(student.id);
      const progress = studentProgress(student.id);
      const last = evals[0] || null;
      const reasons = [];
      let priority = 0;

      if (!last) {
        const sinceStart = student.startDate ? relDays(student.startDate) : null;
        if (sinceStart === null || sinceStart >= 7) {
          reasons.push('Sin evaluaciones');
          priority += sinceStart === null ? 10 : 20;
        }
      } else {
        const days = relDays(last.date);
        if (days > 14) {
          reasons.push(days > 30 ? 'Sin clase hace más de un mes' : 'Sin clase hace ' + days + ' días');
          priority += Math.min(days, 60);
        }
      }

      if (progress !== null && evals.length >= 2 && progress < 60) {
        reasons.push('Progreso bajo');
        priority += (60 - progress) / 2;
      }

      const weak = topWeaknesses(student.id, 1)[0];
      if (weak && weak.count >= 2 && weak.falla >= 3) {
        reasons.push('Refuerza ' + weak.skill.name.toLowerCase());
        priority += 8;
      }

      return { student, progress, last, reasons, priority };
    })
    .filter((item) => item.reasons.length)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 5);
}

function weekEvaluations() {
  return activeEvaluations().filter((e) => {
    const days = relDays(e.date);
    return days !== null && days >= 0 && days <= 6;
  });
}

