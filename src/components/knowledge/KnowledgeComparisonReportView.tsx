import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Compass,
  GitCompareArrows,
  HelpCircle,
  Loader2,
  NotebookPen,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import {
  ComparisonCitationRef,
  DocumentCoverageMeta,
  EvidenceType,
  KnowledgeComparisonReport,
  UncomparableStatus,
} from '../../types/knowledge';

interface KnowledgeComparisonReportViewProps {
  comparison: KnowledgeComparisonReport;
  documentCoverage?: DocumentCoverageMeta[];
  canExpandPending: boolean;
  expanding: boolean;
  onExpandPending: (focusDimensions: string[]) => void;
  onOpenDocument: (docId: string) => void;
}

const EVIDENCE_LABEL: Record<EvidenceType, string> = {
  'cita-textual': 'Cita textual',
  parafrasis: 'Paráfrasis',
};

const STATUS_META: Record<UncomparableStatus, { label: string; cls: string }> = {
  'falta-en-ambos': {
    label: 'Sin evidencia en ambos',
    cls: 'border-[#E0E5E2] bg-[#F6F7F6] text-[#43504B]',
  },
  'falta-en-uno': {
    label: 'Solo en uno',
    cls: 'border-[#EADBBF] bg-[#FAF5EB] text-[#7A4F0B]',
  },
  'fragmento-parcial': {
    label: 'Fragmento parcial',
    cls: 'border-[#EADBBF] bg-[#FAF5EB] text-[#5B3B08]',
  },
  'sin-ocr': {
    label: 'Posible escaneo sin OCR',
    cls: 'border-[#F2D1D1] bg-[#FDF2F2] text-[#9E2A2B]',
  },
};

function CitationRefRow({
  item,
  onOpenDocument,
}: {
  item: ComparisonCitationRef;
  onOpenDocument: (docId: string) => void;
}) {
  const isOriginal = item.group === 'original';
  return (
    <div
      className={`rounded-lg border p-3 space-y-1.5 ${
        isOriginal
          ? 'border-[#CFE0D5] bg-[#F5FAF7]'
          : 'border-[#EADBBF] bg-[#FAF5EB]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => onOpenDocument(item.documentId)}
          className={`font-semibold hover:underline text-left inline-flex items-center gap-1.5 ${
            isOriginal ? 'text-[#14532D]' : 'text-[#7A4F0B]'
          }`}
        >
          {isOriginal ? (
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <NotebookPen className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {item.title}
            {item.author ? ` — ${item.author}` : ''}
          </span>
        </button>
        <div className="flex items-center gap-2 font-mono text-[11px] text-[#43504B]">
          <span>{EVIDENCE_LABEL[item.evidenceType]}</span>
          {item.page !== null && <span>· Pág. {item.page}</span>}
        </div>
      </div>
      {item.excerpt && (
        <p
          className={`text-xs leading-relaxed ${
            item.evidenceType === 'cita-textual'
              ? 'italic border-l-2 pl-2.5 ' +
                (isOriginal
                  ? 'border-[#14532D]/40 text-[#131B18]'
                  : 'border-[#7A4F0B]/40 text-[#433010]')
              : 'text-[#43504B]'
          }`}
        >
          {item.evidenceType === 'cita-textual' ? `“${item.excerpt}”` : item.excerpt}
        </p>
      )}
    </div>
  );
}

export function KnowledgeComparisonReportView({
  comparison,
  documentCoverage = [],
  canExpandPending,
  expanding,
  onExpandPending,
  onOpenDocument,
}: KnowledgeComparisonReportViewProps) {
  const pendingDimensions = comparison.uncomparableAspects
    .filter((u) => u.status === 'fragmento-parcial' || u.status === 'falta-en-uno')
    .map((u) => u.dimension);

  return (
    <div className="space-y-6">
      {/* Cobertura documental */}
      {documentCoverage.length > 0 && (
        <div className="rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#43504B] uppercase tracking-wide">
              Cobertura de lectura utilizada
            </p>
            {canExpandPending && pendingDimensions.length > 0 && (
              <button
                type="button"
                disabled={expanding}
                onClick={() => onExpandPending(pendingDimensions)}
                className="text-xs font-medium text-[#14532D] hover:underline inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {expanding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Ampliar análisis sobre aspectos pendientes
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {documentCoverage.map((cov) => (
              <div
                key={cov.id}
                className="rounded-lg border border-[#E0E5E2] bg-white p-3 space-y-1 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(cov.id)}
                    className="font-semibold text-[#131B18] hover:text-[#14532D] hover:underline text-left"
                  >
                    {cov.title}
                  </button>
                  <span className="font-mono text-[11px] text-[#66756F] shrink-0">
                    {cov.sentPages}/{cov.indexedPages || cov.pageCount || '?'} págs.
                  </span>
                </div>
                <p className="text-[11px] text-[#66756F]">
                  {cov.group === 'original' ? 'Fuente original' : 'Conocimiento elaborado'}
                  {cov.author ? ` · ${cov.author}` : ''}
                  {typeof cov.axesFoundCount === 'number'
                    ? ` · ${cov.axesFoundCount}/10 ejes detectados`
                    : ''}
                </p>
                {cov.isLikelyScannedNoOcr && (
                  <p className="text-[11px] text-[#9E2A2B] flex items-start gap-1 pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{cov.extractionWarning || 'Posible PDF escaneado sin OCR.'}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
          {comparison.retrievalWarnings.length > 0 && (
            <ul className="space-y-1 text-[11px] text-[#5B3B08] list-disc pl-4">
              {comparison.retrievalWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Dimensiones analizadas */}
      {comparison.analyzedDimensions.length > 0 && (
        <div className="text-xs text-[#66756F]">
          <span className="font-semibold text-[#43504B]">Dimensiones cubiertas: </span>
          {comparison.analyzedDimensions.join(' · ')}
        </div>
      )}

      {/* A. Coincidencias documentadas */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#14532D] uppercase tracking-wide flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          A. Coincidencias documentadas ({comparison.coincidences.length})
        </h3>
        {comparison.coincidences.length === 0 ? (
          <p className="text-xs text-[#66756F]">
            No se encontraron coincidencias explícitas respaldadas por dos o más documentos en los
            fragmentos recuperados.
          </p>
        ) : (
          <div className="space-y-3">
            {comparison.coincidences.map((item, idx) => (
              <div
                key={`coinc-${idx}`}
                className="rounded-lg border border-[#E0E5E2] bg-white p-4 space-y-2.5"
              >
                <div>
                  <p className="text-sm font-semibold text-[#131B18]">{item.topic}</p>
                  <p className="text-xs text-[#43504B] leading-relaxed mt-1">{item.statement}</p>
                </div>
                <div className="space-y-1.5">
                  {item.references.map((ref, rIdx) => (
                    <CitationRefRow
                      key={`coinc-${idx}-ref-${rIdx}`}
                      item={ref}
                      onOpenDocument={onOpenDocument}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* B. Diferencias metodológicas */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#131B18] uppercase tracking-wide flex items-center gap-1.5">
          <GitCompareArrows className="w-4 h-4 text-[#14532D]" />
          B. Diferencias metodológicas ({comparison.differences.length})
        </h3>
        {comparison.differences.length === 0 ? (
          <p className="text-xs text-[#66756F]">
            No se identificaron diferencias metodológicas concluyentes en los fragmentos analizados.
          </p>
        ) : (
          <div className="space-y-3">
            {comparison.differences.map((diff, idx) => (
              <div
                key={`diff-${idx}`}
                className="rounded-lg border border-[#E0E5E2] bg-white p-4 space-y-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#131B18]">{diff.dimension}</p>
                  <p className="text-xs text-[#43504B] leading-relaxed mt-1">{diff.summary}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {diff.positions.map((pos, pIdx) => {
                    const isOriginal = pos.group === 'original';
                    return (
                      <div
                        key={`diff-${idx}-pos-${pIdx}`}
                        className={`rounded-lg border p-3 space-y-1.5 ${
                          isOriginal
                            ? 'border-[#CFE0D5] bg-[#F5FAF7]'
                            : 'border-[#EADBBF] bg-[#FAF5EB]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(pos.documentId)}
                            className={`font-semibold hover:underline text-left ${
                              isOriginal ? 'text-[#14532D]' : 'text-[#7A4F0B]'
                            }`}
                          >
                            {pos.author || pos.title}
                          </button>
                          <span className="font-mono text-[11px] text-[#43504B]">
                            {EVIDENCE_LABEL[pos.evidenceType]}
                            {pos.page !== null ? ` · Pág. ${pos.page}` : ''}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#66756F] truncate">{pos.title}</p>
                        <p className="text-xs text-[#131B18] leading-relaxed">{pos.position}</p>
                        {pos.excerpt && (
                          <p
                            className={`text-[11px] leading-relaxed border-l-2 pl-2 ${
                              isOriginal
                                ? 'border-[#14532D]/40 text-[#43504B]'
                                : 'border-[#7A4F0B]/40 text-[#5B3B08]'
                            } ${pos.evidenceType === 'cita-textual' ? 'italic' : ''}`}
                          >
                            {pos.evidenceType === 'cita-textual' ? `“${pos.excerpt}”` : pos.excerpt}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* C. Aspectos exclusivos de un solo autor/documento */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#7A4F0B] uppercase tracking-wide flex items-center gap-1.5">
          <UserCheck className="w-4 h-4" />
          C. Aspectos que aborda solamente uno de los autores ({comparison.uniqueAspects.length})
        </h3>
        {comparison.uniqueAspects.length === 0 ? (
          <p className="text-xs text-[#66756F]">
            No se registraron temas exclusivos con evidencia diferenciada en este alcance.
          </p>
        ) : (
          <div className="space-y-2.5">
            {comparison.uniqueAspects.map((u, idx) => {
              const isOriginal = u.group === 'original';
              return (
                <div
                  key={`uniq-${idx}`}
                  className={`rounded-lg border p-3.5 space-y-1.5 ${
                    isOriginal
                      ? 'border-[#CFE0D5] bg-[#F5FAF7]'
                      : 'border-[#EADBBF] bg-[#FAF5EB]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="font-semibold text-[#131B18]">{u.topic}</p>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(u.documentId)}
                      className={`font-medium hover:underline text-left ${
                        isOriginal ? 'text-[#14532D]' : 'text-[#7A4F0B]'
                      }`}
                    >
                      {u.author || u.title}
                      {u.page !== null ? ` · Pág. ${u.page}` : ''} · {EVIDENCE_LABEL[u.evidenceType]}
                    </button>
                  </div>
                  <p className="text-xs text-[#43504B] leading-relaxed">{u.description}</p>
                  {u.excerpt && (
                    <p
                      className={`text-[11px] leading-relaxed border-l-2 pl-2 border-[#43504B]/30 text-[#43504B] ${
                        u.evidenceType === 'cita-textual' ? 'italic' : ''
                      }`}
                    >
                      {u.evidenceType === 'cita-textual' ? `“${u.excerpt}”` : u.excerpt}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* D. Aplicaciones prácticas (interpretación de la IA) */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#43504B] uppercase tracking-wide flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-[#14532D]" />
            D. Aplicaciones prácticas al entrenamiento ({comparison.practicalApplications.length})
          </h3>
          <span className="text-[11px] text-[#66756F] italic">
            Interpretación elaborada por la IA a partir de los hallazgos
          </span>
        </div>
        {comparison.practicalApplications.length === 0 ? (
          <p className="text-xs text-[#66756F]">
            Sin base documental suficiente para derivar aplicaciones prácticas concretas.
          </p>
        ) : (
          <div className="space-y-3">
            {comparison.practicalApplications.map((app, idx) => (
              <div
                key={`prac-${idx}`}
                className="rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-2"
              >
                <p className="text-sm font-semibold text-[#131B18]">{app.title}</p>
                <p className="text-xs text-[#131B18] leading-relaxed">{app.application}</p>
                {app.groundedIn.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <p className="text-[11px] font-medium text-[#66756F]">Fundamentado en:</p>
                    <div className="flex flex-wrap gap-2">
                      {app.groundedIn.map((ref, rIdx) => (
                        <button
                          key={`prac-${idx}-ref-${rIdx}`}
                          type="button"
                          onClick={() => onOpenDocument(ref.documentId)}
                          className="text-[11px] px-2.5 py-1 rounded border border-[#E0E5E2] bg-white text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] transition-colors"
                        >
                          {ref.author || ref.title}
                          {ref.page !== null ? ` · Pág. ${ref.page}` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* E. Aspectos no comparables */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#5B3B08] uppercase tracking-wide flex items-center gap-1.5">
          <HelpCircle className="w-4 h-4" />
          E. Aspectos que no pueden compararse por falta de información (
          {comparison.uncomparableAspects.length})
        </h3>
        {comparison.uncomparableAspects.length === 0 ? (
          <p className="text-xs text-[#66756F]">
            Todas las dimensiones solicitadas contaron con evidencia suficiente para contrastarse.
          </p>
        ) : (
          <div className="space-y-2">
            {comparison.uncomparableAspects.map((item, idx) => {
              const meta = STATUS_META[item.status] ?? STATUS_META['fragmento-parcial'];
              return (
                <div
                  key={`unc-${idx}`}
                  className="rounded-lg border border-[#E0E5E2] bg-white p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#131B18]">{item.dimension}</p>
                    <p className="text-xs text-[#43504B] leading-relaxed">{item.reason}</p>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 self-start ${meta.cls}`}
                  >
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
