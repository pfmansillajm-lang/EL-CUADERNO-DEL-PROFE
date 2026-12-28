/**
 * Modelos de datos para la Etapa 2A del módulo PLANIFICADOR:
 * Constructor flexible (piezas tipo rompecabezas), Microciclos operativos y Sesiones.
 * Mantiene compatibilidad total con los tipos de Etapa 1 en src/types/domain.ts.
 */

export type PlanNodeKind =
  | 'macrociclo'
  | 'etapa'
  | 'periodo'
  | 'bloque'
  | 'mesociclo'
  | 'semana'
  | 'microciclo'
  | 'personalizado';

export const PLAN_NODE_KIND_LABELS: Record<PlanNodeKind, string> = {
  macrociclo: 'Macrociclo',
  etapa: 'Etapa',
  periodo: 'Período',
  bloque: 'Bloque',
  mesociclo: 'Mesociclo',
  semana: 'Semana',
  microciclo: 'Microciclo',
  personalizado: 'Personalizado',
};

export interface PlanNode {
  id: string;
  ownerId: string;
  clubId: string;
  teamId: string;
  seasonId: string;
  /** "" si es pieza raíz dentro de la temporada, o el ID de otro PlanNode contenedor */
  parentId: string;
  nodeKind: PlanNodeKind;
  /** Nombre editable del nivel (ej.: "Subperíodo", "Fase", "Semana", "Bloque") */
  customLabel: string;
  name: string;
  description: string;
  objectives: string;
  startDate: string;
  endDate: string;
  order: number;
  collapsed: boolean;
  notes: string;
  /** Vínculo preparado (solo lectura) con fuentes seleccionadas de Bibliografía */
  referenceDocIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type DayActivityType = 'entrenamiento' | 'descanso' | 'partido' | 'evaluacion';
export type LoadLevel = 'libre' | 'recuperacion' | 'baja' | 'media' | 'alta';

export const DAY_ACTIVITY_LABELS: Record<DayActivityType, string> = {
  entrenamiento: 'Entrenamiento',
  descanso: 'Descanso',
  partido: 'Partido',
  evaluacion: 'Evaluación',
};

export const LOAD_LEVEL_LABELS: Record<LoadLevel, string> = {
  libre: 'Libre',
  recuperacion: 'Recuperación',
  baja: 'Baja',
  media: 'Media',
  alta: 'Alta',
};

export interface MicrocycleDay {
  id: string;
  /** Etiqueta libre elegida por el entrenador (ej.: "Lunes", "Día 1", "Sábado AM") */
  label: string;
  date: string;
  activityType: DayActivityType;
  startTime: string;
  endTime: string;
  focus: string;
  loadLevel: LoadLevel;
  notes: string;
  order: number;
}

export interface PlannerMicrocycle {
  id: string;
  ownerId: string;
  clubId: string;
  teamId: string;
  seasonId: string;
  /** "" si cuelga directo de la temporada, o ID de un PlanNode contenedor */
  parentNodeId: string;
  order: number;
  number: number;
  name: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  physicalObjectives: string;
  technicalObjectives: string;
  tacticalObjectives: string;
  complementaryObjectives: string;
  loadDistribution: string;
  matchInfo: string;
  notes: string;
  days: MicrocycleDay[];
  referenceDocIds: string[];
  collapsed: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SessionBlockKind =
  | 'entrada-en-calor'
  | 'principal'
  | 'complementario'
  | 'vuelta-a-la-calma'
  | 'personalizado';

export const SESSION_BLOCK_KIND_LABELS: Record<SessionBlockKind, string> = {
  'entrada-en-calor': 'Entrada en calor',
  principal: 'Parte principal',
  complementario: 'Parte complementaria',
  'vuelta-a-la-calma': 'Vuelta a la calma',
  personalizado: 'Personalizado',
};

export interface PlannerSessionTask {
  id: string;
  name: string;
  objective: string;
  description: string;
  duration: string;
  setsReps: string;
  rest: string;
  players: string;
  space: string;
  materials: string;
  intensity: string;
  notes: string;
  /** Referencia opcional preparada para vincular ejercicios de Mi Biblioteca sin mutarlos */
  originLibraryItemId: string;
  order: number;
}

export interface PlannerSessionBlock {
  id: string;
  name: string;
  kind: SessionBlockKind;
  durationMinutes: number;
  objective: string;
  notes: string;
  tasks: PlannerSessionTask[];
  order: number;
}

export interface PlannerSession {
  id: string;
  ownerId: string;
  clubId: string;
  teamId: string;
  seasonId: string;
  /** "" si es sesión directa dentro de un bloque/temporada, o ID de PlannerMicrocycle */
  microcycleId: string;
  /** ID del PlanNode contenedor cuando microcycleId está vacío (o sincronizado con el microciclo) */
  parentNodeId: string;
  order: number;
  name: string;
  date: string;
  schedule: string;
  durationMinutes: number;
  objectives: string;
  physicalContent: string;
  technicalContent: string;
  tacticalContent: string;
  plannedIntensity: string;
  volume: string;
  notes: string;
  blocks: PlannerSessionBlock[];
  referenceDocIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PlannerBuilderSnapshot {
  nodes: PlanNode[];
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
}

export interface StructurePreset {
  id: string;
  label: string;
  description: string;
  items: Array<{
    kind: PlanNodeKind;
    customLabel: string;
    name: string;
    withMicrocycle?: boolean;
  }>;
}

export const STRUCTURE_PRESETS: StructurePreset[] = [
  {
    id: 'bloque-semana-sesion',
    label: 'Bloque → Semana',
    description: 'Ágil para pretemporadas cortas o ciclos semanales directos.',
    items: [
      { kind: 'bloque', customLabel: 'Bloque', name: 'Bloque 1', withMicrocycle: true },
    ],
  },
  {
    id: 'etapa-microciclo-sesion',
    label: 'Etapa → Microciclo',
    description: 'Enfoque directo por etapas operativas de preparación o competencia.',
    items: [
      { kind: 'etapa', customLabel: 'Etapa', name: 'Etapa 1', withMicrocycle: true },
    ],
  },
  {
    id: 'macro-meso-micro',
    label: 'Macro → Meso → Micro',
    description: 'Estructura clásica de periodización con tres niveles encadenados.',
    items: [
      { kind: 'macrociclo', customLabel: 'Macrociclo', name: 'Macrociclo 1' },
      { kind: 'mesociclo', customLabel: 'Mesociclo', name: 'Mesociclo 1', withMicrocycle: true },
    ],
  },
];

export const DEFAULT_SESSION_BLOCK_PRESETS: Array<{
  kind: SessionBlockKind;
  name: string;
  durationMinutes: number;
}> = [
  { kind: 'entrada-en-calor', name: 'Entrada en calor', durationMinutes: 15 },
  { kind: 'principal', name: 'Parte principal', durationMinutes: 45 },
  { kind: 'complementario', name: 'Parte complementaria', durationMinutes: 15 },
  { kind: 'vuelta-a-la-calma', name: 'Vuelta a la calma', durationMinutes: 10 },
];
