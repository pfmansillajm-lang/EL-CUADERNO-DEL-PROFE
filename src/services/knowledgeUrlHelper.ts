import { DocumentPageChunk, KnowledgeDocument } from '../types/knowledge';
import {
  DriveLargeDocError,
  extractDriveIdFromDoc,
  processDriveDocumentInBatches,
} from './driveLargeDocClient';

export type DocumentIndexStatus =
  | 'pending'
  | 'extracting'
  | 'extracted'
  | 'indexing'
  | 'indexed'
  | 'partial'
  | 'ocr-required'
  | 'access-error'
  | 'extraction-error'
  | 'manual-required';

export type UrlSourceType = 'pdf' | 'web' | 'google-drive' | 'google-docs';

export const INDEX_STATUS_LABELS: Record<DocumentIndexStatus, string> = {
  pending: 'Pendiente de análisis',
  extracting: 'Analizando',
  extracted: 'Analizando',
  indexing: 'Analizando',
  indexed: 'Disponible para consulta',
  partial: 'Análisis parcial',
  'ocr-required': 'Requiere OCR',
  'access-error': 'Error de acceso',
  'extraction-error': 'Error de procesamiento',
  'manual-required': 'Pendiente de análisis',
};

export const URL_SOURCE_TYPE_LABELS: Record<UrlSourceType, string> = {
  pdf: 'PDF público',
  web: 'Página web o artículo',
  'google-drive': 'Google Drive',
  'google-docs': 'Google Docs',
};

const WARNING_PREFIX_MAP = {
  'access-error': '[ERROR_ACCESO]',
  'extraction-error': '[ERROR_EXTRACCION]',
  'processing-error': '[ERROR_PROCESAMIENTO]',
  'ocr-required': '[REQUIERE_OCR]',
  partial: '[ANALISIS_PARCIAL]',
  pending: '[PENDIENTE_ANALISIS]',
  'manual-required': '[CARGA_MANUAL]',
} as const;

type PrefixStatusKey = keyof typeof WARNING_PREFIX_MAP;

const ALL_PREFIX_REGEX =
  /^\[(?:ERROR_ACCESO|ERROR_EXTRACCION|ERROR_PROCESAMIENTO|REQUIERE_OCR|ANALISIS_PARCIAL|PENDIENTE_ANALISIS|CARGA_MANUAL)\]\s*/i;

export function formatStatusWarningPrefix(
  status: PrefixStatusKey,
  message: string
): string {
  const prefix = WARNING_PREFIX_MAP[status];
  const clean = message.trim().replace(ALL_PREFIX_REGEX, '');
  return `${prefix} ${clean}`.slice(0, 790);
}

export function stripStatusWarningPrefix(warning?: string | null): string {
  if (!warning) return '';
  return warning.replace(ALL_PREFIX_REGEX, '').trim();
}

export function parseWarningStatus(
  warning?: string | null
): 'access-error' | 'extraction-error' | 'ocr-required' | 'partial' | 'pending' | 'manual-required' | null {
  if (!warning) return null;
  if (warning.startsWith(WARNING_PREFIX_MAP['access-error'])) return 'access-error';
  if (warning.startsWith(WARNING_PREFIX_MAP['processing-error'])) return 'extraction-error';
  if (warning.startsWith(WARNING_PREFIX_MAP['extraction-error'])) return 'extraction-error';
  if (warning.startsWith(WARNING_PREFIX_MAP['ocr-required'])) return 'ocr-required';
  if (warning.startsWith(WARNING_PREFIX_MAP.partial)) return 'partial';
  if (warning.startsWith(WARNING_PREFIX_MAP.pending)) return 'pending';
  if (warning.startsWith(WARNING_PREFIX_MAP['manual-required'])) return 'manual-required';
  return null;
}

export interface DocumentIndexStateInfo {
  status: DocumentIndexStatus;
  label: string;
  tone: 'success' | 'info' | 'warning' | 'danger';
  detail: string;
  isReadyForAi: boolean;
  canRetryFromUrl: boolean;
  canUploadManual: boolean;
  canProcessFromDrive: boolean;
  needsOcrAction: boolean;
  isPartial: boolean;
}

export function hasDocumentIndexedContent(doc: KnowledgeDocument): boolean {
  if (Array.isArray(doc.pages) && doc.pages.length > 0) return true;
  if ((doc.chunkCount ?? 0) > 0) return true;
  if (typeof doc.plainText === 'string' && doc.plainText.trim().length >= 20) return true;
  return false;
}

export function getDocumentIndexStatus(
  doc: KnowledgeDocument,
  liveStage?: 'extracting' | 'extracted' | 'indexing' | null
): DocumentIndexStateInfo {
  const hasUrl = Boolean(doc.sourceUrl && /^https?:\/\//i.test(doc.sourceUrl.trim()));
  const hasDrive = Boolean(extractDriveIdFromDoc(doc));
  const hasContent = hasDocumentIndexedContent(doc);
  const cleanWarning = stripStatusWarningPrefix(doc.extractionWarning);
  const warningStatus = parseWarningStatus(doc.extractionWarning);
  const looksLikeOcrNeeded =
    warningStatus === 'ocr-required' ||
    /ocr|escanead|sin texto seleccionable|basado en im[aá]genes/i.test(cleanWarning);

  if (liveStage) {
    return {
      status: liveStage,
      label: INDEX_STATUS_LABELS[liveStage],
      tone: 'info',
      detail: '',
      isReadyForAi: false,
      canRetryFromUrl: false,
      canUploadManual: false,
      canProcessFromDrive: false,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  // Estado parcial explícito (tiene páginas guardadas, pero falta continuar el documento)
  if (warningStatus === 'partial') {
    return {
      status: 'partial',
      label: INDEX_STATUS_LABELS.partial,
      tone: 'warning',
      detail: cleanWarning,
      isReadyForAi: hasContent,
      canRetryFromUrl: hasUrl && !hasDrive,
      canUploadManual: true,
      canProcessFromDrive: hasDrive,
      needsOcrAction: false,
      isPartial: true,
    };
  }

  // Requiere OCR (sin texto o con páginas escaneadas pendientes)
  if (warningStatus === 'ocr-required' || (!hasContent && looksLikeOcrNeeded)) {
    return {
      status: 'ocr-required',
      label: INDEX_STATUS_LABELS['ocr-required'],
      tone: 'warning',
      detail: cleanWarning || 'Este PDF contiene páginas escaneadas que requieren OCR.',
      isReadyForAi: hasContent,
      canRetryFromUrl: hasUrl && !hasDrive,
      canUploadManual: true,
      canProcessFromDrive: hasDrive,
      needsOcrAction: hasDrive,
      isPartial: false,
    };
  }

  if (hasContent) {
    return {
      status: 'indexed',
      label: INDEX_STATUS_LABELS.indexed,
      tone: 'success',
      detail: cleanWarning,
      isReadyForAi: true,
      canRetryFromUrl: hasUrl && !hasDrive,
      canUploadManual: true,
      canProcessFromDrive: hasDrive,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  if (warningStatus === 'access-error') {
    return {
      status: 'access-error',
      label: INDEX_STATUS_LABELS['access-error'],
      tone: 'danger',
      detail: cleanWarning,
      isReadyForAi: false,
      canRetryFromUrl: hasUrl && !hasDrive,
      canUploadManual: true,
      canProcessFromDrive: hasDrive,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  if (warningStatus === 'extraction-error') {
    return {
      status: 'extraction-error',
      label: INDEX_STATUS_LABELS['extraction-error'],
      tone: 'danger',
      detail: cleanWarning,
      isReadyForAi: false,
      canRetryFromUrl: hasUrl && !hasDrive,
      canUploadManual: true,
      canProcessFromDrive: hasDrive,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  // Documentos que ya están en Google Drive (incluidos antiguos [CARGA_MANUAL] por límite >25 MB)
  // ya NO piden carga manual: quedan listos para analizar directo desde Drive.
  if (hasDrive) {
    return {
      status: 'pending',
      label: INDEX_STATUS_LABELS.pending,
      tone: 'warning',
      detail:
        cleanWarning && !/supera el l[ií]mite de 25\s*mb/i.test(cleanWarning)
          ? cleanWarning
          : 'El archivo original está disponible en tu Google Drive. Podés analizarlo directamente sin descargarlo ni volverlo a subir.',
      isReadyForAi: false,
      canRetryFromUrl: false,
      canUploadManual: false,
      canProcessFromDrive: true,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  if (warningStatus === 'manual-required') {
    return {
      status: 'pending',
      label: 'Pendiente de análisis',
      tone: 'warning',
      detail:
        cleanWarning ||
        'Este registro no tiene texto extraído todavía. Vinculalo a Google Drive o cargá el archivo para analizarlo.',
      isReadyForAi: false,
      canRetryFromUrl: hasUrl,
      canUploadManual: true,
      canProcessFromDrive: false,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  if (hasUrl) {
    return {
      status: 'pending',
      label: INDEX_STATUS_LABELS.pending,
      tone: 'warning',
      detail: 'El enlace fue guardado pero su contenido todavía no fue extraído ni indexado.',
      isReadyForAi: false,
      canRetryFromUrl: true,
      canUploadManual: true,
      canProcessFromDrive: false,
      needsOcrAction: false,
      isPartial: false,
    };
  }

  return {
    status: 'pending',
    label: INDEX_STATUS_LABELS.pending,
    tone: 'warning',
    detail: cleanWarning || 'Esta ficha todavía no tiene contenido extraído ni enlace de origen.',
    isReadyForAi: false,
    canRetryFromUrl: false,
    canUploadManual: true,
    canProcessFromDrive: false,
    needsOcrAction: false,
    isPartial: false,
  };
}

export function classifyBibliographyUrl(rawUrl: string): {
  isValid: boolean;
  normalizedUrl: string;
  sourceType: UrlSourceType;
  driveFileId?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { isValid: false, normalizedUrl: '', sourceType: 'web' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { isValid: false, normalizedUrl: trimmed, sourceType: 'web' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { isValid: false, normalizedUrl: trimmed, sourceType: 'web' };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  if (host === 'docs.google.com') {
    const docMatch = path.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
    if (docMatch) {
      return {
        isValid: true,
        normalizedUrl: parsed.toString(),
        sourceType: 'google-docs',
        driveFileId: docMatch[1],
      };
    }
  }

  if (host === 'drive.google.com') {
    const fileMatch = path.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch) {
      return {
        isValid: true,
        normalizedUrl: parsed.toString(),
        sourceType: 'google-drive',
        driveFileId: fileMatch[1],
      };
    }
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
      return {
        isValid: true,
        normalizedUrl: parsed.toString(),
        sourceType: 'google-drive',
        driveFileId: idParam,
      };
    }
  }

  if (/\.pdf(\?|$)/i.test(path + parsed.search)) {
    return {
      isValid: true,
      normalizedUrl: parsed.toString(),
      sourceType: 'pdf',
    };
  }

  return {
    isValid: true,
    normalizedUrl: parsed.toString(),
    sourceType: 'web',
  };
}

export interface UrlExtractedDocumentResult {
  sourceType: UrlSourceType;
  driveFileId?: string;
  finalUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  hasRealPagination: boolean;
  pageCount: number;
  pages: DocumentPageChunk[];
  plainText: string;
  suggestedTitle: string;
  suggestedAuthor: string;
  viaDriveOAuth?: boolean;
  warning?: string;
}

export class UrlImportError extends Error {
  code: string;
  status: 'access-error' | 'extraction-error' | 'manual-required';
  sourceType: UrlSourceType;
  driveFileId?: string;
  suggestion?: string;
  httpStatus: number | null;

  constructor(params: {
    message: string;
    code: string;
    status: 'access-error' | 'extraction-error' | 'manual-required';
    sourceType: UrlSourceType;
    driveFileId?: string;
    suggestion?: string;
    httpStatus?: number | null;
  }) {
    super(params.message);
    this.name = 'UrlImportError';
    this.code = params.code;
    this.status = params.status;
    this.sourceType = params.sourceType;
    this.driveFileId = params.driveFileId;
    this.suggestion = params.suggestion;
    this.httpStatus = params.httpStatus ?? null;
  }

  toWarningString(): string {
    const combined = this.suggestion ? `${this.message} ${this.suggestion}` : this.message;
    return formatStatusWarningPrefix(this.status, combined);
  }
}

function mapErrorCodeToStatus(
  code: string
): 'access-error' | 'extraction-error' | 'manual-required' {
  switch (code) {
    case 'AUTH_REQUIRED':
    case 'ACCESS_DENIED':
    case 'NOT_FOUND':
    case 'BLOCKED_URL':
    case 'TIMEOUT':
    case 'FETCH_ERROR':
      return 'access-error';
    case 'MANUAL_REQUIRED':
    case 'UNSUPPORTED_CONTENT':
    case 'EMPTY_CONTENT':
      return 'manual-required';
    default:
      return 'extraction-error';
  }
}

async function tryExtractFromDriveOAuth(params: {
  fileId: string;
  sourceType: UrlSourceType;
  originalUrl: string;
  accessToken: string;
  onRenewToken?: () => Promise<string | null>;
}): Promise<UrlExtractedDocumentResult> {
  try {
    const result = await processDriveDocumentInBatches({
      fileId: params.fileId,
      accessToken: params.accessToken,
      onRenewToken: params.onRenewToken,
      enableOcr: false,
    });

    if (result.statusTag === 'ocr-required' && result.pages.length === 0) {
      throw new UrlImportError({
        code: 'MANUAL_REQUIRED',
        status: 'manual-required',
        sourceType: params.sourceType,
        driveFileId: result.prepared.access.id,
        message:
          result.warning ||
          'Este PDF de Google Drive no contiene texto seleccionable (es escaneado o basado en imágenes).',
        suggestion:
          'Abrí la ficha del documento y presioná "Ejecutar OCR" para procesarlo directamente desde Drive.',
      });
    }

    if (result.pages.length === 0) {
      throw new UrlImportError({
        code: 'EXTRACTION_ERROR',
        status: 'extraction-error',
        sourceType: params.sourceType,
        driveFileId: result.prepared.access.id,
        message: result.warning || 'No se pudo extraer texto legible del archivo de Google Drive.',
        suggestion: 'Reintentá desde la ficha del documento vinculado a Google Drive.',
      });
    }

    return {
      sourceType: params.sourceType,
      driveFileId: result.prepared.access.id,
      finalUrl: result.prepared.access.webViewLink || params.originalUrl,
      fileName: result.prepared.fileName,
      mimeType: result.prepared.mimeType,
      sizeBytes: result.prepared.sizeBytes,
      sha256: result.prepared.sha256,
      hasRealPagination: result.prepared.hasRealPagination,
      pageCount: result.pages.length,
      pages: result.pages,
      plainText: result.plainText,
      suggestedTitle: result.prepared.suggestedTitle,
      suggestedAuthor: result.prepared.suggestedAuthor,
      viaDriveOAuth: true,
      warning: result.warning,
    };
  } catch (err) {
    if (err instanceof UrlImportError) throw err;
    if (err instanceof DriveLargeDocError) {
      const isAccess =
        err.code === 'TOKEN_EXPIRED' ||
        err.code === 'ACCESS_DENIED' ||
        err.code === 'NOT_FOUND';
      throw new UrlImportError({
        code: isAccess ? (err.code === 'NOT_FOUND' ? 'NOT_FOUND' : 'ACCESS_DENIED') : 'EXTRACTION_ERROR',
        status: isAccess ? 'access-error' : 'extraction-error',
        sourceType: params.sourceType,
        driveFileId: params.fileId,
        httpStatus: err.status,
        message: err.message,
        suggestion:
          err.suggestion ||
          'Verificá que tu cuenta personal de Google tenga permiso de lectura sobre ese archivo.',
      });
    }
    throw new UrlImportError({
      code: 'EXTRACTION_ERROR',
      status: 'extraction-error',
      sourceType: params.sourceType,
      driveFileId: params.fileId,
      message: err instanceof Error ? err.message : 'No se pudo extraer el texto del archivo de Drive.',
      suggestion: 'Intentá nuevamente desde el importador de Google Drive.',
    });
  }
}

export async function fetchAndExtractFromUrl(params: {
  url: string;
  driveAccessToken?: string | null;
  onRenewToken?: () => Promise<string | null>;
  onStage?: (stage: 'extracting' | 'extracted') => void;
}): Promise<UrlExtractedDocumentResult> {
  const classified = classifyBibliographyUrl(params.url);
  if (!classified.isValid) {
    throw new UrlImportError({
      code: 'INVALID_URL',
      status: 'access-error',
      sourceType: classified.sourceType,
      message: 'El enlace ingresado no es una URL válida (debe comenzar con http:// o https://).',
      suggestion: 'Revisá la dirección e intentá nuevamente.',
    });
  }

  params.onStage?.('extracting');

  let res: Response;
  try {
    res = await fetch('/api/bibliography/fetch-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: classified.normalizedUrl }),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    throw new UrlImportError({
      code: 'NETWORK_ERROR',
      status: 'access-error',
      sourceType: classified.sourceType,
      driveFileId: classified.driveFileId,
      message: `No se pudo contactar al servicio de extracción de enlaces.${detail ? ` (${detail})` : ''}`,
      suggestion: 'Revisá tu conexión o subí el PDF manualmente.',
    });
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new UrlImportError({
      code: 'NON_JSON_RESPONSE',
      status: 'extraction-error',
      sourceType: classified.sourceType,
      driveFileId: classified.driveFileId,
      httpStatus: res.status,
      message: `El servicio devolvió una respuesta inesperada (HTTP ${res.status}, tipo ${contentType || 'desconocido'}).`,
      suggestion: 'Reintentá en unos instantes o cargá el documento manualmente.',
    });
  }

  const payload = (await res.json()) as Record<string, unknown>;

  if (!res.ok) {
    const code = String(payload.code ?? 'FETCH_ERROR');
    const sourceType = (String(payload.sourceType ?? classified.sourceType) as UrlSourceType);
    const driveFileId =
      typeof payload.driveFileId === 'string'
        ? payload.driveFileId
        : classified.driveFileId;

    // Respaldo automático con Google Drive OAuth (streaming hasta 200 MB)
    if (
      (code === 'AUTH_REQUIRED' || code === 'TOO_LARGE' || code === 'ACCESS_DENIED') &&
      driveFileId &&
      (sourceType === 'google-drive' || sourceType === 'google-docs')
    ) {
      let token = params.driveAccessToken ?? null;
      if (!token && params.onRenewToken) {
        token = await params.onRenewToken();
      }
      if (token) {
        const driveResult = await tryExtractFromDriveOAuth({
          fileId: driveFileId,
          sourceType,
          originalUrl: classified.normalizedUrl,
          accessToken: token,
          onRenewToken: params.onRenewToken,
        });
        params.onStage?.('extracted');
        return driveResult;
      }
    }

    throw new UrlImportError({
      code,
      status: mapErrorCodeToStatus(code),
      sourceType,
      driveFileId,
      httpStatus: res.status,
      message: String(
        payload.error ?? 'No se pudo obtener el contenido desde el enlace.'
      ),
      suggestion:
        typeof payload.suggestion === 'string' ? payload.suggestion : undefined,
    });
  }

  const pages = Array.isArray(payload.pages)
    ? (payload.pages as DocumentPageChunk[])
    : [];
  const plainText = String(payload.plainText ?? '');

  if (pages.length === 0 || plainText.trim().length < 20) {
    throw new UrlImportError({
      code: 'MANUAL_REQUIRED',
      status: 'manual-required',
      sourceType: (String(payload.sourceType ?? classified.sourceType) as UrlSourceType),
      driveFileId:
        typeof payload.driveFileId === 'string'
          ? payload.driveFileId
          : classified.driveFileId,
      httpStatus: res.status,
      message: 'El enlace respondió, pero no aportó texto suficiente para indexar.',
      suggestion: 'Subí el archivo PDF o pegá el contenido manualmente sobre esta ficha.',
    });
  }

  params.onStage?.('extracted');

  return {
    sourceType: (String(payload.sourceType ?? classified.sourceType) as UrlSourceType),
    driveFileId:
      typeof payload.driveFileId === 'string'
        ? payload.driveFileId
        : classified.driveFileId,
    finalUrl: String(payload.finalUrl ?? classified.normalizedUrl),
    fileName: String(payload.fileName ?? 'documento'),
    mimeType: String(payload.mimeType ?? 'text/plain'),
    sizeBytes: Number(payload.sizeBytes ?? 0),
    sha256: String(payload.sha256 ?? ''),
    hasRealPagination: Boolean(payload.hasRealPagination),
    pageCount: Number(payload.pageCount ?? pages.length),
    pages,
    plainText,
    suggestedTitle: String(payload.suggestedTitle ?? ''),
    suggestedAuthor: String(payload.suggestedAuthor ?? ''),
  };
}
