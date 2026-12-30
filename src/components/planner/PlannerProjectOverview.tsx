import { useState } from 'react';
import {
  ArrowRight,
  CalendarRange,
  Check,
  ExternalLink,
  FileText,
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Target,
  X,
} from 'lucide-react';
import { Season } from '../../types/domain';
import {
  PlanNode,
  PlannerMicrocycle,
  PlannerSession,
} from '../../types/planner';
import {
  ALSINA_2027_PDF_URL,
  ALSINA_2027_WEEKS,
  buildAlsina2027ImportPlan,
  isAlsina2027Project,
} from '../../data/alsina2027PlanData';
import { PLANNER_LIMITS } from '../../services/plannerRepository';
import { PlannerAlsinaImportModal } from './PlannerAlsinaImportModal';

interface PlannerProjectOverviewProps {
  season: Season;
  nodes: PlanNode[];
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
  ownerId?: string;
  onSaveSeason: (season: Season, isNew: boolean) => Promise<void>;
  onSaveMicrocycle?: (micro: PlannerMicrocycle, isNew: boolean) => Promise<PlannerMicrocycle>;
  onSaveSession?: (session: PlannerSession, isNew: boolean) => Promise<PlannerSession>;
  onImportSeasonStages: () => Promise<void>;
  onCreateNode: (defaultParentId: string) => void;
  onEditNode: (node: PlanNode) => void;
  onCreateMicrocycle: (defaultParentNodeId: string) => void;
  onCreateSession: (defaultMicrocycleId: string, defaultParentNodeId: string) => void;
  onGoToWeeks: () => void;
  onOpenFieldSession: (sessionId: string) => void;
}

function fmtDate(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function PlannerProjectOverview({
  season,
  nodes,
  microcycles,
  sessions,
  ownerId = 'owner-local',
  onSaveSeason,
  onSaveMicrocycle,
  onSaveSession,
  onImportSeasonStages,
  onCreateNode,
  onEditNode,
  onCreateMicrocycle,
  onCreateSession,
  onGoToWeeks,
  onOpenFieldSession,
}: PlannerProjectOverviewProps) {
  const [editingObjectives, setEditingObjectives] = useState(false);
  const [objectivesDraft, setObjectivesDraft] = useState(season.generalObjectives);
  const [competitionsDraft, setCompetitionsDraft] = useState(season.competitions);
  const [notesDraft, setNotesDraft] = useState(season.notes);
  const [savingSeason, setSavingSeason] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [showAlsinaImport, setShowAlsinaImport] = useState(false);

  const showAlsinaCard = isAlsina2027Project(season);
  const alsinaStatus = showAlsinaCard
    ? buildAlsina2027ImportPlan(season, microcycles, sessions, ownerId)
    : null;

  const rootNodes = nodes
    .filter((n) => !n.parentId)
    .sort((a, b) => a.order - b.order || (a.startDate || '').localeCompare(b.startDate || ''));

  const sortedMicros = [...microcycles].sort(
    (a, b) => a.order - b.order || a.number - b.number
  );

  const upcomingSessions = [...sessions]
    .sort((a, b) => {
      if (a.date && b.date) return a.date.localeCompare(b.date);
      if (a.date) return -1;
      if (b.date) return 1;
      return a.order - b.order;
    })
    .slice(0, 6);

  const startEditingObjectives = () => {
    setObjectivesDraft(season.generalObjectives);
    setCompetitionsDraft(season.competitions);
    setNotesDraft(season.notes);
    setSaveError('');
    setEditingObjectives(true);
  };

  const handleSaveObjectives = async () => {
    setSavingSeason(true);
    setSaveError('');
    try {
      await onSaveSeason(
        {
          ...season,
          generalObjectives: objectivesDraft.trim(),
          competitions: competitionsDraft.trim(),
          notes: notesDraft.trim(),
        },
        false
      );
      setEditingObjectives(false);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'No se pudieron guardar los objetivos del proyecto.'
      );
    } finally {
      setSavingSeason(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Fuente documental PDF e importación segura para Alsina 2027 */}
      {showAlsinaCard && alsinaStatus && (
        <section className="rounded-2xl border border-[#CFE0D5] bg-[#F4F8F5] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white border border-[#CFE0D5] text-[#14532D] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="font-display font-bold text-sm sm:text-base text-[#131B18]">
                Documento base: Planificación Alsina 2027 (PDF)
              </h3>
              <p className="text-xs text-[#43504B] leading-relaxed">
                {alsinaStatus.weeksToCreate === 0 && !alsinaStatus.hasSeasonUpdates ? (
                  <>
                    Las <strong>{ALSINA_2027_WEEKS.length} semanas</strong> base del PDF ya están
                    incorporadas en este proyecto. El PDF original permanece disponible como fuente
                    documental.
                  </>
                ) : (
                  <>
                    Estructura verificada de <strong>7 semanas</strong> (07/12/2026 – 24/01/2027),
                    semana tipo MD-5/MD-4/MD-2/MD-1 + domingo MD sin sesión y 4 bloques (18/25/45/13
                    min). Pendientes de incorporar: <strong>{alsinaStatus.weeksToCreate}</strong>{' '}
                    semanas y <strong>{alsinaStatus.sessionsToCreate}</strong> sesiones.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={ALSINA_2027_PDF_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3.5 rounded-lg border border-[#CFE0D5] bg-white hover:border-[#14532D] text-xs font-medium text-[#14532D] inline-flex items-center gap-1.5"
            >
              Ver PDF original
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            {onSaveMicrocycle && onSaveSession && (
              <button
                type="button"
                onClick={() => setShowAlsinaImport(true)}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                {alsinaStatus.weeksToCreate === 0 && !alsinaStatus.hasSeasonUpdates
                  ? 'Revisar vista previa'
                  : 'Revisar e importar PDF'}
              </button>
            )}
          </div>
        </section>
      )}

      {showAlsinaImport && onSaveMicrocycle && onSaveSession && (
        <PlannerAlsinaImportModal
          season={season}
          existingMicrocycles={microcycles}
          existingSessions={sessions}
          ownerId={ownerId}
          onSaveSeason={onSaveSeason}
          onSaveMicrocycle={onSaveMicrocycle}
          onSaveSession={onSaveSession}
          onClose={() => setShowAlsinaImport(false)}
          onCompleted={() => {
            setShowAlsinaImport(false);
            onGoToWeeks();
          }}
        />
      )}

      {/* Objetivos generales del proyecto (edición directa en el lugar) */}
      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[#14532D] shrink-0" aria-hidden="true" />
            <h3 className="font-display font-bold text-lg text-[#131B18]">
              Objetivos generales del proyecto
            </h3>
          </div>
          {!editingObjectives && (
            <button
              type="button"
              onClick={startEditingObjectives}
              className="min-h-[36px] px-3 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-xs font-medium text-[#43504B] inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              {season.generalObjectives ? 'Editar' : 'Cargar objetivos'}
            </button>
          )}
        </div>

        {editingObjectives ? (
          <div className="space-y-3.5">
            <div>
              <label
                htmlFor="proj-obj-draft"
                className="block text-xs font-medium text-[#43504B] mb-1"
              >
                Objetivos generales
              </label>
              <textarea
                id="proj-obj-draft"
                rows={4}
                maxLength={PLANNER_LIMITS.notes}
                value={objectivesDraft}
                onChange={(e) => setObjectivesDraft(e.target.value)}
                placeholder="Definí los objetivos principales físicos, técnicos, tácticos y formativos del proyecto..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="proj-comp-draft"
                  className="block text-xs font-medium text-[#43504B] mb-1"
                >
                  Competencias / amistosos clave
                </label>
                <textarea
                  id="proj-comp-draft"
                  rows={2}
                  maxLength={PLANNER_LIMITS.competitions}
                  value={competitionsDraft}
                  onChange={(e) => setCompetitionsDraft(e.target.value)}
                  placeholder="Torneos, fecha estimada de inicio, partidos amistosos..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                />
              </div>
              <div>
                <label
                  htmlFor="proj-notes-draft"
                  className="block text-xs font-medium text-[#43504B] mb-1"
                >
                  Notas de planificación
                </label>
                <textarea
                  id="proj-notes-draft"
                  rows={2}
                  maxLength={PLANNER_LIMITS.notes}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Disponibilidad de cancha, días de entrenamiento, recursos..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>

            {saveError && (
              <p className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-3 py-2 text-xs text-[#9E2A2B]">
                {saveError}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingSeason}
                onClick={() => setEditingObjectives(false)}
                className="min-h-[38px] px-3.5 rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingSeason}
                onClick={() => void handleSaveObjectives()}
                className="min-h-[38px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {savingSeason ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Guardar objetivos
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {season.generalObjectives ? (
              <p className="text-sm text-[#131B18] leading-relaxed whitespace-pre-wrap">
                {season.generalObjectives}
              </p>
            ) : (
              <p className="text-sm text-[#66756F]">
                Todavía no cargaste los objetivos generales de este proyecto.
              </p>
            )}

            {(season.competitions || season.notes) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#EFF2F0] text-xs">
                {season.competitions && (
                  <div className="space-y-1">
                    <p className="font-semibold text-[#43504B]">Competencias y amistosos</p>
                    <p className="text-[#131B18] leading-relaxed whitespace-pre-wrap">
                      {season.competitions}
                    </p>
                  </div>
                )}
                {season.notes && (
                  <div className="space-y-1">
                    <p className="font-semibold text-[#43504B]">Notas de planificación</p>
                    <p className="text-[#131B18] leading-relaxed whitespace-pre-wrap">
                      {season.notes}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Etapas y bloques del proyecto */}
      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-lg text-[#131B18] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#14532D] shrink-0" aria-hidden="true" />
              Etapas y bloques
            </h3>
            <p className="text-xs text-[#66756F]">
              Grandes tramos del proyecto con sus fechas y objetivos específicos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {season.stages.length > 0 && rootNodes.length === 0 && (
              <button
                type="button"
                onClick={() => void onImportSeasonStages()}
                className="min-h-[36px] px-3 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] text-[#14532D] text-xs font-medium"
              >
                Activar {season.stages.length} etapas de la temporada
              </button>
            )}
            <button
              type="button"
              onClick={() => onCreateNode('')}
              className="min-h-[36px] px-3 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-xs font-medium text-[#43504B] inline-flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Agregar etapa / bloque
            </button>
          </div>
        </div>

        {rootNodes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {rootNodes.map((node) => {
              const childNodes = nodes.filter((n) => n.parentId === node.id);
              const subtreeIds = new Set<string>([node.id]);
              const stack = [node.id];
              while (stack.length > 0) {
                const curr = stack.pop()!;
                for (const cand of nodes) {
                  if (cand.parentId === curr && !subtreeIds.has(cand.id)) {
                    subtreeIds.add(cand.id);
                    stack.push(cand.id);
                  }
                }
              }
              const linkedMicros = microcycles.filter((m) => subtreeIds.has(m.parentNodeId));
              const microIds = new Set(linkedMicros.map((m) => m.id));
              const linkedSessions = sessions.filter(
                (s) => subtreeIds.has(s.parentNodeId) || microIds.has(s.microcycleId)
              );

              return (
                <div
                  key={node.id}
                  className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#14532D]">
                        {node.customLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditNode(node)}
                        aria-label={`Editar ${node.name}`}
                        className="p-1 rounded text-[#66756F] hover:text-[#14532D]"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <h4 className="font-display font-bold text-base text-[#131B18]">
                      {node.name}
                    </h4>

                    {(node.startDate || node.endDate) && (
                      <p className="font-mono text-[11px] text-[#66756F]">
                        {fmtDate(node.startDate) || 's/f'} — {fmtDate(node.endDate) || 's/f'}
                      </p>
                    )}

                    {(node.objectives || node.description) && (
                      <p className="text-xs text-[#43504B] leading-relaxed line-clamp-3">
                        {node.objectives || node.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#E0E5E2] text-[11px] text-[#66756F]">
                    <span className="font-mono tabular-nums">
                      {childNodes.length > 0 ? `${childNodes.length} sub · ` : ''}
                      {linkedMicros.length} {linkedMicros.length === 1 ? 'semana' : 'semanas'} ·{' '}
                      {linkedSessions.length}{' '}
                      {linkedSessions.length === 1 ? 'sesión' : 'sesiones'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onCreateMicrocycle(node.id)}
                      className="font-medium text-[#14532D] hover:underline inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      Semana
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : season.stages.length > 0 ? (
          <div className="space-y-3">
            <p className="text-xs text-[#66756F]">
              Estas etapas provienen de la configuración base de la temporada. Podés activarlas para
              organizar semanas y sesiones dentro de cada una.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {season.stages.map((stage) => (
                <div
                  key={stage.id}
                  className="rounded-xl border border-dashed border-[#C4D9CC] bg-[#F5FAF7] p-4 space-y-1"
                >
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#14532D]">
                    Etapa
                  </p>
                  <h4 className="font-display font-bold text-base text-[#131B18]">{stage.name}</h4>
                  {(stage.startDate || stage.endDate) && (
                    <p className="font-mono text-[11px] text-[#66756F]">
                      {fmtDate(stage.startDate) || 's/f'} — {fmtDate(stage.endDate) || 's/f'}
                    </p>
                  )}
                  {stage.objective && (
                    <p className="text-xs text-[#43504B] leading-relaxed">{stage.objective}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] p-5 text-center space-y-2">
            <p className="text-sm text-[#43504B]">
              Este proyecto todavía no tiene etapas o bloques definidos.
            </p>
            <p className="text-xs text-[#66756F]">
              Podés agregar una etapa para agrupar semanas, o ir directo a «Semanas y sesiones».
            </p>
          </div>
        )}
      </section>

      {/* Resumen de la organización temporal */}
      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-lg text-[#131B18] flex items-center gap-2">
              <CalendarRange className="w-4 h-4 text-[#14532D] shrink-0" aria-hidden="true" />
              Organización temporal
            </h3>
            <p className="text-xs text-[#66756F]">
              Vista rápida de las semanas planificadas y las sesiones próximas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCreateSession('', '')}
              className="min-h-[36px] px-3 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-xs font-medium text-[#43504B] inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Nueva sesión
            </button>
            <button
              type="button"
              onClick={onGoToWeeks}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              Ir a Semanas y sesiones
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {sortedMicros.length === 0 && sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#43504B]">
              Aún no cargaste semanas ni sesiones. Empezá creando la primera semana o una sesión
              directa.
            </p>
            <button
              type="button"
              onClick={() => onCreateMicrocycle('')}
              className="min-h-[38px] px-3.5 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] text-[#14532D] text-xs font-medium inline-flex items-center justify-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Crear primera semana
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {sortedMicros.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {sortedMicros.map((micro) => {
                  const mSessions = sessions.filter((s) => s.microcycleId === micro.id);
                  const parentNode = nodes.find((n) => n.id === micro.parentNodeId);
                  return (
                    <button
                      key={micro.id}
                      type="button"
                      onClick={onGoToWeeks}
                      className="text-left rounded-xl border border-[#CFE0D5] bg-[#F5FAF7] hover:border-[#14532D] p-3.5 space-y-1 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="font-semibold text-[#14532D]">
                          Semana #{micro.number}
                        </span>
                        {(micro.startDate || micro.endDate) && (
                          <span className="text-[#66756F]">
                            {fmtDate(micro.startDate).slice(0, 5)}–
                            {fmtDate(micro.endDate).slice(0, 5)}
                          </span>
                        )}
                      </div>
                      <p className="font-medium text-sm text-[#131B18] truncate">{micro.name}</p>
                      <p className="text-[11px] text-[#43504B]">
                        {mSessions.length} {mSessions.length === 1 ? 'sesión' : 'sesiones'} ·{' '}
                        {micro.days.length} {micro.days.length === 1 ? 'día' : 'días'}
                        {parentNode ? ` · ${parentNode.name}` : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {upcomingSessions.length > 0 && (
              <div className="pt-3 border-t border-[#EFF2F0] space-y-2">
                <p className="text-xs font-semibold text-[#43504B]">
                  Acceso rápido a sesiones (Consulta cancha)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {upcomingSessions.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => onOpenFieldSession(sess.id)}
                      className="text-left rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] px-3 py-2.5 text-xs space-y-0.5 transition-colors"
                    >
                      <p className="font-semibold text-[#131B18] truncate">{sess.name}</p>
                      <p className="font-mono text-[11px] text-[#66756F]">
                        {sess.date ? `${fmtDate(sess.date)} · ` : ''}
                        {sess.durationMinutes > 0 ? `${sess.durationMinutes} min` : 'Sin duración'}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
