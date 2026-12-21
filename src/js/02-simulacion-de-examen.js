/* --------------------- Simulación de examen -------------------- */

const EXAM_SEVERITIES = [
  { id: 'leve', label: 'Leve', plural: 'leves' },
  { id: 'deficiente', label: 'Deficiente', plural: 'deficientes' },
  { id: 'eliminatoria', label: 'Eliminatoria', plural: 'eliminatorias' }
];

function examFault(id, name, sev, hint) {
  return { id, name, sev, hint: hint || '' };
}

const EXAM_CATEGORIES = [
  {
    id: '1',
    name: 'Comprobaciones Generales',
    groups: [
      {
        label: '',
        faults: [
          examFault('1.1', 'Generales', ['leve']),
          examFault('1.2', 'Específicas', ['leve'])
        ]
      }
    ]
  },
  {
    id: '2',
    name: 'Instalación en el Vehículo',
    groups: [
      {
        label: '',
        faults: [
          examFault('2.1', 'Asientos', ['leve']),
          examFault('2.2', 'Espejos', ['leve']),
          examFault('2.3', 'Cinturón', ['leve']),
          examFault('2.4', 'Casco', ['leve']),
          examFault('2.6', 'Otros sistemas de seguridad', ['leve'])
        ]
      }
    ]
  },
  {
    id: '3',
    name: 'Incorporación a la circulación',
    groups: [
      {
        label: '',
        faults: [
          examFault('3.1', 'Observación', ['leve']),
          examFault('3.2', 'Señalización', ['leve']),
          examFault('3.3', 'Ejecución', ['leve', 'deficiente'])
        ]
      }
    ]
  },
  {
    id: '4',
    name: 'Progresión Normal',
    groups: [
      {
        label: '',
        faults: [
          examFault('4.1', 'Carril adecuado', ['leve', 'deficiente']),
          examFault('4.2', 'Separación Frontal', ['leve', 'deficiente']),
          examFault('4.3', 'Separación lateral', ['deficiente', 'eliminatoria']),
          examFault('4.4', 'Velocidad adaptada al tráfico, vía y otras circunstancias', ['leve', 'deficiente', 'eliminatoria']),
          examFault('4.5', 'Velocidad máxima', ['leve', 'deficiente', 'eliminatoria']),
          examFault('4.6', 'Observación y valoración del entorno', ['leve', 'deficiente'])
        ]
      }
    ]
  },
  {
    id: '5',
    name: 'Desplazamientos Laterales',
    groups: [
      {
        label: '',
        faults: [
          examFault('5.1', 'Observación', ['leve']),
          examFault('5.2', 'Señalización', ['leve']),
          examFault('5.3', 'Ejecución', ['leve', 'deficiente'])
        ]
      }
    ]
  },
  {
    id: '6',
    name: 'Adelantamientos',
    groups: [
      {
        label: '',
        faults: [
          examFault('6.1', 'Posición con vehículo precedente', ['leve', 'deficiente']),
          examFault('6.2', 'Velocidad', ['leve', 'deficiente']),
          examFault('6.3', 'Observación y valoración del lugar', ['leve', 'deficiente', 'eliminatoria'])
        ]
      },
      {
        label: '6.4 Desplazamientos laterales',
        faults: [
          examFault('6.4.1', 'Observación', ['leve']),
          examFault('6.4.2', 'Señalización', ['leve']),
          examFault('6.4.3', 'Ejecución', ['leve', 'deficiente'])
        ]
      },
      {
        label: '',
        faults: [
          examFault('6.5', 'Permitir el adelantamiento', ['leve', 'deficiente', 'eliminatoria']),
          examFault('6.6', 'Adelantar por la derecha', ['leve'])
        ]
      }
    ]
  },
  {
    id: '7',
    name: 'Intersecciones',
    groups: [
      {
        label: '',
        faults: [
          examFault('7.1', 'Observación', ['leve']),
          examFault('7.2', 'Señalización', ['leve']),
          examFault('7.3', 'Posición', ['leve', 'deficiente', 'eliminatoria']),
          examFault('7.4', 'Velocidad', ['leve', 'deficiente', 'eliminatoria']),
          examFault('7.5', 'Detención', ['leve', 'deficiente']),
          examFault('7.6', 'Reanudación', ['leve', 'deficiente'])
        ]
      }
    ]
  },
  {
    id: '8',
    name: 'Cambio de sentido',
    groups: [
      {
        label: '',
        faults: [
          examFault('8.1', 'Observación', ['leve']),
          examFault('8.2', 'Señalización', ['leve']),
          examFault('8.3', 'Selección del lugar', ['leve', 'deficiente']),
          examFault('8.4', 'Ejecución', ['leve', 'deficiente', 'eliminatoria'])
        ]
      }
    ]
  },
  {
    id: '9',
    name: 'Paradas y estacionamientos',
    groups: [
      {
        label: '',
        faults: [
          examFault('9.1', 'Observación', ['leve']),
          examFault('9.2', 'Señalización', ['leve']),
          examFault('9.3', 'Selección del lugar', ['leve', 'deficiente']),
          examFault('9.4', 'Ejecución', ['leve', 'deficiente', 'eliminatoria'], '2 min')
        ]
      }
    ]
  },
  {
    id: '11',
    name: 'Obediencia de Señales',
    groups: [
      {
        label: '',
        faults: [
          examFault('11.1', 'Agentes', ['leve', 'deficiente', 'eliminatoria'])
        ]
      },
      {
        label: '11.2 Señalización circunstancial',
        faults: [
          examFault('11.2.1', 'Señalización variable', ['leve', 'deficiente', 'eliminatoria']),
          examFault('11.2.2', 'Señalización de balizamiento', ['leve', 'deficiente', 'eliminatoria'])
        ]
      },
      {
        label: '',
        faults: [
          examFault('11.3', 'Semáforos', ['leve', 'deficiente', 'eliminatoria']),
          examFault('11.4', 'Señales verticales', ['leve', 'deficiente', 'eliminatoria'])
        ]
      },
      {
        label: '11.5 Marcas viales',
        faults: [
          examFault('11.5.1', 'Marcas longitudinales', ['leve', 'deficiente', 'eliminatoria']),
          examFault('11.5.2', 'Marcas transversales', ['leve', 'deficiente', 'eliminatoria']),
          examFault('11.5.3', 'Señales horizontales', ['leve', 'deficiente', 'eliminatoria']),
          examFault('11.5.4', 'Flechas y cebreados', ['deficiente', 'eliminatoria']),
          examFault('11.5.5', 'Otras marcas', ['leve', 'deficiente', 'eliminatoria'])
        ]
      }
    ]
  },
  {
    id: '12',
    name: 'Luces',
    groups: [
      {
        label: '',
        faults: [
          examFault('12.1', 'Utilización de los mandos', ['eliminatoria']),
          examFault('12.2', 'Alumbrado de posición', ['leve']),
          examFault('12.3', 'Alumbrado de cruce', ['leve']),
          examFault('12.4', 'Alumbrado de carretera', ['leve', 'eliminatoria']),
          examFault('12.5', 'Luz antiniebla', ['leve', 'eliminatoria']),
          examFault('12.6', 'Emergencia', ['leve'])
        ]
      }
    ]
  },
  {
    id: '13',
    name: 'Manejo de los mandos',
    groups: [
      {
        label: '13.1 Operaciones simples',
        faults: [
          examFault('13.1.1', 'Encendido y apagado del motor', ['leve']),
          examFault('13.1.2', 'Embrague', ['leve', 'deficiente']),
          examFault('13.1.3', 'Freno de servicio', ['leve', 'deficiente']),
          examFault('13.1.4', 'Acelerador', ['leve', 'deficiente']),
          examFault('13.1.5', 'Relación de marcha', ['leve', 'deficiente']),
          examFault('13.1.6', 'Freno de estacionamiento', ['leve', 'deficiente']),
          examFault('13.1.7', 'Volante y manillar', ['leve', 'deficiente']),
          examFault('13.1.8', 'Conducción eficiente', ['leve'])
        ]
      },
      {
        label: '13.2 Operaciones combinadas',
        faults: [
          examFault('13.2.1', 'Embrague y freno', ['leve']),
          examFault('13.2.2', 'Embrague y acelerador', ['leve', 'deficiente']),
          examFault('13.2.3', 'Embrague y caja de marchas', ['leve', 'deficiente']),
          examFault('13.2.4', 'Embrague y dirección', ['leve', 'deficiente']),
          examFault('13.2.5', 'Freno y dirección', ['leve', 'deficiente']),
          examFault('13.2.6', 'Acelerador y caja de marchas', ['leve'])
        ]
      }
    ]
  },
  {
    id: '14',
    name: 'Otros mandos y accesorios',
    groups: [
      {
        label: '',
        faults: [
          examFault('14.1', 'Limpiaparabrisas', ['leve', 'eliminatoria']),
          examFault('14.2', 'Señales Acústicas', ['leve', 'eliminatoria']),
          examFault('14.3', 'Relacionados con la seguridad', ['leve', 'deficiente', 'eliminatoria']),
          examFault('14.4', 'Relacionados con la visibilidad', ['leve', 'eliminatoria'])
        ]
      }
    ]
  },
  {
    id: '15',
    name: 'Durante el desarrollo de la prueba',
    groups: [
      {
        label: '15.1 Eliminatorias durante la prueba',
        faults: [
          examFault('15.1.1', 'Accidente', ['eliminatoria']),
          examFault('15.1.2', 'Maniobra o actuación evasiva', ['eliminatoria']),
          examFault('15.1.3', 'Falta de visibilidad', ['eliminatoria']),
          examFault('15.1.4', 'Pérdida de dominio del vehículo', ['eliminatoria']),
          examFault('15.1.5', 'Caída de la motocicleta', ['eliminatoria']),
          examFault('15.1.6', 'Intervención del profesor', ['eliminatoria'])
        ]
      },
      {
        label: '',
        faults: [
          examFault('15.2', 'Bordillo', ['leve', 'eliminatoria']),
          examFault('15.3', 'No seguir las indicaciones del examinador', ['eliminatoria'])
        ]
      }
    ]
  }
];

const EXAM_FAULTS = [];
EXAM_CATEGORIES.forEach((cat) => {
  cat.groups.forEach((group) => {
    group.faults.forEach((fault) => {
      fault.cat = cat.id;
      fault.catName = cat.name;
      EXAM_FAULTS.push(fault);
    });
  });
});
const EXAM_MAP = new Map(EXAM_FAULTS.map((fault) => [fault.id, fault]));

function examTotals(faults) {
  const totals = { leve: 0, deficiente: 0, eliminatoria: 0 };
  if (!faults || typeof faults !== 'object') return totals;
  Object.keys(faults).forEach((id) => {
    if (!EXAM_MAP.has(id)) return;
    const row = faults[id] || {};
    EXAM_SEVERITIES.forEach((sev) => {
      const n = Number(row[sev.id]);
      if (Number.isFinite(n) && n > 0) totals[sev.id] += Math.floor(n);
    });
  });
  return totals;
}

function examResultFromTotals(totals) {
  if (totals.eliminatoria > 0) return 'no-apto';
  if (totals.deficiente === 0 && totals.leve <= 9) return 'apto';
  if (totals.deficiente <= 1 && totals.leve <= 4) return 'apto';
  return 'no-apto';
}

function examTotalsLabel(totals) {
  const parts = [];
  EXAM_SEVERITIES.forEach((sev) => {
    if (totals[sev.id] > 0) parts.push(totals[sev.id] + ' ' + (totals[sev.id] === 1 ? sev.label.toLowerCase() : sev.plural));
  });
  return parts.length ? parts.join(' · ') : 'Sin faltas';
}

const SCORE_LABELS = { 0: 'Falla', 1: 'Mejorable', 2: 'Bien' };


/* ============================================================
   EVALUACIÓN PRÁCTICAS — Estado, utilidades, estadísticas y demo
   ============================================================ */

const STORAGE_KEY = 'rumbo.v1';
const RECOVERY_KEY = 'rumbo.v1.recovery';
const APP_VERSION = 1;

