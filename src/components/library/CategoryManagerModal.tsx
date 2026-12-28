import { FormEvent, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { LibraryCategory } from '../../types/library';

interface CategoryManagerModalProps {
  categories: LibraryCategory[];
  usageCounts: Record<string, number>;
  onSaveCategory: (category: { id?: string; name: string }) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onClose: () => void;
}

export function CategoryManagerModal({
  categories,
  usageCounts,
  onSaveCategory,
  onDeleteCategory,
  onClose,
}: CategoryManagerModalProps) {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) {
      setError('Ingresá un nombre para la nueva categoría.');
      return;
    }
    if (categories.some((c) => c.name.toLowerCase() === cleaned.toLowerCase())) {
      setError('Ya existe una categoría con ese nombre.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await onSaveCategory({ name: cleaned });
      setNewName('');
    } catch {
      setError('No se pudo guardar la categoría.');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (id: string) => {
    const cleaned = editingName.trim();
    if (!cleaned) {
      setError('El nombre de la categoría no puede quedar vacío.');
      return;
    }
    if (
      categories.some(
        (c) => c.id !== id && c.name.toLowerCase() === cleaned.toLowerCase()
      )
    ) {
      setError('Ya existe otra categoría con ese nombre.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await onSaveCategory({ id, name: cleaned });
      setEditingId(null);
      setEditingName('');
    } catch {
      setError('No se pudo actualizar la categoría.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await onDeleteCategory(id);
      setConfirmDeleteId(null);
    } catch {
      setError('No se pudo eliminar la categoría.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="category-modal-title"
    >
      <button
        type="button"
        aria-label="Cerrar gestor de categorías"
        onClick={onClose}
        className="fixed inset-0 bg-[#0E1713]/50 backdrop-blur-[1px]"
      />

      <div className="relative z-10 w-full max-w-xl max-h-[88vh] bg-white border border-[#E0E5E2] rounded-2xl flex flex-col overflow-hidden">
        <header className="px-6 py-4 border-b border-[#E0E5E2] flex items-center justify-between gap-4">
          <div>
            <h2
              id="category-modal-title"
              className="font-display font-bold text-lg text-[#131B18]"
            >
              Categorías editables
            </h2>
            <p className="text-xs text-[#66756F]">
              {categories.length} categorías disponibles en Mi Biblioteca
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-lg flex items-center justify-center text-[#43504B] hover:bg-[#EFF2F0]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleAdd} className="px-6 py-4 border-b border-[#EFF2F0] space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setError(null);
              }}
              placeholder="Nueva categoría..."
              className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Agregar</span>
            </button>
          </div>
          {error && <p className="text-xs text-[#991B1B]">{error}</p>}
        </form>

        <div className="flex-1 overflow-y-auto px-6 py-2 divide-y divide-[#EFF2F0]">
          {categories.map((cat) => {
            const isEditing = editingId === cat.id;
            const isConfirming = confirmDeleteId === cat.id;
            const count = usageCounts[cat.id] ?? 0;

            return (
              <div
                key={cat.id}
                className="py-2.5 flex items-center justify-between gap-3 min-h-[52px]"
              >
                {isEditing ? (
                  <div className="flex-1 flex items-center gap-2 min-w-0">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleRename(cat.id);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                        }
                      }}
                      className="flex-1 min-w-0 min-h-[40px] px-3 rounded-lg border border-[#14532D] bg-white text-sm text-[#131B18] focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => handleRename(cat.id)}
                      aria-label="Guardar nombre"
                      className="min-w-[40px] min-h-[40px] rounded-lg bg-[#14532D] text-white flex items-center justify-center shrink-0"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      aria-label="Cancelar edición"
                      className="min-w-[40px] min-h-[40px] rounded-lg border border-[#CBD3CE] text-[#43504B] flex items-center justify-center shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#131B18] truncate">{cat.name}</p>
                      <p className="text-xs text-[#66756F] tabular-nums">
                        {count === 0
                          ? 'Sin recursos asignados'
                          : count === 1
                            ? '1 recurso'
                            : `${count} recursos`}
                      </p>
                    </div>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDelete(cat.id)}
                          disabled={busy}
                          className="min-h-[36px] px-3 rounded-lg bg-[#991B1B] text-white text-xs font-medium whitespace-nowrap"
                        >
                          Eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-[#CBD3CE] text-xs font-medium text-[#43504B] whitespace-nowrap"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(cat.id);
                            setEditingName(cat.name);
                            setConfirmDeleteId(null);
                            setError(null);
                          }}
                          aria-label={`Editar ${cat.name}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg text-[#43504B] hover:bg-[#EFF2F0] flex items-center justify-center"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(cat.id);
                            setEditingId(null);
                          }}
                          aria-label={`Eliminar ${cat.name}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg text-[#66756F] hover:text-[#991B1B] hover:bg-[#FEF2F2] flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        <footer className="px-6 py-3.5 border-t border-[#E0E5E2] bg-[#F6F7F6] flex items-center justify-between gap-3">
          <p className="text-xs text-[#66756F]">
            Eliminar una categoría no borra tus ejercicios.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-sm font-medium text-[#131B18] whitespace-nowrap"
          >
            Listo
          </button>
        </footer>
      </div>
    </div>
  );
}
