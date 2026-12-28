export type ExternalPlatform = 'YouTube' | 'Instagram' | 'TikTok' | 'Facebook' | 'Web';

export interface ParsedExternalUrl {
  valid: boolean;
  normalizedUrl: string;
  platform: ExternalPlatform;
  youtubeId: string | null;
  thumbnailUrl: string | null;
  embedUrl: string | null;
  hostname: string;
}

export function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w-]+(\.[\w-]+)+/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[\w-]{6,15}$/.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = url.searchParams.get('v');
    if (vParam && /^[\w-]{6,15}$/.test(vParam)) return vParam;

    const parts = url.pathname.split('/').filter(Boolean);
    if (
      (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
      parts[1] &&
      /^[\w-]{6,15}$/.test(parts[1])
    ) {
      return parts[1];
    }
  }

  return null;
}

export function parseExternalUrl(raw: string): ParsedExternalUrl | null {
  const normalized = normalizeExternalUrl(raw);
  if (!normalized) return null;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const youtubeId = extractYouTubeId(parsed);

  let platform: ExternalPlatform = 'Web';
  if (youtubeId || host.includes('youtube.com') || host === 'youtu.be') {
    platform = 'YouTube';
  } else if (host.includes('instagram.com')) {
    platform = 'Instagram';
  } else if (host.includes('tiktok.com')) {
    platform = 'TikTok';
  } else if (host.includes('facebook.com') || host === 'fb.watch' || host.includes('fb.com')) {
    platform = 'Facebook';
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    platform,
    youtubeId,
    thumbnailUrl: youtubeId
      ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`
      : null,
    embedUrl: youtubeId
      ? `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`
      : null,
    hostname: host,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
