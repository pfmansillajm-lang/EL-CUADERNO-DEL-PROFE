import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Clock,
  Film,
  Image as ImageIcon,
  Library,
  Loader2,
  Pencil,
  RotateCcw,
  Square,
  Users,
} from 'lucide-react';
import { LibraryItem, LibraryMediaRef } from '../../types/library';
import { libraryRepository } from '../../services/libraryRepository';
import { PlannerMicrocycle, PlannerSession } from '../../types/planner';
import { PlannerTaskVideoControl } from './PlannerTaskVideoControl';
import { resolveTaskExternalVideo } from './plannerLibraryBridge';

interface PlannerQuickFieldViewProps {
  seasonName: string;
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
  initialSessionId?: string | null;
  onEditSession: (session: PlannerSession) => void;
}

function formatDate(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function FieldTaskMediaPlayer({
  media,
  title,
}: {
  media: LibraryMediaRef;
  title: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setMissing(false);

    libraryRepository
      .getMediaBlob(media.id)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setUrl(null);
          setMissing(true);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!active) return;
        setUrl(null);
        setMissing(true);
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [media.id]);

  if (missing) {
    return (
      <p className="text-[11px] text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2">
        El recurso multimedia local (<strong>{media.name}</strong>) no está disponible en este
        dispositivo. Los datos operativos del ejercicio están completos.
      </p>
    );
  }

  if (!url) {
    return (
      <p className="text-[11px] text-[#66756F] flex items-center gap-1.5 py-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14532D]" />
        Cargando multimedia local...
      </p>
    );
  }

  return media.kind === 'video' ? (
    <video
      src={url}
      controls
      playsInline
      preload="metadata"
      className="w-full max-h-[260px] rounded-lg bg-black object-contain"
    />
  ) : (
    <img
      src={url}
      alt={title}
      className="w-full max-h-[260px] rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] object-contain"
    />
  );
}

export function PlannerQuickFieldView({
  seasonName,
  microcycles,
  sessions,
  initialSessionId = null,
  onEditSession,
}: PlannerQuickFieldViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialSessionId && sessions.some((s) => s.id === initialSessionId)
      ? initialSessionId
      : sessions[0]?.id ?? ''
  );
  // Checkboxes solo locales de sesión en cancha (no alteran la planificación guardada)
  const [checkedKeys, setCheckedKeys] = useState<Record<string, boolean>>({});
  // Índice de solo lectura de Mi Biblioteca local (IndexedDB de este dispositivo)
  const [libraryById, setLibraryById] = useState<Map<string, LibraryItem>>(() => new Map());
  const [openMediaTaskIds, setOpenMediaTaskIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    libraryRepository
      .listItems()
      .then((items) => {
        if (!active) return;
        const map = new Map<string, LibraryItem>();
        for (const item of items) map.set(item.id, item);
        setLibraryById(map);
      })
      .catch(() => {
        if (active) setLibraryById(new Map());
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleMedia = (taskId: string) => {
    setOpenMediaTaskIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? sessions[0] ?? null,
    [sessions, selectedId]
  );

  const parentMicro = activeSession?.microcycleId
    ? microcycles.find((m) => m.id === activeSession.microcycleId) ?? null
    : null;

  const toggleCheck = (key: string) => {
    setCheckedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (sessions.length === 0) {
    return (
      <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 text-center space-y-2">
        <p className="font-display font-semibold text-base text-[#131B18]">
          No hay sesiones cargadas en {seasonName}
        </p>
        <p className="text-sm text-[#66756F]">
          Creá una sesión desde la vista «Estructura» para consultarla en cancha desde el teléfono o
          tablet.
        </p>
      </div>
    );
  }

  const totalTasks =
    activeSession?.blocks.reduce((acc, b) => acc + b.tasks.length, 0) ?? 0;
  const doneTasks = activeSession
    ? activeSession.blocks.reduce(
        (acc, b) =>
          acc + b.tasks.filter((t) => checkedKeys[`${activeSession.id}:${t.id}`]).length,
        0
      )
    : 0;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E0E5E2] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <label
            htmlFor="field-session-select"
            className="block text-[11px] font-semibold text-[#14532D] mb-1"
          >
            Consulta rápida en cancha — Seleccioná la sesión
          </label>
          <select
            id="field-session-select"
            value={activeSession?.id ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg border border-[#E0E5E2] bg-white"
          >
            {sessions.map((s) => {
              const mc = microcycles.find((m) => m.id === s.microcycleId);
              return (
                <option key={s.id} value={s.id}>
                  {s.date ? `${formatDate(s.date)} · ` : ''}
                  {s.name}
                  {mc ? ` (${mc.name})` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {activeSession && (
          <div className="flex items-center gap-2 shrink-0">
            {totalTasks > 0 && (
              <button
                type="button"
                onClick={() => setCheckedKeys({})}
                className="min-h-[44px] px-3 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reiniciar marcas
              </button>
            )}
            <button
              type="button"
              onClick={() => onEditSession(activeSession)}
              className="min-h-[44px] px-3.5 rounded-lg bg-[#14532D] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              Editar
            </button>
          </div>
        )}
      </div>

      {activeSession && (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="space-y-2 border-b border-[#EFF2F0] pb-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#66756F]">
              {parentMicro && (
                <span className="font-semibold text-[#14532D]">
                  Microciclo #{parentMicro.number}: {parentMicro.name}
                </span>
              )}
              {activeSession.date && (
                <span className="font-mono">{formatDate(activeSession.date)}</span>
              )}
              {activeSession.schedule && (
                <span className="font-mono">{activeSession.schedule}</span>
              )}
              {activeSession.durationMinutes > 0 && (
                <span className="inline-flex items-center gap-1 font-mono text-[#131B18] font-medium">
                  <Clock className="w-3.5 h-3.5 text-[#14532D]" />
                  {activeSession.durationMinutes} min
                </span>
              )}
            </div>

            <h3 className="font-display text-2xl font-bold text-[#131B18]">
              {activeSession.name}
            </h3>

            {(activeSession.plannedIntensity || activeSession.volume || totalTasks > 0) && (
              <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                {activeSession.plannedIntensity && (
                  <span className="text-[#7A4F0B] font-medium">
                    Intensidad: {activeSession.plannedIntensity}
                  </span>
                )}
                {activeSession.volume && (
                  <span className="text-[#43504B]">Volumen: {activeSession.volume}</span>
                )}
                {totalTasks > 0 && (
                  <span className="font-mono font-semibold text-[#14532D]">
                    Progreso en vivo: {doneTasks}/{totalTasks} tareas
                  </span>
                )}
              </div>
            )}

            {activeSession.objectives && (
              <p className="text-sm text-[#131B18] pt-1 leading-relaxed">
                {activeSession.objectives}
              </p>
            )}
          </div>

          {/* Contenidos rápidos */}
          {(activeSession.physicalContent ||
            activeSession.technicalContent ||
            activeSession.tacticalContent) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {activeSession.physicalContent && (
                <div className="rounded-xl bg-[#F6F7F6] border border-[#E0E5E2] p-3">
                  <p className="font-semibold text-[#14532D] mb-1">Físico</p>
                  <p className="text-[#131B18] leading-snug">{activeSession.physicalContent}</p>
                </div>
              )}
              {activeSession.technicalContent && (
                <div className="rounded-xl bg-[#F6F7F6] border border-[#E0E5E2] p-3">
                  <p className="font-semibold text-[#14532D] mb-1">Técnico</p>
                  <p className="text-[#131B18] leading-snug">{activeSession.technicalContent}</p>
                </div>
              )}
              {activeSession.tacticalContent && (
                <div className="rounded-xl bg-[#F6F7F6] border border-[#E0E5E2] p-3">
                  <p className="font-semibold text-[#14532D] mb-1">Táctico</p>
                  <p className="text-[#131B18] leading-snug">{activeSession.tacticalContent}</p>
                </div>
              )}
            </div>
          )}

          {/* Bloques y tareas legibles en cancha */}
          {activeSession.blocks.length === 0 ? (
            <p className="text-sm text-[#66756F]">
              Esta sesión todavía no tiene bloques cargados.
            </p>
          ) : (
            <div className="space-y-4">
              {activeSession.blocks.map((block, bIdx) => (
                <div
                  key={block.id}
                  className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-3"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h4 className="font-display text-lg font-bold text-[#131B18]">
                      {bIdx + 1}. {block.name}
                    </h4>
                    {block.durationMinutes > 0 && (
                      <span className="font-mono text-sm font-semibold text-[#14532D] shrink-0">
                        {block.durationMinutes} min
                      </span>
                    )}
                  </div>
                  {block.objective && (
                    <p className="text-xs text-[#43504B] leading-snug">{block.objective}</p>
                  )}

                  {block.tasks.length > 0 && (
                    <div className="space-y-2.5">
                      {block.tasks.map((task) => {
                        const key = `${activeSession.id}:${task.id}`;
                        const checked = Boolean(checkedKeys[key]);
                        const originItem = task.originLibraryItemId
                          ? libraryById.get(task.originLibraryItemId)
                          : undefined;
                        const externalVideo = resolveTaskExternalVideo(task.notes, originItem);
                        const hasLocalMediaRef = Boolean(originItem?.media);
                        const notesIndicatesLocalMedia = /Multimedia local:/i.test(task.notes || '');
                        const localMediaMissingOnDevice =
                          Boolean(task.originLibraryItemId) &&
                          notesIndicatesLocalMedia &&
                          !hasLocalMediaRef;
                        const mediaExpanded = Boolean(openMediaTaskIds[task.id]);

                        return (
                          <div
                            key={task.id}
                            className={`rounded-xl border p-3.5 transition-colors space-y-2.5 ${
                              checked
                                ? 'border-[#C4D9CC] bg-[#E9F2EC] opacity-85'
                                : 'border-[#E0E5E2] bg-white'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleCheck(key)}
                              className="w-full text-left flex items-start gap-2.5 min-h-[32px]"
                            >
                              {checked ? (
                                <CheckSquare className="w-5 h-5 text-[#14532D] shrink-0 mt-0.5" />
                              ) : (
                                <Square className="w-5 h-5 text-[#66756F] shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p
                                    className={`text-sm font-semibold ${
                                      checked ? 'line-through text-[#43504B]' : 'text-[#131B18]'
                                    }`}
                                  >
                                    {task.name}
                                  </p>
                                  {task.originLibraryItemId && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#14532D] bg-[#E9F2EC] border border-[#C4D9CC] rounded px-1.5 py-0.5">
                                      <Library className="w-2.5 h-2.5" />
                                      Mi Biblioteca
                                    </span>
                                  )}
                                </div>
                                {task.objective && (
                                  <p className="text-xs font-medium text-[#131B18]/85 leading-snug">
                                    {task.objective}
                                  </p>
                                )}
                                {task.description && (
                                  <p className="text-xs text-[#43504B] leading-relaxed whitespace-pre-wrap">
                                    {task.description}
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-[#131B18] pt-0.5">
                                  {task.duration && <span>⏱ {task.duration}</span>}
                                  {task.setsReps && <span>↻ {task.setsReps}</span>}
                                  {task.rest && <span>Pausa: {task.rest}</span>}
                                  {task.players && (
                                    <span className="inline-flex items-center gap-1">
                                      <Users className="w-3 h-3 text-[#14532D]" />
                                      {task.players}
                                    </span>
                                  )}
                                  {task.space && <span>Espacio: {task.space}</span>}
                                  {task.intensity && (
                                    <span className="text-[#7A4F0B]">{task.intensity}</span>
                                  )}
                                </div>
                                {task.materials && (
                                  <p className="text-xs text-[#66756F]">
                                    Materiales: {task.materials}
                                  </p>
                                )}
                                {task.notes && (
                                  <p className="text-xs text-[#66756F] italic whitespace-pre-wrap">
                                    {task.notes}
                                  </p>
                                )}
                              </div>
                            </button>

                            {/* Controles multimedia / plataforma original (fuera del botón de checkbox) */}
                            {(hasLocalMediaRef || externalVideo || localMediaMissingOnDevice) && (
                              <div className="pl-7 space-y-2.5">
                                {externalVideo && (
                                  <PlannerTaskVideoControl
                                    meta={externalVideo}
                                    title={task.name}
                                  />
                                )}

                                {hasLocalMediaRef && originItem?.media && (
                                  <button
                                    type="button"
                                    onClick={() => toggleMedia(task.id)}
                                    className="min-h-[34px] px-3 py-1 rounded-lg border border-[#C4D9CC] bg-[#F4F8F5] hover:bg-[#E9F2EC] text-xs font-medium text-[#14532D] inline-flex items-center gap-1.5"
                                  >
                                    {originItem.media.kind === 'video' ? (
                                      <Film className="w-3.5 h-3.5" />
                                    ) : (
                                      <ImageIcon className="w-3.5 h-3.5" />
                                    )}
                                    {mediaExpanded
                                      ? 'Ocultar recurso local'
                                      : originItem.media.kind === 'video'
                                        ? 'Ver video local'
                                        : 'Ver imagen local'}
                                  </button>
                                )}

                                {mediaExpanded && originItem?.media && (
                                  <FieldTaskMediaPlayer
                                    media={originItem.media}
                                    title={task.name}
                                  />
                                )}

                                {localMediaMissingOnDevice && (
                                  <p className="text-[11px] text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-1.5">
                                    Video/imagen local de Mi Biblioteca no disponible en este
                                    dispositivo; la ficha operativa está completa.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {activeSession.notes && (
            <p className="text-xs text-[#43504B] pt-3 border-t border-[#EFF2F0] whitespace-pre-wrap">
              <strong>Observaciones:</strong> {activeSession.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
