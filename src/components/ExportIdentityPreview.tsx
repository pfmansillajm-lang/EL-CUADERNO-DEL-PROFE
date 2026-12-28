import { buildExportIdentity, formatClubSeasonLine } from '../services/exportIdentity';
import { CoachProfile, CoverStyle } from '../types/domain';
import { BrandMark } from './BrandMark';
import { CoachAvatar } from './CoachAvatar';

interface ExportIdentityPreviewProps {
  profile: CoachProfile;
  documentLabel?: string;
}

const COVER_STYLES: Record<
  CoverStyle,
  {
    wrapper: string;
    title: string;
    subtitle: string;
    kicker: string;
    divider: string;
    watermarkColor: string;
  }
> = {
  'campo-verde': {
    wrapper: 'bg-[#14532D] text-white border-[#0F4023]',
    title: 'text-white',
    subtitle: 'text-[#D6E7DC]',
    kicker: 'text-[#B5D3C0]',
    divider: 'border-white/20',
    watermarkColor: '#FFFFFF',
  },
  'editorial-oscuro': {
    wrapper: 'bg-[#0E1713] text-white border-[#0E1713]',
    title: 'text-white',
    subtitle: 'text-[#C8D1CC]',
    kicker: 'text-[#9FB0A7]',
    divider: 'border-white/15',
    watermarkColor: '#FFFFFF',
  },
  'minimal-claro': {
    wrapper: 'preserve-light-surface bg-white text-[#131B18] border-[#CBD3CE]',
    title: 'text-[#131B18]',
    subtitle: 'text-[#43504B]',
    kicker: 'text-[#14532D]',
    divider: 'border-[#E0E5E2]',
    watermarkColor: '#131B18',
  },
};

export function ExportIdentityPreview({
  profile,
  documentLabel = 'Vista previa de portada y firma',
}: ExportIdentityPreviewProps) {
  const identity = buildExportIdentity(profile);
  const theme = COVER_STYLES[identity.coverStyle];
  const headerLine = formatClubSeasonLine(
    identity.appName,
    identity.club,
    identity.category
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-[#43504B]">{documentLabel}</p>
        <p className="text-xs text-[#66756F]">Actualización en vivo</p>
      </div>

      <div
        className={`relative overflow-hidden rounded-xl border p-6 sm:p-7 min-h-[280px] flex flex-col justify-between ${
          identity.coverStyle === 'campo-verde' ? 'preserve-light-surface' : ''
        } ${theme.wrapper}`}
      >
        {identity.watermark.enabled && identity.watermark.text && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden"
            style={{ opacity: identity.watermark.opacity }}
          >
            <span
              className="font-display font-bold text-2xl sm:text-3xl tracking-widest text-center -rotate-12 whitespace-nowrap"
              style={{ color: theme.watermarkColor }}
            >
              {identity.watermark.text}
            </span>
          </div>
        )}

        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <BrandMark
                size="sm"
                variant={identity.coverStyle === 'minimal-claro' ? 'on-light' : 'on-dark'}
              />
              <div className="min-w-0">
                <p className={`text-xs font-medium tracking-wide ${theme.kicker}`}>
                  {headerLine}
                </p>
                {identity.appSubtitle && (
                  <p className={`text-[10.5px] opacity-85 truncate ${theme.subtitle}`}>
                    {identity.appSubtitle}
                  </p>
                )}
              </div>
            </div>
            {identity.coverTitle && (
              <h4
                className={`mt-4 font-display font-bold text-2xl leading-tight text-balance ${theme.title}`}
              >
                {identity.coverTitle}
              </h4>
            )}
            {identity.coverSubtitle && (
              <p className={`mt-2 text-sm leading-relaxed max-w-md ${theme.subtitle}`}>
                {identity.coverSubtitle}
              </p>
            )}
          </div>
          <CoachAvatar profile={profile} size="md" />
        </div>

        <div
          className={`relative z-10 mt-8 pt-4 border-t ${theme.divider} flex flex-wrap items-end justify-between gap-4`}
        >
          <div className="min-w-0">
            <p className={`font-display font-semibold text-sm ${theme.title}`}>
              {identity.signatureLine}
            </p>
            {identity.signatureCaption && (
              <p className={`text-xs mt-0.5 ${theme.subtitle}`}>
                {identity.signatureCaption}
              </p>
            )}
          </div>

          {identity.authorship.visible && (
            <p className={`text-xs font-medium whitespace-nowrap ${theme.kicker}`}>
              {identity.authorship.exportTag}
            </p>
          )}
        </div>
      </div>

      <p className="text-xs text-[#66756F] leading-relaxed">
        Esta vista previa utiliza la misma estructura de identidad preparada para las futuras
        exportaciones en PDF, pizarras tácticas e imágenes.
      </p>
    </div>
  );
}
