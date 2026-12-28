import { AuthorshipType, CoachProfile } from '../types/domain';

const STORAGE_KEY = 'planificador360.coach_profile.v1';

const LEGACY_INVENTED_CATEGORY = 'Plantel superior y divisiones formativas';
const LEGACY_INVENTED_BIO =
  'Planificación integral de entrenamientos, preparación física y desarrollo metodológico aplicado al fútbol.';

export const DEFAULT_COACH_PROFILE: CoachProfile = {
  id: 'owner-local',
  fullName: 'Prof. Juan Manuel Mansilla',
  specialty: 'Educación Física y entrenamiento de fútbol',
  activeClub: 'Alsina',
  activeSeason: 'Pretemporada',
  categoriesSummary: '',
  licenseNumber: '',
  email: '',
  phone: '',
  location: '',
  bio: '',
  avatarDataUrl: null,
  avatarDisplayMode: 'foto',
  ownerOnlyEditing: true,
  allowReadOnlyStaffSharing: true,
  branding: {
    signatureLine: 'Prof. Juan Manuel Mansilla',
    signatureCaption: 'Educación Física y entrenamiento de fútbol',
    coverTitle: 'Planificación de Pretemporada',
    coverSubtitle: 'Alsina · Pretemporada',
    coverStyle: 'campo-verde',
    watermarkEnabled: true,
    watermarkText: 'Prof. Juan Manuel Mansilla · EL CUADERNO DEL PROFE',
    watermarkOpacity: 0.1,
    defaultAuthorship: 'original',
    showAuthorshipLabel: true,
  },
  updatedAt: new Date().toISOString(),
};

export const AUTHORSHIP_LABELS: Record<
  AuthorshipType,
  { label: string; description: string; exportTag: string }
> = {
  original: {
    label: 'Original',
    description: 'Ejercicio, tarea o rutina creada íntegramente por el entrenador propietario.',
    exportTag: 'Elaboración propia',
  },
  adaptado: {
    label: 'Adaptado',
    description: 'Propuesta modificada o contextualizada a partir de una referencia previa.',
    exportTag: 'Adaptación metodológica',
  },
  externo: {
    label: 'Fuente externa',
    description: 'Material tomado de bibliografía, autores u otros entrenadores con cita de origen.',
    exportTag: 'Referencia de fuente externa',
  },
};

/**
 * Interfaz de repositorio desacoplada de la capa de interfaz.
 * En etapas posteriores se podrá reemplazar LocalProfileRepository por
 * una implementación respaldada por Firebase Authentication y Firestore.
 */
export interface ProfileRepository {
  load(): Promise<CoachProfile>;
  save(profile: CoachProfile): Promise<CoachProfile>;
  reset(): Promise<CoachProfile>;
}

function mergeWithDefaults(partial: Partial<CoachProfile>): CoachProfile {
  const cleanedCategory =
    partial.categoriesSummary === LEGACY_INVENTED_CATEGORY
      ? ''
      : (partial.categoriesSummary ?? '');
  const cleanedBio = partial.bio === LEGACY_INVENTED_BIO ? '' : (partial.bio ?? '');

  const LEGACY_DEFAULT_WATERMARK = 'Prof. Juan Manuel Mansilla · ENTRENADOR 360';
  const savedWatermark = partial.branding?.watermarkText;
  const migratedWatermark =
    savedWatermark === LEGACY_DEFAULT_WATERMARK
      ? DEFAULT_COACH_PROFILE.branding.watermarkText
      : savedWatermark;

  return {
    ...DEFAULT_COACH_PROFILE,
    ...partial,
    categoriesSummary: cleanedCategory,
    bio: cleanedBio,
    branding: {
      ...DEFAULT_COACH_PROFILE.branding,
      ...(partial.branding ?? {}),
      ...(migratedWatermark !== undefined ? { watermarkText: migratedWatermark } : {}),
    },
  };
}

class LocalProfileRepository implements ProfileRepository {
  async load(): Promise<CoachProfile> {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return { ...DEFAULT_COACH_PROFILE, branding: { ...DEFAULT_COACH_PROFILE.branding } };
      }
      const parsed = JSON.parse(raw) as Partial<CoachProfile>;
      return mergeWithDefaults(parsed);
    } catch {
      return { ...DEFAULT_COACH_PROFILE, branding: { ...DEFAULT_COACH_PROFILE.branding } };
    }
  }

  async save(profile: CoachProfile): Promise<CoachProfile> {
    const next: CoachProfile = {
      ...profile,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  }

  async reset(): Promise<CoachProfile> {
    const fresh: CoachProfile = {
      ...DEFAULT_COACH_PROFILE,
      branding: { ...DEFAULT_COACH_PROFILE.branding },
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  }
}

export const profileRepository: ProfileRepository = new LocalProfileRepository();

export function loadProfileSync(): CoachProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_COACH_PROFILE, branding: { ...DEFAULT_COACH_PROFILE.branding } };
    }
    const parsed = JSON.parse(raw) as Partial<CoachProfile>;
    return mergeWithDefaults(parsed);
  } catch {
    return { ...DEFAULT_COACH_PROFILE, branding: { ...DEFAULT_COACH_PROFILE.branding } };
  }
}

/**
 * Mapa de integraciones planificadas para etapas posteriores.
 * Ninguna clave API o credencial se almacena en el cliente.
 */
export const PLANNED_ARCHITECTURE_LAYERS = [
  {
    name: 'Firebase Authentication',
    purpose: 'Acceso personal del propietario con control exclusivo de edición sobre planificaciones originales.',
  },
  {
    name: 'Base de datos en la nube',
    purpose: 'Persistencia estructurada para clubes, temporadas, microciclos, sesiones, biblioteca y rutinas.',
  },
  {
    name: 'Almacenamiento de archivos',
    purpose: 'Resguardo de documentos PDF, imágenes de pizarra, fotografías y logotipos institucionales.',
  },
  {
    name: 'Asistente Gemini (vía servidor)',
    purpose: 'Búsqueda y fundamentación metodológica mediante rutas seguras del servidor, sin exponer claves en el navegador.',
  },
  {
    name: 'Sincronización y modo sin conexión',
    purpose: 'Consulta en cancha desde tablet o teléfono y actualización automática entre dispositivos.',
  },
  {
    name: 'Exportación PDF e imágenes',
    purpose: 'Generación de dossiers, rutinas y pizarras con portada, firma y marca de agua personalizadas.',
  },
] as const;
