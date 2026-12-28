import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DayActivityType,
  LoadLevel,
  MicrocycleDay,
  PlanNode,
  PlanNodeKind,
  PlannerBuilderSnapshot,
  PlannerMicrocycle,
  PlannerSession,
  PlannerSessionBlock,
  PlannerSessionTask,
  SessionBlockKind,
} from '../types/planner';
import { db, handleFirestoreError, OperationType } from './firebaseClient';

const BUILDER_DB_NAME = 'entrenador360_planner_builder_db';
const BUILDER_DB_VERSION = 1;

const STORE_NODES = 'nodes';
const STORE_MICROCYCLES = 'microcycles';
const STORE_SESSIONS = 'sessions';

const FALLBACK_KEY_NODES = 'entrenador360.planner.nodes.v1';
const FALLBACK_KEY_MICROCYCLES = 'entrenador360.planner.microcycles.v1';
const FALLBACK_KEY_SESSIONS = 'entrenador360.planner.sessions.v1';

export const BUILDER_LIMITS = {
  customLabel: 80,
  name: 180,
  periodLabel: 120,
  description: 2000,
  objectives: 4000,
  sectionText: 3000,
  loadDistribution: 3000,
  matchInfo: 1000,
  notes: 4000,
  date: 20,
  schedule: 80,
  shortField: 240,
  maxRefs: 40,
  maxDays: 14,
  maxBlocks: 25,
  maxTasksPerBlock: 40,
  maxDurationMinutes: 600,
} as const;

const VALID_NODE_KINDS = new Set<PlanNodeKind>([
  'macrociclo',
  'etapa',
  'periodo',
  'bloque',
  'mesociclo',
  'semana',
  'microciclo',
  'personalizado',
]);

const VALID_DAY_TYPES = new Set<DayActivityType>([
  'entrenamiento',
  'descanso',
  'partido',
  'evaluacion',
]);

const VALID_LOAD_LEVELS = new Set<LoadLevel>([
  'libre',
  'recuperacion',
  'baja',
  'media',
  'alta',
]);

const VALID_BLOCK_KINDS = new Set<SessionBlockKind>([
  'entrada-en-calor',
  'principal',
  'complementario',
  'vuelta-a-la-calma',
  'personalizado',
]);

export function createBuilderId(
  prefix: 'node' | 'micro' | 'day' | 'sess' | 'blk' | 'task'
): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function safeIdString(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(s) ? s : '';
}

function safeStringList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = String(item ?? '').trim().slice(0, 160);
    if (cleaned && !out.includes(cleaned)) {
      out.push(cleaned);
    }
    if (out.length >= maxLen) break;
  }
  return out;
}

function clampNumber(raw: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

function sanitizeDays(raw: unknown): MicrocycleDay[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .slice(0, BUILDER_LIMITS.maxDays)
    .map((d, idx) => {
      const typeCandidate = String(d.activityType ?? 'entrenamiento') as DayActivityType;
      const loadCandidate = String(d.loadLevel ?? 'media') as LoadLevel;
      return {
        id: safeIdString(d.id) || `day-${idx + 1}`,
        label: String(d.label ?? '').trim().slice(0, 60) || `Día ${idx + 1}`,
        date: String(d.date ?? '').trim().slice(0, BUILDER_LIMITS.date),
        activityType: VALID_DAY_TYPES.has(typeCandidate) ? typeCandidate : 'entrenamiento',
        startTime: String(d.startTime ?? '').trim().slice(0, 16),
        endTime: String(d.endTime ?? '').trim().slice(0, 16),
        focus: String(d.focus ?? '').trim().slice(0, 240),
        loadLevel: VALID_LOAD_LEVELS.has(loadCandidate) ? loadCandidate : 'media',
        notes: String(d.notes ?? '').trim().slice(0, 600),
        order: clampNumber(d.order, 0, 1000, idx),
      };
    })
    .sort((a, b) => a.order - b.order)
    .map((d, idx) => ({ ...d, order: idx }));
}

function sanitizeTasks(raw: unknown): PlannerSessionTask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .slice(0, BUILDER_LIMITS.maxTasksPerBlock)
    .map((t, idx) => ({
      id: safeIdString(t.id) || `task-${idx + 1}`,
      name: String(t.name ?? '').trim().slice(0, 160) || `Tarea ${idx + 1}`,
      objective: String(t.objective ?? '').trim().slice(0, 400),
      description: String(t.description ?? '').trim().slice(0, 1200),
      duration: String(t.duration ?? '').trim().slice(0, 60),
      setsReps: String(t.setsReps ?? '').trim().slice(0, 80),
      rest: String(t.rest ?? '').trim().slice(0, 80),
      players: String(t.players ?? '').trim().slice(0, 80),
      space: String(t.space ?? '').trim().slice(0, 120),
      materials: String(t.materials ?? '').trim().slice(0, 240),
      intensity: String(t.intensity ?? '').trim().slice(0, 80),
      notes: String(t.notes ?? '').trim().slice(0, 600),
      originLibraryItemId: safeIdString(t.originLibraryItemId),
      order: clampNumber(t.order, 0, 1000, idx),
    }))
    .sort((a, b) => a.order - b.order)
    .map((t, idx) => ({ ...t, order: idx }));
}

function sanitizeBlocks(raw: unknown): PlannerSessionBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .slice(0, BUILDER_LIMITS.maxBlocks)
    .map((b, idx) => {
      const kindCandidate = String(b.kind ?? 'principal') as SessionBlockKind;
      return {
        id: safeIdString(b.id) || `blk-${idx + 1}`,
        name: String(b.name ?? '').trim().slice(0, 120) || `Bloque ${idx + 1}`,
        kind: VALID_BLOCK_KINDS.has(kindCandidate) ? kindCandidate : 'personalizado',
        durationMinutes: Math.round(clampNumber(b.durationMinutes, 0, 360, 0)),
        objective: String(b.objective ?? '').trim().slice(0, 400),
        notes: String(b.notes ?? '').trim().slice(0, 600),
        tasks: sanitizeTasks(b.tasks),
        order: clampNumber(b.order, 0, 1000, idx),
      };
    })
    .sort((a, b) => a.order - b.order)
    .map((b, idx) => ({ ...b, order: idx }));
}

function sanitizeNodePayload(node: PlanNode, ownerId: string) {
  const kindCandidate = node.nodeKind;
  return {
    ownerId,
    clubId: safeIdString(node.clubId),
    teamId: safeIdString(node.teamId),
    seasonId: safeIdString(node.seasonId),
    parentId: safeIdString(node.parentId),
    nodeKind: VALID_NODE_KINDS.has(kindCandidate) ? kindCandidate : 'personalizado',
    customLabel: String(node.customLabel ?? '').trim().slice(0, BUILDER_LIMITS.customLabel) || 'Bloque',
    name: String(node.name ?? '').trim().slice(0, BUILDER_LIMITS.name) || 'Nueva pieza',
    description: String(node.description ?? '').trim().slice(0, BUILDER_LIMITS.description),
    objectives: String(node.objectives ?? '').trim().slice(0, BUILDER_LIMITS.objectives),
    startDate: String(node.startDate ?? '').trim().slice(0, BUILDER_LIMITS.date),
    endDate: String(node.endDate ?? '').trim().slice(0, BUILDER_LIMITS.date),
    order: Math.max(0, Math.min(10000, Math.round(clampNumber(node.order, 0, 10000, 0)))),
    collapsed: Boolean(node.collapsed),
    notes: String(node.notes ?? '').trim().slice(0, BUILDER_LIMITS.notes),
    referenceDocIds: safeStringList(node.referenceDocIds, BUILDER_LIMITS.maxRefs),
  };
}

function sanitizeMicrocyclePayload(micro: PlannerMicrocycle, ownerId: string) {
  return {
    ownerId,
    clubId: safeIdString(micro.clubId),
    teamId: safeIdString(micro.teamId),
    seasonId: safeIdString(micro.seasonId),
    parentNodeId: safeIdString(micro.parentNodeId),
    order: Math.max(0, Math.min(10000, Math.round(clampNumber(micro.order, 0, 10000, 0)))),
    number: Math.max(0, Math.min(1000, Math.round(clampNumber(micro.number, 0, 1000, 1)))),
    name: String(micro.name ?? '').trim().slice(0, BUILDER_LIMITS.name) || 'Microciclo',
    periodLabel: String(micro.periodLabel ?? '').trim().slice(0, BUILDER_LIMITS.periodLabel),
    startDate: String(micro.startDate ?? '').trim().slice(0, BUILDER_LIMITS.date),
    endDate: String(micro.endDate ?? '').trim().slice(0, BUILDER_LIMITS.date),
    physicalObjectives: String(micro.physicalObjectives ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    technicalObjectives: String(micro.technicalObjectives ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    tacticalObjectives: String(micro.tacticalObjectives ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    complementaryObjectives: String(micro.complementaryObjectives ?? '')
      .trim()
      .slice(0, BUILDER_LIMITS.sectionText),
    loadDistribution: String(micro.loadDistribution ?? '').trim().slice(0, BUILDER_LIMITS.loadDistribution),
    matchInfo: String(micro.matchInfo ?? '').trim().slice(0, BUILDER_LIMITS.matchInfo),
    notes: String(micro.notes ?? '').trim().slice(0, BUILDER_LIMITS.notes),
    days: sanitizeDays(micro.days),
    referenceDocIds: safeStringList(micro.referenceDocIds, BUILDER_LIMITS.maxRefs),
    collapsed: Boolean(micro.collapsed),
  };
}

function sanitizeSessionPayload(session: PlannerSession, ownerId: string) {
  return {
    ownerId,
    clubId: safeIdString(session.clubId),
    teamId: safeIdString(session.teamId),
    seasonId: safeIdString(session.seasonId),
    microcycleId: safeIdString(session.microcycleId),
    parentNodeId: safeIdString(session.parentNodeId),
    order: Math.max(0, Math.min(10000, Math.round(clampNumber(session.order, 0, 10000, 0)))),
    name: String(session.name ?? '').trim().slice(0, BUILDER_LIMITS.name) || 'Sesión',
    date: String(session.date ?? '').trim().slice(0, BUILDER_LIMITS.date),
    schedule: String(session.schedule ?? '').trim().slice(0, BUILDER_LIMITS.schedule),
    durationMinutes: Math.max(
      0,
      Math.min(
        BUILDER_LIMITS.maxDurationMinutes,
        Math.round(clampNumber(session.durationMinutes, 0, BUILDER_LIMITS.maxDurationMinutes, 0))
      )
    ),
    objectives: String(session.objectives ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    physicalContent: String(session.physicalContent ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    technicalContent: String(session.technicalContent ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    tacticalContent: String(session.tacticalContent ?? '').trim().slice(0, BUILDER_LIMITS.sectionText),
    plannedIntensity: String(session.plannedIntensity ?? '').trim().slice(0, BUILDER_LIMITS.shortField),
    volume: String(session.volume ?? '').trim().slice(0, BUILDER_LIMITS.shortField),
    notes: String(session.notes ?? '').trim().slice(0, BUILDER_LIMITS.notes),
    blocks: sanitizeBlocks(session.blocks),
    referenceDocIds: safeStringList(session.referenceDocIds, BUILDER_LIMITS.maxRefs),
  };
}

function mapDocToNode(id: string, data: Record<string, unknown>): PlanNode {
  const kindCandidate = String(data.nodeKind ?? 'bloque') as PlanNodeKind;
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    teamId: String(data.teamId ?? ''),
    seasonId: String(data.seasonId ?? ''),
    parentId: String(data.parentId ?? ''),
    nodeKind: VALID_NODE_KINDS.has(kindCandidate) ? kindCandidate : 'personalizado',
    customLabel: String(data.customLabel ?? 'Bloque'),
    name: String(data.name ?? ''),
    description: String(data.description ?? ''),
    objectives: String(data.objectives ?? ''),
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    order: clampNumber(data.order, 0, 10000, 0),
    collapsed: Boolean(data.collapsed),
    notes: String(data.notes ?? ''),
    referenceDocIds: safeStringList(data.referenceDocIds, BUILDER_LIMITS.maxRefs),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToMicrocycle(id: string, data: Record<string, unknown>): PlannerMicrocycle {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    teamId: String(data.teamId ?? ''),
    seasonId: String(data.seasonId ?? ''),
    parentNodeId: String(data.parentNodeId ?? ''),
    order: clampNumber(data.order, 0, 10000, 0),
    number: clampNumber(data.number, 0, 1000, 1),
    name: String(data.name ?? ''),
    periodLabel: String(data.periodLabel ?? ''),
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    physicalObjectives: String(data.physicalObjectives ?? ''),
    technicalObjectives: String(data.technicalObjectives ?? ''),
    tacticalObjectives: String(data.tacticalObjectives ?? ''),
    complementaryObjectives: String(data.complementaryObjectives ?? ''),
    loadDistribution: String(data.loadDistribution ?? ''),
    matchInfo: String(data.matchInfo ?? ''),
    notes: String(data.notes ?? ''),
    days: sanitizeDays(data.days),
    referenceDocIds: safeStringList(data.referenceDocIds, BUILDER_LIMITS.maxRefs),
    collapsed: Boolean(data.collapsed),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToSession(id: string, data: Record<string, unknown>): PlannerSession {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    teamId: String(data.teamId ?? ''),
    seasonId: String(data.seasonId ?? ''),
    microcycleId: String(data.microcycleId ?? ''),
    parentNodeId: String(data.parentNodeId ?? ''),
    order: clampNumber(data.order, 0, 10000, 0),
    name: String(data.name ?? ''),
    date: String(data.date ?? ''),
    schedule: String(data.schedule ?? ''),
    durationMinutes: clampNumber(data.durationMinutes, 0, BUILDER_LIMITS.maxDurationMinutes, 0),
    objectives: String(data.objectives ?? ''),
    physicalContent: String(data.physicalContent ?? ''),
    technicalContent: String(data.technicalContent ?? ''),
    tacticalContent: String(data.tacticalContent ?? ''),
    plannedIntensity: String(data.plannedIntensity ?? ''),
    volume: String(data.volume ?? ''),
    notes: String(data.notes ?? ''),
    blocks: sanitizeBlocks(data.blocks),
    referenceDocIds: safeStringList(data.referenceDocIds, BUILDER_LIMITS.maxRefs),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

/* --------------------------------------------------------------------------
 * Almacenamiento local dedicado (IndexedDB + fallback en localStorage)
 * Mantiene completamente intacta la DB de Etapa 1.
 * -------------------------------------------------------------------------- */

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

class LocalBuilderStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB no disponible'));
        return;
      }
      const req = indexedDB.open(BUILDER_DB_NAME, BUILDER_DB_VERSION);
      req.onupgradeneeded = () => {
        const inst = req.result;
        if (!inst.objectStoreNames.contains(STORE_NODES)) {
          inst.createObjectStore(STORE_NODES, { keyPath: 'id' });
        }
        if (!inst.objectStoreNames.contains(STORE_MICROCYCLES)) {
          inst.createObjectStore(STORE_MICROCYCLES, { keyPath: 'id' });
        }
        if (!inst.objectStoreNames.contains(STORE_SESSIONS)) {
          inst.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  private readFallback<T>(key: string): T[] {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  private writeFallback<T>(key: string, items: T[]): void {
    try {
      window.localStorage.setItem(key, JSON.stringify(items));
    } catch {
      // ignorar cuota llena
    }
  }

  async listAll<T extends { id: string }>(storeName: string, fallbackKey: string): Promise<T[]> {
    try {
      const inst = await this.openDb();
      const tx = inst.transaction(storeName, 'readonly');
      const rows = (await requestToPromise(tx.objectStore(storeName).getAll())) as T[];
      return rows ?? [];
    } catch {
      return this.readFallback<T>(fallbackKey);
    }
  }

  async put<T extends { id: string }>(storeName: string, fallbackKey: string, record: T): Promise<void> {
    try {
      const inst = await this.openDb();
      const tx = inst.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      await transactionDone(tx);
    } catch {
      const existing = this.readFallback<T>(fallbackKey).filter((item) => item.id !== record.id);
      this.writeFallback(fallbackKey, [record, ...existing]);
    }
  }

  async remove(storeName: string, fallbackKey: string, id: string): Promise<void> {
    try {
      const inst = await this.openDb();
      const tx = inst.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      await transactionDone(tx);
    } catch {
      const existing = this.readFallback<{ id: string }>(fallbackKey).filter((item) => item.id !== id);
      this.writeFallback(fallbackKey, existing);
    }
  }

  async clearStore(storeName: string, fallbackKey: string): Promise<void> {
    try {
      const inst = await this.openDb();
      const tx = inst.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      await transactionDone(tx);
    } catch {
      // ignore
    }
    try {
      window.localStorage.removeItem(fallbackKey);
    } catch {
      // ignore
    }
  }
}

const localStore = new LocalBuilderStore();

export async function loadLocalBuilderData(): Promise<PlannerBuilderSnapshot> {
  const [nodes, microcycles, sessions] = await Promise.all([
    localStore.listAll<PlanNode>(STORE_NODES, FALLBACK_KEY_NODES),
    localStore.listAll<PlannerMicrocycle>(STORE_MICROCYCLES, FALLBACK_KEY_MICROCYCLES),
    localStore.listAll<PlannerSession>(STORE_SESSIONS, FALLBACK_KEY_SESSIONS),
  ]);
  return {
    nodes: nodes.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es')),
    microcycles: microcycles.sort((a, b) => a.order - b.order || a.number - b.number),
    sessions: sessions.sort(
      (a, b) => a.order - b.order || (a.date || '').localeCompare(b.date || '')
    ),
  };
}

export async function countLocalBuilderRecords(): Promise<number> {
  const data = await loadLocalBuilderData();
  return data.nodes.length + data.microcycles.length + data.sessions.length;
}

export async function loadCloudBuilderData(uid: string): Promise<PlannerBuilderSnapshot> {
  const nodesPath = `users/${uid}/planner_nodes`;
  const microsPath = `users/${uid}/planner_microcycles`;
  const sessionsPath = `users/${uid}/planner_sessions`;

  const [nodesSnap, microsSnap, sessionsSnap] = await Promise.all([
    getDocs(query(collection(db, nodesPath), where('ownerId', '==', uid), limit(300))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, nodesPath)
    ),
    getDocs(query(collection(db, microsPath), where('ownerId', '==', uid), limit(300))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, microsPath)
    ),
    getDocs(query(collection(db, sessionsPath), where('ownerId', '==', uid), limit(500))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, sessionsPath)
    ),
  ]);

  return {
    nodes: nodesSnap.docs
      .map((d) => mapDocToNode(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es')),
    microcycles: microsSnap.docs
      .map((d) => mapDocToMicrocycle(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.order - b.order || a.number - b.number),
    sessions: sessionsSnap.docs
      .map((d) => mapDocToSession(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.order - b.order || (a.date || '').localeCompare(b.date || '')),
  };
}

export async function savePlanNode(
  node: PlanNode,
  cloudUid: string | null,
  isNew: boolean
): Promise<PlanNode> {
  const id = node.id || createBuilderId('node');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (node.ownerId || 'owner-local');
  const payload = sanitizeNodePayload(node, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_nodes/${id}`;
    try {
      if (isNew) {
        await setDoc(doc(db, path), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { ownerId: _ignored, ...mutable } = payload;
        void _ignored;
        await updateDoc(doc(db, path), {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  } else {
    await localStore.put(STORE_NODES, FALLBACK_KEY_NODES, {
      ...payload,
      id,
      createdAt: isNew ? now : node.createdAt || now,
      updatedAt: now,
    });
  }

  return {
    ...payload,
    id,
    createdAt: isNew ? now : node.createdAt || now,
    updatedAt: now,
  };
}

export async function deletePlanNode(nodeId: string, cloudUid: string | null): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_nodes/${nodeId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_NODES, FALLBACK_KEY_NODES, nodeId);
}

export async function savePlannerMicrocycle(
  micro: PlannerMicrocycle,
  cloudUid: string | null,
  isNew: boolean
): Promise<PlannerMicrocycle> {
  const id = micro.id || createBuilderId('micro');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (micro.ownerId || 'owner-local');
  const payload = sanitizeMicrocyclePayload(micro, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_microcycles/${id}`;
    try {
      if (isNew) {
        await setDoc(doc(db, path), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { ownerId: _ignored, ...mutable } = payload;
        void _ignored;
        await updateDoc(doc(db, path), {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  } else {
    await localStore.put(STORE_MICROCYCLES, FALLBACK_KEY_MICROCYCLES, {
      ...payload,
      id,
      createdAt: isNew ? now : micro.createdAt || now,
      updatedAt: now,
    });
  }

  return {
    ...payload,
    id,
    createdAt: isNew ? now : micro.createdAt || now,
    updatedAt: now,
  };
}

export async function deletePlannerMicrocycle(
  microId: string,
  cloudUid: string | null
): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_microcycles/${microId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_MICROCYCLES, FALLBACK_KEY_MICROCYCLES, microId);
}

export async function savePlannerSession(
  session: PlannerSession,
  cloudUid: string | null,
  isNew: boolean
): Promise<PlannerSession> {
  const id = session.id || createBuilderId('sess');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (session.ownerId || 'owner-local');
  const payload = sanitizeSessionPayload(session, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_sessions/${id}`;
    try {
      if (isNew) {
        await setDoc(doc(db, path), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { ownerId: _ignored, ...mutable } = payload;
        void _ignored;
        await updateDoc(doc(db, path), {
          ...mutable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  } else {
    await localStore.put(STORE_SESSIONS, FALLBACK_KEY_SESSIONS, {
      ...payload,
      id,
      createdAt: isNew ? now : session.createdAt || now,
      updatedAt: now,
    });
  }

  return {
    ...payload,
    id,
    createdAt: isNew ? now : session.createdAt || now,
    updatedAt: now,
  };
}

export async function deletePlannerSession(
  sessionId: string,
  cloudUid: string | null
): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_sessions/${sessionId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_SESSIONS, FALLBACK_KEY_SESSIONS, sessionId);
}

/* --------------------------------------------------------------------------
 * Utilidades relacionales seguras (jerarquía, anti-ciclos, duplicación)
 * -------------------------------------------------------------------------- */

export function collectDescendantNodeIds(nodes: PlanNode[], rootId: string): string[] {
  const result: string[] = [];
  const stack = [rootId];
  const visited = new Set<string>([rootId]);
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const node of nodes) {
      if (node.parentId === current && !visited.has(node.id)) {
        visited.add(node.id);
        result.push(node.id);
        stack.push(node.id);
      }
    }
  }
  return result;
}

export function canReparentNode(
  nodes: PlanNode[],
  nodeId: string,
  targetParentId: string
): boolean {
  if (!targetParentId) return true;
  if (nodeId === targetParentId) return false;
  const descendants = new Set(collectDescendantNodeIds(nodes, nodeId));
  return !descendants.has(targetParentId);
}

export function cloneDaysWithNewIds(days: MicrocycleDay[]): MicrocycleDay[] {
  return days.map((d, idx) => ({
    ...d,
    id: createBuilderId('day'),
    order: idx,
  }));
}

export function cloneBlocksWithNewIds(blocks: PlannerSessionBlock[]): PlannerSessionBlock[] {
  return blocks.map((b, bIdx) => ({
    ...b,
    id: createBuilderId('blk'),
    order: bIdx,
    tasks: b.tasks.map((t, tIdx) => ({
      ...t,
      id: createBuilderId('task'),
      order: tIdx,
    })),
  }));
}

export function buildDuplicateSession(
  source: PlannerSession,
  overrides: Partial<PlannerSession> = {}
): PlannerSession {
  const now = new Date().toISOString();
  return {
    ...source,
    id: createBuilderId('sess'),
    name: `${source.name} (copia)`.slice(0, BUILDER_LIMITS.name),
    blocks: cloneBlocksWithNewIds(source.blocks),
    referenceDocIds: [...source.referenceDocIds],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function buildDuplicateMicrocycle(
  source: PlannerMicrocycle,
  nextNumber: number,
  overrides: Partial<PlannerMicrocycle> = {}
): PlannerMicrocycle {
  const now = new Date().toISOString();
  return {
    ...source,
    id: createBuilderId('micro'),
    number: nextNumber,
    name: `${source.name} (copia)`.slice(0, BUILDER_LIMITS.name),
    days: cloneDaysWithNewIds(source.days),
    referenceDocIds: [...source.referenceDocIds],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function buildDuplicateNode(
  source: PlanNode,
  overrides: Partial<PlanNode> = {}
): PlanNode {
  const now = new Date().toISOString();
  return {
    ...source,
    id: createBuilderId('node'),
    name: `${source.name} (copia)`.slice(0, BUILDER_LIMITS.name),
    referenceDocIds: [...source.referenceDocIds],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/**
 * Migración idempotente de registros locales de Etapa 2A hacia Firestore
 * usando sus IDs originales para prevenir duplicados.
 */
export async function migrateLocalBuilderToCloud(uid: string): Promise<{
  nodes: number;
  microcycles: number;
  sessions: number;
}> {
  const local = await loadLocalBuilderData();
  const cloud = await loadCloudBuilderData(uid);

  const cloudNodeIds = new Set(cloud.nodes.map((n) => n.id));
  const cloudMicroIds = new Set(cloud.microcycles.map((m) => m.id));
  const cloudSessionIds = new Set(cloud.sessions.map((s) => s.id));

  let migratedNodes = 0;
  for (const node of local.nodes) {
    if (cloudNodeIds.has(node.id)) continue;
    await savePlanNode(node, uid, true);
    migratedNodes += 1;
  }

  let migratedMicrocycles = 0;
  for (const micro of local.microcycles) {
    if (cloudMicroIds.has(micro.id)) continue;
    await savePlannerMicrocycle(micro, uid, true);
    migratedMicrocycles += 1;
  }

  let migratedSessions = 0;
  for (const session of local.sessions) {
    if (cloudSessionIds.has(session.id)) continue;
    await savePlannerSession(session, uid, true);
    migratedSessions += 1;
  }

  await Promise.all([
    localStore.clearStore(STORE_NODES, FALLBACK_KEY_NODES),
    localStore.clearStore(STORE_MICROCYCLES, FALLBACK_KEY_MICROCYCLES),
    localStore.clearStore(STORE_SESSIONS, FALLBACK_KEY_SESSIONS),
  ]);

  return {
    nodes: migratedNodes,
    microcycles: migratedMicrocycles,
    sessions: migratedSessions,
  };
}
