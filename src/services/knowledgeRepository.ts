import {
  DocumentFileRef,
  DocumentPageChunk,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  PlanningBibliographySelection,
} from '../types/knowledge';

const DB_NAME = 'entrenador360_knowledge_db';
const DB_VERSION = 1;

const STORE_DOCS = 'documents';
const STORE_FILES = 'files';
const STORE_FOLDERS = 'folders';
const STORE_CATEGORIES = 'categories';
const STORE_SELECTIONS = 'planning_selections';

interface StoredFileRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  name: string;
  sizeBytes: number;
  sha256: string;
}

export const INITIAL_KNOWLEDGE_CATEGORIES: KnowledgeCategory[] = [
  'Preparación física',
  'Fuerza máxima',
  'Fuerza explosiva',
  'Potencia',
  'Velocidad y aceleración',
  'Resistencia',
  'Periodización',
  'Metodología del entrenamiento',
  'Táctica',
  'Técnica',
  'Entrenamiento en edades formativas',
  'Prevención y recuperación',
  'Evaluación del rendimiento',
].map((name) => ({
  id: `kcat-${slugify(name)}`,
  name,
  isDefault: true,
}));

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function sha256Text(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.trim());
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback determinístico simple si no hay Web Crypto
  let hash = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    hash = (hash * 31 + bytes[i]) >>> 0;
  }
  return `fb-${hash.toString(16)}-${bytes.length}`;
}

export async function sha256Blob(blob: Blob): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buffer = await blob.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `fb-file-${blob.size}-${blob.type}`;
}

function reqPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de almacenamiento'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Error en la transacción'));
    tx.onabort = () => reject(tx.error ?? new Error('Operación cancelada'));
  });
}

/**
 * Repositorio desacoplado de la interfaz para Biblioteca de Conocimiento Personal.
 * Almacena archivos originales inmutables, historial de versiones, carpetas,
 * categorías y selecciones de planificación en IndexedDB, listo para migrar a
 * Firebase Firestore / Cloud Storage cuando se habilite la nube.
 */
export interface KnowledgeRepository {
  listDocuments(): Promise<KnowledgeDocument[]>;
  saveDocument(
    doc: KnowledgeDocument,
    options?: {
      originalFile?: File | Blob | null;
      originalFileName?: string;
      originalMimeType?: string;
      fileSha256?: string;
      archivePreviousAsVersion?: boolean;
      versionNote?: string;
    }
  ): Promise<KnowledgeDocument>;
  deleteDocument(id: string): Promise<void>;
  getFileBlob(fileId: string): Promise<Blob | null>;
  listFolders(): Promise<KnowledgeFolder[]>;
  saveFolder(folder: KnowledgeFolder): Promise<KnowledgeFolder>;
  deleteFolder(id: string): Promise<void>;
  listCategories(): Promise<KnowledgeCategory[]>;
  saveCategory(category: KnowledgeCategory): Promise<KnowledgeCategory>;
  deleteCategory(id: string): Promise<void>;
  listSelections(): Promise<PlanningBibliographySelection[]>;
  saveSelection(
    selection: Omit<PlanningBibliographySelection, 'id' | 'createdAt'>
  ): Promise<PlanningBibliographySelection>;
  deleteSelection(id: string): Promise<void>;
}

class IndexedDbKnowledgeRepository implements KnowledgeRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private categoriesSeeded = false;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB no está disponible en este navegador.'));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_DOCS)) {
          db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
          db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
          db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SELECTIONS)) {
          db.createObjectStore(STORE_SELECTIONS, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('No se pudo abrir la base de conocimiento.'));
      };
    });

    return this.dbPromise;
  }

  private async ensureDefaultCategories(db: IDBDatabase): Promise<void> {
    if (this.categoriesSeeded) return;
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    const store = tx.objectStore(STORE_CATEGORIES);
    const count = await reqPromise(store.count());
    if (count === 0) {
      for (const cat of INITIAL_KNOWLEDGE_CATEGORIES) {
        store.put(cat);
      }
    }
    await txDone(tx);
    this.categoriesSeeded = true;
  }

  async listDocuments(): Promise<KnowledgeDocument[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_DOCS, 'readonly');
    const docs = (await reqPromise(
      tx.objectStore(STORE_DOCS).getAll()
    )) as KnowledgeDocument[];
    return docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveDocument(
    doc: KnowledgeDocument,
    options?: {
      originalFile?: File | Blob | null;
      originalFileName?: string;
      originalMimeType?: string;
      fileSha256?: string;
      archivePreviousAsVersion?: boolean;
      versionNote?: string;
    }
  ): Promise<KnowledgeDocument> {
    const db = await this.openDb();
    const now = new Date().toISOString();
    const docId = doc.id || createId('kdoc');

    let previousVersions = [...(doc.previousVersions ?? [])];
    let version = doc.version || 1;
    let fileRef: DocumentFileRef | null = doc.file;
    let newFileRecord: StoredFileRecord | null = null;

    if (doc.id && options?.archivePreviousAsVersion) {
      const readTx = db.transaction(STORE_DOCS, 'readonly');
      const existing = (await reqPromise(
        readTx.objectStore(STORE_DOCS).get(doc.id)
      )) as KnowledgeDocument | undefined;
      if (existing) {
        previousVersions = [
          {
            version: existing.version || 1,
            updatedAt: existing.updatedAt,
            changeNote: options.versionNote?.trim() || 'Versión archivada automáticamente',
            file: existing.file,
            pages: existing.pages,
            plainText: existing.plainText,
          },
          ...(existing.previousVersions ?? []),
        ];
        version = (existing.version || 1) + 1;
      }
    }

    if (options?.originalFile) {
      const blob = options.originalFile;
      const fileId = createId('kfile');
      const name =
        options.originalFileName ||
        (blob instanceof File ? blob.name : `${doc.title}.bin`);
      const mimeType =
        options.originalMimeType || blob.type || 'application/octet-stream';
      const hash = options.fileSha256 || (await sha256Blob(blob));
      fileRef = {
        id: fileId,
        name,
        mimeType,
        sizeBytes: blob.size,
        sha256: hash,
        storage: 'indexeddb',
      };
      newFileRecord = {
        id: fileId,
        blob,
        mimeType,
        name,
        sizeBytes: blob.size,
        sha256: hash,
      };
    }

    const nextDoc: KnowledgeDocument = {
      ...doc,
      id: docId,
      file: fileRef,
      version,
      previousVersions,
      createdAt: doc.createdAt || now,
      updatedAt: now,
    };

    const readTx = db.transaction(STORE_DOCS, 'readonly');
    const allDocs = (await reqPromise(
      readTx.objectStore(STORE_DOCS).getAll()
    )) as KnowledgeDocument[];

    const tx = db.transaction([STORE_DOCS, STORE_FILES], 'readwrite');
    const docStore = tx.objectStore(STORE_DOCS);
    docStore.put(nextDoc);

    // Sincronización bidireccional de relaciones (fuente <-> apunte derivado)
    const relatedSet = new Set(nextDoc.relatedDocumentIds);
    for (const other of allDocs) {
      if (other.id === nextDoc.id) continue;
      const shouldLink = relatedSet.has(other.id);
      const alreadyLinked = other.relatedDocumentIds.includes(nextDoc.id);
      if (shouldLink && !alreadyLinked) {
        docStore.put({
          ...other,
          relatedDocumentIds: [...other.relatedDocumentIds, nextDoc.id],
        });
      } else if (!shouldLink && alreadyLinked) {
        docStore.put({
          ...other,
          relatedDocumentIds: other.relatedDocumentIds.filter((rid) => rid !== nextDoc.id),
        });
      }
    }

    if (newFileRecord) {
      tx.objectStore(STORE_FILES).put(newFileRecord);
    }

    await txDone(tx);
    return nextDoc;
  }

  async deleteDocument(id: string): Promise<void> {
    const db = await this.openDb();
    const readTx = db.transaction(STORE_DOCS, 'readonly');
    const allDocs = (await reqPromise(
      readTx.objectStore(STORE_DOCS).getAll()
    )) as KnowledgeDocument[];
    const target = allDocs.find((d) => d.id === id);

    const tx = db.transaction([STORE_DOCS, STORE_FILES], 'readwrite');
    const docStore = tx.objectStore(STORE_DOCS);
    const fileStore = tx.objectStore(STORE_FILES);

    docStore.delete(id);
    if (target) {
      if (target.file?.id) fileStore.delete(target.file.id);
      for (const prev of target.previousVersions ?? []) {
        if (prev.file?.id) fileStore.delete(prev.file.id);
      }
    }

    for (const other of allDocs) {
      if (other.id !== id && other.relatedDocumentIds.includes(id)) {
        docStore.put({
          ...other,
          relatedDocumentIds: other.relatedDocumentIds.filter((rid) => rid !== id),
        });
      }
    }

    await txDone(tx);
  }

  async getFileBlob(fileId: string): Promise<Blob | null> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = (await reqPromise(
      tx.objectStore(STORE_FILES).get(fileId)
    )) as StoredFileRecord | undefined;
    return rec?.blob ?? null;
  }

  async listFolders(): Promise<KnowledgeFolder[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_FOLDERS, 'readonly');
    const rows = (await reqPromise(
      tx.objectStore(STORE_FOLDERS).getAll()
    )) as KnowledgeFolder[];
    return rows.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async saveFolder(folder: KnowledgeFolder): Promise<KnowledgeFolder> {
    const db = await this.openDb();
    const next: KnowledgeFolder = {
      ...folder,
      id: folder.id || createId('kfolder'),
      name: folder.name.trim(),
      createdAt: folder.createdAt || new Date().toISOString(),
    };
    const tx = db.transaction(STORE_FOLDERS, 'readwrite');
    tx.objectStore(STORE_FOLDERS).put(next);
    await txDone(tx);
    return next;
  }

  async deleteFolder(id: string): Promise<void> {
    const db = await this.openDb();
    const readTx = db.transaction([STORE_FOLDERS, STORE_DOCS], 'readonly');
    const folders = (await reqPromise(
      readTx.objectStore(STORE_FOLDERS).getAll()
    )) as KnowledgeFolder[];
    const docs = (await reqPromise(
      readTx.objectStore(STORE_DOCS).getAll()
    )) as KnowledgeDocument[];

    // Recopilar subcarpetas descendientes
    const idsToDelete = new Set<string>([id]);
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

    const tx = db.transaction([STORE_FOLDERS, STORE_DOCS], 'readwrite');
    const folderStore = tx.objectStore(STORE_FOLDERS);
    const docStore = tx.objectStore(STORE_DOCS);

    for (const delId of idsToDelete) {
      folderStore.delete(delId);
    }
    for (const doc of docs) {
      if (doc.folderId && idsToDelete.has(doc.folderId)) {
        docStore.put({ ...doc, folderId: null });
      }
    }

    await txDone(tx);
  }

  async listCategories(): Promise<KnowledgeCategory[]> {
    const db = await this.openDb();
    await this.ensureDefaultCategories(db);
    const tx = db.transaction(STORE_CATEGORIES, 'readonly');
    const rows = (await reqPromise(
      tx.objectStore(STORE_CATEGORIES).getAll()
    )) as KnowledgeCategory[];
    return rows.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async saveCategory(category: KnowledgeCategory): Promise<KnowledgeCategory> {
    const db = await this.openDb();
    await this.ensureDefaultCategories(db);
    const next: KnowledgeCategory = {
      ...category,
      id: category.id || createId('kcat'),
      name: category.name.trim(),
    };
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    tx.objectStore(STORE_CATEGORIES).put(next);
    await txDone(tx);
    return next;
  }

  async deleteCategory(id: string): Promise<void> {
    const db = await this.openDb();
    const readTx = db.transaction(STORE_DOCS, 'readonly');
    const docs = (await reqPromise(
      readTx.objectStore(STORE_DOCS).getAll()
    )) as KnowledgeDocument[];

    const tx = db.transaction([STORE_CATEGORIES, STORE_DOCS], 'readwrite');
    tx.objectStore(STORE_CATEGORIES).delete(id);
    const docStore = tx.objectStore(STORE_DOCS);
    for (const doc of docs) {
      if (doc.categoryIds.includes(id)) {
        docStore.put({
          ...doc,
          categoryIds: doc.categoryIds.filter((cid) => cid !== id),
        });
      }
    }
    await txDone(tx);
  }

  async listSelections(): Promise<PlanningBibliographySelection[]> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_SELECTIONS, 'readonly');
    const rows = (await reqPromise(
      tx.objectStore(STORE_SELECTIONS).getAll()
    )) as PlanningBibliographySelection[];
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveSelection(
    input: Omit<PlanningBibliographySelection, 'id' | 'createdAt'>
  ): Promise<PlanningBibliographySelection> {
    const db = await this.openDb();
    const next: PlanningBibliographySelection = {
      ...input,
      id: createId('ksel'),
      createdAt: new Date().toISOString(),
    };
    const tx = db.transaction(STORE_SELECTIONS, 'readwrite');
    tx.objectStore(STORE_SELECTIONS).put(next);
    await txDone(tx);
    return next;
  }

  async deleteSelection(id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_SELECTIONS, 'readwrite');
    tx.objectStore(STORE_SELECTIONS).delete(id);
    await txDone(tx);
  }
}

export const knowledgeRepository: KnowledgeRepository =
  new IndexedDbKnowledgeRepository();

export function splitPlainTextIntoChunks(rawText: string): DocumentPageChunk[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks: DocumentPageChunk[] = [];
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
