import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  CalendarRange,
  Loader2,
  Pencil,
  Plus,
  Puzzle,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  Club,
  Season,
  SEASON_PHASE_LABELS,
  SEASON_STAGE_KIND_LABELS,
  SeasonPhase,
  SeasonStage,
  SeasonStageKind,
  Team,
} from '../../types/domain';
import { createPlannerId, PLANNER_LIMITS } from '../../services/plannerRepository';

interface PlannerSeasonsSectionProps {
  clubs: Club[];
  teams: Team[];
  seasons: Season[];
  ownerId: string;
  initialTeamFilter?: string;
  onSaveSeason: (season: Season, isNew: boolean) => Promise<void>;
  onDeleteSeason: (seasonId: string) => Promise<void>;
  onGoToTeams: () => void;
  onOpenSeasonBuilder?: (seasonId: string) => void;
}

interface SeasonDraft {
  id: string;
  teamId: string;
  name: string;
  periodLabel: string;
  phase: SeasonPhase;
  startDate: string;
  endDate: string;
  generalObjectives: string;
  competitions: string;
  stages: SeasonStage[];
  notes: string;
  archived: boolean;
  createdAt: string;
}

function formatDateLabel(iso?: string): string {
  if (!iso) return 'Sin fecha';
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function PlannerSeasonsSection({
  clubs,
  teams,
  seasons,
  ownerId,
  initialTeamFilter = 'all',
  onSaveSeason,
  onDeleteSeason,
  onGoToTeams,
  onOpenSeasonBuilder,
}: PlannerSeasonsSectionProps) {
  const activeTeams = useMemo(() => teams.filter((t) => !t.archived), [teams]);
  const [clubFilter, setClubFilter] = useState('all');
  const [teamFilter, setTeamFilter] = useState(initialTeamFilter);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SeasonDraft>({
    id: '',
    teamId: activeTeams[0]?.id ?? '',
    name: '',
    periodLabel: '2027',
    phase: 'pretemporada',
    startDate: '',
    endDate: '',
    generalObjectives: '',
    competitions: '',
    stages: [],
    notes: '',
    archived: false,
    createdAt: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const archivedCount = useMemo(
    () => seasons.filter((s) => s.archived).length,
    [seasons]
  );

  const teamsForClubFilter = useMemo(
    () =>
      clubFilter === 'all' ? teams : teams.filter((t) => t.clubId === clubFilter),
    [teams, clubFilter]
  );

  const filteredSeasons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return seasons.filter((season) => {
      if (!showArchived && season.archived) return false;
      if (clubFilter !== 'all' && season.clubId !== clubFilter) return false;
      if (teamFilter !== 'all' && season.teamId !== teamFilter) return false;
      if (!q) return true;
      const clubName = clubs.find((c) => c.id === season.clubId)?.name ?? '';
      const teamName = teams.find((t) => t.id === season.teamId)?.name ?? '';
      return [
        season.name,
        season.periodLabel,
        season.generalObjectives,
        season.competitions,
        clubName,
        teamName,
      ]
        .filter(Boolean)
        .some((f) => f.toLowerCase().includes(q));
    });
  }, [seasons, clubs, teams, showArchived, clubFilter, teamFilter, search]);

  const openCreateForm = () => {
    const defaultTeam =
      teamFilter !== 'all' && activeTeams.some((t) => t.id === teamFilter)
        ? teamFilter
        : activeTeams[0]?.id ?? '';
    setDraft({
      id: '',
      teamId: defaultTeam,
      name: '',
      periodLabel: '2027',
      phase: 'pretemporada',
      startDate: '',
      endDate: '',
      generalObjectives: '',
      competitions: '',
      stages: [],
      notes: '',
      archived: false,
      createdAt: '',
    });
    setEditingId(null);
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (season: Season) => {
    setDraft({
      id: season.id,
      teamId: season.teamId,
      name: season.name,
      periodLabel: season.periodLabel,
      phase: season.phase,
      startDate: season.startDate,
      endDate: season.endDate ?? '',
      generalObjectives: season.generalObjectives,
      competitions: season.competitions,
      stages: [...season.stages].sort((a, b) => a.order - b.order),
      notes: season.notes,
      archived: season.archived,
      createdAt: season.createdAt,
    });
    setEditingId(season.id);
    setFormError('');
    setShowForm(true);
  };

  const handleAddStage = () => {
    if (draft.stages.length >= PLANNER_LIMITS.maxStages) return;
    const nextOrder = draft.stages.length;
    setDraft((prev) => ({
      ...prev,
      stages: [
        ...prev.stages,
        {
          id: createPlannerId('stage'),
          name: '',
          kind: nextOrder === 0 ? 'pretemporada' : 'competencia',
          startDate: prev.startDate && nextOrder === 0 ? prev.startDate : '',
          endDate: '',
          objective: '',
          order: nextOrder,
        },
      ],
    }));
  };

  const handleUpdateStage = (
    stageId: string,
    patch: Partial<SeasonStage>
  ) => {
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages.map((st) => (st.id === stageId ? { ...st, ...patch } : st)),
    }));
  };

  const handleRemoveStage = (stageId: string) => {
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages
        .filter((st) => st.id !== stageId)
        .map((st, idx) => ({ ...st, order: idx })),
    }));
  };

  const handleMoveStage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.stages.length) return;
    setDraft((prev) => {
      const next = [...prev.stages];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return {
        ...prev,
        stages: next.map((st, idx) => ({ ...st, order: idx })),
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedTeam = teams.find((t) => t.id === draft.teamId);
    if (!selectedTeam) {
      setFormError('Seleccioná el equipo asociado a esta temporada.');
      return;
    }
    if (!draft.name.trim()) {
      setFormError('Ingresá el nombre de la temporada (ej: Pretemporada 2027).');
      return;
    }
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      setFormError('La fecha de finalización no puede ser anterior a la fecha de inicio.');
      return;
    }

    for (const stage of draft.stages) {
      if (stage.startDate && stage.endDate && stage.endDate < stage.startDate) {
        setFormError(
          `La etapa «${stage.name.trim() || 'sin nombre'}» tiene una fecha de fin anterior a su inicio.`
        );
        return;
      }
    }

    setSaving(true);
    setFormError('');
    try {
      const now = new Date().toISOString();
      const normalizedStages: SeasonStage[] = draft.stages.map((st, idx) => ({
        ...st,
        name: st.name.trim() || `Etapa ${idx + 1}`,
        objective: st.objective.trim(),
        order: idx,
      }));

      await onSaveSeason(
        {
          id: editingId ?? '',
          ownerId,
          clubId: selectedTeam.clubId,
          teamId: selectedTeam.id,
          categoryId: selectedTeam.categoryId,
          name: draft.name.trim(),
          periodLabel: draft.periodLabel.trim(),
          phase: draft.phase,
          startDate: draft.startDate.trim(),
          endDate: draft.endDate.trim(),
          generalObjectives: draft.generalObjectives.trim(),
          competitions: draft.competitions.trim(),
          stages: normalizedStages,
          notes: draft.notes.trim(),
          archived: draft.archived,
          createdAt: draft.createdAt || now,
          updatedAt: now,
        },
        !editingId
      );
      setShowForm(false);
      setEditingId(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar la temporada.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (season: Season) => {
    setBusyId(season.id);
    try {
      await onSaveSeason({ ...season, archived: !season.archived }, false);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (seasonId: string) => {
    setBusyId(seasonId);
    try {
      await onDeleteSeason(seasonId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar temporada, equipo o club..."
              className="w-full pl-9 pr-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <select
            value={clubFilter}
            onChange={(e) => {
              setClubFilter(e.target.value);
              setTeamFilter('all');
            }}
            className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
          >
            <option value="all">Todos los clubes</option>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
          >
            <option value="all">Todos los equipos</option>
            {teamsForClubFilter.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.categoryName ? ` (${t.categoryName})` : ''}
              </option>
            ))}
          </select>

          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              className={`px-3 py-2 min-h-[42px] rounded-lg border text-xs font-medium ${
                showArchived
                  ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D]'
                  : 'border-[#E0E5E2] bg-white text-[#43504B]'
              }`}
            >
              {showArchived ? 'Ocultar archivadas' : `Archivadas (${archivedCount})`}
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={activeTeams.length === 0}
          onClick={openCreateForm}
          className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nueva temporada
        </button>
      </div>

      {/* Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#14532D]/40 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#131B18]">
                {editingId ? 'Editar temporada' : 'Registrar nueva temporada'}
              </h2>
              <p className="text-xs text-[#66756F] mt-0.5">
                Organizá la temporada en etapas o períodos que luego recibirán los microciclos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-2 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="season-team" className="block text-xs font-medium text-[#43504B] mb-1">
                Equipo asociado *
              </label>
              <select
                id="season-team"
                value={draft.teamId}
                onChange={(e) => setDraft((prev) => ({ ...prev, teamId: e.target.value }))}
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Seleccionar equipo...</option>
                {activeTeams.map((t) => {
                  const clubName = clubs.find((c) => c.id === t.clubId)?.name ?? 'Club';
                  return (
                    <option key={t.id} value={t.id}>
                      {clubName} — {t.name} ({t.categoryName})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label htmlFor="season-name" className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre de la temporada *
              </label>
              <input
                id="season-name"
                type="text"
                maxLength={PLANNER_LIMITS.seasonName}
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Ej: Pretemporada 2027"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="season-period" className="block text-xs font-medium text-[#43504B] mb-1">
                Año o período
              </label>
              <input
                id="season-period"
                type="text"
                maxLength={PLANNER_LIMITS.periodLabel}
                value={draft.periodLabel}
                onChange={(e) => setDraft((prev) => ({ ...prev, periodLabel: e.target.value }))}
                placeholder="Ej: 2027 / Apertura 2027"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] font-mono focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="season-phase" className="block text-xs font-medium text-[#43504B] mb-1">
                Etapa principal
              </label>
              <select
                id="season-phase"
                value={draft.phase}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, phase: e.target.value as SeasonPhase }))
                }
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                {(Object.entries(SEASON_PHASE_LABELS) as Array<[SeasonPhase, string]>).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="season-start" className="block text-xs font-medium text-[#43504B] mb-1">
                  Inicio
                </label>
                <input
                  id="season-start"
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="w-full px-2.5 py-2 min-h-[42px] text-xs rounded-lg border border-[#E0E5E2] font-mono focus:outline-none focus:border-[#14532D]"
                />
              </div>
              <div>
                <label htmlFor="season-end" className="block text-xs font-medium text-[#43504B] mb-1">
                  Finalización
                </label>
                <input
                  id="season-end"
                  type="date"
                  value={draft.endDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, endDate: e.target.value }))}
                  className="w-full px-2.5 py-2 min-h-[42px] text-xs rounded-lg border border-[#E0E5E2] font-mono focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="season-obj" className="block text-xs font-medium text-[#43504B] mb-1">
                Objetivos generales
              </label>
              <textarea
                id="season-obj"
                rows={3}
                maxLength={PLANNER_LIMITS.notes}
                value={draft.generalObjectives}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, generalObjectives: e.target.value }))
                }
                placeholder="Objetivos condicionales, técnico-tácticos, preventivos y grupales..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="season-comp" className="block text-xs font-medium text-[#43504B] mb-1">
                Competencias previstas
              </label>
              <input
                id="season-comp"
                type="text"
                maxLength={PLANNER_LIMITS.competitions}
                value={draft.competitions}
                onChange={(e) => setDraft((prev) => ({ ...prev, competitions: e.target.value }))}
                placeholder="Ej: Liga local, torneo regional, amistosos de preparación..."
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            {/* Dynamic Stages Editor */}
            <div className="sm:col-span-2 rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#131B18]">
                    Etapas y períodos de la temporada ({draft.stages.length})
                  </p>
                  <p className="text-[11px] text-[#66756F]">
                    Definí los tramos de preparación, competencia o transición que agruparán tus futuros microciclos.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={draft.stages.length >= PLANNER_LIMITS.maxStages}
                  onClick={handleAddStage}
                  className="px-3 py-1.5 min-h-[36px] rounded-lg border border-[#14532D] bg-white text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC] inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar etapa
                </button>
              </div>

              {draft.stages.length === 0 ? (
                <p className="text-xs text-[#66756F] py-1">
                  Todavía no agregaste etapas. Podés crear, por ejemplo: «Base aeróbica y adaptación», «Puesta a punto» y «Torneo apertura».
                </p>
              ) : (
                <div className="space-y-3">
                  {draft.stages.map((stage, idx) => (
                    <div
                      key={stage.id}
                      className="bg-white border border-[#E0E5E2] rounded-xl p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#14532D]">
                          Etapa {idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveStage(idx, -1)}
                            aria-label="Subir etapa"
                            className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.stages.length - 1}
                            onClick={() => handleMoveStage(idx, 1)}
                            aria-label="Bajar etapa"
                            className="p-1 rounded text-[#66756F] hover:text-[#131B18] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveStage(stage.id)}
                            aria-label="Quitar etapa"
                            className="p-1 rounded text-[#66756F] hover:text-[#9E2A2B]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <input
                          type="text"
                          maxLength={PLANNER_LIMITS.stageName}
                          value={stage.name}
                          onChange={(e) => handleUpdateStage(stage.id, { name: e.target.value })}
                          placeholder="Ej: Semanas de base"
                          className="sm:col-span-5 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                        />
                        <select
                          value={stage.kind}
                          onChange={(e) =>
                            handleUpdateStage(stage.id, {
                              kind: e.target.value as SeasonStageKind,
                            })
                          }
                          className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                        >
                          {(
                            Object.entries(SEASON_STAGE_KIND_LABELS) as Array<
                              [SeasonStageKind, string]
                            >
                          ).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={stage.startDate}
                          onChange={(e) =>
                            handleUpdateStage(stage.id, { startDate: e.target.value })
                          }
                          className="sm:col-span-2 px-2 py-1.5 text-[11px] rounded-lg border border-[#E0E5E2] font-mono"
                        />
                        <input
                          type="date"
                          value={stage.endDate}
                          onChange={(e) =>
                            handleUpdateStage(stage.id, { endDate: e.target.value })
                          }
                          className="sm:col-span-2 px-2 py-1.5 text-[11px] rounded-lg border border-[#E0E5E2] font-mono"
                        />
                        <input
                          type="text"
                          maxLength={PLANNER_LIMITS.stageObjective}
                          value={stage.objective}
                          onChange={(e) =>
                            handleUpdateStage(stage.id, { objective: e.target.value })
                          }
                          placeholder="Objetivo breve de esta etapa..."
                          className="sm:col-span-12 px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="season-notes" className="block text-xs font-medium text-[#43504B] mb-1">
                Observaciones
              </label>
              <textarea
                id="season-notes"
                rows={2}
                maxLength={PLANNER_LIMITS.notes}
                value={draft.notes}
                onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Notas logísticas, evaluaciones iniciales previstas..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
          </div>

          {formError && (
            <p className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E2A2B]">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#E0E5E2]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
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
              {editingId ? 'Guardar cambios' : 'Crear temporada'}
            </button>
          </div>
        </form>
      )}

      {/* Empty states or list */}
      {activeTeams.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#FAF5EB] text-[#7A4F0B] flex items-center justify-center mx-auto">
            <CalendarRange className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-display text-lg font-semibold text-[#131B18]">
              Primero creá un equipo activo
            </h3>
            <p className="text-sm text-[#43504B]">
              Toda temporada se asocia a un equipo específico (y hereda su club y categoría).
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToTeams}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22]"
          >
            Ir a Equipos y categorías
          </button>
        </div>
      ) : filteredSeasons.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
            <CalendarRange className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-display text-lg font-semibold text-[#131B18]">
              {seasons.length === 0
                ? 'Todavía no registraste temporadas'
                : 'No hay temporadas con los filtros actuales'}
            </h3>
            <p className="text-sm text-[#43504B]">
              {seasons.length === 0
                ? 'Creá tu primera temporada (por ejemplo, Pretemporada 2027) y organizala por etapas.'
                : 'Probá limpiando los filtros o seleccionando otro club o equipo.'}
            </p>
          </div>
          {seasons.length === 0 && (
            <button
              type="button"
              onClick={openCreateForm}
              className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Registrar primera temporada
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSeasons.map((season) => {
            const club = clubs.find((c) => c.id === season.clubId);
            const team = teams.find((t) => t.id === season.teamId);
            const isBusy = busyId === season.id;

            return (
              <div
                key={season.id}
                className={`bg-white border rounded-2xl p-5 sm:p-6 space-y-4 ${
                  season.archived ? 'border-[#E0E5E2] opacity-80' : 'border-[#E0E5E2] hover:border-[#14532D]/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-semibold text-[#14532D]">
                        {club?.name ?? 'Club'}
                      </span>
                      <span className="text-[#BFC9C3]">→</span>
                      <span className="font-medium text-[#131B18]">
                        {team?.name ?? 'Equipo'}
                      </span>
                      {team?.categoryName && (
                        <span className="text-[#66756F]">({team.categoryName})</span>
                      )}
                      <span className="text-[#BFC9C3]">·</span>
                      <span className="text-[#7A4F0B] font-medium">
                        {SEASON_PHASE_LABELS[season.phase]}
                      </span>
                      {season.archived && (
                        <>
                          <span className="text-[#BFC9C3]">·</span>
                          <span className="text-[#66756F] font-medium">Archivada</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display text-xl font-semibold text-[#131B18]">
                      {season.name}
                    </h3>
                    <p className="text-xs font-mono tabular-nums text-[#43504B]">
                      {season.periodLabel ? `${season.periodLabel} · ` : ''}
                      {formatDateLabel(season.startDate)} — {formatDateLabel(season.endDate)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onOpenSeasonBuilder && (
                      <button
                        type="button"
                        onClick={() => onOpenSeasonBuilder(season.id)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Puzzle className="w-3.5 h-3.5" />
                        Abrir constructor
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditForm(season)}
                      className="min-h-[38px] px-3 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleArchive(season)}
                      className="min-h-[38px] px-3 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#7A4F0B] hover:text-[#7A4F0B] inline-flex items-center gap-1.5"
                    >
                      {season.archived ? (
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                      {season.archived ? 'Restaurar' : 'Archivar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(season.id)}
                      aria-label={`Eliminar ${season.name}`}
                      className="min-h-[38px] p-2 rounded-lg border border-[#E0E5E2] text-[#66756F] hover:text-[#9E2A2B] hover:border-[#E5B8B8]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmDeleteId === season.id && (
                  <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7A1E1F]">
                    <span>¿Confirmás eliminar definitivamente «{season.name}»?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(season.id)}
                        className="px-2.5 py-1.5 rounded bg-[#9E2A2B] text-white font-medium"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                )}

                {(season.generalObjectives || season.competitions) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#EFF2F0] text-xs">
                    {season.generalObjectives && (
                      <div>
                        <p className="font-semibold text-[#43504B] mb-1">Objetivos generales</p>
                        <p className="text-[#131B18] whitespace-pre-wrap leading-relaxed">
                          {season.generalObjectives}
                        </p>
                      </div>
                    )}
                    {season.competitions && (
                      <div>
                        <p className="font-semibold text-[#43504B] mb-1">Competencias previstas</p>
                        <p className="text-[#131B18] leading-relaxed">{season.competitions}</p>
                      </div>
                    )}
                  </div>
                )}

                {season.stages.length > 0 && (
                  <div className="pt-3 border-t border-[#EFF2F0] space-y-2">
                    <p className="text-xs font-semibold text-[#43504B]">
                      Etapas definidas ({season.stages.length}) — base para microciclos
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {season.stages.map((stage, idx) => (
                        <div
                          key={stage.id}
                          className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-[#14532D]">
                              {idx + 1}. {SEASON_STAGE_KIND_LABELS[stage.kind]}
                            </span>
                          </div>
                          <p className="font-semibold text-[#131B18]">{stage.name}</p>
                          {(stage.startDate || stage.endDate) && (
                            <p className="font-mono text-[11px] text-[#66756F]">
                              {formatDateLabel(stage.startDate)} — {formatDateLabel(stage.endDate)}
                            </p>
                          )}
                          {stage.objective && (
                            <p className="text-[#43504B] leading-snug">{stage.objective}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {season.notes && (
                  <p className="text-xs text-[#66756F] pt-2 border-t border-[#EFF2F0]">
                    {season.notes}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
