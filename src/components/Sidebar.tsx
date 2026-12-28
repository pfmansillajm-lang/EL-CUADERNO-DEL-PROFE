import { ChevronRight } from 'lucide-react';
import { MODULES } from '../data/modules';
import {
  APP_BRAND_NAME,
  APP_BRAND_SUBTITLE,
  formatClubSeasonLine,
} from '../services/exportIdentity';
import { ResolvedTheme, ThemeMode } from '../services/themeService';
import { CoachProfile, RouteId } from '../types/domain';
import { BrandMark } from './BrandMark';
import { CoachAvatar } from './CoachAvatar';
import { ModuleIcon } from './ModuleIcon';
import { ThemeModeSelector } from './ThemeModeSelector';

interface SidebarProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  profile: CoachProfile;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

export function Sidebar({
  activeRoute,
  onNavigate,
  profile,
  themeMode,
  resolvedTheme,
  onChangeThemeMode,
}: SidebarProps) {
  const contextLine = formatClubSeasonLine(
    profile.activeClub,
    profile.activeSeason,
    profile.categoriesSummary
  );

  return (
    <aside
      aria-label="Navegación principal"
      className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-[#E0E5E2] sticky top-0 h-screen"
    >
      <div className="px-4 pt-5 pb-4 border-b border-[#E0E5E2]">
        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="text-left w-full flex items-center gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] focus-visible:ring-offset-2 rounded-lg p-1"
        >
          <BrandMark size="md" />
          <div className="min-w-0 flex-1">
            <span className="font-display font-bold text-[13px] leading-tight tracking-tight text-[#131B18] block">
              {APP_BRAND_NAME}
            </span>
            <span className="text-[10.5px] leading-snug text-[#66756F] block mt-0.5 line-clamp-2">
              {APP_BRAND_SUBTITLE}
            </span>
          </div>
        </button>
        {contextLine && (
          <p className="px-1 mt-2 text-[11px] font-medium text-[#14532D] truncate">
            {contextLine}
          </p>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        <div>
          <p className="px-3 mb-2 text-xs font-medium text-[#66756F]">Principal</p>
          <button
            type="button"
            onClick={() => onNavigate('inicio')}
            aria-current={activeRoute === 'inicio' ? 'page' : undefined}
            className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
              activeRoute === 'inicio'
                ? 'bg-[#E9F2EC] text-[#14532D]'
                : 'text-[#43504B] hover:bg-[#EFF2F0] hover:text-[#131B18]'
            }`}
          >
            <ModuleIcon routeId="inicio" className="w-[18px] h-[18px] shrink-0" />
            <span className="truncate">Panel de inicio</span>
          </button>
        </div>

        <div>
          <p className="px-3 mb-2 text-xs font-medium text-[#66756F]">Módulos</p>
          <div className="space-y-1">
            {MODULES.map((mod) => {
              const isActive = activeRoute === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onNavigate(mod.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                    isActive
                      ? 'bg-[#E9F2EC] text-[#14532D]'
                      : 'text-[#43504B] hover:bg-[#EFF2F0] hover:text-[#131B18]'
                  }`}
                >
                  <ModuleIcon routeId={mod.id} className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate">{mod.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="px-3 mb-2 text-xs font-medium text-[#66756F]">Herramientas</p>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onNavigate('asistente')}
              aria-current={activeRoute === 'asistente' ? 'page' : undefined}
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                activeRoute === 'asistente'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#43504B] hover:bg-[#EFF2F0] hover:text-[#131B18]'
              }`}
            >
              <ModuleIcon routeId="asistente" className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">Asistente inteligente</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('perfil')}
              aria-current={activeRoute === 'perfil' ? 'page' : undefined}
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                activeRoute === 'perfil'
                  ? 'bg-[#E9F2EC] text-[#14532D]'
                  : 'text-[#43504B] hover:bg-[#EFF2F0] hover:text-[#131B18]'
              }`}
            >
              <ModuleIcon routeId="perfil" className="w-[18px] h-[18px] shrink-0" />
              <span className="truncate">Perfil del entrenador</span>
            </button>
          </div>
        </div>
      </nav>

      <div className="p-3 border-t border-[#E0E5E2] space-y-2.5">
        <ThemeModeSelector
          mode={themeMode}
          resolvedTheme={resolvedTheme}
          onChange={onChangeThemeMode}
          compact
        />
        <button
          type="button"
          onClick={() => onNavigate('perfil')}
          className="w-full p-2 rounded-lg flex items-center gap-3 text-left hover:bg-[#EFF2F0] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
        >
          <CoachAvatar profile={profile} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#131B18] truncate">{profile.fullName}</p>
            <p className="text-xs text-[#66756F] truncate">Perfil, firma y apariencia</p>
          </div>
          <ChevronRight className="w-4 h-4 text-[#66756F] shrink-0" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
