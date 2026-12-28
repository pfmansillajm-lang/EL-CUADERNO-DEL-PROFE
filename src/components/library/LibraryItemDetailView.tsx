import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Pencil,
  Play,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { formatFileSize, formatShortDate, parseExternalUrl } from '../../services/mediaUrlHelper';
import { AUTHORSHIP_LABELS } from '../../services/profileRepository';
import { parseTimestampToSeconds } from '../../services/videoAnalysisClient';
import {
  HANDOFF_TARGET_LABELS,
  HandoffTarget,
  LibraryCategory,
  LibraryItem,
  RESOURCE_KIND_LABELS,
  RESOURCE_STATUS_LABELS,
} from '../../types/library';
import { useStoredMediaUrl } from './useStoredMediaUrl';

interface LibraryItemDetailViewProps {
  item: LibraryItem;
  categories: LibraryCategory[];
  allItems: LibraryItem[];
  onBack: () => void;
  onOpenItem: (id: string) => void;
  onEdit: (item: LibraryItem) => void;
  onDuplicate: (item: LibraryItem) => Promise<void>;
  onCreateAdaptation: (item: LibraryItem) => Promise<void>;
  onToggleFavorite: (item: LibraryItem) => Promise<void>;
  onDelete: (item: LibraryItem) => Promise<void>;
  onUseInTarget: (item: LibraryItem, target: HandoffTarget) => Promise<void>;
}

const CONFIDENCE_LABELS: Record<'alta' | 'media' | 'baja', string> = {
  alta: 'Confianza alta',
  media: 'Confianza media',
  baja: 'Confianza baja',
};

export function LibraryItemDetailView({
  item,
  categories,
  allItems,
  onBack,
  onOpenItem,
  onEdit,
  onDuplicate,
  onCreateAdaptation,
  onToggleFavorite,
  onDelete,
  onUseInTarget,
}: LibraryItemDetailViewProps) {
  const [showUseChooser, setShowUseChooser] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loadYouTubeEmbed, setLoadYouTubeEmbed] = useState(false);
  const [busy, setBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopAtSecRef = useRef<number | null>(null);

  const storedMediaUrl = useStoredMediaUrl(item.media);
  const parsedUrl = parseExternalUrl(item.sourceUrl);

  const startSec = item.startTime ? parseTimestampToSeconds(item.startTime) : null;
  const endSec = item.endTime ? parseTimestampToSeconds(item.endTime) : null;
  const hasFragment = Boolean(item.startTime || item.endTime);

  const originItem = item.originLibraryId
    ? allItems.find((row) => row.id === item.originLibraryId) ?? null
    : null;
  const linkedAdaptations = allItems.filter((row) => row.originLibraryId === item.id);

  const assignedCategories = categories
    .filter((c) => item.categoryIds.includes(c.id))
    .map((c) => c.name);

  const detailFields = [
    { label: 'Deporte', value: item.sport },
    { label: 'Cantidad de jugadores', value: item.players },
    { label: 'Edad o categoría', value: item.ageOrCategory },
    { label: 'Duración estimada', value: item.duration },
    { label: 'Intensidad', value: item.intensity },
    { label: 'Espacio requerido', value: item.space },
    { label: 'Materiales necesarios', value: item.materials },
    { label: 'Series', value: item.series ?? '' },
    { label: 'Repeticiones', value: item.repetitions ?? '' },
    { label: 'Tiempo de trabajo', value: item.workTime ?? '' },
    { label: 'Pausas', value: item.restTime ?? '' },
    { label: 'Autor o fuente original', value: item.authorOrSource },
    { label: 'Plataforma', value: item.platform ?? '' },
    { label: 'Responsable de la ficha', value: item.responsibleCoach ?? '' },
  ].filter((field) => field.value && field.value.trim());

  const handlePlayFragment = () => {
    if (videoRef.current && storedMediaUrl) {
      videoRef.current.currentTime = startSec ?? 0;
      stopAtSecRef.current =
        endSec !== null && endSec > (startSec ?? 0) ? endSec : null;
      videoRef.current.play().catch(() => {});
    } else if (parsedUrl?.embedUrl) {
      setLoadYouTubeEmbed(true);
    }
  };

  const handleUse = async (target: HandoffTarget) => {
    setBusy(true);
    try {
      await onUseInTarget(item, target);
      setShowUseChooser(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3.5 -ml-2 rounded-lg text-sm font-medium text-[#43504B] hover:text-[#131B18] hover:bg-[#EFF2F0] inline-flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Volver a Mi Biblioteca</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleFavorite(item)}
            aria-pressed={item.favorite}
            className={`min-h-[44px] px-3.5 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              item.favorite
                ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                : 'bg-white border-[#CBD3CE] text-[#43504B] hover:bg-[#EFF2F0]'
            }`}
          >
            <Star
              className={`w-4 h-4 ${item.favorite ? 'fill-[#D97706] text-[#D97706]' : ''}`}
              aria-hidden="true"
            />
            <span>{item.favorite ? 'Favorito' : 'Marcar favorito'}</span>
          </button>

          <button
            type="button"
            onClick={() => onEdit(item)}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            <span>Editar</span>
          </button>

          <button
            type="button"
            onClick={() => onDuplicate(item)}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
            <span>Duplicar</span>
          </button>

          {item.authorship === 'externo' && (
            <button
              type="button"
              onClick={() => onCreateAdaptation(item)}
              className="min-h-[44px] px-4 rounded-lg border border-[#14532D]/40 bg-[#E9F2EC] hover:bg-[#DCEBE1] text-sm font-medium text-[#14532D] whitespace-nowrap"
            >
              Crear adaptación personal
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowUseChooser((v) => !v)}
            className="min-h-[44px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F4023] text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>Utilizar ejercicio</span>
          </button>
        </div>
      </div>

      {/* Selector de destino (crea copia editable sin tocar la ficha original) */}
      {showUseChooser && (
        <section className="bg-white border border-[#14532D]/40 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-base text-[#131B18]">
                Preparar copia editable para otro módulo
              </h2>
              <p className="text-xs text-[#66756F] mt-1">
                Se genera una copia independiente para ese destino. La ficha original en Mi Biblioteca no se modifica.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowUseChooser(false)}
              className="text-xs font-medium text-[#66756F] hover:text-[#131B18]"
            >
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(['planificador', 'pizarra', 'preparacion-fisica', 'documento'] as HandoffTarget[]).map(
              (target) => (
                <button
                  key={target}
                  type="button"
                  disabled={busy}
                  onClick={() => handleUse(target)}
                  className="text-left p-4 rounded-lg border border-[#E0E5E2] hover:border-[#14532D] hover:bg-[#E9F2EC]/50 transition-colors disabled:opacity-60"
                >
                  <p className="text-sm font-semibold text-[#131B18]">
                    {HANDOFF_TARGET_LABELS[target].label}
                  </p>
                  <p className="mt-1 text-xs text-[#66756F] leading-relaxed">
                    {HANDOFF_TARGET_LABELS[target].description}
                  </p>
                </button>
              )
            )}
          </div>
        </section>
      )}

      {/* Encabezado de la ficha */}
      <article className="bg-white border border-[#E0E5E2] rounded-2xl overflow-hidden">
        <div className="p-6 sm:p-8 border-b border-[#EFF2F0] space-y-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#66756F]">
            <span className="font-medium text-[#14532D]">
              {RESOURCE_KIND_LABELS[item.resourceKind]}
            </span>
            <span aria-hidden="true">·</span>
            <span>{AUTHORSHIP_LABELS[item.authorship].label}</span>
            <span aria-hidden="true">·</span>
            <span>{RESOURCE_STATUS_LABELS[item.status]}</span>
            {item.analysisOrigin === 'ia-video' && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Asistido por IA
                  {item.analysisConfidence ? ` (${CONFIDENCE_LABELS[item.analysisConfidence]})` : ''}
                </span>
              </>
            )}
            {hasFragment && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Fragmento {item.startTime || '00:00'} – {item.endTime || 'fin'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Incorporado el {formatShortDate(item.createdAt)}</span>
          </div>

          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#131B18] text-balance">
            {item.title}
          </h1>

          {item.objective && (
            <p className="text-sm sm:text-base text-[#43504B] leading-relaxed max-w-3xl">
              <strong className="font-semibold text-[#131B18]">Objetivo principal:</strong>{' '}
              {item.objective}
            </p>
          )}
          {item.secondaryObjectives && (
            <p className="text-sm text-[#43504B] leading-relaxed max-w-3xl">
              <strong className="font-semibold text-[#131B18]">Objetivos secundarios:</strong>{' '}
              {item.secondaryObjectives}
            </p>
          )}

          {originItem && (
            <p className="text-xs text-[#43504B] pt-1">
              Adaptado a partir de:{' '}
              <button
                type="button"
                onClick={() => onOpenItem(originItem.id)}
                className="font-semibold text-[#14532D] hover:underline"
              >
                {originItem.title}
              </button>
            </p>
          )}
        </div>

        {/* Media local (imagen o video en IndexedDB) */}
        {item.media && storedMediaUrl && (
          <div className="bg-[#0E1713] border-b border-[#E0E5E2]">
            {item.media.kind === 'image' ? (
              <img
                src={storedMediaUrl}
                alt={item.title}
                className="w-full max-h-[480px] object-contain bg-[#F6F7F6]"
              />
            ) : (
              <video
                ref={videoRef}
                src={storedMediaUrl}
                controls
                preload="metadata"
                onTimeUpdate={(e) => {
                  const stopAt = stopAtSecRef.current;
                  if (stopAt !== null && e.currentTarget.currentTime >= stopAt) {
                    e.currentTarget.pause();
                    stopAtSecRef.current = null;
                  }
                }}
                className="w-full max-h-[480px] bg-black"
              />
            )}
            <div className="px-6 py-2.5 bg-[#F6F7F6] border-t border-[#E0E5E2] flex flex-wrap items-center justify-between gap-3 text-xs text-[#43504B]">
              <span className="inline-flex items-center gap-1.5 truncate">
                {item.media.kind === 'video' ? (
                  <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                {item.media.name}
              </span>
              <div className="flex items-center gap-3 shrink-0">
                {item.media.kind === 'video' && hasFragment && (
                  <button
                    type="button"
                    onClick={handlePlayFragment}
                    className="font-semibold text-[#14532D] hover:underline inline-flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Reproducir fragmento ({item.startTime || '00:00'}–{item.endTime || 'fin'})
                    </span>
                  </button>
                )}
                <span className="tabular-nums">{formatFileSize(item.media.sizeBytes)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Enlace externo / YouTube */}
        {parsedUrl && (
          <div className="p-6 sm:px-8 bg-[#F6F7F6] border-b border-[#E0E5E2] space-y-4">
            {parsedUrl.embedUrl && loadYouTubeEmbed ? (
              <div className="aspect-video w-full rounded-xl overflow-hidden bg-black border border-[#CBD3CE]">
                <iframe
                  src={`${parsedUrl.embedUrl}${startSec !== null ? `&start=${startSec}` : ''}${
                    endSec !== null && endSec > (startSec ?? 0) ? `&end=${endSec}` : ''
                  }`}
                  title={item.title}
                  className="w-full h-full"
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : parsedUrl.thumbnailUrl ? (
              <div className="relative rounded-xl overflow-hidden bg-[#0E1713] border border-[#CBD3CE] max-w-2xl">
                <img
                  src={parsedUrl.thumbnailUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-video object-cover opacity-85"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex items-end justify-between gap-3 p-4">
                  <p className="text-xs text-white font-medium">
                    Vista previa de YouTube
                    {hasFragment ? ` · ${item.startTime || '00:00'}–${item.endTime || 'fin'}` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => setLoadYouTubeEmbed(true)}
                    className="min-h-[40px] px-4 rounded-lg bg-white text-[#131B18] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{hasFragment ? 'Reproducir fragmento' : 'Reproducir aquí'}</span>
                  </button>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#66756F]">
                  Recurso original · {parsedUrl.platform}
                </p>
                <p className="text-sm text-[#131B18] truncate max-w-xl">
                  {parsedUrl.normalizedUrl}
                </p>
              </div>
              <a
                href={parsedUrl.normalizedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#14532D] inline-flex items-center gap-2 whitespace-nowrap"
              >
                <span>Abrir en {parsedUrl.platform}</span>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}

        {/* Cuerpo de la ficha */}
        <div className="p-6 sm:p-8 space-y-6">
          {detailFields.length > 0 && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 pb-6 border-b border-[#EFF2F0]">
              {detailFields.map((field) => (
                <div key={field.label}>
                  <dt className="text-xs text-[#66756F]">{field.label}</dt>
                  <dd className="mt-1 text-sm font-medium text-[#131B18]">{field.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {item.description && (
            <section className="space-y-1.5">
              <h2 className="font-display font-semibold text-base text-[#131B18]">
                Descripción de la actividad
              </h2>
              <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                {item.description}
              </p>
            </section>
          )}

          {item.organization && (
            <section className="space-y-1.5">
              <h2 className="font-display font-semibold text-base text-[#131B18]">
                Organización y desarrollo
              </h2>
              <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                {item.organization}
              </p>
            </section>
          )}

          {item.cues && (
            <section className="space-y-1.5">
              <h2 className="font-display font-semibold text-base text-[#131B18]">
                Consignas
              </h2>
              <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                {item.cues}
              </p>
            </section>
          )}

          {(item.variants || item.progressions || item.adaptations) && (
            <section className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-[#EFF2F0]">
              {item.variants && (
                <div>
                  <h2 className="font-display font-semibold text-sm text-[#131B18] mb-1">
                    Variantes
                  </h2>
                  <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                    {item.variants}
                  </p>
                </div>
              )}
              {item.progressions && (
                <div>
                  <h2 className="font-display font-semibold text-sm text-[#131B18] mb-1">
                    Progresiones
                  </h2>
                  <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                    {item.progressions}
                  </p>
                </div>
              )}
              {item.adaptations && (
                <div>
                  <h2 className="font-display font-semibold text-sm text-[#131B18] mb-1">
                    Adaptaciones posibles
                  </h2>
                  <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                    {item.adaptations}
                  </p>
                </div>
              )}
            </section>
          )}

          {(item.observedFacts || item.aiInterpretations) && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F6F7F6] border border-[#E0E5E2]">
              <div>
                <h2 className="text-xs font-semibold text-[#14532D] mb-1">
                  Observado o escuchado en el video
                </h2>
                <p className="text-xs text-[#43504B] leading-relaxed whitespace-pre-line">
                  {item.observedFacts || 'Sin observaciones registradas.'}
                </p>
              </div>
              <div>
                <h2 className="text-xs font-semibold text-[#43504B] mb-1">
                  Interpretación o sugerencia de la IA
                </h2>
                <p className="text-xs text-[#43504B] leading-relaxed whitespace-pre-line">
                  {item.aiInterpretations || 'Sin inferencias registradas.'}
                </p>
              </div>
            </section>
          )}

          {item.notes && (
            <section className="space-y-1.5 pt-4 border-t border-[#EFF2F0]">
              <h2 className="font-display font-semibold text-base text-[#131B18]">
                Observaciones personales
              </h2>
              <p className="text-sm text-[#43504B] leading-relaxed whitespace-pre-line">
                {item.notes}
              </p>
            </section>
          )}

          {linkedAdaptations.length > 0 && (
            <section className="space-y-2 pt-4 border-t border-[#EFF2F0]">
              <h2 className="text-xs font-semibold text-[#131B18]">
                Adaptaciones personales vinculadas
              </h2>
              <div className="flex flex-wrap gap-3">
                {linkedAdaptations.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => onOpenItem(child.id)}
                    className="text-xs font-medium text-[#14532D] hover:underline"
                  >
                    {child.title}
                  </button>
                ))}
              </div>
            </section>
          )}

          {(assignedCategories.length > 0 || item.tags.length > 0) && (
            <section className="pt-4 border-t border-[#EFF2F0] space-y-2 text-xs text-[#43504B]">
              {assignedCategories.length > 0 && (
                <p>
                  <span className="font-medium text-[#131B18]">Categorías: </span>
                  {assignedCategories.join(' · ')}
                </p>
              )}
              {item.tags.length > 0 && (
                <p>
                  <span className="font-medium text-[#131B18]">Etiquetas: </span>
                  {item.tags.join(' · ')}
                </p>
              )}
            </section>
          )}

          <div className="pt-5 border-t border-[#EFF2F0] flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-[#66756F]">
              Actualizado el {formatShortDate(item.updatedAt)} ·{' '}
              {AUTHORSHIP_LABELS[item.authorship].exportTag}
            </p>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[40px] px-3.5 rounded-lg text-xs font-medium text-[#66756F] hover:text-[#991B1B] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Eliminar recurso</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#991B1B]">¿Eliminar esta ficha?</span>
                <button
                  type="button"
                  onClick={() => onDelete(item)}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#991B1B] text-white text-xs font-medium"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[38px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-xs font-medium text-[#43504B]"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
