import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import multer from 'multer';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildOwnerScopeKey,
  deleteDriveJob,
  DriveProcessorError,
  extractBearerToken,
  getDriveJobSummary,
  inspectDriveFileAccess,
  prepareDriveDocumentJob,
  processDriveJobBatch,
  validateDriveFileId,
} from './server/driveDocProcessor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB limit for direct multimodal analysis
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/mpeg',
  'video/3gpp',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_VIDEO_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_VIDEO_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('UNSUPPORTED_FORMAT'));
    }
  },
});

const MAX_DOC_BYTES = 25 * 1024 * 1024; // 25 MB limit for bibliographic documents
const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
]);
const ALLOWED_DOC_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md', '.markdown', '.csv']);

function decodeUploadFilename(rawName: string): string {
  const fallback = rawName || 'documento';
  // Busboy/multer interpreta encabezados filename como latin1 cuando hay acentos UTF-8
  if (/[^\x00-\x7f]/.test(fallback)) {
    try {
      const decoded = Buffer.from(fallback, 'latin1').toString('utf8');
      if (decoded && !decoded.includes('\ufffd')) {
        return decoded;
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
}

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOC_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (
      ALLOWED_DOC_MIMES.has(file.mimetype) ||
      ((file.mimetype === 'application/octet-stream' || !file.mimetype) &&
        ALLOWED_DOC_EXTENSIONS.has(ext))
    ) {
      cb(null, true);
    } else {
      cb(new Error('UNSUPPORTED_DOC_FORMAT'));
    }
  },
});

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

const BIBLIOGRAPHY_QUERY_SCHEMA = {
  type: 'object',
  properties: {
    answerSummary: {
      type: 'string',
      description: 'Respuesta principal breve en español basada únicamente en los fragmentos provistos.',
    },
    originalSourceFindings: {
      type: 'array',
      description:
        'Hallazgos respaldados exclusivamente por documentos del grupo "original". Nunca incluir apuntes elaborados aquí.',
      items: {
        type: 'object',
        properties: {
          documentId: { type: 'string' },
          title: { type: 'string' },
          author: { type: 'string' },
          page: {
            type: ['integer', 'null'],
            description: 'Número de página real si el fragmento lo indica; null si no hay paginación real.',
          },
          excerpt: {
            type: 'string',
            description: 'Fragmento textual o cita fiel extraída de los datos recibidos.',
          },
          note: {
            type: 'string',
            description: 'Qué aporta este fragmento a la pregunta del entrenador.',
          },
        },
        required: ['documentId', 'title', 'author', 'page', 'excerpt', 'note'],
      },
    },
    elaboratedNotesFindings: {
      type: 'array',
      description:
        'Hallazgos respaldados por documentos del grupo "elaborado" (apuntes personales, NotebookLM, guías, síntesis). Nunca atribuirlos a un autor externo.',
      items: {
        type: 'object',
        properties: {
          documentId: { type: 'string' },
          title: { type: 'string' },
          author: { type: 'string' },
          page: {
            type: ['integer', 'null'],
            description: 'Número de página real si el fragmento lo indica; null si no hay paginación real.',
          },
          excerpt: {
            type: 'string',
            description: 'Fragmento fiel del apunte o resumen.',
          },
          note: {
            type: 'string',
            description: 'Qué idea o síntesis aporta este apunte a la pregunta.',
          },
        },
        required: ['documentId', 'title', 'author', 'page', 'excerpt', 'note'],
      },
    },
    aiSynthesis: {
      type: 'string',
      description:
        'Síntesis o comparación integradora elaborada por la IA a partir de los hallazgos listados. Aclarar si compara autores o señala vacíos.',
    },
    insufficientEvidenceWarning: {
      type: 'string',
      description:
        'Advertencia clara si los documentos consultados no contienen evidencia suficiente para responder total o parcialmente la pregunta. Cadena vacía si la evidencia es sólida.',
    },
  },
  required: [
    'answerSummary',
    'originalSourceFindings',
    'elaboratedNotesFindings',
    'aiSynthesis',
    'insufficientEvidenceWarning',
  ],
};

const COMPARISON_CITATION_REF_SCHEMA = {
  type: 'object',
  properties: {
    documentId: { type: 'string' },
    page: {
      type: ['integer', 'null'],
      description: 'Número de página real exacto presente en excerpts; null si no hay página.',
    },
    evidenceType: {
      type: 'string',
      enum: ['cita-textual', 'parafrasis'],
      description: 'Usar "cita-textual" si excerpt copia palabras literales del fragmento, o "parafrasis" si resume la idea.',
    },
    excerpt: {
      type: 'string',
      description: 'Cita breve textual o paráfrasis fiel tomada estrictamente del fragmento correspondiente.',
    },
  },
  required: ['documentId', 'page', 'evidenceType', 'excerpt'],
};

const BIBLIOGRAPHY_COMPARISON_SCHEMA = {
  type: 'object',
  properties: {
    answerSummary: {
      type: 'string',
      description: 'Resumen ejecutivo de la comparación metodológica en español, indicando qué alcance cubren realmente los fragmentos recuperados.',
    },
    analyzedDimensions: {
      type: 'array',
      description: 'Lista de dimensiones del entrenamiento efectivamente analizadas con evidencia documental.',
      items: { type: 'string' },
    },
    coincidences: {
      type: 'array',
      description: 'A. Coincidencias documentadas entre al menos dos documentos o autores. No inventar coincidencias.',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          statement: { type: 'string' },
          references: {
            type: 'array',
            items: COMPARISON_CITATION_REF_SCHEMA,
          },
        },
        required: ['topic', 'statement', 'references'],
      },
    },
    differences: {
      type: 'array',
      description: 'B. Diferencias metodológicas respaldadas por evidencia de los documentos seleccionados.',
      items: {
        type: 'object',
        properties: {
          dimension: { type: 'string' },
          summary: { type: 'string' },
          positions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                documentId: { type: 'string' },
                page: { type: ['integer', 'null'] },
                evidenceType: {
                  type: 'string',
                  enum: ['cita-textual', 'parafrasis'],
                },
                position: {
                  type: 'string',
                  description: 'Postura o enfoque concreto de este documento/autor sobre la dimensión.',
                },
                excerpt: { type: 'string' },
              },
              required: ['documentId', 'page', 'evidenceType', 'position', 'excerpt'],
            },
          },
        },
        required: ['dimension', 'summary', 'positions'],
      },
    },
    uniqueAspects: {
      type: 'array',
      description: 'C. Aspectos o contenidos que aborda solamente uno de los autores/documentos según la evidencia recuperada.',
      items: {
        type: 'object',
        properties: {
          documentId: { type: 'string' },
          page: { type: ['integer', 'null'] },
          topic: { type: 'string' },
          description: { type: 'string' },
          evidenceType: {
            type: 'string',
            enum: ['cita-textual', 'parafrasis'],
          },
          excerpt: { type: 'string' },
        },
        required: ['documentId', 'page', 'topic', 'description', 'evidenceType', 'excerpt'],
      },
    },
    practicalApplications: {
      type: 'array',
      description: 'D. Aplicaciones prácticas al entrenamiento de fútbol, identificadas explícitamente como interpretación elaborada por la IA basada en los hallazgos.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          application: { type: 'string' },
          groundedIn: {
            type: 'array',
            items: COMPARISON_CITATION_REF_SCHEMA,
          },
        },
        required: ['title', 'application', 'groundedIn'],
      },
    },
    uncomparableAspects: {
      type: 'array',
      description: 'E. Aspectos que no pueden compararse con solidez por falta de información, fragmentos parciales o ausencia de OCR.',
      items: {
        type: 'object',
        properties: {
          dimension: { type: 'string' },
          reason: { type: 'string' },
          status: {
            type: 'string',
            enum: ['falta-en-ambos', 'falta-en-uno', 'fragmento-parcial', 'sin-ocr'],
          },
        },
        required: ['dimension', 'reason', 'status'],
      },
    },
    aiSynthesis: {
      type: 'string',
      description: 'Síntesis integradora final elaborada por la IA, diferenciando claramente fuentes originales de apuntes elaborados/NotebookLM.',
    },
    insufficientEvidenceWarning: {
      type: 'string',
      description: 'Advertencia honesta sobre capítulos no recuperados, documentos parciales o falta de OCR. No confundir ausencia de fragmento con ausencia en el libro. Cadena vacía solo si la cobertura es completa y sólida.',
    },
  },
  required: [
    'answerSummary',
    'analyzedDimensions',
    'coincidences',
    'differences',
    'uniqueAspects',
    'practicalApplications',
    'uncomparableAspects',
    'aiSynthesis',
    'insufficientEvidenceWarning',
  ],
};

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

function classifyUrl(raw: string): {
  valid: boolean;
  normalizedUrl: string;
  platform: 'YouTube' | 'Instagram' | 'TikTok' | 'Facebook' | 'Web';
  youtubeId: string | null;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (isPrivateOrBlockedHost(parsed.hostname)) return null;

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  let youtubeId: string | null = null;

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0];
    if (id && /^[\w-]{6,15}$/.test(id)) youtubeId = id;
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[\w-]{6,15}$/.test(vParam)) {
      youtubeId = vParam;
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
        parts[1] &&
        /^[\w-]{6,15}$/.test(parts[1])
      ) {
        youtubeId = parts[1];
      }
    }
  }

  let platform: 'YouTube' | 'Instagram' | 'TikTok' | 'Facebook' | 'Web' = 'Web';
  if (youtubeId || host.includes('youtube.com') || host === 'youtu.be') {
    platform = 'YouTube';
  } else if (host.includes('instagram.com')) {
    platform = 'Instagram';
  } else if (host.includes('tiktok.com')) {
    platform = 'TikTok';
  } else if (host.includes('facebook.com') || host === 'fb.watch' || host.includes('fb.com')) {
    platform = 'Facebook';
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    platform,
    youtubeId,
  };
}

const VIDEO_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    videoSummary: {
      type: 'string',
      description: 'Resumen breve en español de lo que realmente se observa y escucha en el video.',
    },
    audioOrTextNotes: {
      type: 'string',
      description:
        'Información relevante escuchada en el audio o leída en textos sobreimpresos. Cadena vacía si no hay audio ni texto.',
    },
    limitationsNote: {
      type: 'string',
      description:
        'Limitaciones del análisis (cámara lejana, cortes rápidos, falta de audio, poca visibilidad). Cadena vacía si no aplica.',
    },
    detectedCreator: {
      type: 'string',
      description:
        'Nombre del creador, canal o autor visible o mencionado. Cadena vacía si no se identifica.',
    },
    estimatedTotalDuration: {
      type: 'string',
      description: 'Duración total aproximada en formato MM:SS si es detectable; si no, cadena vacía.',
    },
    activities: {
      type: 'array',
      description:
        'Lista de actividades o ejercicios independientes observados. No combinar ejercicios diferentes en un mismo elemento.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Nombre propuesto descriptivo en español.' },
          shortDescription: { type: 'string', description: 'Descripción breve de 1-2 oraciones.' },
          objective: { type: 'string', description: 'Objetivo motor y/o deportivo principal.' },
          secondaryObjectives: { type: 'string', description: 'Objetivos secundarios o cadena vacía.' },
          description: { type: 'string', description: 'Descripción completa de la actividad observada.' },
          organization: {
            type: 'string',
            description: 'Organización espacial y distribución de participantes.',
          },
          stepByStep: {
            type: 'string',
            description: 'Desarrollo paso a paso de lo observado.',
          },
          participants: {
            type: 'string',
            description: 'Cantidad aproximada de jugadores si se ve o menciona; si no, cadena vacía.',
          },
          space: {
            type: 'string',
            description: 'Espacio de trabajo estimado o mencionado; si no, cadena vacía.',
          },
          materials: {
            type: 'string',
            description: 'Materiales efectivamente visibles o mencionados; si no, cadena vacía.',
          },
          cues: {
            type: 'string',
            description: 'Consignas visibles en pantalla o audibles; si no, cadena vacía.',
          },
          duration: {
            type: 'string',
            description: 'Duración aproximada del fragmento o indicada por el entrenador.',
          },
          series: { type: 'string', description: 'Solo si se indica o se observa; si no, cadena vacía.' },
          repetitions: { type: 'string', description: 'Solo si se indica o se observa; si no, cadena vacía.' },
          workTime: { type: 'string', description: 'Solo si se indica o se observa; si no, cadena vacía.' },
          restTime: { type: 'string', description: 'Solo si se indica o se observa; si no, cadena vacía.' },
          intensity: { type: 'string', description: 'Solo si es identificable; si no, cadena vacía.' },
          variants: {
            type: 'string',
            description: 'Variantes observadas o sugeridas aclarando que son sugerencias; si no, cadena vacía.',
          },
          progressions: {
            type: 'string',
            description: 'Progresiones observadas o posibles; si no, cadena vacía.',
          },
          adaptations: {
            type: 'string',
            description: 'Adaptaciones posibles claramente diferenciadas; si no, cadena vacía.',
          },
          observedFacts: {
            type: 'string',
            description: 'Detalle explícito de lo que efectivamente se observa o escucha en el video.',
          },
          aiInterpretations: {
            type: 'string',
            description:
              'Detalle explícito de interpretaciones metodológicas, objetivos estimados o variantes sugeridas por la IA.',
          },
          detectedCreator: {
            type: 'string',
            description: 'Autor/creador visible o mencionado para este ejercicio; cadena vacía si no aplica.',
          },
          startTime: { type: 'string', description: 'Marca de inicio en formato MM:SS.' },
          endTime: { type: 'string', description: 'Marca de finalización en formato MM:SS.' },
          confidence: {
            type: 'string',
            enum: ['alta', 'media', 'baja'],
            description: 'Nivel de confianza del análisis de este fragmento.',
          },
          suggestedCategories: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Hasta 3 categorías en español aplicables a este ejercicio (ej: Posesión, Juegos reducidos, Presión, Finalización, Velocidad, Coordinación, Fuerza, Entrada en calor).',
          },
        },
        required: [
          'title',
          'shortDescription',
          'objective',
          'secondaryObjectives',
          'description',
          'organization',
          'stepByStep',
          'participants',
          'space',
          'materials',
          'cues',
          'duration',
          'series',
          'repetitions',
          'workTime',
          'restTime',
          'intensity',
          'variants',
          'progressions',
          'adaptations',
          'observedFacts',
          'aiInterpretations',
          'detectedCreator',
          'startTime',
          'endTime',
          'confidence',
          'suggestedCategories',
        ],
      },
    },
  },
  required: [
    'videoSummary',
    'audioOrTextNotes',
    'limitationsNote',
    'detectedCreator',
    'estimatedTotalDuration',
    'activities',
  ],
};

function buildSystemInstruction(options: {
  detailMode: 'standard' | 'detailed';
  focusStart?: string;
  focusEnd?: string;
  focusNote?: string;
}): string {
  const focusParts: string[] = [];
  if (options.focusStart || options.focusEnd) {
    focusParts.push(
      `Analizá específicamente el fragmento comprendido entre ${options.focusStart || 'el inicio'} y ${options.focusEnd || 'el final'}.`
    );
  }
  if (options.focusNote) {
    focusParts.push(`Enfoque adicional solicitado por el entrenador: ${options.focusNote}`);
  }

  return [
    'Sos un analista metodológico de entrenamiento de fútbol que asiste a un profesor de Educación Física y entrenador.',
    'Respondé siempre en español rioplatense/neutro claro, técnico y preciso.',
    'Regla estricta de honestidad: NO inventes ningún dato que no se pueda ver en la imagen, leer en pantalla o escuchar en el audio.',
    'Si un dato (series, repeticiones, tiempos de pausa, espacio exacto en metros, cantidad exacta de jugadores, autor, consignas, etc.) no aparece ni es determinable, dejá el campo como cadena vacía "".',
    'Separá siempre claramente en "observedFacts" lo que efectivamente se ve o se escucha, y en "aiInterpretations" cualquier inferencia metodológica o sugerencia de progresión/variante/adaptación.',
    'Si el video contiene varias actividades o ejercicios distintos, dividilos en elementos separados dentro de "activities" con sus marcas de tiempo aproximadas "startTime" y "endTime" en formato MM:SS. Nunca mezcles ejercicios diferentes en un solo objeto.',
    options.detailMode === 'detailed'
      ? 'El entrenador pidió una descripción MÁS DETALLADA: ampliá minuciosamente el desarrollo paso a paso, la organización espacial, la lectura táctica observable y las consignas visibles/audibles, sin inventar datos.'
      : 'Entregá un análisis claro, conciso y accionable para que el entrenador revise y edite cada ficha antes de guardarla.',
    ...focusParts,
  ].join(' ');
}

function mapGeminiError(error: unknown): {
  status: number;
  code: string;
  message: string;
} {
  const err = error as { status?: number; message?: string; code?: string };
  const msg = String(err?.message ?? '');
  const status = err?.status;

  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota')) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message:
        'Se alcanzó el límite de uso del servicio de análisis de Gemini. Intentá nuevamente más tarde o verificá la cuota de la clave API en Settings > Secrets.',
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED')
  ) {
    return {
      status: 403,
      code: 'MISSING_API_KEY',
      message:
        'La clave del servicio de IA no está habilitada o no es válida. Verificala en el panel Settings > Secrets.',
    };
  }

  if (
    msg.toLowerCase().includes('invalid_argument') ||
    msg.toLowerCase().includes('unsupported') ||
    status === 400
  ) {
    return {
      status: 422,
      code: 'UPSTREAM_ERROR',
      message:
        'El servicio de IA no pudo procesar este video o formato directamente. Probá subiendo el archivo en formato MP4 o WebM (máximo 20 MB).',
    };
  }

  return {
    status: 500,
    code: 'UPSTREAM_ERROR',
    message:
      'Ocurrió un error al analizar el video con IA. Verificá tu conexión o intentá con un archivo más liviano.',
  };
}

function normalizeAnalysisPayload(rawJson: string, fallback: {
  analysisMode: 'uploaded-video' | 'youtube-url';
  sourceUrl: string;
  platform: string;
}) {
  const parsed = JSON.parse(rawJson || '{}') as {
    videoSummary?: string;
    audioOrTextNotes?: string;
    limitationsNote?: string;
    detectedCreator?: string;
    estimatedTotalDuration?: string;
    activities?: Array<Record<string, unknown>>;
  };

  const rawActivities = Array.isArray(parsed.activities) ? parsed.activities : [];
  const activities = rawActivities.map((act, index) => {
    const conf = String(act.confidence ?? 'media').toLowerCase();
    const confidence: 'alta' | 'media' | 'baja' =
      conf === 'alta' || conf === 'baja' ? conf : 'media';

    return {
      id: `seg-${Date.now()}-${index + 1}`,
      title: String(act.title ?? '').trim() || `Actividad detectada ${index + 1}`,
      shortDescription: String(act.shortDescription ?? '').trim(),
      objective: String(act.objective ?? '').trim(),
      secondaryObjectives: String(act.secondaryObjectives ?? '').trim(),
      description: String(act.description ?? '').trim(),
      organization: String(act.organization ?? '').trim(),
      stepByStep: String(act.stepByStep ?? '').trim(),
      participants: String(act.participants ?? '').trim(),
      space: String(act.space ?? '').trim(),
      materials: String(act.materials ?? '').trim(),
      cues: String(act.cues ?? '').trim(),
      duration: String(act.duration ?? '').trim(),
      series: String(act.series ?? '').trim(),
      repetitions: String(act.repetitions ?? '').trim(),
      workTime: String(act.workTime ?? '').trim(),
      restTime: String(act.restTime ?? '').trim(),
      intensity: String(act.intensity ?? '').trim(),
      variants: String(act.variants ?? '').trim(),
      progressions: String(act.progressions ?? '').trim(),
      adaptations: String(act.adaptations ?? '').trim(),
      observedFacts: String(act.observedFacts ?? '').trim(),
      aiInterpretations: String(act.aiInterpretations ?? '').trim(),
      detectedCreator: String(act.detectedCreator ?? parsed.detectedCreator ?? '').trim(),
      startTime: String(act.startTime ?? '').trim(),
      endTime: String(act.endTime ?? '').trim(),
      confidence,
      suggestedCategories: Array.isArray(act.suggestedCategories)
        ? act.suggestedCategories.map((c) => String(c).trim()).filter(Boolean).slice(0, 4)
        : [],
      selected: rawActivities.length === 1,
      userEdited: false,
    };
  });

  return {
    analysisMode: fallback.analysisMode,
    sourceUrl: fallback.sourceUrl,
    platform: fallback.platform,
    videoSummary: String(parsed.videoSummary ?? '').trim(),
    audioOrTextNotes: String(parsed.audioOrTextNotes ?? '').trim(),
    limitationsNote: String(parsed.limitationsNote ?? '').trim(),
    detectedCreator: String(parsed.detectedCreator ?? '').trim(),
    estimatedTotalDuration: String(parsed.estimatedTotalDuration ?? '').trim(),
    activities,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'entrenador-360' });
  });

  app.post(
    '/api/library/analyze-video',
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('video')(req, res, (err: unknown) => {
        if (!err) {
          next();
          return;
        }
        const multerErr = err as { code?: string; message?: string };
        if (multerErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            code: 'VIDEO_TOO_LARGE',
            error:
              'El archivo supera el límite de 20 MB para análisis directo con IA. Recortá el clip o comprimilo antes de subirlo.',
          });
          return;
        }
        if (multerErr.message === 'UNSUPPORTED_FORMAT') {
          res.status(415).json({
            code: 'UNSUPPORTED_FORMAT',
            error: 'Formato de video no compatible. Usá MP4, WebM, MOV o M4V.',
          });
          return;
        }
        res.status(400).json({
          code: 'UPSTREAM_ERROR',
          error: 'No se pudo recibir el archivo de video.',
        });
      });
    },
    async (req: Request, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          code: 'MISSING_API_KEY',
          error:
            'El servicio de análisis con Gemini no está configurado en el entorno del servidor. Verificá GEMINI_API_KEY en Settings > Secrets.',
        });
        return;
      }

      if (!req.file) {
        res.status(400).json({
          code: 'UPSTREAM_ERROR',
          error: 'Adjuntá un archivo de video para iniciar el análisis.',
        });
        return;
      }

      const detailMode = req.body?.detailMode === 'detailed' ? 'detailed' : 'standard';
      const focusStart = String(req.body?.focusStart ?? '').trim().slice(0, 16);
      const focusEnd = String(req.body?.focusEnd ?? '').trim().slice(0, 16);
      const focusNote = String(req.body?.focusNote ?? '').trim().slice(0, 400);
      const rawSourceUrl = String(req.body?.sourceUrl ?? '').trim();
      const parsedUrl = rawSourceUrl ? classifyUrl(rawSourceUrl) : null;

      try {
        const base64Video = req.file.buffer.toString('base64');
        const userPrompt = focusStart || focusEnd
          ? `Analizá este video de entrenamiento de fútbol enfocándote en el segmento ${focusStart || '00:00'} a ${focusEnd || 'fin del video'}. Devolvé la información estructurada según el esquema.`
          : 'Analizá este video de entrenamiento de fútbol. Detectá cada actividad o ejercicio independiente con sus marcas de tiempo y devolvé la información estructurada según el esquema.';

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: buildSystemInstruction({
            detailMode,
            focusStart,
            focusEnd,
            focusNote,
          }),
          input: [
            {
              type: 'video',
              mime_type: req.file.mimetype,
              data: base64Video,
            },
            {
              type: 'text',
              text: userPrompt,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: VIDEO_ANALYSIS_SCHEMA,
          },
          store: false,
        });

        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          res.status(422).json({
            code: 'EMPTY_ANALYSIS',
            error:
              'La IA no devolvió actividades estructuradas para este video. Probá indicando el fragmento exacto o verificá que el video sea visible.',
          });
          return;
        }

        const result = normalizeAnalysisPayload(rawText, {
          analysisMode: 'uploaded-video',
          sourceUrl: parsedUrl?.normalizedUrl ?? '',
          platform: parsedUrl?.platform ?? 'Archivo local',
        });

        res.json(result);
      } catch (error) {
        const mapped = mapGeminiError(error);
        res.status(mapped.status).json({
          code: mapped.code,
          error: mapped.message,
        });
      }
    }
  );

  app.post('/api/library/analyze-url', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url ?? '').trim();
    const parsed = classifyUrl(rawUrl);

    if (!parsed) {
      res.status(400).json({
        code: 'URL_INVALID',
        error: 'Ingresá una dirección web válida (http:// o https://).',
      });
      return;
    }

    // Plataformas que bloquean acceso directo o requieren autenticación:
    // No se descarga ni se raspa contenido protegido ni se inventa un análisis.
    if (parsed.platform !== 'YouTube' || !parsed.youtubeId) {
      res.status(422).json({
        code: 'PLATFORM_ACCESS_RESTRICTED',
        platform: parsed.platform,
        sourceUrl: parsed.normalizedUrl,
        canUploadFileInstead: true,
        error: `${parsed.platform} no permite analizar directamente el archivo audiovisual desde el enlace o requiere autenticación. No se realizó ningún análisis ficticio. Conservamos el enlace original y podés subir el archivo de video si tenés derecho a utilizarlo, o completar la ficha manualmente.`,
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        platform: parsed.platform,
        sourceUrl: parsed.normalizedUrl,
        canUploadFileInstead: true,
        error:
          'El servicio de análisis con Gemini no está configurado en el entorno del servidor. Verificá GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    const detailMode = req.body?.detailMode === 'detailed' ? 'detailed' : 'standard';
    const focusStart = String(req.body?.focusStart ?? '').trim().slice(0, 16);
    const focusEnd = String(req.body?.focusEnd ?? '').trim().slice(0, 16);
    const focusNote = String(req.body?.focusNote ?? '').trim().slice(0, 400);

    try {
      const userPrompt = focusStart || focusEnd
        ? `Analizá este video de YouTube de entrenamiento de fútbol enfocándote en el segmento ${focusStart || '00:00'} a ${focusEnd || 'fin del video'}. No inventes datos que no sean visibles o audibles.`
        : 'Analizá este video de YouTube de entrenamiento de fútbol. Dividilo en actividades independientes con sus marcas de tiempo si hay más de una. No inventes datos que no sean visibles o audibles.';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: buildSystemInstruction({
          detailMode,
          focusStart,
          focusEnd,
          focusNote,
        }),
        input: [
          {
            type: 'video',
            uri: parsed.normalizedUrl,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VIDEO_ANALYSIS_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(422).json({
          code: 'EMPTY_ANALYSIS',
          platform: parsed.platform,
          sourceUrl: parsed.normalizedUrl,
          canUploadFileInstead: true,
          error:
            'No se pudo obtener un análisis estructurado desde este enlace de YouTube. Podés intentar subiendo el archivo de video si tenés autorización o completar la ficha manualmente.',
        });
        return;
      }

      const result = normalizeAnalysisPayload(rawText, {
        analysisMode: 'youtube-url',
        sourceUrl: parsed.normalizedUrl,
        platform: 'YouTube',
      });

      res.json(result);
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        platform: parsed.platform,
        sourceUrl: parsed.normalizedUrl,
        canUploadFileInstead: true,
        error:
          mapped.code === 'UPSTREAM_ERROR'
            ? 'No fue posible acceder directamente al video de YouTube para analizarlo (puede ser privado, tener restricciones o no ser compatible con lectura directa por enlace). Podés subir el archivo de video si tenés derecho a usarlo.'
            : mapped.message,
      });
    }
  });

  const allowedCorsOrigins = new Set<string>();
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      allowedCorsOrigins.add(new URL(configuredAppUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && (allowedCorsOrigins.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post(
    '/api/bibliography/extract-text',
    (req: Request, res: Response, next: NextFunction) => {
      docUpload.single('file')(req, res, (err: unknown) => {
        if (!err) {
          next();
          return;
        }
        const multerErr = err as { code?: string; message?: string };
        if (multerErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            code: 'DOC_TOO_LARGE',
            service: '/api/bibliography/extract-text',
            error: 'El documento supera el límite de 25 MB para extracción automática.',
          });
          return;
        }
        if (multerErr.message === 'UNSUPPORTED_DOC_FORMAT') {
          res.status(415).json({
            code: 'UNSUPPORTED_DOC_FORMAT',
            service: '/api/bibliography/extract-text',
            error: 'Formato no compatible. Usá PDF, DOCX, TXT, Markdown (.md) o CSV.',
          });
          return;
        }
        res.status(400).json({
          code: 'UPLOAD_ERROR',
          service: '/api/bibliography/extract-text',
          error: multerErr.message
            ? `No se pudo recibir el archivo: ${multerErr.message}`
            : 'No se pudo recibir el archivo.',
        });
      });
    },
    async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({
          code: 'MISSING_FILE',
          service: '/api/bibliography/extract-text',
          error: 'Adjuntá un documento para extraer su texto.',
        });
        return;
      }

      const fileName = decodeUploadFilename(req.file.originalname || 'documento');
      const rawExt = path.extname(fileName);
      const ext = rawExt.toLowerCase();
      const buffer = req.file.buffer;

      if (!buffer || buffer.length === 0) {
        res.status(400).json({
          code: 'EMPTY_FILE',
          service: '/api/bibliography/extract-text',
          error: 'El archivo seleccionado está vacío (0 bytes).',
        });
        return;
      }

      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const suggestedTitle = path
        .basename(fileName, rawExt)
        .replace(/[_-]+/g, ' ')
        .trim();

      let warning = '';
      let hasRealPagination = false;
      let pages: Array<{ page: number; text: string }> = [];
      let plainText = '';
      let detectedMime = req.file.mimetype || 'application/octet-stream';

      try {
        if (ext === '.pdf' || detectedMime === 'application/pdf') {
          detectedMime = 'application/pdf';
          const result = await extractText(new Uint8Array(buffer), { mergePages: false });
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
          detectedMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ) {
          detectedMime =
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
          const extracted = await mammoth.extractRawText({ buffer });
          plainText = String(extracted.value ?? '').trim();
          pages = splitExtractedTextIntoChunks(plainText);
          hasRealPagination = false;
          if (!plainText) {
            warning =
              'No se detectó texto dentro del archivo DOCX. El archivo original se conservará igualmente.';
          }
        } else {
          if (ext === '.md' || ext === '.markdown') {
            detectedMime = 'text/markdown';
          } else if (ext === '.csv') {
            detectedMime = 'text/csv';
          } else {
            detectedMime = 'text/plain';
          }
          plainText = buffer.toString('utf8').trim();
          pages = splitExtractedTextIntoChunks(plainText);
          hasRealPagination = false;
          if (!plainText) {
            warning = 'El archivo de texto está vacío.';
          }
        }

        res.json({
          fileName,
          mimeType: detectedMime,
          sizeBytes: req.file.size,
          sha256,
          hasRealPagination,
          pageCount: pages.length,
          pages,
          plainText,
          suggestedTitle,
          extractionSource: 'server',
          warning: warning || undefined,
        });
      } catch (err) {
        const errMessage = err instanceof Error ? err.message : String(err ?? '');
        const errName = err instanceof Error ? err.name : '';
        const lowerMsg = `${errName} ${errMessage}`.toLowerCase();
        console.error('[extract-text]', fileName, errName, errMessage);

        const isPassword =
          lowerMsg.includes('password') || lowerMsg.includes('encrypted');
        const isInvalidPdf =
          lowerMsg.includes('invalid pdf') ||
          lowerMsg.includes('no pdf header') ||
          lowerMsg.includes('malformed');

        res.status(422).json({
          code: isPassword
            ? 'PDF_PASSWORD_PROTECTED'
            : isInvalidPdf
              ? 'PDF_INVALID_STRUCTURE'
              : 'PARSE_FAILED',
          service: '/api/bibliography/extract-text',
          error: isPassword
            ? 'Este PDF está protegido con contraseña. Quitá la protección antes de importarlo para poder extraer su texto.'
            : isInvalidPdf
              ? 'El archivo no tiene una estructura PDF válida o está dañado.'
              : 'No se pudo leer el contenido de este archivo. Verificá que no esté protegido con contraseña ni dañado.',
          detail: errMessage ? errMessage.slice(0, 240) : undefined,
        });
      }
    }
  );

  app.post('/api/bibliography/query', async (req: Request, res: Response) => {
    const reqStart = Date.now();
    const question = String(req.body?.question ?? '').trim().slice(0, 600);
    if (!question) {
      res.status(400).json({
        code: 'INVALID_QUESTION',
        service: '/api/bibliography/query',
        error: 'Escribí una pregunta para consultar tu bibliografía.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        service: '/api/bibliography/query',
        error:
          'El servicio de consulta inteligente con Gemini no está configurado en el entorno del servidor. Verificá GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    interface BibliographyMetaItem {
      id: string;
      title: string;
      author: string;
      year: string;
      group: 'original' | 'elaborado';
      subtype: string;
      notebookLmOrigin: string;
    }

    interface CompactBibliographyExcerpt {
      documentId: string;
      page: number | null;
      text: string;
    }

    const rawMeta: Array<Record<string, unknown>> = Array.isArray(req.body?.documentsMeta)
      ? req.body.documentsMeta
      : [];
    const validMeta: BibliographyMetaItem[] = rawMeta
      .slice(0, 100)
      .map((item) => ({
        id: String(item?.id ?? '').trim(),
        title: String(item?.title ?? '').trim().slice(0, 200),
        author: String(item?.author ?? '').trim().slice(0, 150),
        year: String(item?.year ?? '').trim().slice(0, 20),
        group: (item?.group === 'elaborado' ? 'elaborado' : 'original') as
          | 'original'
          | 'elaborado',
        subtype: String(item?.subtype ?? '').trim().slice(0, 60),
        notebookLmOrigin: String(item?.notebookLmOrigin ?? '').trim().slice(0, 150),
      }))
      .filter((m) => m.id.length > 0 && m.title.length > 0);

    if (validMeta.length === 0) {
      res.status(400).json({
        code: 'NO_DOCUMENTS',
        service: '/api/bibliography/query',
        error: 'Seleccioná al menos un documento de tu biblioteca antes de consultar.',
      });
      return;
    }

    const metaMap = new Map<string, BibliographyMetaItem>(validMeta.map((m) => [m.id, m]));

    const rawMode = req.body?.mode === 'comparison' ? 'comparison' : 'standard';
    const isComparison = rawMode === 'comparison';
    const focusDimensions: string[] = Array.isArray(req.body?.focusDimensions)
      ? req.body.focusDimensions
          .slice(0, 12)
          .map((d: unknown) => String(d ?? '').trim().slice(0, 100))
          .filter(Boolean)
      : [];

    const rawExcerpts: Array<Record<string, unknown>> = Array.isArray(req.body?.excerpts)
      ? req.body.excerpts
      : [];
    const safeExcerpts: CompactBibliographyExcerpt[] = [];
    let totalExcerptChars = 0;
    const MAX_SERVER_EXCERPTS = isComparison ? 48 : 16;
    const MAX_SERVER_TOTAL_CHARS = isComparison ? 80_000 : 18_000;
    const MAX_SINGLE_EXCERPT_CHARS = isComparison ? 2_600 : 1_500;

    for (const item of rawExcerpts.slice(0, isComparison ? 60 : 30)) {
      if (safeExcerpts.length >= MAX_SERVER_EXCERPTS || totalExcerptChars >= MAX_SERVER_TOTAL_CHARS) {
        break;
      }
      const documentId = String(item?.documentId ?? '').trim();
      const meta = metaMap.get(documentId);
      if (!meta) continue;
      const rawPage = item?.page;
      const page =
        typeof rawPage === 'number' && Number.isInteger(rawPage) && rawPage > 0
          ? rawPage
          : null;
      const text = String(item?.text ?? '').trim().slice(0, MAX_SINGLE_EXCERPT_CHARS);
      if (!text) continue;
      if (totalExcerptChars + text.length > MAX_SERVER_TOTAL_CHARS && safeExcerpts.length > 0) {
        continue;
      }
      totalExcerptChars += text.length;
      safeExcerpts.push({
        documentId: meta.id,
        page,
        text,
      });
    }

    const parseAndValidateMs = Date.now() - reqStart;

    if (safeExcerpts.length === 0) {
      res.status(422).json({
        code: 'NO_EXCERPTS',
        service: '/api/bibliography/query',
        error:
          'Los documentos seleccionados no tienen texto extraído ni notas disponibles para fundamentar una respuesta.',
      });
      return;
    }

    const ctxStart = Date.now();
    // Solo enviamos en documentsMeta los documentos referenciados por al menos un fragmento
    const consultedIds = Array.from(new Set(safeExcerpts.map((e) => e.documentId)));
    const activeMeta = validMeta.filter((m) => consultedIds.includes(m.id));

    interface IncomingCoverageItem {
      id: string;
      title: string;
      author: string;
      group: 'original' | 'elaborado';
      pageCount: number;
      indexedPages: number;
      sentPages: number;
      coverageRatio: number;
      isLikelyScannedNoOcr: boolean;
      extractionWarning?: string;
      detectedSections: string[];
      axesFoundCount?: number;
      axesMissing?: string[];
    }

    const rawCoverage: Array<Record<string, unknown>> = Array.isArray(req.body?.documentCoverage)
      ? req.body.documentCoverage
      : [];
    const safeCoverage: IncomingCoverageItem[] = rawCoverage
      .map((c) => {
        const id = String(c?.id ?? '').trim();
        const meta = metaMap.get(id);
        if (!meta) return null;
        return {
          id: meta.id,
          title: meta.title,
          author: meta.author,
          group: meta.group,
          pageCount: Math.max(0, Math.floor(Number(c?.pageCount ?? 0) || 0)),
          indexedPages: Math.max(0, Math.floor(Number(c?.indexedPages ?? 0) || 0)),
          sentPages: Math.max(0, Math.floor(Number(c?.sentPages ?? 0) || 0)),
          coverageRatio: Math.max(0, Math.min(1, Number(c?.coverageRatio ?? 0) || 0)),
          isLikelyScannedNoOcr: Boolean(c?.isLikelyScannedNoOcr),
          extractionWarning: c?.extractionWarning
            ? String(c.extractionWarning).slice(0, 300)
            : undefined,
          detectedSections: Array.isArray(c?.detectedSections)
            ? c.detectedSections.slice(0, 16).map((s) => String(s).slice(0, 100))
            : [],
          axesFoundCount:
            typeof c?.axesFoundCount === 'number' ? Math.max(0, Math.floor(c.axesFoundCount)) : undefined,
          axesMissing: Array.isArray(c?.axesMissing)
            ? c.axesMissing.slice(0, 10).map((s) => String(s).slice(0, 80))
            : undefined,
        } satisfies IncomingCoverageItem;
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);

    const safeAxisCoverage: Record<string, Record<string, number[]>> = {};
    if (isComparison && req.body?.axisCoverage && typeof req.body.axisCoverage === 'object') {
      const rawAxis = req.body.axisCoverage as Record<string, unknown>;
      for (const id of consultedIds) {
        const entry = rawAxis[id];
        if (!entry || typeof entry !== 'object') continue;
        const perAxis: Record<string, number[]> = {};
        for (const [axisKey, pages] of Object.entries(entry as Record<string, unknown>)) {
          if (!Array.isArray(pages)) continue;
          perAxis[axisKey.slice(0, 40)] = pages
            .filter((p): p is number => typeof p === 'number' && Number.isInteger(p) && p > 0)
            .slice(0, 12);
        }
        safeAxisCoverage[id] = perAxis;
      }
    }

    const systemInstruction = isComparison
      ? [
          'Sos un especialista en metodología del entrenamiento y análisis bibliográfico de EL CUADERNO DEL PROFE para un profesor de Educación Física y entrenador de fútbol.',
          'Respondé siempre en español técnico, claro, riguroso y verificable.',
          'REGLA ESTRICTA DE HONESTIDAD ACADÉMICA: trabajá EXCLUSIVAMENTE con los fragmentos incluidos en "excerpts", los metadatos de "documentsMeta", y la cobertura indexada de "documentCoverage" / "axisCoverage". NO completes apartados con teoría externa ni inventes citas, páginas, autores ni coincidencias.',
          'Cuando haya información disponible en los fragmentos, compará estas 10 dimensiones metodológicas del entrenamiento deportivo: (1) Fundamentos y principios del entrenamiento, (2) Objetivos y contenidos, (3) Métodos de entrenamiento, (4) Organización de las cargas, (5) Volumen, intensidad y densidad, (6) Frecuencia y recuperación, (7) Periodización y planificación, (8) Adaptación a las edades y niveles, (9) Evaluación y control, (10) Aplicación práctica al fútbol.',
          'ESTRUCTURA OBLIGATORIA:',
          'A. "coincidences": coincidencias documentadas únicamente cuando al menos dos documentos contienen evidencia explícita del mismo concepto/criterio.',
          'B. "differences": diferencias metodológicas reales mostrando la postura separada de cada documento/autor con su cita verificable.',
          'C. "uniqueAspects": aspectos que aborda solamente uno de los autores/documentos según la evidencia recuperada.',
          'D. "practicalApplications": propuestas prácticas concretas para el entrenamiento de fútbol elaboradas por la IA, SIEMPRE basadas en los hallazgos anteriores e indicando en "groundedIn" los fragmentos exactos que las inspiran.',
          'E. "uncomparableAspects": dimensiones que no pueden compararse completamente. Usá exactamente "sin-ocr" si el documento parece escaneado/sin OCR, "fragmento-parcial" si documentCoverage muestra cobertura parcial o páginas sin enviar, "falta-en-uno" si solo uno lo trata y no aparece en el otro, o "falta-en-ambos" si no hay evidencia en ningún documento.',
          'CONTROL DE CALIDAD: (1) NUNCA atribuyas a un autor un concepto de otro autor ni confundas un documento "elaborado" (apunte personal / NotebookLM) con una fuente "original". (2) En cada referencia, marcá "evidenceType": "cita-textual" solo cuando excerpt copia texto literal del fragmento, y "parafrasis" cuando reformulás la idea. (3) En "page", copiá el entero exacto del fragmento; si viene null, devolvé null. (4) NO confundas la ausencia de un fragmento recuperado con la ausencia de ese concepto en el libro completo: consultá "documentCoverage" y "axisCoverage" para advertirlo con honestidad en "uncomparableAspects" y "insufficientEvidenceWarning".',
        ].join(' ')
      : [
          'Sos un asistente metodológico y bibliográfico de EL CUADERNO DEL PROFE para un profesor de Educación Física y entrenador de fútbol.',
          'Respondé siempre en español claro, preciso, completo y verificable.',
          'Regla estricta de honestidad académica: respondé ÚNICAMENTE a partir de los fragmentos incluidos en "excerpts", usando "documentsMeta" para obtener título, autor, año y grupo (original o elaborado). NO inventes citas, páginas, autores, datos, ni referencias externas.',
          'Separá estrictamente: (1) "originalSourceFindings" únicamente con documentos cuyo group sea "original"; (2) "elaboratedNotesFindings" únicamente con documentos cuyo group sea "elaborado" (apuntes personales, NotebookLM, guías, síntesis). NUNCA atribuyas una idea de un apunte elaborado o de NotebookLM a un autor externo salvo que esté respaldada también por un fragmento de "original".',
          'En "page", copiá el número de página real solo si el fragmento correspondiente lo trae como entero; si viene null, devolvé null (nunca inventes números de página).',
          'En "aiSynthesis" integrá, compará o destacá relaciones entre los hallazgos aclarando explícitamente qué es síntesis propia de la IA.',
          'Si los fragmentos no alcanzan para responder total o parcialmente la pregunta, reconocelo explícitamente en "insufficientEvidenceWarning" e indicá qué información falta.',
        ].join(' ');

    const promptInput = JSON.stringify(
      isComparison
        ? {
            mode: 'comparison',
            question,
            focusDimensions: focusDimensions.length > 0 ? focusDimensions : undefined,
            documentsMeta: activeMeta,
            documentCoverage: safeCoverage.length > 0 ? safeCoverage : undefined,
            axisCoverage: Object.keys(safeAxisCoverage).length > 0 ? safeAxisCoverage : undefined,
            excerpts: safeExcerpts,
          }
        : {
            question,
            documentsMeta: activeMeta,
            excerpts: safeExcerpts,
          }
    );
    const contextBuildMs = Date.now() - ctxStart;

    const callModelWithTimeout = async (
      model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen',
      timeoutMs: number
    ) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          ai.interactions.create({
            model,
            system_instruction: systemInstruction,
            input: promptInput,
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: isComparison ? BIBLIOGRAPHY_COMPARISON_SCHEMA : BIBLIOGRAPHY_QUERY_SCHEMA,
            },
            store: false,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              const timeoutErr = new Error(`GEMINI_TIMEOUT_${timeoutMs}MS`);
              timeoutErr.name = 'TimeoutError';
              reject(timeoutErr);
            }, timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const geminiStart = Date.now();
    let modelUsed: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen' = 'gemini-3.5-flash-lite';
    let fallbackUsed = false;

    try {
      let interaction;
      try {
        interaction = await callModelWithTimeout(
          'gemini-3.5-flash-lite',
          isComparison ? 45_000 : 28_000
        );
      } catch (primaryErr) {
        const mappedPrimary = mapGeminiError(primaryErr);
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr ?? '');
        const isNonRetryable =
          mappedPrimary.code === 'MISSING_API_KEY' || mappedPrimary.code === 'QUOTA_EXCEEDED';
        if (isNonRetryable) {
          throw primaryErr;
        }
        console.warn(
          `[bibliography/query] Primary model failed (${primaryMsg.slice(0, 120)}), trying fallback gemini-4-hydrogen`
        );
        fallbackUsed = true;
        modelUsed = 'gemini-4-hydrogen';
        interaction = await callModelWithTimeout(
          'gemini-4-hydrogen',
          isComparison ? 40_000 : 25_000
        );
      }

      const geminiCallMs = Date.now() - geminiStart;
      const postStart = Date.now();

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(422).json({
          code: 'EMPTY_RESPONSE',
          service: '/api/bibliography/query',
          error: 'La IA no devolvió una respuesta estructurada para esta consulta.',
        });
        return;
      }

      const allowedPagesByDoc = new Map<string, Set<number>>();
      for (const ex of safeExcerpts) {
        if (ex.page !== null) {
          if (!allowedPagesByDoc.has(ex.documentId)) {
            allowedPagesByDoc.set(ex.documentId, new Set());
          }
          allowedPagesByDoc.get(ex.documentId)!.add(ex.page);
        }
      }

      const sanitizePage = (documentId: string, rawPage: unknown): number | null => {
        const validPages = allowedPagesByDoc.get(documentId);
        return typeof rawPage === 'number' && Number.isInteger(rawPage) && validPages?.has(rawPage)
          ? rawPage
          : null;
      };

      const sanitizeEvidenceType = (val: unknown): 'cita-textual' | 'parafrasis' =>
        val === 'cita-textual' ? 'cita-textual' : 'parafrasis';

      const sanitizeRef = (item: unknown) => {
        const rec = item as Record<string, unknown>;
        const documentId = String(rec?.documentId ?? '').trim();
        const meta = metaMap.get(documentId);
        if (!meta) return null;
        return {
          documentId: meta.id,
          title: meta.title,
          author:
            meta.author || (meta.group === 'elaborado' ? 'Apunte personal / NotebookLM' : ''),
          group: meta.group,
          page: sanitizePage(documentId, rec?.page),
          evidenceType: sanitizeEvidenceType(rec?.evidenceType),
          excerpt: String(rec?.excerpt ?? '').trim().slice(0, 500),
        };
      };

      const parsedResponse = JSON.parse(rawText) as Record<string, unknown>;

      if (isComparison) {
        const coincidences = (Array.isArray(parsedResponse.coincidences) ? parsedResponse.coincidences : [])
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const refs = (Array.isArray(rec?.references) ? rec.references : [])
              .map(sanitizeRef)
              .filter((r): r is NonNullable<typeof r> => r !== null);
            const topic = String(rec?.topic ?? '').trim().slice(0, 180);
            const statement = String(rec?.statement ?? '').trim().slice(0, 900);
            if (!topic || !statement || refs.length === 0) return null;
            return { topic, statement, references: refs };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const differences = (Array.isArray(parsedResponse.differences) ? parsedResponse.differences : [])
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const positions = (Array.isArray(rec?.positions) ? rec.positions : [])
              .map((p) => {
                const pr = p as Record<string, unknown>;
                const documentId = String(pr?.documentId ?? '').trim();
                const meta = metaMap.get(documentId);
                if (!meta) return null;
                return {
                  documentId: meta.id,
                  title: meta.title,
                  author:
                    meta.author ||
                    (meta.group === 'elaborado' ? 'Apunte personal / NotebookLM' : ''),
                  group: meta.group,
                  page: sanitizePage(documentId, pr?.page),
                  evidenceType: sanitizeEvidenceType(pr?.evidenceType),
                  position: String(pr?.position ?? '').trim().slice(0, 600),
                  excerpt: String(pr?.excerpt ?? '').trim().slice(0, 450),
                };
              })
              .filter((p): p is NonNullable<typeof p> => p !== null);
            const dimension = String(rec?.dimension ?? '').trim().slice(0, 160);
            const summary = String(rec?.summary ?? '').trim().slice(0, 900);
            if (!dimension || !summary || positions.length === 0) return null;
            return { dimension, summary, positions };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const uniqueAspects = (Array.isArray(parsedResponse.uniqueAspects) ? parsedResponse.uniqueAspects : [])
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const documentId = String(rec?.documentId ?? '').trim();
            const meta = metaMap.get(documentId);
            if (!meta) return null;
            const topic = String(rec?.topic ?? '').trim().slice(0, 180);
            const description = String(rec?.description ?? '').trim().slice(0, 700);
            if (!topic || !description) return null;
            return {
              documentId: meta.id,
              title: meta.title,
              author:
                meta.author || (meta.group === 'elaborado' ? 'Apunte personal / NotebookLM' : ''),
              group: meta.group,
              page: sanitizePage(documentId, rec?.page),
              topic,
              description,
              evidenceType: sanitizeEvidenceType(rec?.evidenceType),
              excerpt: String(rec?.excerpt ?? '').trim().slice(0, 450),
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const practicalApplications = (
          Array.isArray(parsedResponse.practicalApplications)
            ? parsedResponse.practicalApplications
            : []
        )
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const title = String(rec?.title ?? '').trim().slice(0, 180);
            const application = String(rec?.application ?? '').trim().slice(0, 800);
            const groundedIn = (Array.isArray(rec?.groundedIn) ? rec.groundedIn : [])
              .map(sanitizeRef)
              .filter((r): r is NonNullable<typeof r> => r !== null);
            if (!title || !application) return null;
            return { title, application, groundedIn };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const validStatuses = new Set([
          'falta-en-ambos',
          'falta-en-uno',
          'fragmento-parcial',
          'sin-ocr',
        ]);
        const uncomparableAspects = (
          Array.isArray(parsedResponse.uncomparableAspects)
            ? parsedResponse.uncomparableAspects
            : []
        )
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const dimension = String(rec?.dimension ?? '').trim().slice(0, 160);
            const reason = String(rec?.reason ?? '').trim().slice(0, 600);
            const rawStatus = String(rec?.status ?? 'fragmento-parcial');
            const status = validStatuses.has(rawStatus)
              ? (rawStatus as 'falta-en-ambos' | 'falta-en-uno' | 'fragmento-parcial' | 'sin-ocr')
              : 'fragmento-parcial';
            if (!dimension || !reason) return null;
            return { dimension, reason, status };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        const analyzedDimensions = (
          Array.isArray(parsedResponse.analyzedDimensions) ? parsedResponse.analyzedDimensions : []
        )
          .map((d) => String(d ?? '').trim().slice(0, 100))
          .filter(Boolean);

        // Advertencias deterministas de cobertura / OCR
        const retrievalWarnings: string[] = [];
        for (const cov of safeCoverage) {
          if (cov.isLikelyScannedNoOcr) {
            retrievalWarnings.push(
              `«${cov.title}» podría estar escaneado sin OCR o incompleto (${cov.extractionWarning || 'muy poco texto extraído'}).`
            );
          } else if (cov.indexedPages > cov.sentPages && cov.indexedPages > 0) {
            const pct = Math.round((cov.sentPages / cov.indexedPages) * 100);
            retrievalWarnings.push(
              `En «${cov.title}» se analizaron ${cov.sentPages} de ${cov.indexedPages} páginas indexadas (${pct}%). Podés ampliar sobre los aspectos pendientes.`
            );
          }
        }

        const postProcessMs = Date.now() - postStart;
        const totalServerMs = Date.now() - reqStart;

        console.info(
          `[bibliography/query] OK mode=comparison model=${modelUsed} fallback=${fallbackUsed} docs=${consultedIds.length} excerpts=${safeExcerpts.length} promptChars=${promptInput.length} parse=${parseAndValidateMs}ms ctx=${contextBuildMs}ms gemini=${geminiCallMs}ms post=${postProcessMs}ms total=${totalServerMs}ms`
        );

        res.json({
          mode: 'comparison',
          answerSummary: String(parsedResponse.answerSummary ?? '').trim(),
          originalSourceFindings: [],
          elaboratedNotesFindings: [],
          aiSynthesis: String(parsedResponse.aiSynthesis ?? '').trim(),
          insufficientEvidenceWarning: String(
            parsedResponse.insufficientEvidenceWarning ?? ''
          ).trim(),
          consultedDocumentsCount: consultedIds.length,
          consultedDocumentIds: consultedIds,
          documentCoverage: safeCoverage.length > 0 ? safeCoverage : undefined,
          comparison: {
            coincidences,
            differences,
            uniqueAspects,
            practicalApplications,
            uncomparableAspects,
            analyzedDimensions,
            retrievalWarnings,
          },
          timings: {
            parseAndValidateMs,
            contextBuildMs,
            geminiCallMs,
            postProcessMs,
            totalServerMs,
            modelUsed,
            fallbackUsed,
            excerptsSent: safeExcerpts.length,
            promptChars: promptInput.length,
          },
        });
        return;
      }

      const sanitizeCitations = (
        list: unknown,
        expectedGroup: 'original' | 'elaborado'
      ) => {
        if (!Array.isArray(list)) return [];
        return list
          .map((item) => {
            const rec = item as Record<string, unknown>;
            const documentId = String(rec?.documentId ?? '').trim();
            const meta = metaMap.get(documentId);
            if (!meta || meta.group !== expectedGroup) return null;
            return {
              documentId: meta.id,
              title: meta.title,
              author:
                meta.author ||
                (meta.group === 'elaborado' ? 'Apunte personal / NotebookLM' : ''),
              group: meta.group,
              page: sanitizePage(documentId, rec?.page),
              excerpt: String(rec?.excerpt ?? '').trim().slice(0, 600),
              note: String(rec?.note ?? '').trim().slice(0, 400),
            };
          })
          .filter((c): c is NonNullable<typeof c> => c !== null);
      };

      const originalSourceFindings = sanitizeCitations(
        parsedResponse.originalSourceFindings,
        'original'
      );
      const elaboratedNotesFindings = sanitizeCitations(
        parsedResponse.elaboratedNotesFindings,
        'elaborado'
      );
      const postProcessMs = Date.now() - postStart;
      const totalServerMs = Date.now() - reqStart;

      console.info(
        `[bibliography/query] OK mode=standard model=${modelUsed} fallback=${fallbackUsed} docs=${consultedIds.length} excerpts=${safeExcerpts.length} promptChars=${promptInput.length} parse=${parseAndValidateMs}ms ctx=${contextBuildMs}ms gemini=${geminiCallMs}ms post=${postProcessMs}ms total=${totalServerMs}ms`
      );

      res.json({
        mode: 'standard',
        answerSummary: String(parsedResponse.answerSummary ?? '').trim(),
        originalSourceFindings,
        elaboratedNotesFindings,
        aiSynthesis: String(parsedResponse.aiSynthesis ?? '').trim(),
        insufficientEvidenceWarning: String(
          parsedResponse.insufficientEvidenceWarning ?? ''
        ).trim(),
        consultedDocumentsCount: consultedIds.length,
        consultedDocumentIds: consultedIds,
        timings: {
          parseAndValidateMs,
          contextBuildMs,
          geminiCallMs,
          postProcessMs,
          totalServerMs,
          modelUsed,
          fallbackUsed,
          excerptsSent: safeExcerpts.length,
          promptChars: promptInput.length,
        },
      });
    } catch (error) {
      const elapsed = Date.now() - reqStart;
      const errName = error instanceof Error ? error.name : '';
      const errMsg = error instanceof Error ? error.message : String(error ?? '');
      console.error(
        `[bibliography/query] FAIL model=${modelUsed} fallback=${fallbackUsed} elapsed=${elapsed}ms name=${errName} msg=${errMsg.slice(0, 200)}`
      );

      if (errName === 'TimeoutError' || errMsg.includes('GEMINI_TIMEOUT')) {
        res.status(504).json({
          code: 'GEMINI_TIMEOUT',
          service: '/api/bibliography/query',
          error:
            'El modelo de IA tardó demasiado en responder. Probá acotando la selección de documentos o reformulando la pregunta.',
          detail: `Tiempo transcurrido: ${elapsed} ms · Modelo: ${modelUsed}`,
        });
        return;
      }

      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        code: mapped.code,
        service: '/api/bibliography/query',
        error:
          mapped.code === 'UPSTREAM_ERROR'
            ? 'Ocurrió un error al consultar la bibliografía con Gemini. Intentá con una selección más acotada o verificá tu conexión.'
            : mapped.message,
        detail: errMsg ? errMsg.slice(0, 180) : undefined,
      });
    }
  });

  // Garantizar que ninguna ruta /api/* caiga en el HTML del SPA (Vite o dist/index.html)
  app.all('/api/bibliography/extract-text', (req: Request, res: Response) => {
    res.status(405).json({
      code: 'METHOD_NOT_ALLOWED',
      service: '/api/bibliography/extract-text',
      error: `Método HTTP no permitido (${req.method}). Este endpoint acepta únicamente solicitudes POST multipart/form-data.`,
    });
  });

  app.all('/api/bibliography/query', (req: Request, res: Response) => {
    res.status(405).json({
      code: 'METHOD_NOT_ALLOWED',
      service: '/api/bibliography/query',
      error: `Método HTTP no permitido (${req.method}). Este endpoint acepta únicamente solicitudes POST JSON.`,
    });
  });

  // ---------------------------------------------------------------------------
  // Incorporación e indexación inteligente de fuentes mediante URL (con protección de red)
  // ---------------------------------------------------------------------------
  const isBlockedIpAddress = (rawIp: string): boolean => {
    const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
    const version = net.isIP(ip);
    if (version === 4) {
      const parts = ip.split('.').map((p) => Number(p));
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
        return true;
      }
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
      if (a >= 224) return true; // multicast / reserved
      return false;
    }
    if (version === 6) {
      if (ip === '::' || ip === '::1') return true;
      if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA
      if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // link-local
      if (ip.startsWith('ff')) return true; // multicast
      if (ip.startsWith('::ffff:')) {
        return isBlockedIpAddress(ip.slice('::ffff:'.length));
      }
      return false;
    }
    return true;
  };

  const validateSafeExternalUrl = async (rawUrl: string): Promise<URL> => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      const err = new Error('INVALID_URL');
      err.name = 'InvalidUrlError';
      throw err;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      const err = new Error('INVALID_PROTOCOL');
      err.name = 'BlockedUrlError';
      throw err;
    }
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal'
    ) {
      const err = new Error('BLOCKED_HOST');
      err.name = 'BlockedUrlError';
      throw err;
    }
    if (net.isIP(hostname) !== 0) {
      if (isBlockedIpAddress(hostname)) {
        const err = new Error('BLOCKED_IP');
        err.name = 'BlockedUrlError';
        throw err;
      }
      return parsed;
    }
    const resolved = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!resolved || resolved.length === 0) {
      const err = new Error('DNS_NOT_FOUND');
      err.name = 'FetchHostError';
      throw err;
    }
    for (const entry of resolved) {
      if (isBlockedIpAddress(entry.address)) {
        const err = new Error('BLOCKED_RESOLVED_IP');
        err.name = 'BlockedUrlError';
        throw err;
      }
    }
    return parsed;
  };

  const extractDriveOrDocsId = (
    urlObj: URL
  ): { kind: 'google-docs' | 'google-drive'; fileId: string } | null => {
    const host = urlObj.hostname.toLowerCase();
    const pathname = urlObj.pathname;
    if (host === 'docs.google.com') {
      const docMatch = pathname.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
      if (docMatch?.[1]) {
        return { kind: 'google-docs', fileId: docMatch[1] };
      }
    }
    if (host === 'drive.google.com') {
      const fileMatch = pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
      if (fileMatch?.[1]) {
        return { kind: 'google-drive', fileId: fileMatch[1] };
      }
      const idParam = urlObj.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
        return { kind: 'google-drive', fileId: idParam };
      }
    }
    return null;
  };

  const readBoundedResponseBuffer = async (
    response: globalThis.Response,
    maxBytes: number
  ): Promise<Buffer> => {
    const lenHeader = Number(response.headers.get('content-length') ?? 0);
    if (lenHeader > maxBytes) {
      const err = new Error('TOO_LARGE');
      err.name = 'TooLargeError';
      throw err;
    }
    if (!response.body) {
      const ab = await response.arrayBuffer();
      if (ab.byteLength > maxBytes) {
        const err = new Error('TOO_LARGE');
        err.name = 'TooLargeError';
        throw err;
      }
      return Buffer.from(ab);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          const err = new Error('TOO_LARGE');
          err.name = 'TooLargeError';
          throw err;
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks);
  };

  const fetchSafeExternalResource = async (
    initialUrl: string,
    options?: { maxRedirects?: number; timeoutMs?: number }
  ): Promise<{ response: globalThis.Response; finalUrl: string; redirectedToGoogleLogin: boolean }> => {
    const maxRedirects = options?.maxRedirects ?? 5;
    const timeoutMs = options?.timeoutMs ?? 20_000;
    let currentUrl = initialUrl;

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const validated = await validateSafeExternalUrl(currentUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let resp: globalThis.Response;
      try {
        resp = await fetch(validated.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (compatible; Entrenador360/1.0; +https://entrenador360.app)',
            Accept:
              'application/pdf,text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.5',
            'Accept-Language': 'es-AR,es;q=0.9,en;q=0.7',
          },
        });
      } finally {
        clearTimeout(timer);
      }

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          return {
            response: resp,
            finalUrl: validated.toString(),
            redirectedToGoogleLogin: false,
          };
        }
        const nextUrl = new URL(location, validated.toString()).toString();
        if (/accounts\.google\.com/i.test(nextUrl)) {
          return {
            response: resp,
            finalUrl: nextUrl,
            redirectedToGoogleLogin: true,
          };
        }
        currentUrl = nextUrl;
        continue;
      }

      return {
        response: resp,
        finalUrl: validated.toString(),
        redirectedToGoogleLogin: /accounts\.google\.com/i.test(validated.toString()),
      };
    }

    const err = new Error('TOO_MANY_REDIRECTS');
    err.name = 'FetchRedirectError';
    throw err;
  };

  const decodeHtmlEntities = (text: string): string =>
    text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&aacute;/g, 'á')
      .replace(/&eacute;/g, 'é')
      .replace(/&iacute;/g, 'í')
      .replace(/&oacute;/g, 'ó')
      .replace(/&uacute;/g, 'ú')
      .replace(/&ntilde;/g, 'ñ')
      .replace(/&Aacute;/g, 'Á')
      .replace(/&Eacute;/g, 'É')
      .replace(/&Iacute;/g, 'Í')
      .replace(/&Oacute;/g, 'Ó')
      .replace(/&Uacute;/g, 'Ú')
      .replace(/&Ntilde;/g, 'Ñ')
      .replace(/&iquest;/g, '¿')
      .replace(/&iexcl;/g, '¡')
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return code >= 32 && code <= 1114111 ? String.fromCodePoint(code) : ' ';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = parseInt(hex, 16);
        return code >= 32 && code <= 1114111 ? String.fromCodePoint(code) : ' ';
      });

  const extractMainContentFromHtml = (
    rawHtml: string
  ): { title: string; author: string; text: string } => {
    const titleMatch =
      rawHtml.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const authorMatch =
      rawHtml.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
      rawHtml.match(/<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)["']/i);

    const title = titleMatch?.[1]
      ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 240)
      : '';
    const author = authorMatch?.[1]
      ? decodeHtmlEntities(authorMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 160)
      : '';

    // Eliminar bloques no relevantes (scripts, estilos, navegación, publicidad, pie de página)
    let cleaned = rawHtml
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|iframe|canvas|form|nav|header|footer|aside|button|select|option)[^>]*>[\s\S]*?<\/\1>/gi, '\n');

    // Priorizar contenido principal (<article> o <main>) si existe y es sustancioso
    const articleMatch = cleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
    const mainMatch = cleaned.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    const candidateBlock =
      articleMatch?.[1] && articleMatch[1].replace(/<[^>]+>/g, ' ').trim().length > 250
        ? articleMatch[1]
        : mainMatch?.[1] && mainMatch[1].replace(/<[^>]+>/g, ' ').trim().length > 250
          ? mainMatch[1]
          : cleaned;

    const text = decodeHtmlEntities(
      candidateBlock
        .replace(/<\/(p|h[1-6]|blockquote|section|article)>/gi, '\n\n')
        .replace(/<\/(div|li|tr)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
      .split(/\n{2,}/)
      .map((block) =>
        block
          .split('\n')
          .map((line) => line.replace(/[ \t]+/g, ' ').trim())
          .filter((line) => line.length >= 2)
          .join('\n')
      )
      .filter((block) => block.length >= 2)
      .join('\n\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return { title, author, text };
  };

  app.post('/api/bibliography/fetch-url', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url ?? '').trim();
    if (!rawUrl) {
      res.status(400).json({
        code: 'INVALID_URL',
        service: '/api/bibliography/fetch-url',
        error: 'Ingresá un enlace válido para extraer su contenido.',
      });
      return;
    }

    let initialParsed: URL;
    try {
      initialParsed = await validateSafeExternalUrl(rawUrl);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'BlockedUrlError') {
        res.status(400).json({
          code: 'BLOCKED_URL',
          service: '/api/bibliography/fetch-url',
          error:
            'Solo se permiten enlaces públicos http:// o https://. No se puede acceder a direcciones locales o internas.',
          suggestion: 'Verificá que la URL comience con https:// o subí el archivo PDF directamente.',
        });
        return;
      }
      if (name === 'FetchHostError') {
        res.status(422).json({
          code: 'FETCH_ERROR',
          service: '/api/bibliography/fetch-url',
          error: 'No se pudo resolver el dominio del enlace indicado.',
          suggestion: 'Revisá que la dirección esté bien escrita o cargá el archivo manualmente.',
        });
        return;
      }
      res.status(400).json({
        code: 'INVALID_URL',
        service: '/api/bibliography/fetch-url',
        error: 'El enlace ingresado no tiene un formato URL válido.',
        suggestion: 'Pegá el enlace completo empezando con https://.',
      });
      return;
    }

    const driveInfo = extractDriveOrDocsId(initialParsed);
    const sourceType: 'google-docs' | 'google-drive' | 'pdf' | 'web' = driveInfo
      ? driveInfo.kind
      : /\.pdf(\?|$)/i.test(initialParsed.pathname)
        ? 'pdf'
        : 'web';

    const targetFetchUrl = driveInfo
      ? driveInfo.kind === 'google-docs'
        ? `https://docs.google.com/document/d/${driveInfo.fileId}/export?format=txt`
        : `https://drive.google.com/uc?export=download&id=${driveInfo.fileId}`
      : initialParsed.toString();

    try {
      const { response, finalUrl, redirectedToGoogleLogin } = await fetchSafeExternalResource(
        targetFetchUrl,
        { maxRedirects: 5, timeoutMs: 20_000 }
      );

      if (redirectedToGoogleLogin || response.status === 401) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error: driveInfo
            ? 'Este enlace de Google requiere autenticación para acceder a su contenido.'
            : 'El sitio solicita iniciar sesión para acceder al contenido.',
          suggestion: driveInfo
            ? 'Conectá tu cuenta de Google Drive en EL CUADERNO DEL PROFE para leerlo con tu autorización o descargalo y subilo como PDF.'
            : 'Descargá el archivo o artículo en PDF y subilo manualmente para indexarlo en la biblioteca.',
        });
        return;
      }

      if (response.status === 403) {
        res.status(403).json({
          code: 'ACCESS_DENIED',
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error: 'El servidor de origen bloqueó el acceso automático (HTTP 403).',
          suggestion: driveInfo
            ? 'Verificá permisos o conectá Google Drive para importarlo directamente.'
            : 'Abrí el enlace en tu navegador, descargá el PDF o guardalo y subilo manualmente.',
        });
        return;
      }

      if (response.status === 404) {
        res.status(404).json({
          code: 'NOT_FOUND',
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error: 'El enlace devolvió "no encontrado" (HTTP 404).',
          suggestion: 'Verificá que la URL esté vigente o subí el documento manualmente.',
        });
        return;
      }

      if (!response.ok) {
        res.status(502).json({
          code: 'FETCH_ERROR',
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error: `No se pudo descargar el contenido desde el enlace (HTTP ${response.status}).`,
          suggestion: 'Podés reintentar más tarde o subir el archivo PDF manualmente.',
        });
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isPdfContent =
        contentType.includes('application/pdf') || /\.pdf(\?|$)/i.test(finalUrl);
      const maxBytes = isPdfContent || sourceType === 'google-drive' ? MAX_DOC_BYTES : 4 * 1024 * 1024;
      const buffer = await readBoundedResponseBuffer(response, maxBytes);

      if (buffer.length === 0) {
        res.status(422).json({
          code: 'EMPTY_CONTENT',
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error: 'El enlace respondió sin contenido.',
          suggestion: 'Subí el archivo original manualmente para poder indexarlo.',
        });
        return;
      }

      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const hasPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';

      // Caso 1: PDF real (por URL, Content-Type o firma binaria)
      if (isPdfContent || hasPdfMagic) {
        const result = await extractText(new Uint8Array(buffer), { mergePages: false });
        const rawPages = Array.isArray(result?.text)
          ? result.text
          : [String(result?.text ?? '')];
        const pages = rawPages
          .map((text, idx) => ({
            page: idx + 1,
            text: String(text ?? '').replace(/\s+\n/g, '\n').trim(),
          }))
          .filter((p) => p.text.length > 0);
        const plainText = pages.map((p) => p.text).join('\n\n');

        if (pages.length === 0) {
          res.status(422).json({
            code: 'MANUAL_REQUIRED',
            sourceType: 'pdf',
            driveFileId: driveInfo?.fileId,
            finalUrl,
            service: '/api/bibliography/fetch-url',
            error:
              'Se descargó el PDF, pero no contiene texto seleccionable (posible documento escaneado sin OCR).',
            suggestion:
              'Aplicá OCR al PDF o cargá manualmente tus apuntes/resumen sobre esta ficha.',
          });
          return;
        }

        const fileName =
          decodeURIComponent(path.basename(new URL(finalUrl).pathname || 'documento.pdf')) ||
          'documento.pdf';
        const suggestedTitle = fileName
          .replace(/\.pdf$/i, '')
          .replace(/[_-]+/g, ' ')
          .trim();

        res.json({
          sourceType: driveInfo ? driveInfo.kind : 'pdf',
          driveFileId: driveInfo?.fileId,
          finalUrl,
          fileName: fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: buffer.length,
          sha256,
          hasRealPagination: true,
          pageCount: pages.length,
          pages,
          plainText,
          suggestedTitle,
          suggestedAuthor: '',
        });
        return;
      }

      // Caso 2: Google Drive devolvió HTML (pantalla de confirmación/login/permiso)
      if (driveInfo && contentType.includes('text/html')) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          sourceType: driveInfo.kind,
          driveFileId: driveInfo.fileId,
          finalUrl,
          service: '/api/bibliography/fetch-url',
          error:
            'Google Drive no permitió la descarga pública directa (archivo privado, requiere confirmación o cuenta autenticada).',
          suggestion:
            'Conectá tu cuenta de Google Drive en EL CUADERNO DEL PROFE para leerlo con tus permisos autorizados o descargalo y subilo como PDF.',
        });
        return;
      }

      // Caso 3: Texto plano / Markdown / CSV (incluye export TXT de Google Docs públicos)
      if (
        contentType.includes('text/plain') ||
        contentType.includes('text/markdown') ||
        contentType.includes('text/csv')
      ) {
        const plainText = buffer.toString('utf8').trim();
        if (plainText.length < 20) {
          res.status(422).json({
            code: 'EMPTY_CONTENT',
            sourceType,
            driveFileId: driveInfo?.fileId,
            finalUrl,
            service: '/api/bibliography/fetch-url',
            error: 'El documento devolvió muy poco texto utilizable.',
            suggestion: 'Verificá el enlace o subí el documento manualmente.',
          });
          return;
        }
        const pages = splitExtractedTextIntoChunks(plainText);
        res.json({
          sourceType,
          driveFileId: driveInfo?.fileId,
          finalUrl,
          fileName: driveInfo?.kind === 'google-docs' ? 'documento-google-docs.txt' : 'documento.txt',
          mimeType: contentType.split(';')[0].trim() || 'text/plain',
          sizeBytes: buffer.length,
          sha256,
          hasRealPagination: false,
          pageCount: pages.length,
          pages,
          plainText,
          suggestedTitle: '',
          suggestedAuthor: '',
        });
        return;
      }

      // Caso 4: Página web / artículo HTML
      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        const rawHtml = buffer.toString('utf8');
        const extracted = extractMainContentFromHtml(rawHtml);

        if (extracted.text.length < 120) {
          res.status(422).json({
            code: 'MANUAL_REQUIRED',
            sourceType: 'web',
            finalUrl,
            service: '/api/bibliography/fetch-url',
            error:
              'La página no expone texto suficiente en su HTML estático (puede cargarse dinámicamente con JavaScript, requerir inicio de sesión o estar protegida).',
            suggestion:
              'Guardá el artículo como PDF desde tu navegador y subilo manualmente sobre esta misma ficha.',
          });
          return;
        }

        const pages = splitExtractedTextIntoChunks(extracted.text);
        res.json({
          sourceType: 'web',
          finalUrl,
          fileName: 'articulo-web.html',
          mimeType: 'text/html',
          sizeBytes: buffer.length,
          sha256,
          hasRealPagination: false,
          pageCount: pages.length,
          pages,
          plainText: extracted.text,
          suggestedTitle: extracted.title,
          suggestedAuthor: extracted.author,
        });
        return;
      }

      res.status(415).json({
        code: 'UNSUPPORTED_CONTENT',
        sourceType,
        finalUrl,
        service: '/api/bibliography/fetch-url',
        error: `El tipo de contenido recibido (${contentType || 'desconocido'}) no es compatible con extracción automática.`,
        suggestion: 'Descargá el archivo en formato PDF, DOCX o TXT y subilo manualmente.',
      });
    } catch (error) {
      const errName = error instanceof Error ? error.name : '';
      const errMsg = error instanceof Error ? error.message : String(error ?? '');
      console.error('[fetch-url]', rawUrl, errName, errMsg);

      if (errName === 'AbortError') {
        res.status(504).json({
          code: 'TIMEOUT',
          sourceType,
          driveFileId: driveInfo?.fileId,
          service: '/api/bibliography/fetch-url',
          error: 'El sitio externo tardó demasiado en responder (límite: 20 s).',
          suggestion: 'Reintentá en unos momentos o subí el PDF directamente.',
        });
        return;
      }
      if (errName === 'TooLargeError') {
        res.status(413).json({
          code: 'TOO_LARGE',
          sourceType,
          driveFileId: driveInfo?.fileId,
          service: '/api/bibliography/fetch-url',
          error: 'El archivo del enlace supera el límite máximo permitido.',
          suggestion: 'Descargalo y dividilo o cargalo desde tu computadora.',
        });
        return;
      }
      if (errName === 'BlockedUrlError') {
        res.status(400).json({
          code: 'BLOCKED_URL',
          sourceType,
          service: '/api/bibliography/fetch-url',
          error: 'El enlace redirigió a una dirección no permitida (red local o interna).',
          suggestion: 'Verificá la URL pública o subí el documento manualmente.',
        });
        return;
      }
      const lower = errMsg.toLowerCase();
      const isPassword = lower.includes('password') || lower.includes('encrypted');
      res.status(422).json({
        code: isPassword ? 'MANUAL_REQUIRED' : 'FETCH_ERROR',
        sourceType,
        driveFileId: driveInfo?.fileId,
        service: '/api/bibliography/fetch-url',
        error: isPassword
          ? 'El PDF está protegido con contraseña y no puede leerse automáticamente.'
          : 'No se pudo recuperar ni extraer el contenido del enlace.',
        suggestion:
          'Abrí el enlace en tu navegador, descargá el PDF desprotegido y subilo manualmente en esta misma ficha.',
      });
    }
  });

  app.all('/api/bibliography/fetch-url', (req: Request, res: Response) => {
    res.status(405).json({
      code: 'METHOD_NOT_ALLOWED',
      service: '/api/bibliography/fetch-url',
      error: `Método HTTP no permitido (${req.method}). Este endpoint acepta únicamente solicitudes POST JSON.`,
    });
  });

  // ── Acceso y procesamiento directo de documentos grandes desde Google Drive ──
  // Reutiliza el token OAuth en memoria del cliente (header Authorization: Bearer)
  // y procesa en streaming a disco + lotes paginados + OCR por página individual.
  app.post('/api/bibliography/drive/check-access', async (req: Request, res: Response) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({
        code: 'TOKEN_EXPIRED',
        service: '/api/bibliography/drive/check-access',
        error: 'Falta la autorización de Google Drive. Conectá o renová tu cuenta de Google.',
      });
      return;
    }
    try {
      const fileId = validateDriveFileId(req.body?.fileId);
      const access = await inspectDriveFileAccess(token, fileId);
      res.json({ access });
    } catch (err) {
      if (err instanceof DriveProcessorError) {
        res.status(err.status).json({
          code: err.code,
          service: '/api/bibliography/drive/check-access',
          error: err.message,
          suggestion: err.suggestion,
          detail: err.detail,
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err ?? '');
      console.error('[drive/check-access]', message);
      res.status(502).json({
        code: 'DRIVE_API_ERROR',
        service: '/api/bibliography/drive/check-access',
        error: 'No se pudieron verificar los permisos del archivo en Google Drive.',
        detail: message.slice(0, 200),
      });
    }
  });

  app.post('/api/bibliography/drive/prepare', async (req: Request, res: Response) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({
        code: 'TOKEN_EXPIRED',
        service: '/api/bibliography/drive/prepare',
        error: 'Falta la autorización de Google Drive. Conectá o renová tu cuenta de Google.',
      });
      return;
    }
    try {
      const fileId = validateDriveFileId(req.body?.fileId);
      const ownerHint = typeof req.body?.ownerId === 'string' ? req.body.ownerId : undefined;
      const forceRedownload = Boolean(req.body?.forceRedownload);
      const ownerScopeKey = buildOwnerScopeKey(ownerHint, token);
      const result = await prepareDriveDocumentJob({
        accessToken: token,
        fileId,
        ownerScopeKey,
        forceRedownload,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof DriveProcessorError) {
        res.status(err.status).json({
          code: err.code,
          service: '/api/bibliography/drive/prepare',
          error: err.message,
          suggestion: err.suggestion,
          detail: err.detail,
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err ?? '');
      console.error('[drive/prepare]', message);
      res.status(500).json({
        code: 'PREPARE_FAILED',
        service: '/api/bibliography/drive/prepare',
        error: 'No se pudo preparar el documento desde Google Drive.',
        detail: message.slice(0, 240),
      });
    }
  });

  app.post('/api/bibliography/drive/process-batch', async (req: Request, res: Response) => {
    try {
      const jobId = String(req.body?.jobId ?? '').trim();
      const startPage = Number(req.body?.startPage ?? 1);
      const batchSize = Number(req.body?.batchSize ?? 12);
      const enableOcr = Boolean(req.body?.enableOcr);
      const targetPages = Array.isArray(req.body?.targetPages)
        ? (req.body.targetPages as unknown[]).map((v) => Number(v))
        : undefined;

      const geminiClient = enableOcr ? getGeminiClient() : null;
      const result = await processDriveJobBatch({
        jobId,
        startPage,
        batchSize,
        enableOcr,
        targetPages,
        geminiClient,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof DriveProcessorError) {
        res.status(err.status).json({
          code: err.code,
          service: '/api/bibliography/drive/process-batch',
          error: err.message,
          suggestion: err.suggestion,
          detail: err.detail,
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err ?? '');
      console.error('[drive/process-batch]', message);
      res.status(500).json({
        code: 'BATCH_FAILED',
        service: '/api/bibliography/drive/process-batch',
        error: 'Ocurrió un error al procesar el lote de páginas del documento.',
        detail: message.slice(0, 240),
      });
    }
  });

  app.get('/api/bibliography/drive/job/:jobId', (req: Request, res: Response) => {
    try {
      const summary = getDriveJobSummary(req.params.jobId);
      if (!summary.exists) {
        res.status(404).json({
          exists: false,
          code: 'JOB_NOT_FOUND',
          error: 'No hay un trabajo temporal activo para reanudar.',
        });
        return;
      }
      res.json(summary);
    } catch (err) {
      if (err instanceof DriveProcessorError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(400).json({ code: 'INVALID_JOB_ID', error: 'Identificador de trabajo inválido.' });
    }
  });

  app.delete('/api/bibliography/drive/job/:jobId', (req: Request, res: Response) => {
    try {
      deleteDriveJob(req.params.jobId);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof DriveProcessorError) {
        res.status(err.status).json({ code: err.code, error: err.message });
        return;
      }
      res.status(400).json({ code: 'INVALID_JOB_ID', error: 'Identificador de trabajo inválido.' });
    }
  });

  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      code: 'API_NOT_FOUND',
      service: req.originalUrl,
      error: `No existe el endpoint ${req.method} ${req.originalUrl} en el servidor.`,
    });
  });

  // Capturar errores no controlados en rutas /api/* como JSON (nunca HTML por defecto de Express)
  app.use('/api', (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const message = err instanceof Error ? err.message : String(err ?? '');
    console.error('[api-error]', req.method, req.originalUrl, message);
    res.status(500).json({
      code: 'INTERNAL_API_ERROR',
      service: req.originalUrl,
      error: 'Error interno inesperado en el servidor al procesar la solicitud.',
      detail: message ? message.slice(0, 240) : undefined,
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EL CUADERNO DEL PROFE running on http://localhost:${PORT}`);
  });
}

createApp();
