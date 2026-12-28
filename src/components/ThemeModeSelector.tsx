import { Monitor, Moon, Sun } from 'lucide-react';
import { ResolvedTheme, ThemeMode } from '../services/themeService';

interface ThemeModeSelectorProps {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  onChange: (mode: ThemeMode) => void;
  compact?: boolean;
}

const OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  shortLabel: string;
  description: string;
  Icon: typeof Sun;
}> = [
  {
    id: 'light',
    label: 'Modo claro',
    shortLabel: 'Claro',
    description: 'Máxima claridad para lectura e impresión.',
    Icon: Sun,
  },
  {
    id: 'dark',
    label: 'Modo oscuro',
    shortLabel: 'Oscuro',
    description: 'Superficies sobrias para descanso visual.',
    Icon: Moon,
  },
  {
    id: 'auto',
    label: 'Automático',
    shortLabel: 'Auto',
    description: 'Sigue la preferencia del dispositivo.',
    Icon: Monitor,
  },
];

export function ThemeModeSelector({
  mode,
  resolvedTheme,
  onChange,
  compact = false,
}: ThemeModeSelectorProps) {
  if (compact) {
    return (
      <div
        role="radiogroup"
        aria-label="Apariencia de la aplicación"
        className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EFF2F0] border border-[#E0E5E2]"
      >
        {OPTIONS.map(({ id, label, shortLabel, Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              title={label}
              onClick={() => onChange(id)}
              className={`min-h-[34px] px-1.5 rounded-md flex items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                active
                  ? 'bg-white text-[#131B18] shadow-xs'
                  : 'text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div
        role="radiogroup"
        aria-label="Seleccionar modo de apariencia"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        {OPTIONS.map(({ id, label, description, Icon }) => {
          const active = mode === id;
          const activeSub =
            id === 'auto' && active
              ? `Activo ahora: ${resolvedTheme === 'dark' ? 'oscuro' : 'claro'}`
              : description;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(id)}
              className={`min-h-[78px] p-3.5 rounded-lg border text-left transition-colors flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                active
                  ? 'bg-[#E9F2EC] border-[#14532D] text-[#131B18]'
                  : 'bg-white border-[#E0E5E2] hover:bg-[#F6F7F6] text-[#43504B]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#14532D]' : 'text-[#66756F]'}`}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold">{label}</span>
              </div>
              <p className="text-xs text-[#66756F] leading-snug">{activeSub}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
