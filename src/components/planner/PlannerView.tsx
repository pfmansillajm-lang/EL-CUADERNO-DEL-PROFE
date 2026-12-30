import { useCallback, useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  ArrowLeft,
  Building2,
  CalendarRange,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Loader2,
  LogOut,
  Users,
  X,
} from 'lucide-react';
import {
  Category,
  Club,
  CoachProfile,
  RouteId,
  Season,
  Team,
} from '../../types/domain';
import {
  signInWithGoogleDrive,
  signOutGoogleDrive,
  subscribeGoogleAuth,
  testFirestoreConnection,
} from '../../services/firebaseClient';
import {
  countLocalPlannerRecords,
  deletePlannerCategory,
  deletePlannerClub,
  deletePlannerSeason,
  deletePlannerTeam,
  loadCloudPlannerData,
  loadLocalPlannerData,
  migrateLocalPlannerToCloud,
  savePlannerCategory,
  savePlannerClub,
  savePlannerSeason,
  savePlannerTeam,
} from '../../services/plannerRepository';
import {
  PlanNode,
  PlannerMicrocycle,
  PlannerSession,
} from '../../types/planner';
import {
  countLocalBuilderRecords,
  deletePlanNode,
  deletePlannerMicrocycle,
  deletePlannerSession,
  loadCloudBuilderData,
  loadLocalBuilderData,
  migrateLocalBuilderToCloud,
  savePlanNode,
  savePlannerMicrocycle,
  savePlannerSession,
} from '../../services/plannerBuilderRepository';
import { BuilderSubView, PlannerBuilderView } from './PlannerBuilderView';
import { PlannerClubsSection } from './PlannerClubsSection';
import { PlannerProjectsHome } from './PlannerProjectsHome';
import { PlannerSeasonsSection } from './PlannerSeasonsSection';
import { PlannerTeamsSection } from './PlannerTeamsSection';

interface PlannerViewProps {
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

type PlannerViewMode = 'projects' | 'project' | 'settings';
type SettingsTab = 'clubs' | 'teams' | 'seasons';

function parseReadableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (!raw) return 'Ocurrió un error inesperado.';
  if (raw.includes('permission-denied') || raw.includes('PERMISSION_DENIED')) {
    return 'Permiso denegado en Firestore. Verificá que hayas iniciado sesión con tu cuenta verificada de Google.';
  }
  if (raw.includes('popup-closed-by-user')) {
    return 'Se cerró la ventana de Google antes de completar el acceso.';
  }
  if (raw.includes('popup-blocked')) {
    return 'El navegador bloqueó la ventana emergente de inicio de sesión.';
  }
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      return parsed.error || 'No se pudo completar la operación en la nube.';
    } catch {
      return raw;
    }
  }
  return raw;
}

export function PlannerView({ profile, onNavigate }: PlannerViewProps) {
  const [viewMode, setViewMode] = useState<PlannerViewMode>('projects');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('clubs');
  const [projectInitialView, setProjectInitialView] = useState<BuilderSubView>('overview');
  const [projectOpenSeq, setProjectOpenSeq] = useState<number>(0);
  const [teamsClubFilter, setTeamsClubFilter] = useState<string>('all');
  const [seasonsTeamFilter, setSeasonsTeamFilter] = useState<string>('all');
  const [builderSeasonId, setBuilderSeasonId] = useState<string>('');

  const [clubs, setClubs] = useState<Club[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [planNodes, setPlanNodes] = useState<PlanNode[]>([]);
  const [microcycles, setMicrocycles] = useState<PlannerMicrocycle[]>([]);
  const [sessions, setSessions] = useState<PlannerSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Shared Firebase Auth state (same Google account as Bibliografía / Drive, zero duplication)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [localPendingCount, setLocalPendingCount] = useState(0);
  const [migrating, setMigrating] = useState(false);

  const cloudUid = googleUser?.uid ?? null;
  const ownerId = cloudUid || profile.fullName.trim() || 'owner-local';

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeGoogleAuth((user) => {
      setGoogleUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const refreshData = useCallback(async () => {
    if (!authReady) return;
    setLoading(true);
    setLoadError('');
    try {
      if (cloudUid) {
        const [cloudData, cloudBuilder, pendingLocal, pendingBuilder] = await Promise.all([
          loadCloudPlannerData(cloudUid),
          loadCloudBuilderData(cloudUid),
          countLocalPlannerRecords(),
          countLocalBuilderRecords(),
        ]);
        setClubs(cloudData.clubs);
        setCategories(cloudData.categories);
        setTeams(cloudData.teams);
        setSeasons(cloudData.seasons);
        setPlanNodes(cloudBuilder.nodes);
        setMicrocycles(cloudBuilder.microcycles);
        setSessions(cloudBuilder.sessions);
        setLocalPendingCount(pendingLocal + pendingBuilder);
      } else {
        const [localData, localBuilder] = await Promise.all([
          loadLocalPlannerData(),
          loadLocalBuilderData(),
        ]);
        setClubs(localData.clubs);
        setCategories(localData.categories);
        setTeams(localData.teams);
        setSeasons(localData.seasons);
        setPlanNodes(localBuilder.nodes);
        setMicrocycles(localBuilder.microcycles);
        setSessions(localBuilder.sessions);
        setLocalPendingCount(0);
      }
    } catch (err) {
      setLoadError(parseReadableError(err));
    } finally {
      setLoading(false);
    }
  }, [authReady, cloudUid]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const openProject = (seasonId: string, initialView: BuilderSubView = 'overview') => {
    setBuilderSeasonId(seasonId);
    setProjectInitialView(initialView);
    setProjectOpenSeq((n) => n + 1);
    setViewMode('project');
  };

  const openSettings = (tab: SettingsTab = 'clubs') => {
    setSettingsTab(tab);
    setViewMode('settings');
  };

  const openedProject = seasons.find((s) => s.id === builderSeasonId) || seasons[0];

  const handleConnectGoogle = async () => {
    setAuthBusy(true);
    setLoadError('');
    try {
      await signInWithGoogleDrive(true);
    } catch (err) {
      setLoadError(parseReadableError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setAuthBusy(true);
    setLoadError('');
    try {
      await signOutGoogleDrive();
    } catch (err) {
      setLoadError(parseReadableError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMigrateLocal = async () => {
    if (!cloudUid) return;
    setMigrating(true);
    setLoadError('');
    try {
      const [result, builderResult] = await Promise.all([
        migrateLocalPlannerToCloud(cloudUid),
        migrateLocalBuilderToCloud(cloudUid),
      ]);
      const total =
        result.clubs +
        result.categories +
        result.teams +
        result.seasons +
        builderResult.nodes +
        builderResult.microcycles +
        builderResult.sessions;
      setFeedback(
        total > 0
          ? `Sincronización completa: ${result.clubs} clubes, ${result.categories} categorías, ${result.teams} equipos, ${result.seasons} temporadas, ${builderResult.nodes} piezas, ${builderResult.microcycles} microciclos y ${builderResult.sessions} sesiones subidos sin duplicados.`
          : 'Tus datos locales ya estaban sincronizados en tu cuenta en la nube.'
      );
      await refreshData();
    } catch (err) {
      setLoadError(parseReadableError(err));
    } finally {
      setMigrating(false);
    }
  };

  // Club handlers
  const handleSaveClub = async (club: Club, isNew: boolean) => {
    const saved = await savePlannerClub(club, cloudUid, isNew);
    setClubs((prev) =>
      [saved, ...prev.filter((c) => c.id !== saved.id)].sort((a, b) =>
        a.name.localeCompare(b.name, 'es')
      )
    );
    setFeedback(isNew ? `Club «${saved.name}» registrado.` : `Cambios guardados en «${saved.name}».`);
  };

  const handleDeleteClub = async (clubId: string) => {
    await deletePlannerClub(clubId, cloudUid);
    setClubs((prev) => prev.filter((c) => c.id !== clubId));
    setFeedback('Club eliminado.');
  };

  // Category handlers
  const handleSaveCategory = async (category: Category, isNew: boolean): Promise<Category> => {
    const saved = await savePlannerCategory(category, cloudUid, isNew);
    setCategories((prev) =>
      [saved, ...prev.filter((c) => c.id !== saved.id)].sort((a, b) =>
        a.name.localeCompare(b.name, 'es')
      )
    );
    // Actualizar snapshot categoryName en equipos locales en pantalla si se editó el nombre
    if (!isNew) {
      setTeams((prev) =>
        prev.map((t) => (t.categoryId === saved.id ? { ...t, categoryName: saved.name } : t))
      );
    }
    setFeedback(
      isNew
        ? `Categoría «${saved.name}» creada.`
        : `Categoría «${saved.name}» actualizada.`
    );
    return saved;
  };

  const handleDeleteCategory = async (categoryId: string) => {
    await deletePlannerCategory(categoryId, cloudUid);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    setFeedback('Categoría eliminada.');
  };

  // Team handlers
  const handleSaveTeam = async (team: Team, isNew: boolean) => {
    const saved = await savePlannerTeam(team, cloudUid, isNew);
    setTeams((prev) =>
      [saved, ...prev.filter((t) => t.id !== saved.id)].sort((a, b) =>
        a.name.localeCompare(b.name, 'es')
      )
    );
    setFeedback(isNew ? `Equipo «${saved.name}» registrado.` : `Cambios guardados en «${saved.name}».`);
  };

  const handleDeleteTeam = async (teamId: string) => {
    await deletePlannerTeam(teamId, cloudUid);
    setTeams((prev) => prev.filter((t) => t.id !== teamId));
    setFeedback('Equipo eliminado.');
  };

  // Season handlers
  const handleSaveSeason = async (season: Season, isNew: boolean) => {
    const saved = await savePlannerSeason(season, cloudUid, isNew);
    setSeasons((prev) =>
      [saved, ...prev.filter((s) => s.id !== saved.id)].sort((a, b) =>
        (b.startDate || b.createdAt).localeCompare(a.startDate || a.createdAt)
      )
    );
    setFeedback(
      isNew ? `Temporada «${saved.name}» creada.` : `Cambios guardados en «${saved.name}».`
    );
  };

  const handleDeleteSeason = async (seasonId: string) => {
    await deletePlannerSeason(seasonId, cloudUid);
    setSeasons((prev) => prev.filter((s) => s.id !== seasonId));
    setFeedback('Temporada eliminada.');
  };

  // Stage 2A builder handlers
  const handleSaveNode = async (node: PlanNode, isNew: boolean): Promise<PlanNode> => {
    const saved = await savePlanNode(node, cloudUid, isNew);
    setPlanNodes((prev) =>
      [saved, ...prev.filter((n) => n.id !== saved.id)].sort(
        (a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es')
      )
    );
    return saved;
  };

  const handleDeleteNode = async (nodeId: string) => {
    await deletePlanNode(nodeId, cloudUid);
    setPlanNodes((prev) => prev.filter((n) => n.id !== nodeId));
  };

  const handleSaveMicrocycle = async (
    micro: PlannerMicrocycle,
    isNew: boolean
  ): Promise<PlannerMicrocycle> => {
    const saved = await savePlannerMicrocycle(micro, cloudUid, isNew);
    setMicrocycles((prev) =>
      [saved, ...prev.filter((m) => m.id !== saved.id)].sort(
        (a, b) => a.order - b.order || a.number - b.number
      )
    );
    return saved;
  };

  const handleDeleteMicrocycle = async (microId: string) => {
    await deletePlannerMicrocycle(microId, cloudUid);
    setMicrocycles((prev) => prev.filter((m) => m.id !== microId));
  };

  const handleSaveSession = async (
    session: PlannerSession,
    isNew: boolean
  ): Promise<PlannerSession> => {
    const saved = await savePlannerSession(session, cloudUid, isNew);
    setSessions((prev) =>
      [saved, ...prev.filter((s) => s.id !== saved.id)].sort(
        (a, b) => a.order - b.order || (a.date || '').localeCompare(b.date || '')
      )
    );
    return saved;
  };

  const handleDeleteSession = async (sessionId: string) => {
    await deletePlannerSession(sessionId, cloudUid);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Breadcrumb */}
      <nav aria-label="Ruta de navegación" className="flex flex-wrap items-center gap-2 text-xs text-[#66756F]">
        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="hover:text-[#14532D] transition-colors"
        >
          Inicio
        </button>
        <span aria-hidden="true">/</span>
        {viewMode === 'projects' ? (
          <span className="text-[#131B18] font-medium">Planificador</span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setViewMode('projects')}
              className="hover:text-[#14532D] transition-colors"
            >
              Planificador
            </button>
            <span aria-hidden="true">/</span>
            <span className="text-[#131B18] font-medium truncate max-w-[260px]">
              {viewMode === 'project'
                ? openedProject?.name || 'Proyecto'
                : 'Contexto y configuración'}
            </span>
          </>
        )}
      </nav>

      {/* Header (compacto y orientado a proyectos; dentro de un proyecto abierto el encabezado lo aporta PlannerBuilderView) */}
      {viewMode === 'projects' && (
        <header className="space-y-1">
          <p className="text-xs font-medium text-[#14532D]">Planificador</p>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#131B18] tracking-tight">
            Mis proyectos
          </h1>
          <p className="text-sm text-[#43504B] max-w-2xl">
            Entrá directo a tu proyecto deportivo para ver la planificación general, organizar
            semanas y sesiones o abrir la consulta rápida en cancha.
          </p>
        </header>
      )}

      {viewMode === 'settings' && (
        <header className="space-y-3">
          <button
            type="button"
            onClick={() => setViewMode('projects')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#14532D] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a Mis proyectos
          </button>
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#66756F]">Configuración secundaria</p>
            <h1 className="font-display font-bold text-2xl text-[#131B18] tracking-tight">
              Contexto y configuración
            </h1>
            <p className="text-sm text-[#43504B] max-w-2xl">
              Administrá tus clubes, equipos, categorías y temporadas. Los cambios se aplican
              directamente a tus proyectos existentes sin duplicar registros.
            </p>
          </div>
        </header>
      )}

      {/* Compact sync status strip (reuses existing Google Auth + Firestore without altering Drive card) */}
      <div
        className={`rounded-xl border px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
          cloudUid
            ? 'bg-white border-[#CFE0D5] text-[#131B18]'
            : 'bg-white border-[#E0E5E2] text-[#43504B]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Cloud
            className={`w-3.5 h-3.5 shrink-0 ${
              cloudUid ? 'text-[#14532D]' : 'text-[#66756F]'
            }`}
          />
          {cloudUid ? (
            <p className="leading-snug truncate">
              <span className="font-semibold text-[#14532D]">Nube activa</span>
              {googleUser?.email ? ` · ${googleUser.email}` : ''}
            </p>
          ) : (
            <p className="leading-snug">
              <span className="font-semibold text-[#131B18]">Modo local.</span>{' '}
              Conectá tu cuenta Google para ver y sincronizar tus proyectos en la nube.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {cloudUid ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleDisconnectGoogle()}
              className="px-2.5 py-1 min-h-[30px] rounded-lg border border-[#E0E5E2] bg-white text-[11px] font-medium text-[#43504B] hover:text-[#9E2A2B] hover:border-[#E5B8B8] inline-flex items-center gap-1"
            >
              <LogOut className="w-3 h-3" />
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleConnectGoogle()}
              className="px-3 py-1 min-h-[32px] rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {authBusy ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Cloud className="w-3 h-3" />
              )}
              Conectar Google
            </button>
          )}
        </div>
      </div>

      {/* Pending local migration banner (only when signed in and local records exist) */}
      {cloudUid && localPendingCount > 0 && (
        <div className="rounded-xl border border-[#EADBBF] bg-[#FAF5EB] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5B3B08]">
          <div className="flex items-start gap-2.5">
            <CloudUpload className="w-4 h-4 shrink-0 mt-0.5 text-[#7A4F0B]" />
            <p>
              Hay <strong>{localPendingCount}</strong>{' '}
              {localPendingCount === 1
                ? 'registro guardado localmente'
                : 'registros guardados localmente'}{' '}
              en este dispositivo. Podés sincronizarlos con tu cuenta en la nube (se evita cualquier
              duplicación).
            </p>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={() => void handleMigrateLocal()}
            className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#7A4F0B] hover:bg-[#5E3C07] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            {migrating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Sincronizar con mi cuenta
          </button>
        </div>
      )}

      {/* Feedback / Error banners */}
      {feedback && (
        <div className="rounded-xl border border-[#BFD8C7] bg-[#E9F2EC] px-4 py-3 text-sm text-[#14532D] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Cerrar aviso"
            className="text-[#14532D]/70 hover:text-[#14532D]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loadError && (
        <div className="rounded-xl border border-[#F2D1D1] bg-[#FDF2F2] px-4 py-3 text-sm text-[#9E2A2B]">
          {loadError}
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-10 text-center text-sm text-[#66756F] inline-flex items-center justify-center gap-2 w-full">
          <Loader2 className="w-4 h-4 animate-spin text-[#14532D]" />
          Cargando tus proyectos...
        </div>
      ) : viewMode === 'projects' ? (
        <PlannerProjectsHome
          clubs={clubs}
          teams={teams}
          seasons={seasons}
          nodes={planNodes}
          microcycles={microcycles}
          sessions={sessions}
          onOpenProject={openProject}
          onOpenSettings={openSettings}
        />
      ) : viewMode === 'project' ? (
        <PlannerBuilderView
          key={`proj-${projectOpenSeq}`}
          clubs={clubs}
          teams={teams}
          seasons={seasons}
          selectedSeasonId={builderSeasonId || seasons[0]?.id || ''}
          onSelectSeason={setBuilderSeasonId}
          nodes={planNodes}
          microcycles={microcycles}
          sessions={sessions}
          ownerId={ownerId}
          cloudUid={cloudUid}
          initialSubView={projectInitialView}
          onSaveSeason={handleSaveSeason}
          onSaveNode={handleSaveNode}
          onDeleteNode={handleDeleteNode}
          onSaveMicrocycle={handleSaveMicrocycle}
          onDeleteMicrocycle={handleDeleteMicrocycle}
          onSaveSession={handleSaveSession}
          onDeleteSession={handleDeleteSession}
          onBackToProjects={() => setViewMode('projects')}
          onGoToSeasons={() => openSettings('seasons')}
        />
      ) : (
        <div className="space-y-5">
          {/* Tabs de Contexto y configuración */}
          <div className="border-b border-[#E0E5E2] flex gap-6 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSettingsTab('clubs')}
              className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 ${
                settingsTab === 'clubs'
                  ? 'border-[#14532D] text-[#14532D]'
                  : 'border-transparent text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              <Building2 className="w-4 h-4" />
              Clubes ({clubs.length})
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('teams')}
              className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 ${
                settingsTab === 'teams'
                  ? 'border-[#14532D] text-[#14532D]'
                  : 'border-transparent text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              <Users className="w-4 h-4" />
              Equipos y categorías ({teams.length})
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('seasons')}
              className={`pb-3 text-sm font-medium border-b-2 whitespace-nowrap min-h-[44px] inline-flex items-center gap-1.5 ${
                settingsTab === 'seasons'
                  ? 'border-[#14532D] text-[#14532D]'
                  : 'border-transparent text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              <CalendarRange className="w-4 h-4" />
              Temporadas ({seasons.length})
            </button>
          </div>

          {settingsTab === 'clubs' && (
            <PlannerClubsSection
              clubs={clubs}
              teams={teams}
              seasons={seasons}
              ownerId={ownerId}
              onSaveClub={handleSaveClub}
              onDeleteClub={handleDeleteClub}
              onSelectClubTeams={(clubId) => {
                setTeamsClubFilter(clubId);
                setSettingsTab('teams');
              }}
            />
          )}

          {settingsTab === 'teams' && (
            <PlannerTeamsSection
              key={`teams-${teamsClubFilter}`}
              clubs={clubs}
              categories={categories}
              teams={teams}
              seasons={seasons}
              ownerId={ownerId}
              initialClubFilter={teamsClubFilter}
              onSaveCategory={handleSaveCategory}
              onDeleteCategory={handleDeleteCategory}
              onSaveTeam={handleSaveTeam}
              onDeleteTeam={handleDeleteTeam}
              onSelectTeamSeasons={(teamId) => {
                setSeasonsTeamFilter(teamId);
                setSettingsTab('seasons');
              }}
              onGoToClubs={() => setSettingsTab('clubs')}
            />
          )}

          {settingsTab === 'seasons' && (
            <PlannerSeasonsSection
              key={`seasons-${seasonsTeamFilter}`}
              clubs={clubs}
              teams={teams}
              seasons={seasons}
              ownerId={ownerId}
              initialTeamFilter={seasonsTeamFilter}
              onSaveSeason={handleSaveSeason}
              onDeleteSeason={handleDeleteSeason}
              onGoToTeams={() => setSettingsTab('teams')}
              onOpenSeasonBuilder={(seasonId) => openProject(seasonId, 'overview')}
            />
          )}
        </div>
      )}

      {/* Nota discreta al pie */}
      {viewMode === 'projects' && (
        <p className="text-xs text-[#66756F] border-t border-[#E0E5E2] pt-4 leading-relaxed">
          Tus clubes, equipos, categorías y temporadas se conservan intactos en{' '}
          <button
            type="button"
            onClick={() => openSettings('clubs')}
            className="font-medium text-[#14532D] hover:underline"
          >
            Contexto y configuración
          </button>
          . Cada temporada existente se abre aquí directamente como un proyecto deportivo.
        </p>
      )}
    </div>
  );
}
