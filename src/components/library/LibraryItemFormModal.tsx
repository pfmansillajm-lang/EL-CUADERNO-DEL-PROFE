import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { libraryRepository } from '../../services/libraryRepository';
import { formatFileSize, parseExternalUrl } from '../../services/mediaUrlHelper';
import { AUTHORSHIP_LABELS } from '../../services/profileRepository';
import {
  analyzeUploadedVideo,
  analyzeVideoUrl,
  computeSegmentDurationLabel,
  VideoAnalysisApiError,
} from '../../services/videoAnalysisClient';
import { AuthorshipType } from '../../types/domain';
import {
  LibraryCategory,
  LibraryItem,
  RESOURCE_KIND_LABELS,
  RESOURCE_STATUS_LABELS,
  ResourceKind,
  ResourceStatus,
} from '../../types/library';
import { AnalyzedActivitySegment } from '../../types/videoAnalysis';
import { useStoredMediaUrl } from './useStoredMediaUrl';

interface LibraryItemFormModalProps {
  initialItem: LibraryItem;
  categories: LibraryCategory[];
  isEditing: boolean;
  coachName?: string;
  onSave: (
    item: LibraryItem,
    options: { newMediaFile?: File | null; removeExistingMedia?: boolean }
  ) => Promise<void>;
  onClose: () => void;
}

const SOFT_VIDEO_WARN_BYTES = 120 * 1024 * 1024; // 120 MB
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_AI_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB

function matchSuggestedCategoryIds(
  suggested: string[],
  categories: LibraryCategory[]
): string[] {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const ids = new Set<string>();
  for (const label of suggested) {
    const nLabel = norm(label);
    const hit = categories.find((c) => {
      const nCat = norm(c.name);
      return nCat === nLabel || nCat.includes(nLabel) || nLabel.includes(nCat);
    });
    if (hit) ids.add(hit.id);
  }
  return Array.from(ids);
}

export function LibraryItemFormModal({
  initialItem,
  categories,
  isEditing,
  coachName = '',
  onSave,
  onClose,
}: LibraryItemFormModalProps) {
  const [draft, setDraft] = useState<LibraryItem>(initialItem);
  const [newMediaFile, setNewMediaFile] = useState<File | null>(null);
  const [newMediaPreviewUrl, setNewMediaPreviewUrl] = useState<string | null>(null);
  const [removeExistingMedia, setRemoveExistingMedia] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiError, setAiError] = useState<{ message: string; canUpload?: boolean } | null>(null);
  const [detectedSegments, setDetectedSegments] = useState<AnalyzedActivitySegment[]>([]);
  const [appliedSegmentId, setAppliedSegmentId] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const existingMediaUrl = useStoredMediaUrl(removeExistingMedia ? null : draft.media);

  useEffect(() => {
    if (!newMediaFile) {
      setNewMediaPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(newMediaFile);
    setNewMediaPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [newMediaFile]);

  const parsedUrl = useMemo(() => parseExternalUrl(draft.sourceUrl), [draft.sourceUrl]);

  const activeMediaKind: 'image' | 'video' | null = newMediaFile
    ? newMediaFile.type.startsWith('video/')
      ? 'video'
      : 'image'
    : !removeExistingMedia && draft.media
      ? draft.media.kind
      : null;

  const activeMediaUrl = newMediaPreviewUrl ?? existingMediaUrl;

  const updateField = <K extends keyof LibraryItem>(key: K, value: LibraryItem[K]) => {
    setError(null);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const toggleCategory = (categoryId: string) => {
    setDraft((prev) => ({
      ...prev,
      categoryIds: prev.categoryIds.includes(categoryId)
        ? prev.categoryIds.filter((id) => id !== categoryId)
        : [...prev.categoryIds, categoryId],
    }));
  };

  const addTag = () => {
    const cleaned = tagInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    if (!draft.tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      updateField('tags', [...draft.tags, cleaned]);
    }
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    updateField(
      'tags',
      draft.tags.filter((t) => t !== tag)
    );
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>, expected: 'image' | 'video') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (expected === 'image' && !file.type.startsWith('image/')) {
      setError('Seleccioná un archivo de imagen válido (JPG, PNG, WebP).');
      return;
    }
    if (expected === 'image' && file.size > MAX_IMAGE_BYTES) {
      setError('La imagen supera los 10 MB. Usá una versión más liviana.');
      return;
    }
    if (expected === 'video' && !file.type.startsWith('video/')) {
      setError('Seleccioná un archivo de video válido (MP4, WebM, MOV).');
      return;
    }

    setError(null);
    setAiError(null);
    setNewMediaFile(file);
    setRemoveExistingMedia(false);
    if (expected === 'video' && draft.resourceKind === 'ejercicio') {
      updateField('resourceKind', 'video');
    } else if (expected === 'image' && draft.resourceKind === 'ejercicio') {
      updateField('resourceKind', 'imagen');
    }
  };

  const applySegmentToForm = (
    seg: AnalyzedActivitySegment,
    platformLabel: string,
    mode: 'fill-empty' | 'replace'
  ) => {
    const matchedCats = matchSuggestedCategoryIds(seg.suggestedCategories, categories);
    const durationVal =
      seg.duration.trim() || computeSegmentDurationLabel(seg.startTime, seg.endTime);
    const orgVal = [seg.organization.trim(), seg.stepByStep.trim()]
      .filter(Boolean)
      .join('\n\n');

    const pick = (current: string | undefined, incoming: string) => {
      const inc = incoming.trim();
      if (!inc) return current ?? '';
      if (mode === 'replace') return inc;
      return (current ?? '').trim() ? (current ?? '') : inc;
    };

    setDraft((prev) => ({
      ...prev,
      title: pick(prev.title, seg.title),
      objective: pick(prev.objective, seg.objective),
      secondaryObjectives: pick(prev.secondaryObjectives, seg.secondaryObjectives),
      description: pick(prev.description, seg.description || seg.shortDescription),
      organization: pick(prev.organization, orgVal),
      players: pick(prev.players, seg.participants),
      space: pick(prev.space, seg.space),
      materials: pick(prev.materials, seg.materials),
      duration: pick(prev.duration, durationVal),
      intensity: pick(prev.intensity, seg.intensity),
      cues: pick(prev.cues, seg.cues),
      series: pick(prev.series, seg.series),
      repetitions: pick(prev.repetitions, seg.repetitions),
      workTime: pick(prev.workTime, seg.workTime),
      restTime: pick(prev.restTime, seg.restTime),
      variants: pick(prev.variants, seg.variants),
      progressions: pick(prev.progressions, seg.progressions),
      adaptations: pick(prev.adaptations, seg.adaptations),
      startTime: pick(prev.startTime, seg.startTime),
      endTime: pick(prev.endTime, seg.endTime),
      authorOrSource: pick(prev.authorOrSource, seg.detectedCreator || platformLabel),
      platform: platformLabel || prev.platform,
      responsibleCoach: coachName.trim() || prev.responsibleCoach,
      analysisOrigin: 'ia-video',
      analysisConfidence: seg.confidence,
      observedFacts: seg.observedFacts.trim(),
      aiInterpretations: seg.aiInterpretations.trim(),
      status: prev.status === 'utilizado' ? 'utilizado' : 'analizado',
      categoryIds:
        matchedCats.length > 0
          ? Array.from(new Set([...prev.categoryIds, ...matchedCats]))
          : prev.categoryIds,
    }));

    setAppliedSegmentId(seg.id);
    setAiNotice(
      mode === 'replace'
        ? `Se actualizaron los campos con “${seg.title}” conservando tus observaciones personales.`
        : `Se completaron los campos vacíos con “${seg.title}”. Revisá y editá lo que necesites antes de guardar.`
    );
  };

  const handleAnalyzeInsideModal = async () => {
    setAiError(null);
    setAiNotice(null);
    setError(null);

    const hasNewVideo = Boolean(newMediaFile && newMediaFile.type.startsWith('video/'));
    const hasStoredVideo = Boolean(!removeExistingMedia && draft.media?.kind === 'video');
    const hasValidUrl = Boolean(parsedUrl?.valid);

    if (!hasNewVideo && !hasStoredVideo && !hasValidUrl) {
      setAiError({
        message: 'Pegá un enlace de video o subí un archivo de video para analizarlo con IA.',
        canUpload: true,
      });
      return;
    }

    setAiAnalyzing(true);
    setDetectedSegments([]);
    setAppliedSegmentId(null);

    try {
      let fileToAnalyze: File | null = null;
      if (hasNewVideo && newMediaFile) {
        fileToAnalyze = newMediaFile;
      } else if (hasStoredVideo && draft.media?.id) {
        const blob = await libraryRepository.getMediaBlob(draft.media.id);
        if (blob) {
          fileToAnalyze = new File([blob], draft.media.name || 'video.mp4', {
            type: draft.media.mimeType || 'video/mp4',
          });
        }
      }

      if (fileToAnalyze && fileToAnalyze.size > MAX_AI_VIDEO_BYTES) {
        setAiError({
          message: `El video pesa ${formatFileSize(fileToAnalyze.size)} y supera el límite de 20 MB para análisis directo con IA. Probá con un clip más liviano o recortado.`,
        });
        return;
      }

      const response = fileToAnalyze
        ? await analyzeUploadedVideo({
            file: fileToAnalyze,
            sourceUrl: parsedUrl?.normalizedUrl,
            detailMode: 'standard',
          })
        : await analyzeVideoUrl({
            url: parsedUrl!.normalizedUrl,
            detailMode: 'standard',
          });

      if (response.activities.length === 0) {
        setAiError({
          message: 'La IA no identificó actividades claras en este video. Podés completar la ficha manualmente.',
        });
        return;
      }

      setDetectedSegments(response.activities);
      const platformLabel = fileToAnalyze
        ? parsedUrl?.platform ?? 'Archivo local'
        : parsedUrl?.platform ?? response.platform;

      if (response.activities.length === 1) {
        applySegmentToForm(response.activities[0], platformLabel, 'fill-empty');
      } else {
        setAiNotice(
          `Se detectaron ${response.activities.length} actividades en el video. Elegí cuál aplicar para completar esta ficha.`
        );
      }
    } catch (err) {
      if (err instanceof VideoAnalysisApiError) {
        setAiError({
          message: err.message,
          canUpload: Boolean(err.canUploadFileInstead),
        });
      } else {
        setAiError({
          message: 'No se pudo completar el análisis del video. Intentá nuevamente.',
        });
      }
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!draft.title.trim()) {
      setError('Ingresá el nombre del ejercicio o recurso.');
      return;
    }

    if (draft.sourceUrl.trim() && !parsedUrl) {
      setError('El enlace ingresado no parece ser una dirección web válida.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          ...draft,
          title: draft.title.trim(),
          objective: draft.objective.trim(),
          description: draft.description.trim(),
          organization: draft.organization.trim(),
          players: draft.players.trim(),
          ageOrCategory: draft.ageOrCategory.trim(),
          duration: draft.duration.trim(),
          materials: draft.materials.trim(),
          intensity: draft.intensity.trim(),
          space: draft.space.trim(),
          sourceUrl: parsedUrl ? parsedUrl.normalizedUrl : '',
          notes: draft.notes.trim(),
          authorOrSource: draft.authorOrSource.trim(),
        },
        { newMediaFile, removeExistingMedia }
      );
    } catch {
      setError(
        'No se pudo guardar el recurso en el navegador. Si subiste un video muy grande, verificá el espacio disponible.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-form-title"
    >
      <button
        type="button"
        aria-label="Cerrar formulario"
        onClick={onClose}
        className="fixed inset-0 bg-[#0E1713]/55 backdrop-blur-[1px]"
      />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-3xl bg-white sm:border sm:border-[#E0E5E2] sm:rounded-2xl flex flex-col overflow-hidden"
      >
        <header className="px-5 sm:px-6 py-4 border-b border-[#E0E5E2] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="library-form-title"
              className="font-display font-bold text-lg text-[#131B18] truncate"
            >
              {isEditing ? 'Editar ficha' : RESOURCE_KIND_LABELS[draft.resourceKind]}
            </h2>
            <p className="text-xs text-[#66756F]">
              Deporte: fútbol · Guardado real en tu biblioteca local
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-lg flex items-center justify-center text-[#43504B] hover:bg-[#EFF2F0]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {/* Asistente IA integrado para completar campos desde un video o enlace */}
          <section className="rounded-xl border border-[#C4D9CC] bg-[#F4F8F5] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display font-semibold text-sm text-[#131B18] inline-flex items-center gap-2">
                  <Video className="w-4 h-4 text-[#14532D] shrink-0" aria-hidden="true" />
                  <span>Completar campos con IA desde un video</span>
                </p>
                <p className="text-xs text-[#43504B] mt-0.5 leading-relaxed">
                  Pegá un enlace o subí un video (máx. 20 MB) para analizarlo con Gemini y precargar los campos de esta ficha. Nunca se guarda sin tu revisión.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Link2
                  className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={draft.sourceUrl}
                  onChange={(e) => {
                    updateField('sourceUrl', e.target.value);
                    setAiError(null);
                  }}
                  placeholder="https://youtube.com/..., instagram.com/..., tiktok.com/..."
                  aria-label="Enlace de video para analizar con IA"
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="min-h-[42px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-xs font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-[#14532D]" aria-hidden="true" />
                  <span>
                    {newMediaFile?.type.startsWith('video/') ||
                    (!removeExistingMedia && draft.media?.kind === 'video')
                      ? 'Cambiar video'
                      : 'Subir video'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={aiAnalyzing}
                  onClick={handleAnalyzeInsideModal}
                  className="min-h-[42px] px-4 rounded-lg bg-[#0E1713] hover:bg-[#1E2E26] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {aiAnalyzing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Analizando...</span>
                    </>
                  ) : (
                    <>
                      <Film className="w-3.5 h-3.5 text-[#C5DDD0]" aria-hidden="true" />
                      <span>Analizar con IA</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {(newMediaFile?.type.startsWith('video/') ||
              (!removeExistingMedia && draft.media?.kind === 'video')) && (
              <p className="text-xs text-[#43504B]">
                Video listo para analizar:{' '}
                <span className="font-medium text-[#131B18]">
                  {newMediaFile?.type.startsWith('video/')
                    ? `${newMediaFile.name} (${formatFileSize(newMediaFile.size)})`
                    : `${draft.media?.name} (${formatFileSize(draft.media?.sizeBytes ?? 0)})`}
                </span>
              </p>
            )}

            {aiAnalyzing && (
              <div
                role="status"
                className="text-xs text-[#14532D] flex items-center gap-2 pt-0.5"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>Analizando imagen, audio y consignas con Gemini...</span>
              </div>
            )}

            {aiError && (
              <div
                role="alert"
                className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#991B1B]"
              >
                <span className="flex items-start gap-2 flex-1 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{aiError.message}</span>
                </span>
                {aiError.canUpload && (
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="min-h-[34px] px-3 rounded-md bg-white border border-[#FCA5A5] text-[#991B1B] font-semibold whitespace-nowrap"
                  >
                    Subir archivo
                  </button>
                )}
              </div>
            )}

            {aiNotice && (
              <div
                role="status"
                className="rounded-lg bg-[#E9F2EC] border border-[#C4D9CC] px-3.5 py-2 text-xs text-[#14532D] flex items-center gap-2"
              >
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{aiNotice}</span>
              </div>
            )}

            {detectedSegments.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-[#131B18]">
                  {detectedSegments.length === 1
                    ? 'Actividad detectada:'
                    : 'Actividades detectadas (elegí cuál aplicar a esta ficha):'}
                </p>
                <div className="space-y-2">
                  {detectedSegments.map((seg, idx) => {
                    const isApplied = appliedSegmentId === seg.id;
                    const platformLabel =
                      newMediaFile?.type.startsWith('video/') ||
                      (!removeExistingMedia && draft.media?.kind === 'video')
                        ? parsedUrl?.platform ?? 'Archivo local'
                        : parsedUrl?.platform ?? 'YouTube';
                    return (
                      <div
                        key={seg.id}
                        className={`rounded-lg border p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isApplied ? 'border-[#14532D]' : 'border-[#E0E5E2]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs text-[#66756F] font-mono tabular-nums">
                            {String(idx + 1).padStart(2, '0')} · {seg.startTime || '--:--'} –{' '}
                            {seg.endTime || '--:--'} · Confianza {seg.confidence}
                          </p>
                          <p className="text-sm font-semibold text-[#131B18] truncate">
                            {seg.title}
                          </p>
                          {seg.objective && (
                            <p className="text-xs text-[#43504B] line-clamp-1">{seg.objective}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => applySegmentToForm(seg, platformLabel, 'fill-empty')}
                            className="min-h-[36px] px-3 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-xs font-medium text-[#131B18] whitespace-nowrap"
                          >
                            Completar vacíos
                          </button>
                          <button
                            type="button"
                            onClick={() => applySegmentToForm(seg, platformLabel, 'replace')}
                            className="min-h-[36px] px-3 rounded-lg bg-[#14532D] hover:bg-[#0F4023] text-white text-xs font-medium whitespace-nowrap"
                          >
                            Aplicar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Tipo de recurso */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#43504B]">Tipo de recurso</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['ejercicio', 'enlace', 'imagen', 'video'] as ResourceKind[]).map((kind) => {
                const active = draft.resourceKind === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => updateField('resourceKind', kind)}
                    aria-pressed={active}
                    className={`min-h-[42px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#E9F2EC] border-[#14532D] text-[#14532D]'
                        : 'bg-white border-[#E0E5E2] text-[#43504B] hover:bg-[#F6F7F6]'
                    }`}
                  >
                    {RESOURCE_KIND_LABELS[kind]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Datos principales */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="lib-title" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Nombre del ejercicio o recurso
              </label>
              <input
                id="lib-title"
                type="text"
                required
                value={draft.title}
                onChange={(e) => updateField('title', e.target.value)}
                placeholder="Ej.: Rondo de presión tras pérdida"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="lib-objective" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Objetivo principal
              </label>
              <input
                id="lib-objective"
                type="text"
                value={draft.objective}
                onChange={(e) => updateField('objective', e.target.value)}
                placeholder="Qué busca mejorar o entrenar esta actividad"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="lib-description" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Descripción de la actividad
              </label>
              <textarea
                id="lib-description"
                rows={3}
                value={draft.description}
                onChange={(e) => updateField('description', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="lib-organization" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Organización y desarrollo
              </label>
              <textarea
                id="lib-organization"
                rows={3}
                value={draft.organization}
                onChange={(e) => updateField('organization', e.target.value)}
                placeholder="Reglas, consignas, variantes, tiempos de trabajo y pausa"
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>
          </div>

          {/* Parámetros de cancha */}
          <div className="pt-4 border-t border-[#EFF2F0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="lib-players" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Cantidad de jugadores
              </label>
              <input
                id="lib-players"
                type="text"
                value={draft.players}
                onChange={(e) => updateField('players', e.target.value)}
                placeholder="Ej.: 8 o 4 vs 4"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-age" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Edad o categoría
              </label>
              <input
                id="lib-age"
                type="text"
                value={draft.ageOrCategory}
                onChange={(e) => updateField('ageOrCategory', e.target.value)}
                placeholder="Ingresar si corresponde"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-duration" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Duración estimada
              </label>
              <input
                id="lib-duration"
                type="text"
                value={draft.duration}
                onChange={(e) => updateField('duration', e.target.value)}
                placeholder="Ej.: 15 min"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-materials" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Materiales necesarios
              </label>
              <input
                id="lib-materials"
                type="text"
                value={draft.materials}
                onChange={(e) => updateField('materials', e.target.value)}
                placeholder="Conos, petos, balones..."
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-intensity" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Intensidad
              </label>
              <input
                id="lib-intensity"
                type="text"
                value={draft.intensity}
                onChange={(e) => updateField('intensity', e.target.value)}
                placeholder="Baja, media, alta..."
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-space" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Espacio requerido
              </label>
              <input
                id="lib-space"
                type="text"
                value={draft.space}
                onChange={(e) => updateField('space', e.target.value)}
                placeholder="Ej.: 20 x 20 m"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>
          </div>

          {/* Enlace original + imagen o video propio */}
          <div className="pt-4 border-t border-[#EFF2F0] space-y-4">
            <div>
              <label htmlFor="lib-url" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Enlace original (YouTube, Instagram, TikTok, Facebook o web)
              </label>
              <input
                id="lib-url"
                type="text"
                value={draft.sourceUrl}
                onChange={(e) => updateField('sourceUrl', e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
              {parsedUrl && (
                <div className="mt-2.5 flex items-start gap-3 p-3 rounded-lg bg-[#F6F7F6] border border-[#E0E5E2]">
                  {parsedUrl.thumbnailUrl && (
                    <img
                      src={parsedUrl.thumbnailUrl}
                      alt="Miniatura de YouTube"
                      referrerPolicy="no-referrer"
                      className="w-24 h-16 rounded object-cover shrink-0 bg-[#0E1713]"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-xs text-[#43504B] space-y-1">
                    <p className="font-semibold text-[#131B18]">
                      Plataforma detectada: {parsedUrl.platform}
                    </p>
                    <p className="leading-relaxed">
                      {parsedUrl.thumbnailUrl
                        ? 'Vista previa disponible desde YouTube. El enlace original se conserva intacto.'
                        : 'No se descarga contenido protegido automáticamente. Se guarda el enlace original para consulta y podés completar los datos o subir una imagen de referencia.'}
                    </p>
                    <a
                      href={parsedUrl.normalizedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#14532D] font-medium hover:underline"
                    >
                      <span>Abrir enlace original</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <p className="text-sm font-medium text-[#131B18]">
                Imagen o video propio de referencia
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileChange(e, 'image')}
                  className="sr-only"
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  onChange={(e) => handleFileChange(e, 'video')}
                  className="sr-only"
                />

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
                  <span>Subir imagen</span>
                </button>

                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Film className="w-4 h-4 text-[#14532D]" aria-hidden="true" />
                  <span>Subir video propio</span>
                </button>

                {(newMediaFile || (!removeExistingMedia && draft.media)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewMediaFile(null);
                      setRemoveExistingMedia(true);
                    }}
                    className="min-h-[44px] px-3.5 rounded-lg border border-[#E0E5E2] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#991B1B] text-sm font-medium text-[#43504B] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span>Quitar archivo</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-[#66756F]">
                Los archivos se guardan en el almacenamiento de base local del navegador (IndexedDB), no en localStorage.
              </p>

              {newMediaFile && newMediaFile.size > SOFT_VIDEO_WARN_BYTES && (
                <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">
                  Este archivo pesa {formatFileSize(newMediaFile.size)}. Puede ocupar bastante espacio en el navegador; en etapas futuras se almacenará en la nube.
                </p>
              )}

              {activeMediaKind && activeMediaUrl && (
                <div className="rounded-xl border border-[#E0E5E2] overflow-hidden bg-[#0E1713]">
                  {activeMediaKind === 'image' ? (
                    <img
                      src={activeMediaUrl}
                      alt="Referencia visual del ejercicio"
                      className="w-full max-h-60 object-contain bg-[#F6F7F6]"
                    />
                  ) : (
                    <video
                      src={activeMediaUrl}
                      controls
                      preload="metadata"
                      className="w-full max-h-64 bg-black"
                    />
                  )}
                  <div className="px-3.5 py-2 bg-[#F6F7F6] border-t border-[#E0E5E2] flex items-center justify-between gap-2 text-xs text-[#43504B]">
                    <span className="truncate flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {newMediaFile ? newMediaFile.name : draft.media?.name}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {formatFileSize(
                        newMediaFile ? newMediaFile.size : (draft.media?.sizeBytes ?? 0)
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Detalles metodológicos opcionales (incluyendo marcas de tiempo) */}
          <div className="pt-4 border-t border-[#EFF2F0] space-y-4">
            <p className="text-sm font-medium text-[#131B18]">
              Marcas de tiempo, dosificación y consignas (opcional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Inicio del video (MM:SS)
                </label>
                <input
                  type="text"
                  value={draft.startTime ?? ''}
                  onChange={(e) => updateField('startTime', e.target.value)}
                  placeholder="00:00"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Fin del video (MM:SS)
                </label>
                <input
                  type="text"
                  value={draft.endTime ?? ''}
                  onChange={(e) => updateField('endTime', e.target.value)}
                  placeholder="02:00"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Series
                </label>
                <input
                  type="text"
                  value={draft.series ?? ''}
                  onChange={(e) => updateField('series', e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Repeticiones
                </label>
                <input
                  type="text"
                  value={draft.repetitions ?? ''}
                  onChange={(e) => updateField('repetitions', e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Tiempo de trabajo
                </label>
                <input
                  type="text"
                  value={draft.workTime ?? ''}
                  onChange={(e) => updateField('workTime', e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Pausas
                </label>
                <input
                  type="text"
                  value={draft.restTime ?? ''}
                  onChange={(e) => updateField('restTime', e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Objetivos secundarios
                </label>
                <input
                  type="text"
                  value={draft.secondaryObjectives ?? ''}
                  onChange={(e) => updateField('secondaryObjectives', e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Consignas
                </label>
                <textarea
                  rows={2}
                  value={draft.cues ?? ''}
                  onChange={(e) => updateField('cues', e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Variantes
                </label>
                <textarea
                  rows={2}
                  value={draft.variants ?? ''}
                  onChange={(e) => updateField('variants', e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Progresiones
                </label>
                <textarea
                  rows={2}
                  value={draft.progressions ?? ''}
                  onChange={(e) => updateField('progressions', e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Adaptaciones posibles
                </label>
                <textarea
                  rows={2}
                  value={draft.adaptations ?? ''}
                  onChange={(e) => updateField('adaptations', e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#CBD3CE] text-sm"
                />
              </div>
            </div>
          </div>

          {/* Categorías múltiples */}
          <div className="pt-4 border-t border-[#EFF2F0] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-[#131B18]">
                Categorías (podés seleccionar varias)
              </p>
              <span className="text-xs text-[#66756F] tabular-nums">
                {draft.categoryIds.length} seleccionadas
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => {
                const selected = draft.categoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    aria-pressed={selected}
                    className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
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

          {/* Etiquetas personalizadas */}
          <div className="pt-4 border-t border-[#EFF2F0] space-y-2.5">
            <label htmlFor="lib-tag-input" className="block text-sm font-medium text-[#131B18]">
              Etiquetas personalizadas
            </label>
            <div className="flex items-center gap-2">
              <input
                id="lib-tag-input"
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Ej.: pretemporada, 4v4, salida..."
                className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
              <button
                type="button"
                onClick={addTag}
                className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Agregar</span>
              </button>
            </div>
            {draft.tags.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {draft.tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="min-h-[34px] pl-3 pr-2 rounded-lg bg-[#EFF2F0] hover:bg-[#E0E5E2] text-xs font-medium text-[#131B18] inline-flex items-center gap-1.5"
                    aria-label={`Quitar etiqueta ${tag}`}
                  >
                    <span>{tag}</span>
                    <X className="w-3.5 h-3.5 text-[#66756F]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Autoría, estado y observaciones */}
          <div className="pt-4 border-t border-[#EFF2F0] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <p className="text-sm font-medium text-[#131B18] mb-2">Origen y autoría</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['original', 'adaptado', 'externo'] as AuthorshipType[]).map((type) => {
                  const active = draft.authorship === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => updateField('authorship', type)}
                      aria-pressed={active}
                      className={`min-h-[44px] px-3.5 rounded-lg border text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#E9F2EC] border-[#14532D] text-[#14532D]'
                          : 'bg-white border-[#CBD3CE] text-[#43504B] hover:bg-[#F6F7F6]'
                      }`}
                    >
                      {AUTHORSHIP_LABELS[type].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="lib-author" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Autor o fuente
              </label>
              <input
                id="lib-author"
                type="text"
                value={draft.authorOrSource}
                onChange={(e) => updateField('authorOrSource', e.target.value)}
                placeholder="Nombre del autor, libro o canal"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label htmlFor="lib-status" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Estado de utilización
              </label>
              <select
                id="lib-status"
                value={draft.status}
                onChange={(e) => updateField('status', e.target.value as ResourceStatus)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              >
                {(['pendiente', 'analizado', 'utilizado'] as ResourceStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {RESOURCE_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="lib-notes" className="block text-sm font-medium text-[#131B18] mb-1.5">
                Observaciones personales
              </label>
              <textarea
                id="lib-notes"
                rows={3}
                value={draft.notes}
                onChange={(e) => updateField('notes', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#14532D]"
              />
            </div>
          </div>
        </div>

        <footer className="px-5 sm:px-6 py-4 border-t border-[#E0E5E2] bg-[#F6F7F6] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#43504B]"
          >
            Cancelar
          </button>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Guardando...' : isEditing ? 'Guardar cambios' : 'Guardar en biblioteca'}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}
