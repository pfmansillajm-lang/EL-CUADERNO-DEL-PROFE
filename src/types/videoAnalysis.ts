export type AnalysisConfidence = 'alta' | 'media' | 'baja';

export type AnalysisDetailMode = 'standard' | 'detailed';

export interface AnalyzedActivitySegment {
  id: string;
  /** Nombre propuesto para la actividad */
  title: string;
  /** Resumen breve de lo detectado */
  shortDescription: string;
  /** Objetivo principal */
  objective: string;
  /** Objetivos secundarios (solo si se identifican) */
  secondaryObjectives: string;
  /** Descripción completa */
  description: string;
  /** Organización espacial y de jugadores */
  organization: string;
  /** Desarrollo paso a paso */
  stepByStep: string;
  /** Cantidad aproximada de participantes */
  participants: string;
  /** Espacio de trabajo */
  space: string;
  /** Materiales visibles o mencionados */
  materials: string;
  /** Consignas visibles o audibles */
  cues: string;
  /** Duración aproximada */
  duration: string;
  series: string;
  repetitions: string;
  workTime: string;
  restTime: string;
  intensity: string;
  variants: string;
  progressions: string;
  adaptations: string;
  /** Qué se observó/escuchó realmente */
  observedFacts: string;
  /** Qué fue interpretado o inferido por la IA */
  aiInterpretations: string;
  /** Autor o creador visible/mencionado si se pudo identificar */
  detectedCreator: string;
  /** Marca de tiempo de inicio (MM:SS) */
  startTime: string;
  /** Marca de tiempo de finalización (MM:SS) */
  endTime: string;
  /** Nivel de confianza */
  confidence: AnalysisConfidence;
  /** Posibles categorías sugeridas (se cruzan con las de Mi Biblioteca) */
  suggestedCategories: string[];
  /** Estado local de edición del entrenador (no sobrescrito al reanalizar otros) */
  selected?: boolean;
  userEdited?: boolean;
}

export interface VideoAnalysisResult {
  analysisMode: 'uploaded-video' | 'youtube-url';
  sourceUrl: string;
  platform: string;
  videoSummary: string;
  audioOrTextNotes: string;
  limitationsNote: string;
  detectedCreator: string;
  estimatedTotalDuration: string;
  activities: AnalyzedActivitySegment[];
}

export interface VideoAnalysisErrorResponse {
  error: string;
  code?:
    | 'MISSING_API_KEY'
    | 'PLATFORM_ACCESS_RESTRICTED'
    | 'URL_INVALID'
    | 'VIDEO_TOO_LARGE'
    | 'UNSUPPORTED_FORMAT'
    | 'QUOTA_EXCEEDED'
    | 'UPSTREAM_ERROR'
    | 'EMPTY_ANALYSIS';
  platform?: string;
  sourceUrl?: string;
  canUploadFileInstead?: boolean;
}
