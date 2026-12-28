import { AUTHORSHIP_LABELS } from './profileRepository';
import { AuthorshipType, CoachProfile, CoverStyle } from '../types/domain';

export const APP_BRAND_NAME = 'EL CUADERNO DEL PROFE';
export const APP_BRAND_SUBTITLE = 'Planificación · Entrenamiento · Conocimiento';

/**
 * Estructura estándar de identidad del entrenador preparada para reutilizarse
 * en futuras exportaciones a PDF, pizarras tácticas, rutinas e imágenes.
 */
export interface ExportIdentityPayload {
  appName: string;
  appSubtitle?: string;
  coachName: string;
  specialty: string;
  club: string;
  season: string;
  category: string;
  licenseNumber: string;
  avatarDataUrl: string | null;
  avatarDisplayMode: 'foto' | 'logo';
  signatureLine: string;
  signatureCaption: string;
  coverTitle: string;
  coverSubtitle: string;
  coverStyle: CoverStyle;
  watermark: {
    enabled: boolean;
    text: string;
    opacity: number;
  };
  authorship: {
    type: AuthorshipType;
    label: string;
    exportTag: string;
    visible: boolean;
    sourceAttribution: string;
  };
  ownerOnlyEditing: boolean;
  allowReadOnlyStaffSharing: boolean;
  generatedAt: string;
}

export interface BuildExportIdentityOptions {
  authorshipOverride?: AuthorshipType;
  sourceAttribution?: string;
}

export function formatClubSeasonLine(
  club: string,
  season: string,
  category?: string
): string {
  return [club, season, category]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

export function buildExportIdentity(
  profile: CoachProfile,
  options: BuildExportIdentityOptions = {}
): ExportIdentityPayload {
  const authorshipType = options.authorshipOverride ?? profile.branding.defaultAuthorship;
  const authorshipMeta = AUTHORSHIP_LABELS[authorshipType];
  const fallbackSubtitle = formatClubSeasonLine(
    profile.activeClub,
    profile.activeSeason,
    profile.categoriesSummary
  );

  return {
    appName: APP_BRAND_NAME,
    appSubtitle: APP_BRAND_SUBTITLE,
    coachName: profile.fullName.trim(),
    specialty: profile.specialty.trim(),
    club: profile.activeClub.trim(),
    season: profile.activeSeason.trim(),
    category: profile.categoriesSummary.trim(),
    licenseNumber: profile.licenseNumber.trim(),
    avatarDataUrl: profile.avatarDataUrl,
    avatarDisplayMode: profile.avatarDisplayMode,
    signatureLine: (profile.branding.signatureLine || profile.fullName).trim(),
    signatureCaption: (profile.branding.signatureCaption || profile.specialty).trim(),
    coverTitle: profile.branding.coverTitle.trim(),
    coverSubtitle: (profile.branding.coverSubtitle || fallbackSubtitle).trim(),
    coverStyle: profile.branding.coverStyle,
    watermark: {
      enabled: profile.branding.watermarkEnabled,
      text: profile.branding.watermarkText.trim(),
      opacity: profile.branding.watermarkOpacity,
    },
    authorship: {
      type: authorshipType,
      label: authorshipMeta.label,
      exportTag: authorshipMeta.exportTag,
      visible: profile.branding.showAuthorshipLabel,
      sourceAttribution: (options.sourceAttribution ?? '').trim(),
    },
    ownerOnlyEditing: profile.ownerOnlyEditing,
    allowReadOnlyStaffSharing: profile.allowReadOnlyStaffSharing,
    generatedAt: new Date().toISOString(),
  };
}
