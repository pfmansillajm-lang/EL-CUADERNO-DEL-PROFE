import {
  HandoffTarget,
  LibraryCategory,
  LibraryHandoffCopy,
  LibraryItem,
  LibraryMediaRef,
} from '../types/library';

const DB_NAME = 'entrenador360_library_db';
const DB_VERSION = 1;

const STORE_ITEMS = 'items';
const STORE_CATEGORIES = 'categories';
const STORE_MEDIA = 'media';
const STORE_HANDOFFS = 'handoffs';

const FALLBACK_ITEMS_KEY = 'entrenador360.library.items.v1';
const FALLBACK_CATEGORIES_KEY = 'entrenador360.library.categories.v1';
const FALLBACK_HANDOFFS_KEY = 'entrenador360.library.handoffs.v1';

interface StoredMediaRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  name: string;
  kind: 'image' | 'video';
  sizeBytes: number;
}

export const INITIAL_LIBRARY_CATEGORIES: LibraryCategory[] = [
  'Entrada en calor',
  'Movilidad',
  'Coordinación',
  'Técnica individual',
  'Técnica colectiva',
  'Posesión',
  'Juegos reducidos',
  'Transiciones ofensivas',
  'Transiciones defensivas',
  'Presión',
  'Finalización',
  'Velocidad',
  'Aceleración',
  'Fuerza',
  'Fuerza explosiva',
  'Potencia',
  'Resistencia',
  'Agilidad',
  'Prevención y recuperación',
  'Vuelta a la calma',
].map((name) => ({
  id: `cat-${slugify(name)}`,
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

/**
 * Contrato asíncrono desacoplado de la interfaz.
 * Permite reemplazar IndexedDB por Firebase Firestore + Cloud Storage
 * en una etapa posterior sin reescribir los componentes visuales.
 */
export interface LibraryRepository {
  listItems(): Promise<LibraryItem[]>;
  saveItem(
    item: LibraryItem,
    options?: { newMediaFile?: File | null; removeExistingMedia?: boolean }
  ): Promise<LibraryItem>;
  duplicateItem(id: string): Promise<LibraryItem | null>;
  toggleFavorite(id: string): Promise<LibraryItem | null>;
  deleteItem(id: string): Promise<void>;
  getMediaBlob(mediaId: string): Promise<Blob | null>;
  listCategories(): Promise<LibraryCategory[]>;
  saveCategory(category: LibraryCategory): Promise<LibraryCategory>;
  deleteCategory(categoryId: string): Promise<void>;
  createHandoffCopy(item: LibraryItem, target: HandoffTarget): Promise<LibraryHandoffCopy>;
  listHandoffs(): Promise<LibraryHandoffCopy[]>;
  deleteHandoff(id: string): Promise<void>;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de almacenamiento'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Error en la transacción'));
    tx.onabort = () => reject(tx.error ?? new Error('Operación cancelada'));
  });
}

class IndexedDbLibraryRepository implements LibraryRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private seededCategories = false;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB no disponible'));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_ITEMS)) {
          db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CATEGORIES)) {
          db.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_HANDOFFS)) {
          db.createObjectStore(STORE_HANDOFFS, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('No se pudo abrir la base local'));
      };
    });

    return this.dbPromise;
  }

  private async ensureDefaultCategories(db: IDBDatabase): Promise<void> {
    if (this.seededCategories) return;
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    const store = tx.objectStore(STORE_CATEGORIES);
    const existing = await requestToPromise(store.count());

    if (existing === 0) {
      for (const cat of INITIAL_LIBRARY_CATEGORIES) {
        store.put(cat);
      }
    }
    await transactionDone(tx);
    this.seededCategories = true;
  }

  async listItems(): Promise<LibraryItem[]> {
    try {
      const db = await this.openDb();
      const tx = db.transaction(STORE_ITEMS, 'readonly');
      const items = (await requestToPromise(
        tx.objectStore(STORE_ITEMS).getAll()
      )) as LibraryItem[];
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      const raw = window.localStorage.getItem(FALLBACK_ITEMS_KEY);
      if (!raw) return [];
      const items = JSON.parse(raw) as LibraryItem[];
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
  }

  async saveItem(
    item: LibraryItem,
    options?: { newMediaFile?: File | null; removeExistingMedia?: boolean }
  ): Promise<LibraryItem> {
    const db = await this.openDb();
    const now = new Date().toISOString();
    let mediaRef: LibraryMediaRef | null = item.media;
    let oldMediaIdToRemove: string | null = null;

    if (options?.removeExistingMedia && item.media?.id) {
      oldMediaIdToRemove = item.media.id;
      mediaRef = null;
    }

    let newMediaRecord: StoredMediaRecord | null = null;
    if (options?.newMediaFile) {
      if (item.media?.id && !oldMediaIdToRemove) {
        oldMediaIdToRemove = item.media.id;
      }
      const file = options.newMediaFile;
      const isVideo = file.type.startsWith('video/');
      const mediaId = createId('media');
      mediaRef = {
        id: mediaId,
        kind: isVideo ? 'video' : 'image',
        name: file.name,
        mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
        sizeBytes: file.size,
        storage: 'indexeddb',
      };
      newMediaRecord = {
        id: mediaId,
        blob: file,
        mimeType: mediaRef.mimeType,
        name: mediaRef.name,
        kind: mediaRef.kind,
        sizeBytes: mediaRef.sizeBytes,
      };
    }

    const nextItem: LibraryItem = {
      ...item,
      id: item.id || createId('lib'),
      sport: 'fútbol',
      media: mediaRef,
      createdAt: item.createdAt || now,
      updatedAt: now,
    };

    const tx = db.transaction([STORE_ITEMS, STORE_MEDIA], 'readwrite');
    tx.objectStore(STORE_ITEMS).put(nextItem);
    const mediaStore = tx.objectStore(STORE_MEDIA);
    if (oldMediaIdToRemove) {
      mediaStore.delete(oldMediaIdToRemove);
    }
    if (newMediaRecord) {
      mediaStore.put(newMediaRecord);
    }
    await transactionDone(tx);

    return nextItem;
  }

  async duplicateItem(id: string): Promise<LibraryItem | null> {
    const db = await this.openDb();
    const readTx = db.transaction([STORE_ITEMS, STORE_MEDIA], 'readonly');
    const original = (await requestToPromise(
      readTx.objectStore(STORE_ITEMS).get(id)
    )) as LibraryItem | undefined;
    if (!original) return null;

    let copiedMediaRecord: StoredMediaRecord | null = null;
    let copiedMediaRef: LibraryMediaRef | null = null;

    if (original.media?.id) {
      const existingMedia = (await requestToPromise(
        readTx.objectStore(STORE_MEDIA).get(original.media.id)
      )) as StoredMediaRecord | undefined;
      if (existingMedia) {
        const newMediaId = createId('media');
        copiedMediaRecord = {
          ...existingMedia,
          id: newMediaId,
        };
        copiedMediaRef = {
          ...original.media,
          id: newMediaId,
        };
      }
    }

    const now = new Date().toISOString();
    const copy: LibraryItem = {
      ...original,
      id: createId('lib'),
      title: `${original.title} (copia)`,
      media: copiedMediaRef,
      createdAt: now,
      updatedAt: now,
      favorite: false,
      status: 'pendiente',
    };

    const writeTx = db.transaction([STORE_ITEMS, STORE_MEDIA], 'readwrite');
    writeTx.objectStore(STORE_ITEMS).put(copy);
    if (copiedMediaRecord) {
      writeTx.objectStore(STORE_MEDIA).put(copiedMediaRecord);
    }
    await transactionDone(writeTx);
    return copy;
  }

  async toggleFavorite(id: string): Promise<LibraryItem | null> {
    const db = await this.openDb();
    const tx = db.transaction(STORE_ITEMS, 'readwrite');
    const store = tx.objectStore(STORE_ITEMS);
    const existing = (await requestToPromise(store.get(id))) as LibraryItem | undefined;
    if (!existing) return null;

    const updated: LibraryItem = {
      ...existing,
      favorite: !existing.favorite,
      updatedAt: new Date().toISOString(),
    };
    store.put(updated);
    await transactionDone(tx);
    return updated;
  }

  async deleteItem(id: string): Promise<void> {
    const db = await this.openDb();
    const readTx = db.transaction(STORE_ITEMS, 'readonly');
    const existing = (await requestToPromise(
      readTx.objectStore(STORE_ITEMS).get(id)
    )) as LibraryItem | undefined;

    const tx = db.transaction([STORE_ITEMS, STORE_MEDIA], 'readwrite');
    tx.objectStore(STORE_ITEMS).delete(id);
    if (existing?.media?.id) {
      tx.objectStore(STORE_MEDIA).delete(existing.media.id);
    }
    await transactionDone(tx);
  }

  async getMediaBlob(mediaId: string): Promise<Blob | null> {
    try {
      const db = await this.openDb();
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const record = (await requestToPromise(
        tx.objectStore(STORE_MEDIA).get(mediaId)
      )) as StoredMediaRecord | undefined;
      return record?.blob ?? null;
    } catch {
      return null;
    }
  }

  async listCategories(): Promise<LibraryCategory[]> {
    try {
      const db = await this.openDb();
      await this.ensureDefaultCategories(db);
      const tx = db.transaction(STORE_CATEGORIES, 'readonly');
      const categories = (await requestToPromise(
        tx.objectStore(STORE_CATEGORIES).getAll()
      )) as LibraryCategory[];
      return categories.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } catch {
      const raw = window.localStorage.getItem(FALLBACK_CATEGORIES_KEY);
      if (!raw) return [...INITIAL_LIBRARY_CATEGORIES];
      return JSON.parse(raw) as LibraryCategory[];
    }
  }

  async saveCategory(category: LibraryCategory): Promise<LibraryCategory> {
    const db = await this.openDb();
    await this.ensureDefaultCategories(db);
    const next: LibraryCategory = {
      ...category,
      id: category.id || createId('cat'),
      name: category.name.trim(),
    };
    const tx = db.transaction(STORE_CATEGORIES, 'readwrite');
    tx.objectStore(STORE_CATEGORIES).put(next);
    await transactionDone(tx);
    return next;
  }

  async deleteCategory(categoryId: string): Promise<void> {
    const db = await this.openDb();
    const readTx = db.transaction(STORE_ITEMS, 'readonly');
    const items = (await requestToPromise(
      readTx.objectStore(STORE_ITEMS).getAll()
    )) as LibraryItem[];

    const tx = db.transaction([STORE_CATEGORIES, STORE_ITEMS], 'readwrite');
    tx.objectStore(STORE_CATEGORIES).delete(categoryId);
    const itemStore = tx.objectStore(STORE_ITEMS);
    for (const item of items) {
      if (item.categoryIds.includes(categoryId)) {
        itemStore.put({
          ...item,
          categoryIds: item.categoryIds.filter((id) => id !== categoryId),
        });
      }
    }
    await transactionDone(tx);
  }

  async createHandoffCopy(
    item: LibraryItem,
    target: HandoffTarget
  ): Promise<LibraryHandoffCopy> {
    const { id, ...rest } = item;
    const copy: LibraryHandoffCopy = {
      id: createId('handoff'),
      originLibraryId: id,
      target,
      createdAt: new Date().toISOString(),
      snapshot: {
        ...rest,
        categoryIds: [...item.categoryIds],
        tags: [...item.tags],
        originLibraryId: id,
        isEditableCopy: true,
      },
    };

    try {
      const db = await this.openDb();
      const tx = db.transaction(STORE_HANDOFFS, 'readwrite');
      tx.objectStore(STORE_HANDOFFS).put(copy);
      await transactionDone(tx);
    } catch {
      const existing = await this.listHandoffs();
      window.localStorage.setItem(
        FALLBACK_HANDOFFS_KEY,
        JSON.stringify([copy, ...existing])
      );
    }

    return copy;
  }

  async listHandoffs(): Promise<LibraryHandoffCopy[]> {
    try {
      const db = await this.openDb();
      const tx = db.transaction(STORE_HANDOFFS, 'readonly');
      const rows = (await requestToPromise(
        tx.objectStore(STORE_HANDOFFS).getAll()
      )) as LibraryHandoffCopy[];
      return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      const raw = window.localStorage.getItem(FALLBACK_HANDOFFS_KEY);
      if (!raw) return [];
      return JSON.parse(raw) as LibraryHandoffCopy[];
    }
  }

  async deleteHandoff(id: string): Promise<void> {
    try {
      const db = await this.openDb();
      const tx = db.transaction(STORE_HANDOFFS, 'readwrite');
      tx.objectStore(STORE_HANDOFFS).delete(id);
      await transactionDone(tx);
    } catch {
      const existing = await this.listHandoffs();
      window.localStorage.setItem(
        FALLBACK_HANDOFFS_KEY,
        JSON.stringify(existing.filter((h) => h.id !== id))
      );
    }
  }
}

export const libraryRepository: LibraryRepository = new IndexedDbLibraryRepository();

/**
 * Helper para generar una ficha vacía sin datos inventados.
 */
export function createEmptyLibraryItem(
  ownerId: string,
  resourceKind: LibraryItem['resourceKind'],
  defaultAuthorship: LibraryItem['authorship'],
  defaultAuthor?: string
): LibraryItem {
  const now = new Date().toISOString();
  return {
    id: '',
    ownerId,
    resourceKind,
    title: '',
    sport: 'fútbol',
    objective: '',
    description: '',
    organization: '',
    players: '',
    ageOrCategory: '',
    duration: '',
    materials: '',
    intensity: '',
    space: '',
    sourceUrl: '',
    media: null,
    notes: '',
    authorOrSource: defaultAuthorship === 'original' ? (defaultAuthor ?? '') : '',
    authorship: defaultAuthorship,
    createdAt: now,
    updatedAt: now,
    status: 'pendiente',
    favorite: false,
    categoryIds: [],
    tags: [],
  };
}
