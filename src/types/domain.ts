/**
 * Modelos de dominio centrales de EL CUADERNO DEL PROFE.
 * Diseñados para escalar hacia Firebase Auth, Firestore, Cloud Storage
 * y servicios de IA del lado del servidor sin rehacer la interfaz.
 */

export type RouteId =
  | 'inicio'
  | 'mi-biblioteca'
  | 'bibliografia'
  | 'planificador'
  | 'preparacion-fisica'
  | 'pizarra'
  | 'asistente'
  | 'perfil';

export type ModuleId = Exclude<RouteId, 'inicio' | 'perfil'>;

export type AuthorshipType = 'original' | 'adaptado' | 'externo';

export type CoverStyle = 'editorial-oscuro' | 'campo-verde' | 'minimal-claro';

export interface ExportBranding {
  /** Texto que aparece como firma automática en documentos, rutinas y pizarras */
  signatureLine: string;
  /** Leyenda o lema breve al pie de la firma */
  signatureCaption: string;
  /** Título principal de portada */
  coverTitle: string;
  /** Subtítulo institucional o contexto en portada */
  coverSubtitle: string;
  /** Estilo visual de la portada para futuras exportaciones PDF */
  coverStyle: CoverStyle;
  /** Activar o desactivar marca de agua en documentos y pizarras */
  watermarkEnabled: boolean;
  /** Texto de marca de agua */
  watermarkText: string;
  /** Opacidad de la marca de agua (0.04 a 0.28) */
  watermarkOpacity: number;
  /** Etiqueta de autoría predeterminada al crear nuevo material */
  defaultAuthorship: AuthorshipType;
  /** Mostrar sello de autoría en exportaciones */
  showAuthorshipLabel: boolean;
}

export interface CoachProfile {
  id: string;
  fullName: string;
  specialty: string;
  activeClub: string;
  activeSeason: string;
  categoriesSummary: string;
  licenseNumber: string;
  email: string;
  phone: string;
  location: string;
  bio: string;
  /** Data URL opcional (o futura URL en Cloud Storage) para fotografía o logotipo */
  avatarDataUrl: string | null;
  /** Preferencia visual cuando hay imagen: retrato circular o escudo/logotipo */
  avatarDisplayMode: 'foto' | 'logo';
  /** Solo el propietario puede modificar las planificaciones originales */
  ownerOnlyEditing: boolean;
  /** Permite en futuras etapas compartir vistas de solo consulta con el cuerpo técnico */
  allowReadOnlyStaffSharing: boolean;
  branding: ExportBranding;
  updatedAt: string;
}

export interface ModuleCapability {
  id: string;
  title: string;
  description: string;
  details: string[];
  exportConnection: string;
}

export interface ModuleDefinition {
  id: Exclude<RouteId, 'inicio' | 'perfil' | 'asistente'>;
  index: string;
  name: string;
  shortName: string;
  tagline: string;
  summary: string;
  purpose: string;
  plannedStage: string;
  capabilities: ModuleCapability[];
  dataModelPreview: string[];
  exportExampleLabel: string;
  authorshipNote: string;
}

/* --------------------------------------------------------------------------
 * Contratos del módulo Planificador
 * Jerarquía: Club → Equipo → Temporada → Microciclo → Sesión → Bloques y ejercicios
 * -------------------------------------------------------------------------- */

export type TeamModality = 'futbol-11' | 'futbol-7' | 'futbol-5';
export type TeamLevel = 'formativo' | 'amateur' | 'competitivo' | 'otro';
export type SeasonPhase = 'pretemporada' | 'competencia' | 'transicion';
export type SeasonStageKind =
  | 'pretemporada'
  | 'competencia'
  | 'transicion'
  | 'receso'
  | 'otro';

export const TEAM_MODALITY_LABELS: Record<TeamModality, string> = {
  'futbol-11': 'Fútbol 11',
  'futbol-7': 'Fútbol 7',
  'futbol-5': 'Fútbol 5',
};

export const TEAM_LEVEL_LABELS: Record<TeamLevel, string> = {
  formativo: 'Formativo',
  amateur: 'Amateur',
  competitivo: 'Competitivo',
  otro: 'Otro',
};

export const SEASON_PHASE_LABELS: Record<SeasonPhase, string> = {
  pretemporada: 'Pretemporada',
  competencia: 'Competencia',
  transicion: 'Transición',
};

export const SEASON_STAGE_KIND_LABELS: Record<SeasonStageKind, string> = {
  pretemporada: 'Pretemporada',
  competencia: 'Competencia',
  transicion: 'Transición',
  receso: 'Receso',
  otro: 'Otro',
};

export interface Club {
  id: string;
  ownerId: string;
  name: string;
  shortName?: string;
  logoUrl?: string;
  locality: string;
  province: string;
  address?: string;
  sport: string;
  notes: string;
  active: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  clubId: string;
  ownerId: string;
  name: string;
  ageRange?: string;
  notes?: string;
  isCustom: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Team {
  id: string;
  clubId: string;
  categoryId: string;
  categoryName: string;
  ownerId: string;
  name: string;
  birthYearOrAgeRange: string;
  modality: TeamModality;
  level: TeamLevel;
  levelDetail?: string;
  coachingStaff: string;
  approxPlayers: number;
  notes: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SeasonStage {
  id: string;
  name: string;
  kind: SeasonStageKind;
  startDate: string;
  endDate: string;
  objective: string;
  order: number;
}

export interface Season {
  id: string;
  clubId: string;
  teamId: string;
  categoryId: string;
  ownerId: string;
  name: string;
  periodLabel: string;
  phase: SeasonPhase;
  startDate: string;
  endDate?: string;
  generalObjectives: string;
  competitions: string;
  stages: SeasonStage[];
  notes: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/* Contratos base preparados para próximas etapas (Microciclos, Sesiones y Bloques) */

export interface Microcycle {
  id: string;
  ownerId: string;
  clubId: string;
  teamId: string;
  seasonId: string;
  stageId?: string;
  number: number;
  name: string;
  startDate: string;
  endDate: string;
  objective: string;
  loadFocus?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionExerciseRef {
  id: string;
  title: string;
  durationMinutes?: number;
  players?: string;
  materials?: string;
  instructions?: string;
  originLibraryId?: string;
  authorship: AuthorshipType;
  sourceAttribution?: string;
}

export interface SessionBlock {
  id: string;
  name: string;
  kind: 'entrada-en-calor' | 'principal' | 'complementario' | 'vuelta-a-la-calma' | 'otro';
  durationMinutes: number;
  objective: string;
  exercises: SessionExerciseRef[];
  order: number;
}

export interface TrainingSession {
  id: string;
  ownerId: string;
  seasonId: string;
  microcycleId?: string;
  teamId?: string;
  clubId?: string;
  date: string;
  title: string;
  objective: string;
  durationMinutes?: number;
  materials?: string;
  blocks?: SessionBlock[];
  referenceSelectionIds?: string[];
  authorship: AuthorshipType;
  sourceAttribution?: string;
  readOnlyShareEnabled: boolean;
}

export interface AuthoredAssetBase {
  id: string;
  ownerId: string;
  title: string;
  authorship: AuthorshipType;
  sourceReference?: string;
  createdAt: string;
  updatedAt: string;
}
