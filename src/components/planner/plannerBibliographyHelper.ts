import {
  KnowledgeAiQueryResponse,
  KnowledgeCitation,
  KnowledgeDocument,
  PlanningBibliographySelection,
} from '../../types/knowledge';
import { LibraryItem } from '../../types/library';
import {
  hydrateDocumentsWithCloudChunksDetailed,
  listCloudDocuments,
  listCloudSelections,
} from '../../services/cloudKnowledgeRepository';
import { queryKnowledgeWithAi, tokenizeQuery } from '../../services/knowledgeClient';

export interface PlanningContextInfo {
  level: 'proyecto' | 'etapa' | 'semana' | 'sesion';
  title: string;
  objectives?: string;
  physicalContent?: string;
  technicalContent?: string;
  tacticalContent?: string;
  notes?: string;
}

export interface GroundedActivitySuggestion {
  item: LibraryItem;
  score: number;
  matchedTerms: string[];
  goalExplanation: string;
  rationale: string;
  backingCitation: KnowledgeCitation | null;
}

export const MAX_CONTEXTUAL_QUERY_DOCS = 10;
const MAX_QUESTION_CHARS = 600;
const STOP_WORDS = new Set([
  'para', 'como', 'con', 'del', 'las', 'los', 'una', 'uno', 'que', 'por', 'sobre',
  'este', 'esta', 'estos', 'estas', 'sin', 'entre', 'cada', 'desde', 'hasta', 'muy',
  'mas', 'menos', 'segun', 'trabajo', 'sesion', 'semana', 'objetivo', 'objetivos',
  'contenido', 'contenidos', 'entrenamiento', 'ejercicio', 'actividad', 'bloque',
  'fisico', 'fisica', 'tecnico', 'tecnica', 'tactico', 'tactica',
]);

function extractKeyTerms(text: string): string[] {
  const tokens = tokenizeQuery(text);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of tokens) {
    if (tok.length < 4 || STOP_WORDS.has(tok) || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

export interface BibliographyCatalogResult {
  documents: KnowledgeDocument[];
  selections: PlanningBibliographySelection[];
}

/**
 * Cache de metadatos por sesión de usuario (solo metadatos, CERO chunks)
 * para evitar lecturas repetidas al abrir distintos editores.
 */
const catalogCache = new Map<
  string,
  { loadedAt: number; result: BibliographyCatalogResult }
>();
const CATALOG_TTL_MS = 60_000;

export function invalidatePlannerBibliographyCatalogCache(uid?: string): void {
  if (uid) catalogCache.delete(uid);
  else catalogCache.clear();
}

export async function loadBibliographyCatalogOnDemand(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<BibliographyCatalogResult> {
  const cached = catalogCache.get(uid);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.loadedAt < CATALOG_TTL_MS
  ) {
    return cached.result;
  }

  const [documents, selections] = await Promise.all([
    listCloudDocuments(uid),
    listCloudSelections(uid),
  ]);
  const result = { documents, selections };
  catalogCache.set(uid, { loadedAt: Date.now(), result });
  return result;
}

/**
 * Construye una pregunta contextual acotada (≤600 caracteres) a partir de la semana/sesión.
 * No inventa objetivos ni datos que no existan en el contexto recibido.
 */
export function buildContextualBibliographyQuestion(
  context: PlanningContextInfo,
  customQuestion?: string
): string {
  const levelLabel =
    context.level === 'proyecto'
      ? 'proyecto'
      : context.level === 'etapa'
        ? 'etapa'
        : context.level === 'semana'
          ? 'semana'
          : 'sesión';

  const parts: string[] = [];
  const trimmedCustom = String(customQuestion ?? '').trim();

  if (trimmedCustom) {
    parts.push(trimmedCustom);
  } else {
    parts.push(
      `Qué respaldo metodológico y criterios prácticos aportan estos documentos para planificar esta ${levelLabel}?`
    );
  }

  const ctxDetails = [
    context.title?.trim() ? `Contexto (${levelLabel}): ${context.title.trim()}` : '',
    context.objectives?.trim() ? `Objetivos: ${context.objectives.trim()}` : '',
    context.physicalContent?.trim() ? `Físico: ${context.physicalContent.trim()}` : '',
    context.technicalContent?.trim() ? `Técnico: ${context.technicalContent.trim()}` : '',
    context.tacticalContent?.trim() ? `Táctico: ${context.tacticalContent.trim()}` : '',
  ]
    .filter(Boolean)
    .join('. ');

  if (ctxDetails) {
    parts.push(ctxDetails);
  }

  return parts.join('\n').slice(0, MAX_QUESTION_CHARS);
}

/**
 * Hidrata los chunks SOLO de los documentos seleccionados (bajo demanda)
 * y reutiliza queryKnowledgeWithAi (/api/bibliography/query).
 */
export async function runContextualBibliographyQuery(params: {
  uid: string;
  selectedDocuments: KnowledgeDocument[];
  context: PlanningContextInfo;
  customQuestion?: string;
}): Promise<KnowledgeAiQueryResponse> {
  const question = buildContextualBibliographyQuestion(
    params.context,
    params.customQuestion
  );

  const targetDocuments = params.selectedDocuments.slice(0, MAX_CONTEXTUAL_QUERY_DOCS);

  const hydration = await hydrateDocumentsWithCloudChunksDetailed(
    params.uid,
    targetDocuments,
    targetDocuments.length
  );

  return queryKnowledgeWithAi({
    mode: 'standard',
    question,
    documents: hydration.documents,
    hydrationMeta: {
      hydrationMs: hydration.hydrationMs,
      cacheHits: hydration.cacheHits,
      firestoreReads: hydration.firestoreReads,
    },
  });
}

/**
 * Propone actividades existentes en Mi Biblioteca en función de:
 * - objetivos y contenidos de la sesión/semana
 * - citas reales recuperadas desde la bibliografía (si hubo consulta)
 *
 * Nunca inventa actividades, autores, títulos, páginas ni citas.
 * Solo devuelve coincidencias reales y exige confirmación explícita del entrenador.
 */
export function suggestGroundedActivities(params: {
  libraryItems: LibraryItem[];
  context: PlanningContextInfo;
  aiResponse?: KnowledgeAiQueryResponse | null;
  maxResults?: number;
}): GroundedActivitySuggestion[] {
  const maxResults = params.maxResults ?? 6;
  if (params.libraryItems.length === 0) return [];

  const contextText = [
    params.context.title,
    params.context.objectives,
    params.context.physicalContent,
    params.context.technicalContent,
    params.context.tacticalContent,
  ]
    .filter(Boolean)
    .join(' ');

  const contextTerms = extractKeyTerms(contextText);

  const allCitations: KnowledgeCitation[] = [
    ...(params.aiResponse?.originalSourceFindings ?? []),
    ...(params.aiResponse?.elaboratedNotesFindings ?? []),
  ];

  const scored: GroundedActivitySuggestion[] = [];

  for (const item of params.libraryItems) {
    const itemText = [
      item.title,
      item.objective,
      item.secondaryObjectives,
      item.description,
      item.cues,
      item.tags.join(' '),
      item.intensity,
    ]
      .filter(Boolean)
      .join(' ');
    const itemTermsSet = new Set(extractKeyTerms(itemText));
    const itemTextLower = itemText.toLowerCase();

    const matchedContextTerms = contextTerms.filter(
      (term) => itemTermsSet.has(term) || itemTextLower.includes(term)
    );

    // Buscar si alguna cita REAL recuperada menciona términos compartidos con esta actividad
    let bestCitation: KnowledgeCitation | null = null;
    let bestCitationOverlap = 0;

    for (const cit of allCitations) {
      const citText = `${cit.excerpt} ${cit.note}`.toLowerCase();
      let overlap = 0;
      for (const term of itemTermsSet) {
        if (term.length >= 4 && citText.includes(term)) overlap += 1;
      }
      if (overlap > bestCitationOverlap) {
        bestCitationOverlap = overlap;
        bestCitation = cit;
      }
    }

    const totalScore = matchedContextTerms.length * 2 + bestCitationOverlap;
    if (totalScore === 0) continue;

    const goalExplanation =
      item.objective?.trim() ||
      item.secondaryObjectives?.trim() ||
      'Sin objetivo cargado en la ficha original de Mi Biblioteca.';

    const rationaleParts: string[] = [];
    if (matchedContextTerms.length > 0) {
      rationaleParts.push(
        `Coincide con los términos del contexto: ${matchedContextTerms.slice(0, 5).join(', ')}.`
      );
    }
    if (bestCitation && bestCitationOverlap > 0) {
      const pageLabel = bestCitation.page ? `pág. ${bestCitation.page}` : 'sin pág. indicada';
      rationaleParts.push(
        `Relación encontrada en «${bestCitation.title}» (${pageLabel}).`
      );
    } else if (params.aiResponse) {
      rationaleParts.push(
        'Coincide con los objetivos de planificación; sin respaldo textual directo en los fragmentos bibliográficos recuperados.'
      );
    }

    scored.push({
      item,
      score: totalScore,
      matchedTerms: matchedContextTerms.slice(0, 6),
      goalExplanation,
      rationale: rationaleParts.join(' '),
      backingCitation: bestCitation && bestCitationOverlap > 0 ? bestCitation : null,
    });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, maxResults);
}
