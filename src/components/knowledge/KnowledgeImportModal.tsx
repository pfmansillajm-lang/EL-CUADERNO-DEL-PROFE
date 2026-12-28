import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  FileUp,
  Info,
  Loader2,
  NotebookPen,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ELABORATED_SUBTYPE_LABELS,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  KnowledgeGroup,
  ORIGINAL_SUBTYPE_LABELS,
  DocumentSubtype,
} from '../../types/knowledge';
import {
  extractDocumentTextOnServer,
  ExtractedDocumentResult,
  KnowledgeApiError,
} from '../../services/knowledgeClient';
import {
  knowledgeRepository,
  sha256Text,
  splitPlainTextIntoChunks,
} from '../../services/knowledgeRepository';
import { saveCloudDocument } from '../../services/cloudKnowledgeRepository';
import {
  APP_DRIVE_FOLDER_NAME,
  ensureAppDriveFolder,
  uploadFileToDrive,
} from '../../services/googleDriveClient';
import {
  classifyBibliographyUrl,
  fetchAndExtractFromUrl,
  INDEX_STATUS_LABELS,
  URL_SOURCE_TYPE_LABELS,
  UrlExtractedDocumentResult,
  UrlImportError,
} from '../../services/knowledgeUrlHelper';

export type ImportModalMode = 'standard' | 'notebooklm';

interface StagedFileItem {
  localId: string;
  file: File;
  status: 'processing' | 'ready' | 'duplicate' | 'error';
  extracted?: ExtractedDocumentResult;
  duplicateOf?: KnowledgeDocument;
  error?: string;
  errorInfo?: KnowledgeApiError;
  overrideTitle: string;
  overrideSubtype: DocumentSubtype;
}

interface KnowledgeImportModalProps {
  mode: ImportModalMode;
  ownerId: string;
  cloudUid?: string | null;
  driveAccessToken?: string | null;
  onRenewToken?: () => Promise<string | null>;
  existingDocuments: KnowledgeDocument[];
  folders: KnowledgeFolder[];
  categories: KnowledgeCategory[];
  defaultFolderId?: string | null;
  onClose: () => void;
  onSaved: (docs: KnowledgeDocument[]) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildFolderLabel(folder: KnowledgeFolder, all: KnowledgeFolder[]): string {
  const parts: string[] = [folder.name];
  let curr = folder;
  let guard = 0;
  while (curr.parentId && guard < 6) {
    const parent = all.find((f) => f.id === curr.parentId);
    if (!parent) break;
    parts.unshift(parent.name);
    curr = parent;
    guard += 1;
  }
  return parts.join(' / ');
}

export function KnowledgeImportModal({
  mode,
  ownerId,
  cloudUid = null,
  driveAccessToken = null,
  onRenewToken,
  existingDocuments,
  folders,
  categories,
  defaultFolderId = null,
  onClose,
  onSaved,
}: KnowledgeImportModalProps) {
  const isNotebookMode = mode === 'notebooklm';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [group, setGroup] = useState<KnowledgeGroup>(
    isNotebookMode ? 'elaborado' : 'original'
  );
  const [subtype, setSubtype] = useState<DocumentSubtype>(
    isNotebookMode ? 'resumen-notebooklm' : 'documento-pdf'
  );

  // Batch / file staging
  const [inputMode, setInputMode] = useState<'files' | 'manual'>('files');
  const [stagedFiles, setStagedFiles] = useState<StagedFileItem[]>([]);

  // Common metadata
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [year, setYear] = useState('');
  const [publisher, setPublisher] = useState('');
  const [sport, setSport] = useState('Fútbol');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notebookLmOrigin, setNotebookLmOrigin] = useState('');
  const [folderId, setFolderId] = useState<string>(defaultFolderId ?? '');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [tagsInput, setTagsInput] = useState('');
  const [relatedDocumentIds, setRelatedDocumentIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [manualText, setManualText] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [saveOriginalToDrive, setSaveOriginalToDrive] = useState(Boolean(driveAccessToken));
  const [urlStage, setUrlStage] = useState<'idle' | 'extracting' | 'extracted' | 'indexing'>('idle');
  const [urlExtracted, setUrlExtracted] = useState<UrlExtractedDocumentResult | null>(null);
  const [urlExtractedFor, setUrlExtractedFor] = useState('');
  const [urlError, setUrlError] = useState<UrlImportError | null>(null);

  const detectedUrlInfo = useMemo(
    () => (sourceUrl.trim() ? classifyBibliographyUrl(sourceUrl) : null),
    [sourceUrl]
  );

  const handleExtractFromUrl = async () => {
    const trimmedUrl = sourceUrl.trim();
    if (!trimmedUrl) {
      setErrorMsg('Ingresá primero la dirección URL que querés procesar.');
      return;
    }
    setErrorMsg('');
    setUrlError(null);
    setUrlExtracted(null);
    setUrlStage('extracting');
    try {
      const result = await fetchAndExtractFromUrl({
        url: trimmedUrl,
        driveAccessToken,
        onRenewToken,
        onStage: (stage) => setUrlStage(stage),
      });
      setUrlExtracted(result);
      setUrlExtractedFor(trimmedUrl);
      if (!title.trim() && result.suggestedTitle) {
        setTitle(result.suggestedTitle);
      }
      if (!author.trim() && result.suggestedAuthor) {
        setAuthor(result.suggestedAuthor);
      }
      if (group === 'original' && result.sourceType === 'web' && subtype === 'documento-pdf') {
        setSubtype('enlace-web');
      }
      setUrlStage('extracted');
    } catch (err) {
      setUrlStage('idle');
      if (err instanceof UrlImportError) {
        setUrlError(err);
      } else {
        setUrlError(
          new UrlImportError({
            code: 'EXTRACTION_ERROR',
            status: 'extraction-error',
            sourceType: detectedUrlInfo?.sourceType ?? 'web',
            message: err instanceof Error ? err.message : 'No se pudo procesar el enlace.',
          })
        );
      }
    }
  };

  const subtypeOptions = useMemo(
    () =>
      group === 'original'
        ? Object.entries(ORIGINAL_SUBTYPE_LABELS)
        : Object.entries(ELABORATED_SUBTYPE_LABELS),
    [group]
  );

  const originalDocs = useMemo(
    () => existingDocuments.filter((d) => d.group === 'original'),
    [existingDocuments]
  );

  const relatedCandidates = useMemo(
    () => (isNotebookMode ? originalDocs : existingDocuments),
    [existingDocuments, isNotebookMode, originalDocs]
  );

  const folderOptions = useMemo(
    () =>
      folders
        .map((f) => ({ id: f.id, label: buildFolderLabel(f, folders) }))
        .sort((a, b) => a.label.localeCompare(b.label, 'es')),
    [folders]
  );

  const handleGroupChange = (nextGroup: KnowledgeGroup) => {
    setGroup(nextGroup);
    setSubtype(
      nextGroup === 'original'
        ? 'documento-pdf'
        : isNotebookMode
          ? 'resumen-notebooklm'
          : 'apunte-personal'
    );
  };

  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const toggleRelated = (docId: string) => {
    setRelatedDocumentIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const processStagedItem = async (
    item: Pick<StagedFileItem, 'localId' | 'file'>,
    isSingleFile: boolean
  ) => {
    try {
      const extracted = await extractDocumentTextOnServer(item.file);
      const dup = existingDocuments.find(
        (doc) =>
          doc.contentHash === extracted.sha256 ||
          doc.file?.sha256 === extracted.sha256
      );
      setStagedFiles((prev) =>
        prev.map((row) =>
          row.localId === item.localId
            ? {
                ...row,
                status: dup ? 'duplicate' : 'ready',
                extracted,
                duplicateOf: dup,
                error: undefined,
                errorInfo: undefined,
                overrideTitle: extracted.suggestedTitle || row.overrideTitle,
              }
            : row
        )
      );
      if (isSingleFile && !title.trim() && extracted.suggestedTitle) {
        setTitle(extracted.suggestedTitle);
      }
    } catch (err) {
      const apiErr = err instanceof KnowledgeApiError ? err : undefined;
      const message =
        err instanceof Error ? err.message : 'No se pudo procesar este archivo.';
      setStagedFiles((prev) =>
        prev.map((row) =>
          row.localId === item.localId
            ? {
                ...row,
                status: 'error',
                error: message,
                errorInfo: apiErr,
              }
            : row
        )
      );
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg('');
    const files = Array.from(fileList);

    const placeholders: StagedFileItem[] = files.map((file, idx) => ({
      localId: `stage-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      status: 'processing',
      overrideTitle: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
      overrideSubtype: subtype,
    }));

    setStagedFiles((prev) => [...prev, ...placeholders]);

    for (const item of placeholders) {
      await processStagedItem(item, files.length === 1);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRetryStaged = async (item: StagedFileItem) => {
    setStagedFiles((prev) =>
      prev.map((row) =>
        row.localId === item.localId
          ? { ...row, status: 'processing', error: undefined, errorInfo: undefined }
          : row
      )
    );
    await processStagedItem(item, stagedFiles.length === 1);
  };

  const removeStaged = (localId: string) => {
    setStagedFiles((prev) => prev.filter((item) => item.localId !== localId));
  };

  const updateStagedTitle = (localId: string, nextTitle: string) => {
    setStagedFiles((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, overrideTitle: nextTitle } : item
      )
    );
  };

  const updateStagedSubtype = (localId: string, nextSubtype: DocumentSubtype) => {
    setStagedFiles((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, overrideSubtype: nextSubtype } : item
      )
    );
  };

  const isProcessingAny = stagedFiles.some((f) => f.status === 'processing');
  const readyFiles = stagedFiles.filter((f) => f.status === 'ready');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (isProcessingAny) {
      setErrorMsg('Esperá a que termine el procesamiento de los archivos.');
      return;
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const nowIso = new Date().toISOString();

    if (inputMode === 'files') {
      if (readyFiles.length === 0) {
        setErrorMsg(
          stagedFiles.some((f) => f.status === 'duplicate')
            ? 'Los archivos seleccionados ya existen en tu biblioteca (duplicados detectados).'
            : 'Adjuntá al menos un archivo compatible (PDF, DOCX, TXT o Markdown).'
        );
        return;
      }

      setSaving(true);
      try {
        const savedDocs: KnowledgeDocument[] = [];
        let appDriveFolderId: string | undefined;
        if (cloudUid && saveOriginalToDrive && driveAccessToken) {
          const appFolder = await ensureAppDriveFolder({ accessToken: driveAccessToken });
          appDriveFolderId = appFolder.id;
        }

        for (const item of readyFiles) {
          const ext = item.extracted!;
          const finalTitle =
            readyFiles.length === 1 && title.trim()
              ? title.trim()
              : item.overrideTitle.trim() || ext.suggestedTitle || item.file.name;

          let driveMeta: Partial<KnowledgeDocument> = {};
          if (cloudUid && saveOriginalToDrive && driveAccessToken && appDriveFolderId) {
            const uploaded = await uploadFileToDrive({
              accessToken: driveAccessToken,
              file: item.file,
              folderId: appDriveFolderId,
            });
            driveMeta = {
              storageBackend: 'drive',
              driveFileId: uploaded.id,
              driveFileName: uploaded.name,
              driveMimeType: uploaded.mimeType,
              driveWebViewLink: uploaded.webViewLink,
              driveModifiedTime: uploaded.modifiedTime,
              driveSizeBytes: uploaded.sizeBytes || item.file.size,
            };
          }

          const doc: KnowledgeDocument = {
            id: '',
            ownerId: cloudUid || ownerId,
            group,
            subtype: readyFiles.length === 1 ? subtype : item.overrideSubtype,
            title: finalTitle,
            author:
              author.trim() ||
              (group === 'elaborado' && isNotebookMode
                ? 'Resumen importado de NotebookLM'
                : ''),
            year: year.trim(),
            publisher: publisher.trim(),
            sport: sport.trim() || 'Fútbol',
            sourceUrl: sourceUrl.trim() || driveMeta.driveWebViewLink || '',
            notebookLmOrigin: isNotebookMode ? notebookLmOrigin.trim() : notebookLmOrigin.trim(),
            importedFromNotebookLmAt: isNotebookMode ? nowIso : undefined,
            folderId: folderId || null,
            categoryIds: selectedCategoryIds,
            tags,
            relatedDocumentIds,
            notes: notes.trim(),
            file: null,
            pages: ext.pages,
            plainText: ext.plainText,
            hasRealPagination: ext.hasRealPagination,
            contentHash: ext.sha256,
            version: 1,
            previousVersions: [],
            storageBackend: cloudUid
              ? driveMeta.driveFileId
                ? 'drive'
                : 'cloud-indexed'
              : 'local',
            extractionWarning: ext.warning,
            ...driveMeta,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          const saved = cloudUid
            ? await saveCloudDocument(cloudUid, doc, {
                pages: ext.pages,
                replaceChunks: true,
              })
            : await knowledgeRepository.saveDocument(doc, {
                originalFile: item.file,
                originalFileName: ext.fileName,
                originalMimeType: ext.mimeType,
                fileSha256: ext.sha256,
              });
          savedDocs.push(saved);
        }

        onSaved(savedDocs);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'No se pudieron guardar los documentos.'
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    // Modo manual / pegar resumen o enlace
    const trimmedUrl = sourceUrl.trim();
    const trimmedManual = manualText.trim();
    if (!title.trim() && !urlExtracted?.suggestedTitle) {
      setErrorMsg('Ingresá un título para el documento o apunte.');
      return;
    }
    if (!trimmedManual && !trimmedUrl && !notes.trim()) {
      setErrorMsg('Ingresá el contenido del apunte, observaciones o un enlace de origen.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      let resolvedUrlResult: UrlExtractedDocumentResult | null =
        urlExtracted && urlExtractedFor === trimmedUrl ? urlExtracted : null;
      let resolvedWarning: string | undefined = resolvedUrlResult?.warning;

      // Si el usuario pegó una URL sin texto manual y no presionó "Extraer", intentamos extraer automáticamente
      if (!trimmedManual && trimmedUrl && !resolvedUrlResult) {
        setUrlStage('extracting');
        setUrlError(null);
        try {
          resolvedUrlResult = await fetchAndExtractFromUrl({
            url: trimmedUrl,
            driveAccessToken,
            onRenewToken,
            onStage: (stage) => setUrlStage(stage),
          });
          setUrlExtracted(resolvedUrlResult);
          setUrlExtractedFor(trimmedUrl);
          resolvedWarning = resolvedUrlResult.warning;
        } catch (err) {
          setUrlStage('idle');
          if (err instanceof UrlImportError) {
            setUrlError(err);
            resolvedWarning = err.toWarningString();
          } else {
            const fallbackErr = new UrlImportError({
              code: 'EXTRACTION_ERROR',
              status: 'extraction-error',
              sourceType: detectedUrlInfo?.sourceType ?? 'web',
              message:
                err instanceof Error ? err.message : 'No se pudo extraer contenido del enlace.',
            });
            setUrlError(fallbackErr);
            resolvedWarning = fallbackErr.toWarningString();
          }
        }
      }

      const finalTitle = title.trim() || resolvedUrlResult?.suggestedTitle || 'Fuente sin título';
      const finalAuthor =
        author.trim() ||
        resolvedUrlResult?.suggestedAuthor ||
        (group === 'elaborado' && isNotebookMode
          ? 'Resumen importado de NotebookLM'
          : '');

      const hasManualText = trimmedManual.length > 0;
      const pages = hasManualText
        ? splitPlainTextIntoChunks(trimmedManual)
        : resolvedUrlResult?.pages ?? [];
      const plainText = hasManualText
        ? trimmedManual
        : resolvedUrlResult?.plainText ?? '';
      const hasRealPagination = hasManualText
        ? false
        : Boolean(resolvedUrlResult?.hasRealPagination);

      const contentHash =
        !hasManualText && resolvedUrlResult?.sha256
          ? resolvedUrlResult.sha256
          : await sha256Text([finalTitle, plainText, trimmedUrl].join('|'));

      const duplicate = existingDocuments.find((d) => d.contentHash === contentHash);
      if (duplicate) {
        setErrorMsg(`Ya existe un documento idéntico registrado como «${duplicate.title}».`);
        setSaving(false);
        setUrlStage('idle');
        return;
      }

      if (pages.length > 0) {
        setUrlStage('indexing');
      }

      const doc: KnowledgeDocument = {
        id: '',
        ownerId,
        group,
        subtype:
          !hasManualText &&
          group === 'original' &&
          resolvedUrlResult?.sourceType === 'web' &&
          subtype === 'documento-pdf'
            ? 'enlace-web'
            : subtype,
        title: finalTitle,
        author: finalAuthor,
        year: year.trim(),
        publisher: publisher.trim(),
        sport: sport.trim() || 'Fútbol',
        sourceUrl: trimmedUrl,
        notebookLmOrigin: notebookLmOrigin.trim(),
        importedFromNotebookLmAt: isNotebookMode ? nowIso : undefined,
        folderId: folderId || null,
        categoryIds: selectedCategoryIds,
        tags,
        relatedDocumentIds,
        notes: notes.trim(),
        file: null,
        pages,
        plainText,
        hasRealPagination,
        contentHash,
        version: 1,
        previousVersions: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        extractionWarning: resolvedWarning,
        driveFileId: resolvedUrlResult?.viaDriveOAuth ? resolvedUrlResult.driveFileId : undefined,
        driveWebViewLink:
          resolvedUrlResult?.viaDriveOAuth && resolvedUrlResult.finalUrl
            ? resolvedUrlResult.finalUrl
            : undefined,
      };

      const saved = cloudUid
        ? await saveCloudDocument(
            cloudUid,
            { ...doc, ownerId: cloudUid, storageBackend: 'cloud-indexed' },
            { pages, replaceChunks: true }
          )
        : await knowledgeRepository.saveDocument(doc);
      onSaved([saved]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar el registro.');
    } finally {
      setSaving(false);
      setUrlStage('idle');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0E1713]/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] sm:rounded-xl rounded-t-2xl border border-[#E0E5E2] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E0E5E2] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="import-modal-title"
              className="font-display text-lg font-semibold text-[#131B18] flex items-center gap-2"
            >
              {isNotebookMode ? (
                <NotebookPen className="w-5 h-5 text-[#7A4F0B] shrink-0" />
              ) : (
                <BookOpen className="w-5 h-5 text-[#14532D] shrink-0" />
              )}
              {isNotebookMode
                ? 'Importar desde NotebookLM'
                : 'Incorporar documento o apunte'}
            </h2>
            <p className="text-xs text-[#66756F] mt-0.5">
              {isNotebookMode
                ? 'Cargá archivos exportados o pegá resúmenes de tus cuadernos preservando el vínculo con las fuentes originales.'
                : 'Distinguí siempre entre fuentes originales (libros, artículos, PDFs) y conocimiento elaborado (apuntes, síntesis, guías).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {isNotebookMode && (
            <div className="rounded-lg border border-[#EADBBF] bg-[#FAF5EB] p-3.5 flex items-start gap-3">
              <Info className="w-4 h-4 text-[#7A4F0B] shrink-0 mt-0.5" />
              <div className="text-xs text-[#5B3B08] leading-relaxed space-y-1">
                <p className="font-medium">
                  Sin conexión directa automática con Google NotebookLM
                </p>
                <p>
                  Actualmente no existe una API pública oficial para sincronizar cuadernos de
                  NotebookLM automáticamente. Para importar tus materiales, exportalos como{' '}
                  <strong>PDF, DOCX, TXT o Markdown</strong> (Google Docs también permite
                  descargar en esos formatos) o pegá el resumen manualmente. La arquitectura del
                  repositorio queda preparada para integrar una conexión oficial si Google la
                  habilita.
                </p>
              </div>
            </div>
          )}

          {/* Tipo de contenido: Original vs Elaborado */}
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleGroupChange('original')}
              className={`text-left p-3.5 rounded-lg border transition-colors min-h-[44px] ${
                group === 'original'
                  ? 'border-[#14532D] bg-[#E9F2EC]'
                  : 'border-[#E0E5E2] bg-white hover:bg-[#F6F7F6]'
              }`}
            >
              <p className="text-xs font-semibold text-[#14532D]">A. Fuente original</p>
              <p className="text-xs text-[#43504B] mt-0.5">
                Libros, artículos científicos, investigaciones, manuales técnicos, PDFs o enlaces.
              </p>
            </button>
            <button
              type="button"
              onClick={() => handleGroupChange('elaborado')}
              className={`text-left p-3.5 rounded-lg border transition-colors min-h-[44px] ${
                group === 'elaborado'
                  ? 'border-[#7A4F0B] bg-[#FAF5EB]'
                  : 'border-[#E0E5E2] bg-white hover:bg-[#F6F7F6]'
              }`}
            >
              <p className="text-xs font-semibold text-[#7A4F0B]">B. Conocimiento elaborado</p>
              <p className="text-xs text-[#43504B] mt-0.5">
                Apuntes personales, resúmenes de NotebookLM, guías de estudio o síntesis propias.
              </p>
            </button>
          </div>

          {/* Selector de carga: archivos vs manual */}
          <div className="flex border-b border-[#E0E5E2] gap-6">
            <button
              type="button"
              onClick={() => setInputMode('files')}
              className={`pb-2.5 text-sm font-medium border-b-2 transition-colors min-h-[44px] ${
                inputMode === 'files'
                  ? 'border-[#14532D] text-[#14532D]'
                  : 'border-transparent text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              Subir archivos (uno o varios)
            </button>
            <button
              type="button"
              onClick={() => setInputMode('manual')}
              className={`pb-2.5 text-sm font-medium border-b-2 transition-colors min-h-[44px] ${
                inputMode === 'manual'
                  ? 'border-[#14532D] text-[#14532D]'
                  : 'border-transparent text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              {isNotebookMode ? 'Pegar resumen manual' : 'Ficha manual o enlace'}
            </button>
          </div>

          {inputMode === 'files' ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFilesSelected(e.dataTransfer.files);
                }}
                className="rounded-lg border border-dashed border-[#BFC9C3] bg-[#F6F7F6] px-4 py-6 text-center"
              >
                <FileUp className="w-6 h-6 text-[#14532D] mx-auto mb-2" />
                <p className="text-sm font-medium text-[#131B18]">
                  Seleccioná o arrastrá uno o varios documentos
                </p>
                <p className="text-xs text-[#66756F] mt-1">
                  Formatos compatibles: PDF, DOCX, TXT, Markdown (.md), CSV · Máximo 25 MB por
                  archivo.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.markdown,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 px-4 py-2 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] transition-colors"
                >
                  Elegir archivos
                </button>
              </div>

              {cloudUid && driveAccessToken && (
                <label className="flex items-start gap-2.5 rounded-lg border border-[#CFE0D5] bg-[#F5FAF7] px-3.5 py-2.5 text-xs text-[#14532D] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveOriginalToDrive}
                    onChange={(e) => setSaveOriginalToDrive(e.target.checked)}
                    className="mt-0.5 accent-[#14532D]"
                  />
                  <span>
                    <strong>Guardar también el archivo original en mi Google Drive</strong> (carpeta{' '}
                    <span className="font-mono">{APP_DRIVE_FOLDER_NAME}</span>) para acceder desde
                    computadora, tablet o teléfono.
                  </span>
                </label>
              )}

              {stagedFiles.length > 0 && (
                <div className="divide-y divide-[#E0E5E2] border border-[#E0E5E2] rounded-lg bg-white">
                  {stagedFiles.map((item) => (
                    <div key={item.localId} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {item.status === 'processing' && (
                            <Loader2 className="w-4 h-4 text-[#14532D] animate-spin shrink-0 mt-0.5" />
                          )}
                          {item.status === 'ready' && (
                            <CheckCircle2 className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
                          )}
                          {item.status === 'duplicate' && (
                            <AlertTriangle className="w-4 h-4 text-[#9A5B00] shrink-0 mt-0.5" />
                          )}
                          {item.status === 'error' && (
                            <AlertTriangle className="w-4 h-4 text-[#9E2A2B] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#131B18] truncate">
                              {item.file.name}
                            </p>
                            <p className="text-xs text-[#66756F] font-mono tabular-nums">
                              {formatBytes(item.file.size)}
                              {item.extracted &&
                                ` · ${item.extracted.pageCount} ${
                                  item.extracted.hasRealPagination ? 'pág.' : 'secc.'
                                }`}
                              {item.extracted?.extractionSource === 'browser-local' &&
                                ' · extracción local en navegador'}
                              {item.extracted?.extractionSource === 'server' &&
                                ' · servidor'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStaged(item.localId)}
                          aria-label="Quitar archivo"
                          className="p-1.5 text-[#66756F] hover:text-[#9E2A2B] transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {item.status === 'ready' &&
                        item.extracted?.extractionSource === 'browser-local' &&
                        item.extracted.fallbackReason && (
                          <p className="text-[11px] text-[#43504B] bg-[#F1F4F2] border border-[#E0E5E2] rounded px-2.5 py-1.5">
                            El texto se extrajo directamente en tu navegador porque el
                            endpoint <span className="font-mono">/api/bibliography/extract-text</span>{' '}
                            no respondió ({item.extracted.fallbackReason}).
                          </p>
                        )}

                      {item.status === 'duplicate' && item.duplicateOf && (
                        <p className="text-xs text-[#7A4F0B] bg-[#FAF5EB] border border-[#EADBBF] rounded px-2.5 py-1.5">
                          Archivo duplicado: coincide exactamente (SHA-256) con «
                          {item.duplicateOf.title}». No se volverá a importar.
                        </p>
                      )}
                      {item.status === 'error' && item.error && (
                        <div className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded px-3 py-2 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium leading-snug">{item.error}</p>
                            <button
                              type="button"
                              onClick={() => void handleRetryStaged(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E5B8B8] bg-white text-[#9E2A2B] hover:bg-[#FAF0F0] shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Reintentar
                            </button>
                          </div>
                          {item.errorInfo && (
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] font-mono text-[#7A2021] pt-1 border-t border-[#F2D1D1]">
                              <div>
                                <dt className="inline font-semibold">Estado HTTP: </dt>
                                <dd className="inline">
                                  {item.errorInfo.status ?? 'sin respuesta'}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold">Contenido: </dt>
                                <dd className="inline">{item.errorInfo.contentType}</dd>
                              </div>
                              <div className="sm:col-span-2 truncate">
                                <dt className="inline font-semibold">Servicio: </dt>
                                <dd className="inline">
                                  {item.errorInfo.service} ({item.errorInfo.endpoint})
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold">Código: </dt>
                                <dd className="inline">{item.errorInfo.code}</dd>
                              </div>
                              {item.errorInfo.detail && (
                                <div className="sm:col-span-2 break-words">
                                  <dt className="inline font-semibold">Detalle: </dt>
                                  <dd className="inline">{item.errorInfo.detail}</dd>
                                </div>
                              )}
                            </dl>
                          )}
                        </div>
                      )}
                      {item.status === 'ready' && item.extracted?.warning && (
                        <p className="text-xs text-[#7A4F0B] bg-[#FAF5EB] border border-[#EADBBF] rounded px-2.5 py-1.5">
                          {item.extracted.warning}
                        </p>
                      )}
                      {item.status === 'ready' && readyFiles.length > 1 && (
                        <div className="grid sm:grid-cols-2 gap-2 pt-1">
                          <input
                            type="text"
                            value={item.overrideTitle}
                            onChange={(e) => updateStagedTitle(item.localId, e.target.value)}
                            placeholder="Título del documento"
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                          />
                          <select
                            value={item.overrideSubtype}
                            onChange={(e) =>
                              updateStagedSubtype(
                                item.localId,
                                e.target.value as DocumentSubtype
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                          >
                            {subtypeOptions.map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-lg border border-[#E0E5E2] bg-[#F6F7F6] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#131B18]">
                    Enlace de la fuente (PDF público, artículo web, Google Drive o Docs)
                  </label>
                  {detectedUrlInfo?.isValid && (
                    <span className="text-[11px] font-medium text-[#14532D]">
                      Detectado: {URL_SOURCE_TYPE_LABELS[detectedUrlInfo.sourceType]}
                    </span>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSourceUrl(next);
                      if (next.trim() !== urlExtractedFor) {
                        setUrlExtracted(null);
                        setUrlError(null);
                        setUrlStage('idle');
                      }
                    }}
                    placeholder="https://..."
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                  />
                  <button
                    type="button"
                    disabled={urlStage === 'extracting' || urlStage === 'indexing' || !sourceUrl.trim()}
                    onClick={() => void handleExtractFromUrl()}
                    className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[#14532D] bg-white text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    {urlStage === 'extracting' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {urlStage === 'extracting'
                      ? INDEX_STATUS_LABELS.extracting
                      : 'Extraer contenido del enlace'}
                  </button>
                </div>

                {urlStage === 'extracting' && (
                  <p className="text-xs text-[#43504B] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14532D]" />
                    {INDEX_STATUS_LABELS.extracting}...
                  </p>
                )}

                {urlStage === 'indexing' && (
                  <p className="text-xs text-[#43504B] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#14532D]" />
                    {INDEX_STATUS_LABELS.indexing}...
                  </p>
                )}

                {urlExtracted && urlExtractedFor === sourceUrl.trim() && urlStage !== 'indexing' && (
                  <div className="rounded-lg border border-[#BFD8C7] bg-[#E9F2EC] px-3 py-2 text-xs text-[#14532D] space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {INDEX_STATUS_LABELS.extracted} · {URL_SOURCE_TYPE_LABELS[urlExtracted.sourceType]}
                      {urlExtracted.viaDriveOAuth ? ' (vía tu cuenta de Google Drive)' : ''}
                    </p>
                    <p className="font-mono tabular-nums text-[11px] text-[#14532D]/90">
                      {urlExtracted.pageCount}{' '}
                      {urlExtracted.hasRealPagination ? 'páginas reales' : 'secciones'} ·{' '}
                      {urlExtracted.plainText.length.toLocaleString('es-AR')} caracteres listos para indexar
                    </p>
                  </div>
                )}

                {urlError && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                      urlError.status === 'manual-required'
                        ? 'border-[#EADBBF] bg-[#FAF5EB] text-[#5B3B08]'
                        : 'border-[#F2D1D1] bg-[#FDF2F2] text-[#9E2A2B]'
                    }`}
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {INDEX_STATUS_LABELS[urlError.status]}
                    </p>
                    <p>{urlError.message}</p>
                    {urlError.suggestion && (
                      <p className="opacity-90">Sugerencia: {urlError.suggestion}</p>
                    )}
                    <p className="text-[11px] opacity-80 pt-0.5">
                      Si guardás igualmente la ficha, quedará marcada como «
                      {INDEX_STATUS_LABELS[urlError.status]}» y no se mostrará como lista para IA.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Título *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    isNotebookMode
                      ? 'Ej: Resumen pretemporada — Control de carga'
                      : 'Se completa automáticamente si el enlace aporta título'
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  {isNotebookMode
                    ? 'Texto o resumen copiado de NotebookLM'
                    : 'Texto manual adicional (opcional si ya extrajiste desde el enlace)'}
                </label>
                <textarea
                  rows={5}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="Pegá aquí el contenido si el enlace requiere inicio de sesión o preferís cargar un resumen propio..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>
          )}

          {/* Metadatos principales */}
          <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#E0E5E2]">
            {(inputMode === 'files' && readyFiles.length <= 1) && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Título
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Se completa automáticamente desde el archivo si queda vacío"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Tipo de documento
              </label>
              <select
                value={subtype}
                onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                {subtypeOptions.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                {isNotebookMode ? 'Cuaderno de origen en NotebookLM' : 'Cuaderno NotebookLM (si aplica)'}
              </label>
              <input
                type="text"
                value={notebookLmOrigin}
                onChange={(e) => setNotebookLmOrigin(e.target.value)}
                placeholder="Ej: Cuaderno Fuerza Fútbol 2026"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Autor o autores
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder={
                  group === 'elaborado'
                    ? 'Ej: Apuntes propios / Prof. Juan Manuel Mansilla'
                    : 'Ej: Nombre del autor'
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">Año</label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="2024"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] font-mono focus:outline-none focus:border-[#14532D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Deporte
                </label>
                <input
                  type="text"
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Editorial / revista / institución
              </label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Carpeta de destino
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="">Sin carpeta (raíz)</option>
                {folderOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {inputMode === 'files' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1">
                  Enlace de origen (opcional)
                </label>
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1.5">
                Categorías temáticas
              </label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const active = selectedCategoryIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                        active
                          ? 'bg-[#14532D] text-white border-[#14532D]'
                          : 'bg-white text-[#43504B] border-[#E0E5E2] hover:border-[#14532D]'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Etiquetas (separadas por coma)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Ej: pretemporada, rsa, fuerza excéntrica"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>

            {relatedCandidates.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#43504B] mb-1.5">
                  {isNotebookMode
                    ? 'Fuentes originales relacionadas con este resumen'
                    : 'Vincular con otros documentos o apuntes'}
                </label>
                <div className="max-h-36 overflow-y-auto border border-[#E0E5E2] rounded-lg divide-y divide-[#E0E5E2]">
                  {relatedCandidates.map((cand) => {
                    const checked = relatedDocumentIds.includes(cand.id);
                    return (
                      <label
                        key={cand.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[#F6F7F6] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRelated(cand.id)}
                          className="accent-[#14532D]"
                        />
                        <FileText className="w-3.5 h-3.5 text-[#66756F] shrink-0" />
                        <span className="truncate font-medium text-[#131B18]">
                          {cand.title}
                        </span>
                        {cand.author && (
                          <span className="text-[#66756F] truncate">— {cand.author}</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Observaciones personales
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Aplicabilidad práctica, dudas pendientes o criterio personal..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E2A2B]">
              {errorMsg}
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E0E5E2] bg-[#F6F7F6] flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-[#66756F] hidden sm:block">
            {cloudUid
              ? saveOriginalToDrive && driveAccessToken
                ? `Los originales se guardarán en tu Google Drive (${APP_DRIVE_FOLDER_NAME}) y el índice en tu cuenta privada.`
                : 'El índice y metadatos se sincronizarán en tu biblioteca privada en la nube.'
              : 'Los archivos originales se guardan de forma privada en este dispositivo sin alteraciones.'}
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[44px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#43504B] hover:bg-[#F1F4F2] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || isProcessingAny || urlStage === 'extracting'}
              onClick={(e) => void handleSubmit(e as unknown as React.FormEvent)}
              className="px-4 py-2 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] disabled:opacity-50 transition-colors flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving && urlStage === 'extracting'
                ? INDEX_STATUS_LABELS.extracting
                : saving && urlStage === 'indexing'
                ? INDEX_STATUS_LABELS.indexing
                : inputMode === 'files' && readyFiles.length > 1
                ? `Guardar ${readyFiles.length} documentos`
                : 'Guardar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
