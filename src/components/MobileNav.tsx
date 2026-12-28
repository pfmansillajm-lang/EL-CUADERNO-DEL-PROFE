import { Menu, X } from 'lucide-react';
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

interface MobileNavProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  profile: CoachProfile;
  drawerOpen: boolean;
  onToggleDrawer: (open: boolean) => void;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

const ROUTE_TITLES: Record<RouteId, string> = {
  inicio: APP_BRAND_NAME,
  'mi-biblioteca': 'Mi Biblioteca',
  bibliografia: 'Bibliografía',
  planificador: 'Planificador',
  'preparacion-fisica': 'Preparación Física',
  pizarra: 'Pizarra de Fútbol',
  asistente: 'Asistente inteligente',
  perfil: 'Perfil del entrenador',
};

const QUICK_TABS: Array<{ id: RouteId; label: string }> = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'planificador', label: 'Planificador' },
  { id: 'mi-biblioteca', label: 'Biblioteca' },
  { id: 'preparacion-fisica', label: 'Físico' },
];

export function MobileNav({
  activeRoute,
  onNavigate,
  profile,
  drawerOpen,
  onToggleDrawer,
  themeMode,
  resolvedTheme,
  onChangeThemeMode,
}: MobileNavProps) {
  const handleSelect = (route: RouteId) => {
    onNavigate(route);
    onToggleDrawer(false);
  };

  const contextLine = formatClubSeasonLine(
    profile.activeClub,
    profile.activeSeason,
    profile.categoriesSummary
  );
  const isSecondaryRoute = !QUICK_TABS.some((tab) => tab.id === activeRoute);

  return (
    <>
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-white/95 backdrop-blur-sm border-b border-[#E0E5E2] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onToggleDrawer(true)}
          aria-label="Abrir menú de navegación"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-lg text-[#131B18] hover:bg-[#EFF2F0] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          {activeRoute === 'inicio' && <BrandMark size="sm" />}
          <span className="font-display font-bold text-sm sm:text-base tracking-tight text-[#131B18] truncate">
            {ROUTE_TITLES[activeRoute]}
          </span>
        </div>

        <button
          type="button"
          onClick={() => handleSelect('perfil')}
          aria-label="Abrir perfil del entrenador"
          className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
        >
          <CoachAvatar profile={profile} size="sm" />
        </button>
      </header>

      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación"
        >
          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={() => onToggleDrawer(false)}
            className="fixed inset-0 bg-[#0E1713]/50 backdrop-blur-[1px]"
          />

          <div className="relative w-[84%] max-w-xs h-full bg-white border-r border-[#E0E5E2] flex flex-col z-10">
            <div className="px-4 py-4 border-b border-[#E0E5E2] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandMark size="sm" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-[13px] leading-tight text-[#131B18] truncate">
                    {APP_BRAND_NAME}
                  </p>
                  <p className="text-[10px] text-[#66756F] truncate mt-0.5">
                    {APP_BRAND_SUBTITLE}
                  </p>
                  {contextLine && (
                    <p className="text-[10.5px] font-medium text-[#14532D] truncate">
                      {contextLine}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleDrawer(false)}
                aria-label="Cerrar menú"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-lg text-[#43504B] hover:bg-[#EFF2F0]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              <div>
                <button
                  type="button"
                  onClick={() => handleSelect('inicio')}
                  aria-current={activeRoute === 'inicio' ? 'page' : undefined}
                  className={`w-full min-h-[48px] px-3.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors ${
                    activeRoute === 'inicio'
                      ? 'bg-[#E9F2EC] text-[#14532D]'
                      : 'text-[#43504B] hover:bg-[#EFF2F0]'
                  }`}
                >
                  <ModuleIcon routeId="inicio" className="w-5 h-5 shrink-0" />
                  <span>Panel de inicio</span>
                </button>
              </div>

              <div>
                <p className="px-3.5 mb-2 text-xs font-medium text-[#66756F]">Módulos</p>
                <div className="space-y-1">
                  {MODULES.map((mod) => {
                    const isActive = activeRoute === mod.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => handleSelect(mod.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full min-h-[48px] px-3.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-[#E9F2EC] text-[#14532D]'
                            : 'text-[#43504B] hover:bg-[#EFF2F0]'
                        }`}
                      >
                        <ModuleIcon routeId={mod.id} className="w-5 h-5 shrink-0" />
                        <span>{mod.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="px-3.5 mb-2 text-xs font-medium text-[#66756F]">Herramientas</p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleSelect('asistente')}
                    aria-current={activeRoute === 'asistente' ? 'page' : undefined}
                    className={`w-full min-h-[48px] px-3.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors ${
                      activeRoute === 'asistente'
                        ? 'bg-[#E9F2EC] text-[#14532D]'
                        : 'text-[#43504B] hover:bg-[#EFF2F0]'
                    }`}
                  >
                    <ModuleIcon routeId="asistente" className="w-5 h-5 shrink-0" />
                    <span>Asistente inteligente</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelect('perfil')}
                    aria-current={activeRoute === 'perfil' ? 'page' : undefined}
                    className={`w-full min-h-[48px] px-3.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors ${
                      activeRoute === 'perfil'
                        ? 'bg-[#E9F2EC] text-[#14532D]'
                        : 'text-[#43504B] hover:bg-[#EFF2F0]'
                    }`}
                  >
                    <ModuleIcon routeId="perfil" className="w-5 h-5 shrink-0" />
                    <span>Perfil del entrenador</span>
                  </button>
                </div>
              </div>
            </nav>

            <div className="p-4 border-t border-[#E0E5E2] space-y-3">
              <ThemeModeSelector
                mode={themeMode}
                resolvedTheme={resolvedTheme}
                onChange={onChangeThemeMode}
                compact
              />
              <div className="flex items-center gap-3">
                <CoachAvatar profile={profile} size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#131B18] truncate">
                    {profile.fullName}
                  </p>
                  <p className="text-xs text-[#66756F] truncate">{profile.specialty}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Accesos rápidos"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white/95 backdrop-blur-sm border-t border-[#E0E5E2] grid grid-cols-5"
      >
        {QUICK_TABS.map((tab) => {
          const isActive = activeRoute === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelect(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#14532D] ${
                isActive ? 'text-[#14532D]' : 'text-[#66756F]'
              }`}
            >
              <ModuleIcon routeId={tab.id} className="w-5 h-5 shrink-0" />
              <span className="truncate max-w-full px-1">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onToggleDrawer(true)}
          aria-expanded={drawerOpen}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#14532D] ${
            drawerOpen || isSecondaryRoute ? 'text-[#14532D]' : 'text-[#66756F]'
          }`}
        >
          <Menu className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Más</span>
        </button>
      </nav>
    </>
  );
}
