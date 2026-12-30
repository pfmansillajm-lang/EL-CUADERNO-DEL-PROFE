import React, { useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import {
  PLAN_NODE_KIND_LABELS,
  PlanNode,
  PlanNodeKind,
} from '../../types/planner';
import {
  BUILDER_LIMITS,
  canReparentNode,
  createBuilderId,
} from '../../services/plannerBuilderRepository';
import { PlannerBibliographyPanel } from './PlannerBibliographyPanel';

interface PlannerNodeEditorModalProps {
  initialNode: PlanNode | null;
  defaultParentId: string;
  allSeasonNodes: PlanNode[];
  seasonId: string;
  clubId: string;
  teamId: string;
  ownerId: string;
  cloudUid?: string | null;
  nextOrder: number;
  onSave: (node: PlanNode, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

export function PlannerNodeEditorModal({
  initialNode,
  defaultParentId,
  allSeasonNodes,
  seasonId,
  clubId,
  teamId,
  ownerId,
  cloudUid = null,
  nextOrder,
  onSave,
  onClose,
}: PlannerNodeEditorModalProps) {
  const isNew = !initialNode;

  const [nodeKind, setNodeKind] = useState<PlanNodeKind>(initialNode?.nodeKind ?? 'bloque');
  const [customLabel, setCustomLabel] = useState(
    initialNode?.customLabel ?? PLAN_NODE_KIND_LABELS[initialNode?.nodeKind ?? 'bloque']
  );
  const [name, setName] = useState(initialNode?.name ?? '');
  const [parentId, setParentId] = useState(initialNode?.parentId ?? defaultParentId);
  const [startDate, setStartDate] = useState(initialNode?.startDate ?? '');
  const [endDate, setEndDate] = useState(initialNode?.endDate ?? '');
  const [description, setDescription] = useState(initialNode?.description ?? '');
  const [objectives, setObjectives] = useState(initialNode?.objectives ?? '');
  const [notes, setNotes] = useState(initialNode?.notes ?? '');
  const [referenceDocIds, setReferenceDocIds] = useState<string[]>(
    initialNode?.referenceDocIds ?? []
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableParents = useMemo(() => {
    if (!initialNode) return allSeasonNodes;
    return allSeasonNodes.filter((candidate) =>
      canReparentNode(allSeasonNodes, initialNode.id, candidate.id)
    );
  }, [allSeasonNodes, initialNode]);

  const handleKindChange = (nextKind: PlanNodeKind) => {
    const prevDefault = PLAN_NODE_KIND_LABELS[nodeKind];
    setNodeKind(nextKind);
    if (!customLabel.trim() || customLabel === prevDefault) {
      setCustomLabel(PLAN_NODE_KIND_LABELS[nextKind]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Ingresá un nombre para esta pieza de planificación.');
      return;
    }
    if (!customLabel.trim()) {
      setError('Indicá cómo querés denominar este nivel (ej.: Bloque, Etapa, Semana).');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError('La fecha final no puede ser anterior a la fecha inicial.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const record: PlanNode = {
        id: initialNode?.id || createBuilderId('node'),
        ownerId: initialNode?.ownerId || ownerId,
        clubId,
        teamId,
        seasonId,
        parentId,
        nodeKind,
        customLabel: customLabel.trim(),
        name: name.trim(),
        description: description.trim(),
        objectives: objectives.trim(),
        startDate,
        endDate,
        order: initialNode ? initialNode.order : nextOrder,
        collapsed: initialNode?.collapsed ?? false,
        notes: notes.trim(),
        referenceDocIds,
        createdAt: initialNode?.createdAt ?? '',
        updatedAt: initialNode?.updatedAt ?? '',
      };
      await onSave(record, isNew);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la pieza.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E1713]/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'Nueva pieza de planificación' : 'Editar pieza de planificación'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
          <div>
            <p className="text-xs font-medium text-[#14532D]">
              Constructor flexible · Pieza estructural
            </p>
            <h2 className="font-display text-xl font-bold text-[#131B18] mt-0.5">
              {isNew ? 'Agregar pieza a la temporada' : `Editar «${initialNode.name}»`}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="node-kind" className="block text-xs font-medium text-[#43504B] mb-1">
              Tipo de pieza
            </label>
            <select
              id="node-kind"
              value={nodeKind}
              onChange={(e) => handleKindChange(e.target.value as PlanNodeKind)}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            >
              {(Object.entries(PLAN_NODE_KIND_LABELS) as Array<[PlanNodeKind, string]>).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>

          <div>
            <label htmlFor="node-label" className="block text-xs font-medium text-[#43504B] mb-1">
              Nombre del nivel (personalizable) *
            </label>
            <input
              id="node-label"
              type="text"
              maxLength={BUILDER_LIMITS.customLabel}
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="Ej: Bloque, Subperíodo, Módulo..."
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="node-name" className="block text-xs font-medium text-[#43504B] mb-1">
              Nombre de la pieza *
            </label>
            <input
              id="node-name"
              type="text"
              maxLength={BUILDER_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Bloque 1 — Adaptación e introducción al modelo"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="node-parent" className="block text-xs font-medium text-[#43504B] mb-1">
              Ubicación dentro de la temporada
            </label>
            <select
              id="node-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            >
              <option value="">Nivel raíz de la temporada</option>
              {availableParents.map((p) => (
                <option key={p.id} value={p.id}>
                  Dentro de: {p.customLabel} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="node-start" className="block text-xs font-medium text-[#43504B] mb-1">
              Fecha inicial
            </label>
            <input
              id="node-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div>
            <label htmlFor="node-end" className="block text-xs font-medium text-[#43504B] mb-1">
              Fecha final
            </label>
            <input
              id="node-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="node-desc" className="block text-xs font-medium text-[#43504B] mb-1">
              Descripción
            </label>
            <textarea
              id="node-desc"
              rows={2}
              maxLength={BUILDER_LIMITS.description}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Resumen general de lo que abarca esta pieza..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="node-obj" className="block text-xs font-medium text-[#43504B] mb-1">
              Objetivos
            </label>
            <textarea
              id="node-obj"
              rows={2}
              maxLength={BUILDER_LIMITS.objectives}
              value={objectives}
              onChange={(e) => setObjectives(e.target.value)}
              placeholder="Objetivos prioritarios del bloque, etapa o mesociclo..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="node-notes" className="block text-xs font-medium text-[#43504B] mb-1">
              Observaciones
            </label>
            <textarea
              id="node-notes"
              rows={2}
              maxLength={BUILDER_LIMITS.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas logísticas, evaluaciones previstas o ajustes..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>

        <PlannerBibliographyPanel
          cloudUid={cloudUid}
          referenceDocIds={referenceDocIds}
          onChangeReferenceDocIds={setReferenceDocIds}
          context={{
            level: 'etapa',
            title: name.trim() || customLabel.trim(),
            objectives,
            notes,
          }}
          compact
        />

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
            {isNew ? 'Agregar pieza' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </div>
  );
}
