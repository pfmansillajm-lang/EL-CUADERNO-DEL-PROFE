import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  KnowledgeAiQueryResponse,
  KnowledgeDocument,
  KnowledgeQueryHistoryDocRef,
  KnowledgeQueryHistoryEntry,
  KnowledgeQueryMode,
} from '../types/knowledge';
import { db, handleFirestoreError, OperationType } from './firebaseClient';

export const MAX_QUERY_HISTORY_ENTRIES = 20;
const MAX_RESPONSE_JSON_CHARS = 215_000;
const BATCH_OP_LIMIT = 400;

function safeHistoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `qh-${crypto.randomUUID()}`;
  }
  return `qh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return new Date().toISOString();
}

function buildAnswerPreview(response: KnowledgeAiQueryResponse): string {
  const base =
    response.answerSummary?.trim() ||
    response.aiSynthesis?.trim() ||
    response.insufficientEvidenceWarning?.trim() ||
    '';
  const collapsed = base.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 280) return collapsed;
  return `${collapsed.slice(0, 277).trim()}…`;
}

function buildCompactDocRefs(docs: KnowledgeDocument[]): KnowledgeQueryHistoryDocRef[] {
  return docs.slice(0, 60).map((d) => {
    const ref: KnowledgeQueryHistoryDocRef = {
      id: String(d.id).slice(0, 128),
      title: String(d.title || 'Sin título').slice(0, 240),
      author: String(d.author ?? '').slice(0, 180),
      year: String(d.year ?? '').slice(0, 20),
      group: d.group === 'elaborado' ? 'elaborado' : 'original',
      subtype: d.subtype,
    };
    if (d.driveFileId) ref.driveFileId = String(d.driveFileId).slice(0, 200);
    if (d.driveWebViewLink) ref.driveWebViewLink = String(d.driveWebViewLink).slice(0, 1200);
    return ref;
  });
}

function serializeBoundedResponse(response: KnowledgeAiQueryResponse): string {
  const full = JSON.stringify(response);
  if (full.length <= MAX_RESPONSE_JSON_CHARS) {
    return full;
  }
  // Si una comparación muy extensa superara el límite seguro de Firestore,
  // compactamos únicamente campos secundarios (extractos/cobertura larga) sin perder citas ni páginas.
  const trimmed: KnowledgeAiQueryResponse = {
    ...response,
    originalSourceFindings: (response.originalSourceFindings ?? []).map((c) => ({
      ...c,
      excerpt: c.excerpt.slice(0, 260),
    })),
    elaboratedNotesFindings: (response.elaboratedNotesFindings ?? []).map((c) => ({
      ...c,
      excerpt: c.excerpt.slice(0, 260),
    })),
    documentCoverage: (response.documentCoverage ?? []).map((cov) => ({
      ...cov,
      detectedSections: (cov.detectedSections ?? []).slice(0, 6),
      axesMissing: (cov.axesMissing ?? []).slice(0, 6),
    })),
    comparison: response.comparison
      ? {
          ...response.comparison,
          coincidences: response.comparison.coincidences.map((item) => ({
            ...item,
            references: item.references.map((r) => ({ ...r, excerpt: r.excerpt.slice(0, 240) })),
          })),
          differences: response.comparison.differences.map((item) => ({
            ...item,
            positions: item.positions.map((p) => ({ ...p, excerpt: p.excerpt.slice(0, 240) })),
          })),
          uniqueAspects: response.comparison.uniqueAspects.map((u) => ({
            ...u,
            excerpt: u.excerpt.slice(0, 240),
          })),
        }
      : undefined,
  };
  const compact = JSON.stringify(trimmed);
  if (compact.length <= MAX_RESPONSE_JSON_CHARS) return compact;
  // Último resguardo: conservar resumen, advertencia y síntesis
  return JSON.stringify({
    mode: response.mode ?? 'standard',
    answerSummary: response.answerSummary,
    originalSourceFindings: [],
    elaboratedNotesFindings: [],
    aiSynthesis: response.aiSynthesis,
    insufficientEvidenceWarning: response.insufficientEvidenceWarning,
    consultedDocumentsCount: response.consultedDocumentsCount,
    consultedDocumentIds: response.consultedDocumentIds,
  } satisfies KnowledgeAiQueryResponse);
}

function mapDocToEntry(
  id: string,
  data: Record<string, unknown>
): KnowledgeQueryHistoryEntry | null {
  let parsedResponse: KnowledgeAiQueryResponse | null = null;
  try {
    const raw = String(data.responseJson ?? '');
    if (raw) {
      parsedResponse = JSON.parse(raw) as KnowledgeAiQueryResponse;
    }
  } catch {
    parsedResponse = null;
  }
  if (!parsedResponse) return null;

  const mode: KnowledgeQueryMode = data.mode === 'comparison' ? 'comparison' : 'standard';
  const rawDocs = Array.isArray(data.selectedDocuments) ? data.selectedDocuments : [];

  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    question: String(data.question ?? ''),
    mode,
    scopeLabel: String(data.scopeLabel ?? ''),
    answerPreview: String(data.answerPreview ?? ''),
    insufficientEvidenceWarning: String(data.insufficientEvidenceWarning ?? ''),
    consultedDocumentsCount: Math.max(0, Number(data.consultedDocumentsCount ?? 0) || 0),
    selectedDocumentIds: Array.isArray(data.selectedDocumentIds)
      ? data.selectedDocumentIds.map((x) => String(x))
      : [],
    selectedDocuments: rawDocs
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((d) => ({
        id: String(d.id ?? ''),
        title: String(d.title ?? 'Sin título'),
        author: String(d.author ?? ''),
        year: String(d.year ?? ''),
        group: d.group === 'elaborado' ? 'elaborado' : 'original',
        subtype: String(d.subtype ?? 'documento-pdf') as KnowledgeQueryHistoryDocRef['subtype'],
        driveFileId: d.driveFileId ? String(d.driveFileId) : undefined,
        driveWebViewLink: d.driveWebViewLink ? String(d.driveWebViewLink) : undefined,
      })),
    response: parsedResponse,
    createdAt: tsToIso(data.createdAt),
  };
}

export async function listQueryHistory(uid: string): Promise<KnowledgeQueryHistoryEntry[]> {
  const path = `users/${uid}/kb_query_history`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToEntry(d.id, d.data() as Record<string, unknown>))
      .filter((x): x is KnowledgeQueryHistoryEntry => x !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_QUERY_HISTORY_ENTRIES);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveQueryHistoryEntry(params: {
  uid: string;
  question: string;
  mode: KnowledgeQueryMode;
  scopeLabel: string;
  selectedDocuments: KnowledgeDocument[];
  response: KnowledgeAiQueryResponse;
}): Promise<KnowledgeQueryHistoryEntry> {
  const { uid, question, mode, scopeLabel, selectedDocuments, response } = params;
  const entryId = safeHistoryId();
  const collectionPath = `users/${uid}/kb_query_history`;
  const entryPath = `${collectionPath}/${entryId}`;

  const docRefs = buildCompactDocRefs(selectedDocuments);
  const selectedDocumentIds = docRefs.map((d) => d.id.slice(0, 160)).slice(0, 60);
  const answerPreview = buildAnswerPreview(response).slice(0, 500);
  const insufficientEvidenceWarning = String(
    response.insufficientEvidenceWarning ?? ''
  )
    .trim()
    .slice(0, 1500);
  const responseJson = serializeBoundedResponse(response);
  const safeQuestion = question.trim().slice(0, 800);
  const safeScope = scopeLabel.trim().slice(0, 240);
  const consultedCount = Math.max(
    0,
    Math.min(200, Math.floor(response.consultedDocumentsCount ?? docRefs.length))
  );

  try {
    await setDoc(doc(db, entryPath), {
      ownerId: uid,
      question: safeQuestion,
      mode,
      scopeLabel: safeScope,
      answerPreview,
      insufficientEvidenceWarning,
      consultedDocumentsCount: consultedCount,
      selectedDocumentIds,
      selectedDocuments: docRefs,
      responseJson,
      createdAt: serverTimestamp(),
    });

    // Mantener únicamente las últimas 20 consultas del historial del usuario
    // (no elimina documentos originales ni índices ni archivos de Drive)
    const listSnap = await getDocs(
      query(collection(db, collectionPath), where('ownerId', '==', uid), limit(60))
    );
    const ordered = listSnap.docs
      .map((d) => ({
        ref: d.ref,
        createdAt: tsToIso((d.data() as Record<string, unknown>).createdAt),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (ordered.length > MAX_QUERY_HISTORY_ENTRIES) {
      const toDelete = ordered.slice(MAX_QUERY_HISTORY_ENTRIES);
      for (let i = 0; i < toDelete.length; i += BATCH_OP_LIMIT) {
        const batch = writeBatch(db);
        toDelete.slice(i, i + BATCH_OP_LIMIT).forEach((item) => batch.delete(item.ref));
        await batch.commit();
      }
    }

    const savedSnap = await getDoc(doc(db, entryPath));
    if (savedSnap.exists()) {
      const mapped = mapDocToEntry(
        savedSnap.id,
        savedSnap.data() as Record<string, unknown>
      );
      if (mapped) return mapped;
    }

    return {
      id: entryId,
      ownerId: uid,
      question: safeQuestion,
      mode,
      scopeLabel: safeScope,
      answerPreview,
      insufficientEvidenceWarning,
      consultedDocumentsCount: consultedCount,
      selectedDocumentIds,
      selectedDocuments: docRefs,
      response,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, entryPath);
  }
}

export async function deleteQueryHistoryEntry(uid: string, entryId: string): Promise<void> {
  const path = `users/${uid}/kb_query_history/${entryId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearQueryHistory(uid: string): Promise<void> {
  const path = `users/${uid}/kb_query_history`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(100))
    );
    for (let i = 0; i < snap.docs.length; i += BATCH_OP_LIMIT) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + BATCH_OP_LIMIT).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function formatQueryHistoryCopyText(entry: KnowledgeQueryHistoryEntry): string {
  const lines: string[] = [];
  const dateStr = (() => {
    try {
      return new Date(entry.createdAt).toLocaleString('es-AR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return entry.createdAt;
    }
  })();

  lines.push(`EL CUADERNO DEL PROFE — Consulta bibliográfica (${entry.mode === 'comparison' ? 'Comparación profunda' : 'Consulta rápida'})`);
  lines.push(`Fecha: ${dateStr}`);
  lines.push(`Pregunta: ${entry.question}`);
  if (entry.selectedDocuments.length > 0) {
    lines.push(
      `Documentos consultados: ${entry.selectedDocuments
        .map((d) => `${d.title}${d.author ? ` (${d.author})` : ''}`)
        .join('; ')}`
    );
  }
  lines.push('');

  const r = entry.response;
  if (r.insufficientEvidenceWarning) {
    lines.push(`⚠ Evidencia insuficiente o parcial: ${r.insufficientEvidenceWarning}`);
    lines.push('');
  }
  if (r.answerSummary) {
    lines.push('Resumen:');
    lines.push(r.answerSummary);
    lines.push('');
  }

  if (r.comparison) {
    const c = r.comparison;
    if (c.coincidences.length > 0) {
      lines.push('A. Coincidencias documentadas:');
      for (const item of c.coincidences) {
        const refs = item.references
          .map((ref) => `${ref.title}${ref.author ? ` — ${ref.author}` : ''}${ref.page !== null ? ` (Pág. ${ref.page})` : ''}`)
          .join(' | ');
        lines.push(`- ${item.topic}: ${item.statement} [${refs}]`);
      }
      lines.push('');
    }
    if (c.differences.length > 0) {
      lines.push('B. Diferencias metodológicas:');
      for (const d of c.differences) {
        lines.push(`- ${d.dimension}: ${d.summary}`);
        for (const p of d.positions) {
          lines.push(`  • ${p.author || p.title}${p.page !== null ? ` (Pág. ${p.page})` : ''}: ${p.position}`);
        }
      }
      lines.push('');
    }
    if (c.uniqueAspects.length > 0) {
      lines.push('C. Aspectos exclusivos de un solo autor:');
      for (const u of c.uniqueAspects) {
        lines.push(`- ${u.topic} (${u.author || u.title}${u.page !== null ? `, Pág. ${u.page}` : ''}): ${u.description}`);
      }
      lines.push('');
    }
    if (c.practicalApplications.length > 0) {
      lines.push('D. Aplicaciones prácticas (interpretación de la IA):');
      for (const app of c.practicalApplications) {
        lines.push(`- ${app.title}: ${app.application}`);
      }
      lines.push('');
    }
    if (c.uncomparableAspects.length > 0) {
      lines.push('E. Aspectos que no pueden compararse:');
      for (const u of c.uncomparableAspects) {
        lines.push(`- ${u.dimension} [${u.status}]: ${u.reason}`);
      }
      lines.push('');
    }
  } else {
    if (r.originalSourceFindings.length > 0) {
      lines.push('Fuentes originales citadas:');
      for (const cit of r.originalSourceFindings) {
        lines.push(
          `- ${cit.title}${cit.author ? ` — ${cit.author}` : ''}${cit.page !== null ? ` (Pág. ${cit.page})` : ''}: "${cit.excerpt}"${cit.note ? ` — ${cit.note}` : ''}`
        );
      }
      lines.push('');
    }
    if (r.elaboratedNotesFindings.length > 0) {
      lines.push('Apuntes propios y conocimiento elaborado:');
      for (const cit of r.elaboratedNotesFindings) {
        lines.push(
          `- ${cit.title}${cit.author ? ` — ${cit.author}` : ''}${cit.page !== null ? ` (Pág. ${cit.page})` : ''}: "${cit.excerpt}"${cit.note ? ` — ${cit.note}` : ''}`
        );
      }
      lines.push('');
    }
  }

  if (r.aiSynthesis) {
    lines.push('Síntesis elaborada por la IA:');
    lines.push(r.aiSynthesis);
  }

  return lines.join('\n').trim();
}
