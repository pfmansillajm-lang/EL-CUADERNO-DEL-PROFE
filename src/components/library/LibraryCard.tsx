import { ExternalLink, Film, Image as ImageIcon, Link2, Star } from 'lucide-react';
import { parseExternalUrl } from '../../services/mediaUrlHelper';
import { AUTHORSHIP_LABELS } from '../../services/profileRepository';
import {
  LibraryCategory,
  LibraryItem,
  RESOURCE_KIND_LABELS,
  RESOURCE_STATUS_LABELS,
} from '../../types/library';
import { useStoredMediaUrl } from './useStoredMediaUrl';

interface LibraryCardProps {
  item: LibraryItem;
  categories: LibraryCategory[];
  onOpen: (item: LibraryItem) => void;
  onToggleFavorite: (item: LibraryItem) => void;
}

export function LibraryCard({
  item,
  categories,
  onOpen,
  onToggleFavorite,
}: LibraryCardProps) {
  const storedMediaUrl = useStoredMediaUrl(item.media);
  const parsedUrl = parseExternalUrl(item.sourceUrl);

  const categoryNames = categories
    .filter((c) => item.categoryIds.includes(c.id))
    .map((c) => c.name);

  const imageThumbUrl =
    item.media?.kind === 'image' && storedMediaUrl
      ? storedMediaUrl
      : parsedUrl?.thumbnailUrl ?? null;

  const isLocalVideo = item.media?.kind === 'video' && Boolean(storedMediaUrl);

  const fragmentLabel =
    item.startTime || item.endTime
      ? `${item.startTime || '00:00'}–${item.endTime || 'fin'}`
      : '';

  const quickMeta = [
    item.players ? `${item.players} jug.` : '',
    item.duration,
    fragmentLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className="group bg-white border border-[#E0E5E2] hover:border-[#14532D]/50 rounded-xl overflow-hidden flex flex-col transition-colors">
      {/* Miniatura visual o vista tipográfica limpia */}
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="text-left block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#14532D]"
      >
        <div className="relative h-36 w-full bg-[#EFF2F0] overflow-hidden border-b border-[#EFF2F0] flex items-center justify-center">
          {imageThumbUrl ? (
            <img
              src={imageThumbUrl}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
            />
          ) : isLocalVideo && storedMediaUrl ? (
            <video
              src={storedMediaUrl}
              muted
              preload="metadata"
              className="w-full h-full object-cover bg-[#0E1713]"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-[#66756F]">
              {item.resourceKind === 'video' ? (
                <Film className="w-7 h-7" aria-hidden="true" />
              ) : item.resourceKind === 'imagen' ? (
                <ImageIcon className="w-7 h-7" aria-hidden="true" />
              ) : item.resourceKind === 'enlace' ? (
                <Link2 className="w-7 h-7" aria-hidden="true" />
              ) : (
                <span className="font-display font-bold text-2xl text-[#14532D]/40 select-none">
                  ECP
                </span>
              )}
              <span className="text-xs">{RESOURCE_KIND_LABELS[item.resourceKind]}</span>
            </div>
          )}
        </div>
      </button>

      {/* Contenido */}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs text-[#66756F] leading-snug min-w-0">
              {AUTHORSHIP_LABELS[item.authorship].label}
              <span aria-hidden="true"> · </span>
              {RESOURCE_STATUS_LABELS[item.status]}
            </p>
            <button
              type="button"
              onClick={() => onToggleFavorite(item)}
              aria-label={
                item.favorite ? `Quitar ${item.title} de favoritos` : `Marcar ${item.title} como favorito`
              }
              aria-pressed={item.favorite}
              className="min-w-[36px] min-h-[36px] -mt-1.5 -mr-1.5 rounded-lg flex items-center justify-center hover:bg-[#EFF2F0] transition-colors shrink-0"
            >
              <Star
                className={`w-4 h-4 ${
                  item.favorite ? 'fill-[#D97706] text-[#D97706]' : 'text-[#66756F]'
                }`}
                aria-hidden="true"
              />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpen(item)}
            className="text-left block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] rounded"
          >
            <h3 className="font-display font-bold text-base text-[#131B18] group-hover:text-[#14532D] transition-colors line-clamp-2">
              {item.title}
            </h3>
            {item.objective && (
              <p className="mt-1 text-sm text-[#43504B] line-clamp-2 leading-snug">
                {item.objective}
              </p>
            )}
          </button>
        </div>

        <div className="pt-3.5 border-t border-[#EFF2F0] space-y-2.5">
          {(categoryNames.length > 0 || quickMeta) && (
            <div className="space-y-1 text-xs text-[#66756F]">
              {categoryNames.length > 0 && (
                <p className="truncate text-[#43504B] font-medium">
                  {categoryNames.join(' · ')}
                </p>
              )}
              {quickMeta && <p className="tabular-nums">{quickMeta}</p>}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="min-h-[36px] text-xs font-semibold text-[#14532D] hover:underline whitespace-nowrap"
            >
              Abrir ficha
            </button>

            {parsedUrl && (
              <a
                href={parsedUrl.normalizedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] text-xs font-medium text-[#43504B] hover:text-[#14532D] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>{parsedUrl.platform}</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
