import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Cloud,
  Copy,
  GitCompareArrows,
  Loader2,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { KnowledgeQueryHistoryEntry } from '../../types/knowledge';
import {
  MAX_QUERY_HISTORY_ENTRIES,
  formatQueryHistoryCopyText,
} from '../../services/queryHistoryRepository';
import { KnowledgeComparisonReportView } from './KnowledgeComparisonReportView';

interface KnowledgeQueryHistoryPanelProps {
  entries: KnowledgeQueryHistoryEntry[];
  loading: boolean;
  cloudUid: string | null;
  error?: string;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onRepeatQuery: (entry: KnowledgeQueryHistoryEntry) => void;
  onOpenDocument: (docId: string) => void;
  onGoToSearch: () => void;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function KnowledgeQueryHistoryPanel({
  entries,
  loading,
  cloudUid,
  error = '',
  onDeleteEntry,
  onClearAll,
  onRepeatQuery,
  onOpenDocument,
  onGoToSearch,
}: KnowledgeQueryHistoryPanelProps) {
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  const activeEntry = selectedEntryId
    ? entries.find((e) => e.id === selectedEntryId) ?? null
    : null;

  const handleCopy = async (entry: KnowledgeQueryHistoryEntry) => {
    try {
      await navigator.clipboard.writeText(formatQueryHistoryCopyText(entry));
      setCopiedId(entry.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === entry.id ? null : curr));
      }, 2200);
    } catch {
      // Silencioso si el navegador bloquea el portapapeles
    }
  };

  const handleDeleteOne = async (entryId: string) => {
    setBusyId(entryId);
    try {
      await onDeleteEntry(entryId);
      setConfirmDeleteId(null);
      if (selectedEntryId === entryId) setSelectedEntryId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmClearAll = async () => {
    setClearingAll(true);
    try {
      await onClearAll();
      setConfirmClearAll(false);
      setSelectedEntryId(null);
    } finally {
      setClearingAll(false);
    }
  };

  if (!cloudUid) {
    return (
      <div className="bg-white border border-[#E0E5E2] rounded-xl p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
          <Clock className="w-5 h-5" />
        </div>
        <h2 className="font-display text-lg font-semibold text-[#131B18]">
          Conectá tu cuenta para sincronizar tus consultas recientes
        </h2>
        <p className="text-sm text-[#43504B] max-w-lg mx-auto leading-relaxed">
          El historial de las últimas {MAX_QUERY_HISTORY_ENTRIES} consultas se guarda de forma
          privada en Firebase Firestore asociado a tu cuenta de Google, para que puedas retomarlo
          desde computadora, tablet o teléfono sin volver a llamar a Gemini.
        </p>
      </div>
    );
  }

  // Vista completa de una consulta guardada (sin volver a llamar a Gemini ni buscar)
  if (activeEntry) {
    const r = activeEntry.response;
    const isComparison = activeEntry.mode === 'comparison' && Boolean(r.comparison);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedEntryId(null)}
            className="text-xs font-medium text-[#14532D] hover:underline inline-flex items-center gap-1.5 min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Consultas recientes
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy(activeEntry)}
              className="px-3 py-1.5 min-h-[36px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1.5"
            >
              {copiedId === activeEntry.id ? (
                <Check className="w-3.5 h-3.5 text-[#14532D]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === activeEntry.id ? 'Copiada' : 'Copiar respuesta'}
            </button>
            <button
              type="button"
              onClick={() => onRepeatQuery(activeEntry)}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Repetir con mismos documentos
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteId(activeEntry.id)}
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[#E0E5E2] bg-white text-xs text-[#66756F] hover:text-[#9E2A2B] hover:border-[#F2D1D1] inline-flex items-center gap-1"
              aria-label="Eliminar consulta"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Eliminar
            </button>
          </div>
        </div>

        {confirmDeleteId === activeEntry.id && (
          <div className="text-xs bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#7A1E1F]">
              ¿Eliminar esta consulta del historial? Tus documentos e índices no se modifican.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2.5 py-1 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === activeEntry.id}
                onClick={() => void handleDeleteOne(activeEntry.id)}
                className="px-2.5 py-1 rounded bg-[#9E2A2B] text-white inline-flex items-center gap-1 disabled:opacity-60"
              >
                {busyId === activeEntry.id && <Loader2 className="w-3 h-3 animate-spin" />}
                Eliminar
              </button>
            </div>
          </div>
        )}

        <div className="bg-white border border-[#14532D]/30 rounded-xl p-5 space-y-5">
          <div className="space-y-2 pb-3 border-b border-[#E0E5E2]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#66756F]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#14532D]">
                {isComparison ? (
                  <GitCompareArrows className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {isComparison ? 'Comparación profunda guardada' : 'Consulta guardada'}
                {activeEntry.scopeLabel ? ` · ${activeEntry.scopeLabel}` : ''}
              </span>
              <span className="font-mono">{formatDateTime(activeEntry.createdAt)}</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-[#131B18] leading-snug">
              {activeEntry.question}
            </h2>
            {activeEntry.selectedDocuments.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#43504B] pt-1">
                {activeEntry.selectedDocuments.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenDocument(d.id)}
                    className="inline-flex items-center gap-1 hover:text-[#14532D] hover:underline text-left"
                  >
                    {d.group === 'original' ? (
                      <BookOpen className="w-3 h-3 text-[#14532D] shrink-0" />
                    ) : (
                      <NotebookPen className="w-3 h-3 text-[#7A4F0B] shrink-0" />
                    )}
                    <span>
                      {d.title}
                      {d.author ? ` (${d.author})` : ''}
                    </span>
                    {d.driveFileId && <Cloud className="w-3 h-3 text-[#14532D] shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {r.insufficientEvidenceWarning && (
            <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] p-3.5 flex items-start gap-2.5 text-xs text-[#5B3B08]">
              <AlertTriangle className="w-4 h-4 text-[#7A4F0B] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Evidencia insuficiente o parcial</p>
                <p className="mt-0.5 leading-relaxed">{r.insufficientEvidenceWarning}</p>
              </div>
            </div>
          )}

          {r.answerSummary && (
            <div className="text-sm text-[#131B18] leading-relaxed">{r.answerSummary}</div>
          )}

          {isComparison && r.comparison ? (
            <KnowledgeComparisonReportView
              comparison={r.comparison}
              documentCoverage={r.documentCoverage}
              canExpandPending={false}
              expanding={false}
              onExpandPending={() => undefined}
              onOpenDocument={onOpenDocument}
            />
          ) : (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#14532D] flex items-center gap-1.5 uppercase tracking-wide">
                  <BookOpen className="w-3.5 h-3.5" />
                  Fuentes originales citadas ({(r.originalSourceFindings ?? []).length})
                </h3>
                {(r.originalSourceFindings ?? []).length === 0 ? (
                  <p className="text-xs text-[#66756F]">
                    No se registraron fragmentos de fuentes originales en esta consulta.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {r.originalSourceFindings.map((cit, idx) => (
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

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[#7A4F0B] flex items-center gap-1.5 uppercase tracking-wide">
                  <NotebookPen className="w-3.5 h-3.5" />
                  Apuntes propios y conocimiento elaborado (
                  {(r.elaboratedNotesFindings ?? []).length})
                </h3>
                {(r.elaboratedNotesFindings ?? []).length === 0 ? (
                  <p className="text-xs text-[#66756F]">
                    No se registraron apuntes propios ni resúmenes de NotebookLM en esta consulta.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {r.elaboratedNotesFindings.map((cit, idx) => (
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
            </div>
          )}

          {r.aiSynthesis && (
            <div className="rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-1">
              <p className="text-xs font-semibold text-[#43504B]">
                Síntesis e interpretación elaborada por la IA
              </p>
              <p className="text-sm text-[#131B18] leading-relaxed">{r.aiSynthesis}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#131B18] flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#14532D]" />
            Consultas recientes ({entries.length}/{MAX_QUERY_HISTORY_ENTRIES})
          </h2>
          <p className="text-xs text-[#66756F] mt-0.5">
            Se guardan automáticamente tus últimas {MAX_QUERY_HISTORY_ENTRIES} consultas en
            Firebase Firestore para consultarlas desde cualquier dispositivo sin volver a llamar a
            Gemini.
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearAll(true)}
            className="px-3 py-2 min-h-[38px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#66756F] hover:text-[#9E2A2B] hover:border-[#F2D1D1] inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Eliminar todo el historial
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-3 text-xs text-[#9E2A2B]">
          {error}
        </div>
      )}

      {confirmClearAll && (
        <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#7A1E1F]">
          <p className="leading-relaxed">
            ¿Confirmás que querés eliminar las <strong>{entries.length}</strong> consultas del
            historial? Tus documentos originales en Google Drive y sus índices no se eliminan.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClearAll(false)}
              className="px-3 py-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#43504B]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => void handleConfirmClearAll()}
              className="px-3 py-1.5 rounded-lg bg-[#9E2A2B] text-white font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {clearingAll && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Sí, eliminar todo
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#E0E5E2] rounded-xl p-10 text-center text-sm text-[#66756F]">
          Cargando historial sincronizado...
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-xl p-8 sm:p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#F6F7F6] text-[#66756F] flex items-center justify-center mx-auto">
            <Clock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="font-display text-base font-semibold text-[#131B18]">
              Todavía no hay consultas guardadas
            </p>
            <p className="text-xs text-[#66756F] max-w-md mx-auto">
              Cada consulta o comparación que realices en «Buscador e IA» se guardará aquí
              automáticamente con su respuesta completa y referencias.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToSearch}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22]"
          >
            Ir a Buscador e IA
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2]">
          {entries.map((entry) => {
            const isComparison = entry.mode === 'comparison';
            return (
              <div key={entry.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedEntryId(entry.id)}
                    className="text-left flex-1 min-w-0 space-y-1 group"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#66756F]">
                      <span className="font-mono">{formatDateTime(entry.createdAt)}</span>
                      <span className={isComparison ? 'text-[#14532D] font-medium' : ''}>
                        · {isComparison ? 'Comparación profunda' : 'Consulta rápida'}
                      </span>
                      {entry.insufficientEvidenceWarning && (
                        <span className="text-[#7A4F0B] inline-flex items-center gap-0.5">
                          · <AlertTriangle className="w-3 h-3" /> Evidencia parcial
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#131B18] group-hover:text-[#14532D] transition-colors leading-snug">
                      {entry.question}
                    </h3>
                  </button>
                </div>

                {entry.selectedDocuments.length > 0 && (
                  <p className="text-xs text-[#43504B]">
                    <span className="text-[#66756F]">Documentos: </span>
                    {entry.selectedDocuments
                      .slice(0, 3)
                      .map((d) => `${d.title}${d.author ? ` (${d.author})` : ''}`)
                      .join(' · ')}
                    {entry.selectedDocuments.length > 3
                      ? ` · +${entry.selectedDocuments.length - 3} más`
                      : ''}
                  </p>
                )}

                {entry.answerPreview && (
                  <p className="text-xs text-[#66756F] leading-relaxed line-clamp-2">
                    {entry.answerPreview}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedEntryId(entry.id)}
                    className="px-3 py-1.5 min-h-[34px] rounded-lg border border-[#14532D] text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC]"
                  >
                    Ver consulta completa
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(entry)}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E0E5E2] text-xs text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
                  >
                    {copiedId === entry.id ? (
                      <Check className="w-3.5 h-3.5 text-[#14532D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === entry.id ? 'Copiada' : 'Copiar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRepeatQuery(entry)}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E0E5E2] text-xs text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Repetir
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(entry.id)}
                    className="px-2 py-1.5 min-h-[34px] text-xs text-[#66756F] hover:text-[#9E2A2B] inline-flex items-center gap-1 ml-auto"
                    aria-label="Eliminar consulta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>

                {confirmDeleteId === entry.id && (
                  <div className="text-xs bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[#7A1E1F]">
                      ¿Eliminar esta consulta del historial? Los documentos e índices siguen
                      intactos.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={busyId === entry.id}
                        onClick={() => void handleDeleteOne(entry.id)}
                        className="px-2.5 py-1 rounded bg-[#9E2A2B] text-white inline-flex items-center gap-1 disabled:opacity-60"
                      >
                        {busyId === entry.id && <Loader2 className="w-3 h-3 animate-spin" />}
                        Eliminar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
