import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  DAY_ACTIVITY_LABELS,
  DayActivityType,
  LOAD_LEVEL_LABELS,
  LoadLevel,
  MicrocycleDay,
  PlanNode,
  PlannerMicrocycle,
} from '../../types/planner';
import { BUILDER_LIMITS, createBuilderId } from '../../services/plannerBuilderRepository';
import { PlannerBibliographyPanel } from './PlannerBibliographyPanel';

interface PlannerMicrocycleEditorProps {
  initialMicrocycle: PlannerMicrocycle | null;
  defaultParentNodeId: string;
  allSeasonNodes: PlanNode[];
  seasonId: string;
  clubId: string;
  teamId: string;
  ownerId: string;
  cloudUid?: string | null;
  nextNumber: number;
  nextOrder: number;
  onSave: (micro: PlannerMicrocycle, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

const QUICK_DAY_LABELS = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];

const LOAD_COLOR_CLASS: Record<LoadLevel, string> = {
  libre: 'bg-[#EFF2F0] text-[#43504B] border-[#E0E5E2]',
  recuperacion: 'bg-[#E9F2EC] text-[#14532D] border-[#C4D9CC]',
  baja: 'bg-[#F4F8F5] text-[#2D6342] border-[#CFE0D5]',
  media: 'bg-[#FAF5EB] text-[#7A4F0B] border-[#EADBBF]',
  alta: 'bg-[#FDF2F2] text-[#9E2A2B] border-[#F2D1D1]',
};

export function PlannerMicrocycleEditor({
  initialMicrocycle,
  defaultParentNodeId,
  allSeasonNodes,
  seasonId,
  clubId,
  teamId,
  ownerId,
  cloudUid = null,
  nextNumber,
  nextOrder,
  onSave,
  onClose,
}: PlannerMicrocycleEditorProps) {
  const isNew = !initialMicrocycle;

  const [number, setNumber] = useState(initialMicrocycle?.number ?? nextNumber);
  const [name, setName] = useState(initialMicrocycle?.name ?? '');
  const [periodLabel, setPeriodLabel] = useState(initialMicrocycle?.periodLabel ?? '');
  const [parentNodeId, setParentNodeId] = useState(
    initialMicrocycle?.parentNodeId ?? defaultParentNodeId
  );
  const [startDate, setStartDate] = useState(initialMicrocycle?.startDate ?? '');
  const [endDate, setEndDate] = useState(initialMicrocycle?.endDate ?? '');
  const [physicalObjectives, setPhysicalObjectives] = useState(
    initialMicrocycle?.physicalObjectives ?? ''
  );
  const [technicalObjectives, setTechnicalObjectives] = useState(
    initialMicrocycle?.technicalObjectives ?? ''
  );
  const [tacticalObjectives, setTacticalObjectives] = useState(
    initialMicrocycle?.tacticalObjectives ?? ''
  );
  const [complementaryObjectives, setComplementaryObjectives] = useState(
    initialMicrocycle?.complementaryObjectives ?? ''
  );
  const [loadDistribution, setLoadDistribution] = useState(
    initialMicrocycle?.loadDistribution ?? ''
  );
  const [matchInfo, setMatchInfo] = useState(initialMicrocycle?.matchInfo ?? '');
  const [notes, setNotes] = useState(initialMicrocycle?.notes ?? '');
  const [days, setDays] = useState<MicrocycleDay[]>(initialMicrocycle?.days ?? []);
  const [referenceDocIds, setReferenceDocIds] = useState<string[]>(
    initialMicrocycle?.referenceDocIds ?? []
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleAddDay = (label?: string) => {
    if (days.length >= BUILDER_LIMITS.maxDays) return;
    const defaultLabel =
      label ?? QUICK_DAY_LABELS[days.length % QUICK_DAY_LABELS.length] ?? `Día ${days.length + 1}`;
    setDays((prev) => [
      ...prev,
      {
        id: createBuilderId('day'),
        label: defaultLabel,
        date: '',
        activityType: 'entrenamiento',
        startTime: '',
        endTime: '',
        focus: '',
        loadLevel: 'media',
        notes: '',
        order: prev.length,
      },
    ]);
  };

  const handleAddFullWeek = () => {
    if (days.length > 0) return;
    setDays(
      QUICK_DAY_LABELS.map((label, idx) => ({
        id: createBuilderId('day'),
        label,
        date: '',
        activityType: idx === 6 ? 'descanso' : idx === 5 ? 'partido' : 'entrenamiento',
        startTime: '',
        endTime: '',
        focus: '',
        loadLevel: idx === 6 ? 'libre' : idx === 5 ? 'alta' : 'media',
        notes: '',
        order: idx,
      }))
    );
  };

  const handleUpdateDay = (dayId: string, patch: Partial<MicrocycleDay>) => {
    setDays((prev) => prev.map((d) => (d.id === dayId ? { ...d, ...patch } : d)));
  };

  const handleMoveDay = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= days.length) return;
    setDays((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((d, i) => ({ ...d, order: i }));
    });
  };

  const handleRemoveDay = (dayId: string) => {
    setDays((prev) => prev.filter((d) => d.id !== dayId).map((d, i) => ({ ...d, order: i })));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Ingresá un nombre para el microciclo o semana.');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError('La fecha final no puede ser anterior a la fecha inicial.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const record: PlannerMicrocycle = {
        id: initialMicrocycle?.id || createBuilderId('micro'),
        ownerId: initialMicrocycle?.ownerId || ownerId,
        clubId,
        teamId,
        seasonId,
        parentNodeId,
        order: initialMicrocycle ? initialMicrocycle.order : nextOrder,
        number: Math.max(0, Math.round(Number(number) || 1)),
        name: name.trim(),
        periodLabel: periodLabel.trim(),
        startDate,
        endDate,
        physicalObjectives: physicalObjectives.trim(),
        technicalObjectives: technicalObjectives.trim(),
        tacticalObjectives: tacticalObjectives.trim(),
        complementaryObjectives: complementaryObjectives.trim(),
        loadDistribution: loadDistribution.trim(),
        matchInfo: matchInfo.trim(),
        notes: notes.trim(),
        days: days.map((d, idx) => ({ ...d, order: idx })),
        referenceDocIds,
        collapsed: initialMicrocycle?.collapsed ?? false,
        createdAt: initialMicrocycle?.createdAt ?? '',
        updatedAt: initialMicrocycle?.updatedAt ?? '',
      };
      await onSave(record, isNew);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el microciclo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#0E1713]/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'Nuevo microciclo' : 'Editar microciclo'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-white border border-[#E0E5E2] rounded-2xl p-5 sm:p-6 space-y-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
          <div>
            <p className="text-xs font-medium text-[#14532D]">Editor operativo de microciclo / semana</p>
            <h2 className="font-display text-xl font-bold text-[#131B18] mt-0.5">
              {isNew ? 'Nuevo microciclo / semana' : `Editar «${initialMicrocycle.name}»`}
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

        {/* Datos generales */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="micro-num" className="block text-xs font-medium text-[#43504B] mb-1">
              Número
            </label>
            <input
              id="micro-num"
              type="number"
              min={0}
              max={1000}
              value={number}
              onChange={(e) => setNumber(Number(e.target.value))}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-6">
            <label htmlFor="micro-name" className="block text-xs font-medium text-[#43504B] mb-1">
              Nombre *
            </label>
            <input
              id="micro-name"
              type="text"
              maxLength={BUILDER_LIMITS.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Semana 1 — Adaptación aeróbica"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="micro-period" className="block text-xs font-medium text-[#43504B] mb-1">
              Etiqueta de período / semana
            </label>
            <input
              id="micro-period"
              type="text"
              maxLength={BUILDER_LIMITS.periodLabel}
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="Ej: Microciclo introductorio"
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-6">
            <label htmlFor="micro-parent" className="block text-xs font-medium text-[#43504B] mb-1">
              Bloque / etapa contenedora
            </label>
            <select
              id="micro-parent"
              value={parentNodeId}
              onChange={(e) => setParentNodeId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            >
              <option value="">Directo en la temporada (sin bloque)</option>
              {allSeasonNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.customLabel} — {n.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="micro-start" className="block text-xs font-medium text-[#43504B] mb-1">
              Fecha inicial
            </label>
            <input
              id="micro-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="micro-end" className="block text-xs font-medium text-[#43504B] mb-1">
              Fecha final
            </label>
            <input
              id="micro-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
        </div>

        {/* Objetivos */}
        <div className="space-y-3 pt-4 border-t border-[#EFF2F0]">
          <h3 className="text-sm font-semibold text-[#131B18]">Objetivos del microciclo</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Objetivos físicos
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.sectionText}
                value={physicalObjectives}
                onChange={(e) => setPhysicalObjectives(e.target.value)}
                placeholder="Capacidad aeróbica, fuerza preventiva, movilidad..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Objetivos técnicos
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.sectionText}
                value={technicalObjectives}
                onChange={(e) => setTechnicalObjectives(e.target.value)}
                placeholder="Control orientado, pases bajo presión, perfiles..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Objetivos tácticos
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.sectionText}
                value={tacticalObjectives}
                onChange={(e) => setTacticalObjectives(e.target.value)}
                placeholder="Salida de balón, presión tras pérdida, bloque medio..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Objetivos complementarios
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.sectionText}
                value={complementaryObjectives}
                onChange={(e) => setComplementaryObjectives(e.target.value)}
                placeholder="Videoanálisis, cohesión grupal, hábitos de recuperación..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Distribución de cargas
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.loadDistribution}
                value={loadDistribution}
                onChange={(e) => setLoadDistribution(e.target.value)}
                placeholder="Ej: Día 1 media · Día 2 alta · Día 3 recuperación..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Partido o competencia (opcional)
              </label>
              <textarea
                rows={2}
                maxLength={BUILDER_LIMITS.matchInfo}
                value={matchInfo}
                onChange={(e) => setMatchInfo(e.target.value)}
                placeholder="Ej: Amistoso sábado 16:00 vs Rival / Fecha 1..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
          </div>
        </div>

        {/* Configuración flexible de días y horarios */}
        <div className="space-y-3 pt-4 border-t border-[#EFF2F0]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#131B18] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#14532D]" />
                Días de entrenamiento y descanso ({days.length})
              </h3>
              <p className="text-xs text-[#66756F]">
                Sin semana fija: agregá únicamente los días, horarios y cargas que utilice tu equipo.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {days.length === 0 && (
                <button
                  type="button"
                  onClick={handleAddFullWeek}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D]"
                >
                  Cargar Lun–Dom base
                </button>
              )}
              <button
                type="button"
                disabled={days.length >= BUILDER_LIMITS.maxDays}
                onClick={() => handleAddDay()}
                className="px-3 py-1.5 min-h-[36px] rounded-lg bg-[#E9F2EC] text-[#14532D] border border-[#C4D9CC] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar día
              </button>
            </div>
          </div>

          {days.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD3CE] bg-[#F6F7F6] p-4 text-xs text-[#66756F] text-center">
              Todavía no configuraste días para este microciclo. Usá «Agregar día» o «Cargar Lun–Dom base».
            </div>
          ) : (
            <div className="space-y-2.5">
              {days.map((day, idx) => (
                <div
                  key={day.id}
                  className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded border ${LOAD_COLOR_CLASS[day.loadLevel]}`}
                    >
                      {DAY_ACTIVITY_LABELS[day.activityType]} · {LOAD_LEVEL_LABELS[day.loadLevel]}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveDay(idx, -1)}
                        aria-label="Subir día"
                        className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === days.length - 1}
                        onClick={() => handleMoveDay(idx, 1)}
                        aria-label="Bajar día"
                        className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveDay(day.id)}
                        aria-label="Quitar día"
                        className="p-1 rounded text-[#66756F] hover:text-[#9E2A2B]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={day.label}
                      onChange={(e) => handleUpdateDay(day.id, { label: e.target.value })}
                      placeholder="Ej: Martes / Día 1"
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                    />
                    <select
                      value={day.activityType}
                      onChange={(e) =>
                        handleUpdateDay(day.id, {
                          activityType: e.target.value as DayActivityType,
                        })
                      }
                      className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                    >
                      {(
                        Object.entries(DAY_ACTIVITY_LABELS) as Array<[DayActivityType, string]>
                      ).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <select
                      value={day.loadLevel}
                      onChange={(e) =>
                        handleUpdateDay(day.id, { loadLevel: e.target.value as LoadLevel })
                      }
                      className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                    >
                      {(Object.entries(LOAD_LEVEL_LABELS) as Array<[LoadLevel, string]>).map(
                        ([v, l]) => (
                          <option key={v} value={v}>
                            Carga: {l}
                          </option>
                        )
                      )}
                    </select>
                    <input
                      type="date"
                      value={day.date}
                      onChange={(e) => handleUpdateDay(day.id, { date: e.target.value })}
                      className="sm:col-span-2 px-2 py-1.5 text-[11px] font-mono rounded-lg border border-[#E0E5E2] bg-white"
                    />
                    <div className="sm:col-span-3 flex items-center gap-1">
                      <input
                        type="time"
                        value={day.startTime}
                        onChange={(e) => handleUpdateDay(day.id, { startTime: e.target.value })}
                        className="w-full px-1.5 py-1.5 text-[11px] font-mono rounded-lg border border-[#E0E5E2] bg-white"
                      />
                      <span className="text-[#66756F] text-xs">-</span>
                      <input
                        type="time"
                        value={day.endTime}
                        onChange={(e) => handleUpdateDay(day.id, { endTime: e.target.value })}
                        className="w-full px-1.5 py-1.5 text-[11px] font-mono rounded-lg border border-[#E0E5E2] bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      maxLength={240}
                      value={day.focus}
                      onChange={(e) => handleUpdateDay(day.id, { focus: e.target.value })}
                      placeholder="Foco / contenido principal del día..."
                      className="sm:col-span-12 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="micro-notes" className="block text-xs font-medium text-[#43504B] mb-1">
            Observaciones generales
          </label>
          <textarea
            id="micro-notes"
            rows={2}
            maxLength={BUILDER_LIMITS.notes}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ajustes climáticos, cargas acumuladas, notas del cuerpo técnico..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
          />
        </div>

        <PlannerBibliographyPanel
          cloudUid={cloudUid}
          referenceDocIds={referenceDocIds}
          onChangeReferenceDocIds={setReferenceDocIds}
          context={{
            level: 'semana',
            title: name.trim() || `Semana ${number}`,
            objectives: [
              physicalObjectives,
              technicalObjectives,
              tacticalObjectives,
              complementaryObjectives,
            ]
              .filter(Boolean)
              .join('. '),
            physicalContent: physicalObjectives,
            technicalContent: technicalObjectives,
            tacticalContent: tacticalObjectives,
            notes,
          }}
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
            {isNew ? 'Crear microciclo' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </div>
  );
}
