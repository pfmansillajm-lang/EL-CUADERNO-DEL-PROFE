import {
  AnalysisDetailMode,
  VideoAnalysisErrorResponse,
  VideoAnalysisResult,
} from '../types/videoAnalysis';

export class VideoAnalysisApiError extends Error {
  code?: VideoAnalysisErrorResponse['code'];
  platform?: string;
  sourceUrl?: string;
  canUploadFileInstead?: boolean;

  constructor(payload: VideoAnalysisErrorResponse) {
    super(payload.error || 'Error al procesar el video.');
    this.name = 'VideoAnalysisApiError';
    this.code = payload.code;
    this.platform = payload.platform;
    this.sourceUrl = payload.sourceUrl;
    this.canUploadFileInstead = payload.canUploadFileInstead;
  }
}

export function parseTimestampToSeconds(value: string): number | null {
  const cleaned = value.trim();
  if (!cleaned) return null;
  const parts = cleaned.split(':').map((p) => p.trim());
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.length === 2) {
    return nums[0] * 60 + nums[1];
  }
  if (nums.length === 3) {
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return null;
}

export function formatSecondsToTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeSegmentDurationLabel(start: string, end: string): string {
  const s = parseTimestampToSeconds(start);
  const e = parseTimestampToSeconds(end);
  if (s === null || e === null || e <= s) return '';
  const diff = e - s;
  if (diff < 60) return `${diff} s`;
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
}

async function parseErrorResponse(res: Response): Promise<VideoAnalysisErrorResponse> {
  try {
    const data = (await res.json()) as Partial<VideoAnalysisErrorResponse>;
    return {
      error: data.error || 'No se pudo completar el análisis del video.',
      code: data.code,
      platform: data.platform,
      sourceUrl: data.sourceUrl,
      canUploadFileInstead: data.canUploadFileInstead,
    };
  } catch {
    return {
      error: 'No se pudo comunicar con el servidor de análisis.',
      code: 'UPSTREAM_ERROR',
    };
  }
}

export async function analyzeUploadedVideo(params: {
  file: File;
  sourceUrl?: string;
  detailMode?: AnalysisDetailMode;
  focusStart?: string;
  focusEnd?: string;
  focusNote?: string;
}): Promise<VideoAnalysisResult> {
  const form = new FormData();
  form.append('video', params.file);
  if (params.sourceUrl) form.append('sourceUrl', params.sourceUrl);
  form.append('detailMode', params.detailMode ?? 'standard');
  if (params.focusStart) form.append('focusStart', params.focusStart);
  if (params.focusEnd) form.append('focusEnd', params.focusEnd);
  if (params.focusNote) form.append('focusNote', params.focusNote);

  const res = await fetch('/api/library/analyze-video', {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    throw new VideoAnalysisApiError(await parseErrorResponse(res));
  }
  return (await res.json()) as VideoAnalysisResult;
}

export async function analyzeVideoUrl(params: {
  url: string;
  detailMode?: AnalysisDetailMode;
  focusStart?: string;
  focusEnd?: string;
  focusNote?: string;
}): Promise<VideoAnalysisResult> {
  const res = await fetch('/api/library/analyze-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: params.url,
      detailMode: params.detailMode ?? 'standard',
      focusStart: params.focusStart,
      focusEnd: params.focusEnd,
      focusNote: params.focusNote,
    }),
  });

  if (!res.ok) {
    throw new VideoAnalysisApiError(await parseErrorResponse(res));
  }
  return (await res.json()) as VideoAnalysisResult;
}
