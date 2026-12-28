import { KnowledgeDocument } from '../types/knowledge';

export interface DriveAccessMetadata {
  id: string;
  originalId: string;
  resolvedFromShortcut: boolean;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  md5Checksum?: string;
  webViewLink?: string;
  ownedByMe?: boolean;
  shared?: boolean;
  trashed: boolean;
  canDownload: boolean;
  isGoogleDoc: boolean;
  isLegacyDoc: boolean;
  isSupported: boolean;
  needsExport: boolean;
  accessWarning?: string;
}

export interface DrivePrepareResult {
  jobId: string;
  access: DriveAccessMetadata;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  hasRealPagination: boolean;
  totalPages: number;
  extractionEngine: 'unpdf' | 'ghostscript' | 'mammoth' | 'text';
  suggestedTitle: string;
  suggestedAuthor: string;
  cachedFromResume: boolean;
  processedPagesCount: number;
  ocrPendingPagesCount: number;
  warning?: string;
}

export interface DriveBatchPage {
  page: number;
  text: string;
  method: 'text' | 'ocr' | 'empty';
}

export interface DriveBatchResult {
  jobId: string;
  startPage: number;
  endPage: number;
  totalPages: number;
  pages: DriveBatchPage[];
  ocrPendingPages: number[];
  ocrProcessedPages: number[];
  failedPages: Array<{ page: number; reason: string }>;
  processedCount: number;
  completed: boolean;
  hasMore: boolean;
  nextStartPage: number;
  ocrAvailable: boolean;
}

export interface DriveCheckpoint {
  driveFileId: string;
  docId?: string;
  jobId: string;
  modifiedTime: string;
  nextStartPage: number;
  totalPages: number;
  ocrPendingPages: number[];
  ocrProcessedPages: number[];
  processedPagesCount: number;
  extractionEngine?: 'unpdf' | 'ghostscript' | 'mammoth' | 'text';
  updatedAt: string;
}

export class DriveLargeDocError extends Error {
  code: string;
  status: number | null;
  suggestion?: string;

  constructor(params: {
    code: string;
    message: string;
    status?: number | null;
    suggestion?: string;
  }) {
    super(params.message);
    this.name = 'DriveLargeDocError';
    this.code = params.code;
    this.status = params.status ?? null;
    this.suggestion = params.suggestion;
  }
}

const CHECKPOINT_STORAGE_KEY = 'cuaderno.drive_job_checkpoints.v1';

function readCheckpointMap(): Record<string, DriveCheckpoint> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(CHECKPOINT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, DriveCheckpoint>) : {};
  } catch {
    return {};
  }
}

function writeCheckpointMap(map: Record<string, DriveCheckpoint>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getDriveCheckpoint(driveFileId: string): DriveCheckpoint | null {
  const map = readCheckpointMap();
  return map[driveFileId] ?? null;
}

export function saveDriveCheckpoint(checkpoint: DriveCheckpoint): void {
  const map = readCheckpointMap();
  map[checkpoint.driveFileId] = checkpoint;
  writeCheckpointMap(map);
}

export function clearDriveCheckpoint(driveFileId: string): void {
  const map = readCheckpointMap();
  if (driveFileId in map) {
    delete map[driveFileId];
    writeCheckpointMap(map);
  }
}

async function postJson<T>(
  url: string,
  body: Record<string, unknown>,
  accessToken?: string | null,
  timeoutMs = 180_000,
  signal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new DriveLargeDocError({
        code: signal?.aborted ? 'CANCELLED' : 'TIMEOUT',
        message: signal?.aborted
          ? 'Procesamiento pausado. El avance obtenido quedó guardado para continuar luego.'
          : 'La operación excedió el tiempo límite. Podés continuar desde el último lote guardado.',
      });
    }
    throw new DriveLargeDocError({
      code: 'NETWORK_ERROR',
      message: 'No se pudo conectar con el servidor para procesar el archivo de Google Drive.',
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    throw new DriveLargeDocError({
      code: 'INVALID_RESPONSE',
      status: res.status,
      message: `El servidor devolvió una respuesta inesperada (HTTP ${res.status}).`,
    });
  }

  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new DriveLargeDocError({
      code: String(data.code ?? `HTTP_${res.status}`),
      status: res.status,
      message: String(data.error ?? 'Error al procesar el documento desde Google Drive.'),
      suggestion: typeof data.suggestion === 'string' ? data.suggestion : undefined,
    });
  }
  return data as T;
}

export async function checkDriveFileAccessOnServer(params: {
  fileId: string;
  accessToken: string;
}): Promise<DriveAccessMetadata> {
  const res = await postJson<{ access: DriveAccessMetadata }>(
    '/api/bibliography/drive/check-access',
    { fileId: params.fileId },
    params.accessToken,
    30_000
  );
  return res.access;
}

export async function prepareDriveJobOnServer(params: {
  fileId: string;
  accessToken: string;
  ownerId?: string;
  forceRedownload?: boolean;
  signal?: AbortSignal;
}): Promise<DrivePrepareResult> {
  return postJson<DrivePrepareResult>(
    '/api/bibliography/drive/prepare',
    {
      fileId: params.fileId,
      ownerId: params.ownerId,
      forceRedownload: Boolean(params.forceRedownload),
    },
    params.accessToken,
    240_000,
    params.signal
  );
}

export async function processDriveBatchOnServer(params: {
  jobId: string;
  startPage: number;
  batchSize: number;
  enableOcr: boolean;
  targetPages?: number[];
  signal?: AbortSignal;
}): Promise<DriveBatchResult> {
  return postJson<DriveBatchResult>(
    '/api/bibliography/drive/process-batch',
    {
      jobId: params.jobId,
      startPage: params.startPage,
      batchSize: params.batchSize,
      enableOcr: params.enableOcr,
      targetPages: params.targetPages,
    },
    null,
    180_000,
    params.signal
  );
}

export async function cleanupDriveJobOnServer(jobId: string): Promise<void> {
  try {
    await fetch(`/api/bibliography/drive/job/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
  } catch {
    // non-fatal cleanup
  }
}

export interface ProcessDriveDocProgress {
  phase: 'checking' | 'downloading' | 'extracting' | 'ocr' | 'saving' | 'done';
  message: string;
  processedPages: number;
  totalPages: number;
  ocrProcessedCount: number;
  ocrPendingCount: number;
  sizeBytes?: number;
  engine?: string;
}

export interface ProcessDriveDocResult {
  prepared: DrivePrepareResult;
  pages: Array<{ page: number; text: string }>;
  plainText: string;
  ocrPendingPages: number[];
  ocrProcessedPages: number[];
  failedPages: Array<{ page: number; reason: string }>;
  completed: boolean;
  cancelled: boolean;
  statusTag: 'available' | 'partial' | 'ocr-required' | 'processing-error';
  warning?: string;
}

/**
 * Orquesta la lectura controlada desde Google Drive en streaming + lotes paginados
 * con reintentos, continuidad mediante checkpoints y soporte opcional de OCR por página.
 */
export async function processDriveDocumentInBatches(params: {
  fileId: string;
  accessToken: string;
  ownerId?: string;
  docId?: string;
  existingPages?: Array<{ page: number; text: string }>;
  resumeFromCheckpoint?: boolean;
  forceRedownload?: boolean;
  enableOcr?: boolean;
  ocrOnlyPages?: number[];
  onRenewToken?: () => Promise<string | null>;
  onProgress?: (progress: ProcessDriveDocProgress) => void;
  onBatchSaved?: (accumulatedPages: Array<{ page: number; text: string }>, checkpoint: DriveCheckpoint) => Promise<void>;
  signal?: AbortSignal;
}): Promise<ProcessDriveDocResult> {
  let token = params.accessToken;

  const prepareWithAuthRetry = async (): Promise<DrivePrepareResult> => {
    params.onProgress?.({
      phase: 'downloading',
      message: 'Verificando permisos y preparando descarga controlada desde Google Drive...',
      processedPages: params.existingPages?.length ?? 0,
      totalPages: 0,
      ocrProcessedCount: 0,
      ocrPendingCount: 0,
    });
    try {
      return await prepareDriveJobOnServer({
        fileId: params.fileId,
        accessToken: token,
        ownerId: params.ownerId,
        forceRedownload: params.forceRedownload,
        signal: params.signal,
      });
    } catch (err) {
      if (
        err instanceof DriveLargeDocError &&
        err.code === 'TOKEN_EXPIRED' &&
        params.onRenewToken
      ) {
        const renewed = await params.onRenewToken();
        if (renewed) {
          token = renewed;
          return prepareDriveJobOnServer({
            fileId: params.fileId,
            accessToken: token,
            ownerId: params.ownerId,
            forceRedownload: params.forceRedownload,
            signal: params.signal,
          });
        }
      }
      throw err;
    }
  };

  const prepared = await prepareWithAuthRetry();

  // Acumular páginas existentes si estamos reanudando o ejecutando OCR sobre páginas puntuales
  const pageMap = new Map<number, string>();
  if ((params.resumeFromCheckpoint || (params.ocrOnlyPages && params.ocrOnlyPages.length > 0)) && params.existingPages) {
    for (const p of params.existingPages) {
      if (p.page > 0 && p.text.trim()) {
        pageMap.set(p.page, p.text);
      }
    }
  }

  const prevCheckpoint = getDriveCheckpoint(params.fileId);
  const canResume =
    Boolean(params.resumeFromCheckpoint) &&
    prevCheckpoint &&
    prevCheckpoint.modifiedTime === prepared.access.modifiedTime &&
    prevCheckpoint.nextStartPage >= 1 &&
    prevCheckpoint.nextStartPage <= Math.max(1, prepared.totalPages);

  const isOcrOnly = Array.isArray(params.ocrOnlyPages) && params.ocrOnlyPages.length > 0;
  const totalPages = prepared.totalPages;
  const batchSize = params.enableOcr ? 2 : prepared.extractionEngine === 'ghostscript' ? 8 : 15;

  let currentStart = isOcrOnly
    ? params.ocrOnlyPages![0]
    : canResume && prevCheckpoint
      ? prevCheckpoint.nextStartPage
      : 1;
  let remainingOcrTargets = isOcrOnly ? [...params.ocrOnlyPages!].sort((a, b) => a - b) : [];
  let ocrPendingPages: number[] = [];
  let ocrProcessedPages: number[] = [];
  let failedPages: Array<{ page: number; reason: string }> = [];
  let cancelled = false;
  let lastBatchCompleted = totalPages === 0;
  let batchesSinceSave = 0;

  while (totalPages > 0) {
    if (params.signal?.aborted) {
      cancelled = true;
      break;
    }

    const activeTargets = isOcrOnly ? remainingOcrTargets.slice(0, batchSize) : undefined;
    if (isOcrOnly && (!activeTargets || activeTargets.length === 0)) {
      lastBatchCompleted = true;
      break;
    }

    params.onProgress?.({
      phase: params.enableOcr ? 'ocr' : 'extracting',
      message: isOcrOnly
        ? `Ejecutando OCR en páginas ${activeTargets!.join(', ')} (${pageMap.size} con texto de ${totalPages})...`
        : `Extrayendo páginas ${currentStart}–${Math.min(totalPages, currentStart + batchSize - 1)} de ${totalPages}...`,
      processedPages: Math.min(totalPages, currentStart - 1),
      totalPages,
      ocrProcessedCount: ocrProcessedPages.length,
      ocrPendingCount: ocrPendingPages.length,
      sizeBytes: prepared.sizeBytes,
      engine: prepared.extractionEngine,
    });

    let batchRes: DriveBatchResult | null = null;
    let attempt = 0;
    while (attempt < 3 && !batchRes) {
      try {
        batchRes = await processDriveBatchOnServer({
          jobId: prepared.jobId,
          startPage: currentStart,
          batchSize,
          enableOcr: Boolean(params.enableOcr),
          targetPages: activeTargets,
          signal: params.signal,
        });
      } catch (err) {
        if (err instanceof DriveLargeDocError && err.code === 'CANCELLED') {
          cancelled = true;
          break;
        }
        if (
          err instanceof DriveLargeDocError &&
          (err.code === 'OCR_AUTH_ERROR' || err.code === 'OCR_QUOTA_EXCEEDED' || err.code === 'JOB_NOT_FOUND')
        ) {
          throw err;
        }
        attempt += 1;
        if (attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }

    if (cancelled || !batchRes) {
      cancelled = true;
      break;
    }

    for (const p of batchRes.pages) {
      if (p.text.trim()) {
        pageMap.set(p.page, p.text);
      }
    }

    ocrPendingPages = batchRes.ocrPendingPages;
    ocrProcessedPages = batchRes.ocrProcessedPages;
    failedPages = batchRes.failedPages;
    lastBatchCompleted = batchRes.completed;

    if (isOcrOnly) {
      const doneSet = new Set(activeTargets);
      remainingOcrTargets = remainingOcrTargets.filter((n) => !doneSet.has(n));
    } else {
      currentStart = batchRes.nextStartPage;
    }

    const checkpoint: DriveCheckpoint = {
      driveFileId: params.fileId,
      docId: params.docId,
      jobId: prepared.jobId,
      modifiedTime: prepared.access.modifiedTime,
      nextStartPage: isOcrOnly ? totalPages + 1 : currentStart,
      totalPages,
      ocrPendingPages,
      ocrProcessedPages,
      processedPagesCount: batchRes.processedCount,
      extractionEngine: prepared.extractionEngine,
      updatedAt: new Date().toISOString(),
    };
    saveDriveCheckpoint(checkpoint);

    batchesSinceSave += 1;
    const accumulated = Array.from(pageMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([page, text]) => ({ page, text }));

    if (params.onBatchSaved && (batchesSinceSave >= 2 || !batchRes.hasMore || isOcrOnly)) {
      batchesSinceSave = 0;
      params.onProgress?.({
        phase: 'saving',
        message: `Guardando avance (${accumulated.length} págs. con texto de ${totalPages})...`,
        processedPages: batchRes.processedCount,
        totalPages,
        ocrProcessedCount: ocrProcessedPages.length,
        ocrPendingCount: ocrPendingPages.length,
        sizeBytes: prepared.sizeBytes,
        engine: prepared.extractionEngine,
      });
      await params.onBatchSaved(accumulated, checkpoint);
    }

    if (!batchRes.hasMore && !isOcrOnly) {
      break;
    }
  }

  const finalPages = Array.from(pageMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([page, text]) => ({ page, text }));
  const plainText = finalPages.map((p) => p.text).join('\n\n');

  let statusTag: ProcessDriveDocResult['statusTag'] = 'available';
  let warning: string | undefined;

  if (cancelled) {
    statusTag = 'partial';
    warning = `[ANALISIS_PARCIAL] Procesamiento pausado en la página ${Math.max(1, currentStart - 1)} de ${totalPages} (${finalPages.length} páginas con texto guardadas). Podés continuar cuando quieras sin reiniciar.`;
  } else if (finalPages.length === 0 && ocrPendingPages.length > 0) {
    statusTag = 'ocr-required';
    warning = `[REQUIERE_OCR] Este PDF (${totalPages} págs.) no contiene texto seleccionable (es escaneado o basado en imágenes). Usá el botón "Ejecutar OCR" para reconocer sus páginas.`;
  } else if (finalPages.length === 0) {
    statusTag = 'processing-error';
    warning = `[ERROR_PROCESAMIENTO] ${prepared.warning || 'No se pudo extraer texto legible del documento.'}`;
  } else if (ocrPendingPages.length > 0 && ocrPendingPages.length <= totalPages) {
    statusTag = 'ocr-required';
    warning = `[REQUIERE_OCR] Se indexaron ${finalPages.length} páginas con texto. Hay ${ocrPendingPages.length} página(s) escaneada(s) sin texto seleccionable (pág. ${ocrPendingPages.slice(0, 8).join(', ')}${ocrPendingPages.length > 8 ? '…' : ''}). Podés ejecutar OCR para completarlas.`;
  } else if (failedPages.length > 0 || !lastBatchCompleted) {
    statusTag = 'partial';
    warning = `[ANALISIS_PARCIAL] Se indexaron ${finalPages.length} de ${totalPages} páginas (${failedPages.length} con error). Podés reintentar o continuar el análisis.`;
  } else {
    // Limpiar checkpoint y archivo temporal en disco cuando finalizó completamente
    clearDriveCheckpoint(params.fileId);
    void cleanupDriveJobOnServer(prepared.jobId);
  }

  params.onProgress?.({
    phase: 'done',
    message: warning ? warning.replace(/^\[[A-Z_]+\]\s*/, '') : `Indexación completa: ${finalPages.length} ${prepared.hasRealPagination ? 'páginas reales' : 'secciones'}.`,
    processedPages: totalPages,
    totalPages,
    ocrProcessedCount: ocrProcessedPages.length,
    ocrPendingCount: ocrPendingPages.length,
    sizeBytes: prepared.sizeBytes,
    engine: prepared.extractionEngine,
  });

  return {
    prepared,
    pages: finalPages,
    plainText,
    ocrPendingPages,
    ocrProcessedPages,
    failedPages,
    completed: statusTag === 'available',
    cancelled,
    statusTag,
    warning,
  };
}

/**
 * Mantiene compatibilidad con documentos que solo tienen un enlace de Drive/Docs.
 */
export function extractDriveIdFromDoc(doc: KnowledgeDocument): string | null {
  if (doc.driveFileId && doc.driveFileId.trim().length >= 5) return doc.driveFileId.trim();
  const url = doc.sourceUrl || doc.driveWebViewLink || '';
  if (!url) return null;
  const docMatch = url.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docMatch) return docMatch[1];
  const fileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (fileMatch) return fileMatch[1];
  const idMatch = url.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idMatch && url.includes('drive.google.com')) return idMatch[1];
  return null;
}
