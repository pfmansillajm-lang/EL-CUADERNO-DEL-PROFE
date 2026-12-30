import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Library,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  KnowledgeAiQueryResponse,
  KnowledgeCitation,
  KnowledgeDocument,
  PlanningBibliographySelection,
} from '../../types/knowledge';
import { LibraryItem } from '../../types/library';
import { PlannerSessionBlock } from '../../types/planner';
import { BUILDER_LIMITS } from '../../services/plannerBuilderRepository';
import { libraryRepository } from '../../services/libraryRepository';
import {
  GroundedActivitySuggestion,
  MAX_CONTEXTUAL_QUERY_DOCS,
  PlanningContextInfo,
  loadBibliographyCatalogOnDemand,
  runContextualBibliographyQuery,
  suggestGroundedActivities,
} from './plannerBibliographyHelper';

interface PlannerBibliographyPanelProps {
  cloudUid: string | null;
  referenceDocIds: string[];
  onChangeReferenceDocIds: (nextIds: string[]) => void;
  context: PlanningContextInfo;
  /** Opcional: solo en sesiones para permitir incorporar sugerencias de Mi Biblioteca a un bloque */
  sessionBlocks?: PlannerSessionBlock[];
  onAcceptLibrarySuggestion?: (blockId: string, item: LibraryItem) => void;
  compact?: boolean;
}

function CitationCard({ citation }: { citation: KnowledgeCitation }) {
  return (
    <div className="rounded-lg border border-[#E0E5E2] bg-white p-2.5 space-y-1 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-[#131B18] leading-snug">
          {citation.title}
          {citation.author ? (
            <span className="font-normal text-[#43504B]"> — {citation.author}</span>
          ) : null}
        </p>
        <span className="font-mono text-[10.5px] text-[#14532D] shrink-0">
          {citation.page ? `Pág. ${citation.page}` : 'Sin página'}
        </span>
      </div>
      {citation.excerpt && (
        <div className="border-l-2 border-[#C4D9CC] pl-2 space-y-0.5">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[#66756F]">
            Extracto / referencia de la fuente
          </p>
          <p className="text-[11px] text-[#43504B] leading-relaxed">{citation.excerpt}</p>
        </div>
      )}
      {citation.note && (
        <p className="text-[11px] text-[#66756F] leading-snug">{citation.note}</p>
      )}
    </div>
  );
}

export function PlannerBibliographyPanel({
  cloudUid,
  referenceDocIds,
  onChangeReferenceDocIds,
  context,
  sessionBlocks,
  onAcceptLibrarySuggestion,
  compact = false,
}: PlannerBibliographyPanelProps) {
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [selections, setSelections] = useState<PlanningBibliographySelection[]>([]);

  // Selector de documentos
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | 'original' | 'elaborado'>('all');

  // Consulta contextual con IA
  const [aiOpen, setAiOpen] = useState(false);
  const [customQuestion, setCustomQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResponse, setAiResponse] = useState<KnowledgeAiQueryResponse | null>(null);
  const [lastQuerySignature, setLastQuerySignature] = useState('');
  const [limitNotice, setLimitNotice] = useState('');

  // Sugerencias de actividades desde Mi Biblioteca (solo sesiones)
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const [suggestions, setSuggestions] = useState<GroundedActivitySuggestion[] | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [targetBlockByItem, setTargetBlockByItem] = useState<Record<string, string>>({});

  const currentQuerySignature = useMemo(
    () =>
      JSON.stringify({
        refs: referenceDocIds,
        level: context.level,
        title: context.title,
        objectives: context.objectives ?? '',
        physical: context.physicalContent ?? '',
        technical: context.technicalContent ?? '',
        tactical: context.tacticalContent ?? '',
      }),
    [
      referenceDocIds,
      context.level,
      context.title,
      context.objectives,
      context.physicalContent,
      context.technicalContent,
      context.tacticalContent,
    ]
  );

  const aiResponseIsStale = Boolean(aiResponse && lastQuerySignature !== currentQuerySignature);

  const docsById = useMemo(() => {
    const map = new Map<string, KnowledgeDocument>();
    for (const d of documents) map.set(d.id, d);
    return map;
  }, [documents]);

  const ensureCatalogLoaded = async (forceRefresh = false): Promise<KnowledgeDocument[]> => {
    if (!cloudUid) {
      setCatalogError(
        'Conectá tu cuenta de Google en el Planificador para acceder a los documentos de tu Biblioteca de conocimiento.'
      );
      return [];
    }
    setCatalogLoading(true);
    setCatalogError('');
    try {
      const res = await loadBibliographyCatalogOnDemand(cloudUid, { forceRefresh });
      setDocuments(res.documents);
      setSelections(res.selections);
      setCatalogLoaded(true);
      return res.documents;
    } catch (err) {
      setCatalogError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el catálogo de la Biblioteca de conocimiento.'
      );
      return [];
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleOpenSelector = async () => {
    setSelectorOpen(true);
    if (!catalogLoaded && !catalogLoading) {
      await ensureCatalogLoaded(false);
    }
  };

  const handleOpenAi = async () => {
    setAiOpen(true);
    if (!catalogLoaded && !catalogLoading && cloudUid) {
      await ensureCatalogLoaded(false);
    }
  };

  const toggleDocId = (docId: string) => {
    setLimitNotice('');
    if (referenceDocIds.includes(docId)) {
      onChangeReferenceDocIds(referenceDocIds.filter((id) => id !== docId));
      return;
    }
    if (referenceDocIds.length >= BUILDER_LIMITS.maxRefs) {
      setLimitNotice(
        `Alcanzaste el límite de ${BUILDER_LIMITS.maxRefs} documentos vinculados en este nivel. Quitá alguno antes de agregar otro.`
      );
      return;
    }
    onChangeReferenceDocIds([...referenceDocIds, docId]);
  };

  const applySelectionSet = (sel: PlanningBibliographySelection) => {
    setLimitNotice('');
    const merged = [...referenceDocIds];
    let skipped = 0;
    for (const d of sel.documents) {
      if (merged.includes(d.id)) continue;
      if (merged.length < BUILDER_LIMITS.maxRefs) {
        merged.push(d.id);
      } else {
        skipped += 1;
      }
    }
    if (skipped > 0) {
      setLimitNotice(
        `Se alcanzó el límite de ${BUILDER_LIMITS.maxRefs} documentos vinculados; ${skipped} documento(s) de la selección no se agregaron.`
      );
    }
    onChangeReferenceDocIds(merged);
  };

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (groupFilter !== 'all' && doc.group !== groupFilter) return false;
      if (!q) return true;
      const haystack = [doc.title, doc.author, doc.year, doc.publisher, doc.tags.join(' ')]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [documents, search, groupFilter]);

  const handleRunAiQuery = async () => {
    if (!cloudUid) {
      setAiError('Conectá tu cuenta de Google para consultar tu bibliografía con IA.');
      return;
    }

    setAiBusy(true);
    setAiError('');
    try {
      const availableDocs = catalogLoaded ? documents : await ensureCatalogLoaded(false);
      // Priorizamos los documentos vinculados; si no hay ninguno vinculado, avisamos explícitamente
      const linkedDocs = referenceDocIds
        .map((id) => availableDocs.find((d) => d.id === id))
        .filter((d): d is KnowledgeDocument => Boolean(d));

      if (linkedDocs.length === 0) {
        setAiError(
          'Vinculá primero al menos un documento de tu Biblioteca de conocimiento para fundamentar la consulta contextual.'
        );
        return;
      }

      const response = await runContextualBibliographyQuery({
        uid: cloudUid,
        selectedDocuments: linkedDocs,
        context,
        customQuestion,
      });
      setAiResponse(response);
      setLastQuerySignature(currentQuerySignature);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la consulta contextual con IA.'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleGenerateActivitySuggestions = async () => {
    setSuggestionsBusy(true);
    setSuggestionsError('');
    setDismissedIds(new Set());
    try {
      const items = await libraryRepository.listItems();
      if (items.length === 0) {
        setSuggestions([]);
        setSuggestionsError(
          'No hay ejercicios guardados en Mi Biblioteca en este dispositivo (IndexedDB local).'
        );
        return;
      }
      const next = suggestGroundedActivities({
        libraryItems: items,
        context,
        aiResponse,
        maxResults: 6,
      });
      setSuggestions(next);
      if (next.length === 0) {
        setSuggestionsError(
          'Ninguna actividad de Mi Biblioteca coincide con los objetivos o palabras clave actuales. Podés editar los objetivos o abrir el buscador completo desde cada bloque.'
        );
      }
    } catch (err) {
      setSuggestionsError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar Mi Biblioteca para generar sugerencias.'
      );
    } finally {
      setSuggestionsBusy(false);
    }
  };

  const visibleSuggestions = (suggestions ?? []).filter(
    (s) => !dismissedIds.has(s.item.id)
  );

  return (
    <section
      className={`rounded-xl border border-[#CFE0D5] bg-[#F4F8F5] ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-semibold text-[#131B18]">
              Bibliografía y fundamentación ({referenceDocIds.length})
            </h4>
            <p className="text-[11px] text-[#43504B]">
              Vinculá documentos existentes de tu Biblioteca de conocimiento (se cargan bajo demanda
              sin duplicar archivos).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {referenceDocIds.length > 0 && !catalogLoaded && cloudUid && (
            <button
              type="button"
              disabled={catalogLoading}
              onClick={() => void ensureCatalogLoaded(false)}
              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#CFE0D5] bg-white hover:border-[#14532D] text-[11px] font-medium text-[#14532D] inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${catalogLoading ? 'animate-spin' : ''}`} />
              Ver títulos
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleOpenSelector()}
            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-[11px] font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Vincular documentos
          </button>
          <button
            type="button"
            onClick={() => void handleOpenAi()}
            className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#C4D9CC] bg-white hover:bg-[#E9F2EC] text-[#14532D] text-[11px] font-medium inline-flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Consultar con IA
          </button>
        </div>
      </div>

      {/* Referencias vinculadas */}
      {referenceDocIds.length > 0 ? (
        <ul className="space-y-1.5">
          {referenceDocIds.map((docId) => {
            const doc = docsById.get(docId);
            return (
              <li
                key={docId}
                className="rounded-lg border border-[#DCE8E0] bg-white px-3 py-2 flex items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#131B18] leading-snug truncate">
                    {doc ? doc.title : `Documento vinculado (${docId})`}
                  </p>
                  {doc ? (
                    <p className="text-[11px] text-[#66756F]">
                      {doc.author || 'Autor no especificado'}
                      {doc.year ? ` · ${doc.year}` : ''} ·{' '}
                      {doc.group === 'original' ? 'Fuente original' : 'Apunte elaborado'}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#66756F]">
                      {catalogLoaded
                        ? 'No encontrado en el catálogo actual (se conserva el vínculo guardado).'
                        : 'Guardado en esta planificación. Pulsá «Ver títulos» para consultar sus datos.'}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => toggleDocId(docId)}
                  title="Quitar vinculación (no elimina el documento original)"
                  aria-label={`Quitar vínculo de ${doc?.title || docId}`}
                  className="p-1 rounded text-[#66756F] hover:text-[#9E2A2B] shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[11px] text-[#66756F]">
          Todavía no hay documentos vinculados. Quitar una vinculación nunca elimina el documento
          original de tu Biblioteca.
        </p>
      )}

      {limitNotice && (
        <p className="text-xs text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A4F0B]" />
          <span>{limitNotice}</span>
        </p>
      )}

      {catalogError && (
        <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
          {catalogError}
        </p>
      )}

      {/* Selector de documentos bajo demanda */}
      {selectorOpen && (
        <div className="rounded-xl border border-[#C4D9CC] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#131B18]">
              Seleccionar documentos de la Biblioteca de conocimiento
            </p>
            <button
              type="button"
              onClick={() => setSelectorOpen(false)}
              className="p-1 rounded text-[#66756F] hover:text-[#131B18]"
              aria-label="Cerrar selector bibliográfico"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#66756F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por título, autor, año o etiqueta..."
                className="w-full min-h-[34px] pl-8 pr-2.5 py-1 text-xs rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <select
              value={groupFilter}
              onChange={(e) =>
                setGroupFilter(e.target.value as 'all' | 'original' | 'elaborado')
              }
              aria-label="Filtrar por tipo de fuente"
              className="min-h-[34px] px-2 py-1 text-xs rounded-lg border border-[#E0E5E2] bg-white"
            >
              <option value="all">Todas las fuentes</option>
              <option value="original">Fuentes originales</option>
              <option value="elaborado">Apuntes elaborados</option>
            </select>
            {cloudUid && (
              <button
                type="button"
                disabled={catalogLoading}
                onClick={() => void ensureCatalogLoaded(true)}
                className="min-h-[34px] px-2.5 py-1 text-xs rounded-lg border border-[#E0E5E2] text-[#43504B] inline-flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${catalogLoading ? 'animate-spin' : ''}`} />
                Actualizar
              </button>
            )}
          </div>

          {/* Selecciones guardadas (kb_selections) */}
          {selections.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-[#66756F]">
                Selecciones guardadas (kb_selections):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selections.map((sel) => (
                  <button
                    key={sel.id}
                    type="button"
                    onClick={() => applySelectionSet(sel)}
                    className="px-2.5 py-1 text-[11px] rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] hover:border-[#14532D] hover:text-[#14532D] text-[#43504B]"
                  >
                    + {sel.label} ({sel.documents.length})
                  </button>
                ))}
              </div>
            </div>
          )}

          {catalogLoading ? (
            <p className="text-xs text-[#66756F] flex items-center justify-center gap-2 py-4">
              <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
              Cargando catálogo bibliográfico...
            </p>
          ) : !cloudUid ? (
            <p className="text-xs text-[#66756F] py-2">
              Iniciá sesión con tu cuenta Google en el Planificador para ver tus documentos de
              Firestore.
            </p>
          ) : filteredDocs.length === 0 ? (
            <p className="text-xs text-[#66756F] py-3 text-center">
              No se encontraron documentos que coincidan con la búsqueda.
            </p>
          ) : (
            <div className="max-h-[240px] overflow-y-auto divide-y divide-[#EEF1EF] border border-[#E0E5E2] rounded-lg">
              {filteredDocs.map((doc) => {
                const selected = referenceDocIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDocId(doc.id)}
                    className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 text-xs transition-colors ${
                      selected ? 'bg-[#E9F2EC]/80' : 'bg-white hover:bg-[#FAFBFB]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#131B18] leading-snug">{doc.title}</p>
                      <p className="text-[11px] text-[#66756F]">
                        {doc.author || 'Sin autor'}
                        {doc.year ? ` · ${doc.year}` : ''} ·{' '}
                        {doc.group === 'original' ? 'Original' : 'Elaborado'}
                        {typeof doc.chunkCount === 'number' && doc.chunkCount > 0
                          ? ` · ${doc.chunkCount} fragm.`
                          : ' · Sin fragmentos indexados'}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded border inline-flex items-center justify-center shrink-0 mt-0.5 ${
                        selected
                          ? 'bg-[#14532D] border-[#14532D] text-white'
                          : 'bg-white border-[#CBD3CE]'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Consulta contextual con IA + sugerencias fundamentadas */}
      {aiOpen && (
        <div className="rounded-xl border border-[#C4D9CC] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#131B18] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#14532D]" />
              Consulta bibliográfica contextual con IA
            </p>
            <button
              type="button"
              onClick={() => setAiOpen(false)}
              className="p-1 rounded text-[#66756F] hover:text-[#131B18]"
              aria-label="Cerrar consulta contextual"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[11px] text-[#66756F]">
            La consulta incluye el contexto de <strong>{context.title || 'esta planificación'}</strong>{' '}
            y recupera únicamente los fragmentos de los{' '}
            <strong>{Math.min(referenceDocIds.length, MAX_CONTEXTUAL_QUERY_DOCS)}</strong> documentos
            vinculados mediante <code className="font-mono">/api/bibliography/query</code> (modo
            estándar).
          </p>

          {referenceDocIds.length > MAX_CONTEXTUAL_QUERY_DOCS && (
            <p className="text-[11px] text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A4F0B]" />
              <span>
                Hay {referenceDocIds.length} documentos vinculados. Por límite de consulta, solo se
                consultarán los primeros <strong>{MAX_CONTEXTUAL_QUERY_DOCS}</strong>.
              </span>
            </p>
          )}

          <textarea
            rows={2}
            maxLength={350}
            value={customQuestion}
            onChange={(e) => setCustomQuestion(e.target.value)}
            placeholder="Escribí tu pregunta (opcional). Ej.: ¿Qué pausas y volumen recomienda la bibliografía para este objetivo?"
            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E0E5E2]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={aiBusy || !cloudUid || referenceDocIds.length === 0}
              onClick={() => void handleRunAiQuery()}
              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {aiBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {aiBusy ? 'Consultando documentos...' : 'Consultar bibliografía'}
            </button>

            {onAcceptLibrarySuggestion && sessionBlocks && sessionBlocks.length > 0 && (
              <button
                type="button"
                disabled={suggestionsBusy}
                onClick={() => void handleGenerateActivitySuggestions()}
                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] hover:bg-[#DCE9E0] text-[#14532D] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {suggestionsBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Library className="w-3.5 h-3.5" />
                )}
                Sugerir actividades de Mi Biblioteca
              </button>
            )}
          </div>

          {aiError && (
            <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
              {aiError}
            </p>
          )}

          {/* Respuesta estructurada separando fuente original vs síntesis de IA */}
          {aiResponse && (
            <div className="space-y-3 pt-2 border-t border-[#EEF1EF]">
              {aiResponseIsStale && (
                <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] px-3 py-2 text-[11px] text-[#5B3B08] flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A4F0B]" />
                  <span>
                    Los documentos vinculados o el contexto cambiaron después de esta consulta. Volvé
                    a consultar para actualizar los hallazgos.
                  </span>
                </div>
              )}

              {aiResponse.insufficientEvidenceWarning && (
                <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] px-3 py-2 text-xs text-[#5B3B08] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#7A4F0B]" />
                  <span>{aiResponse.insufficientEvidenceWarning}</span>
                </div>
              )}

              {aiResponse.answerSummary && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-[#14532D]">
                    Resumen contextual (generado por IA a partir de los fragmentos recuperados)
                  </p>
                  <p className="text-xs text-[#131B18] leading-relaxed whitespace-pre-wrap">
                    {aiResponse.answerSummary}
                  </p>
                </div>
              )}

              {aiResponse.originalSourceFindings.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#131B18]">
                    Lo que expresan las fuentes originales ({aiResponse.originalSourceFindings.length})
                  </p>
                  <div className="space-y-1.5">
                    {aiResponse.originalSourceFindings.map((cit, i) => (
                      <CitationCard key={`orig-${cit.documentId}-${i}`} citation={cit} />
                    ))}
                  </div>
                </div>
              )}

              {aiResponse.elaboratedNotesFindings.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#43504B]">
                    Apuntes elaborados / NotebookLM ({aiResponse.elaboratedNotesFindings.length})
                  </p>
                  <div className="space-y-1.5">
                    {aiResponse.elaboratedNotesFindings.map((cit, i) => (
                      <CitationCard key={`elab-${cit.documentId}-${i}`} citation={cit} />
                    ))}
                  </div>
                </div>
              )}

              {aiResponse.aiSynthesis && (
                <div className="rounded-lg border border-[#DCE8E0] bg-[#F4F8F5] p-3 space-y-1">
                  <p className="text-[11px] font-semibold text-[#14532D]">
                    Síntesis e interpretación de IA (separada de la fuente textual)
                  </p>
                  <p className="text-xs text-[#131B18] leading-relaxed whitespace-pre-wrap">
                    {aiResponse.aiSynthesis}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Sugerencias de actividades fundamentadas (solo con aprobación del entrenador) */}
          {suggestionsError && (
            <p className="text-xs text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2">
              {suggestionsError}
            </p>
          )}

          {onAcceptLibrarySuggestion && sessionBlocks && visibleSuggestions.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-[#EEF1EF]">
              <p className="text-xs font-semibold text-[#131B18]">
                Propuestas de Mi Biblioteca (requieren tu confirmación; nada se agrega solo)
              </p>
              <div className="space-y-2">
                {visibleSuggestions.map((s) => {
                  const chosenBlockId =
                    targetBlockByItem[s.item.id] ?? sessionBlocks[0]?.id ?? '';
                  return (
                    <div
                      key={s.item.id}
                      className="rounded-lg border border-[#E0E5E2] bg-[#FAFBFB] p-3 space-y-2 text-xs"
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-[#131B18]">{s.item.title}</p>
                        <p className="text-[11px] text-[#43504B]">
                          <strong>Objetivo:</strong> {s.goalExplanation}
                        </p>
                        <p className="text-[11px] text-[#43504B]">
                          <strong>Por qué es pertinente:</strong> {s.rationale}
                        </p>
                        {s.backingCitation ? (
                          <p className="text-[11px] text-[#14532D]">
                            <strong>Respaldo documental:</strong> «{s.backingCitation.title}»
                            {s.backingCitation.page
                              ? ` (pág. ${s.backingCitation.page})`
                              : ''}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#66756F]">
                            Sin cita bibliográfica directa recuperada para esta propuesta.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={chosenBlockId}
                          onChange={(e) =>
                            setTargetBlockByItem((prev) => ({
                              ...prev,
                              [s.item.id]: e.target.value,
                            }))
                          }
                          aria-label={`Bloque destino para ${s.item.title}`}
                          className="min-h-[32px] px-2 py-1 text-[11px] rounded-lg border border-[#E0E5E2] bg-white"
                        >
                          {sessionBlocks.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!chosenBlockId}
                          onClick={() => {
                            const targetBlock = sessionBlocks.find((b) => b.id === chosenBlockId);
                            if (
                              targetBlock &&
                              targetBlock.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock
                            ) {
                              setSuggestionsError(
                                `El bloque «${targetBlock.name}» alcanzó el máximo de ${BUILDER_LIMITS.maxTasksPerBlock} tareas. Elegí otro bloque o quitá una tarea antes de incorporar esta sugerencia.`
                              );
                              return;
                            }
                            setSuggestionsError('');
                            onAcceptLibrarySuggestion(chosenBlockId, s.item);
                            setDismissedIds((prev) => new Set(prev).add(s.item.id));
                          }}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Incorporar al bloque
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDismissedIds((prev) => new Set(prev).add(s.item.id))
                          }
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E0E5E2] bg-white text-[#43504B] text-[11px] font-medium hover:text-[#9E2A2B]"
                        >
                          Descartar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
