import {
  DocumentCoverageMeta,
  DocumentPageChunk,
  KnowledgeAiQueryResponse,
  KnowledgeDocument,
  KnowledgeQueryMode,
  KnowledgeSearchMatch,
} from '../types/knowledge';
import {
  sha256Blob,
  splitPlainTextIntoChunks,
} from './knowledgeRepository';

export interface ExtractedDocumentResult {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  hasRealPagination: boolean;
  pageCount: number;
  pages: DocumentPageChunk[];
  plainText: string;
  suggestedTitle: string;
  extractionSource?: 'server' | 'browser-local';
  fallbackReason?: string;
  warning?: string;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const EXTRACT_ENDPOINT = '/api/bibliography/extract-text';
const QUERY_ENDPOINT = '/api/bibliography/query';

export class KnowledgeApiError extends Error {
  status: number | null;
  service: string;
  endpoint: string;
  contentType: string;
  code: string;
  detail: string;

  constructor(params: {
    message: string;
    status: number | null;
    service: string;
    endpoint: string;
    contentType: string;
    code: string;
    detail?: string;
  }) {
    super(params.message);
    this.name = 'KnowledgeApiError';
    this.status = params.status;
    this.service = params.service;
    this.endpoint = params.endpoint;
    this.contentType = params.contentType;
    this.code = params.code;
    this.detail = params.detail ?? '';
  }
}

function looksLikeHtml(body: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const head = body.trimStart().slice(0, 120).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<head');
}

function extractHtmlHint(body: string): string {
  const titleMatch = body.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  if (titleMatch?.[1]) {
    return titleMatch[1].replace(/\s+/g, ' ').trim();
  }
  return '';
}

async function fetchJsonWithDiagnostics<T>(params: {
  endpoint: string;
  service: string;
  init: RequestInit;
  timeoutMs: number;
  defaultErrorMessage: string;
}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  let res: Response;
  try {
    res = await fetch(params.endpoint, {
      ...params.init,
      credentials: 'same-origin',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        ...(params.init.headers ?? {}),
      },
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    if (isAbort) {
      throw new KnowledgeApiError({
        message: `El servicio tardó demasiado en responder (${Math.round(params.timeoutMs / 1000)} s). Intentá nuevamente o verificá el tamaño del archivo.`,
        status: null,
        service: params.service,
        endpoint: params.endpoint,
        contentType: 'sin respuesta',
        code: 'TIMEOUT',
        detail: 'La solicitud excedió el tiempo límite de espera.',
      });
    }
    const rawMsg = err instanceof Error ? err.message : String(err ?? '');
    throw new KnowledgeApiError({
      message:
        'No se pudo establecer conexión con el servidor backend. Puede haberse reiniciado temporalmente o la sesión del iframe bloqueó la solicitud.',
      status: null,
      service: params.service,
      endpoint: params.endpoint,
      contentType: 'sin respuesta',
      code: 'NETWORK_ERROR',
      detail: rawMsg || 'Failed to fetch',
    });
  } finally {
    clearTimeout(timer);
  }

  // En vistas previas protegidas por proxy/auth bridge, un 302 hacia otro dominio
  // provoca opaqueredirect o Failed to fetch si falta o venció la cookie de sesión.
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
    throw new KnowledgeApiError({
      message:
        'El proxy de autenticación redirigió la solicitud (sesión de vista previa vencida o cookie bloqueada en el iframe). Recargá la aplicación o permití las cookies del sitio.',
      status: res.status || 302,
      service: params.service,
      endpoint: params.endpoint,
      contentType: 'redirección HTTP (sin JSON)',
      code: 'AUTH_REDIRECT',
      detail: 'Redirección interceptada antes de llegar al endpoint /api.',
    });
  }

  const contentType = res.headers.get('content-type') || 'no especificado';
  let rawBody = '';
  try {
    rawBody = await res.text();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err ?? '');
    throw new KnowledgeApiError({
      message: 'Se perdió la conexión al leer la respuesta del servidor.',
      status: res.status,
      service: params.service,
      endpoint: params.endpoint,
      contentType,
      code: 'READ_BODY_ERROR',
      detail: rawMsg,
    });
  }

  // Nunca intentar convertir automáticamente una respuesta HTML a JSON
  if (looksLikeHtml(rawBody, contentType)) {
    const htmlTitle = extractHtmlHint(rawBody);
    const isSpaFallback = res.status === 200;
    throw new KnowledgeApiError({
      message: isSpaFallback
        ? 'El endpoint de la API devolvió una página HTML (la aplicación principal) en lugar de JSON. Esto ocurre cuando el servidor backend no está ejecutándose con las rutas /api o la solicitud fue redirigida.'
        : `El servidor devolvió una página HTML de error (HTTP ${res.status}) en lugar de JSON.`,
      status: res.status,
      service: params.service,
      endpoint: params.endpoint,
      contentType,
      code: isSpaFallback ? 'HTML_SPA_FALLBACK' : 'HTML_ERROR_RESPONSE',
      detail: htmlTitle ? `Título HTML recibido: ${htmlTitle}` : rawBody.trim().slice(0, 140),
    });
  }

  let parsed: unknown = null;
  if (rawBody.trim().length > 0) {
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new KnowledgeApiError({
        message: 'El servidor respondió con un formato distinto al JSON esperado.',
        status: res.status,
        service: params.service,
        endpoint: params.endpoint,
        contentType,
        code: 'INVALID_JSON',
        detail: rawBody.trim().slice(0, 160),
      });
    }
  } else {
    throw new KnowledgeApiError({
      message: 'El servidor devolvió una respuesta vacía.',
      status: res.status,
      service: params.service,
      endpoint: params.endpoint,
      contentType,
      code: 'EMPTY_RESPONSE',
    });
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      error?: string;
      code?: string;
      service?: string;
      detail?: string;
    };
    throw new KnowledgeApiError({
      message: errObj.error || params.defaultErrorMessage,
      status: res.status,
      service: errObj.service || params.service,
      endpoint: params.endpoint,
      contentType,
      code: errObj.code || `HTTP_${res.status}`,
      detail: errObj.detail || '',
    });
  }

  return parsed as T;
}

const FALLBACK_ELIGIBLE_CODES = new Set([
  'NETWORK_ERROR',
  'AUTH_REDIRECT',
  'HTML_SPA_FALLBACK',
  'HTML_ERROR_RESPONSE',
  'API_NOT_FOUND',
  'METHOD_NOT_ALLOWED',
]);

async function extractDocumentLocallyInBrowser(
  file: File,
  fallbackReason: string
): Promise<ExtractedDocumentResult> {
  const fileName = file.name || 'documento';
  const dotIdx = fileName.lastIndexOf('.');
  const rawExt = dotIdx >= 0 ? fileName.slice(dotIdx) : '';
  const ext = rawExt.toLowerCase();
  const baseName = dotIdx >= 0 ? fileName.slice(0, dotIdx) : fileName;
  const suggestedTitle = baseName.replace(/[_-]+/g, ' ').trim();
  const sha256 = await sha256Blob(file);

  let warning = '';
  let hasRealPagination = false;
  let pages: DocumentPageChunk[] = [];
  let plainText = '';
  let detectedMime = file.type || 'application/octet-stream';

  try {
    if (ext === '.pdf' || detectedMime === 'application/pdf') {
      detectedMime = 'application/pdf';
      const arrayBuffer = await file.arrayBuffer();
      const { extractText } = await import('unpdf');
      const result = await extractText(new Uint8Array(arrayBuffer), {
        mergePages: false,
      });
      const rawPages = Array.isArray(result?.text)
        ? result.text
        : [String(result?.text ?? '')];
      pages = rawPages
        .map((text, idx) => ({
          page: idx + 1,
          text: String(text ?? '').replace(/\s+\n/g, '\n').trim(),
        }))
        .filter((p) => p.text.length > 0);
      plainText = pages.map((p) => p.text).join('\n\n');
      hasRealPagination = true;
      if (pages.length === 0) {
        warning =
          'Este PDF no contiene texto seleccionable (es un documento escaneado o basado en imágenes). Se necesita OCR para extraer su texto; actualmente esta aplicación no ejecuta OCR automático. El archivo original se conserva intacto y podés agregar apuntes manuales.';
      }
    } else if (
      ext === '.docx' ||
      detectedMime ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      detectedMime =
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const arrayBuffer = await file.arrayBuffer();
      const mammothModule = await import('mammoth');
      const mammothApi =
        'extractRawText' in mammothModule
          ? mammothModule
          : (mammothModule as unknown as { default: typeof mammothModule }).default;
      const extracted = await mammothApi.extractRawText({ arrayBuffer });
      plainText = String(extracted.value ?? '').trim();
      pages = splitPlainTextIntoChunks(plainText);
      hasRealPagination = false;
      if (!plainText) {
        warning =
          'No se detectó texto dentro del archivo DOCX. El archivo original se conservará igualmente.';
      }
    } else if (
      ext === '.txt' ||
      ext === '.md' ||
      ext === '.markdown' ||
      ext === '.csv' ||
      detectedMime.startsWith('text/')
    ) {
      if (ext === '.md' || ext === '.markdown') detectedMime = 'text/markdown';
      else if (ext === '.csv') detectedMime = 'text/csv';
      else detectedMime = 'text/plain';
      plainText = (await file.text()).trim();
      pages = splitPlainTextIntoChunks(plainText);
      hasRealPagination = false;
      if (!plainText) {
        warning = 'El archivo de texto está vacío.';
      }
    } else {
      throw new KnowledgeApiError({
        message: 'Formato no compatible. Usá PDF, DOCX, TXT, Markdown (.md) o CSV.',
        status: null,
        service: 'Extracción local en el navegador',
        endpoint: 'local',
        contentType: detectedMime,
        code: 'UNSUPPORTED_DOC_FORMAT',
      });
    }
  } catch (err) {
    if (err instanceof KnowledgeApiError) throw err;
    const errMessage = err instanceof Error ? err.message : String(err ?? '');
    const errName = err instanceof Error ? err.name : '';
    const lower = `${errName} ${errMessage}`.toLowerCase();
    const isPassword = lower.includes('password') || lower.includes('encrypted');
    const isInvalidPdf =
      lower.includes('invalid pdf') ||
      lower.includes('no pdf header') ||
      lower.includes('malformed');

    throw new KnowledgeApiError({
      message: isPassword
        ? 'Este PDF está protegido con contraseña. Quitá la protección antes de importarlo para poder extraer su texto.'
        : isInvalidPdf
          ? 'El archivo no tiene una estructura PDF válida o está dañado.'
          : 'No se pudo leer el contenido de este archivo en el navegador ni en el servidor.',
      status: null,
      service: 'Extracción local en el navegador',
      endpoint: 'local (respaldo tras fallo de red)',
      contentType: detectedMime,
      code: isPassword
        ? 'PDF_PASSWORD_PROTECTED'
        : isInvalidPdf
          ? 'PDF_INVALID_STRUCTURE'
          : 'LOCAL_PARSE_FAILED',
      detail: `${fallbackReason}${errMessage ? ` · ${errMessage.slice(0, 180)}` : ''}`,
    });
  }

  return {
    fileName,
    mimeType: detectedMime,
    sizeBytes: file.size,
    sha256,
    hasRealPagination,
    pageCount: pages.length,
    pages,
    plainText,
    suggestedTitle,
    extractionSource: 'browser-local',
    fallbackReason,
    warning: warning || undefined,
  };
}

export async function extractDocumentTextOnServer(
  file: File
): Promise<ExtractedDocumentResult> {
  if (file.size === 0) {
    throw new KnowledgeApiError({
      message: 'El archivo seleccionado está vacío (0 bytes).',
      status: null,
      service: 'Validación local antes de subir',
      endpoint: EXTRACT_ENDPOINT,
      contentType: file.type || 'no especificado',
      code: 'EMPTY_FILE',
    });
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new KnowledgeApiError({
      message:
        'El archivo supera el límite de 25 MB para carga manual desde el navegador. Si está en tu Google Drive, seleccionalo desde "Importar desde Google Drive" (soporta hasta 200 MB con procesamiento por lotes).',
      status: null,
      service: 'Validación local antes de subir',
      endpoint: EXTRACT_ENDPOINT,
      contentType: file.type || 'no especificado',
      code: 'DOC_TOO_LARGE',
    });
  }

  const form = new FormData();
  form.append('file', file);

  try {
    const data = await fetchJsonWithDiagnostics<Partial<ExtractedDocumentResult>>({
      endpoint: EXTRACT_ENDPOINT,
      service: 'Extracción de documentos',
      init: {
        method: 'POST',
        body: form,
      },
      timeoutMs: 60_000,
      defaultErrorMessage: 'No se pudo procesar el archivo seleccionado.',
    });

    if (!data || typeof data.sha256 !== 'string' || !Array.isArray(data.pages)) {
      throw new KnowledgeApiError({
        message:
          'La respuesta del servidor no contiene la estructura esperada para el documento procesado.',
        status: 200,
        service: 'Extracción de documentos',
        endpoint: EXTRACT_ENDPOINT,
        contentType: 'application/json',
        code: 'INVALID_PAYLOAD',
      });
    }

    return {
      ...(data as ExtractedDocumentResult),
      extractionSource: 'server',
    };
  } catch (err) {
    if (err instanceof KnowledgeApiError && FALLBACK_ELIGIBLE_CODES.has(err.code)) {
      const reason = `Servidor no disponible (${err.code}${
        err.status ? ` · HTTP ${err.status}` : ''
      })`;
      return extractDocumentLocallyInBrowser(file, reason);
    }
    throw err;
  }
}

function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const STOPWORDS = new Set([
  'que',
  'cual',
  'cuales',
  'como',
  'sobre',
  'para',
  'entre',
  'estos',
  'estas',
  'este',
  'esta',
  'unos',
  'unas',
  'tengo',
  'dicen',
  'mis',
  'con',
  'sin',
  'por',
  'los',
  'las',
  'del',
  'una',
  'uno',
  'sus',
  'son',
  'hay',
  'mas',
]);

export function tokenizeQuery(query: string): string[] {
  return normalizeForSearch(query)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

function makeExcerpt(text: string, tokens: string[], maxLen = 260): string {
  const normalized = normalizeForSearch(text);
  let bestPos = 0;
  for (const token of tokens) {
    const idx = normalized.indexOf(token);
    if (idx !== -1) {
      bestPos = Math.max(0, idx - 60);
      break;
    }
  }
  const slice = text.slice(bestPos, bestPos + maxLen).replace(/\s+/g, ' ').trim();
  const prefix = bestPos > 0 ? '…' : '';
  const suffix = bestPos + maxLen < text.length ? '…' : '';
  return `${prefix}${slice}${suffix}`;
}

export function searchDocumentsLocally(
  documents: KnowledgeDocument[],
  query: string
): KnowledgeSearchMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const tokens = tokenizeQuery(trimmed);
  const qNorm = normalizeForSearch(trimmed);
  const matches: KnowledgeSearchMatch[] = [];

  for (const doc of documents) {
    const metaHay = normalizeForSearch(
      [
        doc.title,
        doc.author,
        doc.publisher,
        doc.notebookLmOrigin,
        doc.tags.join(' '),
        doc.notes,
      ].join(' ')
    );

    let metaScore = 0;
    if (metaHay.includes(qNorm)) metaScore += 8;
    for (const token of tokens) {
      if (metaHay.includes(token)) metaScore += 3;
    }

    let bestPage: number | null = null;
    let bestPageScore = 0;
    let bestExcerpt = '';

    for (const chunk of doc.pages) {
      const hay = normalizeForSearch(chunk.text);
      let s = 0;
      if (hay.includes(qNorm)) s += 10;
      for (const token of tokens) {
        if (hay.includes(token)) s += 2;
      }
      if (s > bestPageScore) {
        bestPageScore = s;
        bestPage = doc.hasRealPagination ? chunk.page : null;
        bestExcerpt = makeExcerpt(chunk.text, tokens);
      }
    }

    const totalScore = metaScore + bestPageScore;
    if (totalScore > 0) {
      matches.push({
        document: doc,
        page: bestPage,
        excerpt:
          bestExcerpt ||
          makeExcerpt(doc.notes || doc.plainText || doc.title, tokens),
        score: totalScore,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

function extractCenteredWindow(
  text: string,
  tokens: string[],
  maxLen = 1400
): string {
  const cleaned = text.replace(/\s+\n/g, '\n').trim();
  if (cleaned.length <= maxLen) return cleaned;

  const normalized = normalizeForSearch(cleaned);
  let anchor = -1;
  for (const token of tokens) {
    const idx = normalized.indexOf(token);
    if (idx !== -1 && (anchor === -1 || idx < anchor)) {
      anchor = idx;
    }
  }
  if (anchor === -1) {
    return cleaned.slice(0, maxLen).trim();
  }

  let start = Math.max(0, anchor - Math.floor(maxLen * 0.35));
  const end = Math.min(cleaned.length, start + maxLen);
  if (end - start < maxLen) {
    start = Math.max(0, end - maxLen);
  }
  if (start > 0) {
    const nextSpace = cleaned.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < start + 60) start = nextSpace + 1;
  }
  const snippet = cleaned.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${snippet}${end < cleaned.length ? '…' : ''}`;
}

interface CompactExcerptCandidate {
  documentId: string;
  page: number | null;
  text: string;
  score: number;
}

/**
 * Selecciona los fragmentos más relevantes de los documentos permitidos
 * usando puntuación por cobertura de términos, ventana centrada en la coincidencia,
 * diversidad entre documentos y presupuesto total de caracteres.
 */
function buildGroundedExcerpts(
  documents: KnowledgeDocument[],
  question: string,
  options?: {
    maxTotalChunks?: number;
    maxChunkChars?: number;
    maxTotalChars?: number;
  }
): Array<{ documentId: string; page: number | null; text: string }> {
  const maxTotalChunks = options?.maxTotalChunks ?? 12;
  const maxChunkChars = options?.maxChunkChars ?? 1400;
  const maxTotalChars = options?.maxTotalChars ?? 15000;

  const tokens = tokenizeQuery(question);
  const qNorm = normalizeForSearch(question.trim());
  const byDoc = new Map<string, CompactExcerptCandidate[]>();

  for (const doc of documents) {
    const titleHay = normalizeForSearch(
      `${doc.title} ${doc.author} ${doc.notebookLmOrigin} ${doc.tags.join(' ')}`
    );
    let titleBonus = 0;
    for (const t of tokens) {
      if (titleHay.includes(t)) titleBonus += 1;
    }

    const candidates: CompactExcerptCandidate[] = [];

    if (doc.pages.length === 0) {
      if (doc.notes.trim()) {
        const noteNorm = normalizeForSearch(doc.notes);
        let noteScore = 1 + titleBonus;
        for (const t of tokens) {
          if (noteNorm.includes(t)) noteScore += 4;
        }
        candidates.push({
          documentId: doc.id,
          page: null,
          text: extractCenteredWindow(doc.notes, tokens, maxChunkChars),
          score: noteScore,
        });
      }
    } else {
      for (const chunk of doc.pages) {
        const hay = normalizeForSearch(chunk.text);
        let score = titleBonus;
        let distinctMatches = 0;
        if (qNorm.length >= 6 && hay.includes(qNorm)) score += 12;
        for (const t of tokens) {
          let idx = hay.indexOf(t);
          if (idx !== -1) {
            distinctMatches += 1;
            score += 4;
            let extraHits = 0;
            while (extraHits < 3) {
              idx = hay.indexOf(t, idx + t.length);
              if (idx === -1) break;
              extraHits += 1;
              score += 1;
            }
          }
        }
        if (distinctMatches >= 2) {
          score += distinctMatches * 3;
        }
        candidates.push({
          documentId: doc.id,
          page: doc.hasRealPagination ? chunk.page : null,
          text: extractCenteredWindow(chunk.text, tokens, maxChunkChars),
          score,
        });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      byDoc.set(doc.id, candidates);
    }
  }

  // Selección diversificada (round-robin): primero el mejor fragmento de cada documento
  // para que ningún documento extenso desplace a otras fuentes seleccionadas.
  const orderedDocs = Array.from(byDoc.values()).sort(
    (a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0)
  );
  const picked: CompactExcerptCandidate[] = [];
  let totalChars = 0;
  let round = 0;
  let madeProgress = true;

  while (picked.length < maxTotalChunks && totalChars < maxTotalChars && madeProgress) {
    madeProgress = false;
    for (const docList of orderedDocs) {
      if (picked.length >= maxTotalChunks || totalChars >= maxTotalChars) break;
      const cand = docList[round];
      if (!cand) continue;
      // Para preguntas muy específicas, si ya tenemos matches fuertes (score >= 4),
      // no rellenar innecesariamente con páginas de puntaje 0.
      const hasStrongMatches = picked.some((p) => p.score >= 4);
      if (hasStrongMatches && cand.score === 0 && round > 0) continue;

      if (totalChars + cand.text.length > maxTotalChars && picked.length > 0) {
        continue;
      }
      picked.push(cand);
      totalChars += cand.text.length;
      madeProgress = true;
    }
    round += 1;
  }

  picked.sort((a, b) => b.score - a.score);
  return picked.map(({ documentId, page, text }) => ({ documentId, page, text }));
}

export interface ComparisonAxis {
  id: string;
  label: string;
  terms: string[];
}

export const METHODOLOGY_AXES: ComparisonAxis[] = [
  {
    id: 'fundamentos',
    label: 'Fundamentos y principios del entrenamiento',
    terms: [
      'principio', 'fundamento', 'sobrecarga', 'especificidad', 'progresion',
      'individualizacion', 'continuidad', 'reversibilidad', 'variabilidad',
      'supercompensacion', 'homeostasis', 'adaptacion', 'modelo', 'filosofia',
      'paradigma', 'teoria', 'biologic', 'fisiologic', 'metodolog',
    ],
  },
  {
    id: 'objetivos',
    label: 'Objetivos y contenidos',
    terms: [
      'objetivo', 'contenido', 'proposito', 'capacidad', 'condicional',
      'coordinativ', 'tecnic', 'tactic', 'cognitiv', 'psicologic', 'resistencia',
      'fuerza', 'velocidad', 'potencia', 'movilidad', 'flexibilidad', 'agilidad',
      'toma de decision', 'perfil', 'competencia',
    ],
  },
  {
    id: 'metodos',
    label: 'Métodos de entrenamiento',
    terms: [
      'metodo', 'continuo', 'intermitente', 'intervalic', 'fraccionado', 'fartlek',
      'hiit', 'rsa', 'sprint', 'pliometri', 'isometr', 'excentric', 'concentr',
      'circuito', 'analitic', 'integrado', 'global', 'juegos reducidos', 'ssg',
      'rondo', 'reducido', 'tarea', 'ejercicio', 'drills', 'situacion',
    ],
  },
  {
    id: 'cargas',
    label: 'Organización de las cargas',
    terms: [
      'carga', 'organizacion', 'concentrada', 'diluida', 'alternad', 'ondul',
      'lineal', 'bloque', 'complej', 'conjugad', 'distribucion', 'estructura',
      'externa', 'interna', 'estimulo', 'acumulacion', 'transformacion',
      'realizacion', 'atr', 'orientacion', 'secuenciacion',
    ],
  },
  {
    id: 'volumen_intensidad_densidad',
    label: 'Volumen, intensidad y densidad',
    terms: [
      'volumen', 'intensidad', 'densidad', 'duracion', 'serie', 'repeticion',
      'pausa', 'descanso', 'relacion trabajo', 'trabajo-pausa', 'metros',
      'distancia', 'porcentaje', 'fc max', 'frecuencia cardiaca', 'vo2', 'rm',
      '1rm', 'lactato', 'esfuerzo', 'minutos', 'segundos', 'kilometros', 'zona',
    ],
  },
  {
    id: 'frecuencia_recuperacion',
    label: 'Frecuencia y recuperación',
    terms: [
      'frecuencia', 'recuperacion', 'regenerativ', 'descarga', 'taper',
      'tapering', 'puesta a punto', 'fatiga', 'sueno', 'nutricion', 'hidratacion',
      'masaje', 'crioterapia', 'movilidad', 'descanso', 'sesiones semanales',
      'dias por semana', 'doble turno', 'compensacion', 'readaptacion', 'lesion',
    ],
  },
  {
    id: 'periodizacion',
    label: 'Periodización y planificación',
    terms: [
      'periodizacion', 'planificacion', 'macrociclo', 'mesociclo', 'microciclo',
      'morfociclo', 'patron', 'pretemporada', 'temporada', 'competitiv',
      'transitorio', 'preparatorio', 'md-', 'md+', 'partido', 'semana',
      'calendario', 'pico de forma', 'etapa', 'fase', 'plan', 'sesion',
    ],
  },
  {
    id: 'edades_niveles',
    label: 'Adaptación a las edades y niveles',
    terms: [
      'edad', 'categoria', 'nivel', 'juvenil', 'infantil', 'formativ', 'cantera',
      'base', 'sub-12', 'sub-14', 'sub-15', 'sub-16', 'sub-17', 'sub-18',
      'sub-19', 'sub-20', 'primera', 'amateur', 'profesional', 'elite',
      'maduracion', 'crecimiento', 'desarrollo', 'principiante', 'iniciacion',
      'especializacion', 'femenino', 'juveniles', 'chicos', 'adolescente',
    ],
  },
  {
    id: 'evaluacion_control',
    label: 'Evaluación y control',
    terms: [
      'evaluacion', 'control', 'test', 'prueba', 'medicion', 'gps', 'rpe',
      'borg', 'bienestar', 'wellness', 'cmj', 'salto', 'yoyo', 'yo-yo',
      'sprint', 'agudeza', 'monitoreo', 'seguimiento', 'indicador', 'metrica',
      'acwr', 'cuestionario', 'valoracion', 'diagnostico', 'parametro', 'umbral',
    ],
  },
  {
    id: 'aplicacion_futbol',
    label: 'Aplicación práctica al fútbol',
    terms: [
      'futbol', 'jugador', 'equipo', 'partido', 'posicion', 'campo', 'cancha',
      'presion', 'transicion', 'posesion', 'ataque', 'defensa', 'finalizacion',
      'espacio', 'portero', 'arquero', 'lateral', 'central', 'mediocampista',
      'delantero', 'comodin', 'area', 'balon', 'pelota', 'modelo de juego',
      'subprincipio', 'tactico', 'duelo', 'superioridad', 'desmarque',
    ],
  },
];

const COMPARISON_KEYWORDS = [
  'compar',
  'diferencia',
  'coincid',
  'similitud',
  'semejanza',
  'contrasta',
  'contrapon',
  'frente a',
  'versus',
  ' vs ',
  ' vs.',
  'ambos',
  'dos libros',
  'dos manuales',
  'dos autores',
  'dos documentos',
  'entre autores',
  'entre manuales',
  'entre libros',
  'en que se parecen',
  'en que difieren',
  'metodolog',
];

export function isComparisonQuery(question: string): boolean {
  const norm = ` ${normalizeForSearch(question)} `;
  return COMPARISON_KEYWORDS.some((kw) => norm.includes(kw));
}

function detectSectionHeadings(pages: DocumentPageChunk[]): string[] {
  const headings: string[] = [];
  const seen = new Set<string>();
  const pattern =
    /^(?:cap[ií]tulo|capitulo|secci[oó]n|seccion|unidad|tema|parte|modulo|m[oó]dulo|apartado|\d+(?:\.\d+){0,2}\.?)\s+[^\n]{3,90}$/i;

  for (const p of pages) {
    const lines = p.text.split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.replace(/\s+/g, ' ').trim();
      if (line.length < 5 || line.length > 95) continue;
      const isAllCapsHeading =
        line.length >= 6 &&
        line.length <= 75 &&
        line === line.toUpperCase() &&
        /[A-ZÁÉÍÓÚÑ]{3,}/.test(line) &&
        !/^\d+$/.test(line);
      if (pattern.test(line) || isAllCapsHeading) {
        const key = normalizeForSearch(line);
        if (!seen.has(key)) {
          seen.add(key);
          headings.push(line);
          if (headings.length >= 16) return headings;
        }
      }
    }
  }
  return headings;
}

function isLikelyScannedDocument(doc: KnowledgeDocument): {
  isLikelyScanned: boolean;
  reason?: string;
} {
  if (doc.extractionWarning && /ocr|escanead|imagen|sin texto/i.test(doc.extractionWarning)) {
    return { isLikelyScanned: true, reason: doc.extractionWarning };
  }
  const declaredPages = Math.max(doc.pageCount ?? 0, doc.pages.length);
  const totalChars = doc.pages.reduce((sum, p) => sum + p.text.trim().length, 0);
  const avgChars = declaredPages > 0 ? totalChars / declaredPages : totalChars;
  if (declaredPages >= 2 && avgChars < 85) {
    return {
      isLikelyScanned: true,
      reason: `Promedio muy bajo de texto extraído (${Math.round(avgChars)} caracteres/pág.). Posible PDF escaneado sin OCR o incompleto.`,
    };
  }
  if (declaredPages === 0 && !doc.notes.trim() && (doc.driveSizeBytes ?? 0) > 15_000) {
    return {
      isLikelyScanned: true,
      reason: 'El archivo tiene tamaño pero no contiene texto extraído (posible escaneo sin OCR o aún no procesado).',
    };
  }
  return { isLikelyScanned: false };
}

interface ComparisonRetrievalResult {
  excerpts: Array<{ documentId: string; page: number | null; text: string }>;
  documentCoverage: DocumentCoverageMeta[];
  axisCoverage: Record<string, Record<string, number[]>>;
  passesExecuted: number;
  expandedNeighborPages: number;
  totalIndexedPages: number;
}

interface IndexedPageScore {
  index: number;
  pageNum: number;
  realPage: number | null;
  text: string;
  norm: string;
  queryScore: number;
  isTocLike: boolean;
  matchedAxes: string[];
  axisScores: Map<string, number>;
  combinedScore: number;
}

function scoreTextForTerms(normText: string, terms: string[]): { score: number; hits: number } {
  let score = 0;
  let hits = 0;
  for (const term of terms) {
    const idx = normText.indexOf(term);
    if (idx !== -1) {
      hits += 1;
      score += 3;
      const second = normText.indexOf(term, idx + term.length);
      if (second !== -1) score += 1;
    }
  }
  if (hits >= 2) score += hits * 2;
  return { score, hits };
}

/**
 * Recuperación multi-pasada para análisis y comparación profunda entre documentos.
 * Utiliza exclusivamente el índice local/caché existente (no vuelve a descargar PDFs):
 *  - Pasada 1: relevancia directa con la pregunta + detección de índice/capítulos.
 *  - Pasada 2: barrido por los 10 ejes metodológicos en TODO el documento.
 *  - Pasada 3: diversidad posicional (inicio, centro y final del documento).
 *  - Pasada 4: ampliación de contexto con páginas vecinas cuando aporta continuidad.
 */
function buildComparisonExcerpts(
  documents: KnowledgeDocument[],
  question: string,
  options?: {
    focusDimensions?: string[];
    excludePagesByDoc?: Record<string, number[]>;
  }
): ComparisonRetrievalResult {
  const docCount = Math.max(1, documents.length);
  const maxTotalChunks = Math.min(48, Math.max(24, docCount * 22));
  const maxChunkChars = 2_400;
  const maxTotalChars = 72_000;
  const maxPerDocChars = Math.floor(maxTotalChars / docCount) + (docCount === 2 ? 2_000 : 0);
  const maxPerDocChunks = Math.max(8, Math.floor(maxTotalChunks / docCount));

  const queryTokens = tokenizeQuery(question);
  const focusTokens = tokenizeQuery((options?.focusDimensions ?? []).join(' '));
  const activeTokens = Array.from(new Set([...focusTokens, ...queryTokens]));
  const focusNormSet = new Set(
    (options?.focusDimensions ?? []).map((d) => normalizeForSearch(d))
  );

  // Priorizar ejes pedidos explícitamente en la búsqueda sucesiva
  const prioritizedAxes = [...METHODOLOGY_AXES].sort((a, b) => {
    const aFocus = focusNormSet.has(normalizeForSearch(a.label)) ||
      focusTokens.some((t) => normalizeForSearch(a.label).includes(t));
    const bFocus = focusNormSet.has(normalizeForSearch(b.label)) ||
      focusTokens.some((t) => normalizeForSearch(b.label).includes(t));
    return Number(bFocus) - Number(aFocus);
  });

  const axisCoverage: Record<string, Record<string, number[]>> = {};
  const documentCoverage: DocumentCoverageMeta[] = [];
  const allPicked: Array<{ documentId: string; page: number | null; text: string; score: number }> = [];
  let expandedNeighborPages = 0;
  let totalIndexedPages = 0;

  for (const doc of documents) {
    const excludedSet = new Set(options?.excludePagesByDoc?.[doc.id] ?? []);
    const docAxisMap: Record<string, number[]> = {};
    axisCoverage[doc.id] = docAxisMap;

    const detectedSections = detectSectionHeadings(doc.pages);
    const scanInfo = isLikelyScannedDocument(doc);
    totalIndexedPages += doc.pages.length;

    // Caso sin páginas indexadas pero con notas
    if (doc.pages.length === 0) {
      const noteText = doc.notes.trim();
      const sentPages = noteText ? 1 : 0;
      if (noteText) {
        allPicked.push({
          documentId: doc.id,
          page: null,
          text: extractCenteredWindow(noteText, activeTokens, maxChunkChars),
          score: 5,
        });
      }
      documentCoverage.push({
        id: doc.id,
        title: doc.title,
        author: doc.author,
        group: doc.group,
        pageCount: doc.pageCount ?? 0,
        indexedPages: 0,
        sentPages,
        coverageRatio: 0,
        isLikelyScannedNoOcr: scanInfo.isLikelyScanned,
        extractionWarning: scanInfo.reason ?? doc.extractionWarning,
        detectedSections,
        axesFoundCount: 0,
        axesMissing: METHODOLOGY_AXES.map((a) => a.label),
      });
      continue;
    }

    // Indexar y puntuar TODAS las páginas del documento
    const scoredPages: IndexedPageScore[] = doc.pages.map((chunk, index) => {
      const norm = normalizeForSearch(chunk.text);
      const queryMatch = scoreTextForTerms(norm, activeTokens);
      const isTocLike =
        index <= 4 &&
        /\b(indice|contenido|sumario|tabla de contenido|capitulo 1|prologo)\b/.test(norm);

      const matchedAxes: string[] = [];
      const axisScores = new Map<string, number>();
      let bestAxisScore = 0;
      let axisSum = 0;

      for (const axis of prioritizedAxes) {
        const res = scoreTextForTerms(norm, axis.terms);
        if (res.hits >= 1 && res.score >= 3) {
          axisScores.set(axis.id, res.score);
          axisSum += Math.min(res.score, 12);
          if (res.hits >= 2 || res.score >= 6) {
            matchedAxes.push(axis.id);
            if (!docAxisMap[axis.id]) docAxisMap[axis.id] = [];
            docAxisMap[axis.id].push(chunk.page);
          }
          if (res.score > bestAxisScore) bestAxisScore = res.score;
        }
      }

      const focusBoost = focusTokens.length > 0 ? scoreTextForTerms(norm, focusTokens).score * 2 : 0;
      const combinedScore =
        queryMatch.score * 1.4 +
        focusBoost +
        bestAxisScore +
        Math.min(axisSum * 0.35, 14) +
        (isTocLike ? 6 : 0);

      return {
        index,
        pageNum: chunk.page,
        realPage: doc.hasRealPagination ? chunk.page : null,
        text: chunk.text,
        norm,
        queryScore: queryMatch.score,
        isTocLike,
        matchedAxes,
        axisScores,
        combinedScore,
      };
    });

    const selectedIndices = new Set<number>();
    const selectedOrder: number[] = [];
    let docChars = 0;

    const tryAddIndex = (idx: number, isNeighbor = false): boolean => {
      if (idx < 0 || idx >= scoredPages.length) return false;
      if (selectedIndices.has(idx)) return false;
      if (selectedOrder.length >= maxPerDocChunks) return false;
      const item = scoredPages[idx];
      if (excludedSet.has(item.pageNum) && !isNeighbor) return false;
      if (item.text.trim().length < 25) return false;

      const focusTokensForWindow =
        activeTokens.length > 0
          ? activeTokens
          : prioritizedAxes.flatMap((a) => a.terms.slice(0, 3));
      const windowed = extractCenteredWindow(item.text, focusTokensForWindow, maxChunkChars);
      if (docChars + windowed.length > maxPerDocChars && selectedOrder.length >= 2) {
        return false;
      }
      selectedIndices.add(idx);
      selectedOrder.push(idx);
      docChars += windowed.length;
      if (isNeighbor) expandedNeighborPages += 1;
      return true;
    };

    // PASADA 1: Índice / tabla de contenidos + mejores coincidencias directas de la consulta
    const tocPage = scoredPages.find((p) => p.isTocLike);
    if (tocPage) tryAddIndex(tocPage.index);

    const byQuery = [...scoredPages]
      .filter((p) => p.queryScore > 0)
      .sort((a, b) => b.combinedScore - a.combinedScore);
    for (const p of byQuery.slice(0, Math.max(3, Math.floor(maxPerDocChunks * 0.25)))) {
      tryAddIndex(p.index);
    }

    // PASADA 2: Cobertura de los 10 ejes metodológicos a lo largo de TODO el documento
    const anchorIndices: number[] = [];
    for (const axis of prioritizedAxes) {
      const candidatesForAxis = scoredPages
        .filter((p) => (p.axisScores.get(axis.id) ?? 0) >= 3 && !selectedIndices.has(p.index))
        .sort((a, b) => (b.axisScores.get(axis.id) ?? 0) - (a.axisScores.get(axis.id) ?? 0));
      const best = candidatesForAxis[0];
      if (best && tryAddIndex(best.index)) {
        anchorIndices.push(best.index);
      }
    }

    // PASADA 3: Diversidad posicional (primer, segundo y último tercio del documento)
    if (scoredPages.length >= 6 && selectedOrder.length < maxPerDocChunks) {
      const third = Math.ceil(scoredPages.length / 3);
      const buckets = [
        scoredPages.slice(0, third),
        scoredPages.slice(third, third * 2),
        scoredPages.slice(third * 2),
      ];
      for (const bucket of buckets) {
        const alreadyInBucket = bucket.some((p) => selectedIndices.has(p.index));
        if (!alreadyInBucket) {
          const bestInBucket = [...bucket].sort((a, b) => b.combinedScore - a.combinedScore)[0];
          if (bestInBucket && bestInBucket.combinedScore > 0) {
            tryAddIndex(bestInBucket.index);
          }
        }
      }
    }

    // PASADA 4: Ampliación de contexto con páginas vecinas de las anclas más fuertes
    const strongAnchors = [
      ...selectedOrder
        .map((idx) => scoredPages[idx])
        .sort((a, b) => b.combinedScore - a.combinedScore)
        .slice(0, 6)
        .map((p) => p.index),
      ...anchorIndices.slice(0, 4),
    ];
    const uniqueAnchors = Array.from(new Set(strongAnchors));
    for (const anchorIdx of uniqueAnchors) {
      if (selectedOrder.length >= maxPerDocChunks || docChars >= maxPerDocChars) break;
      const nextIdx = anchorIdx + 1;
      if (nextIdx < scoredPages.length && scoredPages[nextIdx].combinedScore >= 3) {
        tryAddIndex(nextIdx, true);
      }
      if (selectedOrder.length >= maxPerDocChunks || docChars >= maxPerDocChars) break;
      const prevIdx = anchorIdx - 1;
      if (prevIdx >= 0 && scoredPages[prevIdx].combinedScore >= 4) {
        tryAddIndex(prevIdx, true);
      }
    }

    // Si aún sobra cupo y hay páginas con contenido útil no incluidas, sumar las de mayor puntaje
    if (selectedOrder.length < maxPerDocChunks && docChars < maxPerDocChars) {
      const remaining = [...scoredPages]
        .filter((p) => !selectedIndices.has(p.index))
        .sort((a, b) => b.combinedScore - a.combinedScore);
      for (const p of remaining) {
        if (selectedOrder.length >= maxPerDocChunks || docChars >= maxPerDocChars) break;
        if (p.combinedScore < 2 && selectedOrder.length >= 6) break;
        tryAddIndex(p.index);
      }
    }

    // Ordenar páginas seleccionadas en orden natural de lectura dentro de cada documento
    // para que la IA entienda continuidad entre capítulos y páginas consecutivas
    selectedOrder.sort((a, b) => scoredPages[a].pageNum - scoredPages[b].pageNum);

    const axesMissing = METHODOLOGY_AXES.filter(
      (a) => !docAxisMap[a.id] || docAxisMap[a.id].length === 0
    ).map((a) => a.label);

    for (const idx of selectedOrder) {
      const p = scoredPages[idx];
      const text = extractCenteredWindow(
        p.text,
        activeTokens.length > 0 ? activeTokens : p.matchedAxes,
        maxChunkChars
      );
      allPicked.push({
        documentId: doc.id,
        page: p.realPage,
        text,
        score: p.combinedScore,
      });
    }

    const declaredPages = Math.max(doc.pageCount ?? 0, doc.pages.length);
    documentCoverage.push({
      id: doc.id,
      title: doc.title,
      author: doc.author,
      group: doc.group,
      pageCount: declaredPages,
      indexedPages: doc.pages.length,
      sentPages: selectedOrder.length,
      coverageRatio:
        declaredPages > 0 ? Number((selectedOrder.length / declaredPages).toFixed(2)) : 0,
      isLikelyScannedNoOcr: scanInfo.isLikelyScanned,
      extractionWarning: scanInfo.reason ?? doc.extractionWarning,
      detectedSections,
      axesFoundCount: METHODOLOGY_AXES.length - axesMissing.length,
      axesMissing,
    });
  }

  // Reordenar manteniendo el total bajo el presupuesto estricto
  const finalExcerpts: Array<{ documentId: string; page: number | null; text: string }> = [];
  let runningChars = 0;
  for (const item of allPicked) {
    if (finalExcerpts.length >= maxTotalChunks) break;
    if (runningChars + item.text.length > maxTotalChars && finalExcerpts.length > 0) continue;
    runningChars += item.text.length;
    finalExcerpts.push({
      documentId: item.documentId,
      page: item.page,
      text: item.text,
    });
  }

  return {
    excerpts: finalExcerpts,
    documentCoverage,
    axisCoverage,
    passesExecuted: 4,
    expandedNeighborPages,
    totalIndexedPages,
  };
}

export async function queryKnowledgeWithAi(params: {
  question: string;
  documents: KnowledgeDocument[];
  mode?: KnowledgeQueryMode;
  focusDimensions?: string[];
  excludePagesByDoc?: Record<string, number[]>;
  hydrationMeta?: {
    hydrationMs: number;
    cacheHits: number;
    firestoreReads: number;
  };
}): Promise<KnowledgeAiQueryResponse> {
  const totalStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const effectiveMode: KnowledgeQueryMode =
    params.mode ?? (isComparisonQuery(params.question) && params.documents.length >= 2 ? 'comparison' : 'standard');

  if (params.documents.length === 0) {
    throw new KnowledgeApiError({
      message: 'Seleccioná al menos un documento antes de realizar una consulta con IA.',
      status: 400,
      service: 'Consulta bibliográfica con IA',
      endpoint: QUERY_ENDPOINT,
      contentType: 'validación local',
      code: 'NO_DOCUMENTS',
    });
  }

  const selStart = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let excerpts: Array<{ documentId: string; page: number | null; text: string }>;
  let documentCoverage: DocumentCoverageMeta[] | undefined;
  let axisCoverage: Record<string, Record<string, number[]>> | undefined;
  let passesExecuted = 1;
  let expandedNeighborPages = 0;
  let totalIndexedPages = params.documents.reduce((s, d) => s + d.pages.length, 0);

  if (effectiveMode === 'comparison') {
    const deep = buildComparisonExcerpts(params.documents, params.question, {
      focusDimensions: params.focusDimensions,
      excludePagesByDoc: params.excludePagesByDoc,
    });
    excerpts = deep.excerpts;
    documentCoverage = deep.documentCoverage;
    axisCoverage = deep.axisCoverage;
    passesExecuted = deep.passesExecuted;
    expandedNeighborPages = deep.expandedNeighborPages;
    totalIndexedPages = deep.totalIndexedPages;
  } else {
    excerpts = buildGroundedExcerpts(params.documents, params.question);
  }

  const excerptSelectionMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - selStart
  );

  if (excerpts.length === 0) {
    throw new KnowledgeApiError({
      message:
        'Los documentos seleccionados no tienen texto extraído ni notas disponibles para fundamentar una respuesta.',
      status: 422,
      service: 'Consulta bibliográfica con IA',
      endpoint: QUERY_ENDPOINT,
      contentType: 'validación local',
      code: 'NO_EXCERPTS',
    });
  }

  const data = await fetchJsonWithDiagnostics<KnowledgeAiQueryResponse>({
    endpoint: QUERY_ENDPOINT,
    service: 'Consulta bibliográfica con IA',
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: effectiveMode,
        question: params.question,
        focusDimensions: params.focusDimensions,
        documentsMeta: params.documents.map((d) => ({
          id: d.id,
          title: d.title,
          author: d.author,
          year: d.year,
          group: d.group,
          subtype: d.subtype,
          notebookLmOrigin: d.notebookLmOrigin,
        })),
        documentCoverage,
        axisCoverage,
        excerpts,
      }),
    },
    timeoutMs: effectiveMode === 'comparison' ? 95_000 : 65_000,
    defaultErrorMessage: 'No se pudo consultar al asistente inteligente.',
  });

  const totalClientMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - totalStart
  );

  return {
    ...data,
    mode: effectiveMode,
    documentCoverage: data.documentCoverage ?? documentCoverage,
    timings: {
      ...(data.timings ?? {}),
      hydrationMs: params.hydrationMeta?.hydrationMs ?? 0,
      cacheHits: params.hydrationMeta?.cacheHits ?? 0,
      firestoreReads: params.hydrationMeta?.firestoreReads ?? 0,
      excerptSelectionMs,
      passesExecuted,
      expandedNeighborPages,
      totalIndexedPages,
      totalClientMs: totalClientMs + (params.hydrationMeta?.hydrationMs ?? 0),
    },
  };
}
