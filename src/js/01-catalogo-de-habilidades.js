/* ============================================================
   EVALUACIÓN PRÁCTICAS — Catálogo de habilidades
   ============================================================ */

const CATEGORIES = [
  {
    id: 'preparacion',
    name: 'Preparación y Seguridad',
    short: 'Preparación',
    skills: [
      { id: 'doc', name: 'Documentación y permisos', tip: 'Revisa permiso, seguro y documentación antes de salir. Debe ser un hábito automático.' },
      { id: 'asiento', name: 'Asiento, volante y espejos', tip: 'Ajusta el asiento y los espejos antes de arrancar. Repítelo en cada clase hasta que salga solo.' },
      { id: 'seguridad', name: 'Cinturón y seguridad', tip: 'Cinturón abrochado antes de arrancar y comprobado también para los acompañantes.' },
      { id: 'vehiculo', name: 'Comprobaciones del vehículo', tip: 'Luces, neumáticos y niveles: una revisión rápida al inicio evita sustos y suspensiones.' }
    ]
  },
  {
    id: 'control',
    name: 'Control del vehículo',
    short: 'Control',
    skills: [
      { id: 'arranque', name: 'Arranque y salida', tip: 'Embrague, punto de fricción y suavidad al soltar. Objetivo: no calar el motor.' },
      { id: 'embrague', name: 'Embrague y punto de fricción', tip: 'Trabaja el punto de fricción en llano antes de añadir pendientes o maniobras.' },
      { id: 'cambios', name: 'Cambios de marcha', tip: 'Mira el cuadro solo lo justo y sube o baja de marcha sin tirones ni saltos.' },
      { id: 'frenos', name: 'Freno y acelerador', tip: 'Frenada progresiva y acelerador dosificado. Evita frenazos y acelerones.' },
      { id: 'direccion', name: 'Dirección y trazada', tip: 'Mira lejos y traza las curvas con suavidad; no corrijas a golpes.' },
      { id: 'marchaatras', name: 'Marcha atrás', tip: 'Velocidad muy lenta, mirada atrás y control constante del embrague.' }
    ]
  },
  {
    id: 'mandos',
    name: 'Uso de los mandos del vehículo',
    short: 'Mandos',
    skills: [
      { id: 'man_alumbrado', name: 'Uso del alumbrado correspondiente', tip: 'Usa luces de cruce, carretera, niebla y emergencia según la situación.' },
      { id: 'man_limpiaparabrisas', name: 'Uso de los limpiaparabrisas', tip: 'Ajusta la velocidad del limpiaparabrisas a la lluvia y mantén la visibilidad.' },
      { id: 'man_acusticas', name: 'Uso de Señales acústicas', tip: 'Usa el claxon solo cuando esté permitido y sea realmente necesario.' }
    ]
  },
  {
    id: 'incorporacion',
    name: 'Incorporación a la circulación',
    short: 'Incorporación',
    skills: [
      { id: 'inc_observacion', name: 'Observación', tip: 'Comprueba espejos, ángulo muerto y tráfico antes de incorporarte; mira también el carril de destino.' },
      { id: 'inc_senalizacion', name: 'Señalización', tip: 'Señaliza con antelación y mantén el intermitente mientras dura la incorporación.' },
      { id: 'inc_ejecucion', name: 'Ejecución', tip: 'Ajusta la velocidad al flujo de la vía y completa la incorporación con decisión y suavidad.' }
    ]
  },
  {
    id: 'senales',
    name: 'Obediencia de Señales',
    short: 'Señales',
    skills: [
      { id: 'obs_agentes', name: 'Agentes', tip: 'Respeta las indicaciones de los agentes por encima de señales y semáforos.' },
      { id: 'obs_semaforos', name: 'Semáforos', tip: 'Anticipa el cambio de luz sin acelerar para pasar.' },
      { id: 'obs_stops', name: 'STOPS', tip: 'Detente por completo antes de la línea y comprueba ambos lados.' },
      { id: 'obs_ceda', name: 'CEDA', tip: 'Cede el paso y detente solo si es necesario, sin bloquear la intersección.' },
      { id: 'obs_verticales', name: 'Otras Señales Verticales', tip: 'Identifica señales de peligro, prohibición y obligación con antelación.' },
      { id: 'obs_long_continuas', name: 'Líneas longitudinales continuas', tip: 'No cruces ni pises líneas longitudinales continuas.' },
      { id: 'obs_transversales', name: 'Líneas transversales', tip: 'Respeta las líneas de detención y ceda el paso.' },
      { id: 'obs_horizontales', name: 'Señales horizontales (STOPS, CEDA)', tip: 'Detente o cede donde marque la calzada.' },
      { id: 'obs_marcas', name: 'Otras marcas (cuadrículas, cebreados, etc)', tip: 'No circules ni te detengas sobre marcas prohibidas.' },
      { id: 'obs_circunstancial', name: 'Señalización circunstancial', tip: 'Atiende las señales temporales de obras, incidentes o cambios de circulación.' }
    ]
  },
  {
    id: 'progresion',
    name: 'Progresión Normal',
    short: 'Progresión',
    skills: [
      { id: 'pro_carril', name: 'Carril adecuado', tip: 'Circula por el carril que corresponde a tu destino sin invadir líneas ni carriles ajenos.' },
      { id: 'pro_sep_frontal', name: 'Separación Frontal', tip: 'Mantén al menos 2 segundos con el vehículo de delante; aumenta el margen con lluvia o poca visibilidad.' },
      { id: 'pro_sep_lateral', name: 'Separación Lateral', tip: 'Deja margen lateral con vehículos, ciclistas y obstáculos; no circules pegado a la línea.' },
      { id: 'pro_vel_adaptada', name: 'Velocidad adaptada', tip: 'Adecúa la velocidad al tráfico, la vía y la visibilidad, no solo al límite de la señal.' },
      { id: 'pro_vel_maxima', name: 'Velocidad Máxima', tip: 'Respeta el límite máximo y redúcelo cuando las condiciones de la vía lo exijan.' },
      { id: 'pro_observacion', name: 'Observación del entorno', tip: 'Mira lejos, revisa los espejos y detecta riesgos antes de que lleguen a tu trayectoria.' }
    ]
  },
  {
    id: 'intersecciones',
    name: 'Intersecciones',
    short: 'Intersecciones',
    skills: [
      { id: 'int_observacion', name: 'Observación', tip: 'Mira a ambos lados y comprueba las prioridades antes de entrar en la intersección.' },
      { id: 'int_senalizacion', name: 'Señalización', tip: 'Señaliza giros y cambios de dirección con la suficiente antelación.' },
      { id: 'int_posicion', name: 'Posición', tip: 'Colócate en el carril correcto antes de llegar al cruce.' },
      { id: 'int_velocidad', name: 'Velocidad', tip: 'Reduce antes de la intersección para poder detenerte si es necesario.' },
      { id: 'int_detencion', name: 'Detención', tip: 'Detente en el lugar adecuado sin invadir pasos de peatones ni líneas de detención.' },
      { id: 'int_reanudacion', name: 'Reanudación', tip: 'Comprueba de nuevo el entorno y reanuda la marcha con seguridad.' }
    ]
  },
  {
    id: 'glorietas',
    name: 'Glorietas',
    short: 'Glorietas',
    skills: [
      { id: 'glo_observacion', name: 'Observación', tip: 'Mira a la izquierda al entrar y controla salidas y vehículos que ya circulan dentro.' },
      { id: 'glo_anticipacion', name: 'Anticipación', tip: 'Elige carril y salida antes de llegar; no improvises dentro de la glorieta.' },
      { id: 'glo_posicion', name: 'Posición', tip: 'Circula por el carril adecuado y respeta el sentido de la rotonda.' },
      { id: 'glo_velocidad', name: 'Velocidad', tip: 'Entra y sal con velocidad moderada y constante.' },
      { id: 'glo_senalizacion', name: 'Señalización', tip: 'Señaliza la salida y los cambios de carril dentro de la glorieta.' },
      { id: 'glo_reanudacion', name: 'Reanudación', tip: 'Si tienes que detenerte o ceder el paso dentro de la glorieta, comprueba de nuevo el entorno y reanuda la marcha con seguridad.' }
    ]
  },
  {
    id: 'acondicionamientos',
    name: 'Glorietas Partidas',
    short: 'Partidas',
    skills: [
      { id: 'aco_observacion', name: 'Observación', tip: 'Adapta la observación a lluvia, niebla, obras o firme deslizante.' },
      { id: 'aco_anticipacion', name: 'Anticipación', tip: 'Anticipa frenadas y cambios de adherencia antes de que sea tarde.' },
      { id: 'aco_posicion', name: 'Posición', tip: 'Mantén una posición estable y evita zonas deslizantes o con poca visibilidad.' },
      { id: 'aco_velocidad', name: 'Velocidad', tip: 'Reduce la velocidad cuando las condiciones de la vía o la meteorología lo exijan.' },
      { id: 'aco_senalizacion', name: 'Señalización', tip: 'Señaliza con más antelación si la visibilidad es reducida.' }
    ]
  },
  {
    id: 'carriles',
    name: 'Cambios de Carril',
    short: 'Carriles',
    skills: [
      { id: 'car_observacion', name: 'Observación', tip: 'Comprueba espejos y ángulo muerto antes de iniciar el cambio de carril.' },
      { id: 'car_senalizacion', name: 'Señalización', tip: 'Señaliza con antelación, sin usar el intermitente como aviso tardío.' },
      { id: 'car_ejecucion', name: 'Ejecución', tip: 'Realiza un movimiento suave y progresivo sin cortar la trayectoria de otros vehículos.' }
    ]
  },
  {
    id: 'laterales',
    name: 'Desplazamientos Laterales',
    short: 'Laterales',
    skills: [
      { id: 'lat_observacion', name: 'Observación', tip: 'Comprueba espejos y ángulo muerto antes de desplazarte lateralmente.' },
      { id: 'lat_senalizacion', name: 'Señalización', tip: 'Señaliza el desplazamiento y confirma que los demás han entendido tu intención.' },
      { id: 'lat_ejecucion', name: 'Ejecución', tip: 'Desplázate de forma progresiva y sin invadir el espacio del carril contiguo.' }
    ]
  },
  {
    id: 'sentido',
    name: 'Cambios de Sentido',
    short: 'Sentido',
    skills: [
      { id: 'cs_observacion', name: 'Observación', tip: 'Comprueba espejos, ángulo muerto y tráfico en ambos sentidos antes de iniciar el cambio.' },
      { id: 'cs_senalizacion', name: 'Señalización', tip: 'Señaliza el cambio de sentido con antelación y mantén el intermitente durante la maniobra.' },
      { id: 'cs_posicion', name: 'Posición', tip: 'Colócate en el lugar permitido y con espacio suficiente para completar el giro.' },
      { id: 'cs_ejecucion', name: 'Ejecución', tip: 'Realiza el cambio de sentido en un solo movimiento, con velocidad lenta y controlada.' }
    ]
  },
  {
    id: 'inca_aceleracion',
    name: 'Incorporaciones Aceleración',
    short: 'Aceleración',
    skills: [
      { id: 'inca_observacion', name: 'Observación', tip: 'Comprueba espejos, ángulo muerto y el tráfico de la vía rápida antes de acelerar para incorporarte.' },
      { id: 'inca_senalizacion', name: 'Señalización', tip: 'Señaliza la incorporación con antelación y mantén el intermitente hasta completarla.' },
      { id: 'inca_velocidad', name: 'Velocidad', tip: 'Acelera de forma progresiva para igualar la velocidad del flujo antes de entrar en la vía.' },
      { id: 'inca_ejecucion', name: 'Ejecución', tip: 'Busca un hueco seguro, incorpora con decisión y suavidad y no fuerces a otros vehículos.' }
    ]
  },
  {
    id: 'adelantamientos',
    name: 'Adelantamientos',
    short: 'Adelantamientos',
    skills: [
      { id: 'ade_posicion', name: 'Posición con vehículo precedente', tip: 'Mantén distancia y posición correcta antes de iniciar el adelantamiento.' },
      { id: 'ade_velocidad', name: 'Velocidad', tip: 'Asegúrate de tener velocidad y espacio suficientes para completar la maniobra con margen.' },
      { id: 'ade_senalizacion', name: 'Señalización', tip: 'Señaliza, comprueba espejos y ángulo muerto antes de salir del carril.' },
      { id: 'ade_observacion', name: 'Observación del entorno', tip: 'Vigila el tráfico contrario, incorporaciones, ciclistas y peatones durante todo el adelantamiento.' },
      { id: 'ade_permitir', name: 'Permitir el adelantamiento', tip: 'Facilita el adelantamiento cuando te alcancen y sea seguro hacerlo.' },
      { id: 'ade_derecha', name: 'Adelantar por la derecha', tip: 'No adelantes por la derecha salvo en los supuestos permitidos; extrema la precaución.' }
    ]
  },
  {
    id: 'peatones',
    name: 'Paso de Peatones',
    short: 'Peatones',
    skills: [
      { id: 'pas_observacion', name: 'Observación', tip: 'Detecta peatones y su intención antes de llegar al paso.' },
      { id: 'pas_posicion', name: 'Posición', tip: 'Aproxímate sin invadir el paso y con visibilidad suficiente.' },
      { id: 'pas_ejecucion', name: 'Ejecución', tip: 'Cede el paso y detente con suavidad, sin frenazos bruscos.' }
    ]
  },
  {
    id: 'ciclistas',
    name: 'Ciclistas y Peatones',
    short: 'Ciclistas',
    skills: [
      { id: 'cic_observacion', name: 'Observación', tip: 'Vigila ciclistas, peatones y usuarios vulnerables en todo el entorno.' },
      { id: 'cic_posicion', name: 'Posición', tip: 'Colócate de forma que dejes espacio suficiente para sus trayectorias.' },
      { id: 'cic_senalizacion', name: 'Señalización', tip: 'Señaliza tus maniobras y asegúrate de que te han visto.' },
      { id: 'cic_velocidad', name: 'Velocidad', tip: 'Reduce la velocidad al acercarte a ciclistas y peatones.' },
      { id: 'cic_sep_lateral', name: 'Separación lateral', tip: 'Deja el margen lateral necesario y no los adelantes sin visibilidad.' }
    ]
  },
  {
    id: 'est_linea',
    name: 'Estacionamiento en Línea',
    short: 'Est. línea',
    skills: [
      { id: 'eli_senalizacion', name: 'Señalización', tip: 'Señaliza la maniobra de estacionamiento y comprueba el entorno.' },
      { id: 'eli_ejecucion', name: 'Ejecución', tip: 'Alinea el vehículo con la línea y corrige con movimientos suaves.' },
      { id: 'eli_tiempo', name: 'Tiempo Máximo (2min)', tip: 'Completa el estacionamiento dentro del tiempo máximo de 2 minutos.' }
    ]
  },
  {
    id: 'est_bateria',
    name: 'Estacionamiento en Batería',
    short: 'Est. batería',
    skills: [
      { id: 'eba_senalizacion', name: 'Señalización', tip: 'Señaliza la maniobra y comprueba que el espacio está libre.' },
      { id: 'eba_ejecucion', name: 'Ejecución', tip: 'Usa referencias de giro y controla los laterales al entrar.' },
      { id: 'eba_tiempo', name: 'Tiempo Máximo (2min)', tip: 'Completa el estacionamiento dentro del tiempo máximo de 2 minutos.' }
    ]
  },
  {
    id: 'est_oblicuo',
    name: 'Estacionamiento en Oblicuo',
    short: 'Est. oblicuo',
    skills: [
      { id: 'eob_senalizacion', name: 'Señalización', tip: 'Señaliza la maniobra y comprueba el espacio y los vehículos cercanos.' },
      { id: 'eob_ejecucion', name: 'Ejecución', tip: 'Ajusta el ángulo de entrada y comprueba los extremos del vehículo.' },
      { id: 'eob_tiempo', name: 'Tiempo Máximo (2min)', tip: 'Completa el estacionamiento dentro del tiempo máximo de 2 minutos.' }
    ]
  }
];
const SKILLS = [];
CATEGORIES.forEach((cat) => {
  cat.skills.forEach((skill) => {
    SKILLS.push(Object.assign({}, skill, { cat: cat.id, catName: cat.name }));
  });
});
const SKILL_MAP = new Map(SKILLS.map((s) => [s.id, s]));

/* Equivalencias con el catálogo anterior: conserva las notas de las
   evaluaciones ya guardadas al migrar a las nuevas habilidades. */
const LEGACY_SKILLS = {
  espejos: 'pro_observacion',
  angulomuerto: 'lat_observacion',
  senalizacion: 'car_senalizacion',
  anticipacion: 'glo_anticipacion',
  distancia: 'pro_sep_frontal',
  incorporacion: 'inc_ejecucion',
  posicion: 'pro_carril',
  velocidad: 'pro_vel_adaptada',
  prioridades: 'obs_ceda',
  glorietas: 'glo_observacion',
  cruces: 'int_observacion',
  adelantamiento: 'ade_observacion',
  carril: 'car_ejecucion',
  estacionamiento: 'eba_ejecucion',
  paralelo: 'eli_ejecucion',
  sentido: 'cs_ejecucion',
  salida: 'inc_ejecucion',
  senales: 'obs_verticales',
  semaforos: 'obs_semaforos',
  marcas: 'obs_marcas',
  limites: 'pro_vel_maxima',
  preventiva: 'pro_observacion',
  vulnerables: 'cic_observacion'
};

const TYPES = {
  circulacion: { label: 'Circulación', short: 'Circulación', color: 'blue', icon: 'car' },
  maniobras: { label: 'Maniobras', short: 'Maniobras', color: 'amber', icon: 'target' }
};

const PERMITS = ['B', 'A1', 'A2', 'A', 'AM', 'C', 'C1', 'D', 'D1', 'B+E', 'C+E', 'D+E', 'CAP', 'ADR', 'Otro'];

