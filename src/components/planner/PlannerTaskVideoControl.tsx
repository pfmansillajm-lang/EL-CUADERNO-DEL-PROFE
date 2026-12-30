import { useState } from 'react';
import { ExternalLink, Film, Play, X } from 'lucide-react';
import { TaskExternalVideoMeta } from './plannerLibraryBridge';

interface PlannerTaskVideoControlProps {
  meta: TaskExternalVideoMeta;
  title: string;
  compact?: boolean;
  defaultOpenEmbed?: boolean;
}

/**
 * Control seguro para reproducir o abrir videos alojados en su plataforma original:
 * - YouTube: reproductor integrado (youtube-nocookie.com/embed) + enlace original.
 * - Facebook, Instagram, TikTok y otras plataformas: enlace directo seguro en su plataforma.
 * Nunca descarga, duplica ni modifica el video original.
 */
export function PlannerTaskVideoControl({
  meta,
  title,
  compact = false,
  defaultOpenEmbed = false,
}: PlannerTaskVideoControlProps) {
  const [embedOpen, setEmbedOpen] = useState(defaultOpenEmbed);
  const isYouTubeEmbed = Boolean(meta.embedUrl);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#43504B] bg-[#F4F6F5] border border-[#E0E5E2] rounded px-1.5 py-0.5">
          <Film className="w-3 h-3 text-[#14532D]" />
          {meta.platform}
        </span>

        {isYouTubeEmbed ? (
          <button
            type="button"
            onClick={() => setEmbedOpen((v) => !v)}
            className={`${
              compact ? 'min-h-[30px] px-2.5 text-[11px]' : 'min-h-[34px] px-3 text-xs'
            } rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white font-medium inline-flex items-center gap-1.5`}
          >
            {embedOpen ? (
              <>
                <X className="w-3.5 h-3.5" />
                Ocultar video
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-white" />
                Reproducir video
              </>
            )}
          </button>
        ) : null}

        <a
          href={meta.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`${
            compact ? 'min-h-[30px] px-2.5 text-[11px]' : 'min-h-[34px] px-3 text-xs'
          } rounded-lg border font-medium inline-flex items-center gap-1.5 ${
            isYouTubeEmbed
              ? 'border-[#E0E5E2] bg-white hover:border-[#14532D] text-[#43504B] hover:text-[#14532D]'
              : 'border-[#C4D9CC] bg-[#E9F2EC] hover:bg-[#DCE9E0] text-[#14532D]'
          }`}
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          Abrir en {meta.platform}
        </a>
      </div>

      {isYouTubeEmbed && embedOpen && meta.embedUrl && (
        <div className="rounded-xl overflow-hidden border border-[#E0E5E2] bg-black aspect-video max-w-2xl">
          <iframe
            src={meta.embedUrl}
            title={`Video de ${title}`}
            className="w-full h-full"
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
    </div>
  );
}
