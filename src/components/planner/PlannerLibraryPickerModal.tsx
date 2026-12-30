import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Library,
  Loader2,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  LibraryCategory,
  LibraryItem,
  LibraryMediaRef,
  RESOURCE_KIND_LABELS,
  ResourceKind,
} from '../../types/library';
import { libraryRepository } from '../../services/libraryRepository';
import { detectVideoPlatformLabel, resolveTaskExternalVideo } from './plannerLibraryBridge';
import { PlannerTaskVideoControl } from './PlannerTaskVideoControl';

interface PlannerLibraryPickerModalProps {
  targetBlockLabel: string;
  onSelect: (item: LibraryItem) => void;
  onClose: () => void;
}

function useSafeLocalMediaUrl(media: LibraryMediaRef | null | undefined): {
  url: string | null;
  missing: boolean;
} {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setMissing(false);

    if (!media?.id) {
      setUrl(null);
      return;
    }

    libraryRepository
      .getMediaBlob(media.id)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setUrl(null);
          setMissing(true);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!active) return;
        setUrl(null);
        setMissing(true);
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [media?.id]);

  return { url, missing };
}

function ExerciseMediaPreview({ item }: { item: LibraryItem }) {
  const { url, missing } = useSafeLocalMediaUrl(item.media);
  const externalVideo = resolveTaskExternalVideo(null, item);

  if (!item.media && !externalVideo) return null;

  return (
    <div className="space-y-2.5">
      {item.media && (
        <div className="rounded-xl border border-[#E0E5E2] bg-[#0F1713] overflow-hidden">
          {url ? (
            item.media.kind === 'video' ? (
              <video
                src={url}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[240px] object-contain bg-black"
              />
            ) : (
              <img
                src={url}
                alt={item.title}
                className="w-full max-h-[240px] object-contain bg-[#F6F7F6]"
              />
            )
          ) : missing ? (
            <div className="px-4 py-5 bg-[#FAF5EB] text-xs text-[#5B3B08]">
              El archivo multimedia local (<strong>{item.media.name}</strong>) no está disponible
              en este dispositivo. Podés igualmente incorporar la ficha con sus datos de texto.
            </div>
          ) : (
            <div className="px-4 py-6 text-xs text-[#66756F] bg-[#F6F7F6] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
              Cargando vista previa multimedia...
            </div>
          )}
        </div>
      )}

      {externalVideo && (
        <div className="rounded-xl border border-[#E0E5E2] bg-[#FAFBFB] p-3">
          <PlannerTaskVideoControl meta={externalVideo} title={item.title || 'Actividad'} />
        </div>
      )}
    </div>
  );
}

export function PlannerLibraryPickerModal({
  targetBlockLabel,
  onSelect,
  onClose,
}: PlannerLibraryPickerModalProps) {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [categories, setCategories] = useState<LibraryCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | ResourceKind>('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');

    Promise.all([libraryRepository.listItems(), libraryRepository.listCategories()])
      .then(([loadedItems, loadedCategories]) => {
        if (!active) return;
        setItems(loadedItems);
        setCategories(loadedCategories);
        if (loadedItems[0]) {
          setSelectedId(loadedItems[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'No se pudo leer Mi Biblioteca local en este dispositivo.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (onlyFavorites && !item.favorite) return false;
      if (kindFilter && item.resourceKind !== kindFilter) return false;
      if (categoryId && !item.categoryIds.includes(categoryId)) return false;
      if (!q) return true;
      const catNames = item.categoryIds.map((id) => categoryNameById.get(id) ?? '').join(' ');
      const haystack = [
        item.title,
        item.objective,
        item.description,
        item.cues ?? '',
        item.materials,
        item.players,
        item.tags.join(' '),
        catNames,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, search, categoryId, kindFilter, onlyFavorites, categoryNameById]);

  const activeItem = useMemo(() => {
    if (!filteredItems.length) return null;
    return filteredItems.find((i) => i.id === selectedId) ?? filteredItems[0];
  }, [filteredItems, selectedId]);

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#0E1713]/60 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lib-picker-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white border border-[#E0E5E2] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3.5 border-b border-[#E0E5E2] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-[#14532D] flex items-center gap-1.5">
              <Library className="w-3.5 h-3.5 shrink-0" />
              Mi Biblioteca → {targetBlockLabel}
            </p>
            <h2
              id="lib-picker-title"
              className="font-display font-bold text-lg text-[#131B18] truncate"
            >
              Agregar ejercicio desde Mi Biblioteca
            </h2>
            <p className="text-[11px] text-[#66756F]">
              Se creará una copia operativa editable dentro del bloque, conservando{' '}
              <code className="font-mono">originLibraryItemId</code> sin modificar tu ficha
              original.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de Mi Biblioteca"
            className="p-2 rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#EFF2F0]"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Filtros */}
        <div className="px-5 py-3 border-b border-[#EFF2F0] bg-[#FAFBFB] flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, objetivo, etiqueta, material..."
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filtrar por categoría"
            className="min-h-[38px] px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
          >
            <option value="">Todas las categorías</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as '' | ResourceKind)}
            aria-label="Filtrar por tipo de recurso"
            className="min-h-[38px] px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white"
          >
            <option value="">Todos los tipos</option>
            {(Object.entries(RESOURCE_KIND_LABELS) as Array<[ResourceKind, string]>).map(
              ([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              )
            )}
          </select>

          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
              onlyFavorites
                ? 'border-[#EADBBF] bg-[#FAF5EB] text-[#7A4F0B]'
                : 'border-[#E0E5E2] bg-white text-[#43504B]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-[#7A4F0B]' : ''}`} />
            Favoritos
          </button>
        </div>

        {/* Cuerpo: lista + vista previa completa */}
        <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {loading ? (
            <div className="md:col-span-12 p-10 flex items-center justify-center gap-2 text-sm text-[#66756F]">
              <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
              Leyendo Mi Biblioteca local...
            </div>
          ) : loadError ? (
            <div className="md:col-span-12 p-8 text-center space-y-2 text-sm text-[#9E2A2B]">
              <p>{loadError}</p>
            </div>
          ) : items.length === 0 ? (
            <div className="md:col-span-12 p-10 text-center space-y-2">
              <p className="font-display font-semibold text-base text-[#131B18]">
                No hay ejercicios guardados en Mi Biblioteca en este dispositivo
              </p>
              <p className="text-xs text-[#66756F] max-w-md mx-auto leading-relaxed">
                Mi Biblioteca se almacena localmente en este navegador (IndexedDB). Si cargaste
                ejercicios en otro dispositivo, todavía no estarán disponibles para seleccionar aquí.
              </p>
            </div>
          ) : (
            <>
              {/* Lista filtrada */}
              <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-[#E0E5E2] overflow-y-auto p-3 space-y-1.5 max-h-[34vh] md:max-h-none">
                {filteredItems.length === 0 ? (
                  <p className="p-4 text-xs text-[#66756F] text-center">
                    Ningún ejercicio coincide con la búsqueda o filtros actuales.
                  </p>
                ) : (
                  filteredItems.map((item) => {
                    const isSelected = activeItem?.id === item.id;
                    const hasExternalVideo = Boolean(item.sourceUrl?.trim());
                    const platformLabel = hasExternalVideo
                      ? detectVideoPlatformLabel(item.sourceUrl, item.platform)
                      : '';
                    const hasVideo =
                      item.media?.kind === 'video' ||
                      item.resourceKind === 'video' ||
                      ['YouTube', 'Instagram', 'TikTok', 'Facebook', 'Vimeo'].includes(
                        platformLabel
                      );
                    const hasImage = item.media?.kind === 'image';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={`w-full text-left rounded-xl border p-3 transition-colors space-y-1 ${
                          isSelected
                            ? 'border-[#14532D] bg-[#E9F2EC]/70'
                            : 'border-[#E0E5E2] bg-white hover:border-[#14532D]/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-[#131B18] leading-snug">
                            {item.title || 'Sin título'}
                          </p>
                          <div className="flex items-center gap-1 shrink-0 text-[#66756F]">
                            {item.favorite && (
                              <Star className="w-3 h-3 fill-[#7A4F0B] text-[#7A4F0B]" />
                            )}
                            {hasVideo && (
                              <Film className="w-3.5 h-3.5 text-[#14532D]" aria-label="Video" />
                            )}
                            {!hasVideo && hasImage && (
                              <ImageIcon
                                className="w-3.5 h-3.5 text-[#14532D]"
                                aria-label="Imagen"
                              />
                            )}
                          </div>
                        </div>
                        {item.objective && (
                          <p className="text-[11px] text-[#43504B] line-clamp-2 leading-snug">
                            {item.objective}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-[#66756F]">
                          {platformLabel && (
                            <span className="text-[#14532D] font-semibold">{platformLabel}</span>
                          )}
                          {item.duration && <span>{item.duration}</span>}
                          {item.players && <span>{item.players}</span>}
                          {item.intensity && <span>{item.intensity}</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Ficha y video del ejercicio seleccionado */}
              <div className="md:col-span-7 overflow-y-auto p-4 sm:p-5 space-y-4">
                {activeItem ? (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#66756F]">
                        <span className="font-medium text-[#14532D]">
                          {RESOURCE_KIND_LABELS[activeItem.resourceKind]}
                        </span>
                        {activeItem.categoryIds.length > 0 && (
                          <span>
                            ·{' '}
                            {activeItem.categoryIds
                              .map((id) => categoryNameById.get(id))
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-bold text-lg text-[#131B18]">
                        {activeItem.title || 'Sin título'}
                      </h3>
                      {activeItem.objective && (
                        <p className="text-xs text-[#131B18] leading-relaxed">
                          <strong>Objetivo:</strong> {activeItem.objective}
                        </p>
                      )}
                      {activeItem.secondaryObjectives && (
                        <p className="text-xs text-[#43504B]">
                          <strong>Objetivos secundarios:</strong> {activeItem.secondaryObjectives}
                        </p>
                      )}
                    </div>

                    <ExerciseMediaPreview item={activeItem} />

                    {/* Parámetros operativos disponibles (sin inventar valores) */}
                    {(activeItem.duration ||
                      activeItem.series ||
                      activeItem.repetitions ||
                      activeItem.workTime ||
                      activeItem.restTime ||
                      activeItem.players ||
                      activeItem.space ||
                      activeItem.intensity ||
                      activeItem.materials) && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs bg-[#F6F7F6] border border-[#E0E5E2] rounded-xl p-3">
                        {activeItem.duration && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Duración</p>
                            <p className="font-mono text-[#131B18]">{activeItem.duration}</p>
                          </div>
                        )}
                        {activeItem.series && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Series</p>
                            <p className="font-mono text-[#131B18]">{activeItem.series}</p>
                          </div>
                        )}
                        {activeItem.repetitions && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Repeticiones</p>
                            <p className="font-mono text-[#131B18]">{activeItem.repetitions}</p>
                          </div>
                        )}
                        {activeItem.workTime && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Tiempo de trabajo</p>
                            <p className="font-mono text-[#131B18]">{activeItem.workTime}</p>
                          </div>
                        )}
                        {activeItem.restTime && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Pausa</p>
                            <p className="font-mono text-[#131B18]">{activeItem.restTime}</p>
                          </div>
                        )}
                        {activeItem.players && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Jugadores</p>
                            <p className="font-mono text-[#131B18]">{activeItem.players}</p>
                          </div>
                        )}
                        {activeItem.space && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Espacio</p>
                            <p className="text-[#131B18]">{activeItem.space}</p>
                          </div>
                        )}
                        {activeItem.intensity && (
                          <div>
                            <p className="text-[10px] text-[#66756F]">Intensidad</p>
                            <p className="text-[#7A4F0B] font-medium">{activeItem.intensity}</p>
                          </div>
                        )}
                        {activeItem.materials && (
                          <div className="col-span-2 sm:col-span-3">
                            <p className="text-[10px] text-[#66756F]">Materiales</p>
                            <p className="text-[#131B18]">{activeItem.materials}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Texto descriptivo */}
                    <div className="space-y-2.5 text-xs text-[#43504B] leading-relaxed">
                      {activeItem.description && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Descripción</p>
                          <p className="whitespace-pre-wrap">{activeItem.description}</p>
                        </div>
                      )}
                      {activeItem.organization && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Organización</p>
                          <p className="whitespace-pre-wrap">{activeItem.organization}</p>
                        </div>
                      )}
                      {activeItem.cues && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Indicaciones</p>
                          <p className="whitespace-pre-wrap">{activeItem.cues}</p>
                        </div>
                      )}
                      {activeItem.variants && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Variantes</p>
                          <p className="whitespace-pre-wrap">{activeItem.variants}</p>
                        </div>
                      )}
                      {activeItem.progressions && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Progresiones</p>
                          <p className="whitespace-pre-wrap">{activeItem.progressions}</p>
                        </div>
                      )}
                      {activeItem.adaptations && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Adaptaciones</p>
                          <p className="whitespace-pre-wrap">{activeItem.adaptations}</p>
                        </div>
                      )}
                      {activeItem.notes && (
                        <div>
                          <p className="font-semibold text-[#131B18] mb-0.5">Notas</p>
                          <p className="whitespace-pre-wrap">{activeItem.notes}</p>
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-[#66756F] border-t border-[#EFF2F0] pt-3">
                      Los textos y enlaces externos se copian en la sesión para consultarse desde
                      otros dispositivos. Los videos o imágenes subidos localmente permanecen en el
                      IndexedDB de este dispositivo.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#66756F]">
                    Seleccioná un ejercicio de la lista para ver su ficha completa.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <footer className="px-5 py-3 border-t border-[#E0E5E2] bg-[#FAFBFB] flex flex-wrap items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] bg-white text-xs sm:text-sm font-medium text-[#43504B]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!activeItem}
            onClick={() => activeItem && onSelect(activeItem)}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            Agregar al bloque
          </button>
        </footer>
      </div>
    </div>
  );
}
