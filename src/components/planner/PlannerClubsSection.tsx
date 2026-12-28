import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Building2,
  ImagePlus,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Club, Season, Team } from '../../types/domain';
import {
  compressClubLogoToDataUrl,
  isValidLogoUrl,
  PLANNER_LIMITS,
} from '../../services/plannerRepository';

interface PlannerClubsSectionProps {
  clubs: Club[];
  teams: Team[];
  seasons: Season[];
  ownerId: string;
  onSaveClub: (club: Club, isNew: boolean) => Promise<void>;
  onDeleteClub: (clubId: string) => Promise<void>;
  onSelectClubTeams: (clubId: string) => void;
}

interface ClubDraft {
  id: string;
  name: string;
  shortName: string;
  logoUrl: string;
  locality: string;
  province: string;
  address: string;
  sport: string;
  notes: string;
  active: boolean;
  archived: boolean;
  createdAt: string;
}

const EMPTY_DRAFT: ClubDraft = {
  id: '',
  name: '',
  shortName: '',
  logoUrl: '',
  locality: '',
  province: '',
  address: '',
  sport: 'Fútbol',
  notes: '',
  active: true,
  archived: false,
  createdAt: '',
};

export function PlannerClubsSection({
  clubs,
  teams,
  seasons,
  ownerId,
  onSaveClub,
  onDeleteClub,
  onSelectClubTeams,
}: PlannerClubsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClubDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filteredClubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clubs.filter((club) => {
      if (!showArchived && club.archived) return false;
      if (!q) return true;
      return [club.name, club.shortName, club.locality, club.province, club.sport]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [clubs, search, showArchived]);

  const archivedCount = useMemo(
    () => clubs.filter((c) => c.archived).length,
    [clubs]
  );

  const openCreateForm = () => {
    setDraft(EMPTY_DRAFT);
    setEditingId(null);
    setFormError('');
    setShowForm(true);
  };

  const openEditForm = (club: Club) => {
    setDraft({
      id: club.id,
      name: club.name,
      shortName: club.shortName ?? '',
      logoUrl: club.logoUrl ?? '',
      locality: club.locality,
      province: club.province,
      address: club.address ?? '',
      sport: club.sport || 'Fútbol',
      notes: club.notes,
      active: club.active,
      archived: club.archived,
      createdAt: club.createdAt,
    });
    setEditingId(club.id);
    setFormError('');
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setFormError('');
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingLogo(true);
    setFormError('');
    try {
      const dataUrl = await compressClubLogoToDataUrl(file);
      setDraft((prev) => ({ ...prev, logoUrl: dataUrl }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.');
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draft.name.trim();
    const cleanSport = draft.sport.trim() || 'Fútbol';
    const cleanLogo = draft.logoUrl.trim();

    if (!cleanName) {
      setFormError('Ingresá el nombre del club.');
      return;
    }
    if (cleanLogo && !isValidLogoUrl(cleanLogo)) {
      setFormError(
        'La imagen o URL del escudo no es válida. Usá un enlace https:// o subí un archivo PNG/JPG/WebP liviano.'
      );
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const now = new Date().toISOString();
      const record: Club = {
        id: editingId ?? '',
        ownerId,
        name: cleanName,
        shortName: draft.shortName.trim(),
        logoUrl: cleanLogo,
        locality: draft.locality.trim(),
        province: draft.province.trim(),
        address: draft.address.trim(),
        sport: cleanSport,
        notes: draft.notes.trim(),
        active: draft.active,
        archived: draft.archived,
        createdAt: draft.createdAt || now,
        updatedAt: now,
      };
      await onSaveClub(record, !editingId);
      closeForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar el club.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (club: Club) => {
    setBusyId(club.id);
    try {
      await onSaveClub(
        {
          ...club,
          archived: !club.archived,
          active: club.archived ? true : false,
        },
        false
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (clubId: string) => {
    setBusyId(clubId);
    try {
      await onDeleteClub(clubId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar club, localidad o deporte..."
              className="w-full pl-9 pr-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              className={`px-3 py-2 min-h-[42px] rounded-lg border text-xs font-medium transition-colors ${
                showArchived
                  ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D]'
                  : 'border-[#E0E5E2] bg-white text-[#43504B] hover:bg-[#F6F7F6]'
              }`}
            >
              {showArchived ? `Ocultar archivados (${archivedCount})` : `Ver archivados (${archivedCount})`}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuevo club
        </button>
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#14532D]/40 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E0E5E2] pb-3.5">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#131B18]">
                {editingId ? 'Editar club' : 'Registrar nuevo club'}
              </h2>
              <p className="text-xs text-[#66756F] mt-0.5">
                Podés administrar múltiples clubes e instituciones en paralelo.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Cerrar formulario"
              className="p-2 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="club-name" className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre del club *
              </label>
              <input
                id="club-name"
                type="text"
                maxLength={PLANNER_LIMITS.clubName}
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Ej: Alsina"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="club-short" className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre corto o sigla (opcional)
              </label>
              <input
                id="club-short"
                type="text"
                maxLength={PLANNER_LIMITS.clubShortName}
                value={draft.shortName}
                onChange={(e) => setDraft((prev) => ({ ...prev, shortName: e.target.value }))}
                placeholder="Ej: C.A.A."
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="club-locality" className="block text-xs font-medium text-[#43504B] mb-1">
                Localidad
              </label>
              <input
                id="club-locality"
                type="text"
                maxLength={PLANNER_LIMITS.locality}
                value={draft.locality}
                onChange={(e) => setDraft((prev) => ({ ...prev, locality: e.target.value }))}
                placeholder="Ej: Chivilcoy"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="club-province" className="block text-xs font-medium text-[#43504B] mb-1">
                Provincia
              </label>
              <input
                id="club-province"
                type="text"
                maxLength={PLANNER_LIMITS.province}
                value={draft.province}
                onChange={(e) => setDraft((prev) => ({ ...prev, province: e.target.value }))}
                placeholder="Ej: Buenos Aires"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="club-address" className="block text-xs font-medium text-[#43504B] mb-1">
                Dirección (opcional)
              </label>
              <input
                id="club-address"
                type="text"
                maxLength={PLANNER_LIMITS.address}
                value={draft.address}
                onChange={(e) => setDraft((prev) => ({ ...prev, address: e.target.value }))}
                placeholder="Calle y número o predio"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="club-sport" className="block text-xs font-medium text-[#43504B] mb-1">
                Deporte
              </label>
              <input
                id="club-sport"
                type="text"
                maxLength={PLANNER_LIMITS.sport}
                value={draft.sport}
                onChange={(e) => setDraft((prev) => ({ ...prev, sport: e.target.value }))}
                placeholder="Fútbol"
                className="w-full px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            {/* Logo / Shield */}
            <div className="sm:col-span-2 rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-4 space-y-3">
              <p className="text-xs font-medium text-[#131B18]">Escudo o imagen del club (opcional)</p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-white border border-[#E0E5E2] flex items-center justify-center overflow-hidden shrink-0">
                  {draft.logoUrl && isValidLogoUrl(draft.logoUrl) ? (
                    <img
                      src={draft.logoUrl}
                      alt="Vista previa del escudo"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <Building2 className="w-6 h-6 text-[#9AA6A0]" />
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 min-h-[38px] rounded-lg border border-[#14532D] bg-white text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC] inline-flex items-center gap-1.5"
                    >
                      {uploadingLogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      {uploadingLogo ? 'Optimizando...' : 'Subir escudo'}
                    </button>
                    {draft.logoUrl && (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, logoUrl: '' }))}
                        className="px-3 py-1.5 min-h-[38px] rounded-lg border border-[#E0E5E2] bg-white text-xs text-[#66756F] hover:text-[#9E2A2B]"
                      >
                        Quitar imagen
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={draft.logoUrl.startsWith('data:') ? '' : draft.logoUrl}
                    onChange={(e) => setDraft((prev) => ({ ...prev, logoUrl: e.target.value }))}
                    placeholder="O pegá un enlace https:// de la imagen"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                  />
                  <p className="text-[11px] text-[#66756F]">
                    Si subís una imagen local, se optimiza automáticamente para sincronizarla entre
                    computadora, tablet y teléfono.
                  </p>
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="club-notes" className="block text-xs font-medium text-[#43504B] mb-1">
                Observaciones
              </label>
              <textarea
                id="club-notes"
                rows={3}
                maxLength={PLANNER_LIMITS.notes}
                value={draft.notes}
                onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Canchas disponibles, horarios, referencias del club..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-[#131B18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      active: e.target.checked,
                      archived: e.target.checked ? false : prev.archived,
                    }))
                  }
                  className="w-4 h-4 accent-[#14532D]"
                />
                Club activo
              </label>
              <span className="text-xs text-[#66756F]">
                Podés dejar clubes inactivos o archivados para conservar su historial.
              </span>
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
              onClick={closeForm}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#43504B] hover:bg-[#F6F7F6]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingLogo}
              className="px-5 py-2 min-h-[42px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingId ? 'Guardar cambios' : 'Crear club'}
            </button>
          </div>
        </form>
      )}

      {/* Empty State or List */}
      {filteredClubs.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="font-display text-lg font-semibold text-[#131B18]">
              {clubs.length === 0
                ? 'Todavía no registraste clubes'
                : 'No hay clubes que coincidan con la búsqueda'}
            </h3>
            <p className="text-sm text-[#43504B]">
              {clubs.length === 0
                ? 'Empezá registrando tu primer club (por ejemplo, Alsina) para luego asociarle equipos, categorías y temporadas.'
                : 'Probá limpiando el buscador o mostrando los clubes archivados.'}
            </p>
          </div>
          {clubs.length === 0 && (
            <button
              type="button"
              onClick={openCreateForm}
              className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Registrar primer club
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredClubs.map((club) => {
            const clubTeamsCount = teams.filter((t) => t.clubId === club.id && !t.archived).length;
            const clubSeasonsCount = seasons.filter((s) => s.clubId === club.id && !s.archived).length;
            const location = [club.locality, club.province].filter(Boolean).join(', ');
            const isBusy = busyId === club.id;
            const hasDependencies =
              teams.some((t) => t.clubId === club.id) || seasons.some((s) => s.clubId === club.id);

            return (
              <div
                key={club.id}
                className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                  club.archived ? 'border-[#E0E5E2] opacity-80' : 'border-[#E0E5E2] hover:border-[#14532D]/40'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-[#F6F7F6] border border-[#E0E5E2] flex items-center justify-center overflow-hidden shrink-0">
                      {club.logoUrl && isValidLogoUrl(club.logoUrl) ? (
                        <img
                          src={club.logoUrl}
                          alt={`Escudo de ${club.name}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <Building2 className="w-5 h-5 text-[#14532D]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-semibold text-[#131B18] truncate">
                          {club.name}
                        </h3>
                        {club.shortName && (
                          <span className="font-mono text-xs text-[#66756F]">
                            ({club.shortName})
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#43504B] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{club.sport || 'Fútbol'}</span>
                        <span className="text-[#BFC9C3]">·</span>
                        <span
                          className={
                            club.archived
                              ? 'text-[#66756F] font-medium'
                              : club.active
                                ? 'text-[#14532D] font-medium'
                                : 'text-[#7A4F0B] font-medium'
                          }
                        >
                          {club.archived ? 'Archivado' : club.active ? 'Activo' : 'Inactivo'}
                        </span>
                      </p>
                    </div>
                  </div>

                  {(location || club.address) && (
                    <p className="text-xs text-[#43504B] flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#66756F] shrink-0 mt-0.5" />
                      <span>{[location, club.address].filter(Boolean).join(' — ')}</span>
                    </p>
                  )}

                  {club.notes && (
                    <p className="text-xs text-[#66756F] leading-relaxed line-clamp-2">
                      {club.notes}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-2 border-t border-[#EFF2F0]">
                    <span className="font-mono tabular-nums text-[#43504B]">
                      {clubTeamsCount} {clubTeamsCount === 1 ? 'equipo' : 'equipos'}
                    </span>
                    <span className="font-mono tabular-nums text-[#43504B]">
                      {clubSeasonsCount} {clubSeasonsCount === 1 ? 'temporada' : 'temporadas'}
                    </span>
                  </div>
                </div>

                {confirmDeleteId === club.id ? (
                  <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-3 text-xs text-[#7A1E1F] space-y-2">
                    <p>
                      {hasDependencies
                        ? `Este club tiene equipos o temporadas asociadas. Se recomienda archivarlo en lugar de eliminarlo.`
                        : `¿Confirmás eliminar definitivamente «${club.name}»?`}
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                      >
                        Cancelar
                      </button>
                      {hasDependencies && !club.archived && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void handleToggleArchive(club);
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#7A4F0B] text-white font-medium"
                        >
                          Archivar
                        </button>
                      )}
                      {!hasDependencies && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(club.id)}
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
                      onClick={() => onSelectClubTeams(club.id)}
                      className="text-xs font-medium text-[#14532D] hover:underline"
                    >
                      Ver equipos del club →
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(club)}
                        aria-label={`Editar ${club.name}`}
                        className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleArchive(club)}
                        aria-label={club.archived ? `Restaurar ${club.name}` : `Archivar ${club.name}`}
                        className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:border-[#7A4F0B] hover:text-[#7A4F0B] inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        {club.archived ? (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                        {club.archived ? 'Restaurar' : 'Archivar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(club.id)}
                        aria-label={`Eliminar ${club.name}`}
                        className="min-h-[36px] min-w-[36px] p-2 rounded-lg border border-[#E0E5E2] text-[#66756F] hover:text-[#9E2A2B] hover:border-[#E5B8B8]"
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
