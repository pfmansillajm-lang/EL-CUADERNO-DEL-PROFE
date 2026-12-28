import { ArrowLeft, ArrowRight, Lock, MessageSquareText } from 'lucide-react';
import { ASSISTANT_CAPABILITIES } from '../data/modules';
import { PLANNED_ARCHITECTURE_LAYERS } from '../services/profileRepository';
import { CoachProfile, RouteId } from '../types/domain';

interface AssistantViewProps {
  profile: CoachProfile;
  onNavigate: (route: RouteId) => void;
}

export function AssistantView({ profile, onNavigate }: AssistantViewProps) {
  return (
    <div className="space-y-8 pb-10">
      <nav aria-label="Ruta de navegación" className="flex items-center gap-2 text-xs text-[#66756F]">
        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="hover:text-[#14532D] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] rounded"
        >
          Inicio
        </button>
        <span aria-hidden="true">/</span>
        <span className="text-[#131B18] font-medium">Asistente inteligente</span>
      </nav>

      <header className="bg-[#0E1713] border border-[#0E1713] rounded-2xl p-6 sm:p-8 text-white">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#C5DDD0]">
              <MessageSquareText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Integración prevista en próxima etapa</span>
            </div>
            <h1 className="mt-2 font-display font-bold text-2xl sm:text-3xl tracking-tight text-balance">
              Asistente inteligente de EL CUADERNO DEL PROFE
            </h1>
            <p className="mt-3 text-sm sm:text-base text-[#D4DDD8] leading-relaxed">
              Espacio reservado para el apoyo metodológico basado en inteligencia artificial. En esta primera etapa no se realizan consultas ni se simulan respuestas automáticas: la integración se conectará mediante servidor seguro cuando se incorporen tu biblioteca y tus documentos PDF.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('inicio')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Volver al inicio</span>
          </button>
        </div>

        <div className="mt-6 pt-5 border-t border-white/15 flex items-start gap-3 text-sm text-[#C8D1CC]">
          <Lock className="w-4 h-4 text-[#C5DDD0] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            Ninguna clave API será expuesta en el navegador. Todas las futuras consultas a Gemini se ejecutarán desde el servidor respetando tus datos privados de {profile.activeClub || 'tu club'}.
          </p>
        </div>
      </header>

      <section aria-labelledby="capacidades-ia-heading" className="space-y-4">
        <div>
          <h2
            id="capacidades-ia-heading"
            className="font-display font-bold text-xl text-[#131B18]"
          >
            Funciones previstas del asistente
          </h2>
          <p className="text-sm text-[#66756F] mt-1">
            Pensado como soporte técnico y documental, nunca para reemplazar el criterio del entrenador.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {ASSISTANT_CAPABILITIES.map((cap, index) => (
            <div
              key={cap.id}
              className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-2"
            >
              <p className="font-mono text-xs text-[#66756F] tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </p>
              <h3 className="font-display font-semibold text-base text-[#131B18]">
                {cap.title}
              </h3>
              <p className="text-sm text-[#43504B] leading-relaxed">{cap.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white border border-[#E0E5E2] rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-[#131B18]">
              Arquitectura preparada para etapas siguientes
            </h2>
            <p className="text-sm text-[#66756F] mt-1">
              El proyecto queda estructurado de forma modular para incorporar estos servicios sin reconstruir la aplicación.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('bibliografia')}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
          >
            <span>Explorar Bibliografía</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-[#EFF2F0] border-t border-[#EFF2F0]">
          {PLANNED_ARCHITECTURE_LAYERS.map((layer) => (
            <div
              key={layer.name}
              className="py-4 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-baseline"
            >
              <p className="md:col-span-4 text-sm font-semibold text-[#131B18]">
                {layer.name}
              </p>
              <p className="md:col-span-8 text-sm text-[#43504B] leading-relaxed">
                {layer.purpose}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
