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
  Category,
  Club,
  Season,
  SeasonPhase,
  SeasonStage,
  SeasonStageKind,
  Team,
  TeamLevel,
  TeamModality,
} from '../types/domain';
import { db, handleFirestoreError, OperationType } from './firebaseClient';

const DB_NAME = 'entrenador360_planner_db';
const DB_VERSION = 1;

const STORE_CLUBS = 'clubs';
const STORE_CATEGORIES = 'categories';
const STORE_TEAMS = 'teams';
const STORE_SEASONS = 'seasons';

const FALLBACK_KEY_CLUBS = 'entrenador360.planner.clubs.v1';
const FALLBACK_KEY_CATEGORIES = 'entrenador360.planner.categories.v1';
const FALLBACK_KEY_TEAMS = 'entrenador360.planner.teams.v1';
const FALLBACK_KEY_SEASONS = 'entrenador360.planner.seasons.v1';

export const PLANNER_LIMITS = {
  clubName: 160,
  clubShortName: 40,
  logoUrl: 60_000,
  locality: 120,
  province: 120,
  address: 240,
  sport: 80,
  notes: 4000,
  categoryName: 120,
  ageRange: 80,
  categoryNotes: 1000,
  teamName: 160,
  levelDetail: 120,
  coachingStaff: 600,
  maxPlayers: 200,
  seasonName: 180,
  periodLabel: 80,
  date: 20,
  competitions: 2000,
  maxStages: 30,
  stageName: 120,
  stageObjective: 600,
} as const;

const VALID_MODALITIES = new Set<TeamModality>(['futbol-11', 'futbol-7', 'futbol-5']);
const VALID_LEVELS = new Set<TeamLevel>(['formativo', 'amateur', 'competitivo', 'otro']);
const VALID_PHASES = new Set<SeasonPhase>(['pretemporada', 'competencia', 'transicion']);
const VALID_STAGE_KINDS = new Set<SeasonStageKind>([
  'pretemporada',
  'competencia',
  'transicion',
  'receso',
  'otro',
]);

export function createPlannerId(prefix: 'club' | 'cat' | 'team' | 'season' | 'stage'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isValidLogoUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (value.length > PLANNER_LIMITS.logoUrl) return false;
  if (/^https?:\/\//i.test(value)) return true;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

export async function compressClubLogoToDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
    throw new Error('Formato de imagen no compatible. Usá PNG, JPG o WebP.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('La imagen supera el tamaño máximo de 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const maxDim = 160;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxDim) * scale));
    const height = Math.max(1, Math.round((img.height || maxDim) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la imagen en este navegador.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const mimeOut = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    let dataUrl = canvas.toDataURL(mimeOut, 0.8);
    if (dataUrl.length > 55_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (dataUrl.length > 55_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    }
    if (dataUrl.length > PLANNER_LIMITS.logoUrl) {
      throw new Error(
        'La imagen sigue siendo demasiado pesada tras optimizarla. Probá con un escudo más liviano o una URL https://.'
      );
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

function sanitizeStages(raw: unknown): SeasonStage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, PLANNER_LIMITS.maxStages)
    .map((item, idx) => {
      const kindCandidate = String(item.kind ?? 'pretemporada') as SeasonStageKind;
      return {
        id: String(item.id || createPlannerId('stage')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || `stage-${idx + 1}`,
        name: String(item.name ?? '').trim().slice(0, PLANNER_LIMITS.stageName) || `Etapa ${idx + 1}`,
        kind: VALID_STAGE_KINDS.has(kindCandidate) ? kindCandidate : 'otro',
        startDate: String(item.startDate ?? '').trim().slice(0, PLANNER_LIMITS.date),
        endDate: String(item.endDate ?? '').trim().slice(0, PLANNER_LIMITS.date),
        objective: String(item.objective ?? '').trim().slice(0, PLANNER_LIMITS.stageObjective),
        order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : idx,
      };
    })
    .sort((a, b) => a.order - b.order)
    .map((stage, idx) => ({ ...stage, order: idx }));
}

function sanitizeClubPayload(club: Club, ownerId: string) {
  const logoCandidate = String(club.logoUrl ?? '').trim();
  const safeLogo = isValidLogoUrl(logoCandidate) ? logoCandidate : '';
  return {
    ownerId,
    name: String(club.name ?? '').trim().slice(0, PLANNER_LIMITS.clubName),
    shortName: String(club.shortName ?? '').trim().slice(0, PLANNER_LIMITS.clubShortName),
    logoUrl: safeLogo,
    locality: String(club.locality ?? '').trim().slice(0, PLANNER_LIMITS.locality),
    province: String(club.province ?? '').trim().slice(0, PLANNER_LIMITS.province),
    address: String(club.address ?? '').trim().slice(0, PLANNER_LIMITS.address),
    sport: String(club.sport ?? '').trim().slice(0, PLANNER_LIMITS.sport) || 'Fútbol',
    notes: String(club.notes ?? '').trim().slice(0, PLANNER_LIMITS.notes),
    active: Boolean(club.active),
    archived: Boolean(club.archived),
  };
}

function sanitizeCategoryPayload(category: Category, ownerId: string) {
  const rawClubId = String(category.clubId ?? '').trim();
  const safeClubId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawClubId) ? rawClubId : '';
  return {
    ownerId,
    clubId: safeClubId,
    name: String(category.name ?? '').trim().slice(0, PLANNER_LIMITS.categoryName),
    ageRange: String(category.ageRange ?? '').trim().slice(0, PLANNER_LIMITS.ageRange),
    notes: String(category.notes ?? '').trim().slice(0, PLANNER_LIMITS.categoryNotes),
    isCustom: Boolean(category.isCustom),
  };
}

function sanitizeTeamPayload(team: Team, ownerId: string) {
  const modality: TeamModality = VALID_MODALITIES.has(team.modality) ? team.modality : 'futbol-11';
  const level: TeamLevel = VALID_LEVELS.has(team.level) ? team.level : 'amateur';
  const rawPlayers = Number(team.approxPlayers ?? 0);
  const approxPlayers = Number.isFinite(rawPlayers)
    ? Math.max(0, Math.min(PLANNER_LIMITS.maxPlayers, Math.round(rawPlayers)))
    : 0;
  return {
    ownerId,
    clubId: String(team.clubId ?? '').trim().slice(0, 128),
    categoryId: String(team.categoryId ?? '').trim().slice(0, 128),
    categoryName: String(team.categoryName ?? '').trim().slice(0, PLANNER_LIMITS.categoryName) || 'Sin categoría',
    name: String(team.name ?? '').trim().slice(0, PLANNER_LIMITS.teamName),
    birthYearOrAgeRange: String(team.birthYearOrAgeRange ?? '').trim().slice(0, PLANNER_LIMITS.ageRange),
    modality,
    level,
    levelDetail: String(team.levelDetail ?? '').trim().slice(0, PLANNER_LIMITS.levelDetail),
    coachingStaff: String(team.coachingStaff ?? '').trim().slice(0, PLANNER_LIMITS.coachingStaff),
    approxPlayers,
    notes: String(team.notes ?? '').trim().slice(0, PLANNER_LIMITS.notes),
    archived: Boolean(team.archived),
  };
}

function sanitizeSeasonPayload(season: Season, ownerId: string) {
  const phase: SeasonPhase = VALID_PHASES.has(season.phase) ? season.phase : 'pretemporada';
  return {
    ownerId,
    clubId: String(season.clubId ?? '').trim().slice(0, 128),
    teamId: String(season.teamId ?? '').trim().slice(0, 128),
    categoryId: String(season.categoryId ?? '').trim().slice(0, 128),
    name: String(season.name ?? '').trim().slice(0, PLANNER_LIMITS.seasonName),
    periodLabel: String(season.periodLabel ?? '').trim().slice(0, PLANNER_LIMITS.periodLabel),
    phase,
    startDate: String(season.startDate ?? '').trim().slice(0, PLANNER_LIMITS.date),
    endDate: String(season.endDate ?? '').trim().slice(0, PLANNER_LIMITS.date),
    generalObjectives: String(season.generalObjectives ?? '').trim().slice(0, PLANNER_LIMITS.notes),
    competitions: String(season.competitions ?? '').trim().slice(0, PLANNER_LIMITS.competitions),
    stages: sanitizeStages(season.stages),
    notes: String(season.notes ?? '').trim().slice(0, PLANNER_LIMITS.notes),
    archived: Boolean(season.archived),
  };
}

function mapDocToClub(id: string, data: Record<string, unknown>): Club {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    name: String(data.name ?? ''),
    shortName: String(data.shortName ?? ''),
    logoUrl: String(data.logoUrl ?? ''),
    locality: String(data.locality ?? ''),
    province: String(data.province ?? ''),
    address: String(data.address ?? ''),
    sport: String(data.sport ?? 'Fútbol'),
    notes: String(data.notes ?? ''),
    active: data.active !== false,
    archived: Boolean(data.archived),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToCategory(id: string, data: Record<string, unknown>): Category {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    name: String(data.name ?? ''),
    ageRange: String(data.ageRange ?? ''),
    notes: String(data.notes ?? ''),
    isCustom: data.isCustom !== false,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToTeam(id: string, data: Record<string, unknown>): Team {
  const modalityCandidate = String(data.modality ?? 'futbol-11') as TeamModality;
  const levelCandidate = String(data.level ?? 'amateur') as TeamLevel;
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    categoryId: String(data.categoryId ?? ''),
    categoryName: String(data.categoryName ?? ''),
    name: String(data.name ?? ''),
    birthYearOrAgeRange: String(data.birthYearOrAgeRange ?? ''),
    modality: VALID_MODALITIES.has(modalityCandidate) ? modalityCandidate : 'futbol-11',
    level: VALID_LEVELS.has(levelCandidate) ? levelCandidate : 'amateur',
    levelDetail: String(data.levelDetail ?? ''),
    coachingStaff: String(data.coachingStaff ?? ''),
    approxPlayers: Math.max(0, Number(data.approxPlayers ?? 0) || 0),
    notes: String(data.notes ?? ''),
    archived: Boolean(data.archived),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToSeason(id: string, data: Record<string, unknown>): Season {
  const phaseCandidate = String(data.phase ?? 'pretemporada') as SeasonPhase;
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    clubId: String(data.clubId ?? ''),
    teamId: String(data.teamId ?? ''),
    categoryId: String(data.categoryId ?? ''),
    name: String(data.name ?? ''),
    periodLabel: String(data.periodLabel ?? ''),
    phase: VALID_PHASES.has(phaseCandidate) ? phaseCandidate : 'pretemporada',
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    generalObjectives: String(data.generalObjectives ?? ''),
    competitions: String(data.competitions ?? ''),
    stages: sanitizeStages(data.stages),
    notes: String(data.notes ?? ''),
    archived: Boolean(data.archived),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

/* --------------------------------------------------------------------------
 * Almacenamiento local (IndexedDB con respaldo en localStorage)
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

class LocalPlannerStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB no disponible'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(STORE_CLUBS)) {
          dbInst.createObjectStore(STORE_CLUBS, { keyPath: 'id' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_CATEGORIES)) {
          dbInst.createObjectStore(STORE_CATEGORIES, { keyPath: 'id' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_TEAMS)) {
          dbInst.createObjectStore(STORE_TEAMS, { keyPath: 'id' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_SEASONS)) {
          dbInst.createObjectStore(STORE_SEASONS, { keyPath: 'id' });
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
      // ignorar si la cuota de localStorage está llena
    }
  }

  async listAll<T extends { id: string }>(storeName: string, fallbackKey: string): Promise<T[]> {
    try {
      const dbInst = await this.openDb();
      const tx = dbInst.transaction(storeName, 'readonly');
      const rows = (await requestToPromise(tx.objectStore(storeName).getAll())) as T[];
      return rows ?? [];
    } catch {
      return this.readFallback<T>(fallbackKey);
    }
  }

  async put<T extends { id: string }>(storeName: string, fallbackKey: string, record: T): Promise<void> {
    try {
      const dbInst = await this.openDb();
      const tx = dbInst.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(record);
      await transactionDone(tx);
    } catch {
      const existing = this.readFallback<T>(fallbackKey).filter((item) => item.id !== record.id);
      this.writeFallback(fallbackKey, [record, ...existing]);
    }
  }

  async remove(storeName: string, fallbackKey: string, id: string): Promise<void> {
    try {
      const dbInst = await this.openDb();
      const tx = dbInst.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      await transactionDone(tx);
    } catch {
      const existing = this.readFallback<{ id: string }>(fallbackKey).filter((item) => item.id !== id);
      this.writeFallback(fallbackKey, existing);
    }
  }

  async clearStore(storeName: string, fallbackKey: string): Promise<void> {
    try {
      const dbInst = await this.openDb();
      const tx = dbInst.transaction(storeName, 'readwrite');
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

const localStore = new LocalPlannerStore();

export interface PlannerSnapshot {
  clubs: Club[];
  categories: Category[];
  teams: Team[];
  seasons: Season[];
}

export async function loadLocalPlannerData(): Promise<PlannerSnapshot> {
  const [clubs, categories, teams, seasons] = await Promise.all([
    localStore.listAll<Club>(STORE_CLUBS, FALLBACK_KEY_CLUBS),
    localStore.listAll<Category>(STORE_CATEGORIES, FALLBACK_KEY_CATEGORIES),
    localStore.listAll<Team>(STORE_TEAMS, FALLBACK_KEY_TEAMS),
    localStore.listAll<Season>(STORE_SEASONS, FALLBACK_KEY_SEASONS),
  ]);
  return {
    clubs: clubs.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    categories: categories.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    teams: teams.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    seasons: seasons.sort((a, b) => (b.startDate || b.createdAt).localeCompare(a.startDate || a.createdAt)),
  };
}

export async function countLocalPlannerRecords(): Promise<number> {
  const data = await loadLocalPlannerData();
  return data.clubs.length + data.categories.length + data.teams.length + data.seasons.length;
}

export async function loadCloudPlannerData(uid: string): Promise<PlannerSnapshot> {
  const clubsPath = `users/${uid}/planner_clubs`;
  const catsPath = `users/${uid}/planner_categories`;
  const teamsPath = `users/${uid}/planner_teams`;
  const seasonsPath = `users/${uid}/planner_seasons`;

  const [clubsSnap, catsSnap, teamsSnap, seasonsSnap] = await Promise.all([
    getDocs(query(collection(db, clubsPath), where('ownerId', '==', uid), limit(100))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, clubsPath)
    ),
    getDocs(query(collection(db, catsPath), where('ownerId', '==', uid), limit(150))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, catsPath)
    ),
    getDocs(query(collection(db, teamsPath), where('ownerId', '==', uid), limit(200))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, teamsPath)
    ),
    getDocs(query(collection(db, seasonsPath), where('ownerId', '==', uid), limit(200))).catch((e) =>
      handleFirestoreError(e, OperationType.LIST, seasonsPath)
    ),
  ]);

  return {
    clubs: clubsSnap.docs
      .map((d) => mapDocToClub(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    categories: catsSnap.docs
      .map((d) => mapDocToCategory(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    teams: teamsSnap.docs
      .map((d) => mapDocToTeam(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    seasons: seasonsSnap.docs
      .map((d) => mapDocToSeason(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.startDate || b.createdAt).localeCompare(a.startDate || a.createdAt)),
  };
}

export async function savePlannerClub(
  club: Club,
  cloudUid: string | null,
  isNew: boolean
): Promise<Club> {
  const id = club.id || createPlannerId('club');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (club.ownerId || 'owner-local');
  const payload = sanitizeClubPayload(club, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_clubs/${id}`;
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
    return {
      ...payload,
      id,
      createdAt: isNew ? now : club.createdAt || now,
      updatedAt: now,
    };
  }

  const record: Club = {
    ...payload,
    id,
    createdAt: isNew ? now : club.createdAt || now,
    updatedAt: now,
  };
  await localStore.put(STORE_CLUBS, FALLBACK_KEY_CLUBS, record);
  return record;
}

export async function deletePlannerClub(clubId: string, cloudUid: string | null): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_clubs/${clubId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_CLUBS, FALLBACK_KEY_CLUBS, clubId);
}

export async function savePlannerCategory(
  category: Category,
  cloudUid: string | null,
  isNew: boolean
): Promise<Category> {
  const id = category.id || createPlannerId('cat');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (category.ownerId || 'owner-local');
  const payload = sanitizeCategoryPayload(category, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_categories/${id}`;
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
    return {
      ...payload,
      id,
      createdAt: isNew ? now : category.createdAt || now,
      updatedAt: now,
    };
  }

  const record: Category = {
    ...payload,
    id,
    createdAt: isNew ? now : category.createdAt || now,
    updatedAt: now,
  };
  await localStore.put(STORE_CATEGORIES, FALLBACK_KEY_CATEGORIES, record);
  return record;
}

export async function deletePlannerCategory(categoryId: string, cloudUid: string | null): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_categories/${categoryId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_CATEGORIES, FALLBACK_KEY_CATEGORIES, categoryId);
}

export async function savePlannerTeam(
  team: Team,
  cloudUid: string | null,
  isNew: boolean
): Promise<Team> {
  const id = team.id || createPlannerId('team');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (team.ownerId || 'owner-local');
  const payload = sanitizeTeamPayload(team, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_teams/${id}`;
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
    return {
      ...payload,
      id,
      createdAt: isNew ? now : team.createdAt || now,
      updatedAt: now,
    };
  }

  const record: Team = {
    ...payload,
    id,
    createdAt: isNew ? now : team.createdAt || now,
    updatedAt: now,
  };
  await localStore.put(STORE_TEAMS, FALLBACK_KEY_TEAMS, record);
  return record;
}

export async function deletePlannerTeam(teamId: string, cloudUid: string | null): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_teams/${teamId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_TEAMS, FALLBACK_KEY_TEAMS, teamId);
}

export async function savePlannerSeason(
  season: Season,
  cloudUid: string | null,
  isNew: boolean
): Promise<Season> {
  const id = season.id || createPlannerId('season');
  const now = new Date().toISOString();
  const ownerId = cloudUid ?? (season.ownerId || 'owner-local');
  const payload = sanitizeSeasonPayload(season, ownerId);

  if (cloudUid) {
    const path = `users/${cloudUid}/planner_seasons/${id}`;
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
    return {
      ...payload,
      id,
      createdAt: isNew ? now : season.createdAt || now,
      updatedAt: now,
    };
  }

  const record: Season = {
    ...payload,
    id,
    createdAt: isNew ? now : season.createdAt || now,
    updatedAt: now,
  };
  await localStore.put(STORE_SEASONS, FALLBACK_KEY_SEASONS, record);
  return record;
}

export async function deletePlannerSeason(seasonId: string, cloudUid: string | null): Promise<void> {
  if (cloudUid) {
    const path = `users/${cloudUid}/planner_seasons/${seasonId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  await localStore.remove(STORE_SEASONS, FALLBACK_KEY_SEASONS, seasonId);
}

/**
 * Migra de forma idempotente registros creados en modo local hacia Firestore
 * usando sus mismos IDs para evitar duplicaciones, y limpia el almacenamiento
 * local únicamente tras confirmar la sincronización completa.
 */
export async function migrateLocalPlannerToCloud(uid: string): Promise<{
  clubs: number;
  categories: number;
  teams: number;
  seasons: number;
}> {
  const local = await loadLocalPlannerData();
  const cloud = await loadCloudPlannerData(uid);

  const cloudClubIds = new Set(cloud.clubs.map((c) => c.id));
  const cloudCatIds = new Set(cloud.categories.map((c) => c.id));
  const cloudTeamIds = new Set(cloud.teams.map((t) => t.id));
  const cloudSeasonIds = new Set(cloud.seasons.map((s) => s.id));

  let migratedClubs = 0;
  for (const club of local.clubs) {
    if (cloudClubIds.has(club.id)) continue;
    await savePlannerClub(club, uid, true);
    migratedClubs += 1;
  }

  let migratedCategories = 0;
  for (const cat of local.categories) {
    if (cloudCatIds.has(cat.id)) continue;
    await savePlannerCategory(cat, uid, true);
    migratedCategories += 1;
  }

  let migratedTeams = 0;
  for (const team of local.teams) {
    if (cloudTeamIds.has(team.id)) continue;
    await savePlannerTeam(team, uid, true);
    migratedTeams += 1;
  }

  let migratedSeasons = 0;
  for (const season of local.seasons) {
    if (cloudSeasonIds.has(season.id)) continue;
    await savePlannerSeason(season, uid, true);
    migratedSeasons += 1;
  }

  await Promise.all([
    localStore.clearStore(STORE_CLUBS, FALLBACK_KEY_CLUBS),
    localStore.clearStore(STORE_CATEGORIES, FALLBACK_KEY_CATEGORIES),
    localStore.clearStore(STORE_TEAMS, FALLBACK_KEY_TEAMS),
    localStore.clearStore(STORE_SEASONS, FALLBACK_KEY_SEASONS),
  ]);

  return {
    clubs: migratedClubs,
    categories: migratedCategories,
    teams: migratedTeams,
    seasons: migratedSeasons,
  };
}
