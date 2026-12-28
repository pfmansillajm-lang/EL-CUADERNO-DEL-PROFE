import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { MODULES } from '../data/modules';
import {
  APP_BRAND_NAME,
  APP_BRAND_SUBTITLE,
  formatClubSeasonLine,
} from '../services/exportIdentity';
import { AUTHORSHIP_LABELS } from '../services/profileRepository';
import { CoachProfile, RouteId } from '../types/domain';
import { BrandMark } from './BrandMark';
import { CoachAvatar } from './CoachAvatar';
import { ModuleIcon } from './ModuleIcon';

interface DashboardViewProps {
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_pitch_alsina_1798238370238.jpg';
const DESK_IMAGE = '/src/assets/images/coaching_methodology_desk_1798238372021.jpg';

export function DashboardView({ profile, onNavigate }: DashboardViewProps) {
  const heroContextLine = formatClubSeasonLine(
    profile.activeClub,
    profile.activeSeason
  );
  const identityContextLine = formatClubSeasonLine(
    profile.activeClub ? `Club: ${profile.activeClub.trim()}` : '',
    profile.categoriesSummary ? `Categoría: ${profile.categoriesSummary.trim()}` : ''
  );

  return (
    <div className="space-y-10 pb-10">
      {/* Encabezado principal sobre fotografía editorial */}
      <section className="relative overflow-hidden rounded-2xl bg-[#0E1713] border border-[#24312B] min-h-[260px] flex flex-col justify-end">
        <img
          src={HERO_IMAGE}
          alt="Cancha de entrenamiento de fútbol preparada para la jornada"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0E1713] via-[#0E1713]/75 to-[#0E1713]/35"
        />

        <div className="relative z-10 p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-3 mb-3">
              <BrandMark size="lg" variant="on-dark" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-medium text-[#C5DDD0] tracking-wide">
                  {APP_BRAND_SUBTITLE}
                </p>
                {heroContextLine && (
                  <p className="text-xs text-[#9FB0A7] mt-0.5 truncate">
                    {heroContextLine}
                  </p>
                )}
              </div>
            </div>
            <h1 className="font-display font-bold text-3xl sm:text-4xl lg:text-5xl tracking-tight text-white text-balance">
              {APP_BRAND_NAME}
            </h1>
            <p className="mt-3 text-sm sm:text-base text-[#E2E9E5] leading-relaxed max-w-xl">
              Cuaderno profesional de planificación deportiva, preparación física, metodología y biblioteca de conocimiento.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('planificador')}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#14532D] hover:bg-[#196738] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <span>Abrir Planificador</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('perfil')}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/25 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <span>Editar perfil</span>
            </button>
          </div>
        </div>
      </section>

      {/* Identidad activa del entrenador */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-5 border-y border-[#E0E5E2]">
        <div className="flex items-center gap-4 min-w-0">
          <CoachAvatar profile={profile} size="lg" />
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-lg text-[#131B18] truncate">
              {profile.fullName}
            </h2>
            {profile.specialty.trim() && (
              <p className="text-sm text-[#43504B] truncate">{profile.specialty}</p>
            )}
            {identityContextLine && (
              <p className="text-xs text-[#66756F] mt-0.5 truncate">
                {identityContextLine}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('perfil')}
          className="min-h-[44px] px-4 py-2 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
        >
          <span>Personalizar firma y portada</span>
          <ArrowUpRight className="w-4 h-4 text-[#43504B]" aria-hidden="true" />
        </button>
      </section>

      {/* Los cinco módulos principales */}
      <section aria-labelledby="modulos-heading" className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2
              id="modulos-heading"
              className="font-display font-bold text-xl sm:text-2xl text-[#131B18] tracking-tight"
            >
              Módulos de trabajo
            </h2>
            <p className="text-sm text-[#66756F] mt-1">
              Seleccioná un área para conocer su estructura y las funciones previstas en esta plataforma.
            </p>
          </div>
          <p className="text-xs text-[#66756F] tabular-nums shrink-0">5 módulos disponibles</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {MODULES.map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => onNavigate(mod.id)}
              className="group text-left bg-white border border-[#E0E5E2] hover:border-[#14532D]/50 rounded-xl p-6 flex flex-col justify-between transition-colors min-h-[210px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#EFF2F0] group-hover:bg-[#E9F2EC] text-[#14532D] flex items-center justify-center transition-colors shrink-0">
                    <ModuleIcon routeId={mod.id} className="w-5 h-5" />
                  </div>
                  <span className="font-mono text-xs text-[#66756F] tabular-nums">
                    {mod.index}
                  </span>
                </div>

                <h3 className="mt-5 font-display font-bold text-lg text-[#131B18] group-hover:text-[#14532D] transition-colors">
                  {mod.name}
                </h3>
                <p className="mt-1.5 text-sm text-[#43504B] leading-relaxed">
                  {mod.tagline}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-[#EFF2F0] flex items-end justify-between gap-3">
                <p className="text-xs text-[#66756F] leading-relaxed line-clamp-2">
                  {mod.capabilities.map((c) => c.title).join(' · ')}
                </p>
                <ArrowRight
                  className="w-4 h-4 text-[#66756F] group-hover:text-[#14532D] group-hover:translate-x-0.5 transition-transform shrink-0 mb-0.5"
                  aria-hidden="true"
                />
              </div>
            </button>
          ))}

          {/* Acceso destacado al Asistente Inteligente */}
          <button
            type="button"
            onClick={() => onNavigate('asistente')}
            className="group text-left bg-[#0E1713] border border-[#0E1713] hover:border-[#14532D] rounded-xl p-6 flex flex-col justify-between transition-colors min-h-[210px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] focus-visible:ring-offset-2"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/10 text-[#C5DDD0] flex items-center justify-center shrink-0">
                  <ModuleIcon routeId="asistente" className="w-5 h-5" />
                </div>
                <span className="text-xs text-[#9FB0A7]">Próxima integración</span>
              </div>

              <h3 className="mt-5 font-display font-bold text-lg text-white">
                Asistente inteligente
              </h3>
              <p className="mt-1.5 text-sm text-[#C8D1CC] leading-relaxed">
                Búsqueda, relación metodológica y fundamentación técnica basada en tu bibliografía y biblioteca.
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-white/15 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#C5DDD0]">
                Ver funciones previstas
              </span>
              <ArrowRight
                className="w-4 h-4 text-[#C5DDD0] group-hover:translate-x-0.5 transition-transform shrink-0"
                aria-hidden="true"
              />
            </div>
          </button>
        </div>
      </section>

      {/* Criterio metodológico y propiedad de los materiales */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-[#E0E5E2] rounded-2xl overflow-hidden items-stretch">
        <div className="lg:col-span-5 relative min-h-[220px] bg-[#0E1713]">
          <img
            src={DESK_IMAGE}
            alt="Cuaderno de planificación, cronómetro y carpeta de metodología sobre escritorio"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center lg:absolute lg:inset-0"
          />
        </div>

        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-[#14532D] text-xs font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Autoría, resguardo y evolución modular</span>
            </div>
            <h2 className="mt-2 font-display font-bold text-xl sm:text-2xl text-[#131B18] text-balance">
              Una herramienta personal con identidad propia
            </h2>
            <p className="mt-2 text-sm text-[#43504B] leading-relaxed">
              Esta primera etapa establece la navegación, el perfil editable del entrenador y la estructura visual de los cinco módulos. El propietario conserva el control exclusivo de edición sobre sus planificaciones originales.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-[#E0E5E2]">
            {(['original', 'adaptado', 'externo'] as const).map((type) => (
              <div key={type}>
                <p className="text-sm font-semibold text-[#131B18]">
                  {AUTHORSHIP_LABELS[type].label}
                </p>
                <p className="mt-1 text-xs text-[#66756F] leading-relaxed">
                  {AUTHORSHIP_LABELS[type].description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
