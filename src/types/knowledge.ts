export type KnowledgeGroup = 'original' | 'elaborado';

export type OriginalSubtype =
  | 'libro-capitulo'
  | 'articulo-cientifico'
  | 'investigacion'
  | 'manual-tecnico'
  | 'documento-pdf'
  | 'material-academico'
  | 'enlace-web';

export type ElaboratedSubtype =
  | 'apunte-personal'
  | 'resumen-notebooklm'
  | 'guia-estudio'
  | 'sintesis'
  | 'comparacion-autores'
  | 'conclusion-personal'
  | 'ia-revisado';

export type DocumentSubtype = OriginalSubtype | ElaboratedSubtype;

export interface DocumentPageChunk {
  page: number; // 1-indexed when known (PDF pages or logical sections)
  text: string;
}

export interface DocumentFileRef {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storage: 'indexeddb';
}

export interface DocumentVersionEntry {
  version: number;
  updatedAt: string;
  changeNote: string;
  file: DocumentFileRef | null;
  pages: DocumentPageChunk[];
  plainText: string;
}

export interface KnowledgeDocument {
  id: string;
  ownerId: string;
  group: KnowledgeGroup;
  subtype: DocumentSubtype;
  title: string;
  author: string;
  year: string;
  publisher: string;
  sport: string;
  sourceUrl: string;
  /** Nombre del cuaderno de Google NotebookLM de procedencia (cuando aplica) */
  notebookLmOrigin: string;
  /** Fecha de importación desde NotebookLM si corresponde */
  importedFromNotebookLmAt?: string;
  /** Carpeta opcional (puede ser subcarpeta) */
  folderId: string | null;
  /** Categorías / temáticas múltiples */
  categoryIds: string[];
  tags: string[];
  /** IDs de documentos relacionados (fuentes originales o apuntes derivados) */
  relatedDocumentIds: string[];
  /** Observaciones personales del entrenador */
  notes: string;
  /** Archivo original inmutable guardado en IndexedDB */
  file: DocumentFileRef | null;
  /** Texto extraído separado por páginas (para citas verificables) */
  pages: DocumentPageChunk[];
  /** Texto plano concatenado */
  plainText: string;
  /** Número de página real disponible (true para PDFs paginados) */
  hasRealPagination: boolean;
  /** Huella SHA-256 para evitar duplicados */
  contentHash: string;
  /** Versión actual (arranca en 1) */
  version: number;
  /** Versiones anteriores preservadas sin sobrescribir el original */
  previousVersions: DocumentVersionEntry[];
  /** Origen de persistencia: Google Drive + Firestore, solo índice en la nube o solo IndexedDB local */
  storageBackend?: 'drive' | 'cloud-indexed' | 'local';
  /** Metadatos del archivo original en Google Drive (cuando está vinculado) */
  driveFileId?: string;
  driveFileName?: string;
  driveMimeType?: string;
  driveWebViewLink?: string;
  driveModifiedTime?: string;
  driveSizeBytes?: number;
  /** Cantidad de páginas y fragmentos indexados en Firestore (permite carga diferida) */
  pageCount?: number;
  chunkCount?: number;
  /** Advertencia persistente de extracción (ej. PDF escaneado que requiere OCR o .doc binario antiguo) */
  extractionWarning?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface KnowledgeCategory {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface PlanningBibliographySelection {
  id: string;
  label: string;
  notes: string;
  createdAt: string;
  documents: Array<{
    id: string;
    title: string;
    author: string;
    year: string;
    group: KnowledgeGroup;
    subtype: DocumentSubtype;
    notebookLmOrigin: string;
    version: number;
  }>;
}

export type KnowledgeQueryMode = 'standard' | 'comparison';

export type EvidenceType = 'cita-textual' | 'parafrasis';

export interface KnowledgeCitation {
  documentId: string;
  title: string;
  author: string;
  group: KnowledgeGroup;
  page: number | null;
  excerpt: string;
  note: string;
  evidenceType?: EvidenceType;
}

export interface ComparisonCitationRef {
  documentId: string;
  title: string;
  author: string;
  group: KnowledgeGroup;
  page: number | null;
  evidenceType: EvidenceType;
  excerpt: string;
}

export interface ComparisonFindingItem {
  topic: string;
  statement: string;
  references: ComparisonCitationRef[];
}

export interface ComparisonDifferencePosition {
  documentId: string;
  title: string;
  author: string;
  group: KnowledgeGroup;
  page: number | null;
  evidenceType: EvidenceType;
  position: string;
  excerpt: string;
}

export interface ComparisonDifferenceItem {
  dimension: string;
  summary: string;
  positions: ComparisonDifferencePosition[];
}

export interface ComparisonUniqueItem {
  documentId: string;
  title: string;
  author: string;
  group: KnowledgeGroup;
  page: number | null;
  topic: string;
  description: string;
  evidenceType: EvidenceType;
  excerpt: string;
}

export interface ComparisonPracticeItem {
  title: string;
  application: string;
  groundedIn: ComparisonCitationRef[];
}

export type UncomparableStatus =
  | 'falta-en-ambos'
  | 'falta-en-uno'
  | 'fragmento-parcial'
  | 'sin-ocr';

export interface ComparisonUncomparableItem {
  dimension: string;
  reason: string;
  status: UncomparableStatus;
}

export interface DocumentCoverageMeta {
  id: string;
  title: string;
  author: string;
  group: KnowledgeGroup;
  pageCount: number;
  indexedPages: number;
  sentPages: number;
  coverageRatio: number;
  isLikelyScannedNoOcr: boolean;
  extractionWarning?: string;
  detectedSections: string[];
  axesFoundCount?: number;
  axesMissing?: string[];
}

export interface KnowledgeComparisonReport {
  coincidences: ComparisonFindingItem[];
  differences: ComparisonDifferenceItem[];
  uniqueAspects: ComparisonUniqueItem[];
  practicalApplications: ComparisonPracticeItem[];
  uncomparableAspects: ComparisonUncomparableItem[];
  analyzedDimensions: string[];
  retrievalWarnings: string[];
}

export interface KnowledgeQueryTimings {
  parseAndValidateMs?: number;
  contextBuildMs?: number;
  geminiCallMs?: number;
  postProcessMs?: number;
  totalServerMs?: number;
  modelUsed?: string;
  fallbackUsed?: boolean;
  excerptsSent?: number;
  promptChars?: number;
  hydrationMs?: number;
  cacheHits?: number;
  firestoreReads?: number;
  excerptSelectionMs?: number;
  totalClientMs?: number;
  passesExecuted?: number;
  expandedNeighborPages?: number;
  totalIndexedPages?: number;
}

export interface KnowledgeAiQueryResponse {
  mode?: KnowledgeQueryMode;
  answerSummary: string;
  originalSourceFindings: KnowledgeCitation[];
  elaboratedNotesFindings: KnowledgeCitation[];
  aiSynthesis: string;
  insufficientEvidenceWarning: string;
  consultedDocumentsCount: number;
  consultedDocumentIds: string[];
  comparison?: KnowledgeComparisonReport;
  documentCoverage?: DocumentCoverageMeta[];
  timings?: KnowledgeQueryTimings;
}

export interface KnowledgeQueryHistoryDocRef {
  id: string;
  title: string;
  author: string;
  year: string;
  group: KnowledgeGroup;
  subtype: DocumentSubtype;
  driveFileId?: string;
  driveWebViewLink?: string;
}

export interface KnowledgeQueryHistoryEntry {
  id: string;
  ownerId: string;
  question: string;
  mode: KnowledgeQueryMode;
  scopeLabel: string;
  answerPreview: string;
  insufficientEvidenceWarning: string;
  consultedDocumentsCount: number;
  selectedDocumentIds: string[];
  selectedDocuments: KnowledgeQueryHistoryDocRef[];
  response: KnowledgeAiQueryResponse;
  createdAt: string;
}

export interface KnowledgeSearchMatch {
  document: KnowledgeDocument;
  page: number | null;
  excerpt: string;
  score: number;
}

export const ORIGINAL_SUBTYPE_LABELS: Record<OriginalSubtype, string> = {
  'libro-capitulo': 'Libro o capítulo',
  'articulo-cientifico': 'Artículo científico',
  investigacion: 'Investigación',
  'manual-tecnico': 'Manual técnico',
  'documento-pdf': 'Documento PDF',
  'material-academico': 'Material académico',
  'enlace-web': 'Enlace web',
};

export const ELABORATED_SUBTYPE_LABELS: Record<ElaboratedSubtype, string> = {
  'apunte-personal': 'Apunte personal',
  'resumen-notebooklm': 'Resumen de NotebookLM',
  'guia-estudio': 'Guía de estudio',
  sintesis: 'Explicación y síntesis',
  'comparacion-autores': 'Comparación entre autores',
  'conclusion-personal': 'Conclusión personal',
  'ia-revisado': 'Elaborado con IA y revisado',
};

export const ALL_SUBTYPE_LABELS: Record<DocumentSubtype, string> = {
  ...ORIGINAL_SUBTYPE_LABELS,
  ...ELABORATED_SUBTYPE_LABELS,
};

export const KNOWLEDGE_GROUP_LABELS: Record<KnowledgeGroup, string> = {
  original: 'Fuente original',
  elaborado: 'Conocimiento elaborado',
};
