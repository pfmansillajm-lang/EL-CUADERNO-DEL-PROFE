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
  DocumentPageChunk,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  PlanningBibliographySelection,
} from '../types/knowledge';
import { db, handleFirestoreError, OperationType } from './firebaseClient';
import { ensureAppDriveFolder, uploadFileToDrive } from './googleDriveClient';
import {
  INITIAL_KNOWLEDGE_CATEGORIES,
  knowledgeRepository,
} from './knowledgeRepository';

const MAX_CHUNK_CHARS = 3500;
const MAX_KEYWORDS = 40;
const BATCH_OP_LIMIT = 400;

const STOPWORDS = new Set([
  'que', 'cual', 'cuales', 'como', 'sobre', 'para', 'entre', 'estos', 'estas',
  'este', 'esta', 'unos', 'unas', 'tengo', 'dicen', 'mis', 'con', 'sin', 'por',
  'los', 'las', 'del', 'una', 'uno', 'sus', 'son', 'hay', 'mas', 'pero', 'muy',
  'fue', 'ser', 'estar', 'tiene', 'tienen', 'desde', 'hasta', 'donde', 'cuando',
  'todo', 'todos', 'todas', 'puede', 'pueden', 'cada', 'otro', 'otra', 'otros',
]);

export interface IndexedChunkInput {
  chunkIndex: number;
  page: number; // 0 cuando no hay paginación real
  text: string;
  keywords: string[];
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function extractKeywords(text: string): string[] {
  const counts = new Map<string, number>();
  const tokens = normalizeToken(text).split(/[^a-z0-9]+/);
  for (const token of tokens) {
    if (token.length < 3 || token.length > 32 || STOPWORDS.has(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_KEYWORDS)
    .map(([token]) => token);
}

function safeId(prefix: string, raw?: string): string {
  if (raw && /^[a-zA-Z0-9_-]{1,128}$/.test(raw)) return raw;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

export function buildSearchChunksFromPages(
  pages: DocumentPageChunk[],
  hasRealPagination: boolean
): IndexedChunkInput[] {
  const result: IndexedChunkInput[] = [];
  let idx = 0;

  for (const p of pages) {
    const cleaned = String(p.text ?? '').replace(/\r\n/g, '\n').trim();
    if (!cleaned) continue;
    const pageNum = hasRealPagination ? Math.max(1, Math.floor(p.page || 1)) : 0;

    if (cleaned.length <= MAX_CHUNK_CHARS) {
      result.push({
        chunkIndex: idx++,
        page: pageNum,
        text: cleaned,
        keywords: extractKeywords(cleaned),
      });
      continue;
    }

    // División segura respetando límites de caracteres sin truncar contenido
    let offset = 0;
    while (offset < cleaned.length) {
      let sliceEnd = Math.min(offset + MAX_CHUNK_CHARS, cleaned.length);
      if (sliceEnd < cleaned.length) {
        const lastBreak = cleaned.lastIndexOf('\n', sliceEnd);
        const lastSpace = cleaned.lastIndexOf(' ', sliceEnd);
        const cut = lastBreak > offset + 800 ? lastBreak : lastSpace > offset + 800 ? lastSpace : sliceEnd;
        sliceEnd = cut;
      }
      const part = cleaned.slice(offset, sliceEnd).trim();
      if (part) {
        result.push({
          chunkIndex: idx++,
          page: pageNum,
          text: part,
          keywords: extractKeywords(part),
        });
      }
      offset = sliceEnd;
    }
  }

  return result;
}

function mapFirestoreDocToKnowledgeDoc(
  id: string,
  data: Record<string, unknown>
): KnowledgeDocument {
  const driveFileId = String(data.driveFileId ?? '');
  const driveFileName = String(data.driveFileName ?? '');
  const driveMimeType = String(data.driveMimeType ?? '');
  const driveSizeBytes = Number(data.driveSizeBytes ?? 0);
  const storageBackendRaw = String(data.storageBackend ?? 'cloud-indexed');
  const storageBackend: KnowledgeDocument['storageBackend'] =
    storageBackendRaw === 'drive' || storageBackendRaw === 'local'
      ? storageBackendRaw
      : 'cloud-indexed';

  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    group: data.group === 'elaborado' ? 'elaborado' : 'original',
    subtype: String(data.subtype ?? 'documento-pdf') as KnowledgeDocument['subtype'],
    title: String(data.title ?? 'Sin título'),
    author: String(data.author ?? ''),
    year: String(data.year ?? ''),
    publisher: String(data.publisher ?? ''),
    sport: String(data.sport ?? ''),
    sourceUrl: String(data.sourceUrl ?? ''),
    notebookLmOrigin: String(data.notebookLmOrigin ?? ''),
    importedFromNotebookLmAt:
      typeof data.importedFromNotebookLmAt === 'string'
        ? data.importedFromNotebookLmAt
        : undefined,
    folderId: typeof data.folderId === 'string' && data.folderId.length > 0 ? data.folderId : null,
    categoryIds: Array.isArray(data.categoryIds) ? data.categoryIds.map(String) : [],
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    relatedDocumentIds: Array.isArray(data.relatedDocumentIds)
      ? data.relatedDocumentIds.map(String)
      : [],
    notes: String(data.notes ?? ''),
    file: driveFileId
      ? {
          id: driveFileId,
          name: driveFileName || String(data.title ?? 'archivo'),
          mimeType: driveMimeType || 'application/octet-stream',
          sizeBytes: driveSizeBytes,
          sha256: String(data.contentHash ?? ''),
          storage: 'indexeddb',
        }
      : null,
    pages: [],
    plainText: '',
    hasRealPagination: Boolean(data.hasRealPagination),
    contentHash: String(data.contentHash ?? 'sin-hash'),
    version: Number(data.version ?? 1),
    previousVersions: [],
    storageBackend,
    driveFileId: driveFileId || undefined,
    driveFileName: driveFileName || undefined,
    driveMimeType: driveMimeType || undefined,
    driveWebViewLink: String(data.driveWebViewLink ?? '') || undefined,
    driveModifiedTime: String(data.driveModifiedTime ?? '') || undefined,
    driveSizeBytes: driveSizeBytes || undefined,
    pageCount: Number(data.pageCount ?? 0),
    chunkCount: Number(data.chunkCount ?? 0),
    extractionWarning:
      typeof data.extractionWarning === 'string' && data.extractionWarning.length > 0
        ? data.extractionWarning
        : undefined,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function buildFirestoreDocPayload(
  uid: string,
  input: KnowledgeDocument,
  chunkCount: number,
  pageCount: number,
  isCreate: boolean
): Record<string, unknown> {
  const storageBackend: KnowledgeDocument['storageBackend'] = input.driveFileId
    ? 'drive'
    : input.storageBackend || 'cloud-indexed';

  const payload: Record<string, unknown> = {
    ownerId: uid,
    group: input.group === 'elaborado' ? 'elaborado' : 'original',
    subtype: String(input.subtype || 'documento-pdf').slice(0, 64),
    title: String(input.title || 'Sin título').trim().slice(0, 300),
    author: String(input.author ?? '').trim().slice(0, 240),
    year: String(input.year ?? '').trim().slice(0, 20),
    publisher: String(input.publisher ?? '').trim().slice(0, 200),
    sport: String(input.sport ?? '').trim().slice(0, 80),
    sourceUrl: String(input.sourceUrl ?? '').trim().slice(0, 1200),
    notebookLmOrigin: String(input.notebookLmOrigin ?? '').trim().slice(0, 200),
    folderId: (input.folderId ?? '').slice(0, 128),
    categoryIds: (input.categoryIds ?? []).slice(0, 30).map((s) => String(s).slice(0, 160)),
    tags: (input.tags ?? []).slice(0, 30).map((s) => String(s).slice(0, 160)),
    relatedDocumentIds: (input.relatedDocumentIds ?? [])
      .slice(0, 50)
      .map((s) => String(s).slice(0, 160)),
    notes: String(input.notes ?? '').slice(0, 20000),
    hasRealPagination: Boolean(input.hasRealPagination),
    contentHash: String(input.contentHash || 'sin-hash').slice(0, 128),
    version: Math.max(1, Math.min(10000, Math.floor(input.version || 1))),
    pageCount: Math.max(0, Math.min(10000, Math.floor(pageCount))),
    chunkCount: Math.max(0, Math.min(10000, Math.floor(chunkCount))),
    storageBackend,
    driveFileId: String(input.driveFileId ?? '').slice(0, 200),
    driveFileName: String(input.driveFileName ?? input.file?.name ?? '').slice(0, 300),
    driveMimeType: String(input.driveMimeType ?? input.file?.mimeType ?? '').slice(0, 160),
    driveWebViewLink: String(input.driveWebViewLink ?? '').slice(0, 1200),
    driveModifiedTime: String(input.driveModifiedTime ?? '').slice(0, 60),
    driveSizeBytes: Math.max(
      0,
      Math.min(200_000_000, Math.floor(input.driveSizeBytes ?? input.file?.sizeBytes ?? 0))
    ),
    updatedAt: serverTimestamp(),
  };

  if (input.importedFromNotebookLmAt) {
    payload.importedFromNotebookLmAt = input.importedFromNotebookLmAt.slice(0, 60);
  }
  if (input.extractionWarning && input.extractionWarning.trim()) {
    payload.extractionWarning = input.extractionWarning.trim().slice(0, 800);
  }
  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

export async function listCloudDocuments(uid: string): Promise<KnowledgeDocument[]> {
  const path = `users/${uid}/kb_docs`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(250)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapFirestoreDocToKnowledgeDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

interface CachedDocChunks {
  versionKey: string;
  pages: DocumentPageChunk[];
}

const docChunksCache = new Map<string, CachedDocChunks>();

function buildChunkCacheKey(uid: string, docId: string): string {
  return `${uid}:${docId}`;
}

export function invalidateCloudChunksCache(uid: string, docId: string): void {
  docChunksCache.delete(buildChunkCacheKey(uid, docId));
}

export async function loadDocumentPages(
  uid: string,
  docId: string,
  versionKey?: string
): Promise<DocumentPageChunk[]> {
  const cacheKey = buildChunkCacheKey(uid, docId);
  if (versionKey) {
    const cached = docChunksCache.get(cacheKey);
    if (cached && cached.versionKey === versionKey) {
      return cached.pages;
    }
  }

  const path = `users/${uid}/kb_docs/${docId}/chunks`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(2000)
    );
    const snap = await getDocs(q);
    const pages = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0))
      .map((data, idx) => {
        const rawPage = Number(data.page ?? 0);
        return {
          page: rawPage > 0 ? rawPage : idx + 1,
          text: String(data.text ?? ''),
        };
      });
    if (versionKey) {
      docChunksCache.set(cacheKey, { versionKey, pages });
    }
    return pages;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface HydrationResult {
  documents: KnowledgeDocument[];
  hydrationMs: number;
  cacheHits: number;
  firestoreReads: number;
}

export async function hydrateDocumentsWithCloudChunksDetailed(
  uid: string,
  documents: KnowledgeDocument[],
  maxDocs = 20
): Promise<HydrationResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let cacheHits = 0;
  let firestoreReads = 0;

  const target = documents.slice(0, maxDocs);
  const hydrated = await Promise.all(
    target.map(async (d) => {
      if (d.pages.length > 0 || !d.chunkCount) {
        if (d.pages.length > 0) cacheHits += 1;
        return d;
      }
      const versionKey = `${d.version}:${d.updatedAt}`;
      const cached = docChunksCache.get(buildChunkCacheKey(uid, d.id));
      if (cached && cached.versionKey === versionKey) {
        cacheHits += 1;
        return {
          ...d,
          pages: cached.pages,
          plainText: cached.pages.map((p) => p.text).join('\n\n'),
        };
      }
      try {
        firestoreReads += 1;
        const pages = await loadDocumentPages(uid, d.id, versionKey);
        return {
          ...d,
          pages,
          plainText: pages.map((p) => p.text).join('\n\n'),
        };
      } catch {
        return d;
      }
    })
  );
  const elapsed = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
  );
  return {
    documents: [...hydrated, ...documents.slice(maxDocs)],
    hydrationMs: elapsed,
    cacheHits,
    firestoreReads,
  };
}

export async function hydrateDocumentsWithCloudChunks(
  uid: string,
  documents: KnowledgeDocument[],
  maxDocs = 20
): Promise<KnowledgeDocument[]> {
  const res = await hydrateDocumentsWithCloudChunksDetailed(uid, documents, maxDocs);
  return res.documents;
}

export async function saveCloudDocument(
  uid: string,
  input: KnowledgeDocument,
  options?: {
    pages?: DocumentPageChunk[];
    replaceChunks?: boolean;
  }
): Promise<KnowledgeDocument> {
  const docId = safeId('kdoc', input.id);
  const docPath = `users/${uid}/kb_docs/${docId}`;
  const docRef = doc(db, docPath);

  let existingExists = false;
  let existingCreatedAt: unknown = null;
  let existingChunkCount = input.chunkCount ?? 0;
  let existingPageCount = input.pageCount ?? 0;

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      existingExists = true;
      const exData = existingSnap.data() as Record<string, unknown>;
      existingCreatedAt = exData.createdAt ?? null;
      existingChunkCount = Number(exData.chunkCount ?? existingChunkCount);
      existingPageCount = Number(exData.pageCount ?? existingPageCount);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const shouldWriteChunks =
    options?.replaceChunks === true || (options?.pages && options.pages.length > 0);
  const sourcePages = options?.pages ?? input.pages ?? [];
  const indexedChunks = shouldWriteChunks
    ? buildSearchChunksFromPages(sourcePages, input.hasRealPagination)
    : [];

  const finalChunkCount = shouldWriteChunks ? indexedChunks.length : existingChunkCount;
  const finalPageCount = shouldWriteChunks
    ? sourcePages.length
    : existingPageCount;

  const payload = buildFirestoreDocPayload(
    uid,
    { ...input, id: docId },
    finalChunkCount,
    finalPageCount,
    !existingExists
  );
  if (existingExists && existingCreatedAt) {
    payload.createdAt = existingCreatedAt;
  }

  try {
    if (shouldWriteChunks) {
      // Eliminar chunks previos si estamos reemplazando / reindexando
      if (existingExists) {
        const chunksPath = `users/${uid}/kb_docs/${docId}/chunks`;
        const oldSnap = await getDocs(
          query(collection(db, chunksPath), where('ownerId', '==', uid), limit(2000))
        );
        for (let i = 0; i < oldSnap.docs.length; i += BATCH_OP_LIMIT) {
          const delBatch = writeBatch(db);
          oldSnap.docs.slice(i, i + BATCH_OP_LIMIT).forEach((d) => delBatch.delete(d.ref));
          await delBatch.commit();
        }
      }

      // Guardamos el documento padre primero (o junto con los primeros chunks gracias a existsAfter)
      const firstChunkSlice = indexedChunks.slice(0, BATCH_OP_LIMIT - 1);
      const firstBatch = writeBatch(db);
      firstBatch.set(docRef, payload);
      for (const ch of firstChunkSlice) {
        const chRef = doc(db, `users/${uid}/kb_docs/${docId}/chunks/ch-${String(ch.chunkIndex).padStart(5, '0')}`);
        firstBatch.set(chRef, {
          ownerId: uid,
          chunkIndex: ch.chunkIndex,
          page: ch.page,
          text: ch.text,
          keywords: ch.keywords,
          updatedAt: serverTimestamp(),
        });
      }
      await firstBatch.commit();

      for (let i = BATCH_OP_LIMIT - 1; i < indexedChunks.length; i += BATCH_OP_LIMIT) {
        const nextBatch = writeBatch(db);
        for (const ch of indexedChunks.slice(i, i + BATCH_OP_LIMIT)) {
          const chRef = doc(db, `users/${uid}/kb_docs/${docId}/chunks/ch-${String(ch.chunkIndex).padStart(5, '0')}`);
          nextBatch.set(chRef, {
            ownerId: uid,
            chunkIndex: ch.chunkIndex,
            page: ch.page,
            text: ch.text,
            keywords: ch.keywords,
            updatedAt: serverTimestamp(),
          });
        }
        await nextBatch.commit();
      }
    } else {
      await setDoc(docRef, payload);
    }

    invalidateCloudChunksCache(uid, docId);
    const savedSnap = await getDoc(docRef);
    const savedDoc = savedSnap.exists()
      ? mapFirestoreDocToKnowledgeDoc(savedSnap.id, savedSnap.data() as Record<string, unknown>)
      : { ...input, id: docId, chunkCount: finalChunkCount, pageCount: finalPageCount };

    return {
      ...savedDoc,
      pages: sourcePages.length > 0 ? sourcePages : input.pages,
      plainText:
        sourcePages.length > 0
          ? sourcePages.map((p) => p.text).join('\n\n')
          : input.plainText,
    };
  } catch (error) {
    handleFirestoreError(error, existingExists ? OperationType.UPDATE : OperationType.CREATE, docPath);
  }
}

export async function deleteCloudDocument(uid: string, docId: string): Promise<void> {
  const docPath = `users/${uid}/kb_docs/${docId}`;
  const chunksPath = `users/${uid}/kb_docs/${docId}/chunks`;
  try {
    const oldSnap = await getDocs(
      query(collection(db, chunksPath), where('ownerId', '==', uid), limit(2000))
    );
    for (let i = 0; i < oldSnap.docs.length; i += BATCH_OP_LIMIT) {
      const delBatch = writeBatch(db);
      oldSnap.docs.slice(i, i + BATCH_OP_LIMIT).forEach((d) => delBatch.delete(d.ref));
      await delBatch.commit();
    }
    await deleteDoc(doc(db, docPath));
    invalidateCloudChunksCache(uid, docId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function listCloudFolders(uid: string): Promise<KnowledgeFolder[]> {
  const path = `users/${uid}/kb_folders`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(200))
    );
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: String(data.name ?? 'Carpeta'),
          parentId:
            typeof data.parentId === 'string' && data.parentId.length > 0
              ? data.parentId
              : null,
          createdAt: tsToIso(data.createdAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudFolder(
  uid: string,
  folder: KnowledgeFolder
): Promise<KnowledgeFolder> {
  const id = safeId('kfolder', folder.id);
  const path = `users/${uid}/kb_folders/${id}`;
  const ref = doc(db, path);
  try {
    const snap = await getDoc(ref);
    const data: Record<string, unknown> = {
      ownerId: uid,
      name: folder.name.trim().slice(0, 120),
      parentId: (folder.parentId ?? '').slice(0, 128),
      createdAt: snap.exists() ? (snap.data() as Record<string, unknown>).createdAt : serverTimestamp(),
    };
    await setDoc(ref, data);
    return {
      ...folder,
      id,
      name: folder.name.trim(),
      parentId: folder.parentId ?? null,
      createdAt: folder.createdAt || new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudFolder(uid: string, folderId: string): Promise<void> {
  const path = `users/${uid}/kb_folders/${folderId}`;
  try {
    const [folders, docs] = await Promise.all([
      listCloudFolders(uid),
      listCloudDocuments(uid),
    ]);
    const idsToDelete = new Set<string>([folderId]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const f of folders) {
        if (f.parentId && idsToDelete.has(f.parentId) && !idsToDelete.has(f.id)) {
          idsToDelete.add(f.id);
          expanded = true;
        }
      }
    }
    const batch = writeBatch(db);
    idsToDelete.forEach((delId) => {
      batch.delete(doc(db, `users/${uid}/kb_folders/${delId}`));
    });
    for (const d of docs) {
      if (d.folderId && idsToDelete.has(d.folderId)) {
        batch.update(doc(db, `users/${uid}/kb_docs/${d.id}`), {
          folderId: '',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listCloudCategories(uid: string): Promise<KnowledgeCategory[]> {
  const path = `users/${uid}/kb_categories`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(150))
    );
    if (snap.empty) {
      const batch = writeBatch(db);
      for (const cat of INITIAL_KNOWLEDGE_CATEGORIES) {
        const ref = doc(db, `${path}/${safeId('kcat', cat.id)}`);
        batch.set(ref, {
          ownerId: uid,
          name: cat.name,
          isDefault: true,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return [...INITIAL_KNOWLEDGE_CATEGORIES].sort((a, b) =>
        a.name.localeCompare(b.name, 'es')
      );
    }
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: String(data.name ?? ''),
          isDefault: Boolean(data.isDefault),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudCategory(
  uid: string,
  category: KnowledgeCategory
): Promise<KnowledgeCategory> {
  const id = safeId('kcat', category.id);
  const path = `users/${uid}/kb_categories/${id}`;
  const ref = doc(db, path);
  try {
    const snap = await getDoc(ref);
    await setDoc(ref, {
      ownerId: uid,
      name: category.name.trim().slice(0, 120),
      isDefault: snap.exists() ? Boolean((snap.data() as Record<string, unknown>).isDefault) : Boolean(category.isDefault),
      createdAt: snap.exists() ? (snap.data() as Record<string, unknown>).createdAt : serverTimestamp(),
    });
    return {
      ...category,
      id,
      name: category.name.trim(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudCategory(uid: string, categoryId: string): Promise<void> {
  const path = `users/${uid}/kb_categories/${categoryId}`;
  try {
    const docs = await listCloudDocuments(uid);
    const batch = writeBatch(db);
    batch.delete(doc(db, path));
    for (const d of docs) {
      if (d.categoryIds.includes(categoryId)) {
        batch.update(doc(db, `users/${uid}/kb_docs/${d.id}`), {
          categoryIds: d.categoryIds.filter((c) => c !== categoryId),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listCloudSelections(
  uid: string
): Promise<PlanningBibliographySelection[]> {
  const path = `users/${uid}/kb_selections`;
  try {
    const snap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(100))
    );
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          label: String(data.label ?? ''),
          notes: String(data.notes ?? ''),
          createdAt: tsToIso(data.createdAt),
          documents: Array.isArray(data.documents)
            ? (data.documents as PlanningBibliographySelection['documents'])
            : [],
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudSelection(
  uid: string,
  input: Omit<PlanningBibliographySelection, 'id' | 'createdAt'>
): Promise<PlanningBibliographySelection> {
  const id = safeId('ksel');
  const path = `users/${uid}/kb_selections/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      label: input.label.trim().slice(0, 200),
      notes: input.notes.slice(0, 4000),
      documents: input.documents.slice(0, 60),
      createdAt: serverTimestamp(),
    });
    return {
      ...input,
      id,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSelection(uid: string, selectionId: string): Promise<void> {
  const path = `users/${uid}/kb_selections/${selectionId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function migrateLocalDocsToCloud(params: {
  uid: string;
  localDocs: KnowledgeDocument[];
  existingCloudDocs: KnowledgeDocument[];
  accessToken: string | null;
  uploadOriginalsToDrive: boolean;
  onProgress?: (current: number, total: number, label: string) => void;
}): Promise<{ migrated: number; skippedDuplicates: number; uploadedToDrive: number }> {
  const existingHashes = new Set(
    params.existingCloudDocs.map((d) => d.contentHash).filter(Boolean)
  );
  const existingIds = new Set(params.existingCloudDocs.map((d) => d.id));

  let appFolderId: string | undefined;
  let migrated = 0;
  let skippedDuplicates = 0;
  let uploadedToDrive = 0;

  if (params.uploadOriginalsToDrive && params.accessToken) {
    const folder = await ensureAppDriveFolder({ accessToken: params.accessToken });
    appFolderId = folder.id;
  }

  for (let i = 0; i < params.localDocs.length; i += 1) {
    const localDoc = params.localDocs[i];
    params.onProgress?.(i + 1, params.localDocs.length, localDoc.title);

    if (
      existingIds.has(localDoc.id) ||
      (localDoc.contentHash &&
        localDoc.contentHash !== 'sin-hash' &&
        existingHashes.has(localDoc.contentHash))
    ) {
      skippedDuplicates += 1;
      continue;
    }

    let driveMeta: Partial<KnowledgeDocument> = {};
    if (
      params.uploadOriginalsToDrive &&
      params.accessToken &&
      appFolderId &&
      localDoc.file?.id
    ) {
      try {
        const blob = await knowledgeRepository.getFileBlob(localDoc.file.id);
        if (blob) {
          const fileObj = new File([blob], localDoc.file.name, {
            type: localDoc.file.mimeType || blob.type || 'application/octet-stream',
          });
          const uploaded = await uploadFileToDrive({
            accessToken: params.accessToken,
            file: fileObj,
            folderId: appFolderId,
          });
          driveMeta = {
            storageBackend: 'drive',
            driveFileId: uploaded.id,
            driveFileName: uploaded.name,
            driveMimeType: uploaded.mimeType,
            driveWebViewLink: uploaded.webViewLink,
            driveModifiedTime: uploaded.modifiedTime,
            driveSizeBytes: uploaded.sizeBytes,
          };
          uploadedToDrive += 1;
        }
      } catch {
        // Conservamos el índice en Firestore aunque no se pueda subir el original a Drive
      }
    }

    const pages =
      localDoc.pages.length > 0
        ? localDoc.pages
        : localDoc.plainText.trim()
          ? [{ page: 1, text: localDoc.plainText.trim() }]
          : [];

    await saveCloudDocument(
      params.uid,
      {
        ...localDoc,
        ownerId: params.uid,
        storageBackend: driveMeta.driveFileId ? 'drive' : 'cloud-indexed',
        ...driveMeta,
      },
      { pages, replaceChunks: true }
    );

    if (localDoc.contentHash) existingHashes.add(localDoc.contentHash);
    existingIds.add(localDoc.id);
    migrated += 1;
  }

  return { migrated, skippedDuplicates, uploadedToDrive };
}
