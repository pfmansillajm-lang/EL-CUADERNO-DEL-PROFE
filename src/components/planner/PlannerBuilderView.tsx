import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Eye,
  FolderPlus,
  GripVertical,
  LayoutGrid,
  Pencil,
  Plus,
  Puzzle,
  Target,
  Trash2,
} from 'lucide-react';
import { Club, SEASON_PHASE_LABELS, Season, Team } from '../../types/domain';
import {
  DAY_ACTIVITY_LABELS,
  LOAD_LEVEL_LABELS,
  LoadLevel,
  PlanNode,
  PlannerMicrocycle,
  PlannerSession,
  STRUCTURE_PRESETS,
  StructurePreset,
} from '../../types/planner';
import {
  buildDuplicateMicrocycle,
  buildDuplicateNode,
  buildDuplicateSession,
  canReparentNode,
  collectDescendantNodeIds,
  createBuilderId,
} from '../../services/plannerBuilderRepository';
import { PlannerMicrocycleEditor } from './PlannerMicrocycleEditor';
import { PlannerNodeEditorModal } from './PlannerNodeEditorModal';
import { PlannerProjectOverview } from './PlannerProjectOverview';
import { PlannerQuickFieldView } from './PlannerQuickFieldView';
import { PlannerSessionEditor } from './PlannerSessionEditor';
import { PlannerTaskVideoControl } from './PlannerTaskVideoControl';
import { resolveTaskExternalVideo } from './plannerLibraryBridge';

export type BuilderSubView = 'overview' | 'weekly' | 'puzzle' | 'field';

interface DragPayload {
  entity: 'node' | 'micro' | 'session';
  id: string;
}

interface PlannerBuilderViewProps {
  clubs: Club[];
  teams: Team[];
  seasons: Season[];
  selectedSeasonId: string;
  onSelectSeason: (seasonId: string) => void;
  initialSubView?: BuilderSubView;
  nodes: PlanNode[];
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
  ownerId: string;
  cloudUid?: string | null;
  onSaveSeason?: (season: Season, isNew: boolean) => Promise<void>;
  onSaveNode: (node: PlanNode, isNew: boolean) => Promise<PlanNode>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  onSaveMicrocycle: (micro: PlannerMicrocycle, isNew: boolean) => Promise<PlannerMicrocycle>;
  onDeleteMicrocycle: (microId: string) => Promise<void>;
  onSaveSession: (session: PlannerSession, isNew: boolean) => Promise<PlannerSession>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onGoToSeasons: () => void;
  onBackToProjects?: () => void;
}

const LOAD_BADGE: Record<LoadLevel, string> = {
  libre: 'bg-[#EFF2F0] text-[#43504B] border-[#E0E5E2]',
  recuperacion: 'bg-[#E9F2EC] text-[#14532D] border-[#C4D9CC]',
  baja: 'bg-[#F4F8F5] text-[#2D6342] border-[#CFE0D5]',
  media: 'bg-[#FAF5EB] text-[#7A4F0B] border-[#EADBBF]',
  alta: 'bg-[#FDF2F2] text-[#9E2A2B] border-[#F2D1D1]',
};

function fmtDate(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}` : iso;
}

export function PlannerBuilderView({
  clubs,
  teams,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  initialSubView = 'overview',
  nodes,
  microcycles,
  sessions,
  ownerId,
  cloudUid = null,
  onSaveSeason,
  onSaveNode,
  onDeleteNode,
  onSaveMicrocycle,
  onDeleteMicrocycle,
  onSaveSession,
  onDeleteSession,
  onGoToSeasons,
  onBackToProjects,
}: PlannerBuilderViewProps) {
  const [subView, setSubView] = useState<BuilderSubView>(initialSubView);
  const [fieldSessionId, setFieldSessionId] = useState<string | null>(null);
  const [busyMessage, setBusyMessage] = useState('');

  // Modal editors
  const [nodeModal, setNodeModal] = useState<{
    node: PlanNode | null;
    defaultParentId: string;
  } | null>(null);
  const [microModal, setMicroModal] = useState<{
    micro: PlannerMicrocycle | null;
    defaultParentNodeId: string;
  } | null>(null);
  const [sessionModal, setSessionModal] = useState<{
    session: PlannerSession | null;
    defaultMicrocycleId: string;
    defaultParentNodeId: string;
  } | null>(null);

  // Move picker (mobile/tablet & keyboard friendly)
  const [movingTarget, setMovingTarget] = useState<DragPayload | null>(null);

  // Confirm delete banner
  const [confirmDelete, setConfirmDelete] = useState<{
    entity: 'node' | 'micro' | 'session';
    id: string;
    label: string;
    warning?: string;
  } | null>(null);

  // Drag state
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropZoneId, setDropZoneId] = useState<string | null>(null);

  const activeSeason = useMemo(
    () => seasons.find((s) => s.id === selectedSeasonId) ?? seasons[0] ?? null,
    [seasons, selectedSeasonId]
  );

  const seasonNodes = useMemo(
    () =>
      activeSeason
        ? nodes
            .filter((n) => n.seasonId === activeSeason.id)
            .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'))
        : [],
    [nodes, activeSeason]
  );

  const seasonMicros = useMemo(
    () =>
      activeSeason
        ? microcycles
            .filter((m) => m.seasonId === activeSeason.id)
            .sort((a, b) => a.order - b.order || a.number - b.number)
        : [],
    [microcycles, activeSeason]
  );

  const seasonSessions = useMemo(
    () =>
      activeSeason
        ? sessions
            .filter((s) => s.seasonId === activeSeason.id)
            .sort((a, b) => a.order - b.order || (a.date || '').localeCompare(b.date || ''))
        : [],
    [sessions, activeSeason]
  );

  const activeClub = activeSeason ? clubs.find((c) => c.id === activeSeason.clubId) : null;
  const activeTeam = activeSeason ? teams.find((t) => t.id === activeSeason.teamId) : null;

  if (!activeSeason) {
    return (
      <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
          <Puzzle className="w-6 h-6" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h2 className="font-display text-lg font-semibold text-[#131B18]">
            Primero creá o elegí una temporada
          </h2>
          <p className="text-sm text-[#43504B]">
            El constructor flexible organiza piezas, bloques, microciclos y sesiones sobre una
            temporada existente (por ejemplo, Pretemporada 2027).
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToSeasons}
          className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22]"
        >
          Ir a Temporadas
        </button>
      </div>
    );
  }

  const nextMicroNumber =
    seasonMicros.length > 0 ? Math.max(...seasonMicros.map((m) => m.number || 0)) + 1 : 1;

  // Quick-start preset creator (only executed on explicit user click)
  const handleApplyPreset = async (preset: StructurePreset) => {
    setBusyMessage('Creando piezas base...');
    try {
      let lastNodeId = '';
      for (const item of preset.items) {
        const siblingCount = seasonNodes.filter((n) => n.parentId === lastNodeId).length;
        const created = await onSaveNode(
          {
            id: createBuilderId('node'),
            ownerId,
            clubId: activeSeason.clubId,
            teamId: activeSeason.teamId,
            seasonId: activeSeason.id,
            parentId: lastNodeId,
            nodeKind: item.kind,
            customLabel: item.customLabel,
            name: item.name,
            description: '',
            objectives: '',
            startDate: activeSeason.startDate || '',
            endDate: activeSeason.endDate || '',
            order: siblingCount,
            collapsed: false,
            notes: '',
            referenceDocIds: [],
            createdAt: '',
            updatedAt: '',
          },
          true
        );
        lastNodeId = created.id;
        if (item.withMicrocycle) {
          await onSaveMicrocycle(
            {
              id: createBuilderId('micro'),
              ownerId,
              clubId: activeSeason.clubId,
              teamId: activeSeason.teamId,
              seasonId: activeSeason.id,
              parentNodeId: lastNodeId,
              order: seasonMicros.length,
              number: nextMicroNumber,
              name: `Semana ${nextMicroNumber}`,
              periodLabel: item.name,
              startDate: '',
              endDate: '',
              physicalObjectives: '',
              technicalObjectives: '',
              tacticalObjectives: '',
              complementaryObjectives: '',
              loadDistribution: '',
              matchInfo: '',
              notes: '',
              days: [],
              referenceDocIds: [],
              collapsed: false,
              createdAt: '',
              updatedAt: '',
            },
            true
          );
        }
      }
    } finally {
      setBusyMessage('');
    }
  };

  const handleImportSeasonStages = async () => {
    if (activeSeason.stages.length === 0) return;
    setBusyMessage('Importando etapas de la temporada...');
    try {
      const existingNames = new Set(seasonNodes.map((n) => n.name.trim().toLowerCase()));
      let idx = seasonNodes.filter((n) => !n.parentId).length;
      for (const stage of activeSeason.stages) {
        if (existingNames.has(stage.name.trim().toLowerCase())) continue;
        await onSaveNode(
          {
            id: createBuilderId('node'),
            ownerId,
            clubId: activeSeason.clubId,
            teamId: activeSeason.teamId,
            seasonId: activeSeason.id,
            parentId: '',
            nodeKind: 'etapa',
            customLabel: 'Etapa',
            name: stage.name,
            description: '',
            objectives: stage.objective || '',
            startDate: stage.startDate || '',
            endDate: stage.endDate || '',
            order: idx,
            collapsed: false,
            notes: '',
            referenceDocIds: [],
            createdAt: '',
            updatedAt: '',
          },
          true
        );
        idx += 1;
      }
    } finally {
      setBusyMessage('');
    }
  };

  // Reorder helpers (persist real updated order only for changed records)
  const reorderNodes = async (siblings: PlanNode[], fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= siblings.length || fromIdx === toIdx) return;
    const reordered = [...siblings];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    for (let i = 0; i < reordered.length; i += 1) {
      if (reordered[i].order !== i) {
        await onSaveNode({ ...reordered[i], order: i }, false);
      }
    }
  };

  const reorderMicros = async (siblings: PlannerMicrocycle[], fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= siblings.length || fromIdx === toIdx) return;
    const reordered = [...siblings];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    for (let i = 0; i < reordered.length; i += 1) {
      if (reordered[i].order !== i) {
        await onSaveMicrocycle({ ...reordered[i], order: i }, false);
      }
    }
  };

  const reorderSessions = async (siblings: PlannerSession[], fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= siblings.length || fromIdx === toIdx) return;
    const reordered = [...siblings];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    for (let i = 0; i < reordered.length; i += 1) {
      if (reordered[i].order !== i) {
        await onSaveSession({ ...reordered[i], order: i }, false);
      }
    }
  };

  const reorderMicroDays = async (
    micro: PlannerMicrocycle,
    fromIdx: number,
    toIdx: number
  ) => {
    if (toIdx < 0 || toIdx >= micro.days.length || fromIdx === toIdx) return;
    const nextDays = [...micro.days];
    const [moved] = nextDays.splice(fromIdx, 1);
    nextDays.splice(toIdx, 0, moved);
    const normalized = nextDays.map((d, i) => ({ ...d, order: i }));
    await onSaveMicrocycle({ ...micro, days: normalized }, false);
  };

  // Move across containers (drag-drop OR mobile "Mover a...")
  const moveNodeToParent = async (nodeId: string, targetParentId: string) => {
    const node = seasonNodes.find((n) => n.id === nodeId);
    if (!node || node.parentId === targetParentId) return;
    if (!canReparentNode(seasonNodes, nodeId, targetParentId)) return;
    const nextOrder = seasonNodes.filter((n) => n.parentId === targetParentId).length;
    await onSaveNode({ ...node, parentId: targetParentId, order: nextOrder }, false);
  };

  const moveMicroToNode = async (microId: string, targetParentNodeId: string) => {
    const micro = seasonMicros.find((m) => m.id === microId);
    if (!micro || micro.parentNodeId === targetParentNodeId) return;
    const nextOrder = seasonMicros.filter((m) => m.parentNodeId === targetParentNodeId).length;
    await onSaveMicrocycle(
      { ...micro, parentNodeId: targetParentNodeId, order: nextOrder },
      false
    );
    // Sincronizar parentNodeId de las sesiones vinculadas a este microciclo
    const linked = seasonSessions.filter((s) => s.microcycleId === microId);
    for (const sess of linked) {
      if (sess.parentNodeId !== targetParentNodeId) {
        await onSaveSession({ ...sess, parentNodeId: targetParentNodeId }, false);
      }
    }
  };

  const moveSessionToTarget = async (
    sessionId: string,
    targetMicrocycleId: string,
    targetParentNodeId: string
  ) => {
    const sess = seasonSessions.find((s) => s.id === sessionId);
    if (!sess) return;
    const resolvedParentNodeId = targetMicrocycleId
      ? seasonMicros.find((m) => m.id === targetMicrocycleId)?.parentNodeId ?? ''
      : targetParentNodeId;
    if (
      sess.microcycleId === targetMicrocycleId &&
      sess.parentNodeId === resolvedParentNodeId
    ) {
      return;
    }
    const nextOrder = targetMicrocycleId
      ? seasonSessions.filter((s) => s.microcycleId === targetMicrocycleId).length
      : seasonSessions.filter(
          (s) => !s.microcycleId && s.parentNodeId === resolvedParentNodeId
        ).length;
    await onSaveSession(
      {
        ...sess,
        microcycleId: targetMicrocycleId,
        parentNodeId: resolvedParentNodeId,
        order: nextOrder,
      },
      false
    );
  };

  // Recursive duplication
  const handleDuplicateNode = async (root: PlanNode) => {
    setBusyMessage('Duplicando pieza y contenido...');
    try {
      const nodeIdMap = new Map<string, string>();
      const copyTree = async (source: PlanNode, newParentId: string, newOrder: number) => {
        const clonedNode = buildDuplicateNode(source, {
          parentId: newParentId,
          order: newOrder,
          name: source.id === root.id ? `${source.name} (copia)` : source.name,
        });
        const savedNode = await onSaveNode(clonedNode, true);
        nodeIdMap.set(source.id, savedNode.id);

        const childMicros = seasonMicros.filter((m) => m.parentNodeId === source.id);
        let microNum = nextMicroNumber;
        for (const micro of childMicros) {
          const clonedMicro = buildDuplicateMicrocycle(micro, microNum, {
            parentNodeId: savedNode.id,
            name: micro.name,
          });
          microNum += 1;
          const savedMicro = await onSaveMicrocycle(clonedMicro, true);
          const mSessions = seasonSessions.filter((s) => s.microcycleId === micro.id);
          for (const sess of mSessions) {
            await onSaveSession(
              buildDuplicateSession(sess, {
                microcycleId: savedMicro.id,
                parentNodeId: savedNode.id,
                name: sess.name,
              }),
              true
            );
          }
        }

        const directSessions = seasonSessions.filter(
          (s) => !s.microcycleId && s.parentNodeId === source.id
        );
        for (const sess of directSessions) {
          await onSaveSession(
            buildDuplicateSession(sess, {
              microcycleId: '',
              parentNodeId: savedNode.id,
              name: sess.name,
            }),
            true
          );
        }

        const childNodes = seasonNodes.filter((n) => n.parentId === source.id);
        for (let i = 0; i < childNodes.length; i += 1) {
          await copyTree(childNodes[i], savedNode.id, i);
        }
      };

      const siblings = seasonNodes.filter((n) => n.parentId === root.parentId);
      await copyTree(root, root.parentId, siblings.length);
    } finally {
      setBusyMessage('');
    }
  };

  const handleDuplicateMicrocycle = async (micro: PlannerMicrocycle) => {
    setBusyMessage('Duplicando microciclo y sesiones...');
    try {
      const siblings = seasonMicros.filter((m) => m.parentNodeId === micro.parentNodeId);
      const savedMicro = await onSaveMicrocycle(
        buildDuplicateMicrocycle(micro, nextMicroNumber, {
          order: siblings.length,
        }),
        true
      );
      const linked = seasonSessions.filter((s) => s.microcycleId === micro.id);
      for (const sess of linked) {
        await onSaveSession(
          buildDuplicateSession(sess, {
            microcycleId: savedMicro.id,
            parentNodeId: savedMicro.parentNodeId,
            name: sess.name,
          }),
          true
        );
      }
    } finally {
      setBusyMessage('');
    }
  };

  const handleDuplicateSession = async (sess: PlannerSession) => {
    const siblings = sess.microcycleId
      ? seasonSessions.filter((s) => s.microcycleId === sess.microcycleId)
      : seasonSessions.filter((s) => !s.microcycleId && s.parentNodeId === sess.parentNodeId);
    await onSaveSession(buildDuplicateSession(sess, { order: siblings.length }), true);
  };

  const handleConfirmedDelete = async () => {
    if (!confirmDelete) return;
    setBusyMessage('Eliminando...');
    try {
      if (confirmDelete.entity === 'session') {
        await onDeleteSession(confirmDelete.id);
      } else if (confirmDelete.entity === 'micro') {
        const linkedSessions = seasonSessions.filter((s) => s.microcycleId === confirmDelete.id);
        for (const sess of linkedSessions) {
          await onDeleteSession(sess.id);
        }
        await onDeleteMicrocycle(confirmDelete.id);
      } else {
        const descendants = collectDescendantNodeIds(seasonNodes, confirmDelete.id);
        const nodeIdsToRemove = [confirmDelete.id, ...descendants];
        const removeSet = new Set(nodeIdsToRemove);

        const microsToRemove = seasonMicros.filter((m) => removeSet.has(m.parentNodeId));
        const microRemoveIds = new Set(microsToRemove.map((m) => m.id));
        const sessionsToRemove = seasonSessions.filter(
          (s) => removeSet.has(s.parentNodeId) || microRemoveIds.has(s.microcycleId)
        );

        for (const sess of sessionsToRemove) await onDeleteSession(sess.id);
        for (const micro of microsToRemove) await onDeleteMicrocycle(micro.id);
        for (const nodeId of nodeIdsToRemove) await onDeleteNode(nodeId);
      }
    } finally {
      setConfirmDelete(null);
      setBusyMessage('');
    }
  };

  // Drag & Drop handlers
  const handleDragStart = (payload: DragPayload) => (e: React.DragEvent) => {
    e.stopPropagation();
    setDragging(payload);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', JSON.stringify(payload));
    } catch {
      // fallback via state
    }
  };

  const handleDragEnd = () => {
    setDragging(null);
    setDropZoneId(null);
  };

  const readDragPayload = (e: React.DragEvent): DragPayload | null => {
    if (dragging) return dragging;
    try {
      const raw = e.dataTransfer.getData('text/plain');
      if (!raw) return null;
      return JSON.parse(raw) as DragPayload;
    } catch {
      return null;
    }
  };

  const handleDropOnNode = (targetNodeId: string) => async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    setDropZoneId(null);
    setDragging(null);
    if (!payload) return;
    if (payload.entity === 'node') {
      await moveNodeToParent(payload.id, targetNodeId);
    } else if (payload.entity === 'micro') {
      await moveMicroToNode(payload.id, targetNodeId);
    } else if (payload.entity === 'session') {
      await moveSessionToTarget(payload.id, '', targetNodeId);
    }
  };

  const handleDropOnMicro = (targetMicroId: string) => async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    setDropZoneId(null);
    setDragging(null);
    if (!payload) return;
    if (payload.entity === 'session') {
      const targetMicro = seasonMicros.find((m) => m.id === targetMicroId);
      await moveSessionToTarget(payload.id, targetMicroId, targetMicro?.parentNodeId ?? '');
    }
  };

  const renderSessionCard = (sess: PlannerSession, siblings: PlannerSession[], idx: number) => {
    const taskCount = sess.blocks.reduce((acc, b) => acc + b.tasks.length, 0);
    return (
      <div
        key={sess.id}
        draggable
        onDragStart={handleDragStart({ entity: 'session', id: sess.id })}
        onDragEnd={handleDragEnd}
        className={`rounded-xl border bg-white p-3 transition-colors ${
          dragging?.entity === 'session' && dragging.id === sess.id
            ? 'border-[#14532D] opacity-60'
            : 'border-[#E0E5E2] hover:border-[#14532D]/50'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <span
              className="hidden sm:inline-flex text-[#8A9791] cursor-grab active:cursor-grabbing mt-0.5"
              title="Arrastrá para mover o reordenar"
            >
              <GripVertical className="w-4 h-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                <span className="font-mono font-semibold text-[#7A4F0B]">Sesión</span>
                {sess.date && <span className="font-mono text-[#66756F]">{fmtDate(sess.date)}</span>}
                {sess.schedule && (
                  <span className="font-mono text-[#66756F]">{sess.schedule}</span>
                )}
                {sess.durationMinutes > 0 && (
                  <span className="inline-flex items-center gap-0.5 font-mono text-[#43504B]">
                    <Clock className="w-3 h-3" />
                    {sess.durationMinutes}m
                  </span>
                )}
              </div>
              <p className="font-medium text-sm text-[#131B18] leading-snug">{sess.name}</p>
              <p className="text-[11px] text-[#66756F]">
                {sess.blocks.length} {sess.blocks.length === 1 ? 'bloque' : 'bloques'} · {taskCount}{' '}
                {taskCount === 1 ? 'tarea' : 'tareas'}
                {sess.plannedIntensity ? ` · ${sess.plannedIntensity}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFieldSessionId(sess.id);
                setSubView('field');
              }}
              title="Consulta rápida en cancha"
              aria-label={`Ver ${sess.name} en cancha`}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#14532D] hover:bg-[#E9F2EC]"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => void reorderSessions(siblings, idx, idx - 1)}
              aria-label="Subir sesión"
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={idx === siblings.length - 1}
              onClick={() => void reorderSessions(siblings, idx, idx + 1)}
              aria-label="Bajar sesión"
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMovingTarget({ entity: 'session', id: sess.id })}
              title="Mover a otro microciclo o bloque"
              aria-label={`Mover ${sess.name}`}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#14532D]"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setSessionModal({
                  session: sess,
                  defaultMicrocycleId: sess.microcycleId,
                  defaultParentNodeId: sess.parentNodeId,
                })
              }
              aria-label={`Editar ${sess.name}`}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#14532D]"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleDuplicateSession(sess)}
              aria-label={`Duplicar ${sess.name}`}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#14532D]"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({
                  entity: 'session',
                  id: sess.id,
                  label: sess.name,
                })
              }
              aria-label={`Eliminar ${sess.name}`}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#9E2A2B]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Vista visible de actividades guardadas por bloque (no solo contador) */}
        {taskCount > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-[#EEF1EF] space-y-2">
            {sess.blocks
              .filter((b) => b.tasks.length > 0)
              .map((b) => (
                <div key={b.id} className="space-y-1.5">
                  <p className="text-[10.5px] font-semibold text-[#14532D] uppercase tracking-wide">
                    {b.name}
                    {b.durationMinutes > 0 ? ` · ${b.durationMinutes}m` : ''}
                  </p>
                  <div className="space-y-1.5">
                    {b.tasks.map((task) => {
                      const videoMeta = resolveTaskExternalVideo(task.notes, null);
                      return (
                        <div
                          key={task.id}
                          className="rounded-lg border border-[#E6ECE8] bg-[#FAFBFB] px-2.5 py-2 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-xs font-medium text-[#131B18] leading-snug">
                              {task.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-[#66756F]">
                              {task.duration && <span>{task.duration}</span>}
                              {task.setsReps && <span>{task.setsReps}</span>}
                              {task.rest && <span>Pausa: {task.rest}</span>}
                            </div>
                          </div>
                          {task.description && (
                            <p className="text-[11px] text-[#43504B] line-clamp-2 leading-snug">
                              {task.description}
                            </p>
                          )}
                          {videoMeta && (
                            <PlannerTaskVideoControl
                              meta={videoMeta}
                              title={task.name}
                              compact
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    );
  };

  const renderMicroCard = (
    micro: PlannerMicrocycle,
    siblings: PlannerMicrocycle[],
    idx: number
  ) => {
    const linkedSessions = seasonSessions
      .filter((s) => s.microcycleId === micro.id)
      .sort((a, b) => a.order - b.order);
    const isDropTarget = dropZoneId === `micro:${micro.id}`;

    return (
      <div
        key={micro.id}
        draggable
        onDragStart={handleDragStart({ entity: 'micro', id: micro.id })}
        onDragEnd={handleDragEnd}
        onDragOver={(e) => {
          if (dragging?.entity === 'session') {
            e.preventDefault();
            e.stopPropagation();
            setDropZoneId(`micro:${micro.id}`);
          }
        }}
        onDragLeave={() => {
          if (dropZoneId === `micro:${micro.id}`) setDropZoneId(null);
        }}
        onDrop={handleDropOnMicro(micro.id)}
        className={`rounded-xl border transition-colors ${
          isDropTarget
            ? 'border-[#14532D] ring-2 ring-[#14532D]/30 bg-[#E9F2EC]'
            : 'border-[#CFE0D5] bg-[#F5FAF7]'
        }`}
      >
        <div className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <span
              className="hidden sm:inline-flex text-[#66756F] cursor-grab active:cursor-grabbing mt-1"
              title="Arrastrá para mover entre bloques"
            >
              <GripVertical className="w-4 h-4" />
            </span>
            <button
              type="button"
              onClick={() => void onSaveMicrocycle({ ...micro, collapsed: !micro.collapsed }, false)}
              aria-label={micro.collapsed ? 'Expandir microciclo' : 'Contraer microciclo'}
              className="p-1 rounded text-[#14532D] hover:bg-white/60 mt-0.5 shrink-0"
            >
              {micro.collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                <span className="font-mono font-semibold text-[#14532D]">
                  Microciclo #{micro.number}
                </span>
                {micro.periodLabel && (
                  <span className="text-[#43504B]">{micro.periodLabel}</span>
                )}
                {(micro.startDate || micro.endDate) && (
                  <span className="font-mono text-[#66756F]">
                    {fmtDate(micro.startDate)} — {fmtDate(micro.endDate)}
                  </span>
                )}
              </div>
              <h4 className="font-display font-semibold text-base text-[#131B18] leading-snug">
                {micro.name}
              </h4>
              <p className="text-xs text-[#43504B]">
                {linkedSessions.length} {linkedSessions.length === 1 ? 'sesión' : 'sesiones'} ·{' '}
                {micro.days.length} {micro.days.length === 1 ? 'día config.' : 'días config.'}
                {micro.matchInfo ? ` · Partido: ${micro.matchInfo}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0 pl-7 sm:pl-0">
            <button
              type="button"
              onClick={() =>
                setSessionModal({
                  session: null,
                  defaultMicrocycleId: micro.id,
                  defaultParentNodeId: micro.parentNodeId,
                })
              }
              className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Sesión
            </button>
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => void reorderMicros(siblings, idx, idx - 1)}
              aria-label="Subir microciclo"
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={idx === siblings.length - 1}
              onClick={() => void reorderMicros(siblings, idx, idx + 1)}
              aria-label="Bajar microciclo"
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMovingTarget({ entity: 'micro', id: micro.id })}
              title="Mover a otro bloque"
              aria-label={`Mover ${micro.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setMicroModal({
                  micro,
                  defaultParentNodeId: micro.parentNodeId,
                })
              }
              aria-label={`Editar ${micro.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleDuplicateMicrocycle(micro)}
              aria-label={`Duplicar ${micro.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({
                  entity: 'micro',
                  id: micro.id,
                  label: micro.name,
                  warning:
                    linkedSessions.length > 0
                      ? `También se eliminarán sus ${linkedSessions.length} sesiones asociadas.`
                      : undefined,
                })
              }
              aria-label={`Eliminar ${micro.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#9E2A2B]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {!micro.collapsed && (
          <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-[#DCEBE1]">
            {micro.days.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1.5">
                {micro.days.map((d) => (
                  <span
                    key={d.id}
                    className={`text-[10.5px] font-medium px-2 py-0.5 rounded border ${LOAD_BADGE[d.loadLevel]}`}
                    title={`${d.label}: ${DAY_ACTIVITY_LABELS[d.activityType]} (${LOAD_LEVEL_LABELS[d.loadLevel]})${d.focus ? ` — ${d.focus}` : ''}`}
                  >
                    {d.label} · {DAY_ACTIVITY_LABELS[d.activityType]}
                  </span>
                ))}
              </div>
            )}

            {linkedSessions.length === 0 ? (
              <p className="text-xs text-[#66756F] py-1">
                Sin sesiones todavía. Usá «+ Sesión» o arrastrá una sesión aquí.
              </p>
            ) : (
              <div className="space-y-2">
                {linkedSessions.map((sess, sIdx) =>
                  renderSessionCard(sess, linkedSessions, sIdx)
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderNodeCard = (
    node: PlanNode,
    siblings: PlanNode[],
    idx: number,
    depth: number
  ): React.ReactNode => {
    const childNodes = seasonNodes
      .filter((n) => n.parentId === node.id)
      .sort((a, b) => a.order - b.order);
    const childMicros = seasonMicros
      .filter((m) => m.parentNodeId === node.id)
      .sort((a, b) => a.order - b.order);
    const directSessions = seasonSessions
      .filter((s) => !s.microcycleId && s.parentNodeId === node.id)
      .sort((a, b) => a.order - b.order);

    const isDropTarget = dropZoneId === `node:${node.id}`;
    const descCount = collectDescendantNodeIds(seasonNodes, node.id).length;

    return (
      <div
        key={node.id}
        draggable
        onDragStart={handleDragStart({ entity: 'node', id: node.id })}
        onDragEnd={handleDragEnd}
        onDragOver={(e) => {
          if (!dragging) return;
          if (dragging.entity === 'node' && !canReparentNode(seasonNodes, dragging.id, node.id)) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          setDropZoneId(`node:${node.id}`);
        }}
        onDragLeave={() => {
          if (dropZoneId === `node:${node.id}`) setDropZoneId(null);
        }}
        onDrop={handleDropOnNode(node.id)}
        className={`rounded-2xl border transition-colors ${
          isDropTarget
            ? 'border-[#14532D] ring-2 ring-[#14532D]/30 bg-[#E9F2EC]/50'
            : depth === 0
              ? 'border-[#E0E5E2] bg-white'
              : 'border-[#E0E5E2] bg-[#F6F7F6]'
        }`}
      >
        <div className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <span
              className="hidden sm:inline-flex text-[#8A9791] cursor-grab active:cursor-grabbing mt-1"
              title="Arrastrá para reordenar o anidar dentro de otra pieza"
            >
              <GripVertical className="w-4 h-4" />
            </span>
            <button
              type="button"
              onClick={() => void onSaveNode({ ...node, collapsed: !node.collapsed }, false)}
              aria-label={node.collapsed ? 'Expandir pieza' : 'Contraer pieza'}
              className="p-1 rounded text-[#43504B] hover:bg-[#EFF2F0] mt-0.5 shrink-0"
            >
              {node.collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                <span className="font-mono font-semibold uppercase tracking-wide text-[#14532D]">
                  {node.customLabel}
                </span>
                {(node.startDate || node.endDate) && (
                  <span className="font-mono text-[#66756F]">
                    {fmtDate(node.startDate)} — {fmtDate(node.endDate)}
                  </span>
                )}
              </div>
              <h3 className="font-display font-bold text-lg text-[#131B18] leading-snug">
                {node.name}
              </h3>
              {(node.description || node.objectives) && (
                <p className="text-xs text-[#43504B] leading-relaxed line-clamp-2">
                  {node.description || node.objectives}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0 pl-7 md:pl-0">
            <button
              type="button"
              onClick={() => setNodeModal({ node: null, defaultParentId: node.id })}
              className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Subpieza
            </button>
            <button
              type="button"
              onClick={() => setMicroModal({ micro: null, defaultParentNodeId: node.id })}
              className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] text-xs font-medium text-[#14532D] inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Microciclo
            </button>
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => void reorderNodes(siblings, idx, idx - 1)}
              aria-label="Subir pieza"
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={idx === siblings.length - 1}
              onClick={() => void reorderNodes(siblings, idx, idx + 1)}
              aria-label="Bajar pieza"
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMovingTarget({ entity: 'node', id: node.id })}
              title="Cambiar ubicación"
              aria-label={`Mover ${node.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setNodeModal({ node, defaultParentId: node.parentId })}
              aria-label={`Editar ${node.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleDuplicateNode(node)}
              aria-label={`Duplicar ${node.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({
                  entity: 'node',
                  id: node.id,
                  label: `${node.customLabel}: ${node.name}`,
                  warning:
                    descCount > 0 || childMicros.length > 0 || directSessions.length > 0
                      ? 'Se eliminarán también las subpiezas, microciclos y sesiones contenidas.'
                      : undefined,
                })
              }
              aria-label={`Eliminar ${node.name}`}
              className="p-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#9E2A2B]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {!node.collapsed && (
          <div className="px-4 pb-4 space-y-3 border-t border-[#EFF2F0] pt-3">
            {childNodes.length === 0 &&
            childMicros.length === 0 &&
            directSessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBD3CE] p-3.5 text-xs text-[#66756F] flex flex-wrap items-center justify-between gap-2">
                <span>Pieza vacía. Arrastrá elementos aquí o agregá una subpieza, microciclo o sesión.</span>
                <button
                  type="button"
                  onClick={() =>
                    setSessionModal({
                      session: null,
                      defaultMicrocycleId: '',
                      defaultParentNodeId: node.id,
                    })
                  }
                  className="font-medium text-[#14532D] hover:underline"
                >
                  + Agregar sesión directa
                </button>
              </div>
            ) : (
              <>
                {childNodes.map((child, cIdx) =>
                  renderNodeCard(child, childNodes, cIdx, depth + 1)
                )}
                {childMicros.map((micro, mIdx) =>
                  renderMicroCard(micro, childMicros, mIdx)
                )}
                {directSessions.map((sess, sIdx) =>
                  renderSessionCard(sess, directSessions, sIdx)
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const rootNodes = seasonNodes.filter((n) => !n.parentId);
  const rootMicros = seasonMicros.filter((m) => !m.parentNodeId);
  const rootSessions = seasonSessions.filter((s) => !s.microcycleId && !s.parentNodeId);
  const isEmptySeason =
    rootNodes.length === 0 && rootMicros.length === 0 && rootSessions.length === 0;

  const unlinkedSessions = seasonSessions.filter((s) => !s.microcycleId);
  const projectContextLine = [
    activeClub?.name || '',
    activeTeam?.name || '',
    activeTeam?.categoryName && activeTeam.categoryName !== activeTeam.name
      ? activeTeam.categoryName
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const periodLine = [
    SEASON_PHASE_LABELS[activeSeason.phase],
    activeSeason.periodLabel.trim(),
    activeSeason.startDate || activeSeason.endDate
      ? `${fmtDate(activeSeason.startDate) || 's/f'} — ${fmtDate(activeSeason.endDate) || 's/f'}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-5">
      {/* Compact opened-project header */}
      <div className="bg-white border border-[#E0E5E2] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              {onBackToProjects && (
                <button
                  type="button"
                  onClick={onBackToProjects}
                  className="text-xs font-medium text-[#14532D] hover:underline inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Mis proyectos
                </button>
              )}
              {seasons.length > 1 && (
                <select
                  aria-label="Cambiar proyecto"
                  value={activeSeason.id}
                  onChange={(e) => onSelectSeason(e.target.value)}
                  className="text-[11px] px-2 py-1 rounded-md border border-[#E0E5E2] bg-[#F6F7F6] text-[#43504B] max-w-[220px]"
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-start gap-3">
              {activeClub?.logoUrl && (
                <img
                  src={activeClub.logoUrl}
                  alt={`Escudo de ${activeClub.name}`}
                  className="w-10 h-10 rounded-lg object-contain border border-[#E0E5E2] bg-white p-1 shrink-0 mt-0.5"
                />
              )}
              <div className="min-w-0 space-y-0.5">
                <h2 className="font-display font-bold text-2xl sm:text-[26px] text-[#131B18] leading-tight tracking-tight">
                  {activeSeason.name}
                </h2>
                <p className="text-xs sm:text-sm text-[#43504B] leading-snug">
                  {projectContextLine || 'Proyecto deportivo'}
                  {periodLine ? ` · ${periodLine}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSubView('field')}
              className={`min-h-[42px] px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                subView === 'field'
                  ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D]'
                  : 'border-[#C4D9CC] bg-[#E9F2EC] text-[#14532D] hover:bg-[#DCEBE1]'
              }`}
            >
              <ClipboardList className="w-4 h-4" aria-hidden="true" />
              Consulta cancha
            </button>
            <button
              type="button"
              onClick={() =>
                setSessionModal({
                  session: null,
                  defaultMicrocycleId: seasonMicros[0]?.id ?? '',
                  defaultParentNodeId: seasonMicros[0]?.parentNodeId ?? '',
                })
              }
              className="min-h-[42px] px-3.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Nueva sesión
            </button>
          </div>
        </div>

        {/* Project sections navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EFF2F0]">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5">
            <button
              type="button"
              onClick={() => setSubView('overview')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                subView === 'overview'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#66756F] hover:text-[#131B18] hover:bg-[#F6F7F6]'
              }`}
            >
              <Target className="w-3.5 h-3.5" aria-hidden="true" />
              Planificación general
            </button>
            <button
              type="button"
              onClick={() => setSubView('weekly')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                subView === 'weekly'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#66756F] hover:text-[#131B18] hover:bg-[#F6F7F6]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              Semanas y sesiones ({seasonSessions.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('puzzle')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                subView === 'puzzle'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#66756F] hover:text-[#131B18] hover:bg-[#F6F7F6]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              Estructura libre
            </button>
            <button
              type="button"
              onClick={() => setSubView('field')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                subView === 'field'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#66756F] hover:text-[#131B18] hover:bg-[#F6F7F6]'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              Consulta cancha
            </button>
          </div>
        </div>
      </div>

      {busyMessage && (
        <p className="text-xs font-medium text-[#14532D] bg-[#E9F2EC] border border-[#C4D9CC] rounded-xl px-4 py-2.5">
          {busyMessage}
        </p>
      )}

      {confirmDelete && (
        <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#7A1E1F]">
          <div className="space-y-0.5">
            <p className="font-semibold">
              ¿Eliminar definitivamente «{confirmDelete.label}»?
            </p>
            {confirmDelete.warning && <p>{confirmDelete.warning}</p>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="px-3 py-1.5 rounded-lg border border-[#E0E5E2] bg-white text-[#43504B]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmedDelete()}
              className="px-3 py-1.5 rounded-lg bg-[#9E2A2B] text-white font-medium"
            >
              Eliminar
            </button>
          </div>
        </div>
      )}

      {/* SUBVIEW: GENERAL OVERVIEW */}
      {subView === 'overview' && (
        <PlannerProjectOverview
          season={activeSeason}
          nodes={seasonNodes}
          microcycles={seasonMicros}
          sessions={seasonSessions}
          ownerId={ownerId}
          cloudUid={cloudUid}
          onSaveSeason={
            onSaveSeason ??
            (async () => {
              // noop fallback si se monta aislado
            })
          }
          onSaveMicrocycle={onSaveMicrocycle}
          onSaveSession={onSaveSession}
          onImportSeasonStages={handleImportSeasonStages}
          onCreateNode={(defaultParentId) => setNodeModal({ node: null, defaultParentId })}
          onEditNode={(node) => setNodeModal({ node, defaultParentId: node.parentId })}
          onEditMicrocycle={(micro) =>
            setMicroModal({ micro, defaultParentNodeId: micro.parentNodeId })
          }
          onEditSession={(session) =>
            setSessionModal({
              session,
              defaultMicrocycleId: session.microcycleId,
              defaultParentNodeId: session.parentNodeId,
            })
          }
          onCreateMicrocycle={(defaultParentNodeId) =>
            setMicroModal({ micro: null, defaultParentNodeId })
          }
          onCreateSession={(defaultMicrocycleId, defaultParentNodeId) =>
            setSessionModal({
              session: null,
              defaultMicrocycleId,
              defaultParentNodeId,
            })
          }
          onGoToWeeks={() => setSubView('weekly')}
          onOpenFieldSession={(sessId) => {
            setFieldSessionId(sessId);
            setSubView('field');
          }}
        />
      )}

      {/* SUBVIEW: PUZZLE BUILDER (secondary tool: Estructura libre) */}
      {subView === 'puzzle' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#66756F]">
            <p>
              Herramienta avanzada para reorganizar piezas, subpiezas, bloques y niveles
              personalizados mediante arrastre.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {activeSeason.stages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleImportSeasonStages()}
                  className="text-xs font-medium text-[#14532D] hover:underline"
                >
                  Importar etapas de la temporada ({activeSeason.stages.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setNodeModal({ node: null, defaultParentId: '' })}
                className="min-h-[34px] px-3 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D] hover:text-[#14532D] text-xs font-medium inline-flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                Nueva pieza
              </button>
              <button
                type="button"
                onClick={() => setMicroModal({ micro: null, defaultParentNodeId: '' })}
                className="min-h-[34px] px-3 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] text-[#14532D] text-xs font-medium inline-flex items-center gap-1"
              >
                <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" />
                Nuevo microciclo
              </button>
            </div>
          </div>
          {isEmptySeason ? (
            <div className="bg-white border border-[#E0E5E2] rounded-2xl p-6 sm:p-10 space-y-6 text-center">
              <div className="max-w-lg mx-auto space-y-2">
                <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
                  <Puzzle className="w-6 h-6" />
                </div>
                <h2 className="font-display text-xl font-bold text-[#131B18]">
                  Armá tu propia estructura para {activeSeason.name}
                </h2>
                <p className="text-sm text-[#43504B]">
                  No imponemos una metodología fija. Agregá piezas libres (etapas, bloques,
                  mesociclos, semanas o microciclos) o elegí una base opcional para empezar.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl mx-auto text-left">
                {STRUCTURE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void handleApplyPreset(preset)}
                    className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] hover:border-[#14532D] hover:bg-[#E9F2EC]/50 p-4 space-y-1.5 transition-colors"
                  >
                    <p className="font-display font-semibold text-sm text-[#131B18]">
                      {preset.label}
                    </p>
                    <p className="text-xs text-[#66756F] leading-snug">{preset.description}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                if (dragging) {
                  e.preventDefault();
                  setDropZoneId('root');
                }
              }}
              onDragLeave={() => {
                if (dropZoneId === 'root') setDropZoneId(null);
              }}
              onDrop={handleDropOnNode('')}
              className={`space-y-4 rounded-2xl transition-colors ${
                dropZoneId === 'root' ? 'ring-2 ring-dashed ring-[#14532D]/40 p-2' : ''
              }`}
            >
              {rootNodes.map((node, idx) => renderNodeCard(node, rootNodes, idx, 0))}
              {rootMicros.map((micro, idx) => renderMicroCard(micro, rootMicros, idx))}
              {rootSessions.map((sess, idx) => renderSessionCard(sess, rootSessions, idx))}
            </div>
          )}
        </>
      )}

      {/* SUBVIEW: WEEKS AND SESSIONS */}
      {subView === 'weekly' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#43504B]">
              Organizá tus semanas, reordená días y cargas, y creá o editá sesiones sin salir de
              esta vista.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMicroModal({ micro: null, defaultParentNodeId: '' })}
                className="min-h-[38px] px-3.5 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] hover:bg-[#DCEBE1] text-[#14532D] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" />
                Nueva semana
              </button>
              <button
                type="button"
                onClick={() =>
                  setSessionModal({
                    session: null,
                    defaultMicrocycleId: seasonMicros[0]?.id ?? '',
                    defaultParentNodeId: seasonMicros[0]?.parentNodeId ?? '',
                  })
                }
                className="min-h-[38px] px-3.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Nueva sesión
              </button>
            </div>
          </div>

          {seasonMicros.length === 0 && unlinkedSessions.length === 0 ? (
            <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-10 text-center space-y-3">
              <p className="font-display font-bold text-lg text-[#131B18]">
                Todavía no hay semanas ni sesiones en {activeSeason.name}
              </p>
              <p className="text-sm text-[#43504B] max-w-md mx-auto">
                Creá tu primera semana para organizar los días de entrenamiento y las cargas, o
                cargá directamente una sesión.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMicroModal({ micro: null, defaultParentNodeId: '' })}
                  className="min-h-[42px] px-4 rounded-lg bg-[#14532D] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Crear primera semana
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSessionModal({
                      session: null,
                      defaultMicrocycleId: '',
                      defaultParentNodeId: '',
                    })
                  }
                  className="min-h-[42px] px-4 rounded-lg border border-[#E0E5E2] bg-white text-[#131B18] text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Crear sesión directa
                </button>
              </div>
            </div>
          ) : (
            <>
              {seasonMicros.map((micro, mIdx) => {
                const parentNode = seasonNodes.find((n) => n.id === micro.parentNodeId);
                const linkedSessions = seasonSessions
                  .filter((s) => s.microcycleId === micro.id)
                  .sort(
                    (a, b) => a.order - b.order || (a.date || '').localeCompare(b.date || '')
                  );
                const microObjectives = [
                  micro.physicalObjectives ? `Físico: ${micro.physicalObjectives}` : '',
                  micro.technicalObjectives ? `Técnico: ${micro.technicalObjectives}` : '',
                  micro.tacticalObjectives ? `Táctico: ${micro.tacticalObjectives}` : '',
                  micro.complementaryObjectives
                    ? `Complementario: ${micro.complementaryObjectives}`
                    : '',
                ].filter(Boolean);

                return (
                  <div
                    key={micro.id}
                    className="bg-white border border-[#E0E5E2] rounded-2xl p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-mono text-[#14532D] font-semibold">
                          Semana #{micro.number}
                          {parentNode ? ` · ${parentNode.customLabel}: ${parentNode.name}` : ''}
                          {micro.startDate || micro.endDate
                            ? ` · ${fmtDate(micro.startDate)} — ${fmtDate(micro.endDate)}`
                            : ''}
                        </p>
                        <h3 className="font-display text-lg sm:text-xl font-bold text-[#131B18]">
                          {micro.name}
                        </h3>
                        {micro.loadDistribution && (
                          <p className="text-xs text-[#43504B]">
                            <strong>Cargas:</strong> {micro.loadDistribution}
                          </p>
                        )}
                        {microObjectives.length > 0 && (
                          <p className="text-xs text-[#43504B] leading-relaxed">
                            {microObjectives.join(' · ')}
                          </p>
                        )}
                        {micro.matchInfo && (
                          <p className="text-xs text-[#7A4F0B] font-medium">
                            Partido / competencia: {micro.matchInfo}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSessionModal({
                              session: null,
                              defaultMicrocycleId: micro.id,
                              defaultParentNodeId: micro.parentNodeId,
                            })
                          }
                          className="min-h-[36px] px-3 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Sesión
                        </button>
                        <button
                          type="button"
                          disabled={mIdx === 0}
                          onClick={() => void reorderMicros(seasonMicros, mIdx, mIdx - 1)}
                          aria-label="Subir semana"
                          className="p-2 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={mIdx === seasonMicros.length - 1}
                          onClick={() => void reorderMicros(seasonMicros, mIdx, mIdx + 1)}
                          aria-label="Bajar semana"
                          className="p-2 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMicroModal({
                              micro,
                              defaultParentNodeId: micro.parentNodeId,
                            })
                          }
                          aria-label={`Editar ${micro.name}`}
                          className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicateMicrocycle(micro)}
                          aria-label={`Duplicar ${micro.name}`}
                          className="p-2 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#14532D]"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              entity: 'micro',
                              id: micro.id,
                              label: micro.name,
                              warning:
                                linkedSessions.length > 0
                                  ? `También se eliminarán sus ${linkedSessions.length} sesiones asociadas.`
                                  : undefined,
                            })
                          }
                          aria-label={`Eliminar ${micro.name}`}
                          className="p-2 rounded-lg border border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#9E2A2B]"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Días configurados con reordenamiento directo */}
                    {micro.days.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-[#66756F]">
                          Días de la semana (podés reordenarlos con las flechas)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
                          {micro.days.map((day, dIdx) => (
                            <div
                              key={day.id}
                              className={`rounded-xl border p-3 text-xs space-y-1.5 flex flex-col justify-between ${LOAD_BADGE[day.loadLevel]}`}
                            >
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-semibold text-[#131B18] truncate">
                                    {day.label}
                                  </span>
                                  {day.date && (
                                    <span className="font-mono text-[10px] opacity-80 shrink-0">
                                      {fmtDate(day.date)}
                                    </span>
                                  )}
                                </div>
                                <p className="font-medium text-[11px]">
                                  {DAY_ACTIVITY_LABELS[day.activityType]} ·{' '}
                                  {LOAD_LEVEL_LABELS[day.loadLevel]}
                                </p>
                                {(day.startTime || day.endTime) && (
                                  <p className="font-mono text-[10.5px] opacity-90">
                                    {day.startTime || '--:--'} – {day.endTime || '--:--'}
                                  </p>
                                )}
                                {day.focus && (
                                  <p className="text-[11px] leading-snug opacity-90">{day.focus}</p>
                                )}
                              </div>

                              <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-black/10">
                                <button
                                  type="button"
                                  disabled={dIdx === 0}
                                  onClick={() => void reorderMicroDays(micro, dIdx, dIdx - 1)}
                                  aria-label={`Mover ${day.label} antes`}
                                  className="p-1 rounded hover:bg-white/60 disabled:opacity-30"
                                >
                                  <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={dIdx === micro.days.length - 1}
                                  onClick={() => void reorderMicroDays(micro, dIdx, dIdx + 1)}
                                  aria-label={`Mover ${day.label} después`}
                                  className="p-1 rounded hover:bg-white/60 disabled:opacity-30"
                                >
                                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#66756F]">
                        <span>Sin días configurados todavía.</span>
                        <button
                          type="button"
                          onClick={() =>
                            setMicroModal({
                              micro,
                              defaultParentNodeId: micro.parentNodeId,
                            })
                          }
                          className="font-medium text-[#14532D] hover:underline"
                        >
                          Configurar días y cargas
                        </button>
                      </div>
                    )}

                    {/* Sesiones operativas de esta semana */}
                    <div className="pt-3 border-t border-[#EFF2F0] space-y-2.5">
                      <p className="text-xs font-semibold text-[#43504B]">
                        Sesiones ({linkedSessions.length})
                      </p>
                      {linkedSessions.length === 0 ? (
                        <p className="text-xs text-[#66756F]">
                          Sin sesiones cargadas en esta semana. Usá «+ Sesión» para agregar una.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {linkedSessions.map((sess, sIdx) =>
                            renderSessionCard(sess, linkedSessions, sIdx)
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Sesiones sin semana asignada (para que ninguna sesión quede oculta) */}
              {unlinkedSessions.length > 0 && (
                <div className="bg-white border border-[#E0E5E2] rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display font-bold text-base text-[#131B18]">
                      Sesiones sin semana asignada ({unlinkedSessions.length})
                    </h3>
                    <span className="text-[11px] text-[#66756F]">
                      Podés moverlas a una semana usando el botón «Mover».
                    </span>
                  </div>
                  <div className="space-y-2">
                    {unlinkedSessions.map((sess, sIdx) =>
                      renderSessionCard(sess, unlinkedSessions, sIdx)
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* SUBVIEW: QUICK FIELD VIEW */}
      {subView === 'field' && (
        <PlannerQuickFieldView
          key={fieldSessionId || 'default-field'}
          seasonName={activeSeason.name}
          microcycles={seasonMicros}
          sessions={seasonSessions}
          initialSessionId={fieldSessionId}
          onEditSession={(sess) =>
            setSessionModal({
              session: sess,
              defaultMicrocycleId: sess.microcycleId,
              defaultParentNodeId: sess.parentNodeId,
            })
          }
        />
      )}

      {/* Accessible Move Modal (works cleanly on phones, tablets & desktop) */}
      {movingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E1713]/55 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Mover elemento"
        >
          <div className="w-full max-w-md bg-white border border-[#E0E5E2] rounded-2xl p-5 space-y-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-[#131B18]">
              Elegí la nueva ubicación
            </h3>
            <div className="space-y-1.5 max-h-[55vh] overflow-y-auto">
              <button
                type="button"
                onClick={async () => {
                  if (movingTarget.entity === 'node') await moveNodeToParent(movingTarget.id, '');
                  if (movingTarget.entity === 'micro') await moveMicroToNode(movingTarget.id, '');
                  if (movingTarget.entity === 'session') {
                    await moveSessionToTarget(movingTarget.id, '', '');
                  }
                  setMovingTarget(null);
                }}
                className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E0E5E2] hover:border-[#14532D] hover:bg-[#E9F2EC] text-sm text-[#131B18]"
              >
                Nivel raíz de la temporada ({activeSeason.name})
              </button>

              {seasonNodes
                .filter((candidate) =>
                  movingTarget.entity === 'node'
                    ? canReparentNode(seasonNodes, movingTarget.id, candidate.id)
                    : true
                )
                .map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={async () => {
                      if (movingTarget.entity === 'node') {
                        await moveNodeToParent(movingTarget.id, candidate.id);
                      } else if (movingTarget.entity === 'micro') {
                        await moveMicroToNode(movingTarget.id, candidate.id);
                      } else {
                        await moveSessionToTarget(movingTarget.id, '', candidate.id);
                      }
                      setMovingTarget(null);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E0E5E2] hover:border-[#14532D] hover:bg-[#E9F2EC] text-sm text-[#131B18]"
                  >
                    <span className="font-mono text-xs text-[#14532D] mr-1.5">
                      {candidate.customLabel}:
                    </span>
                    {candidate.name}
                  </button>
                ))}

              {movingTarget.entity === 'session' &&
                seasonMicros.map((micro) => (
                  <button
                    key={micro.id}
                    type="button"
                    onClick={async () => {
                      await moveSessionToTarget(movingTarget.id, micro.id, micro.parentNodeId);
                      setMovingTarget(null);
                    }}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#CFE0D5] bg-[#F5FAF7] hover:border-[#14532D] text-sm text-[#131B18]"
                  >
                    <span className="font-mono text-xs text-[#14532D] mr-1.5">
                      Microciclo #{micro.number}:
                    </span>
                    {micro.name}
                  </button>
                ))}
            </div>
            <div className="flex justify-end pt-2 border-t border-[#E0E5E2]">
              <button
                type="button"
                onClick={() => setMovingTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#E0E5E2] text-sm text-[#43504B]"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editor Modals */}
      {nodeModal && (
        <PlannerNodeEditorModal
          initialNode={nodeModal.node}
          defaultParentId={nodeModal.defaultParentId}
          allSeasonNodes={seasonNodes}
          seasonId={activeSeason.id}
          clubId={activeSeason.clubId}
          teamId={activeSeason.teamId}
          ownerId={ownerId}
          cloudUid={cloudUid}
          nextOrder={seasonNodes.filter((n) => n.parentId === nodeModal.defaultParentId).length}
          onSave={async (n, isNew) => {
            await onSaveNode(n, isNew);
          }}
          onClose={() => setNodeModal(null)}
        />
      )}

      {microModal && (
        <PlannerMicrocycleEditor
          initialMicrocycle={microModal.micro}
          defaultParentNodeId={microModal.defaultParentNodeId}
          allSeasonNodes={seasonNodes}
          seasonId={activeSeason.id}
          clubId={activeSeason.clubId}
          teamId={activeSeason.teamId}
          ownerId={ownerId}
          cloudUid={cloudUid}
          nextNumber={nextMicroNumber}
          nextOrder={
            seasonMicros.filter((m) => m.parentNodeId === microModal.defaultParentNodeId).length
          }
          onSave={async (m, isNew) => {
            await onSaveMicrocycle(m, isNew);
          }}
          onClose={() => setMicroModal(null)}
        />
      )}

      {sessionModal && (
        <PlannerSessionEditor
          initialSession={sessionModal.session}
          defaultMicrocycleId={sessionModal.defaultMicrocycleId}
          defaultParentNodeId={sessionModal.defaultParentNodeId}
          allSeasonNodes={seasonNodes}
          allSeasonMicrocycles={seasonMicros}
          seasonId={activeSeason.id}
          clubId={activeSeason.clubId}
          teamId={activeSeason.teamId}
          ownerId={ownerId}
          cloudUid={cloudUid}
          nextOrder={
            sessionModal.defaultMicrocycleId
              ? seasonSessions.filter((s) => s.microcycleId === sessionModal.defaultMicrocycleId)
                  .length
              : seasonSessions.filter(
                  (s) => !s.microcycleId && s.parentNodeId === sessionModal.defaultParentNodeId
                ).length
          }
          onSave={async (s, isNew) => {
            await onSaveSession(s, isNew);
          }}
          onClose={() => setSessionModal(null)}
        />
      )}
    </div>
  );
}
