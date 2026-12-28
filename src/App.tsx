import { useEffect, useState } from 'react';
import { AssistantView } from './components/AssistantView';
import { DashboardView } from './components/DashboardView';
import { KnowledgeView } from './components/knowledge/KnowledgeView';
import { LibraryView } from './components/library/LibraryView';
import { MobileNav } from './components/MobileNav';
import { ModuleOverviewView } from './components/ModuleOverviewView';
import { PlannerView } from './components/planner/PlannerView';
import { ProfileView } from './components/ProfileView';
import { Sidebar } from './components/Sidebar';
import { MODULES } from './data/modules';
import { APP_BRAND_NAME, APP_BRAND_SUBTITLE } from './services/exportIdentity';
import { loadProfileSync, profileRepository } from './services/profileRepository';
import {
  applyThemeMode,
  getStoredThemeMode,
  ResolvedTheme,
  resolveThemeMode,
  saveThemeMode,
  subscribeSystemTheme,
  ThemeMode,
} from './services/themeService';
import { CoachProfile, RouteId } from './types/domain';

const VALID_ROUTES = new Set<RouteId>([
  'inicio',
  'mi-biblioteca',
  'bibliografia',
  'planificador',
  'preparacion-fisica',
  'pizarra',
  'asistente',
  'perfil',
]);

function readRouteFromHash(): RouteId {
  const hash = window.location.hash.replace(/^#\/?/, '').trim() as RouteId;
  return VALID_ROUTES.has(hash) ? hash : 'inicio';
}

export default function App() {
  const [activeRoute, setActiveRoute] = useState<RouteId>(() => readRouteFromHash());
  const [profile, setProfile] = useState<CoachProfile>(() => loadProfileSync());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveThemeMode(getStoredThemeMode())
  );

  useEffect(() => {
    setResolvedTheme(applyThemeMode(themeMode));
    if (themeMode !== 'auto') return;
    return subscribeSystemTheme((nextResolved) => {
      applyThemeMode('auto');
      setResolvedTheme(nextResolved);
    });
  }, [themeMode]);

  const handleChangeThemeMode = (nextMode: ThemeMode) => {
    setThemeMode(nextMode);
    setResolvedTheme(saveThemeMode(nextMode));
  };

  useEffect(() => {
    let active = true;
    profileRepository.load().then((loaded) => {
      if (active) setProfile(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setActiveRoute(readRouteFromHash());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleNavigate = (route: RouteId) => {
    setActiveRoute(route);
    setDrawerOpen(false);
    const nextHash = route === 'inicio' ? '#/' : `#/${route}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSaveProfile = async (next: CoachProfile): Promise<CoachProfile> => {
    const saved = await profileRepository.save(next);
    setProfile(saved);
    return saved;
  };

  const handleResetProfile = async (): Promise<CoachProfile> => {
    const fresh = await profileRepository.reset();
    setProfile(fresh);
    return fresh;
  };

  const activeModule = MODULES.find((m) => m.id === activeRoute);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7F6] text-[#131B18]">
      <Sidebar
        activeRoute={activeRoute}
        onNavigate={handleNavigate}
        profile={profile}
        themeMode={themeMode}
        resolvedTheme={resolvedTheme}
        onChangeThemeMode={handleChangeThemeMode}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <MobileNav
          activeRoute={activeRoute}
          onNavigate={handleNavigate}
          profile={profile}
          drawerOpen={drawerOpen}
          onToggleDrawer={setDrawerOpen}
          themeMode={themeMode}
          resolvedTheme={resolvedTheme}
          onChangeThemeMode={handleChangeThemeMode}
        />

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-6 lg:pt-9 pb-24 lg:pb-12">
          {activeRoute === 'inicio' && (
            <DashboardView profile={profile} onNavigate={handleNavigate} />
          )}

          {activeRoute === 'mi-biblioteca' && (
            <LibraryView profile={profile} onNavigate={handleNavigate} />
          )}

          {activeRoute === 'bibliografia' && (
            <KnowledgeView profile={profile} onNavigate={handleNavigate} />
          )}

          {activeRoute === 'planificador' && (
            <PlannerView profile={profile} onNavigate={handleNavigate} />
          )}

          {activeModule &&
            activeModule.id !== 'mi-biblioteca' &&
            activeModule.id !== 'bibliografia' &&
            activeModule.id !== 'planificador' && (
              <ModuleOverviewView
                key={activeModule.id}
                module={activeModule}
                profile={profile}
                onNavigate={handleNavigate}
              />
            )}

          {activeRoute === 'asistente' && (
            <AssistantView profile={profile} onNavigate={handleNavigate} />
          )}

          {activeRoute === 'perfil' && (
            <ProfileView
              profile={profile}
              onSaveProfile={handleSaveProfile}
              onResetProfile={handleResetProfile}
              onNavigate={handleNavigate}
              themeMode={themeMode}
              resolvedTheme={resolvedTheme}
              onChangeThemeMode={handleChangeThemeMode}
            />
          )}
        </main>

        <footer className="hidden lg:block border-t border-[#E0E5E2] bg-white/60">
          <div className="max-w-6xl mx-auto px-10 py-4 flex items-center justify-between gap-6 text-xs text-[#66756F]">
            <p className="truncate">
              {[
                APP_BRAND_NAME,
                APP_BRAND_SUBTITLE,
                profile.fullName.trim(),
                profile.activeClub.trim(),
                profile.categoriesSummary.trim(),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('perfil')}
              className="hover:text-[#14532D] transition-colors whitespace-nowrap shrink-0"
            >
              Configurar identidad y apariencia
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
