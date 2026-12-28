import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Film,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Tags,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  createEmptyLibraryItem,
  INITIAL_LIBRARY_CATEGORIES,
  libraryRepository,
} from '../../services/libraryRepository';
import { formatShortDate } from '../../services/mediaUrlHelper';
import { CoachProfile, RouteId } from '../../types/domain';
import {
  EMPTY_LIBRARY_FILTERS,
  HANDOFF_TARGET_LABELS,
  HandoffTarget,
  LibraryCategory,
  LibraryFilterState,
  LibraryHandoffCopy,
  LibraryItem,
  RESOURCE_STATUS_LABELS,
  ResourceKind,
  ResourceStatus,
} from '../../types/library';
import { CategoryManagerModal } from './CategoryManagerModal';
import { LibraryCard } from './LibraryCard';
import { LibraryItemDetailView } from './LibraryItemDetailView';
import { LibraryItemFormModal } from './LibraryItemFormModal';
import { VideoAnalysisView } from './VideoAnalysisView';

interface LibraryViewProps {
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function LibraryView({ profile, onNavigate }: LibraryViewProps) {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [categories, setCategories] = useState<LibraryCategory[]>(INITIAL_LIBRARY_CATEGORIES);
  const [handoffs, setHandoffs] = useState<LibraryHandoffCopy[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [filters, setFilters] = useState<LibraryFilterState>(EMPTY_LIBRARY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [formState, setFormState] = useState<{ item: LibraryItem; isEditing: boolean } | null>(
    null
  );
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [showVideoAnalyzer, setShowVideoAnalyzer] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      libraryRepository.listItems(),
      libraryRepository.listCategories(),
      libraryRepository.listHandoffs(),
    ])
      .then(([loadedItems, loadedCategories, loadedHandoffs]) => {
        if (!active) return;
        setItems(loadedItems);
        setCategories(loadedCategories);
        setHandoffs(loadedHandoffs);
      })
      .catch(() => {
        if (active) {
          setStorageError(
            'No se pudo inicializar el almacenamiento local de la biblioteca.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
  };

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );

  const categoryUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      for (const catId of item.categoryIds) {
        counts[catId] = (counts[catId] ?? 0) + 1;
      }
    }
    return counts;
  }, [items]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.objective.trim()) count += 1;
    if (filters.categoryId) count += 1;
    if (filters.players.trim()) count += 1;
    if (filters.materials.trim()) count += 1;
    if (filters.duration.trim()) count += 1;
    if (filters.ageOrCategory.trim()) count += 1;
    if (filters.status) count += 1;
    if (filters.onlyFavorites) count += 1;
    return count;
  }, [filters]);

  const filteredItems = useMemo(() => {
    const q = normalizeSearch(filters.search.trim());
    const obj = normalizeSearch(filters.objective.trim());
    const players = normalizeSearch(filters.players.trim());
    const materials = normalizeSearch(filters.materials.trim());
    const duration = normalizeSearch(filters.duration.trim());
    const age = normalizeSearch(filters.ageOrCategory.trim());

    return items.filter((item) => {
      if (filters.onlyFavorites && !item.favorite) return false;
      if (filters.status && item.status !== filters.status) return false;
      if (filters.categoryId && !item.categoryIds.includes(filters.categoryId)) return false;
      if (obj && !normalizeSearch(item.objective).includes(obj)) return false;
      if (players && !normalizeSearch(item.players).includes(players)) return false;
      if (materials && !normalizeSearch(item.materials).includes(materials)) return false;
      if (duration && !normalizeSearch(item.duration).includes(duration)) return false;
      if (age && !normalizeSearch(item.ageOrCategory).includes(age)) return false;

      if (q) {
        const haystack = normalizeSearch(
          [
            item.title,
            item.description,
            item.objective,
            item.secondaryObjectives ?? '',
            item.organization,
            item.cues ?? '',
            item.authorOrSource,
            item.platform ?? '',
            item.tags.join(' '),
          ].join(' ')
        );
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [items, filters]);

  const openCreateForm = (kind: ResourceKind) => {
    const empty = createEmptyLibraryItem(
      profile.id,
      kind,
      profile.branding.defaultAuthorship,
      profile.fullName
    );
    setFormState({ item: empty, isEditing: false });
  };

  const handleSaveItem = async (
    item: LibraryItem,
    options: { newMediaFile?: File | null; removeExistingMedia?: boolean }
  ) => {
    const saved = await libraryRepository.saveItem(item, options);
    setItems((prev) => {
      const exists = prev.some((row) => row.id === saved.id);
      const next = exists
        ? prev.map((row) => (row.id === saved.id ? saved : row))
        : [saved, ...prev];
      return next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
    setFormState(null);
    showToast(
      options.newMediaFile
        ? `“${saved.title}” se guardó correctamente junto con su archivo en la biblioteca.`
        : `“${saved.title}” se guardó correctamente en tu biblioteca.`
    );
  };

  const handleDuplicateItem = async (item: LibraryItem) => {
    const copy = await libraryRepository.duplicateItem(item.id);
    if (!copy) return;
    setItems((prev) => [copy, ...prev]);
    setSelectedItemId(copy.id);
    showToast(`Se creó una copia editable: “${copy.title}”.`);
  };

  const handleToggleFavorite = async (item: LibraryItem) => {
    const updated = await libraryRepository.toggleFavorite(item.id);
    if (!updated) return;
    setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    showToast(
      updated.favorite
        ? `“${updated.title}” se agregó a favoritos.`
        : `“${updated.title}” se quitó de favoritos.`
    );
  };

  const handleDeleteItem = async (item: LibraryItem) => {
    await libraryRepository.deleteItem(item.id);
    setItems((prev) => prev.filter((row) => row.id !== item.id));
    if (selectedItemId === item.id) {
      setSelectedItemId(null);
    }
    showToast(`Se eliminó “${item.title}” de Mi Biblioteca.`);
  };

  const handleUseInTarget = async (item: LibraryItem, target: HandoffTarget) => {
    const copy = await libraryRepository.createHandoffCopy(item, target);
    setHandoffs((prev) => [copy, ...prev]);
    showToast(
      `Se preparó una copia editable para ${HANDOFF_TARGET_LABELS[target].label}. La ficha original no fue modificada.`
    );
  };

  const handleDeleteHandoff = async (id: string) => {
    await libraryRepository.deleteHandoff(id);
    setHandoffs((prev) => prev.filter((row) => row.id !== id));
    showToast('Se quitó la copia de la cola de integración.');
  };

  const handleSaveCategory = async (input: { id?: string; name: string }) => {
    const existing = input.id ? categories.find((c) => c.id === input.id) : null;
    const saved = await libraryRepository.saveCategory({
      id: existing?.id ?? '',
      name: input.name,
      isDefault: existing?.isDefault ?? false,
    });
    setCategories((prev) => {
      const next = existing
        ? prev.map((c) => (c.id === saved.id ? saved : c))
        : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    });
  };

  const handleDeleteCategory = async (categoryId: string) => {
    await libraryRepository.deleteCategory(categoryId);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    setItems((prev) =>
      prev.map((item) =>
        item.categoryIds.includes(categoryId)
          ? { ...item, categoryIds: item.categoryIds.filter((id) => id !== categoryId) }
          : item
      )
    );
    if (filters.categoryId === categoryId) {
      setFilters((prev) => ({ ...prev, categoryId: '' }));
    }
  };

  const handleSaveExtractedItems = async (
    entries: Array<{ item: LibraryItem; videoFile?: File | null }>
  ) => {
    const savedList: LibraryItem[] = [];
    for (const entry of entries) {
      const saved = await libraryRepository.saveItem(entry.item, {
        newMediaFile: entry.videoFile ?? null,
      });
      savedList.push(saved);
    }
    setItems((prev) =>
      [...savedList, ...prev].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    );
  };

  const handleCreateAdaptation = async (item: LibraryItem) => {
    const copy = await libraryRepository.duplicateItem(item.id);
    if (!copy) return;
    const adapted = await libraryRepository.saveItem({
      ...copy,
      title: `${item.title} (adaptado)`,
      authorship: 'adaptado',
      responsibleCoach: profile.fullName.trim(),
      originLibraryId: item.id,
      status: 'analizado',
    });
    setItems((prev) => [adapted, ...prev]);
    setSelectedItemId(adapted.id);
    showToast(
      `Se creó una adaptación personal vinculada a la fuente original: “${adapted.title}”.`
    );
  };

  if (showVideoAnalyzer) {
    return (
      <VideoAnalysisView
        profile={profile}
        categories={categories}
        onBack={() => setShowVideoAnalyzer(false)}
        onSaveExtractedItems={handleSaveExtractedItems}
      />
    );
  }

  if (selectedItem) {
    return (
      <>
        {feedback && (
          <div
            role="status"
            className={`mb-5 rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-[#E9F2EC] border-[#C4D9CC] text-[#14532D]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
            }`}
          >
            <span className="flex items-center gap-2">
              {feedback.type === 'success' && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
              {feedback.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Cerrar aviso"
              className="p-1 rounded hover:bg-black/5 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <LibraryItemDetailView
          item={selectedItem}
          categories={categories}
          allItems={items}
          onBack={() => setSelectedItemId(null)}
          onOpenItem={(id) => setSelectedItemId(id)}
          onEdit={(item) => setFormState({ item, isEditing: true })}
          onDuplicate={handleDuplicateItem}
          onCreateAdaptation={handleCreateAdaptation}
          onToggleFavorite={handleToggleFavorite}
          onDelete={handleDeleteItem}
          onUseInTarget={handleUseInTarget}
        />

        {formState && (
          <LibraryItemFormModal
            initialItem={formState.item}
            categories={categories}
            isEditing={formState.isEditing}
            coachName={profile.fullName}
            onSave={handleSaveItem}
            onClose={() => setFormState(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Ruta de navegación */}
      <nav aria-label="Ruta de navegación" className="flex items-center gap-2 text-xs text-[#66756F]">
        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="hover:text-[#14532D] transition-colors whitespace-nowrap"
        >
          Inicio
        </button>
        <span aria-hidden="true">/</span>
        <span className="text-[#131B18] font-medium">Mi Biblioteca</span>
      </nav>

      {/* Encabezado del módulo */}
      <header className="space-y-5 pb-6 border-b border-[#E0E5E2]">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#131B18] tracking-tight">
              Mi Biblioteca
            </h1>
            <p className="mt-1.5 text-sm sm:text-base text-[#43504B] leading-relaxed">
              Guardá y organizá ejercicios, enlaces externos, imágenes y videos propios para preparar entrenamientos en cualquier temporada.
            </p>
          </div>

          <p className="text-xs text-[#66756F] tabular-nums shrink-0">
            {items.length === 0
              ? 'Sin recursos guardados todavía'
              : items.length === 1
                ? '1 recurso guardado'
                : `${items.length} recursos guardados`}
          </p>
        </div>

        {/* Acciones principales */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openCreateForm('ejercicio')}
            className="min-h-[44px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F4023] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Agregar ejercicio</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVideoAnalyzer(true)}
            className="min-h-[44px] px-4 rounded-lg bg-[#0E1713] hover:bg-[#1E2E26] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Video className="w-4 h-4 text-[#C5DDD0]" aria-hidden="true" />
            <span>Analizar video con IA</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateForm('enlace')}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Link2 className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
            <span>Guardar enlace</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateForm('imagen')}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <ImageIcon className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
            <span>Subir imagen</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateForm('video')}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Film className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
            <span>Subir video</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCategoryManager(true)}
            className="min-h-[44px] px-4 rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#EFF2F0] text-[#43504B] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors lg:ml-auto"
          >
            <Tags className="w-4 h-4" aria-hidden="true" />
            <span>Categorías ({categories.length})</span>
          </button>
        </div>
      </header>

      {/* Aviso de guardado / error */}
      {(feedback || storageError) && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
            storageError || feedback?.type === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#E9F2EC] border-[#C4D9CC] text-[#14532D]'
          }`}
        >
          <span className="flex items-center gap-2">
            {!storageError && feedback?.type === 'success' && (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            {storageError ?? feedback?.text}
          </span>
          {!storageError && (
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Cerrar aviso"
              className="p-1 rounded hover:bg-black/5 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Buscador y barra de filtros */}
      <section className="space-y-3" aria-label="Búsqueda y filtros">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-[#66756F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Buscar por nombre, descripción, objetivo o etiqueta..."
              aria-label="Buscar ejercicios"
              className="w-full min-h-[44px] pl-10 pr-4 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, onlyFavorites: !prev.onlyFavorites }))
              }
              aria-pressed={filters.onlyFavorites}
              className={`min-h-[44px] px-4 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                filters.onlyFavorites
                  ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                  : 'bg-white border-[#CBD3CE] text-[#43504B] hover:bg-[#EFF2F0]'
              }`}
            >
              <Star
                className={`w-4 h-4 ${
                  filters.onlyFavorites ? 'fill-[#D97706] text-[#D97706]' : ''
                }`}
                aria-hidden="true"
              />
              <span>Favoritos</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`min-h-[44px] px-4 rounded-lg border text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
                showFilters || activeFilterCount > 0
                  ? 'bg-[#E9F2EC] border-[#14532D]/40 text-[#14532D]'
                  : 'bg-white border-[#CBD3CE] text-[#43504B] hover:bg-[#EFF2F0]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span className="tabular-nums">
                Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="bg-white border border-[#E0E5E2] rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label htmlFor="flt-category" className="block text-xs font-medium text-[#43504B] mb-1">
                  Categoría
                </label>
                <select
                  id="flt-category"
                  value={filters.categoryId}
                  onChange={(e) => setFilters((p) => ({ ...p, categoryId: e.target.value }))}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                >
                  <option value="">Todas</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="flt-status" className="block text-xs font-medium text-[#43504B] mb-1">
                  Estado de utilización
                </label>
                <select
                  id="flt-status"
                  value={filters.status}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, status: e.target.value as '' | ResourceStatus }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                >
                  <option value="">Todos</option>
                  {(['pendiente', 'analizado', 'utilizado'] as ResourceStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {RESOURCE_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="flt-objective" className="block text-xs font-medium text-[#43504B] mb-1">
                  Objetivo
                </label>
                <input
                  id="flt-objective"
                  type="text"
                  value={filters.objective}
                  onChange={(e) => setFilters((p) => ({ ...p, objective: e.target.value }))}
                  placeholder="Filtrar por objetivo"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                />
              </div>

              <div>
                <label htmlFor="flt-players" className="block text-xs font-medium text-[#43504B] mb-1">
                  Cantidad de jugadores
                </label>
                <input
                  id="flt-players"
                  type="text"
                  value={filters.players}
                  onChange={(e) => setFilters((p) => ({ ...p, players: e.target.value }))}
                  placeholder="Ej.: 8, 4 vs 4"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                />
              </div>

              <div>
                <label htmlFor="flt-materials" className="block text-xs font-medium text-[#43504B] mb-1">
                  Materiales
                </label>
                <input
                  id="flt-materials"
                  type="text"
                  value={filters.materials}
                  onChange={(e) => setFilters((p) => ({ ...p, materials: e.target.value }))}
                  placeholder="Conos, petos..."
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                />
              </div>

              <div>
                <label htmlFor="flt-duration" className="block text-xs font-medium text-[#43504B] mb-1">
                  Duración
                </label>
                <input
                  id="flt-duration"
                  type="text"
                  value={filters.duration}
                  onChange={(e) => setFilters((p) => ({ ...p, duration: e.target.value }))}
                  placeholder="Ej.: 15 min"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                />
              </div>

              <div>
                <label htmlFor="flt-age" className="block text-xs font-medium text-[#43504B] mb-1">
                  Edad o nivel
                </label>
                <input
                  id="flt-age"
                  type="text"
                  value={filters.ageOrCategory}
                  onChange={(e) => setFilters((p) => ({ ...p, ageOrCategory: e.target.value }))}
                  placeholder="Categoría o edad"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18]"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => setFilters(EMPTY_LIBRARY_FILTERS)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#43504B]"
                >
                  Limpiar filtros
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Grilla de resultados */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-[#E0E5E2] rounded-xl h-72 animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <section className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="max-w-md mx-auto space-y-2">
            <h2 className="font-display font-bold text-xl text-[#131B18]">
              Tu biblioteca está lista para empezar
            </h2>
            <p className="text-sm text-[#43504B] leading-relaxed">
              No se cargaron ejercicios de ejemplo inventados. Creá tu primera ficha manual, guardá un enlace de YouTube, Instagram, TikTok o web, o subí una imagen o video propio.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => openCreateForm('ejercicio')}
              className="min-h-[44px] px-5 rounded-lg bg-[#14532D] hover:bg-[#0F4023] text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Crear primer ejercicio</span>
            </button>
            <button
              type="button"
              onClick={() => setShowVideoAnalyzer(true)}
              className="min-h-[44px] px-5 rounded-lg bg-[#0E1713] hover:bg-[#1E2E26] text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Video className="w-4 h-4 text-[#C5DDD0]" aria-hidden="true" />
              <span>Analizar video con IA</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateForm('enlace')}
              className="min-h-[44px] px-5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center gap-2"
            >
              <Link2 className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
              <span>Guardar primer enlace</span>
            </button>
          </div>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="bg-white border border-[#E0E5E2] rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[#131B18]">
            No hay recursos que coincidan con tu búsqueda o filtros.
          </p>
          <button
            type="button"
            onClick={() => setFilters(EMPTY_LIBRARY_FILTERS)}
            className="min-h-[42px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18]"
          >
            Mostrar todos los recursos ({items.length})
          </button>
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#66756F]">
            <p className="tabular-nums">
              Mostrando {filteredItems.length} de {items.length}{' '}
              {items.length === 1 ? 'recurso' : 'recursos'}
            </p>
            {(filters.search || activeFilterCount > 0) && (
              <button
                type="button"
                onClick={() => setFilters(EMPTY_LIBRARY_FILTERS)}
                className="font-medium text-[#14532D] hover:underline"
              >
                Limpiar búsqueda y filtros
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {filteredItems.map((item) => (
              <LibraryCard
                key={item.id}
                item={item}
                categories={categories}
                onOpen={(target) => setSelectedItemId(target.id)}
                onToggleFavorite={handleToggleFavorite}
              />
            ))}
          </div>
        </section>
      )}

      {/* Copias preparadas para integración con otros módulos */}
      {handoffs.length > 0 && (
        <section className="bg-white border border-[#E0E5E2] rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#131B18]">
              Copias preparadas para otros módulos
            </h2>
            <p className="text-xs text-[#66756F] mt-1">
              Cada elemento es una copia editable independiente. Tu ficha original en Mi Biblioteca permanece intacta.
            </p>
          </div>
          <div className="divide-y divide-[#EFF2F0] border-t border-[#EFF2F0]">
            {handoffs.map((copy) => (
              <div
                key={copy.id}
                className="py-3 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#131B18] truncate">
                    {copy.snapshot.title}
                  </p>
                  <p className="text-xs text-[#66756F]">
                    Destino: {HANDOFF_TARGET_LABELS[copy.target].label}
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">{formatShortDate(copy.createdAt)}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteHandoff(copy.id)}
                  aria-label={`Quitar copia de ${copy.snapshot.title}`}
                  className="min-w-[40px] min-h-[40px] rounded-lg text-[#66756F] hover:text-[#991B1B] hover:bg-[#FEF2F2] flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="text-xs text-[#66756F] leading-relaxed">
        Los ejercicios y archivos subidos se almacenan localmente mediante IndexedDB en este navegador (sin guardar videos pesados en localStorage). La estructura del repositorio quedó lista para migrar a almacenamiento en la nube en futuras etapas.
      </p>

      {formState && (
        <LibraryItemFormModal
          initialItem={formState.item}
          categories={categories}
          isEditing={formState.isEditing}
          coachName={profile.fullName}
          onSave={handleSaveItem}
          onClose={() => setFormState(null)}
        />
      )}

      {showCategoryManager && (
        <CategoryManagerModal
          categories={categories}
          usageCounts={categoryUsageCounts}
          onSaveCategory={handleSaveCategory}
          onDeleteCategory={handleDeleteCategory}
          onClose={() => setShowCategoryManager(false)}
        />
      )}
    </div>
  );
}
