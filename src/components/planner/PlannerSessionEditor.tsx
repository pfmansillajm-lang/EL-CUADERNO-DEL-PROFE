import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Layers,
  Library,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { LibraryItem } from '../../types/library';
import {
  DEFAULT_SESSION_BLOCK_PRESETS,
  PlanNode,
  PlannerMicrocycle,
  PlannerSession,
  PlannerSessionBlock,
  PlannerSessionTask,
  SESSION_BLOCK_KIND_LABELS,
  SessionBlockKind,
} from '../../types/planner';
import { BUILDER_LIMITS, createBuilderId } from '../../services/plannerBuilderRepository';
import { PlannerBibliographyPanel } from './PlannerBibliographyPanel';
import { PlannerLibraryPickerModal } from './PlannerLibraryPickerModal';
import { PlannerTaskVideoControl } from './PlannerTaskVideoControl';
import { mapLibraryItemToTask, resolveTaskExternalVideo } from './plannerLibraryBridge';

interface PlannerSessionEditorProps {
  initialSession: PlannerSession | null;
  defaultMicrocycleId: string;
  defaultParentNodeId: string;
  allSeasonNodes: PlanNode[];
  allSeasonMicrocycles: PlannerMicrocycle[];
  seasonId: string;
  clubId: string;
  teamId: string;
  ownerId: string;
  cloudUid?: string | null;
  nextOrder: number;
  onSave: (session: PlannerSession, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

export function PlannerSessionEditor({
  initialSession,
  defaultMicrocycleId,
  defaultParentNodeId,
  allSeasonNodes,
  allSeasonMicrocycles,
  seasonId,
  clubId,
  teamId,
  ownerId,
  cloudUid = null,
  nextOrder,
  onSave,
  onClose,
}: PlannerSessionEditorProps) {
  const isNew = !initialSession;

  const [name, setName] = useState(initialSession?.name ?? '');
  const [microcycleId, setMicrocycleId] = useState(
    initialSession?.microcycleId ?? defaultMicrocycleId
  );
  const [parentNodeId, setParentNodeId] = useState(
    initialSession?.parentNodeId ?? defaultParentNodeId
  );
  const [date, setDate] = useState(initialSession?.date ?? '');
  const [schedule, setSchedule] = useState(initialSession?.schedule ?? '');
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialSession?.durationMinutes ?? 90
  );
  const [objectives, setObjectives] = useState(initialSession?.objectives ?? '');
  const [physicalContent, setPhysicalContent] = useState(initialSession?.physicalContent ?? '');
  const [technicalContent, setTechnicalContent] = useState(initialSession?.technicalContent ?? '');
  const [tacticalContent, setTacticalContent] = useState(initialSession?.tacticalContent ?? '');
  const [plannedIntensity, setPlannedIntensity] = useState(initialSession?.plannedIntensity ?? '');
  const [volume, setVolume] = useState(initialSession?.volume ?? '');
  const [notes, setNotes] = useState(initialSession?.notes ?? '');
  const [blocks, setBlocks] = useState<PlannerSessionBlock[]>(initialSession?.blocks ?? []);
  const [referenceDocIds, setReferenceDocIds] = useState<string[]>(
    initialSession?.referenceDocIds ?? []
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pickerBlockId, setPickerBlockId] = useState<string | null>(null);

  const totalBlocksMinutes = useMemo(
    () => blocks.reduce((acc, b) => acc + (Number(b.durationMinutes) || 0), 0),
    [blocks]
  );

  const handleLoadDefaultBlocks = () => {
    setBlocks(
      DEFAULT_SESSION_BLOCK_PRESETS.map((preset, idx) => ({
        id: createBuilderId('blk'),
        name: preset.name,
        kind: preset.kind,
        durationMinutes: preset.durationMinutes,
        objective: '',
        notes: '',
        tasks: [],
        order: idx,
      }))
    );
  };

  const handleAddBlock = (kind: SessionBlockKind = 'personalizado', customName = '') => {
    if (blocks.length >= BUILDER_LIMITS.maxBlocks) return;
    setBlocks((prev) => [
      ...prev,
      {
        id: createBuilderId('blk'),
        name: customName || SESSION_BLOCK_KIND_LABELS[kind],
        kind,
        durationMinutes: 15,
        objective: '',
        notes: '',
        tasks: [],
        order: prev.length,
      },
    ]);
  };

  const handleUpdateBlock = (blockId: string, patch: Partial<PlannerSessionBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, ...patch } : b)));
  };

  const handleMoveBlock = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= blocks.length) return;
    setBlocks((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((b, i) => ({ ...b, order: i }));
    });
  };

  const handleDuplicateBlock = (block: PlannerSessionBlock) => {
    if (blocks.length >= BUILDER_LIMITS.maxBlocks) return;
    const copy: PlannerSessionBlock = {
      ...block,
      id: createBuilderId('blk'),
      name: `${block.name} (copia)`,
      tasks: block.tasks.map((t, i) => ({
        ...t,
        id: createBuilderId('task'),
        order: i,
      })),
      order: blocks.length,
    };
    setBlocks((prev) => [...prev, copy]);
  };

  const handleRemoveBlock = (blockId: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== blockId).map((b, i) => ({ ...b, order: i })));
  };

  // Tasks inside a block
  const handleAddTask = (blockId: string) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId || b.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock) return b;
        const nextTask: PlannerSessionTask = {
          id: createBuilderId('task'),
          name: '',
          objective: '',
          description: '',
          duration: '',
          setsReps: '',
          rest: '',
          players: '',
          space: '',
          materials: '',
          intensity: '',
          notes: '',
          originLibraryItemId: '',
          order: b.tasks.length,
        };
        return { ...b, tasks: [...b.tasks, nextTask] };
      })
    );
  };

  const handleAddTaskFromLibrary = (blockId: string, item: LibraryItem) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId || b.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock) return b;
        const copiedTask = mapLibraryItemToTask(item, b.tasks.length);
        return { ...b, tasks: [...b.tasks, copiedTask] };
      })
    );
    setPickerBlockId(null);
  };

  const handleUpdateTask = (
    blockId: string,
    taskId: string,
    patch: Partial<PlannerSessionTask>
  ) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          tasks: b.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
        };
      })
    );
  };

  const handleMoveTask = (blockId: string, idx: number, delta: -1 | 1) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        const target = idx + delta;
        if (target < 0 || target >= b.tasks.length) return b;
        const nextTasks = [...b.tasks];
        const [moved] = nextTasks.splice(idx, 1);
        nextTasks.splice(target, 0, moved);
        return { ...b, tasks: nextTasks.map((t, i) => ({ ...t, order: i })) };
      })
    );
  };

  const handleDuplicateTask = (blockId: string, task: PlannerSessionTask) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId || b.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock) return b;
        return {
          ...b,
          tasks: [
            ...b.tasks,
            {
              ...task,
              id: createBuilderId('task'),
              name: task.name ? `${task.name} (copia)` : '',
              order: b.tasks.length,
            },
          ],
        };
      })
    );
  };

  const handleRemoveTask = (blockId: string, taskId: string) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== blockId) return b;
        return {
          ...b,
          tasks: b.tasks.filter((t) => t.id !== taskId).map((t, i) => ({ ...t, order: i })),
        };
      })
    );
  };

  const handleMicrocycleSelect = (nextMicroId: string) => {
    setMicrocycleId(nextMicroId);
    if (nextMicroId) {
      const micro = allSeasonMicrocycles.find((m) => m.id === nextMicroId);
      if (micro) setParentNodeId(micro.parentNodeId);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Ingresá un nombre para la sesión de entrenamiento.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const record: PlannerSession = {
        id: initialSession?.id || createBuilderId('sess'),
        ownerId: initialSession?.ownerId || ownerId,
        clubId,
        teamId,
        seasonId,
        microcycleId,
        parentNodeId,
        order: initialSession ? initialSession.order : nextOrder,
        name: name.trim(),
        date,
        schedule: schedule.trim(),
        durationMinutes: Math.max(0, Math.round(Number(durationMinutes) || 0)),
        objectives: objectives.trim(),
        physicalContent: physicalContent.trim(),
        technicalContent: technicalContent.trim(),
        tacticalContent: tacticalContent.trim(),
        plannedIntensity: plannedIntensity.trim(),
        volume: volume.trim(),
        notes: notes.trim(),
        blocks: blocks.map((b, bIdx) => ({
          ...b,
          name: b.name.trim() || `Bloque ${bIdx + 1}`,
          order: bIdx,
          tasks: b.tasks.map((t, tIdx) => ({
            ...t,
            name: t.name.trim() || `Tarea ${tIdx + 1}`,
            order: tIdx,
          })),
        })),
        referenceDocIds,
        createdAt: initialSession?.createdAt ?? '',
        updatedAt: initialSession?.updatedAt ?? '',
      };
      await onSave(record, isNew);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la sesión.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-[#0E1713]/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'Nueva sesión de entrenamiento' : 'Editar sesión de entrenamiento'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-5xl max-h-[94vh] overflow-y-auto bg-white border border-[#E0E5E2] rounded-2xl p-4 sm:p-6 space-y-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
          <div>
            <p className="text-xs font-medium text-[#14532D]">Editor operativo de sesión</p>
            <h2 className="font-display text-xl font-bold text-[#131B18] mt-0.5">
              {isNew ? 'Nueva sesión de entrenamiento' : `Editar «${initialSession.name}»`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#EFF2F0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Encabezado y vínculo */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-6">
            <label htmlFor="sess-name" className="block text-xs font-medium text-[#43504B] mb-1">
              Nombre de la sesión *
            </label>
            <input
              id="sess-name"
              type="text"
              maxLength={BUILDER_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Sesión 1 — Fuerza preventiva y salida de balón"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="sess-date" className="block text-xs font-medium text-[#43504B] mb-1">
              Fecha
            </label>
            <input
              id="sess-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="sess-sched" className="block text-xs font-medium text-[#43504B] mb-1">
              Horario
            </label>
            <input
              id="sess-sched"
              type="text"
              maxLength={BUILDER_LIMITS.schedule}
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              placeholder="Ej: 19:30 – 21:00"
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-5">
            <label htmlFor="sess-micro" className="block text-xs font-medium text-[#43504B] mb-1">
              Microciclo / semana asociada
            </label>
            <select
              id="sess-micro"
              value={microcycleId}
              onChange={(e) => handleMicrocycleSelect(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            >
              <option value="">Sin microciclo (sesión directa en bloque/temporada)</option>
              {allSeasonMicrocycles.map((m) => (
                <option key={m.id} value={m.id}>
                  #{m.number} — {m.name}
                </option>
              ))}
            </select>
          </div>

          {!microcycleId && (
            <div className="sm:col-span-4">
              <label htmlFor="sess-node" className="block text-xs font-medium text-[#43504B] mb-1">
                Bloque / etapa contenedora
              </label>
              <select
                id="sess-node"
                value={parentNodeId}
                onChange={(e) => setParentNodeId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Nivel raíz de la temporada</option>
                {allSeasonNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.customLabel} — {n.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={microcycleId ? 'sm:col-span-3' : 'sm:col-span-3'}>
            <label htmlFor="sess-dur" className="block text-xs font-medium text-[#43504B] mb-1">
              Duración total (min)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="sess-dur"
                type="number"
                min={0}
                max={BUILDER_LIMITS.maxDurationMinutes}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
              {totalBlocksMinutes > 0 && totalBlocksMinutes !== durationMinutes && (
                <button
                  type="button"
                  title="Ajustar al total de los bloques"
                  onClick={() => setDurationMinutes(totalBlocksMinutes)}
                  className="px-2 py-2 min-h-[42px] text-[11px] font-mono rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] text-[#14532D] whitespace-nowrap"
                >
                  ={totalBlocksMinutes}m
                </button>
              )}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="sess-int" className="block text-xs font-medium text-[#43504B] mb-1">
              Intensidad prevista
            </label>
            <input
              id="sess-int"
              type="text"
              maxLength={BUILDER_LIMITS.shortField}
              value={plannedIntensity}
              onChange={(e) => setPlannedIntensity(e.target.value)}
              placeholder="Ej: Media-Alta"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="sess-vol" className="block text-xs font-medium text-[#43504B] mb-1">
              Volumen
            </label>
            <input
              id="sess-vol"
              type="text"
              maxLength={BUILDER_LIMITS.shortField}
              value={volume}
              onChange={(e) => setVolume(e.target.value)}
              placeholder="Ej: Alto / 85 min"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>

        {/* Objetivos y contenidos */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-4 border-t border-[#EFF2F0]">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#43504B] mb-1">
              Objetivos de la sesión
            </label>
            <textarea
              rows={2}
              maxLength={BUILDER_LIMITS.sectionText}
              value={objectives}
              onChange={(e) => setObjectives(e.target.value)}
              placeholder="Propósito principal de la jornada de entrenamiento..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#43504B] mb-1">
              Contenidos físicos
            </label>
            <textarea
              rows={2}
              maxLength={BUILDER_LIMITS.sectionText}
              value={physicalContent}
              onChange={(e) => setPhysicalContent(e.target.value)}
              placeholder="Movilidad, fuerza, resistencia intermitente..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#43504B] mb-1">
              Contenidos técnicos
            </label>
            <textarea
              rows={2}
              maxLength={BUILDER_LIMITS.sectionText}
              value={technicalContent}
              onChange={(e) => setTechnicalContent(e.target.value)}
              placeholder="Pases, controles, finalización, duelos..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#43504B] mb-1">
              Contenidos tácticos
            </label>
            <textarea
              rows={2}
              maxLength={BUILDER_LIMITS.sectionText}
              value={tacticalContent}
              onChange={(e) => setTacticalContent(e.target.value)}
              placeholder="Principios ofensivos/defensivos, roles, transiciones..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>

        {/* Bloques configurables y tareas */}
        <div className="space-y-4 pt-4 border-t border-[#EFF2F0]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#131B18] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#14532D]" />
                Bloques de la sesión ({blocks.length})
                {totalBlocksMinutes > 0 && (
                  <span className="font-mono text-xs font-normal text-[#66756F]">
                    · {totalBlocksMinutes} min sumados
                  </span>
                )}
              </h3>
              <p className="text-xs text-[#66756F]">
                Renombrá, reordená, duplicá o agregá los bloques y tareas que necesites.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {blocks.length === 0 && (
                <button
                  type="button"
                  onClick={handleLoadDefaultBlocks}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D]"
                >
                  Cargar 4 bloques clásicos
                </button>
              )}
              <button
                type="button"
                disabled={blocks.length >= BUILDER_LIMITS.maxBlocks}
                onClick={() => handleAddBlock('personalizado', 'Nuevo bloque')}
                className="px-3 py-1.5 min-h-[36px] rounded-lg bg-[#E9F2EC] text-[#14532D] border border-[#C4D9CC] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar bloque
              </button>
            </div>
          </div>

          {blocks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] p-5 text-xs text-[#66756F] text-center">
              Esta sesión todavía no tiene bloques. Podés cargar la estructura clásica (Entrada en
              calor / Principal / Complementaria / Vuelta a la calma) o armarla desde cero.
            </div>
          ) : (
            <div className="space-y-4">
              {blocks.map((block, bIdx) => (
                <div
                  key={block.id}
                  className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#14532D]">
                      Bloque {bIdx + 1} · {block.tasks.length}{' '}
                      {block.tasks.length === 1 ? 'tarea' : 'tareas'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={bIdx === 0}
                        onClick={() => handleMoveBlock(bIdx, -1)}
                        aria-label="Subir bloque"
                        className="p-1.5 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={bIdx === blocks.length - 1}
                        onClick={() => handleMoveBlock(bIdx, 1)}
                        aria-label="Bajar bloque"
                        className="p-1.5 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateBlock(block)}
                        aria-label="Duplicar bloque"
                        title="Duplicar bloque"
                        className="p-1.5 rounded text-[#66756F] hover:text-[#14532D]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveBlock(block.id)}
                        aria-label="Eliminar bloque"
                        className="p-1.5 rounded text-[#66756F] hover:text-[#9E2A2B]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      maxLength={120}
                      value={block.name}
                      onChange={(e) => handleUpdateBlock(block.id, { name: e.target.value })}
                      placeholder="Nombre personalizado del bloque"
                      className="sm:col-span-5 px-2.5 py-1.5 text-sm font-medium rounded-lg border border-[#E0E5E2] bg-white"
                    />
                    <select
                      value={block.kind}
                      onChange={(e) =>
                        handleUpdateBlock(block.id, {
                          kind: e.target.value as SessionBlockKind,
                        })
                      }
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                    >
                      {(
                        Object.entries(SESSION_BLOCK_KIND_LABELS) as Array<
                          [SessionBlockKind, string]
                        >
                      ).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={360}
                      value={block.durationMinutes}
                      onChange={(e) =>
                        handleUpdateBlock(block.id, {
                          durationMinutes: Number(e.target.value),
                        })
                      }
                      placeholder="Min"
                      aria-label="Duración en minutos"
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#E0E5E2] bg-white"
                    />
                    <div className="sm:col-span-2 flex items-center">
                      <button
                        type="button"
                        disabled={block.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock}
                        onClick={() => handleAddTask(block.id)}
                        className="w-full px-2 py-1.5 text-xs font-medium rounded-lg border border-[#C4D9CC] bg-white text-[#14532D] hover:bg-[#E9F2EC] inline-flex items-center justify-center gap-1 disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tarea manual
                      </button>
                    </div>
                    <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        maxLength={400}
                        value={block.objective}
                        onChange={(e) => handleUpdateBlock(block.id, { objective: e.target.value })}
                        placeholder="Objetivo del bloque..."
                        className="flex-1 min-w-[220px] px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                      />
                      <button
                        type="button"
                        disabled={block.tasks.length >= BUILDER_LIMITS.maxTasksPerBlock}
                        onClick={() => setPickerBlockId(block.id)}
                        className="min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        <Library className="w-3.5 h-3.5" />
                        Agregar desde Mi Biblioteca
                      </button>
                    </div>
                  </div>

                  {/* Tareas y ejercicios dentro del bloque */}
                  {block.tasks.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-[#E0E5E2]">
                      {block.tasks.map((task, tIdx) => (
                        <div
                          key={task.id}
                          className="rounded-lg border border-[#E0E5E2] bg-white p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] text-[#66756F]">
                                Tarea {tIdx + 1}
                              </span>
                              {task.originLibraryItemId && (
                                <span
                                  title={`Referencia original: ${task.originLibraryItemId}`}
                                  className="text-[10.5px] font-medium text-[#14532D] bg-[#E9F2EC] border border-[#C4D9CC] rounded px-1.5 py-0.5 inline-flex items-center gap-1"
                                >
                                  <Library className="w-3 h-3" />
                                  Copia de Mi Biblioteca
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={tIdx === 0}
                                onClick={() => handleMoveTask(block.id, tIdx, -1)}
                                aria-label="Subir tarea"
                                className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={tIdx === block.tasks.length - 1}
                                onClick={() => handleMoveTask(block.id, tIdx, 1)}
                                aria-label="Bajar tarea"
                                className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicateTask(block.id, task)}
                                aria-label="Duplicar tarea"
                                className="p-1 rounded text-[#66756F] hover:text-[#14532D]"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveTask(block.id, task.id)}
                                aria-label="Eliminar tarea"
                                className="p-1 rounded text-[#66756F] hover:text-[#9E2A2B]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <input
                              type="text"
                              maxLength={160}
                              value={task.name}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { name: e.target.value })
                              }
                              placeholder="Nombre de la tarea o ejercicio"
                              className="sm:col-span-5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={400}
                              value={task.objective}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { objective: e.target.value })
                              }
                              placeholder="Objetivo específico"
                              className="sm:col-span-7 px-2.5 py-1.5 text-xs rounded border border-[#E0E5E2]"
                            />
                            <textarea
                              rows={2}
                              maxLength={1200}
                              value={task.description}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { description: e.target.value })
                              }
                              placeholder="Descripción / consignas / reglas de provocación..."
                              className="sm:col-span-12 px-2.5 py-1.5 text-xs rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={60}
                              value={task.duration}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { duration: e.target.value })
                              }
                              placeholder="Duración (ej: 12 min)"
                              className="sm:col-span-2 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={80}
                              value={task.setsReps}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { setsReps: e.target.value })
                              }
                              placeholder="Series/reps (ej: 3x4 min)"
                              className="sm:col-span-3 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={80}
                              value={task.rest}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { rest: e.target.value })
                              }
                              placeholder="Pausas (ej: 2 min)"
                              className="sm:col-span-2 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={80}
                              value={task.players}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { players: e.target.value })
                              }
                              placeholder="Jugadores (ej: 8v8+2)"
                              className="sm:col-span-2 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={80}
                              value={task.intensity}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { intensity: e.target.value })
                              }
                              placeholder="Intensidad (ej: Alta)"
                              className="sm:col-span-3 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={120}
                              value={task.space}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { space: e.target.value })
                              }
                              placeholder="Espacio (ej: 35×28 m)"
                              className="sm:col-span-4 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <input
                              type="text"
                              maxLength={240}
                              value={task.materials}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { materials: e.target.value })
                              }
                              placeholder="Materiales (conos, pecheras, balones...)"
                              className="sm:col-span-4 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                            <textarea
                              rows={2}
                              maxLength={600}
                              value={task.notes}
                              onChange={(e) =>
                                handleUpdateTask(block.id, task.id, { notes: e.target.value })
                              }
                              placeholder="Observaciones / variantes / plataforma y enlace original"
                              className="sm:col-span-4 px-2 py-1.5 text-[11px] rounded border border-[#E0E5E2]"
                            />
                          </div>

                          {(() => {
                            const videoMeta = resolveTaskExternalVideo(task.notes, null);
                            return videoMeta ? (
                              <div className="pt-2 border-t border-[#EEF1EF]">
                                <PlannerTaskVideoControl
                                  meta={videoMeta}
                                  title={task.name || 'Actividad'}
                                  compact
                                />
                              </div>
                            ) : null;
                          })()}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Observaciones y vínculos preparados */}
        <div className="space-y-3 pt-2 border-t border-[#EFF2F0]">
          <div>
            <label htmlFor="sess-notes" className="block text-xs font-medium text-[#43504B] mb-1">
              Observaciones de la sesión
            </label>
            <textarea
              id="sess-notes"
              rows={2}
              maxLength={BUILDER_LIMITS.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Indicaciones para el cuerpo técnico, controles de carga, notas posteriores..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="rounded-xl border border-[#CFE0D5] bg-[#F4F8F5] px-3 py-2.5 flex items-start gap-2 text-xs text-[#66756F]">
            <Library className="w-4 h-4 shrink-0 mt-0.5 text-[#14532D]" />
            <p>
              <span className="font-medium text-[#131B18]">Mi Biblioteca conectada:</span> cada
              ejercicio se copia de forma editable conservando{' '}
              <code className="font-mono text-[10.5px]">originLibraryItemId</code> sin alterar tu
              ficha original. Los videos subidos en este dispositivo quedan en IndexedDB local.
            </p>
          </div>

          <PlannerBibliographyPanel
            cloudUid={cloudUid}
            referenceDocIds={referenceDocIds}
            onChangeReferenceDocIds={setReferenceDocIds}
            context={{
              level: 'sesion',
              title: name.trim(),
              objectives,
              physicalContent,
              technicalContent,
              tacticalContent,
              notes,
            }}
            sessionBlocks={blocks}
            onAcceptLibrarySuggestion={handleAddTaskFromLibrary}
          />
        </div>

        {error && (
          <p className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E2A2B]">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[#E0E5E2]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#43504B]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 min-h-[42px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {isNew ? 'Crear sesión' : 'Guardar sesión'}
          </button>
        </div>
      </form>

      {pickerBlockId && (
        <PlannerLibraryPickerModal
          targetBlockLabel={
            blocks.find((b) => b.id === pickerBlockId)?.name || 'Bloque de sesión'
          }
          onSelect={(item) => handleAddTaskFromLibrary(pickerBlockId, item)}
          onClose={() => setPickerBlockId(null)}
        />
      )}
    </div>
  );
}
