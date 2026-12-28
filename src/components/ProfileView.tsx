import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { AUTHORSHIP_LABELS } from '../services/profileRepository';
import { ResolvedTheme, ThemeMode } from '../services/themeService';
import { AuthorshipType, CoachProfile, CoverStyle, RouteId } from '../types/domain';
import { CoachAvatar } from './CoachAvatar';
import { ExportIdentityPreview } from './ExportIdentityPreview';
import { ThemeModeSelector } from './ThemeModeSelector';

interface ProfileViewProps {
  profile: CoachProfile;
  onSaveProfile: (next: CoachProfile) => Promise<CoachProfile>;
  onResetProfile: () => Promise<CoachProfile>;
  onNavigate: (route: RouteId) => void;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

const COVER_OPTIONS: Array<{ id: CoverStyle; label: string; description: string }> = [
  { id: 'campo-verde', label: 'Campo verde', description: 'Verde institucional sobrio' },
  { id: 'editorial-oscuro', label: 'Grafito oscuro', description: 'Alto contraste editorial' },
  { id: 'minimal-claro', label: 'Minimal claro', description: 'Ideal para impresión A4' },
];

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export function ProfileView({
  profile,
  onSaveProfile,
  onResetProfile,
  onNavigate,
  themeMode,
  resolvedTheme,
  onChangeThemeMode,
}: ProfileViewProps) {
  const [draft, setDraft] = useState<CoachProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(profile);

  const updateField = <K extends keyof CoachProfile>(key: K, value: CoachProfile[K]) => {
    setFeedback(null);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateBranding = <K extends keyof CoachProfile['branding']>(
    key: K,
    value: CoachProfile['branding'][K]
  ) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      branding: {
        ...prev.branding,
        [key]: value,
      },
    }));
  };

  const handleImageUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Seleccioná un archivo de imagen válido (PNG, JPG o WebP).' });
      event.target.value = '';
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setFeedback({ type: 'error', text: 'La imagen supera los 2 MB. Probá con una versión más liviana.' });
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateField('avatarDataUrl', reader.result);
      }
    };
    reader.onerror = () => {
      setFeedback({ type: 'error', text: 'No se pudo leer la imagen seleccionada.' });
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.fullName.trim()) {
      setFeedback({ type: 'error', text: 'Ingresá tu nombre profesional antes de guardar.' });
      return;
    }

    setSaving(true);
    try {
      const saved = await onSaveProfile({
        ...draft,
        fullName: draft.fullName.trim(),
        specialty: draft.specialty.trim(),
        activeClub: draft.activeClub.trim(),
        activeSeason: draft.activeSeason.trim(),
        categoriesSummary: draft.categoriesSummary.trim(),
        licenseNumber: draft.licenseNumber.trim(),
        location: draft.location.trim(),
        email: draft.email.trim(),
        phone: draft.phone.trim(),
        bio: draft.bio.trim(),
        branding: {
          ...draft.branding,
          signatureLine: draft.branding.signatureLine.trim(),
          signatureCaption: draft.branding.signatureCaption.trim(),
          coverTitle: draft.branding.coverTitle.trim(),
          coverSubtitle: draft.branding.coverSubtitle.trim(),
          watermarkText: draft.branding.watermarkText.trim(),
        },
      });
      setDraft(saved);
      setFeedback({
        type: 'success',
        text: 'Perfil guardado en este dispositivo. Los cambios ya se reflejan en toda la aplicación.',
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'No se pudieron guardar los cambios. Revisá el espacio disponible del navegador.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setSaving(true);
    try {
      const fresh = await onResetProfile();
      setDraft(fresh);
      setConfirmReset(false);
      setFeedback({
        type: 'success',
        text: 'Se restauraron los datos iniciales del perfil.',
      });
    } finally {
      setSaving(false);
    }
  };

  const updatedLabel = new Date(profile.updatedAt).toLocaleDateString('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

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
        <span className="text-[#131B18] font-medium">Perfil del entrenador</span>
      </nav>

      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E0E5E2]">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#131B18] tracking-tight">
            Perfil e identidad profesional
          </h1>
          <p className="mt-1.5 text-sm text-[#43504B]">
            Estos datos se guardan localmente en tu navegador y aparecerán automáticamente en tus futuras exportaciones.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('inicio')}
          className="min-h-[44px] px-4 py-2 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#131B18] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Volver al inicio</span>
        </button>
      </header>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-[#E9F2EC] border-[#C4D9CC] text-[#14532D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {feedback.type === 'success' && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-12 gap-7 items-start">
        <div className="xl:col-span-7 space-y-6">
          {/* Apariencia: modo claro, oscuro o automático */}
          <section className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-4">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#131B18]">
                Apariencia de la aplicación
              </h2>
              <p className="text-xs text-[#66756F] mt-1 leading-relaxed">
                Elegí entre modo claro, oscuro o automático según el dispositivo. El cambio se aplica al instante y se guarda localmente en este navegador (el perfil y las preferencias aún no sincronizan en la nube).
              </p>
            </div>
            <ThemeModeSelector
              mode={themeMode}
              resolvedTheme={resolvedTheme}
              onChange={onChangeThemeMode}
            />
          </section>

          {/* Fotografía o logotipo */}
          <section className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#131B18]">
                Fotografía o logotipo
              </h2>
              <p className="text-xs text-[#66756F] mt-1">
                Opcional. Podés usar tu retrato personal o el escudo / logotipo de tu proyecto.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <CoachAvatar profile={draft} size="xl" />

              <div className="space-y-3 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-[#EFF2F0] hover:bg-[#E0E5E2] text-[#131B18] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                  >
                    <Upload className="w-4 h-4" aria-hidden="true" />
                    <span>{draft.avatarDataUrl ? 'Cambiar imagen' : 'Subir imagen'}</span>
                  </button>

                  {draft.avatarDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('avatarDataUrl', null)}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg border border-[#E0E5E2] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#991B1B] text-[#43504B] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D]"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#EFF2F0] rounded-lg w-fit">
                  {(['foto', 'logo'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateField('avatarDisplayMode', mode)}
                      className={`min-h-[36px] px-3.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        draft.avatarDisplayMode === mode
                          ? 'bg-white text-[#131B18] shadow-xs'
                          : 'text-[#43504B] hover:text-[#131B18]'
                      }`}
                    >
                      {mode === 'foto' ? 'Formato retrato' : 'Formato logotipo'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Datos personales y profesionales */}
          <section className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#131B18]">
                Datos del entrenador
              </h2>
              <p className="text-xs text-[#66756F] mt-1">
                Última actualización registrada: {updatedLabel}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="fullName" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Nombre completo
                </label>
                <input
                  id="fullName"
                  type="text"
                  value={draft.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="specialty" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Especialidad
                </label>
                <input
                  id="specialty"
                  type="text"
                  value={draft.specialty}
                  onChange={(e) => updateField('specialty', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="activeClub" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Club actual
                </label>
                <input
                  id="activeClub"
                  type="text"
                  value={draft.activeClub}
                  onChange={(e) => updateField('activeClub', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="activeSeason" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Etapa o temporada activa
                </label>
                <input
                  id="activeSeason"
                  type="text"
                  value={draft.activeSeason}
                  onChange={(e) => updateField('activeSeason', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="categoriesSummary" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Categoría (opcional)
                </label>
                <input
                  id="categoriesSummary"
                  type="text"
                  value={draft.categoriesSummary}
                  onChange={(e) => updateField('categoriesSummary', e.target.value)}
                  placeholder="Ingresá la categoría o equipo con el que trabajás"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] placeholder:text-[#8A9791] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="licenseNumber" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Licencia o matrícula (opcional)
                </label>
                <input
                  id="licenseNumber"
                  type="text"
                  value={draft.licenseNumber}
                  onChange={(e) => updateField('licenseNumber', e.target.value)}
                  placeholder="Número de registro profesional"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] placeholder:text-[#8A9791] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="location" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Localidad (opcional)
                </label>
                <input
                  id="location"
                  type="text"
                  value={draft.location}
                  onChange={(e) => updateField('location', e.target.value)}
                  placeholder="Ciudad o provincia"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] placeholder:text-[#8A9791] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Correo electrónico (opcional)
                </label>
                <input
                  id="email"
                  type="email"
                  value={draft.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="contacto@ejemplo.com"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] placeholder:text-[#8A9791] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Teléfono de contacto (opcional)
                </label>
                <input
                  id="phone"
                  type="tel"
                  value={draft.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="+54 ..."
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] placeholder:text-[#8A9791] focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="bio" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Presentación profesional
                </label>
                <textarea
                  id="bio"
                  rows={3}
                  value={draft.bio}
                  onChange={(e) => updateField('bio', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:border-[#14532D]"
                />
              </div>
            </div>
          </section>

          {/* Personalización de firma, portada y marca de agua */}
          <section className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#131B18]">
                Firma, portada y marca de agua
              </h2>
              <p className="text-xs text-[#66756F] mt-1">
                Definí cómo se identificarán tus planificaciones, rutinas, documentos PDF y pizarras exportadas.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="signatureLine" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Nombre de firma
                </label>
                <input
                  id="signatureLine"
                  type="text"
                  value={draft.branding.signatureLine}
                  onChange={(e) => updateBranding('signatureLine', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="signatureCaption" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Leyenda bajo firma
                </label>
                <input
                  id="signatureCaption"
                  type="text"
                  value={draft.branding.signatureCaption}
                  onChange={(e) => updateBranding('signatureCaption', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="coverTitle" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Título de portada
                </label>
                <input
                  id="coverTitle"
                  type="text"
                  value={draft.branding.coverTitle}
                  onChange={(e) => updateBranding('coverTitle', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                />
              </div>

              <div>
                <label htmlFor="coverSubtitle" className="block text-sm font-medium text-[#131B18] mb-1.5">
                  Subtítulo de portada
                </label>
                <input
                  id="coverSubtitle"
                  type="text"
                  value={draft.branding.coverSubtitle}
                  onChange={(e) => updateBranding('coverSubtitle', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                />
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-[#131B18] mb-2">Estilo visual de portada</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {COVER_OPTIONS.map((option) => {
                  const active = draft.branding.coverStyle === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => updateBranding('coverStyle', option.id)}
                      aria-pressed={active}
                      className={`min-h-[64px] p-3.5 rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                        active
                          ? 'bg-[#E9F2EC] border-[#14532D] text-[#131B18]'
                          : 'bg-white border-[#E0E5E2] hover:bg-[#F6F7F6] text-[#43504B]'
                      }`}
                    >
                      <p className="text-sm font-semibold">{option.label}</p>
                      <p className="text-xs text-[#66756F] mt-0.5">{option.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-[#EFF2F0] space-y-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.branding.watermarkEnabled}
                  onChange={(e) => updateBranding('watermarkEnabled', e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#14532D]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#131B18]">
                    Incluir marca de agua en exportaciones
                  </span>
                  <span className="block text-xs text-[#66756F]">
                    Protege la autoría de tus rutinas, planificaciones y pizarras al compartirlas en PDF o imagen.
                  </span>
                </span>
              </label>

              {draft.branding.watermarkEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-7">
                  <div>
                    <label
                      htmlFor="watermarkText"
                      className="block text-xs font-medium text-[#43504B] mb-1.5"
                    >
                      Texto de marca de agua
                    </label>
                    <input
                      id="watermarkText"
                      type="text"
                      value={draft.branding.watermarkText}
                      onChange={(e) => updateBranding('watermarkText', e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[#CBD3CE] bg-white text-sm text-[#131B18] focus:outline-none focus:ring-2 focus:ring-[#14532D]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="watermarkOpacity"
                      className="block text-xs font-medium text-[#43504B] mb-1.5"
                    >
                      Intensidad:{' '}
                      <span className="tabular-nums font-mono">
                        {Math.round(draft.branding.watermarkOpacity * 100)}%
                      </span>
                    </label>
                    <input
                      id="watermarkOpacity"
                      type="range"
                      min={0.05}
                      max={0.28}
                      step={0.01}
                      value={draft.branding.watermarkOpacity}
                      onChange={(e) =>
                        updateBranding('watermarkOpacity', Number(e.target.value))
                      }
                      className="w-full h-11 accent-[#14532D]"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Autoría de ejercicios y permisos */}
          <section className="bg-white border border-[#E0E5E2] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display font-semibold text-lg text-[#131B18]">
                Autoría y propiedad de las planificaciones
              </h2>
              <p className="text-xs text-[#66756F] mt-1">
                Preferencia predeterminada para distinguir el origen de cada ejercicio, tarea o rutina.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['original', 'adaptado', 'externo'] as AuthorshipType[]).map((type) => {
                const active = draft.branding.defaultAuthorship === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => updateBranding('defaultAuthorship', type)}
                    aria-pressed={active}
                    className={`min-h-[76px] p-3.5 rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] ${
                      active
                        ? 'bg-[#E9F2EC] border-[#14532D] text-[#131B18]'
                        : 'bg-white border-[#E0E5E2] hover:bg-[#F6F7F6] text-[#43504B]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{AUTHORSHIP_LABELS[type].label}</p>
                    <p className="text-xs text-[#66756F] mt-1 leading-snug">
                      {AUTHORSHIP_LABELS[type].exportTag}
                    </p>
                  </button>
                );
              })}
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.branding.showAuthorshipLabel}
                onChange={(e) => updateBranding('showAuthorshipLabel', e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#14532D]"
              />
              <span className="text-sm text-[#43504B]">
                Mostrar etiqueta de autoría en la portada y al pie de las futuras exportaciones.
              </span>
            </label>

            <div className="pt-4 border-t border-[#EFF2F0] space-y-3">
              <div className="flex items-start gap-3 text-sm text-[#43504B]">
                <ShieldCheck className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  <strong className="font-semibold text-[#131B18]">Edición exclusiva del propietario:</strong>{' '}
                  solo vos podrás modificar tus planificaciones originales. No se contempla edición colaborativa.
                </p>
              </div>

              <label className="flex items-start gap-3 cursor-pointer pl-7">
                <input
                  type="checkbox"
                  checked={draft.allowReadOnlyStaffSharing}
                  onChange={(e) =>
                    updateField('allowReadOnlyStaffSharing', e.target.checked)
                  }
                  className="mt-1 w-4 h-4 accent-[#14532D]"
                />
                <span className="text-sm text-[#43504B]">
                  Habilitar en futuras etapas la opción de compartir documentos de{' '}
                  <strong className="font-medium text-[#131B18]">solo consulta</strong> con el cuerpo técnico.
                </span>
              </label>
            </div>
          </section>

          {/* Acciones de guardado */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[48px] px-6 py-2.5 rounded-lg bg-[#14532D] hover:bg-[#0F4023] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14532D] focus-visible:ring-offset-2"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
              </button>

              {isDirty && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(profile);
                    setFeedback(null);
                  }}
                  className="min-h-[48px] px-4 py-2.5 rounded-lg border border-[#CBD3CE] bg-white hover:bg-[#EFF2F0] text-[#43504B] text-sm font-medium transition-colors whitespace-nowrap"
                >
                  Descartar cambios
                </button>
              )}
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[44px] px-3 py-2 text-xs font-medium text-[#66756F] hover:text-[#131B18] inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restaurar valores iniciales</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="min-h-[40px] px-3.5 rounded-lg bg-[#991B1B] text-white text-xs font-medium"
                >
                  Confirmar restauración
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[40px] px-3 rounded-lg border border-[#CBD3CE] bg-white text-xs font-medium text-[#43504B]"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Columna derecha: vista previa en vivo */}
        <aside className="xl:col-span-5 xl:sticky xl:top-8 space-y-5">
          <div className="bg-white border border-[#E0E5E2] rounded-xl p-6">
            <ExportIdentityPreview
              profile={draft}
              documentLabel="Vista previa de exportación"
            />
          </div>

          <div className="bg-white border border-[#E0E5E2] rounded-xl p-5 space-y-2">
            <p className="text-sm font-semibold text-[#131B18]">
              Resumen de almacenamiento actual
            </p>
            <p className="text-xs text-[#66756F] leading-relaxed">
              Los datos de tu perfil se conservan únicamente en el almacenamiento local de este navegador. Cuando se conecte Firebase en una etapa posterior, podrás sincronizarlos entre computadora, tablet y teléfono.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
