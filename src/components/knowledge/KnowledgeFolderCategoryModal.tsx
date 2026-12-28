import { useState } from 'react';
import { FolderPlus, Pencil, Plus, Trash2, X, Check } from 'lucide-react';
import { KnowledgeCategory, KnowledgeFolder } from '../../types/knowledge';
import { knowledgeRepository, slugify } from '../../services/knowledgeRepository';
import {
  deleteCloudCategory,
  deleteCloudFolder,
  saveCloudCategory,
  saveCloudFolder,
} from '../../services/cloudKnowledgeRepository';

interface KnowledgeFolderCategoryModalProps {
  folders: KnowledgeFolder[];
  categories: KnowledgeCategory[];
  cloudUid?: string | null;
  onClose: () => void;
  onChanged: () => void;
}

function getFolderDepth(folder: KnowledgeFolder, all: KnowledgeFolder[]): number {
  let depth = 0;
  let curr = folder;
  while (curr.parentId && depth < 6) {
    const parent = all.find((f) => f.id === curr.parentId);
    if (!parent) break;
    depth += 1;
    curr = parent;
  }
  return depth;
}

function flattenFolderTree(
  folders: KnowledgeFolder[],
  parentId: string | null = null
): KnowledgeFolder[] {
  const children = folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const result: KnowledgeFolder[] = [];
  for (const child of children) {
    result.push(child);
    result.push(...flattenFolderTree(folders, child.id));
  }
  return result;
}

export function KnowledgeFolderCategoryModal({
  folders,
  categories,
  cloudUid = null,
  onClose,
  onChanged,
}: KnowledgeFolderCategoryModalProps) {
  const [tab, setTab] = useState<'folders' | 'categories'>('folders');

  // Folders state
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderParentId, setNewFolderParentId] = useState('');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);

  // Categories state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [confirmDeleteCategoryId, setConfirmDeleteCategoryId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState('');
  const orderedFolders = flattenFolderTree(folders);

  const handleAddFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    setErrorMsg('');
    try {
      const folderPayload: KnowledgeFolder = {
        id: '',
        name,
        parentId: newFolderParentId || null,
        createdAt: new Date().toISOString(),
      };
      if (cloudUid) {
        await saveCloudFolder(cloudUid, folderPayload);
      } else {
        await knowledgeRepository.saveFolder(folderPayload);
      }
      setNewFolderName('');
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear la carpeta.');
    }
  };

  const handleSaveFolderRename = async (folder: KnowledgeFolder) => {
    const name = editingFolderName.trim();
    if (!name) return;
    try {
      if (cloudUid) {
        await saveCloudFolder(cloudUid, { ...folder, name });
      } else {
        await knowledgeRepository.saveFolder({ ...folder, name });
      }
      setEditingFolderId(null);
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo renombrar la carpeta.');
    }
  };

  const handleDeleteFolder = async (id: string) => {
    try {
      if (cloudUid) {
        await deleteCloudFolder(cloudUid, id);
      } else {
        await knowledgeRepository.deleteFolder(id);
      }
      setConfirmDeleteFolderId(null);
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar la carpeta.');
    }
  };

  const handleAddCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) return;
    setErrorMsg('');
    const duplicate = categories.some(
      (c) => c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      setErrorMsg('Ya existe una categoría con ese nombre.');
      return;
    }
    try {
      const catPayload: KnowledgeCategory = {
        id: `kcat-${slugify(name)}-${Date.now().toString(36).slice(-3)}`,
        name,
        isDefault: false,
      };
      if (cloudUid) {
        await saveCloudCategory(cloudUid, catPayload);
      } else {
        await knowledgeRepository.saveCategory(catPayload);
      }
      setNewCategoryName('');
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear la categoría.');
    }
  };

  const handleSaveCategoryRename = async (cat: KnowledgeCategory) => {
    const name = editingCategoryName.trim();
    if (!name) return;
    try {
      if (cloudUid) {
        await saveCloudCategory(cloudUid, { ...cat, name });
      } else {
        await knowledgeRepository.saveCategory({ ...cat, name });
      }
      setEditingCategoryId(null);
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo editar la categoría.');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      if (cloudUid) {
        await deleteCloudCategory(cloudUid, id);
      } else {
        await knowledgeRepository.deleteCategory(id);
      }
      setConfirmDeleteCategoryId(null);
      onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo eliminar la categoría.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0E1713]/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white w-full sm:max-w-xl max-h-[88vh] sm:rounded-xl rounded-t-2xl border border-[#E0E5E2] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E0E5E2] flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#131B18]">
            Carpetas y categorías
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 border-b border-[#E0E5E2] flex gap-6">
          <button
            type="button"
            onClick={() => {
              setTab('folders');
              setErrorMsg('');
            }}
            className={`py-3 text-sm font-medium border-b-2 transition-colors ${
              tab === 'folders'
                ? 'border-[#14532D] text-[#14532D]'
                : 'border-transparent text-[#66756F] hover:text-[#131B18]'
            }`}
          >
            Carpetas y subcarpetas ({folders.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('categories');
              setErrorMsg('');
            }}
            className={`py-3 text-sm font-medium border-b-2 transition-colors ${
              tab === 'categories'
                ? 'border-[#14532D] text-[#14532D]'
                : 'border-transparent text-[#66756F] hover:text-[#131B18]'
            }`}
          >
            Categorías ({categories.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {tab === 'folders' ? (
            <>
              <div className="space-y-2 p-3 rounded-lg bg-[#F6F7F6] border border-[#E0E5E2]">
                <p className="text-xs font-medium text-[#43504B]">Nueva carpeta o subcarpeta</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Nombre de la carpeta"
                    className="px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                  />
                  <select
                    value={newFolderParentId}
                    onChange={(e) => setNewFolderParentId(e.target.value)}
                    className="px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
                  >
                    <option value="">Carpeta principal (raíz)</option>
                    {orderedFolders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {'— '.repeat(getFolderDepth(f, folders))}
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddFolder()}
                  className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] inline-flex items-center gap-1.5"
                >
                  <FolderPlus className="w-4 h-4" />
                  Crear carpeta
                </button>
              </div>

              {orderedFolders.length === 0 ? (
                <p className="text-sm text-[#66756F] py-6 text-center">
                  Todavía no creaste carpetas. Podés organizar tu bibliografía por tema, curso,
                  autor o temporada.
                </p>
              ) : (
                <div className="divide-y divide-[#E0E5E2] border border-[#E0E5E2] rounded-lg">
                  {orderedFolders.map((folder) => {
                    const depth = getFolderDepth(folder, folders);
                    const isEditing = editingFolderId === folder.id;
                    const isConfirmingDelete = confirmDeleteFolderId === folder.id;

                    return (
                      <div key={folder.id} className="px-3 py-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className="flex-1 min-w-0 flex items-center gap-2"
                            style={{ paddingLeft: `${depth * 18}px` }}
                          >
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingFolderName}
                                onChange={(e) => setEditingFolderName(e.target.value)}
                                className="flex-1 px-2 py-1 text-sm rounded border border-[#14532D] focus:outline-none"
                              />
                            ) : (
                              <span className="text-sm text-[#131B18] truncate">
                                {depth > 0 ? '└ ' : ''}
                                {folder.name}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveFolderRename(folder)}
                                  className="p-1.5 text-[#14532D] hover:bg-[#E9F2EC] rounded"
                                  aria-label="Guardar nombre"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFolderId(null)}
                                  className="p-1.5 text-[#66756F] hover:bg-[#F1F4F2] rounded"
                                  aria-label="Cancelar"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingFolderId(folder.id);
                                    setEditingFolderName(folder.name);
                                  }}
                                  className="p-1.5 text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2] rounded"
                                  aria-label="Renombrar carpeta"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteFolderId(folder.id)}
                                  className="p-1.5 text-[#66756F] hover:text-[#9E2A2B] hover:bg-[#FDF2F2] rounded"
                                  aria-label="Eliminar carpeta"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div className="text-xs bg-[#FAF5EB] border border-[#EADBBF] rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[#5B3B08]">
                              Se eliminará la carpeta y sus subcarpetas. Los documentos se
                              conservan sin carpeta.
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteFolderId(null)}
                                className="px-2.5 py-1 rounded border border-[#E0E5E2] bg-white text-[#43504B]"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteFolder(folder.id)}
                                className="px-2.5 py-1 rounded bg-[#9E2A2B] text-white"
                              >
                                Eliminar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Agregar nueva categoría temática..."
                  className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E0E5E2] focus:outline-none focus:border-[#14532D]"
                />
                <button
                  type="button"
                  onClick={() => void handleAddCategory()}
                  className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Agregar
                </button>
              </div>

              <div className="divide-y divide-[#E0E5E2] border border-[#E0E5E2] rounded-lg">
                {categories.map((cat) => {
                  const isEditing = editingCategoryId === cat.id;
                  const isConfirming = confirmDeleteCategoryId === cat.id;

                  return (
                    <div key={cat.id} className="px-3 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingCategoryName}
                            onChange={(e) => setEditingCategoryName(e.target.value)}
                            className="flex-1 px-2 py-1 text-sm rounded border border-[#14532D] focus:outline-none"
                          />
                        ) : (
                          <span className="text-sm text-[#131B18] truncate">{cat.name}</span>
                        )}

                        <div className="flex items-center gap-1 shrink-0">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSaveCategoryRename(cat)}
                                className="p-1.5 text-[#14532D] hover:bg-[#E9F2EC] rounded"
                                aria-label="Guardar"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCategoryId(null)}
                                className="p-1.5 text-[#66756F] hover:bg-[#F1F4F2] rounded"
                                aria-label="Cancelar"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCategoryId(cat.id);
                                  setEditingCategoryName(cat.name);
                                }}
                                className="p-1.5 text-[#66756F] hover:text-[#131B18] hover:bg-[#F1F4F2] rounded"
                                aria-label="Renombrar categoría"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCategoryId(cat.id)}
                                className="p-1.5 text-[#66756F] hover:text-[#9E2A2B] hover:bg-[#FDF2F2] rounded"
                                aria-label="Eliminar categoría"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {isConfirming && (
                        <div className="text-xs bg-[#FAF5EB] border border-[#EADBBF] rounded p-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[#5B3B08]">
                            ¿Eliminar «{cat.name}»? Los documentos no se borran.
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCategoryId(null)}
                              className="px-2 py-1 rounded border border-[#E0E5E2] bg-white"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCategory(cat.id)}
                              className="px-2 py-1 rounded bg-[#9E2A2B] text-white"
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E0E5E2] bg-[#F6F7F6] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[44px] rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#131B18] hover:bg-[#F1F4F2]"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
