import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileUp,
  History,
  Link2,
  Loader2,
  NotebookPen,
  Pencil,
  RefreshCw,
  ScanText,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import {
  ALL_SUBTYPE_LABELS,
  DocumentSubtype,
  ELABORATED_SUBTYPE_LABELS,
  KNOWLEDGE_GROUP_LABELS,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  ORIGINAL_SUBTYPE_LABELS,
} from '../../types/knowledge';
import { knowledgeRepository } from '../../services/knowledgeRepository';
import {
  extractDocumentTextOnServer,
  KnowledgeApiError,
} from '../../services/knowledgeClient';
import {
  deleteCloudDocument,
  loadDocumentPages,
  saveCloudDocument,
} from '../../services/cloudKnowledgeRepository';
import {
  DriveApiError,
} from '../../services/googleDriveClient';
import {
  DriveLargeDocError,
  extractDriveIdFromDoc,
  getDriveCheckpoint,
  processDriveDocumentInBatches,
  ProcessDriveDocProgress,
} from '../../services/driveLargeDocClient';
import {
  fetchAndExtractFromUrl,
  getDocumentIndexStatus,
  INDEX_STATUS_LABELS,
  stripStatusWarningPrefix,
  UrlImportError,
} from '../../services/knowledgeUrlHelper';

interface KnowledgeDocDetailViewProps {
  document: KnowledgeDocument;
  allDocuments: KnowledgeDocument[];
  folders: KnowledgeFolder[];
  categories: KnowledgeCategory[];
  cloudUid?: string | null;
  driveAccessToken?: string | null;
  onRenewToken?: () => Promise<string | null>;
  onBack: () => void;
  onSelectRelated: (docId: string) => void;
  onUpdated: (doc: KnowledgeDocument) => void;
  onDeleted: (docId: string) => void;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function KnowledgeDocDetailView({
  document: doc,
  allDocuments,
  folders,
  categories,
  cloudUid = null,
  driveAccessToken = null,
  onRenewToken,
  onBack,
  onSelectRelated,
  onUpdated,
  onDeleted,
}: KnowledgeDocDetailViewProps) {
  const versionFileRef = useRef<HTMLInputElement>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeTab, setActiveTab] = useState<'reader' | 'relations' | 'versions'>('reader');
  const [pageSearch, setPageSearch] = useState('');
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadedPages, setLoadedPages] = useState(doc.pages);
  const [loadingCloudPages, setLoadingCloudPages] = useState(false);
  const [reindexingDrive, setReindexingDrive] = useState(false);
  const [driveProgress, setDriveProgress] = useState<ProcessDriveDocProgress | null>(null);
  const driveAbortRef = useRef<AbortController | null>(null);
  const [liveIndexStage, setLiveIndexStage] = useState<'extracting' | 'extracted' | 'indexing' | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Edit form fields
  const [title, setTitle] = useState(doc.title);
  const [author, setAuthor] = useState(doc.author);
  const [year, setYear] = useState(doc.year);
  const [publisher, setPublisher] = useState(doc.publisher);
  const [sport, setSport] = useState(doc.sport);
  const [subtype, setSubtype] = useState<DocumentSubtype>(doc.subtype);
  const [sourceUrl, setSourceUrl] = useState(doc.sourceUrl);
  const [notebookLmOrigin, setNotebookLmOrigin] = useState(doc.notebookLmOrigin);
  const [folderId, setFolderId] = useState(doc.folderId ?? '');
  const [categoryIds, setCategoryIds] = useState<string[]>(doc.categoryIds);
  const [tagsInput, setTagsInput] = useState(doc.tags.join(', '));
  const [notes, setNotes] = useState(doc.notes);
  const [versionNote, setVersionNote] = useState('');

  useEffect(() => {
    setTitle(doc.title);
    setAuthor(doc.author);
    setYear(doc.year);
    setPublisher(doc.publisher);
    setSport(doc.sport);
    setSubtype(doc.subtype);
    setSourceUrl(doc.sourceUrl);
    setNotebookLmOrigin(doc.notebookLmOrigin);
    setFolderId(doc.folderId ?? '');
    setCategoryIds(doc.categoryIds);
    setTagsInput(doc.tags.join(', '));
    setNotes(doc.notes);
    setSelectedPageIdx(0);
    setConfirmDelete(false);
    setIsEditing(false);
    setLoadedPages(doc.pages);
  }, [doc]);

  useEffect(() => {
    let active = true;
    if (cloudUid && doc.pages.length === 0 && (doc.chunkCount ?? 0) > 0) {
      setLoadingCloudPages(true);
      void loadDocumentPages(cloudUid, doc.id)
        .then((pages) => {
          if (active) setLoadedPages(pages);
        })
        .catch(() => {
          if (active) setLoadedPages([]);
        })
        .finally(() => {
          if (active) setLoadingCloudPages(false);
        });
    } else {
      setLoadedPages(doc.pages);
    }
    return () => {
      active = false;
    };
  }, [cloudUid, doc.id, doc.pages, doc.chunkCount]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (doc.file?.id && !doc.driveFileId) {
      void knowledgeRepository.getFileBlob(doc.file.id).then((blob) => {
        if (!active || !blob) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      });
    } else {
      setBlobUrl(null);
    }
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [doc.file?.id, doc.driveFileId]);

  const relatedDocs = useMemo(
    () => allDocuments.filter((d) => doc.relatedDocumentIds.includes(d.id)),
    [allDocuments, doc.relatedDocumentIds]
  );

  const linkableDocs = useMemo(
    () =>
      allDocuments.filter(
        (d) => d.id !== doc.id && !doc.relatedDocumentIds.includes(d.id)
      ),
    [allDocuments, doc.id, doc.relatedDocumentIds]
  );

  const filteredPages = useMemo(() => {
    const q = pageSearch.trim().toLowerCase();
    if (!q) return loadedPages;
    return loadedPages.filter((p) => p.text.toLowerCase().includes(q));
  }, [loadedPages, pageSearch]);

  const currentFolder = folders.find((f) => f.id === doc.folderId);
  const currentCategories = categories.filter((c) => doc.categoryIds.includes(c.id));
  const isOriginal = doc.group === 'original';
  const indexStatus = useMemo(
    () =>
      getDocumentIndexStatus(
        loadedPages.length > 0 ? { ...doc, pages: loadedPages } : doc,
        liveIndexStage
      ),
    [doc, loadedPages, liveIndexStage]
  );
  const cleanWarningText = stripStatusWarningPrefix(doc.extractionWarning);
  const linkedDriveId = useMemo(() => extractDriveIdFromDoc(doc), [doc]);
  const driveCheckpoint = useMemo(
    () => (linkedDriveId ? getDriveCheckpoint(linkedDriveId) : null),
    [linkedDriveId, driveProgress, doc.updatedAt]
  );
  const subtypeOptions = isOriginal
    ? Object.entries(ORIGINAL_SUBTYPE_LABELS)
    : Object.entries(ELABORATED_SUBTYPE_LABELS);

  const handleSaveMetadata = async () => {
    if (!title.trim()) {
      setErrorMsg('El título no puede quedar vacío.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const updatedPayload: KnowledgeDocument = {
        ...doc,
        title: title.trim(),
        author: author.trim(),
        year: year.trim(),
        publisher: publisher.trim(),
        sport: sport.trim() || 'Fútbol',
        subtype,
        sourceUrl: sourceUrl.trim(),
        notebookLmOrigin: notebookLmOrigin.trim(),
        folderId: folderId || null,
        categoryIds,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        notes: notes.trim(),
      };
      const updated = cloudUid
        ? await saveCloudDocument(cloudUid, updatedPayload, { replaceChunks: false })
        : await knowledgeRepository.saveDocument(updatedPayload);
      setIsEditing(false);
      setFeedback('Cambios guardados. El archivo original permanece intacto.');
      onUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setBusy(false);
    }
  };

  const handleProcessFromDrive = async (options?: {
    resume?: boolean;
    enableOcr?: boolean;
    ocrOnlyPending?: boolean;
  }) => {
    if (!cloudUid || !linkedDriveId) return;
    setReindexingDrive(true);
    setLiveIndexStage('extracting');
    setDriveProgress(null);
    setErrorMsg('');
    setFeedback('');

    const controller = new AbortController();
    driveAbortRef.current = controller;

    try {
      let token = driveAccessToken;
      if (!token && onRenewToken) {
        token = await onRenewToken();
      }
      if (!token) {
        setErrorMsg(
          'Conectá o renová la autorización de Google Drive para leer este documento.'
        );
        return;
      }

      const cp = getDriveCheckpoint(linkedDriveId);
      const ocrTargets =
        options?.ocrOnlyPending && cp && cp.ocrPendingPages.length > 0
          ? cp.ocrPendingPages
          : undefined;
      let latestDoc = doc;

      const result = await processDriveDocumentInBatches({
        fileId: linkedDriveId,
        accessToken: token,
        ownerId: cloudUid,
        docId: doc.id,
        existingPages: loadedPages,
        resumeFromCheckpoint: Boolean(options?.resume),
        enableOcr: Boolean(options?.enableOcr),
        ocrOnlyPages: ocrTargets,
        onRenewToken,
        signal: controller.signal,
        onProgress: (p) => {
          setDriveProgress(p);
          if (p.phase === 'saving') setLiveIndexStage('indexing');
        },
        onBatchSaved: async (accumulatedPages, savedCp) => {
          const partialWarning = `[ANALISIS_PARCIAL] Procesamiento en curso (${accumulatedPages.length} págs. con texto guardadas de ${savedCp.totalPages}).`;
          const partialSaved = await saveCloudDocument(
            cloudUid,
            {
              ...latestDoc,
              pages: accumulatedPages,
              plainText: accumulatedPages.map((p) => p.text).join('\n\n'),
              hasRealPagination:
                savedCp.extractionEngine === 'unpdf' ||
                savedCp.extractionEngine === 'ghostscript',
              storageBackend: 'drive',
              driveFileId: linkedDriveId,
              extractionWarning: partialWarning,
              updatedAt: new Date().toISOString(),
            },
            { pages: accumulatedPages, replaceChunks: true }
          );
          latestDoc = partialSaved;
          setLoadedPages(accumulatedPages);
        },
      });

      const resolvedDriveId = result.prepared.access.id;
      const updated = await saveCloudDocument(
        cloudUid,
        {
          ...latestDoc,
          // Preservar título, autor, año, editorial, categorías, notas y relaciones del usuario
          title: latestDoc.title || result.prepared.suggestedTitle,
          author: latestDoc.author || result.prepared.suggestedAuthor,
          pages: result.pages,
          plainText: result.plainText,
          hasRealPagination: result.prepared.hasRealPagination,
          contentHash: result.prepared.sha256,
          version: (doc.version || 1) + 1,
          storageBackend: 'drive',
          driveFileId: resolvedDriveId,
          driveFileName: result.prepared.access.name,
          driveMimeType: result.prepared.access.mimeType,
          driveWebViewLink:
            result.prepared.access.webViewLink || doc.driveWebViewLink,
          driveModifiedTime: result.prepared.access.modifiedTime,
          driveSizeBytes: result.prepared.sizeBytes,
          extractionWarning: result.warning || '',
        },
        { pages: result.pages, replaceChunks: true }
      );

      setLoadedPages(result.pages);
      const warningText = result.warning
        ? stripStatusWarningPrefix(result.warning)
        : '';
      if (result.cancelled) {
        setFeedback(warningText || 'Análisis pausado. El avance quedó guardado.');
      } else if (result.statusTag === 'ocr-required') {
        setFeedback(warningText);
      } else if (result.statusTag === 'partial') {
        setFeedback(warningText);
      } else if (result.statusTag === 'processing-error') {
        setErrorMsg(warningText);
      } else {
        setFeedback(
          `Disponible para consulta (v${updated.version}): ${result.pages.length} ${
            result.prepared.hasRealPagination ? 'páginas reales' : 'secciones'
          }${
            result.ocrProcessedPages.length > 0
              ? ` · ${result.ocrProcessedPages.length} reconocidas con OCR`
              : ''
          }.`
        );
      }
      onUpdated(updated);
    } catch (err) {
      if (err instanceof DriveLargeDocError && err.code === 'TOKEN_EXPIRED') {
        setErrorMsg('La autorización de Google Drive venció. Renovala para continuar.');
      } else if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        setErrorMsg('La autorización de Google Drive venció. Renovala para continuar.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo procesar el documento desde Google Drive.'
        );
      }
    } finally {
      driveAbortRef.current = null;
      setReindexingDrive(false);
      setLiveIndexStage(null);
    }
  };

  const handlePauseDrive = () => {
    driveAbortRef.current?.abort();
  };

  const handleRetryFromUrl = async () => {
    const targetUrl = doc.sourceUrl?.trim();
    if (!targetUrl) return;
    setBusy(true);
    setErrorMsg('');
    setFeedback('');
    setLiveIndexStage('extracting');
    try {
      const extracted = await fetchAndExtractFromUrl({
        url: targetUrl,
        driveAccessToken,
        onRenewToken,
        onStage: (stage) => setLiveIndexStage(stage),
      });
      setLiveIndexStage('indexing');
      const nextPayload: KnowledgeDocument = {
        ...doc,
        pages: extracted.pages,
        plainText: extracted.plainText,
        hasRealPagination: extracted.hasRealPagination,
        contentHash: extracted.sha256 || doc.contentHash,
        author: doc.author || extracted.suggestedAuthor,
        version: (doc.version || 1) + 1,
        extractionWarning: extracted.warning || '',
        driveFileId: doc.driveFileId || (extracted.viaDriveOAuth ? extracted.driveFileId : undefined),
        driveWebViewLink:
          doc.driveWebViewLink ||
          (extracted.viaDriveOAuth && extracted.finalUrl ? extracted.finalUrl : undefined),
      };
      const updated = cloudUid
        ? await saveCloudDocument(cloudUid, nextPayload, {
            pages: extracted.pages,
            replaceChunks: true,
          })
        : await knowledgeRepository.saveDocument(nextPayload);
      setLoadedPages(extracted.pages);
      setSelectedPageIdx(0);
      setFeedback(
        `${INDEX_STATUS_LABELS.indexed}: ${extracted.pageCount} ${
          extracted.hasRealPagination ? 'páginas reales' : 'secciones'
        } indexadas en esta misma ficha (v${updated.version}).`
      );
      onUpdated(updated);
    } catch (err) {
      const urlErr =
        err instanceof UrlImportError
          ? err
          : new UrlImportError({
              code: 'EXTRACTION_ERROR',
              status: 'extraction-error',
              sourceType: 'web',
              message:
                err instanceof Error ? err.message : 'No se pudo procesar el enlace.',
            });
      const warningText = urlErr.toWarningString();
      try {
        const persistedPayload: KnowledgeDocument = {
          ...doc,
          extractionWarning: warningText,
        };
        const updated = cloudUid
          ? await saveCloudDocument(cloudUid, persistedPayload, { replaceChunks: false })
          : await knowledgeRepository.saveDocument(persistedPayload);
        onUpdated(updated);
      } catch {
        // Conservamos el error visible incluso si no se pudo persistir el aviso
      }
      setErrorMsg(
        `${INDEX_STATUS_LABELS[urlErr.status]}: ${urlErr.message}${
          urlErr.suggestion ? ` ${urlErr.suggestion}` : ''
        }`
      );
    } finally {
      setLiveIndexStage(null);
      setBusy(false);
    }
  };

  const handleUploadNewVersion = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setErrorMsg('');
    setFeedback('');
    try {
      const extracted = await extractDocumentTextOnServer(file);
      const nextPayload: KnowledgeDocument = {
        ...doc,
        pages: extracted.pages,
        plainText: extracted.plainText,
        hasRealPagination: extracted.hasRealPagination,
        contentHash: extracted.sha256,
        extractionWarning: extracted.warning,
      };
      const updated = cloudUid
        ? await saveCloudDocument(
            cloudUid,
            { ...nextPayload, version: (doc.version || 1) + 1 },
            { pages: extracted.pages, replaceChunks: true }
          )
        : await knowledgeRepository.saveDocument(nextPayload, {
            originalFile: file,
            originalFileName: extracted.fileName,
            originalMimeType: extracted.mimeType,
            fileSha256: extracted.sha256,
            archivePreviousAsVersion: true,
            versionNote: versionNote.trim() || `Actualización desde ${extracted.fileName}`,
          });
      setLoadedPages(extracted.pages);
      setVersionNote('');
      setFeedback(
        cloudUid
          ? `Versión v${updated.version} indexada en la nube.`
          : `Versión v${updated.version} guardada. La versión anterior fue preservada en el historial.`
      );
      onUpdated(updated);
    } catch (err) {
      if (err instanceof KnowledgeApiError) {
        const meta = [
          `HTTP ${err.status ?? 'sin respuesta'}`,
          err.service,
          `Contenido: ${err.contentType}`,
          `Código: ${err.code}`,
        ].join(' · ');
        setErrorMsg(`${err.message} (${meta})`);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'No se pudo cargar la nueva versión.'
        );
      }
    } finally {
      setBusy(false);
      if (versionFileRef.current) versionFileRef.current.value = '';
    }
  };

  const handleLinkDoc = async (otherId: string) => {
    setBusy(true);
    try {
      const nextDoc = {
        ...doc,
        relatedDocumentIds: [...doc.relatedDocumentIds, otherId],
      };
      const updated = cloudUid
        ? await saveCloudDocument(cloudUid, nextDoc, { replaceChunks: false })
        : await knowledgeRepository.saveDocument(nextDoc);
      onUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkDoc = async (otherId: string) => {
    setBusy(true);
    try {
      const nextDoc = {
        ...doc,
        relatedDocumentIds: doc.relatedDocumentIds.filter((id) => id !== otherId),
      };
      const updated = cloudUid
        ? await saveCloudDocument(cloudUid, nextDoc, { replaceChunks: false })
        : await knowledgeRepository.saveDocument(nextDoc);
      onUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      if (cloudUid) {
        await deleteCloudDocument(cloudUid, doc.id);
      } else {
        await knowledgeRepository.deleteDocument(doc.id);
      }
      onDeleted(doc.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar el documento.');
      setBusy(false);
    }
  };

  const handleDownloadVersionFile = async (fileId: string, name: string) => {
    const blob = await knowledgeRepository.getFileBlob(fileId);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const activePage = filteredPages[selectedPageIdx] ?? filteredPages[0];

  return (
    <div className="space-y-6">
      <input
        ref={versionFileRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,.markdown,.csv"
        onChange={(e) => void handleUploadNewVersion(e.target.files?.[0])}
        className="hidden"
      />
      {/* Back bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#43504B] hover:text-[#14532D] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a la biblioteca
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIsEditing((prev) => !prev);
              setFeedback('');
            }}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#131B18] hover:bg-[#F6F7F6] inline-flex items-center gap-1.5"
          >
            <Pencil className="w-4 h-4" />
            {isEditing ? 'Cancelar edición' : 'Editar ficha'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete((prev) => !prev)}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            Eliminar
          </button>
        </div>
      </div>

      {confirmDelete && (
        <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#7A1E1F]">
            ¿Confirmás eliminar «{doc.title}» y sus versiones guardadas de este dispositivo?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 rounded-lg border border-[#E0E5E2] bg-white text-sm text-[#43504B]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="px-3 py-1.5 rounded-lg bg-[#9E2A2B] text-white text-sm font-medium"
            >
              Eliminar definitivamente
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-[#BFD8C7] bg-[#E9F2EC] px-4 py-2.5 text-sm text-[#14532D] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] px-4 py-2.5 text-sm text-[#9E2A2B]">
          {errorMsg}
        </div>
      )}

      {/* Header card */}
      <div className="bg-white border border-[#E0E5E2] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium ${
              isOriginal
                ? 'bg-[#E9F2EC] text-[#14532D]'
                : 'bg-[#FAF5EB] text-[#7A4F0B]'
            }`}
          >
            {isOriginal ? (
              <BookOpen className="w-3.5 h-3.5" />
            ) : (
              <NotebookPen className="w-3.5 h-3.5" />
            )}
            {KNOWLEDGE_GROUP_LABELS[doc.group]}
          </span>
          <span className="text-[#43504B]">{ALL_SUBTYPE_LABELS[doc.subtype]}</span>
          <span className="text-[#BFC9C3]">·</span>
          <span className="font-mono text-[#66756F]">v{doc.version}</span>
          {doc.notebookLmOrigin && (
            <>
              <span className="text-[#BFC9C3]">·</span>
              <span className="text-[#7A4F0B]">
                NotebookLM: {doc.notebookLmOrigin}
              </span>
            </>
          )}
          <span
            className={`ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium border ${
              indexStatus.tone === 'success'
                ? 'bg-[#E9F2EC] border-[#BFD8C7] text-[#14532D]'
                : indexStatus.tone === 'info'
                ? 'bg-[#F1F4F2] border-[#CFE0D5] text-[#14532D]'
                : indexStatus.tone === 'danger'
                ? 'bg-[#FDF2F2] border-[#F2D1D1] text-[#9E2A2B]'
                : 'bg-[#FAF5EB] border-[#EADBBF] text-[#7A4F0B]'
            }`}
          >
            {indexStatus.tone === 'success' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
            {indexStatus.tone === 'info' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {(indexStatus.tone === 'warning' || indexStatus.tone === 'danger') && (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            {indexStatus.label}
          </span>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#131B18] leading-tight">
          {doc.title}
        </h1>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[#E0E5E2] text-xs">
          <div>
            <p className="text-[#66756F]">Autor</p>
            <p className="font-medium text-[#131B18] mt-0.5">{doc.author || 'No especificado'}</p>
          </div>
          <div>
            <p className="text-[#66756F]">Año / Editorial</p>
            <p className="font-medium text-[#131B18] mt-0.5">
              {[doc.year, doc.publisher].filter(Boolean).join(' · ') || 'No especificado'}
            </p>
          </div>
          <div>
            <p className="text-[#66756F]">Carpeta</p>
            <p className="font-medium text-[#131B18] mt-0.5">
              {currentFolder?.name || 'Sin carpeta'}
            </p>
          </div>
          <div>
            <p className="text-[#66756F]">Incorporado</p>
            <p className="font-medium text-[#131B18] mt-0.5 font-mono tabular-nums">
              {formatDate(doc.createdAt)}
            </p>
          </div>
        </div>

        {/* Original file, Google Drive & external link bar */}
        {(doc.file || doc.sourceUrl || linkedDriveId) && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#E0E5E2]">
            {linkedDriveId && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#43504B]">
                <span className="inline-flex items-center gap-1 font-medium text-[#14532D]">
                  <Cloud className="w-3.5 h-3.5" />
                  Original en Google Drive:
                </span>
                <span>{doc.driveFileName || doc.file?.name || doc.title}</span>
                {(doc.driveSizeBytes ?? 0) > 0 && (
                  <span className="font-mono text-[#66756F]">
                    ({formatBytes(doc.driveSizeBytes ?? 0)})
                  </span>
                )}
                {doc.driveWebViewLink && /^https?:\/\//i.test(doc.driveWebViewLink) && (
                  <a
                    href={doc.driveWebViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#14532D] text-[#14532D] hover:bg-[#E9F2EC] font-medium"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir en Drive
                  </a>
                )}
                {cloudUid && (
                  <>
                    {(indexStatus.isPartial ||
                      (driveCheckpoint &&
                        driveCheckpoint.nextStartPage <= driveCheckpoint.totalPages)) && (
                      <button
                        type="button"
                        disabled={reindexingDrive}
                        onClick={() =>
                          void handleProcessFromDrive({ resume: true, enableOcr: false })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#14532D] text-white hover:bg-[#0F3F22] font-medium disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${reindexingDrive ? 'animate-spin' : ''}`}
                        />
                        Continuar análisis
                      </button>
                    )}

                    {(indexStatus.needsOcrAction ||
                      (driveCheckpoint && driveCheckpoint.ocrPendingPages.length > 0)) && (
                      <button
                        type="button"
                        disabled={reindexingDrive}
                        onClick={() =>
                          void handleProcessFromDrive({
                            enableOcr: true,
                            ocrOnlyPending: Boolean(
                              driveCheckpoint && driveCheckpoint.ocrPendingPages.length > 0
                            ),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#7A4F0B] bg-[#FAF5EB] text-[#7A4F0B] hover:bg-[#F3E7CE] font-medium disabled:opacity-50"
                      >
                        <ScanText className="w-3.5 h-3.5" />
                        Ejecutar OCR
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={reindexingDrive}
                      onClick={() => void handleProcessFromDrive({ enableOcr: false })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E0E5E2] bg-white text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] font-medium disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${reindexingDrive ? 'animate-spin' : ''}`}
                      />
                      {reindexingDrive
                        ? 'Analizando...'
                        : indexStatus.isReadyForAi
                        ? 'Reindexar desde Drive'
                        : 'Analizar desde Drive'}
                    </button>
                  </>
                )}
              </div>
            )}
            {doc.file && !linkedDriveId && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#43504B]">
                <span className="font-medium text-[#131B18]">Archivo original:</span>
                <span>{doc.file.name}</span>
                <span className="font-mono text-[#66756F]">
                  ({formatBytes(doc.file.sizeBytes)})
                </span>
                {blobUrl && (
                  <a
                    href={blobUrl}
                    download={doc.file.name}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#14532D] text-[#14532D] hover:bg-[#E9F2EC] font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar original
                  </a>
                )}
              </div>
            )}
            {doc.sourceUrl &&
              doc.sourceUrl !== doc.driveWebViewLink &&
              /^https?:\/\//i.test(doc.sourceUrl) && (
                <>
                  <a
                    href={doc.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir enlace original
                  </a>
                  {!linkedDriveId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRetryFromUrl()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#14532D] bg-white text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${liveIndexStage ? 'animate-spin' : ''}`}
                      />
                      {liveIndexStage
                        ? indexStatus.label
                        : indexStatus.isReadyForAi
                        ? 'Reprocesar enlace'
                        : indexStatus.status === 'pending'
                        ? 'Procesar desde enlace'
                        : 'Reintentar desde enlace'}
                    </button>
                  )}
                </>
              )}
          </div>
        )}

        {driveProgress && reindexingDrive && (
          <div className="rounded-lg border border-[#CFE0D5] bg-[#E9F2EC] p-3 text-xs text-[#14532D] space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Analizando documento desde Google Drive</p>
                  <p className="text-[11px] text-[#14532D]/85">{driveProgress.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handlePauseDrive}
                className="px-2.5 py-1 rounded border border-[#14532D]/40 bg-white text-[#14532D] text-[11px] font-medium hover:bg-[#F6F7F6] inline-flex items-center gap-1 shrink-0"
              >
                <Square className="w-3 h-3" />
                Pausar
              </button>
            </div>
            {driveProgress.totalPages > 0 && (
              <div className="h-2 rounded-full bg-white/80 overflow-hidden border border-[#CFE0D5]">
                <div
                  className="h-full bg-[#14532D] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (driveProgress.processedPages /
                          Math.max(1, driveProgress.totalPages)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        {cleanWarningText && !reindexingDrive && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              indexStatus.tone === 'danger'
                ? 'border-[#F2D1D1] bg-[#FDF2F2] text-[#9E2A2B]'
                : indexStatus.tone === 'info'
                ? 'border-[#CFE0D5] bg-[#E9F2EC] text-[#14532D]'
                : 'border-[#EADBBF] bg-[#FAF5EB] text-[#5B3B08]'
            }`}
          >
            {cleanWarningText}
          </div>
        )}

        {(currentCategories.length > 0 || doc.tags.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#43504B]">
            {currentCategories.map((c) => (
              <span key={c.id} className="text-[#14532D] font-medium">
                {c.name}
              </span>
            ))}
            {doc.tags.map((tag) => (
              <span key={tag} className="text-[#66756F]">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Inline Metadata Edit Form */}
      {isEditing && (
        <div className="bg-white border border-[#14532D]/40 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#131B18]">
            Editar datos de la ficha
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1">Título</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">Subtipo</label>
              <select
                value={subtype}
                onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white"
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
                Autor o autores
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">Año</label>
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Editorial / revista
              </label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">Carpeta</label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white"
              >
                <option value="">Sin carpeta</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Cuaderno NotebookLM
              </label>
              <input
                type="text"
                value={notebookLmOrigin}
                onChange={(e) => setNotebookLmOrigin(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">Deporte</label>
              <input
                type="text"
                value={sport}
                onChange={(e) => setSport(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Enlace original
              </label>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Etiquetas (separadas por coma)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#43504B] mb-1.5">
                Categorías
              </label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const active = categoryIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() =>
                        setCategoryIds((prev) =>
                          prev.includes(cat.id)
                            ? prev.filter((id) => id !== cat.id)
                            : [...prev, cat.id]
                        )
                      }
                      className={`px-2.5 py-1 text-xs rounded border ${
                        active
                          ? 'bg-[#14532D] text-white border-[#14532D]'
                          : 'bg-white text-[#43504B] border-[#E0E5E2]'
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
                Observaciones personales
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-4 py-2 rounded-lg border border-[#E0E5E2] text-sm text-[#43504B]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveMetadata()}
              className="px-4 py-2 rounded-lg bg-[#14532D] text-white text-sm font-medium inline-flex items-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Guardar cambios
            </button>
          </div>
        </div>
      )}

      {/* Content Tabs */}
      <div className="border-b border-[#E0E5E2] flex gap-6 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('reader')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap ${
            activeTab === 'reader'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F]'
          }`}
        >
          Contenido y apuntes
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('relations')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap ${
            activeTab === 'relations'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F]'
          }`}
        >
          Fuentes relacionadas ({relatedDocs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('versions')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap ${
            activeTab === 'versions'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F]'
          }`}
        >
          Versiones ({doc.previousVersions.length + 1})
        </button>
      </div>

      {activeTab === 'reader' && (
        <div className="space-y-4">
          {doc.notes && (
            <div className="bg-[#FAF5EB] border border-[#EADBBF] rounded-xl p-4">
              <p className="text-xs font-semibold text-[#7A4F0B] mb-1">
                Observaciones personales del entrenador
              </p>
              <p className="text-sm text-[#433010] whitespace-pre-wrap leading-relaxed">
                {doc.notes}
              </p>
            </div>
          )}

          <div className="bg-white border border-[#E0E5E2] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E0E5E2] bg-[#F6F7F6] flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pageSearch}
                  onChange={(e) => {
                    setPageSearch(e.target.value);
                    setSelectedPageIdx(0);
                  }}
                  placeholder="Buscar dentro de este documento..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                />
              </div>
              {filteredPages.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-[#43504B]">
                  <span>{doc.hasRealPagination ? 'Página' : 'Sección'}</span>
                  <select
                    value={Math.min(selectedPageIdx, filteredPages.length - 1)}
                    onChange={(e) => setSelectedPageIdx(Number(e.target.value))}
                    className="px-2 py-1 rounded border border-[#E0E5E2] bg-white font-mono"
                  >
                    {filteredPages.map((p, idx) => (
                      <option key={p.page} value={idx}>
                        {p.page}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono text-[#66756F]">
                    / {filteredPages.length} coincid.
                  </span>
                </div>
              )}
            </div>

            {activePage ? (
              <div className="p-5 sm:p-6">
                <p className="text-xs font-mono text-[#66756F] mb-3">
                  {doc.hasRealPagination
                    ? `Página ${activePage.page}`
                    : `Sección ${activePage.page} (texto extraído sin paginación fija)`}
                </p>
                <div className="text-sm text-[#131B18] whitespace-pre-wrap leading-relaxed max-h-[520px] overflow-y-auto pr-2">
                  {activePage.text}
                </div>
              </div>
            ) : loadingCloudPages ? (
              <div className="p-8 text-center text-sm text-[#66756F] inline-flex items-center justify-center gap-2 w-full">
                <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
                Cargando texto indexado desde la nube...
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-[#66756F] space-y-4">
                {loadedPages.length === 0 ? (
                  <>
                    <div className="max-w-md mx-auto space-y-1.5">
                      <p className="font-medium text-[#131B18]">{indexStatus.label}</p>
                      <p className="text-xs leading-relaxed">
                        {indexStatus.detail ||
                          'Esta ficha aún no contiene texto extraído ni fragmentos indexados, por lo que no puede utilizarse en consultas ni comparaciones con IA.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {doc.sourceUrl && /^https?:\/\//i.test(doc.sourceUrl) && !doc.driveFileId && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRetryFromUrl()}
                          className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${liveIndexStage ? 'animate-spin' : ''}`}
                          />
                          {indexStatus.status === 'pending'
                            ? 'Procesar desde enlace'
                            : 'Reintentar desde enlace'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => versionFileRef.current?.click()}
                        className="px-3.5 py-2 min-h-[40px] rounded-lg border border-[#14532D] bg-white text-[#14532D] text-xs font-medium hover:bg-[#E9F2EC] disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        Subir PDF para esta ficha
                      </button>
                    </div>
                  </>
                ) : (
                  'No se encontraron coincidencias para tu búsqueda en este documento.'
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'relations' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2]">
            {relatedDocs.length === 0 ? (
              <p className="p-5 text-sm text-[#66756F]">
                Aún no vinculaste fuentes originales ni apuntes derivados con este documento.
              </p>
            ) : (
              relatedDocs.map((rel) => (
                <div
                  key={rel.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-[#F6F7F6]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectRelated(rel.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-medium text-[#66756F]">
                      {KNOWLEDGE_GROUP_LABELS[rel.group]} · {ALL_SUBTYPE_LABELS[rel.subtype]}
                    </p>
                    <p className="text-sm font-medium text-[#131B18] hover:text-[#14532D] truncate">
                      {rel.title}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleUnlinkDoc(rel.id)}
                    className="text-xs text-[#66756F] hover:text-[#9E2A2B] px-2 py-1"
                  >
                    Quitar vínculo
                  </button>
                </div>
              ))
            )}
          </div>

          {linkableDocs.length > 0 && (
            <div className="bg-white border border-[#E0E5E2] rounded-xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#43504B] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Agregar relación con otro documento de tu biblioteca
              </p>
              <div className="divide-y divide-[#E0E5E2] max-h-56 overflow-y-auto">
                {linkableDocs.map((cand) => (
                  <div
                    key={cand.id}
                    className="py-2 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[#66756F]">
                        {KNOWLEDGE_GROUP_LABELS[cand.group]}
                      </p>
                      <p className="text-[#131B18] truncate">{cand.title}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLinkDoc(cand.id)}
                      className="text-xs font-medium text-[#14532D] border border-[#14532D] px-2.5 py-1 rounded hover:bg-[#E9F2EC] shrink-0"
                    >
                      Vincular
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'versions' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E0E5E2] rounded-xl p-4 space-y-3">
            <p className="text-sm font-medium text-[#131B18] flex items-center gap-2">
              <FileUp className="w-4 h-4 text-[#14532D]" />
              Subir nueva versión (sin sobrescribir el original)
            </p>
            <p className="text-xs text-[#66756F]">
              La versión actual (v{doc.version}) quedará archivada en el historial junto con su
              archivo y texto extraído.
            </p>
            <input
              type="text"
              value={versionNote}
              onChange={(e) => setVersionNote(e.target.value)}
              placeholder="Nota del cambio (ej: resumen actualizado de NotebookLM)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => versionFileRef.current?.click()}
              className="px-3.5 py-2 rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] inline-flex items-center gap-2"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Seleccionar nuevo archivo
            </button>
          </div>

          <div className="bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2]">
            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[#131B18] flex items-center gap-2">
                  <span className="font-mono text-[#14532D]">v{doc.version}</span>
                  <span>Versión actual</span>
                </p>
                <p className="text-xs text-[#66756F] font-mono">
                  {formatDate(doc.updatedAt)}
                  {doc.file ? ` · ${doc.file.name}` : ''}
                </p>
              </div>
              {doc.file && blobUrl && (
                <a
                  href={blobUrl}
                  download={doc.file.name}
                  className="text-xs font-medium text-[#14532D] hover:underline"
                >
                  Descargar
                </a>
              )}
            </div>

            {doc.previousVersions.map((ver) => (
              <div
                key={ver.version}
                className="p-4 flex items-center justify-between gap-3 bg-[#F6F7F6]/60"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#43504B] flex items-center gap-2">
                    <History className="w-3.5 h-3.5 text-[#66756F]" />
                    <span className="font-mono">v{ver.version}</span>
                    <span className="truncate">{ver.changeNote}</span>
                  </p>
                  <p className="text-xs text-[#66756F] font-mono">
                    {formatDate(ver.updatedAt)}
                    {ver.file ? ` · ${ver.file.name}` : ''}
                  </p>
                </div>
                {ver.file && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadVersionFile(ver.file!.id, ver.file!.name)}
                    className="text-xs font-medium text-[#14532D] hover:underline shrink-0"
                  >
                    Descargar
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
