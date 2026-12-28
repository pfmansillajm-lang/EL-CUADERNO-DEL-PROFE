import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatFileSize, parseExternalUrl } from '../../services/mediaUrlHelper';
import {
  analyzeUploadedVideo,
  analyzeVideoUrl,
  computeSegmentDurationLabel,
  formatSecondsToTimestamp,
  parseTimestampToSeconds,
  VideoAnalysisApiError,
} from '../../services/videoAnalysisClient';
import { AuthorshipType, CoachProfile } from '../../types/domain';
import { LibraryCategory, LibraryItem } from '../../types/library';
import {
  AnalyzedActivitySegment,
  VideoAnalysisResult,
} from '../../types/videoAnalysis';

interface VideoAnalysisViewProps {
  profile: CoachProfile;
  categories: LibraryCategory[];
  onBack: () => void;
  onSaveExtractedItems: (
    entries: Array<{ item: LibraryItem; videoFile?: File | null }>
  ) => Promise<void>;
}

interface SegmentDraftExtras {
  categoryIds: string[];
  tags: string[];
  notes: string;
  tagInput: string;
  authorOverride: string;
  saved?: boolean;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

const CONFIDENCE_LABELS: Record<AnalyzedActivitySegment['confidence'], string> = {
  alta: 'Confianza alta',
  media: 'Confianza media',
  baja: 'Confianza baja',
};

function matchSuggestedCategories(
  suggested: string[],
  categories: LibraryCategory[]
): string[] {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const matched = new Set<string>();
  for (const label of suggested) {
    const nLabel = norm(label);
    const found = categories.find((c) => {
      const nCat = norm(c.name);
      return nCat === nLabel || nCat.includes(nLabel) || nLabel.includes(nCat);
    });
    if (found) matched.add(found.id);
  }
  return Array.from(matched);
}

export function VideoAnalysisView({
  profile,
  categories,
  onBack,
  onSaveExtractedItems,
}: VideoAnalysisViewProps) {
  const [sourceUrl, setSourceUrl] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);

  const [analyzing, setAnalyzing] = useState(false);
  const [progressStage, setProgressStage] = useState('');
  const [errorBanner, setErrorBanner] = useState<{
    message: string;
    canUpload?: boolean;
  } | null>(null);

  const [result, setResult] = useState<VideoAnalysisResult | null>(null);
  const [activities, setActivities] = useState<AnalyzedActivitySegment[]>([]);
  const [extrasById, setExtrasById] = useState<Record<string, SegmentDraftExtras>>({});
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);

  const [reanalyzingId, setReanalyzingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const [embedYouTubeSegment, setEmbedYouTubeSegment] = useState<{
    start?: number;
    end?: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const playbackEndSecRef = useRef<number | null>(null);

  const parsedUrl = useMemo(() => parseExternalUrl(sourceUrl), [sourceUrl]);

  useEffect(() => {
    if (!videoFile) {
      setVideoObjectUrl(null);
      setVideoDurationSec(0);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videoFile]);

  const activeSegment = useMemo(
    () => activities.find((a) => a.id === activeSegmentId) ?? activities[0] ?? null,
    [activities, activeSegmentId]
  );

  const activeExtras: SegmentDraftExtras = activeSegment
    ? (extrasById[activeSegment.id] ?? {
        categoryIds: [],
        tags: [],
        notes: '',
        tagInput: '',
        authorOverride: activeSegment.detectedCreator || '',
      })
    : { categoryIds: [], tags: [], notes: '', tagInput: '', authorOverride: '' };

  const selectedCount = useMemo(
    () => activities.filter((a) => a.selected).length,
    [activities]
  );

  const totalTimelineSeconds = useMemo(() => {
    if (videoDurationSec > 0) return videoDurationSec;
    const est = result?.estimatedTotalDuration
      ? parseTimestampToSeconds(result.estimatedTotalDuration)
      : null;
    if (est && est > 0) return est;
    const maxEnd = activities.reduce((acc, act) => {
      const end = parseTimestampToSeconds(act.endTime) ?? 0;
      return Math.max(acc, end);
    }, 0);
    return maxEnd > 0 ? maxEnd : 0;
  }, [videoDurationSec, result?.estimatedTotalDuration, activities]);

  const handleFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      setErrorBanner({
        message: 'Seleccioná un archivo de video válido (MP4, WebM, MOV o M4V).',
      });
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorBanner({
        message: `El archivo pesa ${formatFileSize(file.size)} y supera el límite de 20 MB para análisis directo con IA. Probá recortando el clip o reduciendo la resolución.`,
      });
      return;
    }
    setErrorBanner(null);
    setVideoFile(file);
    setEmbedYouTubeSegment(null);
  };

  const initExtrasForActivities = (list: AnalyzedActivitySegment[]) => {
    const nextExtras: Record<string, SegmentDraftExtras> = {};
    for (const act of list) {
      nextExtras[act.id] = {
        categoryIds: matchSuggestedCategories(act.suggestedCategories, categories),
        tags: [],
        notes: '',
        tagInput: '',
        authorOverride: act.detectedCreator || '',
        saved: false,
      };
    }
    setExtrasById(nextExtras);
  };

  const handleStartAnalysis = async () => {
    if (!videoFile && !sourceUrl.trim()) {
      setErrorBanner({
        message: 'Pegá un enlace de video o subí un archivo de video antes de analizar.',
      });
      return;
    }
    if (!videoFile && sourceUrl.trim() && !parsedUrl) {
      setErrorBanner({
        message: 'El enlace ingresado no parece válido. Verificá que comience con http:// o https://.',
      });
      return;
    }

    setAnalyzing(true);
    setErrorBanner(null);
    setSaveSuccess(null);
    setConfirmDiscard(false);
    setProgressStage(
      videoFile
        ? 'Preparando archivo de video y enviando al servidor seguro...'
        : 'Validando enlace y consultando disponibilidad de acceso...'
    );

    const timer = window.setTimeout(() => {
      setProgressStage(
        'Analizando imagen, audio y consignas con Gemini para separar actividades...'
      );
    }, 1800);

    try {
      const response = videoFile
        ? await analyzeUploadedVideo({
            file: videoFile,
            sourceUrl: parsedUrl?.normalizedUrl,
            detailMode: 'standard',
          })
        : await analyzeVideoUrl({
            url: parsedUrl!.normalizedUrl,
            detailMode: 'standard',
          });

      setResult(response);
      setActivities(response.activities);
      initExtrasForActivities(response.activities);
      setActiveSegmentId(response.activities[0]?.id ?? null);
    } catch (err) {
      if (err instanceof VideoAnalysisApiError) {
        setErrorBanner({
          message: err.message,
          canUpload: Boolean(err.canUploadFileInstead),
        });
      } else {
        setErrorBanner({
          message: 'No se pudo completar el análisis. Verificá tu conexión e intentá nuevamente.',
        });
      }
    } finally {
      window.clearTimeout(timer);
      setAnalyzing(false);
      setProgressStage('');
    }
  };

  const handleReanalyzeSegment = async (
    segment: AnalyzedActivitySegment,
    detailMode: 'standard' | 'detailed'
  ) => {
    if (!videoFile && !parsedUrl?.normalizedUrl) {
      setErrorBanner({
        message: 'Para volver a analizar el fragmento se necesita el archivo de video o un enlace válido de YouTube.',
      });
      return;
    }

    setReanalyzingId(segment.id);
    setErrorBanner(null);
    setSaveSuccess(null);

    try {
      const focusNote =
        detailMode === 'detailed'
          ? `Ampliá el detalle técnico y táctico de "${segment.title}".`
          : `Revisá nuevamente el fragmento de "${segment.title}".`;

      const response = videoFile
        ? await analyzeUploadedVideo({
            file: videoFile,
            sourceUrl: parsedUrl?.normalizedUrl,
            detailMode,
            focusStart: segment.startTime,
            focusEnd: segment.endTime,
            focusNote,
          })
        : await analyzeVideoUrl({
            url: parsedUrl!.normalizedUrl,
            detailMode,
            focusStart: segment.startTime,
            focusEnd: segment.endTime,
            focusNote,
          });

      const refreshed = response.activities[0];
      if (!refreshed) {
        setErrorBanner({
          message: 'La IA no identificó contenido claro en ese rango de tiempo. Ajustá las marcas de inicio y fin e intentá de nuevo.',
        });
        return;
      }

      // Nunca sobrescribir correcciones personales del entrenador ni sus notas/categorías/etiquetas.
      setActivities((prev) =>
        prev.map((row) => {
          if (row.id !== segment.id) return row;
          if (row.userEdited) {
            return {
              ...row,
              stepByStep: refreshed.stepByStep || row.stepByStep,
              observedFacts: refreshed.observedFacts || row.observedFacts,
              aiInterpretations: refreshed.aiInterpretations || row.aiInterpretations,
              cues: row.cues || refreshed.cues,
              variants: row.variants || refreshed.variants,
              progressions: row.progressions || refreshed.progressions,
              adaptations: row.adaptations || refreshed.adaptations,
              confidence: refreshed.confidence,
            };
          }
          return {
            ...refreshed,
            id: row.id,
            startTime: row.startTime,
            endTime: row.endTime,
            selected: row.selected,
            userEdited: false,
          };
        })
      );

      setSaveSuccess(
        segment.userEdited
          ? 'Se actualizó el detalle de referencia preservando tus campos editados manualmente y tus observaciones personales.'
          : detailMode === 'detailed'
            ? 'Se generó una descripción más detallada para este fragmento.'
            : 'Se volvió a analizar el fragmento seleccionado.'
      );
    } catch (err) {
      if (err instanceof VideoAnalysisApiError) {
        setErrorBanner({
          message: err.message,
          canUpload: Boolean(err.canUploadFileInstead),
        });
      } else {
        setErrorBanner({
          message: 'No se pudo volver a analizar el fragmento.',
        });
      }
    } finally {
      setReanalyzingId(null);
    }
  };

  const updateSegmentField = <K extends keyof AnalyzedActivitySegment>(
    id: string,
    field: K,
    value: AnalyzedActivitySegment[K],
    markEdited = true
  ) => {
    setActivities((prev) =>
      prev.map((row) =>
        row.id === id
          ? { ...row, [field]: value, userEdited: markEdited ? true : row.userEdited }
          : row
      )
    );
  };

  const updateExtras = (id: string, patch: Partial<SegmentDraftExtras>) => {
    setExtrasById((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] ?? {
          categoryIds: [],
          tags: [],
          notes: '',
          tagInput: '',
          authorOverride: '',
        }),
        ...patch,
      },
    }));
  };

  const toggleSelectAll = (checked: boolean) => {
    setActivities((prev) => prev.map((a) => ({ ...a, selected: checked })));
  };

  const playFragment = (segment: AnalyzedActivitySegment) => {
    const startSec = parseTimestampToSeconds(segment.startTime) ?? 0;
    const endSec = parseTimestampToSeconds(segment.endTime);

    if (videoElRef.current && videoObjectUrl) {
      videoElRef.current.currentTime = startSec;
      playbackEndSecRef.current = endSec && endSec > startSec ? endSec : null;
      videoElRef.current.play().catch(() => {});
      return;
    }

    if (parsedUrl?.embedUrl) {
      setEmbedYouTubeSegment({
        start: startSec,
        end: endSec && endSec > startSec ? endSec : undefined,
      });
    }
  };

  const buildLibraryItemFromSegment = (
    segment: AnalyzedActivitySegment,
    authorship: AuthorshipType
  ): LibraryItem => {
    const extras = extrasById[segment.id];
    const now = new Date().toISOString();
    const durationFallback = computeSegmentDurationLabel(segment.startTime, segment.endTime);
    const platformLabel = videoFile
      ? parsedUrl?.platform ?? 'Archivo local'
      : parsedUrl?.platform ?? result?.platform ?? '';

    const descriptionCombined = segment.description || segment.shortDescription;
    const organizationCombined = [segment.organization, segment.stepByStep]
      .filter(Boolean)
      .join('\n\n');

    return {
      id: '',
      ownerId: profile.id,
      resourceKind: videoFile ? 'video' : 'enlace',
      title: segment.title.trim() || 'Actividad sin título',
      sport: 'fútbol',
      objective: segment.objective.trim(),
      secondaryObjectives: segment.secondaryObjectives.trim(),
      description: descriptionCombined.trim(),
      organization: organizationCombined.trim(),
      players: segment.participants.trim(),
      ageOrCategory: '',
      duration: (segment.duration || durationFallback).trim(),
      materials: segment.materials.trim(),
      intensity: segment.intensity.trim(),
      space: segment.space.trim(),
      sourceUrl: parsedUrl?.normalizedUrl ?? result?.sourceUrl ?? '',
      media: null,
      notes: (extras?.notes ?? '').trim(),
      authorOrSource: (extras?.authorOverride || segment.detectedCreator || platformLabel).trim(),
      authorship,
      responsibleCoach: profile.fullName.trim(),
      platform: platformLabel,
      startTime: segment.startTime.trim(),
      endTime: segment.endTime.trim(),
      cues: segment.cues.trim(),
      series: segment.series.trim(),
      repetitions: segment.repetitions.trim(),
      workTime: segment.workTime.trim(),
      restTime: segment.restTime.trim(),
      variants: segment.variants.trim(),
      progressions: segment.progressions.trim(),
      adaptations: segment.adaptations.trim(),
      analysisOrigin: 'ia-video',
      analysisConfidence: segment.confidence,
      observedFacts: segment.observedFacts.trim(),
      aiInterpretations: segment.aiInterpretations.trim(),
      createdAt: now,
      updatedAt: now,
      status: 'analizado',
      favorite: false,
      categoryIds: extras?.categoryIds ?? [],
      tags: extras?.tags ?? [],
    };
  };

  const handleSaveSingle = async (
    segment: AnalyzedActivitySegment,
    authorship: AuthorshipType
  ) => {
    setSaving(true);
    setErrorBanner(null);
    try {
      const item = buildLibraryItemFromSegment(segment, authorship);
      await onSaveExtractedItems([{ item, videoFile }]);
      updateExtras(segment.id, { saved: true });
      setSaveSuccess(
        authorship === 'adaptado'
          ? `Se guardó “${item.title}” en Mi Biblioteca como ejercicio adaptado de otra fuente.`
          : `Se guardó “${item.title}” en Mi Biblioteca conservando su origen y marcas de tiempo.`
      );
    } catch {
      setErrorBanner({
        message: 'No se pudo guardar la ficha en Mi Biblioteca.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSelected = async (authorship: AuthorshipType) => {
    const chosen = activities.filter((a) => a.selected);
    if (chosen.length === 0) {
      setErrorBanner({
        message: 'Seleccioná al menos una actividad de la lista para guardarla.',
      });
      return;
    }

    setSaving(true);
    setErrorBanner(null);
    try {
      const payload = chosen.map((seg) => ({
        item: buildLibraryItemFromSegment(seg, authorship),
        videoFile,
      }));
      await onSaveExtractedItems(payload);
      setExtrasById((prev) => {
        const next = { ...prev };
        for (const seg of chosen) {
          next[seg.id] = {
            ...(next[seg.id] ?? {
              categoryIds: [],
              tags: [],
              notes: '',
              tagInput: '',
              authorOverride: '',
            }),
            saved: true,
          };
        }
        return next;
      });
      setSaveSuccess(
        chosen.length === 1
          ? `Se guardó “${chosen[0].title}” en Mi Biblioteca como ficha independiente.`
          : `Se guardaron ${chosen.length} actividades en Mi Biblioteca como fichas independientes.`
      );
    } catch {
      setErrorBanner({
        message: 'No se pudieron guardar las actividades seleccionadas.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardAll = () => {
    setResult(null);
    setActivities([]);
    setExtrasById({});
    setActiveSegmentId(null);
    setSaveSuccess(null);
    setErrorBanner(null);
    setConfirmDiscard(false);
  };

  const addTagToActive = () => {
    if (!activeSegment) return;
    const cleaned = activeExtras.tagInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    const exists = activeExtras.tags.some(
      (t) => t.toLowerCase() === cleaned.toLowerCase()
    );
    updateExtras(activeSegment.id, {
      tags: exists ? activeExtras.tags : [...activeExtras.tags, cleaned],
      tagInput: '',
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Navegación superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3.5 -ml-2 rounded-lg text-sm font-medium text-[#43504B] hover:text-[#131B18] hover:bg-[#EFF2F0] inline-flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Volver a Mi Biblioteca</span>
        </button>

        {activities.length > 0 && !confirmDiscard && (
          <button
            type="button"
            onClick={() => setConfirmDiscard(true)}
            className="min-h-[40px] px-3.5 rounded-lg text-xs font-medium text-[#66756F] hover:text-[#991B1B] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Descartar análisis</span>
          </button>
        )}

        {confirmDiscard && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#991B1B]">¿Descartar resultados sin guardar?</span>
            <button
              type="button"
              onClick={handleDiscardAll}
              className="min-h-[38px] px-3 rounded-lg bg-[#991B1B] text-white text-xs font-medium"
            >
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => setConfirmDiscard(false)}
              className="min-h-[38px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-xs font-medium text-[#43504B]"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>

      {/* Encabezado */}
      <header className="pb-5 border-b border-[#E0E5E2] space-y-2">
        <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#131B18] tracking-tight">
          Analizar video con IA
        </h1>
        <p className="text-sm sm:text-base text-[#43504B] leading-relaxed max-w-3xl">
          Pegá un enlace de YouTube, Instagram, TikTok, Facebook o web, o subí un archivo de video propio para identificar actividades, revisar sus marcas de tiempo y generar fichas editables para Mi Biblioteca.
        </p>
      </header>

      {/* Paso 1 y 2: Incorporar video e iniciar análisis */}
      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-2">
            <label
              htmlFor="ai-video-url"
              className="block text-sm font-medium text-[#131B18]"
            >
              1. Enlace original del video (opcional si subís un archivo)
            </label>
            <div className="relative">
              <Link2
                className="w-4 h-4 text-[#66756F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="ai-video-url"
                type="text"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  setErrorBanner(null);
                  setEmbedYouTubeSegment(null);
                }}
                placeholder="https://youtube.com/..., instagram.com/..., tiktok.com/..."
                className="w-full min-h-[46px] pl-10 pr-4 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            {parsedUrl && (
              <p className="text-xs text-[#43504B]">
                Plataforma detectada: <strong className="text-[#131B18]">{parsedUrl.platform}</strong>
                {parsedUrl.platform !== 'YouTube' && (
                  <span>
                    {' '}
                    · Algunas redes restringen el acceso directo al video; si es así, te indicaremos para subir tu archivo autorizado.
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="lg:col-span-5 space-y-2">
            <p className="text-sm font-medium text-[#131B18]">
              O subí un archivo de video
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/mpeg,video/3gpp"
              onChange={handleFileSelected}
              className="sr-only"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[46px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Upload className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
                <span>{videoFile ? 'Cambiar video' : 'Subir archivo de video'}</span>
              </button>

              {videoFile && (
                <button
                  type="button"
                  onClick={() => setVideoFile(null)}
                  className="min-h-[46px] px-3 rounded-lg border border-[#E0E5E2] text-xs font-medium text-[#43504B] hover:text-[#991B1B]"
                >
                  Quitar
                </button>
              )}
            </div>
            <p className="text-xs text-[#66756F]">
              {videoFile
                ? `${videoFile.name} · ${formatFileSize(videoFile.size)}`
                : 'Formatos: MP4, WebM, MOV o M4V · Máximo 20 MB para análisis directo.'}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[#EFF2F0] flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-[#66756F] leading-relaxed max-w-2xl">
            No se descarga ni recorta contenido protegido de redes sociales. El análisis se ejecuta mediante Gemini en un servidor seguro y nunca se guarda ninguna ficha sin tu revisión previa.
          </p>

          <button
            type="button"
            disabled={analyzing || (!videoFile && !sourceUrl.trim())}
            onClick={handleStartAnalysis}
            className="min-h-[46px] px-6 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-55 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Analizando...</span>
              </>
            ) : (
              <>
                <Film className="w-4 h-4" aria-hidden="true" />
                <span>Analizar video</span>
              </>
            )}
          </button>
        </div>

        {analyzing && (
          <div
            role="status"
            className="rounded-xl bg-[#E9F2EC] border border-[#C4D9CC] px-4 py-3 text-sm text-[#14532D] flex items-center gap-3"
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            <span>{progressStage}</span>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-2.5 text-sm text-[#991B1B]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{errorBanner.message}</p>
            </div>
            {errorBanner.canUpload && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-4 rounded-lg bg-white border border-[#FCA5A5] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Subir archivo de video</span>
              </button>
            )}
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            className="rounded-xl bg-[#E9F2EC] border border-[#C4D9CC] px-4 py-3 text-sm text-[#14532D] flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              {saveSuccess}
            </span>
            <button
              type="button"
              onClick={() => setSaveSuccess(null)}
              aria-label="Cerrar mensaje"
              className="p-1 rounded hover:bg-black/5 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* Paso 3: Visualización del video y línea de tiempo */}
      {(videoObjectUrl || parsedUrl) && (
        <section className="bg-white border border-[#E0E5E2] rounded-2xl overflow-hidden">
          {videoObjectUrl ? (
            <video
              ref={videoElRef}
              src={videoObjectUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setVideoDurationSec(dur);
              }}
              onTimeUpdate={(e) => {
                const stopAt = playbackEndSecRef.current;
                if (stopAt !== null && e.currentTarget.currentTime >= stopAt) {
                  e.currentTarget.pause();
                  playbackEndSecRef.current = null;
                }
              }}
              className="w-full max-h-[420px] bg-black"
            />
          ) : parsedUrl?.embedUrl && embedYouTubeSegment ? (
            <div className="aspect-video w-full bg-black">
              <iframe
                key={`${embedYouTubeSegment.start ?? 0}-${embedYouTubeSegment.end ?? 0}`}
                src={`${parsedUrl.embedUrl}&start=${embedYouTubeSegment.start ?? 0}${
                  embedYouTubeSegment.end ? `&end=${embedYouTubeSegment.end}` : ''
                }&autoplay=1`}
                title="Vista previa de fragmento de YouTube"
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : parsedUrl?.thumbnailUrl ? (
            <div className="relative bg-[#0E1713] max-h-[320px] overflow-hidden flex items-center justify-center">
              <img
                src={parsedUrl.thumbnailUrl}
                alt="Miniatura del video de YouTube"
                referrerPolicy="no-referrer"
                className="w-full max-h-[320px] object-cover opacity-80"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-5 flex items-end justify-between gap-4">
                <p className="text-xs text-white font-medium">
                  Vista previa de YouTube · Fuente original conservada
                </p>
                <button
                  type="button"
                  onClick={() => setEmbedYouTubeSegment({ start: 0 })}
                  className="min-h-[40px] px-4 rounded-lg bg-white text-[#131B18] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cargar reproductor</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="px-6 py-4 bg-[#F6F7F6] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#66756F]">
                  Fuente original · {parsedUrl?.platform}
                </p>
                <p className="text-sm text-[#131B18] truncate max-w-xl">
                  {parsedUrl?.normalizedUrl}
                </p>
              </div>
              {parsedUrl && (
                <a
                  href={parsedUrl.normalizedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 rounded-lg border border-[#CBD3CE] bg-white text-xs font-semibold text-[#14532D] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Abrir enlace original</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {/* Línea de tiempo de segmentos detectados */}
          {activities.length > 0 && totalTimelineSeconds > 0 && (
            <div className="px-6 py-4 border-t border-[#E0E5E2] space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[#66756F]">
                <span className="font-medium text-[#131B18]">
                  Línea de tiempo de actividades detectadas
                </span>
                <span className="tabular-nums">
                  00:00 — {formatSecondsToTimestamp(totalTimelineSeconds)}
                </span>
              </div>
              <div className="relative h-8 rounded-lg bg-[#EFF2F0] overflow-hidden border border-[#E0E5E2]">
                {activities.map((seg, idx) => {
                  const s = parseTimestampToSeconds(seg.startTime) ?? 0;
                  const e = parseTimestampToSeconds(seg.endTime) ?? s + 10;
                  const leftPct = Math.max(0, Math.min(100, (s / totalTimelineSeconds) * 100));
                  const widthPct = Math.max(
                    4,
                    Math.min(100 - leftPct, ((e - s) / totalTimelineSeconds) * 100)
                  );
                  const isActive = seg.id === activeSegment?.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setActiveSegmentId(seg.id);
                        playFragment(seg);
                      }}
                      title={`${idx + 1}. ${seg.title} (${seg.startTime} - ${seg.endTime})`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-1 bottom-1 rounded text-[11px] font-medium truncate px-1.5 transition-colors ${
                        isActive
                          ? 'bg-[#14532D] text-white z-10'
                          : 'bg-[#8FB69E] hover:bg-[#5E9374] text-[#0E1713]'
                      }`}
                    >
                      {idx + 1}. {seg.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Resumen general del análisis */}
      {result && (
        <section className="bg-white border border-[#E0E5E2] rounded-xl p-5 sm:p-6 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base text-[#131B18]">
              Resumen del análisis audiovisual
            </h2>
            <p className="text-xs text-[#66756F] tabular-nums">
              {activities.length}{' '}
              {activities.length === 1 ? 'actividad detectada' : 'actividades detectadas'}
              {result.detectedCreator ? ` · Creador: ${result.detectedCreator}` : ''}
            </p>
          </div>
          {result.videoSummary && (
            <p className="text-sm text-[#43504B] leading-relaxed">{result.videoSummary}</p>
          )}
          {result.audioOrTextNotes && (
            <p className="text-xs text-[#43504B]">
              <strong className="text-[#131B18]">Audio / texto leído:</strong>{' '}
              {result.audioOrTextNotes}
            </p>
          )}
          {result.limitationsNote && (
            <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
              <strong className="font-semibold">Limitación detectada:</strong>{' '}
              {result.limitationsNote}
            </p>
          )}
        </section>
      )}

      {/* Pasos 4, 5 y 6: Lista de actividades + editor completo de ficha editable */}
      {activities.length > 0 && (
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Lista de actividades independientes */}
          <div className="xl:col-span-4 space-y-3">
            <div className="bg-white border border-[#E0E5E2] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EFF2F0] flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-[#131B18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedCount === activities.length && activities.length > 0}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                    className="w-4 h-4 accent-[#14532D]"
                  />
                  <span>Seleccionar todas ({selectedCount}/{activities.length})</span>
                </label>
              </div>

              <div className="divide-y divide-[#EFF2F0]">
                {activities.map((seg, idx) => {
                  const isActive = seg.id === activeSegment?.id;
                  const segSaved = extrasById[seg.id]?.saved;
                  const fragDur = computeSegmentDurationLabel(seg.startTime, seg.endTime);

                  return (
                    <div
                      key={seg.id}
                      className={`p-4 flex items-start gap-3 transition-colors ${
                        isActive ? 'bg-[#E9F2EC]' : 'bg-white hover:bg-[#F6F7F6]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(seg.selected)}
                        onChange={(e) =>
                          updateSegmentField(seg.id, 'selected', e.target.checked, false)
                        }
                        aria-label={`Seleccionar ${seg.title}`}
                        className="mt-1 w-4 h-4 accent-[#14532D] shrink-0"
                      />

                      <button
                        type="button"
                        onClick={() => setActiveSegmentId(seg.id)}
                        className="flex-1 min-w-0 text-left space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs text-[#66756F] tabular-nums">
                            {String(idx + 1).padStart(2, '0')} · {seg.startTime || '--:--'} –{' '}
                            {seg.endTime || '--:--'}
                            {fragDur ? ` (${fragDur})` : ''}
                          </span>
                          {segSaved && (
                            <span className="text-xs font-medium text-[#14532D] inline-flex items-center gap-0.5 shrink-0">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Guardada
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#131B18] line-clamp-2">
                          {seg.title}
                        </p>
                        {seg.shortDescription && (
                          <p className="text-xs text-[#43504B] line-clamp-2">
                            {seg.shortDescription}
                          </p>
                        )}
                        <p className="text-xs text-[#66756F]">
                          {CONFIDENCE_LABELS[seg.confidence]}
                          {seg.userEdited ? ' · Editada' : ''}
                        </p>
                      </button>
                    </div>
                  );
                })}
              </div>

              {selectedCount > 0 && (
                <div className="p-4 border-t border-[#E0E5E2] bg-[#F6F7F6] space-y-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveSelected('externo')}
                    className="w-full min-h-[42px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    Guardar seleccionadas ({selectedCount}) como fuente externa
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveSelected('adaptado')}
                    className="w-full min-h-[42px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-xs font-semibold"
                  >
                    Guardar seleccionadas como adaptadas
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Editor completo de la ficha seleccionada */}
          {activeSegment && (
            <div className="xl:col-span-8 bg-white border border-[#E0E5E2] rounded-2xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#EFF2F0]">
                <div>
                  <p className="text-xs font-medium text-[#14532D]">
                    Ficha editable · {CONFIDENCE_LABELS[activeSegment.confidence]}
                  </p>
                  <h3 className="mt-1 font-display font-bold text-xl text-[#131B18]">
                    {activeSegment.title || 'Sin nombre'}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(videoObjectUrl || parsedUrl?.embedUrl) && (
                    <button
                      type="button"
                      onClick={() => playFragment(activeSegment)}
                      className="min-h-[40px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-xs font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 text-[#14532D]" aria-hidden="true" />
                      <span>Reproducir fragmento</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={reanalyzingId === activeSegment.id}
                    onClick={() => handleReanalyzeSegment(activeSegment, 'standard')}
                    className="min-h-[40px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] disabled:opacity-60 text-xs font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        reanalyzingId === activeSegment.id ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>Volver a analizar</span>
                  </button>

                  <button
                    type="button"
                    disabled={reanalyzingId === activeSegment.id}
                    onClick={() => handleReanalyzeSegment(activeSegment, 'detailed')}
                    className="min-h-[40px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] disabled:opacity-60 text-xs font-medium text-[#131B18] whitespace-nowrap"
                  >
                    Pedir más detalle
                  </button>
                </div>
              </div>

              {/* Marcas de tiempo editables */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#43504B] mb-1">
                    Inicio del fragmento (MM:SS)
                  </label>
                  <input
                    type="text"
                    value={activeSegment.startTime}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'startTime', e.target.value)
                    }
                    placeholder="00:00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#43504B] mb-1">
                    Fin del fragmento (MM:SS)
                  </label>
                  <input
                    type="text"
                    value={activeSegment.endTime}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'endTime', e.target.value)
                    }
                    placeholder="02:00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#43504B] mb-1">
                    Duración estimada
                  </label>
                  <input
                    type="text"
                    value={activeSegment.duration}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'duration', e.target.value)
                    }
                    placeholder={
                      computeSegmentDurationLabel(
                        activeSegment.startTime,
                        activeSegment.endTime
                      ) || 'No identificado'
                    }
                    className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>
              </div>

              {/* Separación explícita: observado/escuchado vs interpretado */}
              {(activeSegment.observedFacts || activeSegment.aiInterpretations) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F6F7F6] border border-[#E0E5E2]">
                  <div>
                    <p className="text-xs font-semibold text-[#14532D] mb-1">
                      Observado o escuchado en el video
                    </p>
                    <p className="text-xs text-[#43504B] leading-relaxed whitespace-pre-line">
                      {activeSegment.observedFacts || 'Sin observaciones directas registradas.'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#43504B] mb-1">
                      Interpretación o sugerencia de la IA
                    </p>
                    <p className="text-xs text-[#43504B] leading-relaxed whitespace-pre-line">
                      {activeSegment.aiInterpretations || 'Sin inferencias adicionales.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Campos editables completos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Nombre del ejercicio
                  </label>
                  <input
                    type="text"
                    value={activeSegment.title}
                    onChange={(e) => updateSegmentField(activeSegment.id, 'title', e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Objetivo principal
                  </label>
                  <input
                    type="text"
                    value={activeSegment.objective}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'objective', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Objetivos secundarios
                  </label>
                  <input
                    type="text"
                    value={activeSegment.secondaryObjectives}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'secondaryObjectives', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Descripción
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.description}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'description', e.target.value)
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm leading-relaxed"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Organización de jugadores y espacio
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.organization}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'organization', e.target.value)
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Cantidad de participantes
                  </label>
                  <input
                    type="text"
                    value={activeSegment.participants}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'participants', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Espacio de trabajo
                  </label>
                  <input
                    type="text"
                    value={activeSegment.space}
                    onChange={(e) => updateSegmentField(activeSegment.id, 'space', e.target.value)}
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Materiales
                  </label>
                  <input
                    type="text"
                    value={activeSegment.materials}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'materials', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Intensidad
                  </label>
                  <input
                    type="text"
                    value={activeSegment.intensity}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'intensity', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Desarrollo paso a paso
                  </label>
                  <textarea
                    rows={3}
                    value={activeSegment.stepByStep}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'stepByStep', e.target.value)
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm leading-relaxed"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Consignas visibles o audibles
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.cues}
                    onChange={(e) => updateSegmentField(activeSegment.id, 'cues', e.target.value)}
                    placeholder="No identificado"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:col-span-2">
                  <div>
                    <label className="block text-xs font-medium text-[#43504B] mb-1">Series</label>
                    <input
                      type="text"
                      value={activeSegment.series}
                      onChange={(e) =>
                        updateSegmentField(activeSegment.id, 'series', e.target.value)
                      }
                      placeholder="No ind."
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#43504B] mb-1">
                      Repeticiones
                    </label>
                    <input
                      type="text"
                      value={activeSegment.repetitions}
                      onChange={(e) =>
                        updateSegmentField(activeSegment.id, 'repetitions', e.target.value)
                      }
                      placeholder="No ind."
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#43504B] mb-1">
                      Tiempo de trabajo
                    </label>
                    <input
                      type="text"
                      value={activeSegment.workTime}
                      onChange={(e) =>
                        updateSegmentField(activeSegment.id, 'workTime', e.target.value)
                      }
                      placeholder="No ind."
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#43504B] mb-1">Pausas</label>
                    <input
                      type="text"
                      value={activeSegment.restTime}
                      onChange={(e) =>
                        updateSegmentField(activeSegment.id, 'restTime', e.target.value)
                      }
                      placeholder="No ind."
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Variantes
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.variants}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'variants', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Progresiones
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.progressions}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'progressions', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Adaptaciones posibles
                  </label>
                  <textarea
                    rows={2}
                    value={activeSegment.adaptations}
                    onChange={(e) =>
                      updateSegmentField(activeSegment.id, 'adaptations', e.target.value)
                    }
                    placeholder="No identificado"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Autor o creador de la fuente original
                  </label>
                  <input
                    type="text"
                    value={activeExtras.authorOverride}
                    onChange={(e) =>
                      updateExtras(activeSegment.id, { authorOverride: e.target.value })
                    }
                    placeholder="Creador, canal o entidad"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Responsable de esta ficha
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={profile.fullName}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] text-sm text-[#43504B]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-[#131B18] mb-1">
                    Observaciones personales
                  </label>
                  <textarea
                    rows={2}
                    value={activeExtras.notes}
                    onChange={(e) => updateExtras(activeSegment.id, { notes: e.target.value })}
                    placeholder="Notas propias que nunca serán sobrescritas al volver a analizar"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] text-sm"
                  />
                </div>
              </div>

              {/* Categorías y etiquetas */}
              <div className="pt-4 border-t border-[#EFF2F0] space-y-4">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-[#131B18]">Categorías</p>
                  <div className="flex flex-wrap gap-2">
                    {categories.map((cat) => {
                      const selected = activeExtras.categoryIds.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            updateExtras(activeSegment.id, {
                              categoryIds: selected
                                ? activeExtras.categoryIds.filter((id) => id !== cat.id)
                                : [...activeExtras.categoryIds, cat.id],
                            })
                          }
                          aria-pressed={selected}
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                            selected
                              ? 'bg-[#14532D] border-[#14532D] text-white'
                              : 'bg-white border-[#CBD3CE] text-[#43504B] hover:bg-[#EFF2F0]'
                          }`}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-[#131B18]">Etiquetas</p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={activeExtras.tagInput}
                      onChange={(e) =>
                        updateExtras(activeSegment.id, { tagInput: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addTagToActive();
                        }
                      }}
                      placeholder="Agregar etiqueta..."
                      className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-lg border border-[#CBD3CE] text-sm"
                    />
                    <button
                      type="button"
                      onClick={addTagToActive}
                      className="min-h-[42px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium inline-flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Agregar</span>
                    </button>
                  </div>
                  {activeExtras.tags.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {activeExtras.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            updateExtras(activeSegment.id, {
                              tags: activeExtras.tags.filter((t) => t !== tag),
                            })
                          }
                          className="min-h-[34px] pl-3 pr-2 rounded-lg bg-[#EFF2F0] text-xs font-medium text-[#131B18] inline-flex items-center gap-1"
                        >
                          <span>{tag}</span>
                          <X className="w-3.5 h-3.5 text-[#66756F]" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Acciones finales de guardado con control total del entrenador */}
              <footer className="pt-5 border-t border-[#E0E5E2] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveSingle(activeSegment, 'externo')}
                    className="min-h-[46px] px-5 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>Guardar ejercicio</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveSingle(activeSegment, 'adaptado')}
                    className="min-h-[46px] px-5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] disabled:opacity-60 text-[#131B18] text-sm font-semibold whitespace-nowrap"
                  >
                    Guardar como adaptado
                  </button>
                </div>

                {activeExtras.saved && (
                  <span className="text-xs font-semibold text-[#14532D] inline-flex items-center gap-1">
                    <Check className="w-4 h-4" aria-hidden="true" />
                    Ya guardada en Mi Biblioteca
                  </span>
                )}
              </footer>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
