import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarRange,
  Check,
  ExternalLink,
  FileText,
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { Season } from '../../types/domain';
import { KnowledgeAiQueryResponse, KnowledgeCitation, KnowledgeDocument } from '../../types/knowledge';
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
import {
  MAX_CONTEXTUAL_QUERY_DOCS,
  loadBibliographyCatalogOnDemand,
  runContextualBibliographyQuery,
} from './plannerBibliographyHelper';

interface PlannerProjectOverviewProps {
  season: Season;
  nodes: PlanNode[];
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
  ownerId?: string;
  cloudUid?: string | null;
  onSaveSeason: (season: Season, isNew: boolean) => Promise<void>;
  onSaveMicrocycle?: (micro: PlannerMicrocycle, isNew: boolean) => Promise<PlannerMicrocycle>;
  onSaveSession?: (session: PlannerSession, isNew: boolean) => Promise<PlannerSession>;
  onImportSeasonStages: () => Promise<void>;
  onCreateNode: (defaultParentId: string) => void;
  onEditNode: (node: PlanNode) => void;
  onEditMicrocycle?: (micro: PlannerMicrocycle) => void;
  onEditSession?: (session: PlannerSession) => void;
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
  cloudUid = null,
  onSaveSeason,
  onSaveMicrocycle,
  onSaveSession,
  onImportSeasonStages,
  onCreateNode,
  onEditNode,
  onEditMicrocycle,
  onEditSession,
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

  // Bibliografía agregada del proyecto (carga bajo demanda, cero lectura anticipada de chunks)
  const [bibCatalogLoaded, setBibCatalogLoaded] = useState(false);
  const [bibCatalogLoading, setBibCatalogLoading] = useState(false);
  const [bibCatalogError, setBibCatalogError] = useState('');
  const [bibDocs, setBibDocs] = useState<KnowledgeDocument[]>([]);
  const [bibAiOpen, setBibAiOpen] = useState(false);
  const [bibQuestion, setBibQuestion] = useState('');
  const [bibAiBusy, setBibAiBusy] = useState(false);
  const [bibAiError, setBibAiError] = useState('');
  const [bibAiResponse, setBibAiResponse] = useState<KnowledgeAiQueryResponse | null>(null);
  const [bibLastSignature, setBibLastSignature] = useState('');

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

  const projectRefs = useMemo(() => {
    const map = new Map<
      string,
      Array<{ key: string; label: string; kind: string; onJump?: () => void }>
    >();
    const add = (
      docId: string,
      entry: { key: string; label: string; kind: string; onJump?: () => void }
    ) => {
      const list = map.get(docId) ?? [];
      list.push(entry);
      map.set(docId, list);
    };

    for (const node of nodes) {
      for (const docId of node.referenceDocIds ?? []) {
        add(docId, {
          key: `node-${node.id}`,
          label: node.name,
          kind: node.customLabel || 'Etapa',
          onJump: () => onEditNode(node),
        });
      }
    }
    for (const micro of microcycles) {
      for (const docId of micro.referenceDocIds ?? []) {
        add(docId, {
          key: `micro-${micro.id}`,
          label: micro.name || `Semana ${micro.number}`,
          kind: `Sem. ${micro.number}`,
          onJump: onEditMicrocycle ? () => onEditMicrocycle(micro) : undefined,
        });
      }
    }
    for (const sess of sessions) {
      for (const docId of sess.referenceDocIds ?? []) {
        add(docId, {
          key: `sess-${sess.id}`,
          label: sess.name,
          kind: 'Sesión',
          onJump: onEditSession ? () => onEditSession(sess) : undefined,
        });
      }
    }
    return map;
  }, [nodes, microcycles, sessions, onEditNode, onEditMicrocycle, onEditSession]);

  const projectRefIds = useMemo(() => Array.from(projectRefs.keys()), [projectRefs]);

  const bibDocsById = useMemo(() => {
    const map = new Map<string, KnowledgeDocument>();
    for (const d of bibDocs) map.set(d.id, d);
    return map;
  }, [bibDocs]);

  const ensureProjectBibCatalog = async (): Promise<KnowledgeDocument[]> => {
    if (!cloudUid) {
      setBibCatalogError(
        'Conectá tu cuenta de Google en el Planificador para consultar los títulos de tu Biblioteca de conocimiento.'
      );
      return [];
    }
    setBibCatalogLoading(true);
    setBibCatalogError('');
    try {
      const res = await loadBibliographyCatalogOnDemand(cloudUid);
      setBibDocs(res.documents);
      setBibCatalogLoaded(true);
      return res.documents;
    } catch (err) {
      setBibCatalogError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el catálogo de la Biblioteca de conocimiento.'
      );
      return [];
    } finally {
      setBibCatalogLoading(false);
    }
  };

  const projectBibSignature = useMemo(
    () =>
      JSON.stringify({
        refs: projectRefIds,
        title: season.name,
        objectives: season.generalObjectives,
      }),
    [projectRefIds, season.name, season.generalObjectives]
  );

  const bibResponseIsStale = Boolean(bibAiResponse && bibLastSignature !== projectBibSignature);

  const handleRunProjectBibQuery = async () => {
    if (!cloudUid) {
      setBibAiError('Conectá tu cuenta de Google para consultar tu bibliografía con IA.');
      return;
    }
    setBibAiBusy(true);
    setBibAiError('');
    try {
      const available = bibCatalogLoaded ? bibDocs : await ensureProjectBibCatalog();
      const linkedDocs = projectRefIds
        .map((id) => available.find((d) => d.id === id))
        .filter((d): d is KnowledgeDocument => Boolean(d));
      if (linkedDocs.length === 0) {
        setBibAiError(
          'No se encontraron documentos vinculados accesibles en el catálogo actual. Vinculá documentos desde una etapa, semana o sesión.'
        );
        return;
      }
      const response = await runContextualBibliographyQuery({
        uid: cloudUid,
        selectedDocuments: linkedDocs,
        context: {
          level: 'proyecto',
          title: season.name,
          objectives: season.generalObjectives,
          notes: season.notes,
        },
        customQuestion: bibQuestion,
      });
      setBibAiResponse(response);
      setBibLastSignature(projectBibSignature);
    } catch (err) {
      setBibAiError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la consulta bibliográfica del proyecto.'
      );
    } finally {
      setBibAiBusy(false);
    }
  };

  const renderCitation = (cit: KnowledgeCitation, key: string) => (
    <div key={key} className="rounded-lg border border-[#E0E5E2] bg-white p-2.5 space-y-1 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-[#131B18] leading-snug">
          {cit.title}
          {cit.author ? <span className="font-normal text-[#43504B]"> — {cit.author}</span> : null}
        </p>
        <span className="font-mono text-[10.5px] text-[#14532D] shrink-0">
          {cit.page ? `Pág. ${cit.page}` : 'Sin página'}
        </span>
      </div>
      {cit.excerpt && (
        <div className="border-l-2 border-[#C4D9CC] pl-2 space-y-0.5">
          <p className="text-[10px] font-medium uppercase tracking-wide text-[#66756F]">
            Extracto / referencia de la fuente
          </p>
          <p className="text-[11px] text-[#43504B] leading-relaxed">{cit.excerpt}</p>
        </div>
      )}
      {cit.note && <p className="text-[11px] text-[#66756F] leading-snug">{cit.note}</p>}
    </div>
  );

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

      {/* Bibliografía y fundamentación agregada del proyecto */}
      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-lg text-[#131B18] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#14532D] shrink-0" aria-hidden="true" />
              Bibliografía y fundamentación ({projectRefIds.length})
            </h3>
            <p className="text-xs text-[#66756F]">
              Vista consolidada de los documentos vinculados en las etapas, semanas y sesiones de
              este proyecto. Los vínculos se guardan en cada nivel sin modificar las reglas de
              seguridad existentes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {projectRefIds.length > 0 && !bibCatalogLoaded && cloudUid && (
              <button
                type="button"
                disabled={bibCatalogLoading}
                onClick={() => void ensureProjectBibCatalog()}
                className="min-h-[36px] px-3 rounded-lg border border-[#CFE0D5] bg-white hover:border-[#14532D] text-xs font-medium text-[#14532D] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${bibCatalogLoading ? 'animate-spin' : ''}`} />
                Ver títulos
              </button>
            )}
            {projectRefIds.length > 0 && (
              <button
                type="button"
                onClick={() => setBibAiOpen((v) => !v)}
                className="min-h-[36px] px-3.5 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] hover:bg-[#DCE9E0] text-[#14532D] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Consultar con IA
              </button>
            )}
          </div>
        </div>

        {bibCatalogError && (
          <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
            {bibCatalogError}
          </p>
        )}

        {projectRefIds.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] p-4 space-y-2.5 text-xs text-[#43504B]">
            <p>
              Todavía no vinculaste documentos de tu Biblioteca de conocimiento a este proyecto.
              Podés vincular fuentes abriendo cualquier etapa, semana o sesión.
            </p>
            <div className="flex flex-wrap gap-2">
              {rootNodes.slice(0, 2).map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onEditNode(node)}
                  className="min-h-[32px] px-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-[11px] font-medium"
                >
                  Vincular en {node.name}
                </button>
              ))}
              {sortedMicros[0] && onEditMicrocycle && (
                <button
                  type="button"
                  onClick={() => onEditMicrocycle(sortedMicros[0])}
                  className="min-h-[32px] px-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-[11px] font-medium"
                >
                  Vincular en Semana #{sortedMicros[0].number}
                </button>
              )}
              {upcomingSessions[0] && onEditSession && (
                <button
                  type="button"
                  onClick={() => onEditSession(upcomingSessions[0])}
                  className="min-h-[32px] px-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-[11px] font-medium"
                >
                  Vincular en {upcomingSessions[0].name}
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="space-y-2">
            {projectRefIds.map((docId) => {
              const doc = bibDocsById.get(docId);
              const usages = projectRefs.get(docId) ?? [];
              return (
                <li
                  key={docId}
                  className="rounded-xl border border-[#DCE8E0] bg-[#F4F8F5] px-3.5 py-2.5 space-y-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#131B18] leading-snug">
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
                        {bibCatalogLoaded
                          ? 'No encontrado en el catálogo actual (se conserva el vínculo guardado).'
                          : 'Pulsá «Ver títulos» para consultar sus metadatos sin cargar fragmentos.'}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {usages.map((u) =>
                      u.onJump ? (
                        <button
                          key={u.key}
                          type="button"
                          onClick={u.onJump}
                          className="px-2 py-0.5 rounded-md border border-[#CFE0D5] bg-white hover:border-[#14532D] text-[11px] text-[#14532D] font-medium"
                        >
                          {u.kind}: {u.label}
                        </button>
                      ) : (
                        <span
                          key={u.key}
                          className="px-2 py-0.5 rounded-md border border-[#E0E5E2] bg-white text-[11px] text-[#43504B]"
                        >
                          {u.kind}: {u.label}
                        </span>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {bibAiOpen && projectRefIds.length > 0 && (
          <div className="rounded-xl border border-[#C4D9CC] bg-[#FAFBFB] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#131B18] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#14532D]" />
                Consulta bibliográfica contextual del proyecto
              </p>
              <button
                type="button"
                onClick={() => setBibAiOpen(false)}
                aria-label="Cerrar consulta bibliográfica del proyecto"
                className="p-1 rounded text-[#66756F] hover:text-[#131B18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-[#66756F]">
              Consulta bajo demanda los fragmentos de los{' '}
              <strong>{Math.min(projectRefIds.length, MAX_CONTEXTUAL_QUERY_DOCS)}</strong> documentos
              vinculados mediante <code className="font-mono">/api/bibliography/query</code> (modo
              estándar).
            </p>
            {projectRefIds.length > MAX_CONTEXTUAL_QUERY_DOCS && (
              <p className="text-[11px] text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A4F0B]" />
                <span>
                  Este proyecto tiene {projectRefIds.length} documentos vinculados. Por límite de
                  consulta, solo se analizarán los primeros{' '}
                  <strong>{MAX_CONTEXTUAL_QUERY_DOCS}</strong>.
                </span>
              </p>
            )}
            <textarea
              rows={2}
              maxLength={350}
              value={bibQuestion}
              onChange={(e) => setBibQuestion(e.target.value)}
              placeholder="Pregunta sobre los objetivos generales o criterios de la pretemporada (opcional)..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E0E5E2] bg-white"
            />
            <button
              type="button"
              disabled={bibAiBusy || !cloudUid}
              onClick={() => void handleRunProjectBibQuery()}
              className="min-h-[34px] px-3.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {bibAiBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {bibAiBusy ? 'Consultando documentos...' : 'Consultar bibliografía del proyecto'}
            </button>

            {bibAiError && (
              <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
                {bibAiError}
              </p>
            )}

            {bibAiResponse && (
              <div className="space-y-3 pt-2 border-t border-[#E0E5E2]">
                {bibResponseIsStale && (
                  <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] px-3 py-2 text-[11px] text-[#5B3B08] flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A4F0B]" />
                    <span>
                      Los documentos vinculados o los objetivos cambiaron después de esta consulta.
                      Volvé a consultar para actualizar los hallazgos.
                    </span>
                  </div>
                )}
                {bibAiResponse.insufficientEvidenceWarning && (
                  <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] px-3 py-2 text-xs text-[#5B3B08] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#7A4F0B]" />
                    <span>{bibAiResponse.insufficientEvidenceWarning}</span>
                  </div>
                )}
                {bibAiResponse.answerSummary && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-[#14532D]">
                      Resumen contextual (generado por IA a partir de los fragmentos recuperados)
                    </p>
                    <p className="text-xs text-[#131B18] leading-relaxed whitespace-pre-wrap">
                      {bibAiResponse.answerSummary}
                    </p>
                  </div>
                )}
                {bibAiResponse.originalSourceFindings.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#131B18]">
                      Lo que expresan las fuentes originales (
                      {bibAiResponse.originalSourceFindings.length})
                    </p>
                    <div className="space-y-1.5">
                      {bibAiResponse.originalSourceFindings.map((cit, i) =>
                        renderCitation(cit, `proj-orig-${cit.documentId}-${i}`)
                      )}
                    </div>
                  </div>
                )}
                {bibAiResponse.elaboratedNotesFindings.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#43504B]">
                      Apuntes elaborados / NotebookLM (
                      {bibAiResponse.elaboratedNotesFindings.length})
                    </p>
                    <div className="space-y-1.5">
                      {bibAiResponse.elaboratedNotesFindings.map((cit, i) =>
                        renderCitation(cit, `proj-elab-${cit.documentId}-${i}`)
                      )}
                    </div>
                  </div>
                )}
                {bibAiResponse.aiSynthesis && (
                  <div className="rounded-lg border border-[#DCE8E0] bg-[#F4F8F5] p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-[#14532D]">
                      Síntesis e interpretación de IA (separada de la fuente textual)
                    </p>
                    <p className="text-xs text-[#131B18] leading-relaxed whitespace-pre-wrap">
                      {bibAiResponse.aiSynthesis}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
