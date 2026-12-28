import { AuthorshipType } from './domain';

export type ResourceKind = 'ejercicio' | 'enlace' | 'imagen' | 'video';

export type ResourceStatus = 'pendiente' | 'analizado' | 'utilizado';

export type HandoffTarget =
  | 'planificador'
  | 'pizarra'
  | 'preparacion-fisica'
  | 'documento';

export interface LibraryCategory {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface LibraryMediaRef {
  id: string;
  kind: 'image' | 'video';
  name: string;
  mimeType: string;
  sizeBytes: number;
  storage: 'indexeddb';
}

export interface LibraryItem {
  id: string;
  ownerId: string;
  resourceKind: ResourceKind;
  title: string;
  sport: 'fútbol';
  objective: string;
  description: string;
  organization: string;
  players: string;
  ageOrCategory: string;
  duration: string;
  materials: string;
  intensity: string;
  space: string;
  sourceUrl: string;
  media: LibraryMediaRef | null;
  notes: string;
  authorOrSource: string;
  authorship: AuthorshipType;
  createdAt: string;
  updatedAt: string;
  status: ResourceStatus;
  favorite: boolean;
  categoryIds: string[];
  tags: string[];

  /* Campos opcionales para fichas enriquecidas o extraídas con IA de videos */
  secondaryObjectives?: string;
  cues?: string;
  series?: string;
  repetitions?: string;
  workTime?: string;
  restTime?: string;
  variants?: string;
  progressions?: string;
  adaptations?: string;
  platform?: string;
  startTime?: string;
  endTime?: string;
  analysisOrigin?: 'manual' | 'ia-video';
  analysisConfidence?: 'alta' | 'media' | 'baja';
  observedFacts?: string;
  aiInterpretations?: string;
  responsibleCoach?: string;
  originLibraryId?: string;
}

export interface LibraryHandoffCopy {
  id: string;
  originLibraryId: string;
  target: HandoffTarget;
  createdAt: string;
  /** Copia independiente y editable destinada al módulo seleccionado */
  snapshot: Omit<LibraryItem, 'id'> & {
    originLibraryId: string;
    isEditableCopy: true;
  };
}

export interface LibraryFilterState {
  search: string;
  objective: string;
  categoryId: string;
  players: string;
  materials: string;
  duration: string;
  ageOrCategory: string;
  status: '' | ResourceStatus;
  onlyFavorites: boolean;
}

export const EMPTY_LIBRARY_FILTERS: LibraryFilterState = {
  search: '',
  objective: '',
  categoryId: '',
  players: '',
  materials: '',
  duration: '',
  ageOrCategory: '',
  status: '',
  onlyFavorites: false,
};

export const RESOURCE_KIND_LABELS: Record<ResourceKind, string> = {
  ejercicio: 'Ficha manual',
  enlace: 'Enlace externo',
  imagen: 'Imagen',
  video: 'Video propio',
};

export const RESOURCE_STATUS_LABELS: Record<ResourceStatus, string> = {
  pendiente: 'Pendiente de analizar',
  analizado: 'Analizado',
  utilizado: 'Utilizado',
};

export const HANDOFF_TARGET_LABELS: Record<
  HandoffTarget,
  { label: string; description: string }
> = {
  planificador: {
    label: 'Planificador',
    description: 'Preparar una copia editable para incorporar en una futura sesión o microciclo.',
  },
  pizarra: {
    label: 'Pizarra de Fútbol',
    description: 'Preparar una copia como base para graficar la tarea en la futura pizarra.',
  },
  'preparacion-fisica': {
    label: 'Preparación Física',
    description: 'Preparar una copia para integrarla en futuras rutinas o circuitos.',
  },
  documento: {
    label: 'Borrador de documento',
    description: 'Preparar una copia para incluir en futuras exportaciones PDF o informes.',
  },
};
