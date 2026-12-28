import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FileSearch,
  GitCompareArrows,
  Loader2,
  NotebookPen,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  KNOWLEDGE_GROUP_LABELS,
  KnowledgeAiQueryResponse,
  KnowledgeDocument,
  KnowledgeFolder,
  KnowledgeQueryMode,
} from '../../types/knowledge';
import {
  KnowledgeApiError,
  isComparisonQuery,
  queryKnowledgeWithAi,
  searchDocumentsLocally,
} from '../../services/knowledgeClient';
import { hydrateDocumentsWithCloudChunksDetailed } from '../../services/cloudKnowledgeRepository';
import { KnowledgeComparisonReportView } from './KnowledgeComparisonReportView';

interface KnowledgeAiPanelProps {
  documents: KnowledgeDocument[];
  folders: KnowledgeFolder[];
  selectedDocumentIds: string[];
  cloudUid?: string | null;
  onOpenDocument: (docId: string) => void;
  onQueryCompleted?: (payload: {
    question: string;
    mode: KnowledgeQueryMode;
    scopeLabel: string;
    selectedDocuments: KnowledgeDocument[];
    response: KnowledgeAiQueryResponse;
  }) => void;
  repeatRequest?: {
    token: number;
    question: string;
    docIds: string[];
    mode: KnowledgeQueryMode;
  } | null;
}

type ScopeMode = 'all' | 'selected' | 'original' | 'elaborado' | 'folder';

const EXAMPLE_QUESTIONS = [
  '¿Qué dicen mis documentos sobre fuerza máxima en futbolistas?',
  '¿Qué diferencias encuentro entre distintos autores sobre periodización?',
  '¿Qué tengo guardado sobre velocidad y aceleración en pretemporada?',
  '¿Qué apuntes propios o de NotebookLM abordan prevención de lesiones?',
  '¿Con qué evidencia bibliográfica cuento para justificar una rutina de potencia?',
];

export function KnowledgeAiPanel({
  documents,
  folders,
  selectedDocumentIds,
  cloudUid = null,
  onOpenDocument,
  onQueryCompleted,
  repeatRequest = null,
}: KnowledgeAiPanelProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeMode>(
    selectedDocumentIds.length > 0 ? 'selected' : 'all'
  );
  const [scopeFolderId, setScopeFolderId] = useState(folders[0]?.id ?? '');
  const [queryMode, setQueryMode] = useState<'auto' | KnowledgeQueryMode>('auto');
  const [loading, setLoading] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [progressStage, setProgressStage] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiErrorInfo, setAiErrorInfo] = useState<KnowledgeApiError | null>(null);
  const [aiResult, setAiResult] = useState<KnowledgeAiQueryResponse | null>(null);
  const [lastHydratedDocs, setLastHydratedDocs] = useState<KnowledgeDocument[] | null>(null);
  const [lastQuestion, setLastQuestion] = useState('');

  const scopedDocs = useMemo(() => {
    if (scope === 'selected') {
      const idSet = new Set(selectedDocumentIds);
      return documents.filter((d) => idSet.has(d.id));
    }
    if (scope === 'original') {
      return documents.filter((d) => d.group === 'original');
    }
    if (scope === 'elaborado') {
      return documents.filter((d) => d.group === 'elaborado');
    }
    if (scope === 'folder' && scopeFolderId) {
      return documents.filter((d) => d.folderId === scopeFolderId);
    }
    return documents;
  }, [documents, scope, scopeFolderId, selectedDocumentIds]);

  const localMatches = useMemo(
    () => searchDocumentsLocally(scopedDocs, query),
    [scopedDocs, query]
  );

  const detectedComparison = useMemo(
    () => isComparisonQuery(query) && scopedDocs.length >= 2,
    [query, scopedDocs.length]
  );

  const lastRepeatTokenRef = useRef<number | null>(null);

  const buildScopeLabel = (targetScope: ScopeMode): string => {
    if (targetScope === 'selected') return `Selección (${selectedDocumentIds.length})`;
    if (targetScope === 'original') return 'Fuentes originales';
    if (targetScope === 'elaborado') return 'Conocimiento elaborado';
    if (targetScope === 'folder' && scopeFolderId) {
      const f = folders.find((x) => x.id === scopeFolderId);
      return f ? `Carpeta: ${f.name}` : 'Carpeta específica';
    }
    return `Todos (${documents.length})`;
  };

  const handleAskAi = async (
    questionOverride?: string,
    options?: {
      modeOverride?: KnowledgeQueryMode;
      focusDimensions?: string[];
      isExpansion?: boolean;
      docsOverride?: KnowledgeDocument[];
      scopeLabelOverride?: string;
    }
  ) => {
    const q = (questionOverride ?? query).trim();
    if (!q) return;
    if (questionOverride) setQuery(questionOverride);
    setAiError('');
    setAiErrorInfo(null);
    if (!options?.isExpansion) {
      setAiResult(null);
    }

    const baseDocs = options?.docsOverride ?? scopedDocs;
    if (baseDocs.length === 0) {
      setAiError('No hay documentos dentro del alcance seleccionado.');
      return;
    }

    const effectiveMode: KnowledgeQueryMode =
      options?.modeOverride ??
      (queryMode === 'auto'
        ? isComparisonQuery(q) && baseDocs.length >= 2
          ? 'comparison'
          : 'standard'
        : queryMode);

    if (options?.isExpansion) {
      setExpanding(true);
    } else {
      setLoading(true);
    }
    setProgressStage(
      effectiveMode === 'comparison'
        ? 'Identificando capítulos y ejes metodológicos en los documentos...'
        : 'Seleccionando fragmentos relevantes...'
    );
    try {
      let docsForAi = options?.isExpansion && lastHydratedDocs ? lastHydratedDocs : baseDocs;
      let hydrationMeta: { hydrationMs: number; cacheHits: number; firestoreReads: number } | undefined;

      const needsHydration =
        Boolean(cloudUid) &&
        docsForAi.some((d) => d.pages.length === 0 && (d.chunkCount ?? 0) > 0);

      if (needsHydration && cloudUid) {
        setProgressStage('Recuperando índice guardado de tus documentos...');
        const hydrated = await hydrateDocumentsWithCloudChunksDetailed(cloudUid, docsForAi, 20);
        docsForAi = hydrated.documents;
        hydrationMeta = {
          hydrationMs: hydrated.hydrationMs,
          cacheHits: hydrated.cacheHits,
          firestoreReads: hydrated.firestoreReads,
        };
      }

      setLastHydratedDocs(docsForAi);
      setLastQuestion(q);

      setProgressStage(
        options?.isExpansion
          ? 'Ampliando búsqueda sobre los aspectos pendientes...'
          : effectiveMode === 'comparison'
            ? 'Comparando metodologías, citas y vacíos con IA...'
            : 'Analizando fuentes seleccionadas con IA...'
      );
      const response = await queryKnowledgeWithAi({
        question: q,
        documents: docsForAi,
        mode: effectiveMode,
        focusDimensions: options?.focusDimensions,
        hydrationMeta,
      });
      setAiResult(response);
      const consultedSet = new Set(response.consultedDocumentIds ?? []);
      const usedDocs =
        consultedSet.size > 0
          ? docsForAi.filter((d) => consultedSet.has(d.id))
          : docsForAi;
      onQueryCompleted?.({
        question: q,
        mode: effectiveMode,
        scopeLabel: options?.scopeLabelOverride ?? buildScopeLabel(scope),
        selectedDocuments: usedDocs,
        response,
      });
    } catch (err) {
      setAiErrorInfo(err instanceof KnowledgeApiError ? err : null);
      setAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la consulta inteligente.'
      );
    } finally {
      setLoading(false);
      setExpanding(false);
      setProgressStage('');
    }
  };

  useEffect(() => {
    if (!repeatRequest || lastRepeatTokenRef.current === repeatRequest.token) return;
    lastRepeatTokenRef.current = repeatRequest.token;
    const idSet = new Set(repeatRequest.docIds);
    const matchingDocs = documents.filter((d) => idSet.has(d.id));
    setScope(matchingDocs.length > 0 ? 'selected' : 'all');
    setQueryMode(repeatRequest.mode);
    setQuery(repeatRequest.question);
    void handleAskAi(repeatRequest.question, {
      modeOverride: repeatRequest.mode,
      docsOverride: matchingDocs.length > 0 ? matchingDocs : documents,
      scopeLabelOverride:
        matchingDocs.length > 0 ? `Selección (${matchingDocs.length})` : `Todos (${documents.length})`,
    });
  }, [repeatRequest, documents]);

  const canExpandPending = useMemo(() => {
    if (!aiResult?.documentCoverage) return false;
    return aiResult.documentCoverage.some(
      (c) => !c.isLikelyScannedNoOcr && c.indexedPages > c.sentPages
    );
  }, [aiResult?.documentCoverage]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E0E5E2] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#131B18] flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-[#14532D]" />
              Buscador inteligente y consulta con IA
            </h2>
            <p className="text-xs text-[#66756F] mt-0.5">
              Búsqueda local inmediata por texto y página exacta, más síntesis fundamentada con
              Gemini separando siempre fuentes originales de apuntes propios o de NotebookLM.
            </p>
          </div>
        </div>

        {/* Scope selector */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#66756F] mr-1">Consultar en:</span>
          {[
            { id: 'all', label: `Todos (${documents.length})` },
            {
              id: 'selected',
              label: `Selección actual (${selectedDocumentIds.length})`,
              disabled: selectedDocumentIds.length === 0,
            },
            {
              id: 'original',
              label: `Fuentes originales (${
                documents.filter((d) => d.group === 'original').length
              })`,
            },
            {
              id: 'elaborado',
              label: `Conocimiento elaborado (${
                documents.filter((d) => d.group === 'elaborado').length
              })`,
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={opt.disabled}
              onClick={() => setScope(opt.id as ScopeMode)}
              className={`px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-40 ${
                scope === opt.id
                  ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D] font-medium'
                  : 'border-[#E0E5E2] bg-white text-[#43504B] hover:border-[#14532D]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {folders.length > 0 && (
            <select
              value={scope === 'folder' ? scopeFolderId : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (val) {
                  setScope('folder');
                  setScopeFolderId(val);
                } else {
                  setScope('all');
                }
              }}
              className="px-2.5 py-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#43504B]"
            >
              <option value="">Carpeta específica...</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Query input */}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAskAi();
              }
            }}
            placeholder="Escribí un concepto o una pregunta sobre tu bibliografía..."
            className="flex-1 px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
          />
          <button
            type="button"
            disabled={loading || expanding || !query.trim() || scopedDocs.length === 0}
            onClick={() => void handleAskAi()}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : queryMode === 'comparison' || (queryMode === 'auto' && detectedComparison) ? (
              <GitCompareArrows className="w-4 h-4" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            {queryMode === 'comparison' || (queryMode === 'auto' && detectedComparison)
              ? 'Comparar con IA'
              : 'Consultar con IA'}
          </button>
        </div>

        {/* Mode selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#66756F] mr-1">Modo:</span>
            {[
              { id: 'auto', label: 'Automático' },
              { id: 'standard', label: 'Consulta rápida' },
              { id: 'comparison', label: 'Comparación profunda' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setQueryMode(opt.id as 'auto' | KnowledgeQueryMode)}
                className={`px-2.5 py-1 rounded-lg border transition-colors ${
                  queryMode === opt.id
                    ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D] font-medium'
                    : 'border-[#E0E5E2] bg-white text-[#43504B] hover:border-[#14532D]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {queryMode === 'auto' && detectedComparison && (
            <span className="text-[11px] text-[#14532D] inline-flex items-center gap-1">
              <GitCompareArrows className="w-3.5 h-3.5" />
              Se activará recuperación ampliada multi-eje
            </span>
          )}
        </div>

        {/* Example questions */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void handleAskAi(q)}
              className="text-left text-xs px-2.5 py-1.5 rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] transition-colors"
            >
              {q}
            </button>
          ))}
        </div>

        {(loading || expanding) && progressStage && (
          <div className="flex items-center gap-2 text-xs text-[#14532D] pt-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{progressStage}</span>
          </div>
        )}
      </div>

      {/* AI Error */}
      {aiError && (
        <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] p-4 flex items-start gap-3 text-sm text-[#9E2A2B]">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <p className="font-medium">No se pudo ejecutar la consulta con IA</p>
            <p className="text-xs leading-relaxed">{aiError}</p>
            {aiErrorInfo && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] font-mono text-[#7A2021] pt-1.5 border-t border-[#F2D1D1]">
                <div>
                  <dt className="inline font-semibold">Estado HTTP: </dt>
                  <dd className="inline">{aiErrorInfo.status ?? 'sin respuesta'}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Contenido: </dt>
                  <dd className="inline">{aiErrorInfo.contentType}</dd>
                </div>
                <div className="sm:col-span-2 truncate">
                  <dt className="inline font-semibold">Servicio: </dt>
                  <dd className="inline">
                    {aiErrorInfo.service} ({aiErrorInfo.endpoint})
                  </dd>
                </div>
                <div>
                  <dt className="inline font-semibold">Código: </dt>
                  <dd className="inline">{aiErrorInfo.code}</dd>
                </div>
                {aiErrorInfo.detail && (
                  <div className="sm:col-span-2 break-words">
                    <dt className="inline font-semibold">Detalle: </dt>
                    <dd className="inline">{aiErrorInfo.detail}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </div>
      )}

      {/* AI Structured Answer */}
      {aiResult && (
        <div className="bg-white border border-[#14532D]/30 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E0E5E2]">
            <p className="text-sm font-semibold text-[#131B18] flex items-center gap-2">
              {aiResult.comparison ? (
                <GitCompareArrows className="w-4 h-4 text-[#14532D]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#14532D]" />
              )}
              {aiResult.comparison
                ? 'Comparación metodológica fundamentada'
                : 'Respuesta fundamentada en tus documentos'}
            </p>
            <span className="text-xs font-mono text-[#66756F]">
              {aiResult.consultedDocumentsCount}{' '}
              {aiResult.consultedDocumentsCount === 1
                ? 'documento consultado'
                : 'documentos consultados'}
              {typeof aiResult.timings?.excerptsSent === 'number'
                ? ` · ${aiResult.timings.excerptsSent} frag.`
                : ''}
              {typeof aiResult.timings?.totalClientMs === 'number'
                ? ` · ${(aiResult.timings.totalClientMs / 1000).toFixed(1)} s`
                : ''}
            </span>
          </div>

          {aiResult.insufficientEvidenceWarning && (
            <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] p-3.5 flex items-start gap-2.5 text-xs text-[#5B3B08]">
              <AlertTriangle className="w-4 h-4 text-[#7A4F0B] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Evidencia insuficiente o parcial</p>
                <p className="mt-0.5 leading-relaxed">
                  {aiResult.insufficientEvidenceWarning}
                </p>
              </div>
            </div>
          )}

          {aiResult.answerSummary && (
            <div className="text-sm text-[#131B18] leading-relaxed">
              {aiResult.answerSummary}
            </div>
          )}

          {aiResult.comparison ? (
            <KnowledgeComparisonReportView
              comparison={aiResult.comparison}
              documentCoverage={aiResult.documentCoverage}
              canExpandPending={canExpandPending}
              expanding={expanding}
              onExpandPending={(dims) =>
                void handleAskAi(lastQuestion || query, {
                  modeOverride: 'comparison',
                  focusDimensions: dims,
                  isExpansion: true,
                })
              }
              onOpenDocument={onOpenDocument}
            />
          ) : (
            <>
              {/* Original sources findings */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#14532D] flex items-center gap-1.5 uppercase tracking-wide">
                  <BookOpen className="w-3.5 h-3.5" />
                  Fuentes originales citadas ({aiResult.originalSourceFindings.length})
                </h3>
                {aiResult.originalSourceFindings.length === 0 ? (
                  <p className="text-xs text-[#66756F]">
                    No se hallaron fragmentos de fuentes originales que respalden directamente esta
                    consulta.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {aiResult.originalSourceFindings.map((cit, idx) => (
                      <div
                        key={`${cit.documentId}-${idx}`}
                        className="rounded-lg border border-[#CFE0D5] bg-[#F5FAF7] p-3.5 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(cit.documentId)}
                            className="font-semibold text-[#14532D] hover:underline text-left"
                          >
                            {cit.title}
                            {cit.author ? ` — ${cit.author}` : ''}
                          </button>
                          {cit.page !== null && (
                            <span className="font-mono text-[#43504B]">Pág. {cit.page}</span>
                          )}
                        </div>
                        {cit.excerpt && (
                          <blockquote className="text-xs text-[#131B18] italic border-l-2 border-[#14532D]/40 pl-2.5">
                            “{cit.excerpt}”
                          </blockquote>
                        )}
                        {cit.note && <p className="text-xs text-[#43504B]">{cit.note}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Elaborated notes / NotebookLM findings */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#7A4F0B] flex items-center gap-1.5 uppercase tracking-wide">
                  <NotebookPen className="w-3.5 h-3.5" />
                  Apuntes propios y conocimiento elaborado (
                  {aiResult.elaboratedNotesFindings.length})
                </h3>
                {aiResult.elaboratedNotesFindings.length === 0 ? (
                  <p className="text-xs text-[#66756F]">
                    No se hallaron apuntes propios ni resúmenes de NotebookLM vinculados a esta
                    consulta.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {aiResult.elaboratedNotesFindings.map((cit, idx) => (
                      <div
                        key={`${cit.documentId}-${idx}`}
                        className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] p-3.5 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(cit.documentId)}
                            className="font-semibold text-[#7A4F0B] hover:underline text-left"
                          >
                            {cit.title}
                          </button>
                          <span className="text-[#7A4F0B]/80">
                            {cit.author || 'Apunte personal / NotebookLM'}
                            {cit.page !== null ? ` · Pág. ${cit.page}` : ''}
                          </span>
                        </div>
                        {cit.excerpt && (
                          <p className="text-xs text-[#433010] italic">“{cit.excerpt}”</p>
                        )}
                        {cit.note && <p className="text-xs text-[#5B3B08]">{cit.note}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* AI Synthesis */}
          {aiResult.aiSynthesis && (
            <div className="rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-1">
              <p className="text-xs font-semibold text-[#43504B]">
                Síntesis e interpretación elaborada por la IA
              </p>
              <p className="text-sm text-[#131B18] leading-relaxed">
                {aiResult.aiSynthesis}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Local Instant Keyword Matches */}
      {query.trim() && (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-[#43504B] uppercase tracking-wide">
            Coincidencias directas en tus archivos ({localMatches.length})
          </p>
          {localMatches.length === 0 ? (
            <p className="text-sm text-[#66756F] bg-white border border-[#E0E5E2] rounded-xl p-5">
              No hay coincidencias literales para «{query}» dentro de este alcance.
            </p>
          ) : (
            <div className="bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2]">
              {localMatches.map((m) => (
                <button
                  key={m.document.id}
                  type="button"
                  onClick={() => onOpenDocument(m.document.id)}
                  className="w-full text-left p-4 hover:bg-[#F6F7F6] transition-colors space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-medium ${
                        m.document.group === 'original'
                          ? 'text-[#14532D]'
                          : 'text-[#7A4F0B]'
                      }`}
                    >
                      {KNOWLEDGE_GROUP_LABELS[m.document.group]}
                      {m.document.author ? ` · ${m.document.author}` : ''}
                    </span>
                    {m.page !== null && (
                      <span className="font-mono text-[#66756F]">Pág. {m.page}</span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-[#131B18]">{m.document.title}</p>
                  <p className="text-xs text-[#43504B] leading-relaxed">{m.excerpt}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
