import { Season } from '../types/domain';
import {
  DayActivityType,
  LoadLevel,
  MicrocycleDay,
  PlannerMicrocycle,
  PlannerSession,
  PlannerSessionBlock,
  SessionBlockKind,
} from '../types/planner';
import { BUILDER_LIMITS, createBuilderId } from '../services/plannerBuilderRepository';
import { PLANNER_LIMITS } from '../services/plannerRepository';

export const ALSINA_2027_PDF_URL =
  '/assets/aistudio/Pretemporada_Alsina_2027___Microciclo_Estructurado_ea54f220.pdf';

export const ALSINA_2027_DOC_FILENAME =
  'Pretemporada_Alsina_2027___Microciclo_Estructurado_ea54f220.pdf';

export const ALSINA_2027_NOTES_MARKER =
  'Fuente documental: Pretemporada Alsina 2027 · Microciclo Estructurado (PLAN-ALSI-2.html)';

export const ALSINA_2027_GENERAL_OBJECTIVES =
  'Pretemporada Alsina · Planificación 2027. Microciclo Estructurado con Anclaje MD · Debut: Domingo 24 de enero de 2027. 7 Semanas · 4 Sesiones / Semana (90–120 min) · Primera División Amateur (23–30 jugadores · 18–25 años).';

export const ALSINA_2027_COMPETITIONS = 'Debut: Domingo 24 de enero de 2027';

export const ALSINA_2027_PERIOD_LABEL = '7 semanas · Pretemporada 2027';

export interface AlsinaWeekSpec {
  number: number;
  name: string;
  phaseLabel: string;
  startDate: string; // Lunes
  endDate: string; // Domingo
  volumeText: string;
  intensityText: string;
  loadDistribution: string;
  objective: string;
  priorityQualities: string;
  controlIndicator: string;
  notesExtra?: string;
  dayNotesByOffset?: Partial<Record<number, string>>;
  sundayIsDebut?: boolean;
}

export interface AlsinaDayTemplate {
  offsetFromMonday: number; // 1=Mar, 2=Mié, 4=Vie, 5=Sáb, 6=Dom
  anchor: 'MD-5' | 'MD-4' | 'MD-2' | 'MD-1' | 'MD';
  weekdayLabel: string;
  phaseName: string;
  durationRange: string;
  relativeLoad: string;
  loadLevel: LoadLevel;
  activityType: DayActivityType;
  focus: string;
  objectives: string;
  createSession: boolean;
}

export interface AlsinaBlockTemplate {
  name: string;
  kind: SessionBlockKind;
  durationMinutes: number; // Punto medio confirmado por el entrenador
  originalRange: string;
  objective: string;
}

export interface AlsinaPhysicalParamSpec {
  quality: string;
  load1RM: string;
  velocityPower: string;
  idealMoment: string;
  trainingForms: string;
}

/** Tabla 4 del PDF (páginas 2–3): Parámetros técnicos por cualidad física */
export const ALSINA_2027_PHYSICAL_PARAMS: AlsinaPhysicalParamSpec[] = [
  {
    quality: 'Fuerza Máxima (Q4)',
    load1RM: '70–100% (pesado: 80–95%)',
    velocityPower: '0–0,5 m/s (<0,75 m/s) / Mín. 90% pot.',
    idealMoment: 'Pretemporada y MD-4/MD-3',
    trainingForms: 'Pesas libres, barra hexagonal, máquinas',
  },
  {
    quality: 'Fuerza Explosiva / Velocidad (Q3)',
    load1RM: '20–70%',
    velocityPower: '>0,75 m/s / Mín. 90% pot.',
    idealMoment: 'Últimos microciclos prep. y MD-2/MD-1',
    trainingForms: 'Cargas ligeras, saltos, balones medicinales, sprint',
  },
  {
    quality: 'Resistencia a la Fuerza Explosiva',
    load1RM: '30–50%',
    velocityPower: '80–90% pot. máx.',
    idealMoment: 'Periodo competitivo (Dirigida / Especial)',
    trainingForms: 'Multisaltos, circuitos con acciones técnicas y tiro',
  },
  {
    quality: 'Calidad tisular / Tendón (Q2)',
    load1RM: 'Moderada',
    velocityPower: 'Tempos lentos (5-5-5-1) / Isométricos 15–20 s',
    idealMoment: 'Mínimo 2 días antes del partido',
    trainingForms: 'Sentadilla goblet, prensa lenta, isometrías',
  },
];

/** Tabla 3 del PDF (página 2): Estructura interna de sesión (4 bloques, punto medio 18/25/45/13) */
export const ALSINA_2027_SESSION_BLOCKS: AlsinaBlockTemplate[] = [
  {
    name: 'Entrada en calor / Activación',
    kind: 'entrada-en-calor',
    durationMinutes: 18,
    originalRange: '15–20 min',
    objective:
      'Movilidad articular, activación neuromuscular/preventiva y técnica básica con balón.',
  },
  {
    name: 'Bloque Principal A',
    kind: 'principal',
    durationMinutes: 25,
    originalRange: '20–30 min',
    objective:
      'Con SNC fresco: fuerza preventiva/máxima en Días 1–2; velocidad/aceleración en Días 3–4.',
  },
  {
    name: 'Bloque Principal B',
    kind: 'principal',
    durationMinutes: 45,
    originalRange: '35–55 min',
    objective:
      'Rondos, posesiones, juegos reducidos o situaciones tácticas según el carácter del día.',
  },
  {
    name: 'Vuelta a la calma',
    kind: 'vuelta-a-la-calma',
    durationMinutes: 13,
    originalRange: '10–15 min',
    objective: 'Descarga, movilidad pasiva/asistida y registro rápido de RPE.',
  },
];

/** Suma de los 4 bloques de referencia (18 + 25 + 45 + 13 = 101 min) */
export const ALSINA_2027_REFERENCE_SESSION_MINUTES = ALSINA_2027_SESSION_BLOCKS.reduce(
  (sum, b) => sum + b.durationMinutes,
  0
);

/** Tabla 2 del PDF (página 2): Semana tipo con anclaje MD (4 sesiones + referencia domingo MD) */
export const ALSINA_2027_DAILY_TEMPLATES: AlsinaDayTemplate[] = [
  {
    offsetFromMonday: 1,
    anchor: 'MD-5',
    weekdayLabel: 'Martes',
    phaseName: 'Estimuladora (Inicio)',
    durationRange: '90–105 min',
    relativeLoad: '70–80%',
    loadLevel: 'media',
    activityType: 'entrenamiento',
    focus: 'General + Dirigida',
    objectives:
      'General + Dirigida: Activación preventiva, fuerza general/resistencia (calidad tisular y tren inferior) y acondicionamiento aeróbico con balón.',
    createSession: true,
  },
  {
    offsetFromMonday: 2,
    anchor: 'MD-4',
    weekdayLabel: 'Miércoles',
    phaseName: 'Adquisición (Pico de Carga)',
    durationRange: '95–120 min',
    relativeLoad: '80–90%',
    loadLevel: 'alta',
    activityType: 'entrenamiento',
    focus: 'Dirigida + Especial',
    objectives:
      'Dirigida + Especial: Pico neuromuscular y metabólico. Fuerza explosiva/máxima o circuitos de fuerza especial, seguido de juegos reducidos intensos (HIIT/RSA integrado).',
    createSession: true,
  },
  {
    offsetFromMonday: 4,
    anchor: 'MD-2',
    weekdayLabel: 'Viernes',
    phaseName: 'Optimizadora (Velocidad)',
    durationRange: '75–90 min',
    relativeLoad: '55–65%',
    loadLevel: 'media',
    activityType: 'entrenamiento',
    focus: 'Especial (Velocidad)',
    objectives:
      'Especial: Baja volumen, mantiene especificidad. Aceleraciones, cambios de dirección, exposición controlada a >95% Vmax con pausas amplias y acciones tácticas colectivas.',
    createSession: true,
  },
  {
    offsetFromMonday: 5,
    anchor: 'MD-1',
    weekdayLabel: 'Sábado',
    phaseName: 'Optimizadora / Tapering',
    durationRange: '45–60 min',
    relativeLoad: '30–40%',
    loadLevel: 'baja',
    activityType: 'entrenamiento',
    focus: 'Especial + Competitiva',
    objectives:
      'Especial + Competitiva: Activación neuromuscular de bajo volumen y alta intención, repaso táctico final, balón parado (ABP) y vuelta a la calma.',
    createSession: true,
  },
  {
    offsetFromMonday: 6,
    anchor: 'MD',
    weekdayLabel: 'Domingo',
    phaseName: 'Referencia MD',
    durationRange: '20 min + Partido',
    relativeLoad: '100%',
    loadLevel: 'libre',
    activityType: 'descanso',
    focus: 'Referencia competición MD (sin sesión)',
    objectives:
      'Referencia MD sin sesión de entrenamiento. (Debut oficial confirmado el Domingo 24/01/2027).',
    createSession: false,
  },
];

/** Tabla 1 del PDF (página 1): 7 semanas exactas de lunes a domingo */
export const ALSINA_2027_WEEKS: AlsinaWeekSpec[] = [
  {
    number: 1,
    name: 'Semana 1 — Preparatorio I (Adaptación)',
    phaseLabel: 'Fase Preparatoria',
    startDate: '2026-12-07',
    endDate: '2026-12-13',
    volumeText: '65–75%',
    intensityText: 'Baja–Moderada',
    loadDistribution: 'Vol: 65–75% | Int: Baja–Moderada',
    objective:
      'Evaluaciones iniciales (pre-test), técnica de fuerza y reacondicionamiento general.',
    priorityQualities: 'Fuerza preventiva, movilidad articular, base aeróbica general.',
    controlIndicator: 'Ejecución técnica y tolerancia al volumen.',
  },
  {
    number: 2,
    name: 'Semana 2 — Preparatorio II (Base Integrada)',
    phaseLabel: 'Fase Preparatoria',
    startDate: '2026-12-14',
    endDate: '2026-12-20',
    volumeText: '75–85%',
    intensityText: 'Moderada–Progresiva',
    loadDistribution: 'Vol: 75–85% | Int: Moderada–Progresiva',
    objective: 'Consolidar base tisular y volumen aeróbico intermitente con balón.',
    priorityQualities: 'Fuerza resistencia, core, resistencia aeróbica (SSG 4v4–6v6).',
    controlIndicator: 'RPE de sesión y disponibilidad del plantel.',
  },
  {
    number: 3,
    name: 'Semana 3 — Transformación Dirigida I (Navidad)',
    phaseLabel: 'Fase Transformación Dirigida',
    startDate: '2026-12-21',
    endDate: '2026-12-27',
    volumeText: '75–85%',
    intensityText: 'Media–Alta',
    loadDistribution: 'Vol: 75–85% | Int: Media–Alta',
    objective:
      'Elevar capacidad de trabajo específica y tolerancia a aceleraciones/desaceleraciones.',
    priorityQualities: 'Fuerza máxima base, potencia aeróbica (HIIT integrado).',
    controlIndicator: 'Distancia a alta velocidad (HSR >19,8 km/h).',
    notesExtra:
      'Semana festiva (Navidad): viernes 25/12 mantenido en posición MD-2 con nota de feriado, sin reprogramación automática.',
    dayNotesByOffset: {
      4: 'Feriado: Navidad (25/12/2026). Mantenido en posición MD-2 sin reprogramación automática.',
    },
  },
  {
    number: 4,
    name: 'Semana 4 — Transformación Dirigida II (Año Nuevo)',
    phaseLabel: 'Fase Transformación Dirigida',
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    volumeText: '80–90%',
    intensityText: 'Alta',
    loadDistribution: 'Vol: 80–90% | Int: Alta',
    objective:
      'Mantener carga condicional en semana festiva y sumar primeros estímulos de velocidad.',
    priorityQualities:
      'Fuerza explosiva, resistencia a la fuerza rápida, sprints controlados.',
    controlIndicator: 'RPE semanal y recuperación entre sesiones.',
    notesExtra:
      'Semana festiva (Año Nuevo): viernes 01/01 mantenido en posición MD-2 con nota de feriado, sin reprogramación automática.',
    dayNotesByOffset: {
      4: 'Feriado: Año Nuevo (01/01/2027). Mantenido en posición MD-2 sin reprogramación automática.',
    },
  },
  {
    number: 5,
    name: 'Semana 5 — Adquisición / Pico de Carga',
    phaseLabel: 'Fase Adquisición / Especial',
    startDate: '2027-01-04',
    endDate: '2027-01-10',
    volumeText: 'Baja 15% (literal del PDF)',
    intensityText: 'Máxima',
    loadDistribution: 'Vol: Baja 15% (literal del PDF) | Int: Máxima',
    objective:
      'Alcanzar demandas físicas de partido y sostener esfuerzos repetidos bajo fatiga.',
    priorityQualities: 'Fuerza máxima/potencia, RST/RSA, presión y transiciones.',
    controlIndicator: 'Sprints >25 km/h y FC en tareas integradas.',
    notesExtra:
      'Nota literal del PDF: el volumen indica "Baja 15%" (no especifica si refiere a reducción relativa respecto a Semana 4).',
  },
  {
    number: 6,
    name: 'Semana 6 — Transformación Especial',
    phaseLabel: 'Fase Adquisición / Especial',
    startDate: '2027-01-11',
    endDate: '2027-01-17',
    volumeText: 'Medio–Bajo',
    intensityText: 'Alta / Específica',
    loadDistribution: 'Vol: Medio–Bajo | Int: Alta / Específica',
    objective:
      'Transferencia al modelo de juego en campo principal, amistoso exigente y balón parado.',
    priorityQualities: 'Velocidad gestual (>95% Vmax), táctica colectiva y ABP.',
    controlIndicator: 'Calidad de ejecución bajo fatiga.',
    dayNotesByOffset: {
      6: 'Referencia MD sin sesión. Nota PDF: semana incluye "amistoso exigente" sin día/horario confirmado.',
    },
  },
  {
    number: 7,
    name: 'Semana 7 — Competitivo / Tapering',
    phaseLabel: 'Fase Competitiva / Tapering',
    startDate: '2027-01-18',
    endDate: '2027-01-24',
    volumeText: 'Descenso progresivo',
    intensityText: 'Máxima especificidad',
    loadDistribution: 'Vol: Descenso progresivo | Int: Máxima especificidad',
    objective:
      'Disipar fatiga acumulada, afinar velocidad de reacción y llegar fresco al debut (24/01).',
    priorityQualities:
      'Activación neuromuscular, velocidad aláctica (pausas amplias), estrategia.',
    controlIndicator: 'Bienestar diario y frescura pre-partido.',
    sundayIsDebut: true,
    dayNotesByOffset: {
      6: 'Debut oficial (24/01/2027). 20 min + Partido · Carga 100%. Post-partido: MD+1 regenerativo suave si se entrena; MD+2 descanso total.',
    },
  },
];

export function addDaysIso(isoDate: string, days: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function isAlsina2027Project(season: Season | null | undefined): boolean {
  if (!season) return false;
  const name = `${season.name} ${season.periodLabel}`.toLowerCase();
  return name.includes('alsina') || (name.includes('pretemporada') && name.includes('2027'));
}

export function buildAlsina2027NotesBlock(): string {
  const lines = [
    ALSINA_2027_NOTES_MARKER,
    `Archivo: ${ALSINA_2027_DOC_FILENAME}`,
    `Ruta: ${ALSINA_2027_PDF_URL}`,
    '',
    'Parámetros técnicos por cualidad física (Tabla 4 del PDF):',
    ...ALSINA_2027_PHYSICAL_PARAMS.map(
      (p) =>
        `• ${p.quality} | Carga (% 1RM): ${p.load1RM} | Vel./Pot.: ${p.velocityPower} | Momento ideal: ${p.idealMoment} | Formas: ${p.trainingForms}`
    ),
  ];
  return lines.join('\n');
}

export interface SessionImportItem {
  anchor: AlsinaDayTemplate['anchor'];
  weekdayLabel: string;
  date: string;
  durationRange: string;
  relativeLoad: string;
  status: 'create' | 'skip';
  reason?: string;
  payload: Omit<PlannerSession, 'id' | 'microcycleId' | 'order' | 'createdAt' | 'updatedAt'>;
}

export interface WeekImportItem {
  spec: AlsinaWeekSpec;
  status: 'create' | 'skip';
  reason?: string;
  days: MicrocycleDay[];
  microPayload: Omit<PlannerMicrocycle, 'id' | 'order' | 'createdAt' | 'updatedAt'>;
  sessions: SessionImportItem[];
}

export interface AlsinaImportPlan {
  hasSeasonUpdates: boolean;
  seasonPatchSummary: string[];
  updatedSeason: Season;
  weeks: WeekImportItem[];
  weeksToCreate: number;
  weeksToSkip: number;
  sessionsToCreate: number;
  sessionsToSkip: number;
}

function buildReferenceBlocks(): PlannerSessionBlock[] {
  return ALSINA_2027_SESSION_BLOCKS.map((b, idx) => ({
    id: createBuilderId('blk'),
    name: b.name,
    kind: b.kind,
    durationMinutes: b.durationMinutes,
    objective: b.objective,
    notes: `Rango PDF: ${b.originalRange}`,
    tasks: [],
    order: idx,
  }));
}

export function buildAlsina2027ImportPlan(
  season: Season,
  existingMicros: PlannerMicrocycle[],
  existingSessions: PlannerSession[],
  ownerId: string
): AlsinaImportPlan {
  // 1. Season patch (solo completa vacíos o anexa sin sobrescribir ni duplicar)
  const seasonPatchSummary: string[] = [];
  let startDate = season.startDate || '';
  let endDate = season.endDate || '';
  let periodLabel = season.periodLabel || '';
  let competitions = season.competitions || '';
  let generalObjectives = season.generalObjectives || '';
  let notes = season.notes || '';

  if (!startDate.trim()) {
    startDate = '2026-12-07';
    seasonPatchSummary.push('Fecha de inicio: 07/12/2026');
  }
  if (!endDate.trim()) {
    endDate = '2027-01-24';
    seasonPatchSummary.push('Fecha de fin: 24/01/2027');
  }
  if (!periodLabel.trim()) {
    periodLabel = ALSINA_2027_PERIOD_LABEL.slice(0, PLANNER_LIMITS.periodLabel);
    seasonPatchSummary.push(`Período: ${periodLabel}`);
  }
  if (!competitions.trim()) {
    competitions = ALSINA_2027_COMPETITIONS;
    seasonPatchSummary.push(`Competencia: ${competitions}`);
  }
  if (!generalObjectives.includes('Microciclo Estructurado con Anclaje MD')) {
    generalObjectives = generalObjectives.trim()
      ? `${generalObjectives.trim()}\n\n${ALSINA_2027_GENERAL_OBJECTIVES}`
      : ALSINA_2027_GENERAL_OBJECTIVES;
    generalObjectives = generalObjectives.slice(0, PLANNER_LIMITS.notes);
    seasonPatchSummary.push('Objetivos generales del encabezado del PDF');
  }
  if (!notes.includes(ALSINA_2027_NOTES_MARKER)) {
    const notesBlock = buildAlsina2027NotesBlock();
    notes = notes.trim() ? `${notes.trim()}\n\n${notesBlock}` : notesBlock;
    notes = notes.slice(0, PLANNER_LIMITS.notes);
    seasonPatchSummary.push(
      'Tabla de parámetros técnicos por cualidad física (Q4, Q3, Resistencia a la Fuerza Explosiva, Q2) y referencia al PDF original'
    );
  }

  const updatedSeason: Season = {
    ...season,
    startDate,
    endDate,
    periodLabel,
    competitions,
    generalObjectives,
    notes,
  };

  // 2. Microciclos y sesiones con verificación estricta de duplicados / no sobrescritura
  const existingMicroByNumber = new Map<number, PlannerMicrocycle>();
  const existingMicroByStartDate = new Map<string, PlannerMicrocycle>();
  for (const m of existingMicros) {
    existingMicroByNumber.set(m.number, m);
    if (m.startDate) existingMicroByStartDate.set(m.startDate, m);
  }

  const existingSessionDates = new Set<string>();
  for (const s of existingSessions) {
    if (s.date) existingSessionDates.add(s.date);
  }

  const weeks: WeekImportItem[] = [];
  let weeksToCreate = 0;
  let weeksToSkip = 0;
  let sessionsToCreate = 0;
  let sessionsToSkip = 0;

  for (const spec of ALSINA_2027_WEEKS) {
    const matchedMicro =
      existingMicroByNumber.get(spec.number) ?? existingMicroByStartDate.get(spec.startDate);

    const days: MicrocycleDay[] = ALSINA_2027_DAILY_TEMPLATES.map((tpl, idx) => {
      const date = addDaysIso(spec.startDate, tpl.offsetFromMonday);
      const customNote = spec.dayNotesByOffset?.[tpl.offsetFromMonday];
      const isDebutSunday = tpl.anchor === 'MD' && Boolean(spec.sundayIsDebut);
      return {
        id: createBuilderId('day'),
        label: `${tpl.weekdayLabel} (${tpl.anchor})`,
        date,
        activityType: isDebutSunday ? 'partido' : tpl.activityType,
        startTime: '',
        endTime: '',
        focus: isDebutSunday ? 'Competición (Debut)' : tpl.focus,
        loadLevel: isDebutSunday ? 'alta' : tpl.loadLevel,
        notes: [
          tpl.phaseName,
          `Duración ref.: ${tpl.durationRange}`,
          `Carga relativa: ${tpl.relativeLoad}`,
          customNote || '',
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, BUILDER_LIMITS.notes),
        order: idx,
      };
    });

    const controlNotes = [
      `Indicador de control: ${spec.controlIndicator}`,
      spec.notesExtra || '',
      `Fuente: ${ALSINA_2027_DOC_FILENAME}`,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, BUILDER_LIMITS.notes);

    const microPayload: WeekImportItem['microPayload'] = {
      ownerId,
      clubId: season.clubId,
      teamId: season.teamId,
      seasonId: season.id,
      parentNodeId: '', // Opción B: directa en la temporada
      number: spec.number,
      name: spec.name.slice(0, BUILDER_LIMITS.name),
      periodLabel: spec.phaseLabel.slice(0, BUILDER_LIMITS.periodLabel),
      startDate: spec.startDate,
      endDate: spec.endDate,
      physicalObjectives:
        `${spec.objective}\nCualidades prioritarias: ${spec.priorityQualities}`.slice(
          0,
          BUILDER_LIMITS.sectionText
        ),
      technicalObjectives: '',
      tacticalObjectives: '',
      complementaryObjectives: `Indicador de control: ${spec.controlIndicator}`.slice(
        0,
        BUILDER_LIMITS.sectionText
      ),
      loadDistribution: spec.loadDistribution.slice(0, BUILDER_LIMITS.loadDistribution),
      matchInfo: spec.sundayIsDebut
        ? 'Debut oficial: Domingo 24/01/2027 (20 min + Partido · Carga 100%). Post-partido: MD+1 regenerativo suave si se entrena; MD+2 descanso total.'
        : '',
      notes: controlNotes,
      days,
      referenceDocIds: [],
      collapsed: false,
    };

    const weekSkipReason = matchedMicro
      ? matchedMicro.number === spec.number
        ? `Ya existe un microciclo con número ${spec.number} («${matchedMicro.name}»). No se sobrescribe.`
        : `Ya existe un microciclo con fecha inicial ${spec.startDate} («${matchedMicro.name}»). No se sobrescribe.`
      : undefined;

    if (weekSkipReason) {
      weeksToSkip += 1;
    } else {
      weeksToCreate += 1;
    }

    const sessions: SessionImportItem[] = ALSINA_2027_DAILY_TEMPLATES.filter(
      (tpl) => tpl.createSession
    ).map((tpl) => {
      const date = addDaysIso(spec.startDate, tpl.offsetFromMonday);
      const customNote = spec.dayNotesByOffset?.[tpl.offsetFromMonday];
      let status: 'create' | 'skip' = 'create';
      let reason: string | undefined;

      if (weekSkipReason) {
        status = 'skip';
        reason = 'Omitida para no alterar la semana existente.';
      } else if (existingSessionDates.has(date)) {
        status = 'skip';
        reason = `Ya existe una sesión en la fecha ${date}. No se duplica.`;
      }

      if (status === 'skip') {
        sessionsToSkip += 1;
      } else {
        sessionsToCreate += 1;
      }

      const sessionNotes = [
        `Fase del microciclo: ${tpl.phaseName}`,
        `Duración diaria PDF: ${tpl.durationRange} (bloques en punto medio = ${ALSINA_2027_REFERENCE_SESSION_MINUTES} min)`,
        `Carga relativa PDF: ${tpl.relativeLoad}`,
        customNote || '',
        `Fuente: ${ALSINA_2027_DOC_FILENAME}`,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, BUILDER_LIMITS.notes);

      return {
        anchor: tpl.anchor,
        weekdayLabel: tpl.weekdayLabel,
        date,
        durationRange: tpl.durationRange,
        relativeLoad: tpl.relativeLoad,
        status,
        reason,
        payload: {
          ownerId,
          clubId: season.clubId,
          teamId: season.teamId,
          seasonId: season.id,
          parentNodeId: '', // Opción B: directa dentro del microciclo de la temporada
          name: `S${spec.number} · ${tpl.weekdayLabel} (${tpl.anchor}) — ${tpl.phaseName}`.slice(
            0,
            BUILDER_LIMITS.name
          ),
          date,
          schedule: '',
          durationMinutes: ALSINA_2027_REFERENCE_SESSION_MINUTES,
          objectives: tpl.objectives.slice(0, BUILDER_LIMITS.objectives),
          physicalContent: spec.priorityQualities.slice(0, BUILDER_LIMITS.sectionText),
          technicalContent: '',
          tacticalContent: '',
          plannedIntensity: `Carga relativa ${tpl.relativeLoad} · ${spec.intensityText}`.slice(
            0,
            BUILDER_LIMITS.shortField
          ),
          volume: `Rango PDF: ${tpl.durationRange} · Sem.: ${spec.volumeText}`.slice(
            0,
            BUILDER_LIMITS.shortField
          ),
          notes: sessionNotes,
          blocks: [], // Se regeneran con IDs frescos al persistir
          referenceDocIds: [],
        },
      };
    });

    weeks.push({
      spec,
      status: weekSkipReason ? 'skip' : 'create',
      reason: weekSkipReason,
      days,
      microPayload,
      sessions,
    });
  }

  return {
    hasSeasonUpdates: seasonPatchSummary.length > 0,
    seasonPatchSummary,
    updatedSeason,
    weeks,
    weeksToCreate,
    weeksToSkip,
    sessionsToCreate,
    sessionsToSkip,
  };
}

export function createFreshBlocksForImport(): PlannerSessionBlock[] {
  return buildReferenceBlocks();
}

export function createFreshDaysForImport(days: MicrocycleDay[]): MicrocycleDay[] {
  return days.map((d, idx) => ({
    ...d,
    id: createBuilderId('day'),
    order: idx,
  }));
}
