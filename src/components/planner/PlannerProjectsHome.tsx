import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CalendarRange,
  ClipboardList,
  FolderKanban,
  Search,
  Settings,
} from 'lucide-react';
import {
  Club,
  SEASON_PHASE_LABELS,
  Season,
  Team,
} from '../../types/domain';
import {
  PlanNode,
  PlannerMicrocycle,
  PlannerSession,
} from '../../types/planner';

interface PlannerProjectsHomeProps {
  clubs: Club[];
  teams: Team[];
  seasons: Season[];
  nodes: PlanNode[];
  microcycles: PlannerMicrocycle[];
  sessions: PlannerSession[];
  onOpenProject: (seasonId: string, initialView?: 'overview' | 'weekly' | 'field') => void;
  onOpenSettings: (tab?: 'clubs' | 'teams' | 'seasons') => void;
}

function formatDateShort(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function PlannerProjectsHome({
  clubs,
  teams,
  seasons,
  nodes,
  microcycles,
  sessions,
  onOpenProject,
  onOpenSettings,
}: PlannerProjectsHomeProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');

  const archivedCount = useMemo(
    () => seasons.filter((s) => s.archived).length,
    [seasons]
  );

  const visibleProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return seasons
      .filter((season) => {
        if (!showArchived && season.archived) return false;
        if (!q) return true;
        const clubName = clubs.find((c) => c.id === season.clubId)?.name ?? '';
        const team = teams.find((t) => t.id === season.teamId);
        const haystack = [
          season.name,
          season.periodLabel,
          SEASON_PHASE_LABELS[season.phase],
          clubName,
          team?.name ?? '',
          team?.categoryName ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        // Priorizar proyectos activos y luego los más recientemente actualizados o iniciados
        if (a.archived !== b.archived) return a.archived ? 1 : -1;
        const dateA = a.updatedAt || a.startDate || a.createdAt;
        const dateB = b.updatedAt || b.startDate || b.createdAt;
        return dateB.localeCompare(dateA);
      });
  }, [seasons, clubs, teams, showArchived, search]);

  const metricsBySeason = useMemo(() => {
    const map = new Map<
      string,
      { stagesCount: number; weeksCount: number; sessionsCount: number }
    >();
    for (const season of seasons) {
      const seasonNodes = nodes.filter((n) => n.seasonId === season.id);
      const stagesCount =
        seasonNodes.length > 0 ? seasonNodes.length : season.stages.length;
      const weeksCount = microcycles.filter((m) => m.seasonId === season.id).length;
      const sessionsCount = sessions.filter((s) => s.seasonId === season.id).length;
      map.set(season.id, { stagesCount, weeksCount, sessionsCount });
    }
    return map;
  }, [seasons, nodes, microcycles, sessions]);

  return (
    <section className="space-y-5" aria-label="Mis proyectos de planificación">
      {/* Barra superior compacta: filtro secundario de archivados + acceso a configuración */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {seasons.length > 2 && (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search
                className="w-4 h-4 text-[#66756F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar proyecto, club o equipo..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E0E5E2] bg-white focus:outline-none focus:border-[#14532D]"
              />
            </div>
          )}

          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              aria-pressed={showArchived}
              className={`min-h-[40px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                showArchived
                  ? 'border-[#14532D] bg-[#E9F2EC] text-[#14532D]'
                  : 'border-[#E0E5E2] bg-white text-[#66756F] hover:text-[#131B18]'
              }`}
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              {showArchived
                ? `Ocultar archivados (${archivedCount})`
                : `Ver archivados (${archivedCount})`}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenSettings('clubs')}
          className="min-h-[40px] px-3.5 rounded-lg border border-[#E0E5E2] bg-white hover:border-[#14532D]/50 hover:text-[#14532D] text-xs font-medium text-[#43504B] inline-flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto transition-colors"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          Contexto y configuración
        </button>
      </div>

      {/* Estado vacío */}
      {visibleProjects.length === 0 ? (
        <div className="bg-white border border-[#E0E5E2] rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center mx-auto">
            <FolderKanban className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="font-display font-bold text-lg text-[#131B18]">
              {search.trim()
                ? 'No hay proyectos que coincidan con tu búsqueda'
                : seasons.length === 0
                  ? 'Todavía no tenés proyectos deportivos creados'
                  : 'No hay proyectos activos para mostrar'}
            </h2>
            <p className="text-sm text-[#43504B]">
              {search.trim()
                ? 'Probá con otro nombre de proyecto, club o equipo.'
                : seasons.length === 0
                  ? 'Desde «Contexto y configuración» podés registrar tu club, equipo y temporada para abrirla como proyecto.'
                  : 'Activá «Ver archivados» para consultar proyectos anteriores o creá una nueva temporada en «Contexto y configuración».'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {search.trim() ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="min-h-[42px] px-4 rounded-lg border border-[#E0E5E2] bg-white text-sm font-medium text-[#131B18]"
              >
                Limpiar búsqueda
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenSettings('seasons')}
                className="min-h-[42px] px-4 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center gap-2"
              >
                Ir a Temporadas en configuración
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {visibleProjects.map((project) => {
            const club = clubs.find((c) => c.id === project.clubId);
            const team = teams.find((t) => t.id === project.teamId);
            const metrics = metricsBySeason.get(project.id) ?? {
              stagesCount: 0,
              weeksCount: 0,
              sessionsCount: 0,
            };

            const periodText = [
              project.periodLabel.trim(),
              project.startDate || project.endDate
                ? `${formatDateShort(project.startDate) || 'Inicio s/f'} — ${formatDateShort(project.endDate) || 'Fin s/f'}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ');

            const contextParts = [
              club?.name || '',
              team?.name || '',
              team?.categoryName && team.categoryName !== team.name
                ? team.categoryName
                : '',
            ].filter(Boolean);

            return (
              <article
                key={project.id}
                className={`group rounded-2xl border bg-white p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors ${
                  project.archived
                    ? 'border-[#E0E5E2] opacity-80'
                    : 'border-[#E0E5E2] hover:border-[#14532D]/50'
                }`}
              >
                <div className="space-y-4">
                  {/* Encabezado del proyecto + escudo opcional */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-semibold text-[#14532D]">
                          {SEASON_PHASE_LABELS[project.phase]}
                        </span>
                        {project.archived && (
                          <span className="text-[#66756F] font-medium">· Archivado</span>
                        )}
                      </div>

                      <h2 className="font-display font-bold text-xl sm:text-2xl text-[#131B18] leading-tight tracking-tight">
                        {project.name}
                      </h2>

                      {contextParts.length > 0 && (
                        <p className="text-sm text-[#43504B] leading-snug">
                          {contextParts.join(' · ')}
                        </p>
                      )}
                    </div>

                    {club?.logoUrl ? (
                      <img
                        src={club.logoUrl}
                        alt={`Escudo de ${club.name}`}
                        className="w-11 h-11 rounded-lg object-contain border border-[#E0E5E2] bg-white p-1 shrink-0"
                      />
                    ) : null}
                  </div>

                  {/* Período de trabajo */}
                  {periodText && (
                    <p className="text-xs font-mono text-[#66756F] flex items-center gap-1.5">
                      <CalendarRange className="w-3.5 h-3.5 text-[#14532D] shrink-0" aria-hidden="true" />
                      <span>{periodText}</span>
                    </p>
                  )}

                  {/* Objetivos generales (extracto opcional) */}
                  {project.generalObjectives && (
                    <p className="text-xs text-[#43504B] leading-relaxed line-clamp-2">
                      {project.generalObjectives}
                    </p>
                  )}

                  {/* Resumen conciso de estructura operativa */}
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#EFF2F0]">
                    <div>
                      <p className="font-mono tabular-nums text-lg font-semibold text-[#131B18]">
                        {metrics.stagesCount}
                      </p>
                      <p className="text-[11px] text-[#66756F]">
                        {metrics.stagesCount === 1 ? 'Etapa / bloque' : 'Etapas / bloques'}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono tabular-nums text-lg font-semibold text-[#14532D]">
                        {metrics.weeksCount}
                      </p>
                      <p className="text-[11px] text-[#66756F]">
                        {metrics.weeksCount === 1 ? 'Semana' : 'Semanas'}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono tabular-nums text-lg font-semibold text-[#7A4F0B]">
                        {metrics.sessionsCount}
                      </p>
                      <p className="text-[11px] text-[#66756F]">
                        {metrics.sessionsCount === 1 ? 'Sesión' : 'Sesiones'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Acciones */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id, 'overview')}
                    className="flex-1 min-w-[160px] min-h-[44px] px-4 py-2.5 rounded-lg bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Abrir proyecto</span>
                    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>

                  {metrics.sessionsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id, 'field')}
                      title="Abrir directamente en modo Consulta cancha"
                      className="min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#C4D9CC] bg-[#E9F2EC] hover:bg-[#DCEBE1] text-[#14532D] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Cancha</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
