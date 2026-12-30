import { LibraryItem } from '../../types/library';
import { PlannerSessionTask } from '../../types/planner';
import { createBuilderId } from '../../services/plannerBuilderRepository';
import { parseExternalUrl } from '../../services/mediaUrlHelper';

/** Límites exactos de sanitizeTasks() en plannerBuilderRepository.ts */
const TASK_LIMITS = {
  name: 160,
  objective: 400,
  description: 1200,
  duration: 60,
  setsReps: 80,
  rest: 80,
  players: 80,
  space: 120,
  materials: 240,
  intensity: 80,
  notes: 600,
} as const;

export interface TaskExternalVideoMeta {
  url: string;
  platform: string;
  embedUrl: string | null;
  youtubeId: string | null;
  thumbnailUrl: string | null;
  hostname: string;
}

export function safeExternalUrl(raw?: string | null): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Detecta la plataforma legible a partir del campo platform de Mi Biblioteca o del enlace original.
 */
export function detectVideoPlatformLabel(
  sourceUrl?: string | null,
  explicitPlatform?: string | null
): string {
  const parsed = sourceUrl ? parseExternalUrl(sourceUrl) : null;
  if (parsed && parsed.platform !== 'Web') {
    return parsed.platform;
  }
  const cleanExplicit = String(explicitPlatform ?? '').trim();
  if (cleanExplicit) return cleanExplicit;
  if (parsed?.hostname) {
    if (parsed.hostname.includes('vimeo.com')) return 'Vimeo';
    if (parsed.hostname.includes('drive.google.com')) return 'Google Drive';
    return parsed.hostname;
  }
  return 'Enlace externo';
}

/**
 * Recupera un enlace externo de video/recurso guardado en task.notes
 * para que funcione al reabrir la sesión y en otros dispositivos sin IndexedDB local.
 */
export function extractExternalVideoUrlFromNotes(notes?: string | null): string | null {
  const text = String(notes ?? '');
  if (!text) return null;
  const labeledMatch = text.match(/(?:Video|Enlace):\s*(https?:\/\/\S+)/i);
  if (labeledMatch?.[1]) {
    return safeExternalUrl(labeledMatch[1].replace(/[),.;]+$/, ''));
  }
  const anyMatch = text.match(/(https?:\/\/\S+)/i);
  if (anyMatch?.[1]) {
    return safeExternalUrl(anyMatch[1].replace(/[),.;]+$/, ''));
  }
  return null;
}

export function extractPlatformFromNotes(notes?: string | null): string | null {
  const text = String(notes ?? '');
  if (!text) return null;
  const match = text.match(/^Plataforma:\s*(.+)$/im);
  return match?.[1]?.trim() || null;
}

/**
 * Resuelve la metadata completa del video externo original (sin descargarlo ni reemplazarlo).
 * Prioriza la URL original guardada en task.notes (copia operativa persistida en Firestore)
 * y complementa con la ficha de Mi Biblioteca local si está disponible.
 */
export function resolveTaskExternalVideo(
  notes?: string | null,
  originItem?: Pick<LibraryItem, 'sourceUrl' | 'platform'> | null
): TaskExternalVideoMeta | null {
  const rawUrl =
    extractExternalVideoUrlFromNotes(notes) ?? safeExternalUrl(originItem?.sourceUrl);
  if (!rawUrl) return null;

  const parsed = parseExternalUrl(rawUrl);
  if (!parsed) return null;

  const storedPlatform = extractPlatformFromNotes(notes) ?? originItem?.platform ?? '';
  const platform =
    parsed.platform !== 'Web'
      ? parsed.platform
      : detectVideoPlatformLabel(parsed.normalizedUrl, storedPlatform);

  return {
    url: rawUrl,
    platform,
    embedUrl: parsed.embedUrl,
    youtubeId: parsed.youtubeId,
    thumbnailUrl: parsed.thumbnailUrl,
    hostname: parsed.hostname,
  };
}

export function formatLibrarySetsReps(item: LibraryItem): string {
  const series = String(item.series ?? '').trim();
  const reps = String(item.repetitions ?? '').trim();
  if (series && reps) return `${series} × ${reps}`;
  if (series) return `Series: ${series}`;
  if (reps) return `Reps: ${reps}`;
  return '';
}

export function formatLibraryNotesWithVariants(item: LibraryItem): string {
  const parts: string[] = [];
  const safeUrl = safeExternalUrl(item.sourceUrl);
  const platformLabel = safeUrl
    ? detectVideoPlatformLabel(safeUrl, item.platform)
    : String(item.platform ?? '').trim();

  // Priorizamos plataforma y URL original primero para que nunca se trunquen por el límite de 600 caracteres
  if (platformLabel) {
    parts.push(`Plataforma: ${platformLabel}`);
  }
  if (safeUrl) {
    const isVideoLink =
      item.resourceKind === 'video' ||
      ['YouTube', 'Instagram', 'TikTok', 'Facebook', 'Vimeo'].includes(platformLabel);
    parts.push(`${isVideoLink ? 'Video' : 'Enlace'}: ${safeUrl}`);
  }
  if (item.variants?.trim()) {
    parts.push(`Variantes: ${item.variants.trim()}`);
  }
  if (item.progressions?.trim()) {
    parts.push(`Progresiones: ${item.progressions.trim()}`);
  }
  if (item.adaptations?.trim()) {
    parts.push(`Adaptaciones: ${item.adaptations.trim()}`);
  }
  if (item.notes?.trim()) {
    parts.push(item.notes.trim());
  }
  if (item.media?.kind === 'video') {
    parts.push(`Multimedia local: video (${item.media.name})`);
  } else if (item.media?.kind === 'image') {
    parts.push(`Multimedia local: imagen (${item.media.name})`);
  }
  return parts.join('\n').slice(0, TASK_LIMITS.notes);
}

/**
 * Crea una copia operativa independiente y editable de un ejercicio de Mi Biblioteca.
 * No modifica el registro original en IndexedDB, no descarga ni reemplaza videos externos
 * y conserva originLibraryItemId, platform y sourceUrl.
 */
export function mapLibraryItemToTask(item: LibraryItem, order: number): PlannerSessionTask {
  const objectiveParts = [
    item.objective?.trim() || '',
    item.secondaryObjectives?.trim() ? `Sec.: ${item.secondaryObjectives.trim()}` : '',
  ].filter(Boolean);

  const descriptionParts = [
    item.description?.trim() || '',
    item.organization?.trim() ? `Organización: ${item.organization.trim()}` : '',
    item.cues?.trim() ? `Indicaciones: ${item.cues.trim()}` : '',
  ].filter(Boolean);

  const durationValue = (item.duration?.trim() || item.workTime?.trim() || '').slice(
    0,
    TASK_LIMITS.duration
  );

  return {
    id: createBuilderId('task'),
    name: (item.title?.trim() || 'Ejercicio sin título').slice(0, TASK_LIMITS.name),
    objective: objectiveParts.join(' · ').slice(0, TASK_LIMITS.objective),
    description: descriptionParts.join('\n').slice(0, TASK_LIMITS.description),
    duration: durationValue,
    setsReps: formatLibrarySetsReps(item).slice(0, TASK_LIMITS.setsReps),
    rest: (item.restTime?.trim() || '').slice(0, TASK_LIMITS.rest),
    players: (item.players?.trim() || '').slice(0, TASK_LIMITS.players),
    space: (item.space?.trim() || '').slice(0, TASK_LIMITS.space),
    materials: (item.materials?.trim() || '').slice(0, TASK_LIMITS.materials),
    intensity: (item.intensity?.trim() || '').slice(0, TASK_LIMITS.intensity),
    notes: formatLibraryNotesWithVariants(item),
    originLibraryItemId: item.id,
    order,
  };
}
