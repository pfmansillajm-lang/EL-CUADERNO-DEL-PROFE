import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Cloud,
  FileText,
  Folder,
  FolderInput,
  Loader2,
  RefreshCw,
  ScanText,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  DocumentSubtype,
  ELABORATED_SUBTYPE_LABELS,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  KnowledgeGroup,
  ORIGINAL_SUBTYPE_LABELS,
} from '../../types/knowledge';
import {
  DriveApiError,
  DriveEntry,
  isDriveFolder,
  isDriveGoogleDoc,
  isDriveLegacyDoc,
  isDriveShortcut,
  isSupportedDriveFile,
  listAllFilesInDriveFolder,
  listDriveEntries,
} from '../../services/googleDriveClient';
import {
  DriveLargeDocError,
  getDriveCheckpoint,
  processDriveDocumentInBatches,
  ProcessDriveDocProgress,
} from '../../services/driveLargeDocClient';
import { saveCloudDocument } from '../../services/cloudKnowledgeRepository';
import { sha256Text } from '../../services/knowledgeRepository';
import { getDocumentIndexStatus } from '../../services/knowledgeUrlHelper';

interface GoogleDriveBrowserModalProps {
  uid: string;
  accessToken: string;
  existingDocuments: KnowledgeDocument[];
  folders: KnowledgeFolder[];
  categories: KnowledgeCategory[];
  defaultFolderId?: string | null;
  onRenewToken: () => Promise<string | null>;
  onClose: () => void;
  onImported: (count: number) => void;
}

interface BreadcrumbItem {
  id: string;
  name: string;
}

interface ImportRowReport {
  name: string;
  status: 'imported' | 'duplicate' | 'warning' | 'error';
  detail: string;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function describeMime(entry: DriveEntry): string {
  if (isDriveFolder(entry)) return 'Carpeta';
  if (isDriveShortcut(entry)) return 'Acceso directo';
  if (isDriveGoogleDoc(entry)) return 'Google Docs';
  if (entry.mimeType === 'application/pdf') return 'PDF';
  if (entry.mimeType.includes('wordprocessingml')) return 'DOCX';
  if (isDriveLegacyDoc(entry)) return 'DOC antiguo';
  if (entry.mimeType.startsWith('text/')) return 'Texto';
  return 'Archivo';
}

export function GoogleDriveBrowserModal({
  uid,
  accessToken,
  existingDocuments,
  folders,
  categories,
  defaultFolderId = null,
  onRenewToken,
  onClose,
  onImported,
}: GoogleDriveBrowserModalProps) {
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', name: 'Mi unidad' },
  ]);
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [entries, setEntries] = useState<DriveEntry[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [tokenExpired, setTokenExpired] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Assignment metadata for imported files
  const [group, setGroup] = useState<KnowledgeGroup>('original');
  const [subtype, setSubtype] = useState<DocumentSubtype>('documento-pdf');
  const [targetFolderId, setTargetFolderId] = useState(defaultFolderId ?? '');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [notebookLmOrigin, setNotebookLmOrigin] = useState('');
  const [tagsInput, setTagsInput] = useState('');

  // Import execution state
  const [enableAutoOcr, setEnableAutoOcr] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    label: string;
    detail?: ProcessDriveDocProgress;
  } | null>(null);
  const [reports, setReports] = useState<ImportRowReport[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  const existingByDriveId = useMemo(() => {
    const map = new Map<string, KnowledgeDocument>();
    for (const d of existingDocuments) {
      if (d.driveFileId) map.set(d.driveFileId, d);
    }
    return map;
  }, [existingDocuments]);

  const existingDriveIds = useMemo(
    () => new Set(existingByDriveId.keys()),
    [existingByDriveId]
  );

  const isDocIncomplete = useCallback((d?: KnowledgeDocument) => {
    if (!d) return true;
    const status = getDocumentIndexStatus(d);
    return status.status !== 'indexed';
  }, []);

  const subtypeOptions = useMemo(
    () =>
      group === 'original'
        ? Object.entries(ORIGINAL_SUBTYPE_LABELS)
        : Object.entries(ELABORATED_SUBTYPE_LABELS),
    [group]
  );

  const fetchEntries = useCallback(
    async (opts: { folderId: string; search: string; pageToken?: string; append?: boolean }) => {
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setErrorMsg('');
      setTokenExpired(false);

      try {
        const res = await listDriveEntries({
          accessToken,
          folderId: opts.folderId,
          search: opts.search,
          pageToken: opts.pageToken,
        });
        setEntries((prev) => (opts.append ? [...prev, ...res.entries] : res.entries));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
          setTokenExpired(true);
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo leer el contenido de tu Google Drive.'
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [accessToken]
  );

  useEffect(() => {
    void fetchEntries({ folderId: currentFolder.id, search: activeSearch });
  }, [fetchEntries, currentFolder.id, activeSearch]);

  const handleOpenFolder = (folder: DriveEntry) => {
    setActiveSearch('');
    setSearchInput('');
    setSelectedIds(new Set());
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleBreadcrumbClick = (index: number) => {
    setActiveSearch('');
    setSearchInput('');
    setSelectedIds(new Set());
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const visibleFiles = useMemo(
    () => entries.filter((e) => !isDriveFolder(e) && isSupportedDriveFile(e)),
    [entries]
  );

  const toggleSelectFile = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const actionable = visibleFiles.filter((f) => {
      const existing = existingByDriveId.get(f.id);
      return !existing || isDocIncomplete(existing);
    });
    if (actionable.length === 0) return;
    const allSelected = actionable.every((f) => selectedIds.has(f.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(actionable.map((f) => f.id)));
    }
  };

  const handlePauseImport = () => {
    abortControllerRef.current?.abort();
  };

  const runImportBatch = async (filesToImport: DriveEntry[]) => {
    if (filesToImport.length === 0) return;
    setImporting(true);
    setReports([]);
    setErrorMsg('');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const knownHashes = new Set(
      existingDocuments.map((d) => d.contentHash).filter(Boolean)
    );
    const knownByDriveId = new Map(existingByDriveId);
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const nowIso = new Date().toISOString();

    let importedCount = 0;
    const rowResults: ImportRowReport[] = [];

    for (let i = 0; i < filesToImport.length; i += 1) {
      if (controller.signal.aborted) break;
      const entry = filesToImport[i];
      const existingDoc = knownByDriveId.get(entry.id) ??
        (entry.shortcutTargetId ? knownByDriveId.get(entry.shortcutTargetId) : undefined);

      setProgress({
        current: i + 1,
        total: filesToImport.length,
        label: entry.name,
      });

      if (existingDoc && !isDocIncomplete(existingDoc)) {
        rowResults.push({
          name: entry.name,
          status: 'duplicate',
          detail: 'Ya está disponible para consulta en tu biblioteca desde Google Drive.',
        });
        continue;
      }

      if (entry.canDownload === false && !isDriveGoogleDoc(entry)) {
        rowResults.push({
          name: entry.name,
          status: 'error',
          detail: 'Error de acceso: el propietario restringió la descarga de este archivo en Google Drive.',
        });
        continue;
      }

      try {
        if (isDriveLegacyDoc(entry)) {
          const fallbackHash = await sha256Text(`drive:${entry.id}:${entry.modifiedTime}`);
          const warning =
            '[PENDIENTE_ANALISIS] Archivo Word binario antiguo (.doc). Se conservó el original en Google Drive. Para extraer su texto, abrilo en Drive y guardalo como Google Docs, DOCX o PDF y luego analizalo desde la ficha.';
          const docToSave: KnowledgeDocument = existingDoc
            ? {
                ...existingDoc,
                extractionWarning: warning,
                updatedAt: nowIso,
              }
            : {
                id: '',
                ownerId: uid,
                group,
                subtype,
                title: entry.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || entry.name,
                author: '',
                year: '',
                publisher: '',
                sport: 'Fútbol',
                sourceUrl: entry.webViewLink || '',
                notebookLmOrigin: notebookLmOrigin.trim(),
                importedFromNotebookLmAt: notebookLmOrigin.trim() ? nowIso : undefined,
                folderId: targetFolderId || null,
                categoryIds: selectedCategoryIds,
                tags,
                relatedDocumentIds: [],
                notes: '',
                file: null,
                pages: [],
                plainText: '',
                hasRealPagination: false,
                contentHash: fallbackHash,
                version: 1,
                previousVersions: [],
                storageBackend: 'drive',
                driveFileId: entry.id,
                driveFileName: entry.name,
                driveMimeType: entry.mimeType,
                driveWebViewLink: entry.webViewLink,
                driveModifiedTime: entry.modifiedTime,
                driveSizeBytes: entry.sizeBytes,
                extractionWarning: warning,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
          const savedLegacy = await saveCloudDocument(uid, docToSave, {
            pages: [],
            replaceChunks: !existingDoc,
          });
          knownByDriveId.set(entry.id, savedLegacy);
          importedCount += 1;
          rowResults.push({
            name: entry.name,
            status: 'warning',
            detail: warning.replace(/^\[PENDIENTE_ANALISIS\]\s*/, ''),
          });
          continue;
        }

        const checkpoint = getDriveCheckpoint(entry.id);
        let workingDocId = existingDoc?.id ?? '';

        const result = await processDriveDocumentInBatches({
          fileId: entry.id,
          accessToken,
          ownerId: uid,
          docId: workingDocId || undefined,
          existingPages: existingDoc?.pages ?? [],
          resumeFromCheckpoint: Boolean(checkpoint && existingDoc),
          enableOcr: enableAutoOcr,
          onRenewToken,
          signal: controller.signal,
          onProgress: (detail) => {
            setProgress({
              current: i + 1,
              total: filesToImport.length,
              label: entry.name,
              detail,
            });
          },
          onBatchSaved: async (accumulatedPages, cp) => {
            // Guardar avance incremental en Firestore sin sobrescribir metadatos editados por el usuario
            const cleanTitle =
              existingDoc?.title ||
              entry.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
              entry.name;
            const partialWarning = `[ANALISIS_PARCIAL] Procesando documento desde Google Drive (${accumulatedPages.length} págs. con texto guardadas de ${cp.totalPages}). Podés continuar cuando quieras.`;
            const docDraft: KnowledgeDocument = existingDoc
              ? {
                  ...existingDoc,
                  id: workingDocId || existingDoc.id,
                  pages: accumulatedPages,
                  plainText: accumulatedPages.map((p) => p.text).join('\n\n'),
                  hasRealPagination: cp.extractionEngine === 'unpdf' || cp.extractionEngine === 'ghostscript',
                  storageBackend: 'drive',
                  driveFileId: entry.shortcutTargetId || entry.id,
                  driveFileName: entry.name,
                  driveMimeType: entry.mimeType,
                  driveWebViewLink: entry.webViewLink || existingDoc.driveWebViewLink,
                  driveModifiedTime: entry.modifiedTime,
                  driveSizeBytes: entry.sizeBytes,
                  extractionWarning: partialWarning,
                  updatedAt: new Date().toISOString(),
                }
              : {
                  id: workingDocId,
                  ownerId: uid,
                  group,
                  subtype,
                  title: cleanTitle,
                  author: '',
                  year: '',
                  publisher: '',
                  sport: 'Fútbol',
                  sourceUrl: entry.webViewLink || '',
                  notebookLmOrigin: notebookLmOrigin.trim(),
                  importedFromNotebookLmAt: notebookLmOrigin.trim() ? nowIso : undefined,
                  folderId: targetFolderId || null,
                  categoryIds: selectedCategoryIds,
                  tags,
                  relatedDocumentIds: [],
                  notes: '',
                  file: null,
                  pages: accumulatedPages,
                  plainText: accumulatedPages.map((p) => p.text).join('\n\n'),
                  hasRealPagination: cp.extractionEngine === 'unpdf' || cp.extractionEngine === 'ghostscript',
                  contentHash: `drive-pending-${entry.id}`,
                  version: 1,
                  previousVersions: [],
                  storageBackend: 'drive',
                  driveFileId: entry.shortcutTargetId || entry.id,
                  driveFileName: entry.name,
                  driveMimeType: entry.mimeType,
                  driveWebViewLink: entry.webViewLink,
                  driveModifiedTime: entry.modifiedTime,
                  driveSizeBytes: entry.sizeBytes,
                  extractionWarning: partialWarning,
                  createdAt: nowIso,
                  updatedAt: new Date().toISOString(),
                };
            const savedPartial = await saveCloudDocument(uid, docDraft, {
              pages: accumulatedPages,
              replaceChunks: true,
            });
            workingDocId = savedPartial.id;
            knownByDriveId.set(entry.id, savedPartial);
          },
        });

        // Evitar duplicados por contenido SHA-256 solo si es un documento nuevo
        if (!existingDoc && !workingDocId && knownHashes.has(result.prepared.sha256)) {
          rowResults.push({
            name: entry.name,
            status: 'duplicate',
            detail: 'Contenido idéntico (SHA-256) a un documento ya guardado.',
          });
          continue;
        }

        const resolvedDriveId = result.prepared.access.id;
        const cleanTitle =
          existingDoc?.title ||
          entry.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
          result.prepared.suggestedTitle ||
          entry.name;
        const cleanAuthor = existingDoc?.author || result.prepared.suggestedAuthor || '';

        const finalDoc: KnowledgeDocument = existingDoc
          ? {
              ...existingDoc,
              id: workingDocId || existingDoc.id,
              title: cleanTitle,
              author: cleanAuthor,
              pages: result.pages,
              plainText: result.plainText,
              hasRealPagination: result.prepared.hasRealPagination,
              contentHash: result.prepared.sha256,
              version: (existingDoc.version || 1) + (result.pages.length > 0 ? 1 : 0),
              storageBackend: 'drive',
              driveFileId: resolvedDriveId,
              driveFileName: result.prepared.access.name,
              driveMimeType: result.prepared.access.mimeType,
              driveWebViewLink: result.prepared.access.webViewLink || existingDoc.driveWebViewLink,
              driveModifiedTime: result.prepared.access.modifiedTime,
              driveSizeBytes: result.prepared.sizeBytes,
              extractionWarning: result.warning || '',
              updatedAt: new Date().toISOString(),
            }
          : {
              id: workingDocId,
              ownerId: uid,
              group,
              subtype,
              title: cleanTitle,
              author: cleanAuthor,
              year: '',
              publisher: '',
              sport: 'Fútbol',
              sourceUrl: result.prepared.access.webViewLink || entry.webViewLink || '',
              notebookLmOrigin: notebookLmOrigin.trim(),
              importedFromNotebookLmAt: notebookLmOrigin.trim() ? nowIso : undefined,
              folderId: targetFolderId || null,
              categoryIds: selectedCategoryIds,
              tags,
              relatedDocumentIds: [],
              notes: '',
              file: null,
              pages: result.pages,
              plainText: result.plainText,
              hasRealPagination: result.prepared.hasRealPagination,
              contentHash: result.prepared.sha256,
              version: 1,
              previousVersions: [],
              storageBackend: 'drive',
              driveFileId: resolvedDriveId,
              driveFileName: result.prepared.access.name,
              driveMimeType: result.prepared.access.mimeType,
              driveWebViewLink: result.prepared.access.webViewLink || entry.webViewLink,
              driveModifiedTime: result.prepared.access.modifiedTime,
              driveSizeBytes: result.prepared.sizeBytes,
              extractionWarning: result.warning,
              createdAt: nowIso,
              updatedAt: new Date().toISOString(),
            };

        const saved = await saveCloudDocument(uid, finalDoc, {
          pages: result.pages,
          replaceChunks: true,
        });

        knownByDriveId.set(entry.id, saved);
        knownByDriveId.set(resolvedDriveId, saved);
        knownHashes.add(result.prepared.sha256);
        importedCount += 1;

        const cleanWarning = result.warning
          ? result.warning.replace(/^\[[A-Z_]+\]\s*/, '')
          : '';
        const engineLabel =
          result.prepared.extractionEngine === 'ghostscript'
            ? 'motor de bajo consumo'
            : result.prepared.extractionEngine === 'unpdf'
            ? 'paginado PDF'
            : result.prepared.extractionEngine;

        rowResults.push({
          name: entry.name,
          status:
            result.statusTag === 'available'
              ? 'imported'
              : result.statusTag === 'processing-error'
              ? 'error'
              : 'warning',
          detail: cleanWarning
            ? cleanWarning
            : `Disponible para consulta · ${result.pages.length} ${
                result.prepared.hasRealPagination ? 'páginas reales' : 'secciones'
              } (${engineLabel}${
                result.ocrProcessedPages.length > 0
                  ? `, ${result.ocrProcessedPages.length} con OCR`
                  : ''
              }).`,
        });
      } catch (err) {
        if (err instanceof DriveLargeDocError && err.code === 'TOKEN_EXPIRED') {
          setTokenExpired(true);
          rowResults.push({
            name: entry.name,
            status: 'error',
            detail: err.message,
          });
          break;
        }
        if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
          setTokenExpired(true);
          rowResults.push({
            name: entry.name,
            status: 'error',
            detail: err.message,
          });
          break;
        }
        rowResults.push({
          name: entry.name,
          status: 'error',
          detail: err instanceof Error ? err.message : 'No se pudo importar este archivo.',
        });
      }
    }

    abortControllerRef.current = null;
    setReports(rowResults);
    setProgress(null);
    setImporting(false);
    setSelectedIds(new Set());
    if (importedCount > 0) {
      onImported(importedCount);
    }
  };

  const handleImportSelected = async () => {
    const picked = entries.filter((e) => selectedIds.has(e.id));
    await runImportBatch(picked);
  };

  const handleImportEntireCurrentFolder = async () => {
    setImporting(true);
    setErrorMsg('');
    setProgress({ current: 0, total: 1, label: `Explorando «${currentFolder.name}»...` });
    try {
      const files = await listAllFilesInDriveFolder({
        accessToken,
        folderId: currentFolder.id,
        maxFiles: 120,
      });
      if (files.length === 0) {
        setErrorMsg('No se encontraron archivos compatibles (PDF, DOCX, DOC, TXT, MD, CSV o Google Docs) dentro de esta carpeta.');
        setImporting(false);
        setProgress(null);
        return;
      }
      await runImportBatch(files);
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        setTokenExpired(true);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo recorrer la carpeta en Drive.'
      );
      setImporting(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0E1713]/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-browser-title"
    >
      <div className="bg-white w-full sm:max-w-4xl max-h-[92vh] sm:rounded-xl rounded-t-2xl border border-[#E0E5E2] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E0E5E2] flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2
              id="drive-browser-title"
              className="font-display text-lg font-semibold text-[#131B18] flex items-center gap-2"
            >
              <Cloud className="w-5 h-5 text-[#14532D]" />
              Importar desde Google Drive
            </h2>
            <p className="text-xs text-[#66756F] mt-0.5">
              Acceso directo a tus archivos originales de Drive (PDF grandes &gt; 25 MB hasta 200 MB,
              DOCX, TXT, MD, CSV y Google Docs). Se procesan por lotes sin descargar ni volver a subir.
            </p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Assignment bar */}
          <div className="rounded-xl border border-[#E0E5E2] bg-[#F6F7F6] p-3.5 space-y-3">
            <p className="text-xs font-semibold text-[#43504B]">
              Clasificación para los documentos que importes
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <select
                value={group}
                onChange={(e) => {
                  const next = e.target.value as KnowledgeGroup;
                  setGroup(next);
                  setSubtype(next === 'original' ? 'documento-pdf' : 'resumen-notebooklm');
                }}
                className="px-2.5 py-2 rounded-lg border border-[#E0E5E2] bg-white"
              >
                <option value="original">A. Fuente original</option>
                <option value="elaborado">B. Conocimiento elaborado</option>
              </select>

              <select
                value={subtype}
                onChange={(e) => setSubtype(e.target.value as DocumentSubtype)}
                className="px-2.5 py-2 rounded-lg border border-[#E0E5E2] bg-white"
              >
                {subtypeOptions.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="px-2.5 py-2 rounded-lg border border-[#E0E5E2] bg-white"
              >
                <option value="">Carpeta: raíz</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    Carpeta: {f.name}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={notebookLmOrigin}
                onChange={(e) => setNotebookLmOrigin(e.target.value)}
                placeholder="Cuaderno NotebookLM (opc.)"
                className="px-2.5 py-2 rounded-lg border border-[#E0E5E2] bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {categories.slice(0, 10).map((cat) => {
                const active = selectedCategoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setSelectedCategoryIds((prev) =>
                        prev.includes(cat.id)
                          ? prev.filter((id) => id !== cat.id)
                          : [...prev, cat.id]
                      )
                    }
                    className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                      active
                        ? 'bg-[#14532D] text-white border-[#14532D]'
                        : 'bg-white text-[#43504B] border-[#E0E5E2] hover:border-[#14532D]'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Etiquetas separadas por coma"
                className="ml-auto min-w-[180px] px-2.5 py-1 text-[11px] rounded border border-[#E0E5E2] bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E0E5E2]/80">
              <label className="inline-flex items-center gap-2 text-xs text-[#131B18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableAutoOcr}
                  onChange={(e) => setEnableAutoOcr(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#14532D]"
                />
                <ScanText className="w-3.5 h-3.5 text-[#14532D]" />
                <span>Ejecutar OCR automático si se detectan páginas escaneadas</span>
              </label>
              <span className="text-[11px] text-[#66756F]">
                También podés ejecutar OCR luego desde la ficha del documento.
              </span>
            </div>
          </div>

          {/* Search & Breadcrumbs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <nav className="flex flex-wrap items-center gap-1 text-xs text-[#43504B]">
              {breadcrumbs.map((bc, idx) => (
                <span key={bc.id} className="inline-flex items-center gap-1">
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#BFC9C3]" />}
                  <button
                    type="button"
                    onClick={() => handleBreadcrumbClick(idx)}
                    className={`hover:text-[#14532D] hover:underline ${
                      idx === breadcrumbs.length - 1 ? 'font-semibold text-[#131B18]' : ''
                    }`}
                  >
                    {bc.name}
                  </button>
                </span>
              ))}
            </nav>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveSearch(searchInput.trim());
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#66756F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Buscar en todo Drive..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E0E5E2] w-48 sm:w-56 focus:outline-none focus:border-[#14532D]"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#F6F7F6]"
              >
                Buscar
              </button>
              {activeSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveSearch('');
                  }}
                  className="text-xs text-[#66756F] hover:text-[#131B18] px-1"
                >
                  Limpiar
                </button>
              )}
            </form>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-[#F2D1D1] bg-[#FDF2F2] p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9E2A2B]">
              <span className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </span>
              {tokenExpired && (
                <button
                  type="button"
                  onClick={() => void onRenewToken()}
                  className="px-3 py-1.5 rounded bg-[#9E2A2B] text-white font-medium inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Renovar autorización
                </button>
              )}
            </div>
          )}

          {progress && (
            <div className="rounded-lg border border-[#CFE0D5] bg-[#E9F2EC] p-3.5 text-xs text-[#14532D] space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">
                      Analizando ({progress.current}/{progress.total}): {progress.label}
                    </p>
                    <p className="text-[11px] text-[#14532D]/85 mt-0.5">
                      {progress.detail?.message ||
                        'Preparando lectura directa desde Google Drive...'}
                    </p>
                  </div>
                </div>
                {importing && (
                  <button
                    type="button"
                    onClick={handlePauseImport}
                    className="px-2.5 py-1 rounded border border-[#14532D]/40 bg-white text-[#14532D] text-[11px] font-medium hover:bg-[#F6F7F6] inline-flex items-center gap-1 shrink-0"
                  >
                    <Square className="w-3 h-3" />
                    Pausar
                  </button>
                )}
              </div>
              {progress.detail && progress.detail.totalPages > 0 && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-white/80 overflow-hidden border border-[#CFE0D5]">
                    <div
                      className="h-full bg-[#14532D] transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (progress.detail.processedPages /
                              Math.max(1, progress.detail.totalPages)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#14532D]/80">
                    <span>
                      {progress.detail.processedPages}/{progress.detail.totalPages} págs.
                    </span>
                    {progress.detail.engine && (
                      <span>
                        Motor:{' '}
                        {progress.detail.engine === 'ghostscript'
                          ? 'Ghostscript (bajo consumo)'
                          : progress.detail.engine}
                      </span>
                    )}
                    {progress.detail.ocrProcessedCount > 0 && (
                      <span>OCR: {progress.detail.ocrProcessedCount} págs.</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {reports.length > 0 && (
            <div className="rounded-lg border border-[#E0E5E2] divide-y divide-[#E0E5E2] max-h-44 overflow-y-auto">
              {reports.map((row, idx) => (
                <div key={`${row.name}-${idx}`} className="px-3 py-2 text-xs flex items-start gap-2">
                  {row.status === 'imported' && (
                    <CheckCircle2 className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
                  )}
                  {(row.status === 'duplicate' || row.status === 'warning') && (
                    <AlertTriangle className="w-4 h-4 text-[#7A4F0B] shrink-0 mt-0.5" />
                  )}
                  {row.status === 'error' && (
                    <AlertTriangle className="w-4 h-4 text-[#9E2A2B] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium text-[#131B18] truncate">{row.name}</p>
                    <p className="text-[#43504B] leading-snug">{row.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Action strip above list */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {visibleFiles.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="px-2.5 py-1.5 rounded border border-[#E0E5E2] text-[#43504B] hover:border-[#14532D]"
                >
                  Seleccionar visibles nuevos
                </button>
              )}
              {selectedIds.size > 0 && (
                <span className="text-[#14532D] font-medium">
                  {selectedIds.size} seleccionado{selectedIds.size === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {!activeSearch && (
              <button
                type="button"
                disabled={importing || loading}
                onClick={() => void handleImportEntireCurrentFolder()}
                className="px-3 py-1.5 rounded border border-[#14532D] text-[#14532D] hover:bg-[#E9F2EC] disabled:opacity-50 inline-flex items-center gap-1.5 font-medium"
              >
                <FolderInput className="w-3.5 h-3.5" />
                Importar toda esta carpeta ({currentFolder.name})
              </button>
            )}
          </div>

          {/* Drive entries list */}
          <div className="border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2] min-h-[220px]">
            {loading ? (
              <div className="py-12 text-center text-xs text-[#66756F] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
                Leyendo archivos de Google Drive...
              </div>
            ) : entries.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#66756F]">
                No hay carpetas ni documentos compatibles (PDF, DOCX, DOC, TXT, MD, CSV o Google
                Docs) en esta ubicación.
              </div>
            ) : (
              entries.map((entry) => {
                if (isDriveFolder(entry)) {
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleOpenFolder(entry)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F6F7F6] text-left transition-colors"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Folder className="w-4 h-4 text-[#7A4F0B] shrink-0" />
                        <span className="text-sm font-medium text-[#131B18] truncate">
                          {entry.name}
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#66756F] shrink-0" />
                    </button>
                  );
                }

                const existingDoc = existingByDriveId.get(entry.id) ??
                  (entry.shortcutTargetId ? existingByDriveId.get(entry.shortcutTargetId) : undefined);
                const existingStatus = existingDoc ? getDocumentIndexStatus(existingDoc) : null;
                const alreadyReady = Boolean(existingDoc && !isDocIncomplete(existingDoc));
                const restrictedDownload =
                  entry.canDownload === false && !isDriveGoogleDoc(entry);
                const isLargeFile = entry.sizeBytes > 25 * 1024 * 1024;
                const checked = selectedIds.has(entry.id);

                return (
                  <label
                    key={entry.id}
                    className={`px-4 py-3 flex items-center gap-3 transition-colors ${
                      alreadyReady || restrictedDownload
                        ? 'bg-[#F6F7F6]/70 cursor-default'
                        : checked
                          ? 'bg-[#F5FAF7] cursor-pointer'
                          : 'hover:bg-[#F6F7F6] cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={alreadyReady || restrictedDownload || importing}
                      checked={checked}
                      onChange={() => toggleSelectFile(entry.id)}
                      className="w-4 h-4 accent-[#14532D] shrink-0"
                    />
                    <FileText className="w-4 h-4 text-[#14532D] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-[#131B18] truncate font-medium">{entry.name}</p>
                      <p className="text-[11px] text-[#66756F] font-mono">
                        {describeMime(entry)}
                        {entry.sizeBytes > 0 ? ` · ${formatBytes(entry.sizeBytes)}` : ''}
                        {isLargeFile ? ' · Archivo grande (>25 MB)' : ''}
                        {entry.modifiedTime
                          ? ` · Mod. ${new Date(entry.modifiedTime).toLocaleDateString('es-AR')}`
                          : ''}
                      </p>
                    </div>
                    {restrictedDownload ? (
                      <span className="text-[11px] text-[#9E2A2B] font-medium shrink-0">
                        Descarga restringida
                      </span>
                    ) : alreadyReady ? (
                      <span className="text-[11px] text-[#14532D] font-medium shrink-0">
                        Disponible para consulta
                      </span>
                    ) : existingStatus ? (
                      <span className="text-[11px] text-[#7A4F0B] font-medium shrink-0">
                        {existingStatus.label} (reprocesar)
                      </span>
                    ) : null}
                  </label>
                );
              })
            )}
          </div>

          {nextPageToken && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() =>
                  void fetchEntries({
                    folderId: currentFolder.id,
                    search: activeSearch,
                    pageToken: nextPageToken,
                    append: true,
                  })
                }
                className="px-3.5 py-2 text-xs rounded-lg border border-[#E0E5E2] hover:bg-[#F6F7F6] inline-flex items-center gap-2"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Cargar más archivos
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E0E5E2] bg-[#F6F7F6] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-[#66756F]">
            Se evitan duplicados automáticamente por ID de Drive y huella SHA-256.
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#43504B]"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={importing || selectedIds.size === 0}
              onClick={() => void handleImportSelected()}
              className="px-4 py-2 min-h-[42px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] disabled:opacity-50 inline-flex items-center gap-2"
            >
              {importing && <Loader2 className="w-4 h-4 animate-spin" />}
              Importar {selectedIds.size > 0 ? `(${selectedIds.size})` : 'seleccionados'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
