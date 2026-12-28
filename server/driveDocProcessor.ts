import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import { getDocumentProxy, getMeta } from 'unpdf';

const execFileAsync = promisify(execFile);

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
export const DRIVE_GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
export const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

// Límite alineado con firestore.rules (driveSizeBytes <= 200_000_000)
export const MAX_DRIVE_DOC_BYTES = 200 * 1024 * 1024;
// Umbral para cambiar automáticamente de unpdf (PDF.js independiente de fuentes del SO) a Ghostscript txtwrite (bajo consumo de RAM)
export const UNPDF_MEMORY_THRESHOLD_BYTES = 120 * 1024 * 1024;
// Mínimo de caracteres alfanuméricos para considerar que una página tiene texto seleccionable real
const MIN_PAGE_TEXT_CHARS = 30;
// Máximo tiempo de vida de trabajos temporales en disco (6 horas)
const JOB_TTL_MS = 6 * 60 * 60 * 1000;
const JOBS_ROOT = path.join(os.tmpdir(), 'cuaderno-drive-jobs');

const FILE_ID_RE = /^[a-zA-Z0-9_-]{5,200}$/;
const JOB_ID_RE = /^[a-f0-9]{32}$/;

export interface DriveFileAccessInfo {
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

export interface JobPageEntry {
  page: number;
  text: string;
  method: 'text' | 'ocr' | 'empty';
}

export interface DriveJobState {
  jobId: string;
  driveFileId: string;
  originalDriveFileId: string;
  fileName: string;
  mimeType: string;
  sourceFilePath: string;
  sizeBytes: number;
  sha256: string;
  modifiedTime: string;
  webViewLink?: string;
  hasRealPagination: boolean;
  totalPages: number;
  extractionEngine: 'unpdf' | 'ghostscript' | 'mammoth' | 'text';
  suggestedTitle: string;
  suggestedAuthor: string;
  processedPages: number[];
  ocrPendingPages: number[];
  ocrProcessedPages: number[];
  failedPages: Array<{ page: number; reason: string }>;
  createdAt: number;
  updatedAt: number;
  warning?: string;
}

export class DriveProcessorError extends Error {
  status: number;
  code: string;
  suggestion?: string;
  detail?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    suggestion?: string;
    detail?: string;
  }) {
    super(params.message);
    this.name = 'DriveProcessorError';
    this.status = params.status;
    this.code = params.code;
    this.suggestion = params.suggestion;
    this.detail = params.detail;
  }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length >= 10 && token.length <= 4096 ? token : null;
}

export function validateDriveFileId(raw: unknown): string {
  const id = String(raw ?? '').trim();
  if (!FILE_ID_RE.test(id)) {
    throw new DriveProcessorError({
      status: 400,
      code: 'INVALID_DRIVE_FILE_ID',
      message: 'El identificador de archivo de Google Drive no es válido.',
    });
  }
  return id;
}

export function validateJobId(raw: unknown): string {
  const id = String(raw ?? '').trim().toLowerCase();
  if (!JOB_ID_RE.test(id)) {
    throw new DriveProcessorError({
      status: 400,
      code: 'INVALID_JOB_ID',
      message: 'El identificador de proceso temporal no es válido.',
    });
  }
  return id;
}

function getJobDir(jobId: string): string {
  const resolved = path.resolve(JOBS_ROOT, jobId);
  if (!resolved.startsWith(path.resolve(JOBS_ROOT) + path.sep)) {
    throw new DriveProcessorError({
      status: 400,
      code: 'INVALID_JOB_ID',
      message: 'Ruta de trabajo temporal inválida.',
    });
  }
  return resolved;
}

function ensureJobsRoot(): void {
  fs.mkdirSync(JOBS_ROOT, { recursive: true });
}

export function pruneExpiredDriveJobs(): void {
  try {
    if (!fs.existsSync(JOBS_ROOT)) return;
    const now = Date.now();
    for (const entry of fs.readdirSync(JOBS_ROOT)) {
      if (!JOB_ID_RE.test(entry)) continue;
      const dir = path.join(JOBS_ROOT, entry);
      try {
        const statePath = path.join(dir, 'state.json');
        let lastTouched = fs.statSync(dir).mtimeMs;
        if (fs.existsSync(statePath)) {
          const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<DriveJobState>;
          if (typeof parsed.updatedAt === 'number') {
            lastTouched = parsed.updatedAt;
          }
        }
        if (now - lastTouched > JOB_TTL_MS) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
        // ignore single-entry cleanup errors
      }
    }
  } catch {
    // ignore root cleanup errors
  }
}

export function buildStableJobId(fileId: string, tokenFingerprint: string): string {
  return crypto
    .createHash('sha256')
    .update(`cuaderno-drive-job:${tokenFingerprint}:${fileId}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Huella corta irreversible del propietario sin guardar ni exponer el token OAuth.
 * Permite aislar trabajos temporales por usuario/sesión.
 */
export function buildOwnerScopeKey(rawOwnerHint: string | undefined, bearerToken: string): string {
  const hint = (rawOwnerHint ?? '').trim().slice(0, 128);
  const basis = hint ? `uid:${hint}` : `tok:${crypto.createHash('sha256').update(bearerToken).digest('hex').slice(0, 16)}`;
  return crypto.createHash('sha256').update(basis).digest('hex').slice(0, 16);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: { retries?: number; timeoutMs?: number }
): Promise<Response> {
  const maxRetries = options?.retries ?? 3;
  const timeoutMs = options?.timeoutMs ?? 60_000;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const waitMs = 600 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const waitMs = 600 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('No se pudo conectar con Google Drive tras varios reintentos.');
}

async function mapDriveHttpError(res: Response): Promise<DriveProcessorError> {
  let detail = '';
  let reasonCode = '';
  try {
    const rawText = await res.text();
    detail = rawText.slice(0, 320);
    const parsed = JSON.parse(rawText) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    if (parsed?.error?.message) detail = parsed.error.message;
    reasonCode = parsed?.error?.errors?.[0]?.reason ?? '';
  } catch {
    // ignore body parse failure
  }

  if (res.status === 401) {
    return new DriveProcessorError({
      status: 401,
      code: 'TOKEN_EXPIRED',
      message: 'La autorización de Google Drive venció. Renová la conexión con tu cuenta de Google.',
      suggestion: 'Tocá "Renovar autorización" y volvé a intentar.',
      detail,
    });
  }

  if (res.status === 403) {
    if (reasonCode === 'exportSizeLimitExceeded') {
      return new DriveProcessorError({
        status: 403,
        code: 'EXPORT_SIZE_LIMIT',
        message: 'El documento de Google Docs supera el límite de exportación en PDF de Drive (10 MB).',
        detail,
      });
    }
    if (reasonCode === 'cannotDownloadFile' || reasonCode === 'fileNotDownloadable') {
      return new DriveProcessorError({
        status: 403,
        code: 'ACCESS_DENIED',
        message: 'El propietario de este archivo en Google Drive restringió la descarga.',
        suggestion: 'Solicitá permiso de descarga o creá una copia propia en tu Drive.',
        detail,
      });
    }
    return new DriveProcessorError({
      status: 403,
      code: 'ACCESS_DENIED',
      message: 'Google Drive denegó el acceso a este archivo.',
      suggestion: 'Verificá que tu cuenta personal tenga permiso de lectura sobre el documento.',
      detail,
    });
  }

  if (res.status === 404) {
    return new DriveProcessorError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'El archivo ya no existe en tu Google Drive o fue movido/eliminado.',
      detail,
    });
  }

  return new DriveProcessorError({
    status: res.status >= 400 ? res.status : 502,
    code: 'DRIVE_API_ERROR',
    message: `Google Drive respondió con error HTTP ${res.status}.`,
    detail,
  });
}

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

const SUPPORTED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  DRIVE_GOOGLE_DOC_MIME,
]);

const SUPPORTED_EXTENSIONS = new Set<string>([
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.markdown',
  '.csv',
]);

export async function inspectDriveFileAccess(
  accessToken: string,
  rawFileId: string
): Promise<DriveFileAccessInfo> {
  const fileId = validateDriveFileId(rawFileId);
  const fields =
    'id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,ownedByMe,shared,trashed,capabilities(canDownload,canCopy),shortcutDetails(targetId,targetMimeType)';

  const fetchMeta = async (id: string) => {
    const res = await fetchWithRetry(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      { retries: 2, timeoutMs: 25_000 }
    );
    if (!res.ok) {
      throw await mapDriveHttpError(res);
    }
    return (await res.json()) as Record<string, unknown>;
  };

  let data = await fetchMeta(fileId);
  let resolvedFromShortcut = false;

  if (data.mimeType === DRIVE_SHORTCUT_MIME) {
    const shortcutDetails = (data.shortcutDetails ?? {}) as { targetId?: string };
    if (shortcutDetails.targetId && FILE_ID_RE.test(shortcutDetails.targetId)) {
      data = await fetchMeta(shortcutDetails.targetId);
      resolvedFromShortcut = true;
    }
  }

  const mimeType = String(data.mimeType ?? 'application/octet-stream');
  const name = String(data.name ?? 'documento');
  const ext = getExtension(name);
  const sizeBytes = data.size ? Number(data.size) : 0;
  const capabilities = (data.capabilities ?? {}) as { canDownload?: boolean };
  const isGoogleDoc = mimeType === DRIVE_GOOGLE_DOC_MIME;
  const isLegacyDoc = mimeType === 'application/msword' || ext === '.doc';
  const canDownload = isGoogleDoc ? true : capabilities.canDownload !== false;
  const trashed = Boolean(data.trashed);
  const isSupported =
    !isLegacyDoc &&
    mimeType !== DRIVE_FOLDER_MIME &&
    (SUPPORTED_MIME_TYPES.has(mimeType) ||
      mimeType.startsWith('text/') ||
      SUPPORTED_EXTENSIONS.has(ext));

  let accessWarning: string | undefined;
  if (trashed) {
    accessWarning = 'El archivo está en la papelera de Google Drive.';
  } else if (!canDownload) {
    accessWarning = 'El propietario restringió la descarga de este archivo en Google Drive.';
  } else if (isLegacyDoc) {
    accessWarning =
      'Archivo Word binario antiguo (.doc). Abrilo en Google Drive y guardalo como Google Docs, DOCX o PDF para poder indexarlo.';
  } else if (!isSupported) {
    accessWarning = `Formato no compatible para extracción automática (${mimeType}).`;
  } else if (sizeBytes > MAX_DRIVE_DOC_BYTES) {
    accessWarning = `El archivo (${Math.round(sizeBytes / (1024 * 1024))} MB) supera el límite operativo de 200 MB.`;
  }

  return {
    id: String(data.id ?? fileId),
    originalId: fileId,
    resolvedFromShortcut,
    name,
    mimeType,
    sizeBytes,
    modifiedTime: String(data.modifiedTime ?? ''),
    md5Checksum: typeof data.md5Checksum === 'string' ? data.md5Checksum : undefined,
    webViewLink: typeof data.webViewLink === 'string' ? data.webViewLink : undefined,
    ownedByMe: typeof data.ownedByMe === 'boolean' ? data.ownedByMe : undefined,
    shared: typeof data.shared === 'boolean' ? data.shared : undefined,
    trashed,
    canDownload,
    isGoogleDoc,
    isLegacyDoc,
    isSupported,
    needsExport: isGoogleDoc,
    accessWarning,
  };
}

async function streamResponseToFileWithHash(
  res: Response,
  destPath: string,
  maxBytes: number
): Promise<{ sizeBytes: number; sha256: string }> {
  if (!res.body) {
    throw new DriveProcessorError({
      status: 502,
      code: 'EMPTY_STREAM',
      message: 'Google Drive no devolvió datos al descargar el archivo.',
    });
  }

  const hash = crypto.createHash('sha256');
  let bytesWritten = 0;

  const tempPartPath = `${destPath}.part`;
  const writer = fs.createWriteStream(tempPartPath);

  const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
  nodeStream.on('data', (chunk: Buffer) => {
    bytesWritten += chunk.length;
    if (bytesWritten > maxBytes) {
      nodeStream.destroy(
        new DriveProcessorError({
          status: 413,
          code: 'DRIVE_FILE_TOO_LARGE',
          message: `El archivo supera el límite operativo de ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        })
      );
      return;
    }
    hash.update(chunk);
  });

  try {
    await pipeline(nodeStream, writer);
    fs.renameSync(tempPartPath, destPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPartPath)) fs.unlinkSync(tempPartPath);
    } catch {
      // ignore
    }
    throw err;
  }

  return {
    sizeBytes: bytesWritten,
    sha256: hash.digest('hex'),
  };
}

function splitExtractedTextIntoChunks(rawText: string): Array<{ page: number; text: string }> {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks: Array<{ page: number; text: string }> = [];
  let current = '';
  let sectionNum = 1;

  for (const para of paragraphs) {
    if (current.length + para.length > 2600 && current.trim()) {
      chunks.push({ page: sectionNum, text: current.trim() });
      sectionNum += 1;
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current.trim()) {
    chunks.push({ page: sectionNum, text: current.trim() });
  }
  return chunks;
}

function cleanExtractedPageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function countMeaningfulChars(text: string): number {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '').length;
}

async function getPdfPageCountWithGhostscript(filePath: string): Promise<number> {
  const safePath = path.resolve(filePath);
  const { stdout } = await execFileAsync(
    'gs',
    [
      '-q',
      '-dSAFER',
      '-dNODISPLAY',
      '-dBATCH',
      `--permit-file-read=${safePath}`,
      '-c',
      `(${safePath.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) (r) file runpdfbegin pdfpagecount = quit`,
    ],
    { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }
  );
  const match = stdout.trim().match(/(\d+)\s*$/);
  const count = match ? Number(match[1]) : 0;
  if (!Number.isFinite(count) || count <= 0) {
    throw new Error('No se pudo determinar la cantidad de páginas del PDF con Ghostscript.');
  }
  return count;
}

async function extractPdfPageTextWithGhostscript(
  filePath: string,
  pageNumber: number
): Promise<string> {
  const outTxtPath = path.join(
    os.tmpdir(),
    `cuaderno-gs-txt-${process.pid}-${Date.now()}-p${pageNumber}.txt`
  );
  try {
    await execFileAsync(
      'gs',
      [
        '-q',
        '-dSAFER',
        '-dBATCH',
        '-dNOPAUSE',
        '-sDEVICE=txtwrite',
        `-dFirstPage=${pageNumber}`,
        `-dLastPage=${pageNumber}`,
        `-sOutputFile=${outTxtPath}`,
        filePath,
      ],
      { timeout: 40_000, maxBuffer: 4 * 1024 * 1024 }
    );
    if (!fs.existsSync(outTxtPath)) return '';
    return cleanExtractedPageText(fs.readFileSync(outTxtPath, 'utf8'));
  } finally {
    try {
      if (fs.existsSync(outTxtPath)) fs.unlinkSync(outTxtPath);
    } catch {
      // ignore cleanup error
    }
  }
}

async function renderPdfPageToPng(
  filePath: string,
  pageNumber: number,
  outPngPath: string,
  dpi = 140
): Promise<void> {
  await execFileAsync(
    'gs',
    [
      '-q',
      '-dSAFER',
      '-dBATCH',
      '-dNOPAUSE',
      '-sDEVICE=png16m',
      `-r${dpi}`,
      `-dFirstPage=${pageNumber}`,
      `-dLastPage=${pageNumber}`,
      '-dTextAlphaBits=4',
      '-dGraphicsAlphaBits=4',
      `-sOutputFile=${outPngPath}`,
      filePath,
    ],
    { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 }
  );
}

async function ocrSinglePageImageWithGemini(
  ai: GoogleGenAI,
  pngPath: string,
  pageNumber: number
): Promise<string> {
  const base64 = fs.readFileSync(pngPath).toString('base64');
  const prompt = [
    `Realizá OCR literal de la página ${pageNumber} de este documento PDF escaneado.`,
    'Transcribí únicamente el texto que es claramente legible en la imagen, respetando párrafos, títulos, subtítulos, tablas y viñetas.',
    'Regla estricta: NO inventes palabras, NO completes frases faltantes, NO agregues autores ni números de página que no estén en la imagen.',
    'Si la página está en blanco o no contiene texto legible, respondé exactamente cadena vacía.',
  ].join(' ');

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: 'image/png',
            data: base64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });
      return cleanExtractedPageText(String(interaction.output_text ?? ''));
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403 || msg.includes('API_KEY_INVALID')) {
        throw err;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 900 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Falló el reconocimiento OCR de la página.');
}

function readJobState(jobId: string): DriveJobState | null {
  const statePath = path.join(getJobDir(jobId), 'state.json');
  if (!fs.existsSync(statePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8')) as DriveJobState;
  } catch {
    return null;
  }
}

function writeJobState(state: DriveJobState): void {
  const dir = getJobDir(state.jobId);
  fs.mkdirSync(dir, { recursive: true });
  state.updatedAt = Date.now();
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 2), 'utf8');
}

function readJobPagesMap(jobId: string): Record<string, JobPageEntry> {
  const pagesPath = path.join(getJobDir(jobId), 'pages.json');
  if (!fs.existsSync(pagesPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(pagesPath, 'utf8')) as Record<string, JobPageEntry>;
  } catch {
    return {};
  }
}

function writeJobPagesMap(jobId: string, map: Record<string, JobPageEntry>): void {
  const dir = getJobDir(jobId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(map), 'utf8');
}

export function getDriveJobSummary(jobId: string): {
  exists: boolean;
  state?: Omit<DriveJobState, 'sourceFilePath'>;
} {
  const validated = validateJobId(jobId);
  const state = readJobState(validated);
  if (!state || !fs.existsSync(state.sourceFilePath)) {
    return { exists: false };
  }
  const { sourceFilePath: _hidden, ...publicState } = state;
  void _hidden;
  return { exists: true, state: publicState };
}

export function deleteDriveJob(jobId: string): void {
  const validated = validateJobId(jobId);
  const dir = getJobDir(validated);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function prepareDriveDocumentJob(params: {
  accessToken: string;
  fileId: string;
  ownerScopeKey: string;
  forceRedownload?: boolean;
}): Promise<{
  jobId: string;
  access: DriveFileAccessInfo;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  hasRealPagination: boolean;
  totalPages: number;
  extractionEngine: DriveJobState['extractionEngine'];
  suggestedTitle: string;
  suggestedAuthor: string;
  cachedFromResume: boolean;
  processedPagesCount: number;
  ocrPendingPagesCount: number;
  warning?: string;
}> {
  pruneExpiredDriveJobs();
  ensureJobsRoot();

  const access = await inspectDriveFileAccess(params.accessToken, params.fileId);
  if (access.trashed) {
    throw new DriveProcessorError({
      status: 404,
      code: 'NOT_FOUND',
      message: 'El archivo se encuentra en la papelera de Google Drive.',
    });
  }
  if (!access.canDownload) {
    throw new DriveProcessorError({
      status: 403,
      code: 'ACCESS_DENIED',
      message: access.accessWarning || 'No tenés permisos para descargar este archivo desde Drive.',
    });
  }
  if (access.isLegacyDoc) {
    throw new DriveProcessorError({
      status: 422,
      code: 'LEGACY_DOC',
      message: access.accessWarning || 'Formato .doc binario antiguo no compatible.',
      suggestion: 'Convertilo a Google Docs, DOCX o PDF en tu Google Drive.',
    });
  }
  if (!access.isSupported) {
    throw new DriveProcessorError({
      status: 415,
      code: 'UNSUPPORTED_FORMAT',
      message: access.accessWarning || 'Formato de archivo no compatible.',
    });
  }
  if (access.sizeBytes > MAX_DRIVE_DOC_BYTES) {
    throw new DriveProcessorError({
      status: 413,
      code: 'DRIVE_FILE_TOO_LARGE',
      message: `El archivo (${(access.sizeBytes / (1024 * 1024)).toFixed(1)} MB) supera el límite de 200 MB.`,
    });
  }

  const jobId = buildStableJobId(access.id, params.ownerScopeKey);
  const dir = getJobDir(jobId);
  fs.mkdirSync(dir, { recursive: true });

  const existing = readJobState(jobId);
  const canReuseCache =
    !params.forceRedownload &&
    existing &&
    existing.modifiedTime === access.modifiedTime &&
    existing.sizeBytes > 0 &&
    fs.existsSync(existing.sourceFilePath);

  if (canReuseCache && existing) {
    return {
      jobId: existing.jobId,
      access,
      fileName: existing.fileName,
      mimeType: existing.mimeType,
      sizeBytes: existing.sizeBytes,
      sha256: existing.sha256,
      hasRealPagination: existing.hasRealPagination,
      totalPages: existing.totalPages,
      extractionEngine: existing.extractionEngine,
      suggestedTitle: existing.suggestedTitle,
      suggestedAuthor: existing.suggestedAuthor,
      cachedFromResume: true,
      processedPagesCount: existing.processedPages.length,
      ocrPendingPagesCount: existing.ocrPendingPages.length,
      warning: existing.warning,
    };
  }

  // Descargar con streaming directo a disco (sin cargar el archivo entero en RAM)
  let targetMime = access.mimeType;
  let targetFileName = access.name;
  let ext = getExtension(access.name) || '.bin';
  let downloadResult: { sizeBytes: number; sha256: string };
  let destPath = path.join(dir, `source${ext}`);

  if (access.isGoogleDoc) {
    // Preferir PDF exportado para conservar paginación real; si supera 10 MB, caer a TXT
    try {
      const pdfRes = await fetchWithRetry(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(access.id)}/export?mimeType=${encodeURIComponent('application/pdf')}`,
        { headers: { Authorization: `Bearer ${params.accessToken}` } },
        { retries: 2, timeoutMs: 90_000 }
      );
      if (!pdfRes.ok) {
        throw await mapDriveHttpError(pdfRes);
      }
      targetMime = 'application/pdf';
      ext = '.pdf';
      targetFileName = access.name.toLowerCase().endsWith('.pdf') ? access.name : `${access.name}.pdf`;
      destPath = path.join(dir, 'source.pdf');
      downloadResult = await streamResponseToFileWithHash(pdfRes, destPath, MAX_DRIVE_DOC_BYTES);
    } catch (err) {
      if (err instanceof DriveProcessorError && (err.code === 'TOKEN_EXPIRED' || err.code === 'NOT_FOUND')) {
        throw err;
      }
      const txtRes = await fetchWithRetry(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(access.id)}/export?mimeType=${encodeURIComponent('text/plain')}`,
        { headers: { Authorization: `Bearer ${params.accessToken}` } },
        { retries: 2, timeoutMs: 90_000 }
      );
      if (!txtRes.ok) {
        throw await mapDriveHttpError(txtRes);
      }
      targetMime = 'text/plain';
      ext = '.txt';
      targetFileName = access.name.toLowerCase().endsWith('.txt') ? access.name : `${access.name}.txt`;
      destPath = path.join(dir, 'source.txt');
      downloadResult = await streamResponseToFileWithHash(txtRes, destPath, MAX_DRIVE_DOC_BYTES);
    }
  } else {
    const mediaRes = await fetchWithRetry(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(access.id)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${params.accessToken}` } },
      { retries: 3, timeoutMs: 180_000 }
    );
    if (!mediaRes.ok) {
      throw await mapDriveHttpError(mediaRes);
    }
    const safeExt = ['.pdf', '.docx', '.txt', '.md', '.markdown', '.csv'].includes(ext) ? ext : '.bin';
    destPath = path.join(dir, `source${safeExt}`);
    downloadResult = await streamResponseToFileWithHash(mediaRes, destPath, MAX_DRIVE_DOC_BYTES);
  }

  // Detectar PDF por cabecera mágica además del MIME
  const fd = fs.openSync(destPath, 'r');
  const magicBuf = Buffer.alloc(5);
  fs.readSync(fd, magicBuf, 0, 5, 0);
  fs.closeSync(fd);
  const isPdfFile = targetMime === 'application/pdf' || ext === '.pdf' || magicBuf.toString('ascii') === '%PDF-';

  const baseTitle = access.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || access.name;
  let suggestedTitle = baseTitle;
  let suggestedAuthor = '';
  let hasRealPagination = false;
  let totalPages = 0;
  let extractionEngine: DriveJobState['extractionEngine'] = 'text';
  let warning: string | undefined;

  if (isPdfFile) {
    hasRealPagination = true;
    targetMime = 'application/pdf';
    if (downloadResult.sizeBytes <= UNPDF_MEMORY_THRESHOLD_BYTES) {
      try {
        const pdfBytes = new Uint8Array(fs.readFileSync(destPath));
        const pdfDoc = await getDocumentProxy(pdfBytes);
        totalPages = pdfDoc.numPages;
        extractionEngine = 'unpdf';
        try {
          const meta = await getMeta(pdfDoc);
          const info = (meta?.info ?? {}) as unknown as Record<string, unknown>;
          const metaTitle = typeof info.Title === 'string' ? info.Title.trim() : '';
          const metaAuthor = typeof info.Author === 'string' ? info.Author.trim() : '';
          if (metaTitle && metaTitle.length >= 3 && metaTitle.length <= 240 && !/^microsoft word/i.test(metaTitle)) {
            suggestedTitle = metaTitle;
          }
          if (metaAuthor && metaAuthor.length >= 2 && metaAuthor.length <= 200) {
            suggestedAuthor = metaAuthor;
          }
        } catch {
          // metadatos opcionales: nunca inventar
        }
        try {
          await pdfDoc.cleanup?.();
          await (pdfDoc as unknown as { loadingTask?: { destroy?: () => Promise<void> } }).loadingTask?.destroy?.();
        } catch {
          // ignore cleanup
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? '');
        const lower = msg.toLowerCase();
        if (lower.includes('password') || lower.includes('encrypted')) {
          throw new DriveProcessorError({
            status: 422,
            code: 'PDF_PASSWORD_PROTECTED',
            message: 'Este PDF está protegido con contraseña y no puede procesarse automáticamente.',
            suggestion: 'Quitá la protección del archivo en tu equipo o Drive y volvé a intentar.',
          });
        }
        // Respaldo de bajo consumo de memoria con Ghostscript
        totalPages = await getPdfPageCountWithGhostscript(destPath);
        extractionEngine = 'ghostscript';
      }
    } else {
      // Para PDFs > 60 MB usar Ghostscript directo desde disco (RAM mínima)
      totalPages = await getPdfPageCountWithGhostscript(destPath);
      extractionEngine = 'ghostscript';
    }
  } else if (
    targetMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === '.docx'
  ) {
    extractionEngine = 'mammoth';
    hasRealPagination = false;
    const rawBuffer = fs.readFileSync(destPath);
    const extracted = await mammoth.extractRawText({ buffer: rawBuffer });
    const chunks = splitExtractedTextIntoChunks(String(extracted.value ?? ''));
    totalPages = chunks.length;
    const pagesMap: Record<string, JobPageEntry> = {};
    chunks.forEach((c) => {
      pagesMap[String(c.page)] = { page: c.page, text: c.text, method: 'text' };
    });
    writeJobPagesMap(jobId, pagesMap);
    if (chunks.length === 0) {
      warning = 'No se detectó texto seleccionable dentro del archivo DOCX.';
    }
  } else {
    extractionEngine = 'text';
    hasRealPagination = false;
    const rawText = fs.readFileSync(destPath, 'utf8');
    const chunks = splitExtractedTextIntoChunks(rawText);
    totalPages = chunks.length;
    const pagesMap: Record<string, JobPageEntry> = {};
    chunks.forEach((c) => {
      pagesMap[String(c.page)] = { page: c.page, text: c.text, method: 'text' };
    });
    writeJobPagesMap(jobId, pagesMap);
    if (chunks.length === 0) {
      warning = 'El archivo de texto está vacío.';
    }
  }

  const state: DriveJobState = {
    jobId,
    driveFileId: access.id,
    originalDriveFileId: access.originalId,
    fileName: targetFileName,
    mimeType: targetMime,
    sourceFilePath: destPath,
    sizeBytes: downloadResult.sizeBytes,
    sha256: downloadResult.sha256,
    modifiedTime: access.modifiedTime,
    webViewLink: access.webViewLink,
    hasRealPagination,
    totalPages,
    extractionEngine,
    suggestedTitle,
    suggestedAuthor,
    processedPages: [],
    ocrPendingPages: [],
    ocrProcessedPages: [],
    failedPages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    warning,
  };

  if (extractionEngine !== 'mammoth' && extractionEngine !== 'text') {
    writeJobPagesMap(jobId, {});
  }
  writeJobState(state);

  return {
    jobId,
    access,
    fileName: state.fileName,
    mimeType: state.mimeType,
    sizeBytes: state.sizeBytes,
    sha256: state.sha256,
    hasRealPagination: state.hasRealPagination,
    totalPages: state.totalPages,
    extractionEngine: state.extractionEngine,
    suggestedTitle: state.suggestedTitle,
    suggestedAuthor: state.suggestedAuthor,
    cachedFromResume: false,
    processedPagesCount: 0,
    ocrPendingPagesCount: 0,
    warning: state.warning,
  };
}

export async function processDriveJobBatch(params: {
  jobId: string;
  startPage: number;
  batchSize: number;
  enableOcr: boolean;
  targetPages?: number[];
  geminiClient: GoogleGenAI | null;
}): Promise<{
  jobId: string;
  startPage: number;
  endPage: number;
  totalPages: number;
  pages: JobPageEntry[];
  ocrPendingPages: number[];
  ocrProcessedPages: number[];
  failedPages: Array<{ page: number; reason: string }>;
  processedCount: number;
  completed: boolean;
  hasMore: boolean;
  nextStartPage: number;
  ocrAvailable: boolean;
}> {
  const jobId = validateJobId(params.jobId);
  const state = readJobState(jobId);
  if (!state || !fs.existsSync(state.sourceFilePath)) {
    throw new DriveProcessorError({
      status: 404,
      code: 'JOB_NOT_FOUND',
      message: 'La sesión temporal de análisis expiró. Se volverá a preparar desde Google Drive.',
    });
  }

  const pagesMap = readJobPagesMap(jobId);
  const totalPages = state.totalPages;
  const processedSet = new Set(state.processedPages);
  const ocrPendingSet = new Set(state.ocrPendingPages);
  const ocrDoneSet = new Set(state.ocrProcessedPages);

  // Caso DOCX / TXT / MD / CSV: ya extraído en /prepare, devolver en lotes controlados
  if (state.extractionEngine === 'mammoth' || state.extractionEngine === 'text') {
    const start = Math.max(1, Math.floor(params.startPage || 1));
    const size = Math.max(1, Math.min(50, Math.floor(params.batchSize || 20)));
    const end = Math.min(totalPages, start + size - 1);
    const outPages: JobPageEntry[] = [];
    for (let p = start; p <= end; p += 1) {
      const entry = pagesMap[String(p)];
      if (entry) {
        outPages.push(entry);
        processedSet.add(p);
      }
    }
    state.processedPages = Array.from(processedSet).sort((a, b) => a - b);
    writeJobState(state);
    const hasMore = end < totalPages;
    return {
      jobId,
      startPage: start,
      endPage: end,
      totalPages,
      pages: outPages,
      ocrPendingPages: [],
      ocrProcessedPages: [],
      failedPages: state.failedPages,
      processedCount: state.processedPages.length,
      completed: !hasMore,
      hasMore,
      nextStartPage: hasMore ? end + 1 : totalPages + 1,
      ocrAvailable: Boolean(params.geminiClient),
    };
  }

  // Caso PDF: procesar lote de páginas (o páginas específicas pendientes de OCR)
  const batchCap = params.enableOcr ? 2 : 15;
  const requestedSize = Math.max(1, Math.min(batchCap, Math.floor(params.batchSize || (params.enableOcr ? 2 : 10))));

  let pageNumbers: number[];
  if (Array.isArray(params.targetPages) && params.targetPages.length > 0) {
    pageNumbers = Array.from(
      new Set(
        params.targetPages
          .map((n) => Math.floor(Number(n)))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= totalPages)
      )
    )
      .sort((a, b) => a - b)
      .slice(0, requestedSize);
  } else {
    const start = Math.max(1, Math.floor(params.startPage || 1));
    const end = Math.min(totalPages, start + requestedSize - 1);
    pageNumbers = [];
    for (let p = start; p <= end; p += 1) pageNumbers.push(p);
  }

  if (pageNumbers.length === 0) {
    return {
      jobId,
      startPage: totalPages,
      endPage: totalPages,
      totalPages,
      pages: [],
      ocrPendingPages: Array.from(ocrPendingSet).sort((a, b) => a - b),
      ocrProcessedPages: Array.from(ocrDoneSet).sort((a, b) => a - b),
      failedPages: state.failedPages,
      processedCount: state.processedPages.length,
      completed: true,
      hasMore: false,
      nextStartPage: totalPages + 1,
      ocrAvailable: Boolean(params.geminiClient),
    };
  }

  // Abrir PDF con unpdf una sola vez para todo el lote si corresponde
  let pdfDoc: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  if (state.extractionEngine === 'unpdf') {
    try {
      const pdfBytes = new Uint8Array(fs.readFileSync(state.sourceFilePath));
      pdfDoc = await getDocumentProxy(pdfBytes);
    } catch {
      state.extractionEngine = 'ghostscript';
    }
  }

  const batchOutput: JobPageEntry[] = [];
  const tempPngDir = getJobDir(jobId);

  try {
    for (const pageNum of pageNumbers) {
      let extractedText = '';
      let method: JobPageEntry['method'] = 'empty';

      try {
        // Si ya tenemos texto real extraído en una pasada previa y solo estamos reintentando OCR, respetarlo
        const existingPage = pagesMap[String(pageNum)];
        if (existingPage && existingPage.method === 'text' && countMeaningfulChars(existingPage.text) >= MIN_PAGE_TEXT_CHARS) {
          batchOutput.push(existingPage);
          processedSet.add(pageNum);
          ocrPendingSet.delete(pageNum);
          continue;
        }

        if (pdfDoc) {
          const page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          const lines: string[] = [];
          let lastY: number | null = null;
          for (const rawItem of textContent.items as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>) {
            const str = typeof rawItem.str === 'string' ? rawItem.str : '';
            if (!str) continue;
            const y = Array.isArray(rawItem.transform) ? rawItem.transform[5] : null;
            if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
              lines.push('\n');
            } else if (lines.length > 0 && !lines[lines.length - 1].endsWith('\n') && !lines[lines.length - 1].endsWith(' ')) {
              lines.push(' ');
            }
            lines.push(str);
            if (rawItem.hasEOL) lines.push('\n');
            lastY = y;
          }
          extractedText = cleanExtractedPageText(lines.join(''));
          try {
            page.cleanup?.();
          } catch {
            // ignore
          }
        } else {
          extractedText = await extractPdfPageTextWithGhostscript(state.sourceFilePath, pageNum);
        }

        if (countMeaningfulChars(extractedText) >= MIN_PAGE_TEXT_CHARS) {
          method = 'text';
          ocrPendingSet.delete(pageNum);
        } else if (params.enableOcr && params.geminiClient) {
          const outPng = path.join(tempPngDir, `ocr-p${pageNum}-${Date.now()}.png`);
          try {
            await renderPdfPageToPng(state.sourceFilePath, pageNum, outPng, 140);
            const ocrText = await ocrSinglePageImageWithGemini(params.geminiClient, outPng, pageNum);
            if (countMeaningfulChars(ocrText) >= 10) {
              extractedText = ocrText;
              method = 'ocr';
              ocrDoneSet.add(pageNum);
              ocrPendingSet.delete(pageNum);
            } else {
              extractedText = '';
              method = 'empty';
              ocrDoneSet.add(pageNum);
              ocrPendingSet.delete(pageNum);
            }
          } finally {
            try {
              if (fs.existsSync(outPng)) fs.unlinkSync(outPng);
            } catch {
              // ignore
            }
          }
        } else {
          // Página escaneada o basada en imagen sin texto seleccionable
          method = 'empty';
          ocrPendingSet.add(pageNum);
        }

        const entry: JobPageEntry = { page: pageNum, text: extractedText, method };
        pagesMap[String(pageNum)] = entry;
        processedSet.add(pageNum);
        batchOutput.push(entry);
        // Quitar error previo si el reintento tuvo éxito
        state.failedPages = state.failedPages.filter((f) => f.page !== pageNum);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? 'Error desconocido');
        state.failedPages = [
          ...state.failedPages.filter((f) => f.page !== pageNum),
          { page: pageNum, reason: msg.slice(0, 180) },
        ];
        // Si falló OCR por clave o cuota, propagar para informar honestamente
        if (
          msg.includes('API_KEY_INVALID') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('RESOURCE_EXHAUSTED')
        ) {
          state.processedPages = Array.from(processedSet).sort((a, b) => a - b);
          state.ocrPendingPages = Array.from(ocrPendingSet).sort((a, b) => a - b);
          state.ocrProcessedPages = Array.from(ocrDoneSet).sort((a, b) => a - b);
          writeJobPagesMap(jobId, pagesMap);
          writeJobState(state);
          throw new DriveProcessorError({
            status: msg.includes('RESOURCE_EXHAUSTED') ? 429 : 403,
            code: msg.includes('RESOURCE_EXHAUSTED') ? 'OCR_QUOTA_EXCEEDED' : 'OCR_AUTH_ERROR',
            message: msg.includes('RESOURCE_EXHAUSTED')
              ? 'Se alcanzó el límite temporal del servicio de OCR. El avance procesado quedó guardado para continuar luego.'
              : 'No se pudo autenticar el servicio de OCR con IA. Verificá la configuración de GEMINI_API_KEY.',
          });
        }
      }
    }
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.cleanup?.();
        await (pdfDoc as unknown as { loadingTask?: { destroy?: () => Promise<void> } }).loadingTask?.destroy?.();
      } catch {
        // ignore
      }
    }
  }

  state.processedPages = Array.from(processedSet).sort((a, b) => a - b);
  state.ocrPendingPages = Array.from(ocrPendingSet).sort((a, b) => a - b);
  state.ocrProcessedPages = Array.from(ocrDoneSet).sort((a, b) => a - b);
  writeJobPagesMap(jobId, pagesMap);
  writeJobState(state);

  const lastPage = pageNumbers[pageNumbers.length - 1];
  const isTargetRun = Array.isArray(params.targetPages) && params.targetPages.length > 0;
  const remainingTargets = isTargetRun
    ? params.targetPages!.filter((n) => n > lastPage && ocrPendingSet.has(n))
    : [];
  const hasMore = isTargetRun ? remainingTargets.length > 0 : lastPage < totalPages;
  const completed = !hasMore && state.processedPages.length >= totalPages;

  return {
    jobId,
    startPage: pageNumbers[0],
    endPage: lastPage,
    totalPages,
    pages: batchOutput,
    ocrPendingPages: state.ocrPendingPages,
    ocrProcessedPages: state.ocrProcessedPages,
    failedPages: state.failedPages,
    processedCount: state.processedPages.length,
    completed,
    hasMore,
    nextStartPage: hasMore
      ? isTargetRun
        ? remainingTargets[0]
        : lastPage + 1
      : totalPages + 1,
    ocrAvailable: Boolean(params.geminiClient),
  };
}
