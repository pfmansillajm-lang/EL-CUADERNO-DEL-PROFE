import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  Category,
  Club,
  Season,
  Team,
  TEAM_LEVEL_LABELS,
  TEAM_MODALITY_LABELS,
  TeamLevel,
  TeamModality,
} from '../../types/domain';
import { PLANNER_LIMITS } from '../../services/plannerRepository';

interface PlannerTeamsSectionProps {
  clubs: Club[];
  categories: Category[];
  teams: Team[];
  seasons: Season[];
  ownerId: string;
  initialClubFilter?: string;
  onSaveCategory: (category: Category, isNew: boolean) => Promise<Category>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onSaveTeam: (team: Team, isNew: boolean) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
  onSelectTeamSeasons: (teamId: string) => void;
  onGoToClubs: () => void;
}

interface TeamDraft {
  id: string;
  clubId: string;
  categoryId: string;
  name: string;
  birthYearOrAgeRange: string;
  modality: TeamModality;
  level: TeamLevel;
  levelDetail: string;
  coachingStaff: string;
  approxPlayers: string;
  notes: string;
  archived: boolean;
  createdAt: string;
}

export function PlannerTeamsSection({
  clubs,
  categories,
  teams,
  seasons,
  ownerId,
  initialClubFilter = 'all',
  onSaveCategory,
  onDeleteCategory,
  onSaveTeam,
  onDeleteTeam,
  onSelectTeamSeasons,
  onGoToClubs,
}: PlannerTeamsSectionProps) {
  const activeClubs = useMemo(() => clubs.filter((c) => !c.archived), [clubs]);
  const [clubFilter, setClubFilter] = useState(initialClubFilter);
  const [modalityFilter, setModalityFilter] = useState<'all' | TeamModality>('all');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Category manager state
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [catName, setCatName] = useState('');
  const [catAgeRange, setCatAgeRange] = useState('');
  const [catClubId, setCatClubId] = useState('');
  const [catNotes, setCatNotes] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catError, setCatError] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  // Team form state
  const [showTeamForm, setShowTeamForm] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamDraft, setTeamDraft] = useState<TeamDraft>({
    id: '',
    clubId: activeClubs[0]?.id ?? '',
    categoryId: categories[0]?.id ?? '',
    name: '',
    birthYearOrAgeRange: '',
    modality: 'futbol-11',
    level: 'amateur',
    levelDetail: '',
    coachingStaff: '',
    approxPlayers: '',
    notes: '',
    archived: false,
    createdAt: '',
  });
  const [quickCatName, setQuickCatName] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState<string | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const archivedCount = useMemo(() => teams.filter((t) => t.archived).length, [teams]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teams.filter((team) => {
      if (!showArchived && team.archived) return false;
      if (clubFilter !== 'all' && team.clubId !== clubFilter) return false;
      if (modalityFilter !== 'all' && team.modality !== modalityFilter) return false;
      if (!q) return true;
      const clubName = clubs.find((c) => c.id === team.clubId)?.name ?? '';
      return [
        team.name,
        team.categoryName,
        team.birthYearOrAgeRange,
        team.coachingStaff,
        clubName,
      ]
        .filter(Boolean)
        .some((f) => f.toLowerCase().includes(q));
    });
  }, [teams, clubs, showArchived, clubFilter, modalityFilter, search]);

  const availableCategoriesForDraft = useMemo(() => {
    if (!teamDraft.clubId) return categories;
    return categories.filter((c) => !c.clubId || c.clubId === teamDraft.clubId);
  }, [categories, teamDraft.clubId]);

  const openCreateTeam = () => {
    const defaultClub =
      clubFilter !== 'all' && activeClubs.some((c) => c.id === clubFilter)
        ? clubFilter
        : activeClubs[0]?.id ?? '';
    const defaultCats = categories.filter((c) => !c.clubId || c.clubId === defaultClub);
    setTeamDraft({
      id: '',
      clubId: defaultClub,
      categoryId: defaultCats[0]?.id ?? '',
      name: '',
      birthYearOrAgeRange: '',
      modality: 'futbol-11',
      level: 'amateur',
      levelDetail: '',
      coachingStaff: '',
      approxPlayers: '',
      notes: '',
      archived: false,
      createdAt: '',
    });
    setQuickCatName('');
    setEditingTeamId(null);
    setTeamError('');
    setShowTeamForm(true);
  };

  const openEditTeam = (team: Team) => {
    setTeamDraft({
      id: team.id,
      clubId: team.clubId,
      categoryId: team.categoryId,
      name: team.name,
      birthYearOrAgeRange: team.birthYearOrAgeRange,
      modality: team.modality,
      level: team.level,
      levelDetail: team.levelDetail ?? '',
      coachingStaff: team.coachingStaff,
      approxPlayers: team.approxPlayers > 0 ? String(team.approxPlayers) : '',
      notes: team.notes,
      archived: team.archived,
      createdAt: team.createdAt,
    });
    setQuickCatName('');
    setEditingTeamId(team.id);
    setTeamError('');
    setShowTeamForm(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = catName.trim();
    if (!cleanName) {
      setCatError('Ingresá el nombre de la categoría.');
      return;
    }
    setSavingCat(true);
    setCatError('');
    try {
      const now = new Date().toISOString();
      const existing = editingCatId ? categories.find((c) => c.id === editingCatId) : undefined;
      await onSaveCategory(
        {
          id: editingCatId ?? '',
          ownerId,
          clubId: catClubId,
          name: cleanName,
          ageRange: catAgeRange.trim(),
          notes: catNotes.trim(),
          isCustom: true,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        },
        !editingCatId
      );
      setCatName('');
      setCatAgeRange('');
      setCatClubId('');
      setCatNotes('');
      setEditingCatId(null);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'No se pudo guardar la categoría.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleQuickCreateCategory = async () => {
    const cleanName = quickCatName.trim();
    if (!cleanName) {
      setTeamError('Escribí un nombre para la nueva categoría.');
      return;
    }
    setSavingCat(true);
    setTeamError('');
    try {
      const now = new Date().toISOString();
      const created = await onSaveCategory(
        {
          id: '',
          ownerId,
          clubId: teamDraft.clubId || '',
          name: cleanName,
          ageRange: teamDraft.birthYearOrAgeRange.trim(),
          notes: '',
          isCustom: true,
          createdAt: now,
          updatedAt: now,
        },
        true
      );
      setTeamDraft((prev) => ({ ...prev, categoryId: created.id }));
      setQuickCatName('');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'No se pudo crear la categoría.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleSaveTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamDraft.clubId) {
      setTeamError('Seleccioná el club al que pertenece el equipo.');
      return;
    }
    if (!teamDraft.name.trim()) {
      setTeamError('Ingresá el nombre del equipo.');
      return;
    }

    let resolvedCategoryId = teamDraft.categoryId;
    let resolvedCategoryName =
      categories.find((c) => c.id === resolvedCategoryId)?.name ?? '';

    setSavingTeam(true);
    setTeamError('');
    try {
      // Si el usuario escribió una categoría rápida y aún no la creó, la creamos al guardar
      if (!resolvedCategoryId && quickCatName.trim()) {
        const now = new Date().toISOString();
        const created = await onSaveCategory(
          {
            id: '',
            ownerId,
            clubId: teamDraft.clubId,
            name: quickCatName.trim(),
            ageRange: teamDraft.birthYearOrAgeRange.trim(),
            notes: '',
            isCustom: true,
            createdAt: now,
            updatedAt: now,
          },
          true
        );
        resolvedCategoryId = created.id;
        resolvedCategoryName = created.name;
      }

      if (!resolvedCategoryId) {
        setTeamError('Elegí una categoría existente o creá una categoría personalizada.');
        setSavingTeam(false);
        return;
      }

      const parsedPlayers = teamDraft.approxPlayers.trim()
        ? Math.max(0, Math.min(PLANNER_LIMITS.maxPlayers, Math.round(Number(teamDraft.approxPlayers))))
        : 0;
      if (Number.isNaN(parsedPlayers)) {
        setTeamError('La cantidad aproximada de jugadores debe ser un número válido.');
        setSavingTeam(false);
        return;
      }

      const now = new Date().toISOString();
      await onSaveTeam(
        {
          id: editingTeamId ?? '',
          ownerId,
          clubId: teamDraft.clubId,
          categoryId: resolvedCategoryId,
          categoryName: resolvedCategoryName || 'Sin categoría',
          name: teamDraft.name.trim(),
          birthYearOrAgeRange: teamDraft.birthYearOrAgeRange.trim(),
          modality: teamDraft.modality,
          level: teamDraft.level,
          levelDetail: teamDraft.level === 'otro' ? teamDraft.levelDetail.trim() : '',
          coachingStaff: teamDraft.coachingStaff.trim(),
          approxPlayers: parsedPlayers,
          notes: teamDraft.notes.trim(),
          archived: teamDraft.archived,
          createdAt: teamDraft.createdAt || now,
          updatedAt: now,
        },
        !editingTeamId
      );
      setShowTeamForm(false);
      setEditingTeamId(null);
      setQuickCatName('');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'No se pudo guardar el equipo.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleToggleArchiveTeam = async (team: Team) => {
    setBusyId(team.id);
    try {
      await onSaveTeam({ ...team, archived: !team.archived }, false);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteTeam = async (teamId: string) => {
    setBusyId(teamId);
    try {
      await onDeleteTeam(teamId);
      setConfirmDeleteTeamId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    setBusyId(categoryId);
    try {
      await onDeleteCategory(categoryId);
      setConfirmDeleteCatId(null);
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
              placeholder="Buscar equipo, categoría o club..."
              className="w-full pl-9 pr-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <select
            value={clubFilter}
            onChange={(e) => setClubFilter(e.target.value)}
            className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
          >
            <option value="all">Todos los clubes</option>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.archived ? ' (archivado)' : ''}
              </option>
            ))}
          </select>

          <select
            value={modalityFilter}
            onChange={(e) => setModalityFilter(e.target.value as 'all' | TeamModality)}
            className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
          >
            <option value="all">Todas las modalidades</option>
            {(Object.entries(TEAM_MODALITY_LABELS) as Array<[TeamModality, string]>).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              )
            )}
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
              {showArchived ? 'Ocultar archivados' : `Archivados (${archivedCount})`}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowCategoryManager((prev) => !prev)}
            className="px-3.5 py-2.5 min-h-[44px] rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#F6F7F6] text-sm font-medium text-[#131B18] inline-flex items-center gap-2"
          >
            <Tag className="w-4 h-4 text-[#14532D]" />
            Categorías ({categories.length})
          </button>
          <button
            type="button"
            disabled={activeClubs.length === 0}
            onClick={openCreateTeam}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Nuevo equipo
          </button>
        </div>
      </div>

      {/* Category Manager Panel */}
      {showCategoryManager && (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#131B18]">
                Categorías y divisiones personalizadas
              </h2>
              <p className="text-xs text-[#66756F] mt-0.5">
                Creá categorías generales (reutilizables en cualquier club) o específicas de una institución.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowCategoryManager(false);
                setEditingCatId(null);
                setCatName('');
                setCatAgeRange('');
                setCatClubId('');
                setCatNotes('');
                setCatError('');
              }}
              className="p-1.5 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveCategorySubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre de categoría *
              </label>
              <input
                type="text"
                maxLength={PLANNER_LIMITS.categoryName}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Ej: Primera, Reserva, 7ma, 2012"
                className="w-full px-3 py-2 min-h-[40px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Año / rango edades
              </label>
              <input
                type="text"
                maxLength={PLANNER_LIMITS.ageRange}
                value={catAgeRange}
                onChange={(e) => setCatAgeRange(e.target.value)}
                placeholder="Ej: 15–16 años"
                className="w-full px-3 py-2 min-h-[40px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Alcance
              </label>
              <select
                value={catClubId}
                onChange={(e) => setCatClubId(e.target.value)}
                className="w-full px-3 py-2 min-h-[40px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">General (todos los clubes)</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    Solo {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={savingCat}
                className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] disabled:opacity-50"
              >
                {savingCat ? 'Guardando...' : editingCatId ? 'Actualizar' : 'Agregar'}
              </button>
            </div>
            <div className="sm:col-span-12">
              <input
                type="text"
                maxLength={PLANNER_LIMITS.categoryNotes}
                value={catNotes}
                onChange={(e) => setCatNotes(e.target.value)}
                placeholder="Notas opcionales sobre la división..."
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
          </form>

          {catError && (
            <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
              {catError}
            </p>
          )}

          {categories.length === 0 ? (
            <p className="text-xs text-[#66756F] py-2">
              Aún no creaste categorías personalizadas. Agregá la primera arriba.
            </p>
          ) : (
            <div className="divide-y divide-[#EFF2F0] border-t border-[#EFF2F0]">
              {categories.map((cat) => {
                const clubName = cat.clubId
                  ? clubs.find((c) => c.id === cat.clubId)?.name ?? 'Club específico'
                  : 'General';
                const inUse = teams.some((t) => t.categoryId === cat.id);
                return (
                  <div
                    key={cat.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-[#131B18]">{cat.name}</span>
                      {cat.ageRange && <span className="text-[#43504B]"> · {cat.ageRange}</span>}
                      <span className="text-[#66756F]"> · {clubName}</span>
                    </div>
                    {confirmDeleteCatId === cat.id ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[#9E2A2B]">
                          {inUse ? 'En uso por equipos.' : '¿Eliminar?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(null)}
                          className="px-2 py-1 rounded border border-[#E0E5E2] bg-white"
                        >
                          Cancelar
                        </button>
                        {!inUse && (
                          <button
                            type="button"
                            disabled={busyId === cat.id}
                            onClick={() => void handleDeleteCategory(cat.id)}
                            className="px-2 py-1 rounded bg-[#9E2A2B] text-white"
                          >
                            Confirmar
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatId(cat.id);
                            setCatName(cat.name);
                            setCatAgeRange(cat.ageRange ?? '');
                            setCatClubId(cat.clubId);
                            setCatNotes(cat.notes ?? '');
                          }}
                          className="px-2 py-1 rounded border border-[#E0E5E2] hover:border-[#14532D] hover:text-[#14532D]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(cat.id)}
                          aria-label={`Eliminar categoría ${cat.name}`}
                          className="p-1.5 text-[#66756F] hover:text-[#9E2A2B]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Team Create / Edit Form */}
      {showTeamForm && (
        <form
          onSubmit={handleSaveTeamSubmit}
          className="bg-white border border-[#14532D]/40 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#131B18]">
                {editingTeamId ? 'Editar equipo' : 'Registrar nuevo equipo'}
              </h2>
              <p className="text-xs text-[#66756F] mt-0.5">
                Cada equipo queda vinculado a un club y a una categoría o división.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTeamForm(false)}
              aria-label="Cerrar formulario"
              className="p-2 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="team-club" className="block text-xs font-medium text-[#43504B] mb-1">
                Club *
              </label>
              <select
                id="team-club"
                value={teamDraft.clubId}
                onChange={(e) => {
                  const nextClubId = e.target.value;
                  const nextCats = categories.filter((c) => !c.clubId || c.clubId === nextClubId);
                  setTeamDraft((prev) => ({
                    ...prev,
                    clubId: nextClubId,
                    categoryId: nextCats.some((c) => c.id === prev.categoryId)
                      ? prev.categoryId
                      : nextCats[0]?.id ?? '',
                  }));
                }}
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Seleccionar club...</option>
                {activeClubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="team-name" className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre del equipo *
              </label>
              <input
                id="team-name"
                type="text"
                maxLength={PLANNER_LIMITS.teamName}
                value={teamDraft.name}
                onChange={(e) => setTeamDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Ej: Primera División, Plantel Superior, Cat. 2012"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-3.5">
              <div>
                <label htmlFor="team-category" className="block text-xs font-medium text-[#43504B] mb-1">
                  Categoría o división *
                </label>
                <select
                  id="team-category"
                  value={teamDraft.categoryId}
                  onChange={(e) =>
                    setTeamDraft((prev) => ({ ...prev, categoryId: e.target.value }))
                  }
                  className="w-full px-3 py-2 min-h-[40px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                >
                  <option value="">Seleccionar categoría...</option>
                  {availableCategoriesForDraft.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                      {cat.ageRange ? ` (${cat.ageRange})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="team-quick-cat" className="block text-xs font-medium text-[#43504B] mb-1">
                  O crear categoría personalizada aquí
                </label>
                <div className="flex gap-2">
                  <input
                    id="team-quick-cat"
                    type="text"
                    maxLength={PLANNER_LIMITS.categoryName}
                    value={quickCatName}
                    onChange={(e) => setQuickCatName(e.target.value)}
                    placeholder="Ej: Reserva / Sub-17"
                    className="flex-1 px-3 py-2 min-h-[40px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                  />
                  <button
                    type="button"
                    disabled={savingCat || !quickCatName.trim()}
                    onClick={() => void handleQuickCreateCategory()}
                    className="px-3 py-2 min-h-[40px] rounded-lg border border-[#14532D] bg-white text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC] disabled:opacity-50 shrink-0"
                  >
                    Crear
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="team-age" className="block text-xs font-medium text-[#43504B] mb-1">
                Año de nacimiento o rango de edades
              </label>
              <input
                id="team-age"
                type="text"
                maxLength={PLANNER_LIMITS.ageRange}
                value={teamDraft.birthYearOrAgeRange}
                onChange={(e) =>
                  setTeamDraft((prev) => ({ ...prev, birthYearOrAgeRange: e.target.value }))
                }
                placeholder="Ej: Mayores de 18 años / Cat. 2010-2011"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="team-players" className="block text-xs font-medium text-[#43504B] mb-1">
                Cantidad aproximada de jugadores
              </label>
              <input
                id="team-players"
                type="number"
                min={0}
                max={PLANNER_LIMITS.maxPlayers}
                value={teamDraft.approxPlayers}
                onChange={(e) =>
                  setTeamDraft((prev) => ({ ...prev, approxPlayers: e.target.value }))
                }
                placeholder="Ej: 24"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] font-mono focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="team-modality" className="block text-xs font-medium text-[#43504B] mb-1">
                Modalidad
              </label>
              <select
                id="team-modality"
                value={teamDraft.modality}
                onChange={(e) =>
                  setTeamDraft((prev) => ({ ...prev, modality: e.target.value as TeamModality }))
                }
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                {(Object.entries(TEAM_MODALITY_LABELS) as Array<[TeamModality, string]>).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label htmlFor="team-level" className="block text-xs font-medium text-[#43504B] mb-1">
                Nivel
              </label>
              <select
                id="team-level"
                value={teamDraft.level}
                onChange={(e) =>
                  setTeamDraft((prev) => ({ ...prev, level: e.target.value as TeamLevel }))
                }
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                {(Object.entries(TEAM_LEVEL_LABELS) as Array<[TeamLevel, string]>).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </select>
            </div>

            {teamDraft.level === 'otro' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Especificar nivel
                </label>
                <input
                  type="text"
                  maxLength={PLANNER_LIMITS.levelDetail}
                  value={teamDraft.levelDetail}
                  onChange={(e) =>
                    setTeamDraft((prev) => ({ ...prev, levelDetail: e.target.value }))
                  }
                  placeholder="Ej: Recreativo / Escolar"
                  className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="team-staff" className="block text-xs font-medium text-[#43504B] mb-1">
                Cuerpo técnico
              </label>
              <input
                id="team-staff"
                type="text"
                maxLength={PLANNER_LIMITS.coachingStaff}
                value={teamDraft.coachingStaff}
                onChange={(e) =>
                  setTeamDraft((prev) => ({ ...prev, coachingStaff: e.target.value }))
                }
                placeholder="DT, PF, ayudante de campo, entrenador de arqueros..."
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="team-notes" className="block text-xs font-medium text-[#43504B] mb-1">
                Observaciones
              </label>
              <textarea
                id="team-notes"
                rows={3}
                maxLength={PLANNER_LIMITS.notes}
                value={teamDraft.notes}
                onChange={(e) => setTeamDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Días y horarios habituales, características del plantel..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
          </div>

          {teamError && (
            <p className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E2A2B]">
              {teamError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#E0E5E2]">
            <button
              type="button"
              onClick={() => setShowTeamForm(false)}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#43504B]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingTeam || savingCat}
              className="px-5 py-2 min-h-[42px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {savingTeam && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingTeamId ? 'Guardar cambios' : 'Crear equipo'}
            </button>
          </div>
        </form>
      )}

      {/* Empty States or List */}
      {activeClubs.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#FAF5EB] text-[#7A4F0B] flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-display text-lg font-semibold text-[#131B18]">
              Primero registrá un club activo
            </h3>
            <p className="text-sm text-[#43504B]">
              Cada equipo pertenece a un club. Creá al menos un club para cargar tus equipos y
              categorías.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToClubs}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22]"
          >
            Ir a Clubes
          </button>
        </div>
      ) : filteredTeams.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-display text-lg font-semibold text-[#131B18]">
              {teams.length === 0
                ? 'Todavía no registraste equipos'
                : 'No hay equipos con los filtros actuales'}
            </h3>
            <p className="text-sm text-[#43504B]">
              {teams.length === 0
                ? 'Agregá tu primer equipo, definí su categoría personalizada, modalidad y nivel competitivo.'
                : 'Probá limpiando los filtros o seleccionando otro club.'}
            </p>
          </div>
          {teams.length === 0 && (
            <button
              type="button"
              onClick={openCreateTeam}
              className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Registrar primer equipo
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTeams.map((team) => {
            const club = clubs.find((c) => c.id === team.clubId);
            const category = categories.find((c) => c.id === team.categoryId);
            const teamSeasonsCount = seasons.filter(
              (s) => s.teamId === team.id && !s.archived
            ).length;
            const hasSeasons = seasons.some((s) => s.teamId === team.id);
            const isBusy = busyId === team.id;

            return (
              <div
                key={team.id}
                className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                  team.archived ? 'border-[#E0E5E2] opacity-80' : 'border-[#E0E5E2] hover:border-[#14532D]/40'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className="font-semibold text-[#14532D]">
                      {club?.name ?? 'Club no encontrado'}
                    </span>
                    <span className="text-[#BFC9C3]">·</span>
                    <span className="text-[#43504B]">
                      {category?.name ?? team.categoryName}
                    </span>
                    {team.archived && (
                      <>
                        <span className="text-[#BFC9C3]">·</span>
                        <span className="text-[#66756F] font-medium">Archivado</span>
                      </>
                    )}
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#131B18]">
                      {team.name}
                    </h3>
                    <p className="text-xs text-[#43504B] mt-1">
                      {TEAM_MODALITY_LABELS[team.modality]} ·{' '}
                      {team.level === 'otro' && team.levelDetail
                        ? team.levelDetail
                        : TEAM_LEVEL_LABELS[team.level]}
                      {team.birthYearOrAgeRange ? ` · ${team.birthYearOrAgeRange}` : ''}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#EFF2F0] text-xs">
                    <div>
                      <p className="text-[#66756F]">Jugadores aprox.</p>
                      <p className="font-mono tabular-nums font-medium text-[#131B18] mt-0.5">
                        {team.approxPlayers > 0 ? team.approxPlayers : 'Sin definir'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#66756F]">Temporadas activas</p>
                      <p className="font-mono tabular-nums font-medium text-[#131B18] mt-0.5">
                        {teamSeasonsCount}
                      </p>
                    </div>
                  </div>

                  {team.coachingStaff && (
                    <p className="text-xs text-[#43504B]">
                      <span className="text-[#66756F]">Cuerpo técnico:</span> {team.coachingStaff}
                    </p>
                  )}

                  {team.notes && (
                    <p className="text-xs text-[#66756F] line-clamp-2 leading-relaxed">
                      {team.notes}
                    </p>
                  )}
                </div>

                {confirmDeleteTeamId === team.id ? (
                  <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-3 text-xs text-[#7A1E1F] space-y-2">
                    <p>
                      {hasSeasons
                        ? 'Este equipo tiene temporadas asociadas. Archivalo para conservar su historial.'
                        : `¿Confirmás eliminar definitivamente «${team.name}»?`}
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTeamId(null)}
                        className="px-2.5 py-1.5 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                      >
                        Cancelar
                      </button>
                      {hasSeasons && !team.archived && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteTeamId(null);
                            void handleToggleArchiveTeam(team);
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#7A4F0B] text-white font-medium"
                        >
                          Archivar
                        </button>
                      )}
                      {!hasSeasons && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteTeam(team.id)}
                          className="px-2.5 py-1.5 rounded bg-[#9E2A2B] text-white font-medium"
                        >
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFF2F0]">
                    <button
                      type="button"
                      onClick={() => onSelectTeamSeasons(team.id)}
                      className="text-xs font-medium text-[#14532D] hover:underline"
                    >
                      Ver temporadas →
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditTeam(team)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleArchiveTeam(team)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#7A4F0B] hover:text-[#7A4F0B] inline-flex items-center gap-1"
                      >
                        {team.archived ? (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                        {team.archived ? 'Restaurar' : 'Archivar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTeamId(team.id)}
                        aria-label={`Eliminar ${team.name}`}
                        className="min-h-[36px] p-2 rounded-lg border border-[#E0E5E2] text-[#66756F] hover:text-[#9E2A2B] hover:border-[#E5B8B8]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
