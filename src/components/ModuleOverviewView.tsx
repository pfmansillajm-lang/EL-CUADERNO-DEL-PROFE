import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Info } from 'lucide-react';
import { MODULES } from '../data/modules';
import { AUTHORSHIP_LABELS } from '../services/profileRepository';
import { CoachProfile, ModuleDefinition, RouteId } from '../types/domain';
import { ModuleIcon } from './ModuleIcon';

interface ModuleOverviewViewProps {
  module: ModuleDefinition;
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

export function ModuleOverviewView({
  module,
  profile,
  onNavigate,
}: ModuleOverviewViewProps) {
  const [selectedCapabilityId, setSelectedCapabilityId] = useState<string>(
    module.capabilities[0]?.id ?? ''
  );

  const selectedCapability =
    module.capabilities.find((c) => c.id === selectedCapabilityId) ??
    module.capabilities[0];

  const currentIdx = MODULES.findIndex((m) => m.id === module.id);
  const prevModule = currentIdx > 0 ? MODULES[currentIdx - 1] : null;
  const nextModule =
    currentIdx >= 0 && currentIdx < MODULES.length - 1 ? MODULES[currentIdx + 1] : null;

  const activeAuthorship = AUTHORSHIP_LABELS[profile.branding.defaultAuthorship];

  return (
    <div className="space-y-8 pb-10">
      {/* Navegación contextual */}
      <nav aria-label="Ruta de navegación" className="flex items-center gap-2 text-xs text-[#66756F]">
        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="hover:text-[#14532D] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] rounded"
        >
          Inicio
        </button>
        <span aria-hidden="true">/</span>
        <span className="text-[#131B18] font-medium truncate">{module.name}</span>
      </nav>

      {/* Encabezado del módulo */}
      <header className="bg-white border border-[#E0E5E2] rounded-2xl p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex items-start gap-4 max-w-2xl">
            <div className="w-12 h-12 rounded-xl bg-[#E9F2EC] text-[#14532D] flex items-center justify-center shrink-0 mt-0.5">
              <ModuleIcon routeId={module.id} className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#66756F] tabular-nums">
                Módulo {module.index} · {module.plannedStage}
              </p>
              <h1 className="mt-1 font-display font-bold text-2xl sm:text-3xl text-[#131B18] tracking-tight text-balance">
                {module.name}
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-[#43504B] leading-relaxed">
                {module.summary}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('inicio')}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Volver al inicio</span>
          </button>
        </div>

        {/* Aviso honesto del alcance de primera etapa */}
        <div className="mt-6 pt-5 border-t border-[#E0E5E2] flex items-start gap-3 text-sm text-[#43504B]">
          <Info className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-[#131B18]">Alcance de esta etapa:</strong>{' '}
            pantalla estructural de presentación y navegación. La creación, edición y almacenamiento de datos reales de {module.name} se incorporarán en las próximas etapas sin modificar la arquitectura general.
          </p>
        </div>
      </header>

      {/* Explorador interactivo de funciones previstas */}
      <section aria-labelledby="funciones-heading" className="space-y-4">
        <div>
          <h2
            id="funciones-heading"
            className="font-display font-bold text-xl text-[#131B18]"
          >
            Funciones previstas
          </h2>
          <p className="text-sm text-[#66756F] mt-1">
            Seleccioná cada subsección para revisar qué resolverá y cómo se vinculará con tus documentos.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Lista seleccionable */}
          <div
            role="tablist"
            aria-label={`Subsecciones de ${module.name}`}
            className="lg:col-span-5 bg-white border border-[#E0E5E2] rounded-xl divide-y divide-[#EFF2F0] overflow-hidden"
          >
            {module.capabilities.map((cap, idx) => {
              const isSelected = cap.id === selectedCapability?.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedCapabilityId(cap.id)}
                  className={`w-full min-h-[56px] px-5 py-3.5 text-left flex items-center justify-between gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#14532D] ${
                    isSelected
                      ? 'bg-[#E9F2EC] text-[#14532D]'
                      : 'bg-white text-[#131B18] hover:bg-[#F6F7F6]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{cap.title}</p>
                    <p
                      className={`text-xs mt-0.5 truncate ${
                        isSelected ? 'text-[#2D6342]' : 'text-[#66756F]'
                      }`}
                    >
                      Subsección {String(idx + 1).padStart(2, '0')}
                    </p>
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      isSelected ? 'text-[#14532D] translate-x-0.5' : 'text-[#66756F]'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          {/* Detalle de la subsección seleccionada */}
          {selectedCapability && (
            <div
              role="tabpanel"
              className="lg:col-span-7 bg-white border border-[#E0E5E2] rounded-xl p-6 sm:p-7 space-y-6"
            >
              <div>
                <p className="text-xs font-medium text-[#14532D]">Detalle funcional previsto</p>
                <h3 className="mt-1 font-display font-bold text-xl text-[#131B18]">
                  {selectedCapability.title}
                </h3>
                <p className="mt-2.5 text-sm text-[#43504B] leading-relaxed">
                  {selectedCapability.description}
                </p>
              </div>

              <div className="pt-5 border-t border-[#EFF2F0]">
                <p className="text-xs font-medium text-[#66756F] mb-3">
                  Aspectos clave incluidos en el diseño
                </p>
                <ul className="space-y-2.5">
                  {selectedCapability.details.map((detail) => (
                    <li
                      key={detail}
                      className="flex items-start gap-2.5 text-sm text-[#131B18] leading-relaxed"
                    >
                      <Check
                        className="w-4 h-4 text-[#14532D] shrink-0 mt-1"
                        aria-hidden="true"
                      />
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-5 border-t border-[#EFF2F0]">
                <p className="text-xs font-medium text-[#66756F]">
                  Relación con futuras exportaciones
                </p>
                <p className="mt-1 text-sm text-[#43504B]">
                  {selectedCapability.exportConnection}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Propósito e integración con la identidad del entrenador */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-3">
          <h2 className="font-display font-semibold text-base text-[#131B18]">
            Objetivo y estructura de datos prevista
          </h2>
          <p className="text-sm text-[#43504B] leading-relaxed">{module.purpose}</p>
          <p className="pt-3 border-t border-[#EFF2F0] text-xs text-[#66756F] leading-relaxed">
            Entidades base preparadas: {module.dataModelPreview.join(' · ')}
          </p>
        </div>

        <div className="bg-white border border-[#E0E5E2] rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h2 className="font-display font-semibold text-base text-[#131B18]">
              Identidad personal en {module.name}
            </h2>
            <p className="text-sm text-[#43504B] leading-relaxed">
              {module.authorshipNote}
            </p>
            <p className="pt-2 text-xs text-[#66756F]">
              Firma activa:{' '}
              <span className="text-[#131B18] font-medium">
                {profile.branding.signatureLine || profile.fullName}
              </span>
              {profile.activeClub.trim() && (
                <>
                  <span aria-hidden="true"> · </span>
                  Club:{' '}
                  <span className="text-[#131B18] font-medium">{profile.activeClub.trim()}</span>
                </>
              )}
              {profile.categoriesSummary.trim() && (
                <>
                  <span aria-hidden="true"> · </span>
                  Categoría:{' '}
                  <span className="text-[#131B18] font-medium">
                    {profile.categoriesSummary.trim()}
                  </span>
                </>
              )}
              <span aria-hidden="true"> · </span>
              Autoría predeterminada:{' '}
              <span className="text-[#131B18] font-medium">{activeAuthorship.label}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('perfil')}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <span>Ajustar identidad y exportaciones</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Navegación secuencial entre módulos */}
      <footer className="pt-5 border-t border-[#E0E5E2] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {prevModule ? (
          <button
            type="button"
            onClick={() => onNavigate(prevModule.id)}
            className="min-h-[48px] px-4 py-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#EFF2F0] text-left inline-flex items-center gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <ArrowLeft className="w-4 h-4 text-[#66756F] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs text-[#66756F]">Módulo anterior</p>
              <p className="text-sm font-semibold text-[#131B18] truncate">{prevModule.name}</p>
            </div>
          </button>
        ) : (
          <div />
        )}

        {nextModule ? (
          <button
            type="button"
            onClick={() => onNavigate(nextModule.id)}
            className="min-h-[48px] px-4 py-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#EFF2F0] text-right inline-flex items-center justify-end gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <div className="min-w-0">
              <p className="text-xs text-[#66756F]">Siguiente módulo</p>
              <p className="text-sm font-semibold text-[#131B18] truncate">{nextModule.name}</p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#66756F] shrink-0" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('asistente')}
            className="min-h-[48px] px-4 py-2.5 rounded-lg border border-[#E0E5E2] bg-white hover:bg-[#EFF2F0] text-right inline-flex items-center justify-end gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <div className="min-w-0">
              <p className="text-xs text-[#66756F]">Siguiente sección</p>
              <p className="text-sm font-semibold text-[#131B18] truncate">
                Asistente inteligente
              </p>
            </div>
            <ArrowRight className="w-4 h-4 text-[#66756F] shrink-0" aria-hidden="true" />
          </button>
        )}
      </footer>
    </div>
  );
}
