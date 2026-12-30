import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  ShieldCheck,
  SkipForward,
  X,
} from 'lucide-react';
import { Season } from '../../types/domain';
import { PlannerMicrocycle, PlannerSession } from '../../types/planner';
import {
  ALSINA_2027_PDF_URL,
  ALSINA_2027_PHYSICAL_PARAMS,
  ALSINA_2027_REFERENCE_SESSION_MINUTES,
  ALSINA_2027_SESSION_BLOCKS,
  buildAlsina2027ImportPlan,
  createFreshBlocksForImport,
  createFreshDaysForImport,
} from '../../data/alsina2027PlanData';
import { createBuilderId } from '../../services/plannerBuilderRepository';

interface PlannerAlsinaImportModalProps {
  season: Season;
  existingMicrocycles: PlannerMicrocycle[];
  existingSessions: PlannerSession[];
  ownerId: string;
  onSaveSeason: (season: Season, isNew: boolean) => Promise<void>;
  onSaveMicrocycle: (micro: PlannerMicrocycle, isNew: boolean) => Promise<PlannerMicrocycle>;
  onSaveSession: (session: PlannerSession, isNew: boolean) => Promise<PlannerSession>;
  onClose: () => void;
  onCompleted: () => void;
}

function fmtDateAR(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function PlannerAlsinaImportModal({
  season,
  existingMicrocycles,
  existingSessions,
  ownerId,
  onSaveSeason,
  onSaveMicrocycle,
  onSaveSession,
  onClose,
  onCompleted,
}: PlannerAlsinaImportModalProps) {
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [resultSummary, setResultSummary] = useState<{
    seasonUpdated: boolean;
    weeksCreated: number;
    sessionsCreated: number;
    weeksSkipped: number;
    sessionsSkipped: number;
  } | null>(null);

  // Calculamos el plan en vivo contra los registros reales cargados del proyecto
  const plan = useMemo(
    () => buildAlsina2027ImportPlan(season, existingMicrocycles, existingSessions, ownerId),
    [season, existingMicrocycles, existingSessions, ownerId]
  );

  const nothingToImport =
    !plan.hasSeasonUpdates && plan.weeksToCreate === 0 && plan.sessionsToCreate === 0;

  const handleConfirmImport = async () => {
    if (importing || nothingToImport) return;
    setImporting(true);
    setErrorMsg('');
    let seasonUpdated = false;
    let weeksCreated = 0;
    let sessionsCreated = 0;

    try {
      // 1. Actualizar solo campos vacíos / anexar en Season sin borrar texto previo
      if (plan.hasSeasonUpdates) {
        setProgressText('Actualizando datos generales y parámetros técnicos del proyecto...');
        await onSaveSeason(plan.updatedSeason, false);
        seasonUpdated = true;
      }

      // 2. Calcular orden base seguro para no alterar microciclos/sesiones existentes
      let nextMicroOrder =
        existingMicrocycles.length > 0
          ? Math.max(...existingMicrocycles.map((m) => m.order || 0)) + 1
          : 0;
      let nextSessionOrder =
        existingSessions.length > 0
          ? Math.max(...existingSessions.map((s) => s.order || 0)) + 1
          : 0;

      // 3. Crear únicamente las semanas faltantes y sus 4 sesiones (MD-5, MD-4, MD-2, MD-1)
      for (const weekItem of plan.weeks) {
        if (weekItem.status === 'skip') continue;

        setProgressText(`Guardando Semana ${weekItem.spec.number} de 7...`);
        const savedMicro = await onSaveMicrocycle(
          {
            ...weekItem.microPayload,
            id: createBuilderId('micro'),
            order: nextMicroOrder++,
            days: createFreshDaysForImport(weekItem.days),
            createdAt: '',
            updatedAt: '',
          },
          true
        );
        weeksCreated += 1;

        for (const sessItem of weekItem.sessions) {
          if (sessItem.status === 'skip') continue;

          setProgressText(
            `Guardando Semana ${weekItem.spec.number} · ${sessItem.weekdayLabel} (${sessItem.anchor})...`
          );
          await onSaveSession(
            {
              ...sessItem.payload,
              id: createBuilderId('sess'),
              microcycleId: savedMicro.id,
              order: nextSessionOrder++,
              blocks: createFreshBlocksForImport(),
              createdAt: '',
              updatedAt: '',
            },
            true
          );
          sessionsCreated += 1;
        }
      }

      setProgressText('');
      setResultSummary({
        seasonUpdated,
        weeksCreated,
        sessionsCreated,
        weeksSkipped: plan.weeksToSkip,
        sessionsSkipped: plan.sessionsToSkip,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la importación. Los registros ya guardados se conservaron sin duplicados.'
      );
      setProgressText('');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#131B18]/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alsina-import-title"
    >
      <div className="bg-white border border-[#E0E5E2] rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <header className="px-5 py-4 border-b border-[#E0E5E2] flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[#14532D]">
              <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Importación segura desde PDF</span>
            </div>
            <h2
              id="alsina-import-title"
              className="font-display font-bold text-lg sm:text-xl text-[#131B18] truncate"
            >
              Pretemporada Alsina 2027 · Vista previa en vivo
            </h2>
            <p className="text-xs text-[#66756F]">
              Destino: <strong className="text-[#131B18]">{season.name}</strong> · Opción B (7
              semanas directas en la temporada, sin nodos intermedios).
            </p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={resultSummary ? onCompleted : onClose}
            aria-label="Cerrar ventana"
            className="w-9 h-9 rounded-lg border border-[#E0E5E2] text-[#43504B] hover:text-[#131B18] hover:bg-[#F7F9F8] inline-flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {resultSummary ? (
            <div className="rounded-2xl border border-[#BFD8C7] bg-[#E9F2EC] p-5 space-y-3 text-[#14532D]">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden="true" />
                <h3 className="font-display font-bold text-lg">Importación completada</h3>
              </div>
              <ul className="text-sm space-y-1.5 text-[#131B18]">
                <li>
                  • <strong>Semanas creadas:</strong> {resultSummary.weeksCreated}
                  {resultSummary.weeksSkipped > 0 &&
                    ` (${resultSummary.weeksSkipped} omitidas por ya existir)`}
                </li>
                <li>
                  • <strong>Sesiones plantilla creadas:</strong> {resultSummary.sessionsCreated}{' '}
                  (con 4 bloques: 18 / 25 / 45 / 13 min, sin ejercicios inventados)
                  {resultSummary.sessionsSkipped > 0 &&
                    ` · ${resultSummary.sessionsSkipped} omitidas`}
                </li>
                <li>
                  • <strong>Sesiones en domingo:</strong> 0 (domingo guardado solo como referencia
                  MD)
                </li>
                <li>
                  • <strong>Datos generales de la temporada:</strong>{' '}
                  {resultSummary.seasonUpdated
                    ? 'completados/anexados sin borrar información previa'
                    : 'ya estaban cargados, sin cambios'}
                </li>
              </ul>
              <p className="text-xs text-[#43504B]">
                No se crearon proyectos duplicados, no se sobrescribió ningún registro existente y
                el PDF original permanece accesible desde Planificación general.
              </p>
            </div>
          ) : (
            <>
              {/* Resumen de verificación real contra Firestore/estado actual */}
              <section className="rounded-xl border border-[#CFE0D5] bg-[#F4F8F5] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#14532D]">
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Verificación en vivo contra tus registros actuales</span>
                  </div>
                  <a
                    href={ALSINA_2027_PDF_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline"
                  >
                    Ver PDF original
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="bg-white border border-[#DCE8E0] rounded-lg px-3 py-2">
                    <p className="text-[#66756F]">Semanas a crear</p>
                    <p className="font-mono text-base font-semibold text-[#14532D]">
                      {plan.weeksToCreate}
                    </p>
                  </div>
                  <div className="bg-white border border-[#DCE8E0] rounded-lg px-3 py-2">
                    <p className="text-[#66756F]">Semanas omitidas</p>
                    <p className="font-mono text-base font-semibold text-[#7A4F0B]">
                      {plan.weeksToSkip}
                    </p>
                  </div>
                  <div className="bg-white border border-[#DCE8E0] rounded-lg px-3 py-2">
                    <p className="text-[#66756F]">Sesiones a crear</p>
                    <p className="font-mono text-base font-semibold text-[#14532D]">
                      {plan.sessionsToCreate}
                    </p>
                  </div>
                  <div className="bg-white border border-[#DCE8E0] rounded-lg px-3 py-2">
                    <p className="text-[#66756F]">Sesiones omitidas</p>
                    <p className="font-mono text-base font-semibold text-[#7A4F0B]">
                      {plan.sessionsToSkip}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[#43504B] leading-relaxed">
                  Registros actuales detectados en este proyecto:{' '}
                  <strong>{existingMicrocycles.length}</strong> microciclos y{' '}
                  <strong>{existingSessions.length}</strong> sesiones. Cualquier semana existente
                  (mismo número o fecha inicial) y cualquier sesión en una fecha ocupada se omitirán
                  para <strong>no duplicar ni sobrescribir</strong> tus datos.
                </p>
              </section>

              {/* Cambios no destructivos en la temporada */}
              {plan.hasSeasonUpdates && (
                <section className="rounded-xl border border-[#E0E5E2] bg-white p-4 space-y-2">
                  <h3 className="text-sm font-semibold text-[#131B18]">
                    Datos generales que se completarán o anexarán en «{season.name}»
                  </h3>
                  <ul className="text-xs text-[#43504B] space-y-1">
                    {plan.seasonPatchSummary.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Vista previa de las 7 semanas */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <CalendarRange className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#131B18]">
                    7 semanas independientes (Opción B)
                  </h3>
                </div>

                <div className="space-y-2.5">
                  {plan.weeks.map((item) => {
                    const isSkip = item.status === 'skip';
                    return (
                      <article
                        key={item.spec.number}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          isSkip
                            ? 'bg-[#FAF8F4] border-[#EADBBF]'
                            : 'bg-white border-[#E0E5E2]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-[#131B18]">
                                {item.spec.name}
                              </h4>
                              <span className="text-[11px] font-medium text-[#66756F]">
                                {item.spec.phaseLabel}
                              </span>
                            </div>
                            <p className="text-xs text-[#43504B] font-mono tabular-nums">
                              {fmtDateAR(item.spec.startDate)} – {fmtDateAR(item.spec.endDate)} ·{' '}
                              {item.spec.loadDistribution}
                            </p>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${
                              isSkip
                                ? 'bg-[#FAF5EB] text-[#7A4F0B] border-[#EADBBF]'
                                : 'bg-[#E9F2EC] text-[#14532D] border-[#C4D9CC]'
                            }`}
                          >
                            {isSkip ? (
                              <>
                                <SkipForward className="w-3 h-3" aria-hidden="true" />
                                Ya existe · se omite
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                Se creará
                              </>
                            )}
                          </span>
                        </div>

                        {item.reason && (
                          <p className="text-xs text-[#7A4F0B] flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{item.reason}</span>
                          </p>
                        )}

                        <div className="text-xs text-[#43504B] space-y-1 leading-snug">
                          <p>
                            <strong className="text-[#131B18]">Objetivo:</strong>{' '}
                            {item.spec.objective}
                          </p>
                          <p>
                            <strong className="text-[#131B18]">Cualidades:</strong>{' '}
                            {item.spec.priorityQualities} ·{' '}
                            <strong className="text-[#131B18]">Control:</strong>{' '}
                            {item.spec.controlIndicator}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1">
                          {item.days.map((d) => {
                            const isSunday = d.label.includes('(MD)');
                            const isHoliday = d.notes.includes('Feriado:');
                            return (
                              <div
                                key={d.date}
                                className={`rounded-lg border px-2 py-1.5 text-[11px] leading-tight ${
                                  isSunday
                                    ? 'bg-[#F4F6F5] border-[#E0E5E2] text-[#66756F]'
                                    : isHoliday
                                      ? 'bg-[#FAF5EB] border-[#EADBBF] text-[#5B3B08]'
                                      : 'bg-[#FBFDFB] border-[#E0E5E2] text-[#131B18]'
                                }`}
                              >
                                <p className="font-semibold truncate">{d.label}</p>
                                <p className="font-mono text-[10px] opacity-80">
                                  {fmtDateAR(d.date)}
                                </p>
                                <p className="text-[10px] mt-0.5">
                                  {isSunday
                                    ? item.spec.sundayIsDebut
                                      ? 'Debut · sin sesión'
                                      : 'Ref. MD · sin sesión'
                                    : isHoliday
                                      ? 'Feriado · sesión 4 blq.'
                                      : 'Sesión 4 bloques'}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Estructura de 4 bloques por sesión */}
              <section className="rounded-xl border border-[#E0E5E2] bg-white p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-[#131B18]">
                      4 bloques de referencia por sesión (sin ejercicios inventados)
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-[#66756F]">
                    Total ref.: {ALSINA_2027_REFERENCE_SESSION_MINUTES} min
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {ALSINA_2027_SESSION_BLOCKS.map((b, idx) => (
                    <div
                      key={b.name}
                      className="rounded-lg border border-[#E0E5E2] bg-[#FAFBFB] px-3 py-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#131B18]">
                          {idx + 1}. {b.name}
                        </span>
                        <span className="font-mono text-[#14532D] shrink-0">
                          {b.durationMinutes} min ({b.originalRange})
                        </span>
                      </div>
                      <p className="text-[#43504B] leading-snug">{b.objective}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Parámetros técnicos por cualidad física (Tabla 4 del PDF) */}
              <section className="rounded-xl border border-[#E0E5E2] bg-white p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-[#131B18]">
                  Parámetros técnicos por cualidad física (se anexan a Notas del proyecto)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E0E5E2] text-[#66756F]">
                        <th className="py-1.5 pr-3 font-medium">Cualidad</th>
                        <th className="py-1.5 pr-3 font-medium">Carga (% 1RM)</th>
                        <th className="py-1.5 pr-3 font-medium">Velocidad / Potencia</th>
                        <th className="py-1.5 pr-3 font-medium">Momento ideal</th>
                        <th className="py-1.5 font-medium">Formas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1EF] text-[#43504B]">
                      {ALSINA_2027_PHYSICAL_PARAMS.map((row) => (
                        <tr key={row.quality}>
                          <td className="py-2 pr-3 font-medium text-[#131B18] whitespace-nowrap">
                            {row.quality}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">{row.load1RM}</td>
                          <td className="py-2 pr-3">{row.velocityPower}</td>
                          <td className="py-2 pr-3">{row.idealMoment}</td>
                          <td className="py-2">{row.trainingForms}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {errorMsg && (
                <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] px-4 py-3 text-xs text-[#9E2A2B]">
                  {errorMsg}
                </div>
              )}

              {progressText && (
                <div className="rounded-xl border border-[#CFE0D5] bg-[#F4F8F5] px-4 py-3 text-xs text-[#14532D] flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{progressText}</span>
                </div>
              )}

              {nothingToImport && (
                <div className="rounded-xl border border-[#BFD8C7] bg-[#E9F2EC] px-4 py-3 text-xs text-[#14532D] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    La estructura base de Alsina 2027 ya está incorporada en este proyecto. No hay
                    registros nuevos para crear.
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <footer className="px-5 py-3.5 border-t border-[#E0E5E2] bg-[#FAFBFB] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          {resultSummary ? (
            <button
              type="button"
              onClick={onCompleted}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium"
            >
              Ver Semanas y sesiones
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={importing}
                onClick={onClose}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#F4F6F5] text-sm font-medium text-[#43504B] disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || nothingToImport}
                onClick={() => void handleConfirmImport()}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                {importing && <Loader2 className="w-4 h-4 animate-spin" />}
                {importing
                  ? 'Importando...'
                  : nothingToImport
                    ? 'Ya importado'
                    : `Confirmar e importar (${plan.weeksToCreate} sem. / ${plan.sessionsToCreate} ses.)`}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
