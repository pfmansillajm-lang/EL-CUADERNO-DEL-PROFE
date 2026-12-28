export type DriveApiErrorCode =
  | 'TOKEN_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'UNSUPPORTED_DOC'
  | 'NETWORK_ERROR'
  | 'API_ERROR';

export class DriveApiError extends Error {
  code: DriveApiErrorCode;
  status: number | null;

  constructor(code: DriveApiErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = 'DriveApiError';
    this.code = code;
    this.status = status;
  }
}

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
export const DRIVE_GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
export const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
export const APP_DRIVE_FOLDER_NAME = 'ENTRENADOR 360 - Biblioteca';

export const DRIVE_SUPPORTED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
  'text/markdown',
  'text/csv',
  DRIVE_GOOGLE_DOC_MIME,
]);

export const DRIVE_SUPPORTED_EXTENSIONS = new Set<string>([
  '.pdf',
  '.docx',
  '.doc',
  '.txt',
  '.md',
  '.markdown',
  '.csv',
]);

export interface DriveEntry {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  md5Checksum?: string;
  webViewLink?: string;
  parents?: string[];
  iconLink?: string;
  trashed?: boolean;
  canDownload?: boolean;
  ownedByMe?: boolean;
  shared?: boolean;
  shortcutTargetId?: string;
  shortcutTargetMimeType?: string;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_FIELDS =
  'nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,parents,iconLink,trashed,ownedByMe,shared,capabilities(canDownload),shortcutDetails(targetId,targetMimeType))';

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function isDriveFolder(entry: DriveEntry): boolean {
  return entry.mimeType === DRIVE_FOLDER_MIME;
}

export function isDriveGoogleDoc(entry: DriveEntry): boolean {
  return entry.mimeType === DRIVE_GOOGLE_DOC_MIME;
}

export function isDriveLegacyDoc(entry: DriveEntry): boolean {
  return (
    entry.mimeType === 'application/msword' ||
    getExtension(entry.name) === '.doc'
  );
}

export function isDriveShortcut(entry: DriveEntry): boolean {
  return entry.mimeType === DRIVE_SHORTCUT_MIME;
}

export function isSupportedDriveFile(entry: DriveEntry): boolean {
  if (isDriveFolder(entry)) return false;
  if (isDriveShortcut(entry)) {
    const targetMime = entry.shortcutTargetMimeType ?? '';
    if (!targetMime || targetMime === DRIVE_FOLDER_MIME) return false;
    return DRIVE_SUPPORTED_MIME_TYPES.has(targetMime) || targetMime.startsWith('text/');
  }
  if (DRIVE_SUPPORTED_MIME_TYPES.has(entry.mimeType)) return true;
  if (entry.mimeType.startsWith('text/')) return true;
  return DRIVE_SUPPORTED_EXTENSIONS.has(getExtension(entry.name));
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function mapRawDriveFile(raw: Record<string, unknown>): DriveEntry {
  const capabilities = (raw.capabilities ?? {}) as { canDownload?: boolean };
  const shortcut = (raw.shortcutDetails ?? {}) as { targetId?: string; targetMimeType?: string };
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Sin nombre'),
    mimeType: String(raw.mimeType ?? 'application/octet-stream'),
    sizeBytes: raw.size ? Number(raw.size) : 0,
    modifiedTime: String(raw.modifiedTime ?? ''),
    md5Checksum: typeof raw.md5Checksum === 'string' ? raw.md5Checksum : undefined,
    webViewLink: typeof raw.webViewLink === 'string' ? raw.webViewLink : undefined,
    parents: Array.isArray(raw.parents) ? raw.parents.map(String) : undefined,
    iconLink: typeof raw.iconLink === 'string' ? raw.iconLink : undefined,
    trashed: Boolean(raw.trashed),
    canDownload: typeof capabilities.canDownload === 'boolean' ? capabilities.canDownload : undefined,
    ownedByMe: typeof raw.ownedByMe === 'boolean' ? raw.ownedByMe : undefined,
    shared: typeof raw.shared === 'boolean' ? raw.shared : undefined,
    shortcutTargetId: typeof shortcut.targetId === 'string' ? shortcut.targetId : undefined,
    shortcutTargetMimeType:
      typeof shortcut.targetMimeType === 'string' ? shortcut.targetMimeType : undefined,
  };
}

async function driveFetch(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  if (!accessToken) {
    throw new DriveApiError(
      'TOKEN_EXPIRED',
      'La autorización de Google Drive no está activa. Volvé a autorizar tu cuenta personal.',
      401
    );
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    throw new DriveApiError(
      'NETWORK_ERROR',
      `No se pudo contactar a Google Drive. Revisá tu conexión a internet.${detail ? ` (${detail})` : ''}`
    );
  }

  if (res.status === 401) {
    throw new DriveApiError(
      'TOKEN_EXPIRED',
      'La autorización de Google Drive venció. Tocá "Renovar autorización" para reconectar tu cuenta personal.',
      401
    );
  }

  if (res.status === 403) {
    let reason = '';
    try {
      const text = await res.text();
      if (text.includes('accessNotConfigured') || text.includes('has not been used')) {
        reason =
          ' Google Drive API no está habilitada todavía en el proyecto de Google Cloud.';
      }
    } catch {
      // ignore body parse failure
    }
    throw new DriveApiError(
      'FORBIDDEN',
      `Google Drive denegó el acceso a este recurso o permiso.${reason}`,
      403
    );
  }

  if (res.status === 404) {
    throw new DriveApiError(
      'NOT_FOUND',
      'El archivo o carpeta ya no existe en tu Google Drive (puede haber sido movido o eliminado).',
      404
    );
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message ?? '';
    } catch {
      // ignore
    }
    throw new DriveApiError(
      'API_ERROR',
      detail
        ? `Error de Google Drive (${res.status}): ${detail}`
        : `Google Drive respondió con error HTTP ${res.status}.`,
      res.status
    );
  }

  return res;
}

export async function listDriveEntries(params: {
  accessToken: string;
  folderId?: string;
  search?: string;
  pageToken?: string;
  pageSize?: number;
}): Promise<{ entries: DriveEntry[]; nextPageToken: string | null }> {
  const clauses: string[] = ['trashed = false'];
  const trimmedSearch = params.search?.trim();

  if (trimmedSearch) {
    clauses.push(`name contains '${escapeDriveQueryValue(trimmedSearch)}'`);
  } else {
    const parentId = params.folderId || 'root';
    clauses.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }

  const query = new URLSearchParams({
    q: clauses.join(' and '),
    fields: DRIVE_FIELDS,
    orderBy: 'folder,name_natural',
    pageSize: String(params.pageSize ?? 50),
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  if (params.pageToken) {
    query.set('pageToken', params.pageToken);
  }

  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?${query.toString()}`,
    params.accessToken
  );
  const data = (await res.json()) as {
    files?: Array<Record<string, unknown>>;
    nextPageToken?: string;
  };

  const entries = (data.files ?? [])
    .map(mapRawDriveFile)
    .filter((entry) => isDriveFolder(entry) || isSupportedDriveFile(entry));

  return {
    entries,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function listAllFilesInDriveFolder(params: {
  accessToken: string;
  folderId: string;
  maxFiles?: number;
}): Promise<DriveEntry[]> {
  const maxFiles = params.maxFiles ?? 120;
  const collected: DriveEntry[] = [];
  const queue: string[] = [params.folderId];
  const visited = new Set<string>();

  while (queue.length > 0 && collected.length < maxFiles) {
    const currentFolder = queue.shift()!;
    if (visited.has(currentFolder)) continue;
    visited.add(currentFolder);

    let pageToken: string | undefined;
    do {
      const { entries, nextPageToken } = await listDriveEntries({
        accessToken: params.accessToken,
        folderId: currentFolder,
        pageToken,
        pageSize: 100,
      });
      for (const entry of entries) {
        if (isDriveFolder(entry)) {
          queue.push(entry.id);
        } else if (isSupportedDriveFile(entry)) {
          collected.push(entry);
          if (collected.length >= maxFiles) break;
        }
      }
      pageToken = nextPageToken ?? undefined;
    } while (pageToken && collected.length < maxFiles);
  }

  return collected;
}

export async function getDriveFileMetadata(params: {
  accessToken: string;
  fileId: string;
}): Promise<DriveEntry> {
  const fields =
    'id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,parents,iconLink,trashed,ownedByMe,shared,capabilities(canDownload),shortcutDetails(targetId,targetMimeType)';
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(params.fileId)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
    params.accessToken
  );
  const data = (await res.json()) as Record<string, unknown>;
  const entry = mapRawDriveFile(data);
  if (isDriveShortcut(entry) && entry.shortcutTargetId) {
    return getDriveFileMetadata({
      accessToken: params.accessToken,
      fileId: entry.shortcutTargetId,
    });
  }
  return entry;
}

export async function downloadDriveFileAsFile(params: {
  accessToken: string;
  entry: DriveEntry;
}): Promise<{ file: File; exportedAs?: 'pdf' | 'txt' }> {
  const { entry, accessToken } = params;

  if (isDriveGoogleDoc(entry)) {
    // Primero exportamos como PDF para conservar numeración de páginas reales
    try {
      const res = await driveFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(entry.id)}/export?mimeType=${encodeURIComponent('application/pdf')}`,
        accessToken
      );
      const blob = await res.blob();
      const pdfName = entry.name.toLowerCase().endsWith('.pdf')
        ? entry.name
        : `${entry.name}.pdf`;
      return {
        file: new File([blob], pdfName, { type: 'application/pdf' }),
        exportedAs: 'pdf',
      };
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') throw err;
      const res = await driveFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(entry.id)}/export?mimeType=${encodeURIComponent('text/plain')}`,
        accessToken
      );
      const blob = await res.blob();
      const txtName = entry.name.toLowerCase().endsWith('.txt')
        ? entry.name
        : `${entry.name}.txt`;
      return {
        file: new File([blob], txtName, { type: 'text/plain' }),
        exportedAs: 'txt',
      };
    }
  }

  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(entry.id)}?alt=media`,
    accessToken
  );
  const blob = await res.blob();
  const safeMime = entry.mimeType || blob.type || 'application/octet-stream';
  return {
    file: new File([blob], entry.name, { type: safeMime }),
  };
}

export async function ensureAppDriveFolder(params: {
  accessToken: string;
  folderName?: string;
}): Promise<DriveEntry> {
  const folderName = params.folderName || APP_DRIVE_FOLDER_NAME;
  const query = new URLSearchParams({
    q: `mimeType = '${DRIVE_FOLDER_MIME}' and name = '${escapeDriveQueryValue(folderName)}' and trashed = false`,
    fields: DRIVE_FIELDS,
    pageSize: '10',
  });

  const searchRes = await driveFetch(
    `${DRIVE_API_BASE}/files?${query.toString()}`,
    params.accessToken
  );
  const searchData = (await searchRes.json()) as {
    files?: Array<Record<string, unknown>>;
  };
  if (searchData.files && searchData.files.length > 0) {
    return mapRawDriveFile(searchData.files[0]);
  }

  const createRes = await driveFetch(
    `${DRIVE_API_BASE}/files?fields=${encodeURIComponent('id,name,mimeType,modifiedTime,webViewLink')}`,
    params.accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: DRIVE_FOLDER_MIME,
      }),
    }
  );
  const created = (await createRes.json()) as Record<string, unknown>;
  return mapRawDriveFile(created);
}

export async function uploadFileToDrive(params: {
  accessToken: string;
  file: File;
  folderId?: string;
}): Promise<DriveEntry> {
  const metadata: Record<string, unknown> = {
    name: params.file.name,
  };
  if (params.folderId) {
    metadata.parents = [params.folderId];
  }

  const boundary = `entrenador360-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
  const fileHeader = `--${boundary}\r\nContent-Type: ${params.file.type || 'application/octet-stream'}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([metaPart, fileHeader, params.file, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const fields = 'id,name,mimeType,size,modifiedTime,md5Checksum,webViewLink,parents';
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${encodeURIComponent(fields)}`,
    params.accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    }
  );
  const uploaded = (await res.json()) as Record<string, unknown>;
  return mapRawDriveFile(uploaded);
}
