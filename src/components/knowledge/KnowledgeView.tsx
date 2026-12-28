import { useCallback, useEffect, useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cloud,
  CloudUpload,
  FolderCog,
  FolderOpen,
  Link2,
  Loader2,
  NotebookPen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CoachProfile, RouteId } from '../../types/domain';
import {
  ALL_SUBTYPE_LABELS,
  KNOWLEDGE_GROUP_LABELS,
  KnowledgeAiQueryResponse,
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeFolder,
  KnowledgeGroup,
  KnowledgeQueryHistoryEntry,
  KnowledgeQueryMode,
  PlanningBibliographySelection,
} from '../../types/knowledge';
import { knowledgeRepository } from '../../services/knowledgeRepository';
import {
  deleteCloudSelection,
  listCloudCategories,
  listCloudDocuments,
  listCloudFolders,
  listCloudSelections,
  migrateLocalDocsToCloud,
  saveCloudSelection,
} from '../../services/cloudKnowledgeRepository';
import {
  clearQueryHistory,
  deleteQueryHistoryEntry,
  listQueryHistory,
  saveQueryHistoryEntry,
} from '../../services/queryHistoryRepository';
import {
  signInWithGoogleDrive,
  subscribeGoogleAuth,
  testFirestoreConnection,
} from '../../services/firebaseClient';
import { GoogleDriveBrowserModal } from './GoogleDriveBrowserModal';
import { GoogleDriveConnectCard } from './GoogleDriveConnectCard';
import { KnowledgeAiPanel } from './KnowledgeAiPanel';
import { KnowledgeDocDetailView } from './KnowledgeDocDetailView';
import { KnowledgeFolderCategoryModal } from './KnowledgeFolderCategoryModal';
import { ImportModalMode, KnowledgeImportModal } from './KnowledgeImportModal';
import { KnowledgeQueryHistoryPanel } from './KnowledgeQueryHistoryPanel';
import { getDocumentIndexStatus } from '../../services/knowledgeUrlHelper';

interface KnowledgeViewProps {
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

function getFolderPath(folderId: string | null, folders: KnowledgeFolder[]): string {
  if (!folderId) return '';
  const parts: string[] = [];
  let curr = folders.find((f) => f.id === folderId);
  let guard = 0;
  while (curr && guard < 6) {
    parts.unshift(curr.name);
    curr = curr.parentId ? folders.find((f) => f.id === curr!.parentId) : undefined;
    guard += 1;
  }
  return parts.join(' / ');
}

function collectFolderAndDescendants(
  rootId: string,
  folders: KnowledgeFolder[]
): Set<string> {
  const result = new Set<string>([rootId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const f of folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        expanded = true;
      }
    }
  }
  return result;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function KnowledgeView({ profile, onNavigate }: KnowledgeViewProps) {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [selections, setSelections] = useState<PlanningBibliographySelection[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Google Auth & Drive cloud sync state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [showDriveBrowser, setShowDriveBrowser] = useState(false);
  const [localPendingDocs, setLocalPendingDocs] = useState<KnowledgeDocument[]>([]);
  const [migratingLocal, setMigratingLocal] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState('');

  // Query history (Firestore-backed rolling last 20)
  const [queryHistory, setQueryHistory] = useState<KnowledgeQueryHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [repeatRequest, setRepeatRequest] = useState<{
    token: number;
    question: string;
    docIds: string[];
    mode: KnowledgeQueryMode;
  } | null>(null);

  // UI view state
  const [activeTab, setActiveTab] = useState<'documents' | 'ai' | 'history' | 'selections'>('documents');
  const [detailDocId, setDetailDocId] = useState<string | null>(null);
  const [importModalMode, setImportModalMode] = useState<ImportModalMode | null>(null);
  const [showFolderManager, setShowFolderManager] = useState(false);

  // Filters
  const [groupFilter, setGroupFilter] = useState<'all' | KnowledgeGroup>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [authorFilter, setAuthorFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Planning selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showSaveSelectionModal, setShowSaveSelectionModal] = useState(false);
  const [selectionLabel, setSelectionLabel] = useState('');
  const [selectionNotes, setSelectionNotes] = useState('');
  const [selectionFeedback, setSelectionFeedback] = useState('');
  const [confirmDeleteSelectionId, setConfirmDeleteSelectionId] = useState<string | null>(
    null
  );

  const ownerId = googleUser?.uid || profile.fullName.trim() || 'local-coach';
  const cloudUid = googleUser?.uid ?? null;

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeGoogleAuth((user, token) => {
      setGoogleUser(user);
      setDriveAccessToken(token);
    });
    return () => unsub();
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      if (cloudUid) {
        setHistoryLoading(true);
        const [docs, flds, cats, sels, localDocs, hist] = await Promise.all([
          listCloudDocuments(cloudUid),
          listCloudFolders(cloudUid),
          listCloudCategories(cloudUid),
          listCloudSelections(cloudUid),
          knowledgeRepository.listDocuments().catch(() => [] as KnowledgeDocument[]),
          listQueryHistory(cloudUid).catch((err) => {
            setHistoryError(
              err instanceof Error ? err.message : 'No se pudo cargar el historial de consultas.'
            );
            return [] as KnowledgeQueryHistoryEntry[];
          }),
        ]);
        setDocuments(docs);
        setFolders(flds);
        setCategories(cats);
        setSelections(sels);
        setQueryHistory(hist);
        setHistoryLoading(false);

        const cloudHashes = new Set(docs.map((d) => d.contentHash).filter(Boolean));
        const cloudIds = new Set(docs.map((d) => d.id));
        const pending = localDocs.filter(
          (ld) =>
            !cloudIds.has(ld.id) &&
            !(ld.contentHash && ld.contentHash !== 'sin-hash' && cloudHashes.has(ld.contentHash))
        );
        setLocalPendingDocs(pending);
      } else {
        const [docs, flds, cats, sels] = await Promise.all([
          knowledgeRepository.listDocuments(),
          knowledgeRepository.listFolders(),
          knowledgeRepository.listCategories(),
          knowledgeRepository.listSelections(),
        ]);
        setDocuments(docs);
        setFolders(flds);
        setCategories(cats);
        setSelections(sels);
        setQueryHistory([]);
        setHistoryError('');
        setHistoryLoading(false);
        setLocalPendingDocs([]);
      }
      setLoadError('');
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo acceder al almacenamiento de la bibliografía.'
      );
    } finally {
      setLoading(false);
    }
  }, [cloudUid]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRenewDriveToken = useCallback(async (): Promise<string | null> => {
    try {
      const { user, accessToken } = await signInWithGoogleDrive(false);
      setGoogleUser(user);
      setDriveAccessToken(accessToken);
      return accessToken;
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo renovar la autorización de Google Drive.'
      );
      return null;
    }
  }, []);

  const handleMigrateLocalDocs = async (uploadOriginalsToDrive: boolean) => {
    if (!cloudUid || localPendingDocs.length === 0) return;
    setMigratingLocal(true);
    setMigrationStatus('Preparando migración...');
    setLoadError('');
    try {
      const res = await migrateLocalDocsToCloud({
        uid: cloudUid,
        localDocs: localPendingDocs,
        existingCloudDocs: documents,
        accessToken: driveAccessToken,
        uploadOriginalsToDrive,
        onProgress: (curr, total, label) => {
          setMigrationStatus(`Migrando (${curr}/${total}): ${label}`);
        },
      });
      setSelectionFeedback(
        `Migración completada: ${res.migrated} documento${res.migrated === 1 ? '' : 's'} copiado${res.migrated === 1 ? '' : 's'} a tu nube${
          res.uploadedToDrive > 0 ? ` (${res.uploadedToDrive} originales subidos a Google Drive)` : ''
        }${res.skippedDuplicates > 0 ? ` · ${res.skippedDuplicates} duplicado${res.skippedDuplicates === 1 ? '' : 's'} omitido${res.skippedDuplicates === 1 ? '' : 's'}` : ''}. Las copias locales permanecen intactas.`
      );
      await loadAll();
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar la migración de documentos locales.'
      );
    } finally {
      setMigratingLocal(false);
      setMigrationStatus('');
    }
  };

  const authors = useMemo(() => {
    const set = new Set<string>();
    for (const d of documents) {
      if (d.author.trim()) set.add(d.author.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const folderSet =
      folderFilter !== 'all' && folderFilter !== 'none'
        ? collectFolderAndDescendants(folderFilter, folders)
        : null;

    return documents.filter((doc) => {
      if (groupFilter !== 'all' && doc.group !== groupFilter) return false;
      if (folderFilter === 'none' && doc.folderId !== null) return false;
      if (folderSet && (!doc.folderId || !folderSet.has(doc.folderId))) return false;
      if (categoryFilter !== 'all' && !doc.categoryIds.includes(categoryFilter)) {
        return false;
      }
      if (authorFilter !== 'all' && doc.author.trim() !== authorFilter) return false;
      if (q) {
        const hay = [
          doc.title,
          doc.author,
          doc.publisher,
          doc.notebookLmOrigin,
          doc.tags.join(' '),
          doc.notes,
          doc.plainText.slice(0, 4000),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, folders, groupFilter, folderFilter, categoryFilter, authorFilter, searchQuery]);

  const originalCount = useMemo(
    () => documents.filter((d) => d.group === 'original').length,
    [documents]
  );
  const elaboratedCount = useMemo(
    () => documents.filter((d) => d.group === 'elaborado').length,
    [documents]
  );

  const activeDetailDoc = detailDocId
    ? documents.find((d) => d.id === detailDocId) ?? null
    : null;

  const toggleSelected = (docId: string) => {
    setSelectedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const selectAllVisible = () => {
    const visibleIds = filteredDocuments.map((d) => d.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const includeRelatedInSelection = () => {
    const currentSet = new Set(selectedIds);
    for (const id of selectedIds) {
      const doc = documents.find((d) => d.id === id);
      if (!doc) continue;
      for (const relId of doc.relatedDocumentIds) {
        currentSet.add(relId);
      }
    }
    setSelectedIds(Array.from(currentSet));
  };

  const handleSavePlanningSelection = async () => {
    const selectedDocs = documents.filter((d) => selectedIds.includes(d.id));
    if (selectedDocs.length === 0) return;

    const label =
      selectionLabel.trim() ||
      `Selección bibliográfica (${new Date().toLocaleDateString('es-AR')})`;

    const payload = {
      label,
      notes: selectionNotes.trim(),
      documents: selectedDocs.map((d) => ({
        id: d.id,
        title: d.title,
        author: d.author,
        year: d.year,
        group: d.group,
        subtype: d.subtype,
        notebookLmOrigin: d.notebookLmOrigin,
        version: d.version,
      })),
    };
    if (cloudUid) {
      await saveCloudSelection(cloudUid, payload);
    } else {
      await knowledgeRepository.saveSelection(payload);
    }

    setSelectionLabel('');
    setSelectionNotes('');
    setShowSaveSelectionModal(false);
    setSelectionFeedback(
      `Selección «${label}» guardada con ${selectedDocs.length} ${
        selectedDocs.length === 1 ? 'documento' : 'documentos'
      } para usar en tu planificación.`
    );
    await loadAll();
  };

  const handleDeleteSelection = async (id: string) => {
    if (cloudUid) {
      await deleteCloudSelection(cloudUid, id);
    } else {
      await knowledgeRepository.deleteSelection(id);
    }
    setConfirmDeleteSelectionId(null);
    await loadAll();
  };

  const handleSaveHistoryEntry = useCallback(
    async (payload: {
      question: string;
      mode: KnowledgeQueryMode;
      scopeLabel: string;
      selectedDocuments: KnowledgeDocument[];
      response: KnowledgeAiQueryResponse;
    }) => {
      if (!cloudUid) return;
      try {
        await saveQueryHistoryEntry({
          uid: cloudUid,
          ...payload,
        });
        const refreshed = await listQueryHistory(cloudUid);
        setQueryHistory(refreshed);
        setHistoryError('');
      } catch (err) {
        setHistoryError(
          err instanceof Error
            ? err.message
            : 'No se pudo guardar esta consulta en el historial sincronizado.'
        );
      }
    },
    [cloudUid]
  );

  const handleDeleteHistoryEntry = useCallback(
    async (entryId: string) => {
      if (!cloudUid) return;
      try {
        await deleteQueryHistoryEntry(cloudUid, entryId);
        setQueryHistory((prev) => prev.filter((e) => e.id !== entryId));
        setHistoryError('');
      } catch (err) {
        setHistoryError(
          err instanceof Error ? err.message : 'No se pudo eliminar la consulta del historial.'
        );
      }
    },
    [cloudUid]
  );

  const handleClearAllHistory = useCallback(async () => {
    if (!cloudUid) return;
    try {
      await clearQueryHistory(cloudUid);
      setQueryHistory([]);
      setHistoryError('');
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'No se pudo vaciar el historial de consultas.'
      );
    }
  }, [cloudUid]);

  const handleRepeatQuery = useCallback((entry: KnowledgeQueryHistoryEntry) => {
    const validIds = entry.selectedDocumentIds.filter((id) =>
      documents.some((d) => d.id === id)
    );
    if (validIds.length > 0) {
      setSelectedIds(validIds);
    }
    setActiveTab('ai');
    setRepeatRequest({
      token: Date.now(),
      question: entry.question,
      docIds: validIds.length > 0 ? validIds : entry.selectedDocumentIds,
      mode: entry.mode,
    });
  }, [documents]);

  if (activeDetailDoc) {
    return (
      <KnowledgeDocDetailView
        document={activeDetailDoc}
        allDocuments={documents}
        folders={folders}
        categories={categories}
        cloudUid={cloudUid}
        driveAccessToken={driveAccessToken}
        onRenewToken={handleRenewDriveToken}
        onBack={() => setDetailDocId(null)}
        onSelectRelated={(id) => setDetailDocId(id)}
        onUpdated={() => void loadAll()}
        onDeleted={(deletedId) => {
          setSelectedIds((prev) => prev.filter((id) => id !== deletedId));
          setDetailDocId(null);
          void loadAll();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#14532D] tracking-wide uppercase">
            Módulo · Bibliografía
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#131B18] tracking-tight">
            Biblioteca de Conocimiento Personal
          </h1>
          <p className="text-sm text-[#43504B] leading-relaxed">
            Reuní fuentes originales y conocimiento elaborado (incluidos tus resúmenes de
            NotebookLM), conservando siempre la procedencia exacta para consultar y fundamentar
            cada entrenamiento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setImportModalMode('standard')}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22] transition-colors inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Subir documento
          </button>
          <button
            type="button"
            onClick={() => setImportModalMode('notebooklm')}
            className="px-4 py-2.5 min-h-[44px] rounded-lg border border-[#7A4F0B] bg-[#FAF5EB] text-[#7A4F0B] text-sm font-medium hover:bg-[#F3E7CE] transition-colors inline-flex items-center gap-2"
          >
            <NotebookPen className="w-4 h-4" />
            Importar desde NotebookLM
          </button>
          <button
            type="button"
            onClick={() => setShowFolderManager(true)}
            className="px-3.5 py-2.5 min-h-[44px] rounded-lg border border-[#E0E5E2] bg-white text-[#131B18] text-sm font-medium hover:bg-[#F6F7F6] transition-colors inline-flex items-center gap-2"
          >
            <FolderCog className="w-4 h-4 text-[#43504B]" />
            Carpetas
          </button>
        </div>
      </header>

      {/* Google Drive Personal Repository Card */}
      <GoogleDriveConnectCard
        user={googleUser}
        accessToken={driveAccessToken}
        syncingCloud={loading && Boolean(cloudUid)}
        onAuthUpdated={(user, token) => {
          setGoogleUser(user);
          setDriveAccessToken(token);
          setDetailDocId(null);
          setSelectedIds([]);
        }}
        onOpenDriveBrowser={() => setShowDriveBrowser(true)}
      />

      {/* Safe One-Click Migration Banner for Pre-existing Local IndexedDB Documents */}
      {cloudUid && localPendingDocs.length > 0 && (
        <div className="rounded-xl border border-[#EADBBF] bg-[#FAF5EB] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs text-[#5B3B08]">
            <p className="font-semibold flex items-center gap-1.5">
              <CloudUpload className="w-4 h-4 shrink-0" />
              Tenés {localPendingDocs.length}{' '}
              {localPendingDocs.length === 1
                ? 'documento guardado localmente en este dispositivo'
                : 'documentos guardados localmente en este dispositivo'}
            </p>
            <p className="text-[#5B3B08]/90">
              {migratingLocal
                ? migrationStatus
                : 'Podés copiarlos a tu biblioteca en la nube para acceder desde tablet o teléfono. Las copias locales no se borran.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {driveAccessToken ? (
              <button
                type="button"
                disabled={migratingLocal}
                onClick={() => void handleMigrateLocalDocs(true)}
                className="px-3 py-2 min-h-[38px] rounded-lg bg-[#7A4F0B] text-white text-xs font-medium hover:bg-[#5E3C07] disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                {migratingLocal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Migrar a la nube y Drive
              </button>
            ) : (
              <button
                type="button"
                disabled={migratingLocal}
                onClick={() => void handleMigrateLocalDocs(false)}
                className="px-3 py-2 min-h-[38px] rounded-lg bg-[#7A4F0B] text-white text-xs font-medium hover:bg-[#5E3C07] disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                {migratingLocal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Migrar índice a la nube
              </button>
            )}
          </div>
        </div>
      )}

      {/* Summary bar */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            setActiveTab('documents');
            setGroupFilter('original');
          }}
          className="text-left bg-white border border-[#E0E5E2] rounded-xl p-4 hover:border-[#14532D]/40 transition-colors"
        >
          <p className="text-xs text-[#66756F]">Fuentes originales</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#14532D] mt-1">
            {originalCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('documents');
            setGroupFilter('elaborado');
          }}
          className="text-left bg-white border border-[#E0E5E2] rounded-xl p-4 hover:border-[#7A4F0B]/40 transition-colors"
        >
          <p className="text-xs text-[#66756F]">Conocimiento elaborado</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#7A4F0B] mt-1">
            {elaboratedCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('selections')}
          className="text-left bg-white border border-[#E0E5E2] rounded-xl p-4 hover:border-[#14532D]/40 transition-colors"
        >
          <p className="text-xs text-[#66756F]">Selecciones guardadas</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#131B18] mt-1">
            {selections.length}
          </p>
        </button>
      </div>

      {loadError && (
        <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] p-4 text-sm text-[#9E2A2B]">
          {loadError}
        </div>
      )}

      {selectionFeedback && (
        <div className="rounded-xl border border-[#BFD8C7] bg-[#E9F2EC] px-4 py-3 text-sm text-[#14532D] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {selectionFeedback}
          </span>
          <button
            type="button"
            onClick={() => setSelectionFeedback('')}
            aria-label="Cerrar aviso"
            className="text-[#14532D]/70 hover:text-[#14532D]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-[#E0E5E2] flex gap-6 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('documents')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] ${
            activeTab === 'documents'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F] hover:text-[#131B18]'
          }`}
        >
          Documentos ({documents.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ai')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 ${
            activeTab === 'ai'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F] hover:text-[#131B18]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Buscador e IA
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 ${
            activeTab === 'history'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F] hover:text-[#131B18]'
          }`}
        >
          <Clock className="w-4 h-4" />
          Consultas recientes{cloudUid ? ` (${queryHistory.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('selections')}
          className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] ${
            activeTab === 'selections'
              ? 'border-[#14532D] text-[#14532D]'
              : 'border-transparent text-[#66756F] hover:text-[#131B18]'
          }`}
        >
          Selecciones para planificar ({selections.length})
        </button>
      </div>

      {/* TAB: DOCUMENTS */}
      {activeTab === 'documents' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white border border-[#E0E5E2] rounded-xl p-4 space-y-3">
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative sm:col-span-2 lg:col-span-2">
                <Search className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por título, autor, etiqueta o contenido..."
                  className="w-full pl-9 pr-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
              </div>

              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value as 'all' | KnowledgeGroup)}
                className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="all">Todos los tipos</option>
                <option value="original">A. Fuentes originales</option>
                <option value="elaborado">B. Conocimiento elaborado</option>
              </select>

              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="all">Todas las carpetas</option>
                <option value="none">Sin carpeta</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getFolderPath(f.id, folders)}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 min-h-[42px] text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              >
                <option value="all">Todas las categorías</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E5E2] text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {authors.length > 0 && (
                  <select
                    value={authorFilter}
                    onChange={(e) => setAuthorFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                  >
                    <option value="all">Todos los autores</option>
                    {authors.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                )}
                {filteredDocuments.length > 0 && (
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="px-2.5 py-1.5 rounded border border-[#E0E5E2] text-[#43504B] hover:border-[#14532D] hover:text-[#14532D]"
                  >
                    Seleccionar visibles ({filteredDocuments.length})
                  </button>
                )}
                {selectedIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={includeRelatedInSelection}
                      className="px-2.5 py-1.5 rounded border border-[#E0E5E2] text-[#43504B] hover:border-[#14532D] hover:text-[#14532D]"
                    >
                      Incluir relacionados
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="px-2.5 py-1.5 text-[#66756F] hover:text-[#131B18]"
                    >
                      Limpiar ({selectedIds.length})
                    </button>
                  </>
                )}
              </div>

              {(groupFilter !== 'all' ||
                folderFilter !== 'all' ||
                categoryFilter !== 'all' ||
                authorFilter !== 'all' ||
                searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setGroupFilter('all');
                    setFolderFilter('all');
                    setCategoryFilter('all');
                    setAuthorFilter('all');
                    setSearchQuery('');
                  }}
                  className="text-[#14532D] hover:underline"
                >
                  Restablecer filtros
                </button>
              )}
            </div>
          </div>

          {/* Sticky Planning Selection Action Bar */}
          {selectedIds.length > 0 && (() => {
            const unindexedCount = selectedIds.filter((id) => {
              const found = documents.find((d) => d.id === id);
              return found ? !getDocumentIndexStatus(found).isReadyForAi : false;
            }).length;
            return (
              <div className="bg-[#0E1713] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm space-y-0.5">
                  <div>
                    <span className="font-mono font-semibold">{selectedIds.length}</span>{' '}
                    {selectedIds.length === 1
                      ? 'documento seleccionado'
                      : 'documentos seleccionados'}
                  </div>
                  {unindexedCount > 0 && (
                    <p className="text-[11px] text-[#F4C87A] inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      {unindexedCount === 1
                        ? '1 fuente seleccionada aún no tiene contenido indexado para IA.'
                        : `${unindexedCount} fuentes seleccionadas aún no tienen contenido indexado para IA.`}
                    </p>
                  )}
                </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('ai')}
                  className="px-3 py-2 min-h-[40px] rounded-lg border border-white/25 text-xs font-medium hover:bg-white/10 transition-colors"
                >
                  Consultar con IA
                </button>
                <button
                  type="button"
                  onClick={() => setShowSaveSelectionModal(true)}
                  className="px-4 py-2 min-h-[40px] rounded-lg bg-[#2E7D4F] text-white text-xs font-semibold tracking-wide hover:bg-[#38945F] transition-colors inline-flex items-center gap-2"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  UTILIZAR ESTA SELECCIÓN EN MI PLANIFICACIÓN
                </button>
                </div>
              </div>
            );
          })()}

          {/* Documents List */}
          {loading ? (
            <div className="bg-white border border-[#E0E5E2] rounded-xl p-10 text-center text-sm text-[#66756F]">
              Cargando biblioteca de conocimiento...
            </div>
          ) : documents.length === 0 ? (
            <div className="bg-white border border-[#E0E5E2] rounded-xl p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-[#131B18]">
                  Tu biblioteca bibliográfica está vacía
                </h2>
                <p className="text-sm text-[#43504B]">
                  Subí tus primeros PDFs, artículos científicos, manuales técnicos o importá
                  apuntes y resúmenes exportados desde Google NotebookLM.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportModalMode('standard')}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22]"
                >
                  Subir primer documento
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalMode('notebooklm')}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg border border-[#7A4F0B] bg-[#FAF5EB] text-[#7A4F0B] text-sm font-medium hover:bg-[#F3E7CE]"
                >
                  Importar desde NotebookLM
                </button>
              </div>
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="bg-white border border-[#E0E5E2] rounded-xl p-8 text-center text-sm text-[#66756F]">
              No se encontraron documentos con los filtros actuales.
            </div>
          ) : (
            <div className="bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#E0E5E2]">
              {filteredDocuments.map((doc) => {
                const isOriginal = doc.group === 'original';
                const checked = selectedIds.includes(doc.id);
                const folderName = getFolderPath(doc.folderId, folders);
                const docCategories = categories
                  .filter((c) => doc.categoryIds.includes(c.id))
                  .slice(0, 3);
                const indexStatus = getDocumentIndexStatus(doc);

                return (
                  <div
                    key={doc.id}
                    className={`p-4 flex items-start gap-3.5 transition-colors ${
                      checked ? 'bg-[#F5FAF7]' : 'hover:bg-[#F6F7F6]/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelected(doc.id)}
                      aria-label={`Seleccionar ${doc.title}`}
                      className="mt-1.5 w-4 h-4 accent-[#14532D] shrink-0 cursor-pointer"
                    />

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            isOriginal ? 'text-[#14532D]' : 'text-[#7A4F0B]'
                          }`}
                        >
                          {isOriginal ? (
                            <BookOpen className="w-3.5 h-3.5" />
                          ) : (
                            <NotebookPen className="w-3.5 h-3.5" />
                          )}
                          {KNOWLEDGE_GROUP_LABELS[doc.group]}
                        </span>
                        <span className="text-[#66756F]">
                          · {ALL_SUBTYPE_LABELS[doc.subtype]}
                        </span>
                        {doc.notebookLmOrigin && (
                          <span className="text-[#7A4F0B]">
                            · NotebookLM: {doc.notebookLmOrigin}
                          </span>
                        )}
                        <span className="font-mono text-[#66756F]">· v{doc.version}</span>
                        {doc.driveFileId ? (
                          <span className="inline-flex items-center gap-1 text-[#14532D] font-medium">
                            · <Cloud className="w-3 h-3" /> Drive
                          </span>
                        ) : cloudUid ? (
                          <span className="text-[#66756F]">· Nube</span>
                        ) : null}
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            indexStatus.tone === 'success'
                              ? 'text-[#14532D]'
                              : indexStatus.tone === 'danger'
                              ? 'text-[#9E2A2B]'
                              : indexStatus.tone === 'info'
                              ? 'text-[#14532D]'
                              : 'text-[#7A4F0B]'
                          }`}
                        >
                          ·{' '}
                          {indexStatus.tone === 'success' ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                          )}
                          {indexStatus.label}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailDocId(doc.id)}
                        className="text-left block w-full group"
                      >
                        <h3 className="font-display text-base font-semibold text-[#131B18] group-hover:text-[#14532D] transition-colors leading-snug">
                          {doc.title}
                        </h3>
                      </button>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#43504B]">
                        <span>{doc.author || 'Autor no especificado'}</span>
                        {doc.year && <span className="font-mono">{doc.year}</span>}
                        {folderName && (
                          <span className="inline-flex items-center gap-1 text-[#66756F]">
                            <FolderOpen className="w-3.5 h-3.5" />
                            {folderName}
                          </span>
                        )}
                        {doc.relatedDocumentIds.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#66756F]">
                            <Link2 className="w-3.5 h-3.5" />
                            {doc.relatedDocumentIds.length} rel.
                          </span>
                        )}
                        {docCategories.map((c) => (
                          <span key={c.id} className="text-[#14532D]">
                            {c.name}
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setDetailDocId(doc.id)}
                      className="hidden sm:inline-flex px-3 py-1.5 min-h-[36px] items-center rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:border-[#14532D] hover:text-[#14532D] shrink-0"
                    >
                      Abrir
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: AI SEARCH */}
      {activeTab === 'ai' && (
        <KnowledgeAiPanel
          documents={documents}
          folders={folders}
          selectedDocumentIds={selectedIds}
          cloudUid={cloudUid}
          onOpenDocument={(docId) => setDetailDocId(docId)}
          onQueryCompleted={(payload) => void handleSaveHistoryEntry(payload)}
          repeatRequest={repeatRequest}
        />
      )}

      {/* TAB: RECENT QUERIES HISTORY */}
      {activeTab === 'history' && (
        <KnowledgeQueryHistoryPanel
          entries={queryHistory}
          loading={historyLoading}
          cloudUid={cloudUid}
          error={historyError}
          onDeleteEntry={handleDeleteHistoryEntry}
          onClearAll={handleClearAllHistory}
          onRepeatQuery={handleRepeatQuery}
          onOpenDocument={(docId) => setDetailDocId(docId)}
          onGoToSearch={() => setActiveTab('ai')}
        />
      )}

      {/* TAB: PLANNING SELECTIONS */}
      {activeTab === 'selections' && (
        <div className="space-y-4">
          {selections.length === 0 ? (
            <div className="bg-white border border-[#E0E5E2] rounded-xl p-8 text-center space-y-2">
              <p className="font-display text-base font-semibold text-[#131B18]">
                Todavía no guardaste selecciones para planificar
              </p>
              <p className="text-sm text-[#66756F] max-w-md mx-auto">
                Marcá las fuentes y apuntes que quieras usar en una sesión o microciclo desde la
                pestaña Documentos y presioná «UTILIZAR ESTA SELECCIÓN EN MI PLANIFICACIÓN».
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {selections.map((sel) => (
                <div
                  key={sel.id}
                  className="bg-white border border-[#E0E5E2] rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#131B18]">
                        {sel.label}
                      </h3>
                      <p className="text-xs text-[#66756F] font-mono">
                        {formatDate(sel.createdAt)} · {sel.documents.length}{' '}
                        {sel.documents.length === 1 ? 'documento' : 'documentos'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds(sel.documents.map((d) => d.id));
                          setActiveTab('ai');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#14532D] text-xs font-medium text-[#14532D] hover:bg-[#E9F2EC]"
                      >
                        Consultar selección con IA
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('planificador')}
                        className="px-3 py-1.5 rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22]"
                      >
                        Ir al Planificador
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSelectionId(sel.id)}
                        aria-label="Eliminar selección"
                        className="p-1.5 text-[#66756F] hover:text-[#9E2A2B]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {sel.notes && <p className="text-sm text-[#43504B]">{sel.notes}</p>}

                  <div className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-[#E0E5E2]">
                    {sel.documents.map((d) => (
                      <div key={d.id} className="text-xs flex items-start gap-2">
                        <span
                          className={`mt-0.5 font-medium shrink-0 ${
                            d.group === 'original' ? 'text-[#14532D]' : 'text-[#7A4F0B]'
                          }`}
                        >
                          {d.group === 'original' ? 'Original' : 'Elaborado'}
                        </span>
                        <span className="text-[#131B18] truncate">
                          {d.title}
                          {d.author ? ` (${d.author})` : ''} ·{' '}
                          <span className="font-mono text-[#66756F]">v{d.version}</span>
                        </span>
                      </div>
                    ))}
                  </div>

                  {confirmDeleteSelectionId === sel.id && (
                    <div className="text-xs bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg p-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#7A1E1F]">
                        ¿Eliminar esta selección guardada? Los documentos siguen en tu
                        biblioteca.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSelectionId(null)}
                          className="px-2.5 py-1 rounded border border-[#E0E5E2] bg-white"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSelection(sel.id)}
                          className="px-2.5 py-1 rounded bg-[#9E2A2B] text-white"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Privacy & Architecture Note */}
      <p className="text-xs text-[#66756F] border-t border-[#E0E5E2] pt-4 leading-relaxed">
        {cloudUid
          ? 'Repositorio sincronizado con tu cuenta personal de Google: los archivos originales permanecen intactos en tu Google Drive y el índice privado en la nube permite consultarlos desde computadora, tablet o teléfono. Nada se comparte automáticamente.'
          : 'Modo local activo: los archivos se guardan de forma privada en este dispositivo sin alteraciones, con detección de duplicados por huella SHA-256. Conectá tu Google Drive personal arriba para acceder desde cualquier dispositivo.'}
      </p>

      {/* Modals */}
      {showDriveBrowser && cloudUid && driveAccessToken && (
        <GoogleDriveBrowserModal
          uid={cloudUid}
          accessToken={driveAccessToken}
          existingDocuments={documents}
          folders={folders}
          categories={categories}
          defaultFolderId={
            folderFilter !== 'all' && folderFilter !== 'none' ? folderFilter : null
          }
          onRenewToken={handleRenewDriveToken}
          onClose={() => setShowDriveBrowser(false)}
          onImported={(count) => {
            setSelectionFeedback(
              `Se ${count === 1 ? 'importó 1 documento' : `importaron ${count} documentos`} desde tu Google Drive.`
            );
            void loadAll();
          }}
        />
      )}

      {importModalMode && (
        <KnowledgeImportModal
          mode={importModalMode}
          ownerId={ownerId}
          cloudUid={cloudUid}
          driveAccessToken={driveAccessToken}
          onRenewToken={handleRenewDriveToken}
          existingDocuments={documents}
          folders={folders}
          categories={categories}
          defaultFolderId={
            folderFilter !== 'all' && folderFilter !== 'none' ? folderFilter : null
          }
          onClose={() => setImportModalMode(null)}
          onSaved={() => {
            setImportModalMode(null);
            void loadAll();
          }}
        />
      )}

      {showFolderManager && (
        <KnowledgeFolderCategoryModal
          folders={folders}
          categories={categories}
          cloudUid={cloudUid}
          onClose={() => setShowFolderManager(false)}
          onChanged={() => void loadAll()}
        />
      )}

      {showSaveSelectionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1713]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E0E5E2] rounded-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#131B18]">
                Guardar selección para planificar
              </h2>
              <button
                type="button"
                onClick={() => setShowSaveSelectionModal(false)}
                className="p-1 text-[#66756F] hover:text-[#131B18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#43504B]">
              Se registrarán {selectedIds.length}{' '}
              {selectedIds.length === 1 ? 'documento' : 'documentos'} con su versión exacta para
              respaldar tus próximas sesiones o microciclos.
            </p>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Nombre de la selección
              </label>
              <input
                type="text"
                value={selectionLabel}
                onChange={(e) => setSelectionLabel(e.target.value)}
                placeholder="Ej: Pretemporada Alsina — Semana 1 y 2"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#43504B] mb-1">
                Notas o criterio de aplicación (opcional)
              </label>
              <textarea
                rows={2}
                value={selectionNotes}
                onChange={(e) => setSelectionNotes(e.target.value)}
                placeholder="Qué objetivo o bloque respalda esta bibliografía..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveSelectionModal(false)}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] text-sm text-[#43504B]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSavePlanningSelection()}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-sm font-medium hover:bg-[#0F3F22]"
              >
                Guardar selección
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
