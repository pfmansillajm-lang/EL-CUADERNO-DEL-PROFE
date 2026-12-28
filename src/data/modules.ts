import { ModuleDefinition } from '../types/domain';

export const MODULES: ModuleDefinition[] = [
  {
    id: 'mi-biblioteca',
    index: '01',
    name: 'Mi Biblioteca',
    shortName: 'Biblioteca',
    tagline: 'Archivo personal de recursos prácticos de entrenamiento.',
    summary:
      'Centraliza videos, ejercicios propios o de referencia, enlaces útiles y actividades guardadas para reutilizarlos en cualquier club o categoría.',
    purpose:
      'Reunir en un solo lugar el repertorio práctico del entrenador, distinguiendo claramente las creaciones originales de las adaptaciones y los recursos tomados de otras fuentes.',
    plannedStage: 'Etapa 2 — Gestión de recursos y etiquetas',
    capabilities: [
      {
        id: 'videos',
        title: 'Videos',
        description:
          'Organización de secuencias de entrenamiento, fragmentos de partido y demostraciones técnicas vinculadas a objetivos específicos.',
        details: [
          'Clasificación por contenido táctico, técnico o físico.',
          'Notas rápidas de observación para retomar antes de la sesión.',
          'Etiquetado de origen para diferenciar material propio de referencias externas.',
        ],
        exportConnection: 'Referencia documental adjuntable a fichas de sesión.',
      },
      {
        id: 'ejercicios',
        title: 'Ejercicios',
        description:
          'Fichas reutilizables con objetivo, espacio, número de jugadores, reglas, consignas, variantes y carga estimada.',
        details: [
          'Distinción explícita entre ejercicio Original, Adaptado o de Fuente externa.',
          'Vinculación directa con gráficos creados en la Pizarra de Fútbol.',
          'Búsqueda rápida por etapa de pretemporada o bloque de sesión.',
        ],
        exportConnection: 'Se exporta con firma automática y sello de autoría.',
      },
      {
        id: 'enlaces',
        title: 'Enlaces',
        description:
          'Repositorio ordenado de sitios técnicos, conferencias, canales y recursos web consultados con frecuencia.',
        details: [
          'Descripción breve para recordar por qué se guardó cada enlace.',
          'Agrupación por temática metodológica o categoría.',
          'Acceso rápido desde computadora o teléfono.',
        ],
        exportConnection: 'Disponible como anexo bibliográfico opcional.',
      },
      {
        id: 'actividades',
        title: 'Actividades guardadas',
        description:
          'Colección de dinámicas de entrada en calor, juegos reducidos, activaciones y tareas listas para adaptar a nuevos planteles.',
        details: [
          'Reutilización rápida al pasar de un club o categoría a otra.',
          'Registro de variantes según disponibilidad de material o espacio.',
          'Historial de modificaciones preservando la versión original.',
        ],
        exportConnection: 'Integración directa en bloques de planificación diaria.',
      },
      {
        id: 'favoritos',
        title: 'Favoritos',
        description:
          'Acceso directo a los recursos más utilizados durante la pretemporada y el período competitivo.',
        details: [
          'Selección rápida pensada para consultas en el campo.',
          'Filtros simples por tipo de recurso.',
          'Orden manual según prioridades del microciclo.',
        ],
        exportConnection: 'Base para armar cuadernillos de consulta rápida.',
      },
    ],
    dataModelPreview: ['Video', 'Ejercicio', 'Enlace', 'Actividad', 'Autoría (Original / Adaptado / Externo)'],
    exportExampleLabel: 'Ficha de ejercicio firmada con autoría visible',
    authorshipNote:
      'Cada elemento guardado registrará si es elaboración original, adaptación metodológica o tomado de una fuente externa.',
  },
  {
    id: 'bibliografia',
    index: '02',
    name: 'Bibliografía',
    shortName: 'Bibliografía',
    tagline: 'Centro de consulta técnica y científica en PDF.',
    summary:
      'Organiza libros, manuales, tesis y artículos científicos en carpetas temáticas para fundamentar cada decisión de planificación.',
    purpose:
      'Construir una biblioteca documental propia que en etapas posteriores permitirá buscar conceptos dentro de los archivos y conectarlos con el asistente inteligente.',
    plannedStage: 'Etapa 3 — Archivo PDF y búsqueda documental',
    capabilities: [
      {
        id: 'libros-pdf',
        title: 'Libros y documentos PDF',
        description:
          'Carga y organización de manuales de metodología, fisiología del ejercicio, táctica y preparación física.',
        details: [
          'Ficha bibliográfica con autor, año, editorial y tema principal.',
          'Almacenamiento estructurado previsto en la nube.',
          'Lectura y consulta organizada por capítulos o temas clave.',
        ],
        exportConnection: 'Citas bibliográficas preparadas para incluir en planificaciones.',
      },
      {
        id: 'articulos',
        title: 'Artículos científicos',
        description:
          'Espacio específico para papers, revisiones y estudios sobre carga interna, prevención de lesiones, fuerza y rendimiento en fútbol.',
        details: [
          'Registro de conclusiones prácticas aplicables al campo.',
          'Diferenciación entre evidencia científica y experiencia práctica.',
          'Notas personales vinculadas a cada estudio.',
        ],
        exportConnection: 'Fundamentación técnica para informes al cuerpo técnico.',
      },
      {
        id: 'carpetas',
        title: 'Carpetas temáticas',
        description:
          'Estructura jerárquica adaptable: pretemporada, sistemas de juego, fuerza aplicada, control de carga, fútbol formativo y más.',
        details: [
          'Creación libre de colecciones según la línea de trabajo.',
          'Organización limpia sin duplicar documentos.',
          'Preparado para vincular carpetas con clubes o temporadas.',
        ],
        exportConnection: 'Índice temático para dossiers de trabajo.',
      },
      {
        id: 'buscador',
        title: 'Buscador bibliográfico',
        description:
          'Localización ágil por título, autor, año, palabra clave y, en una etapa posterior, contenido interno de los PDF.',
        details: [
          'Filtros claros por tipo de documento y carpeta temática.',
          'Base preparada para consultas fundamentadas con el asistente inteligente.',
          'Referencias directas para evitar perder la fuente original.',
        ],
        exportConnection: 'Generación futura de listas de referencia en PDF.',
      },
    ],
    dataModelPreview: ['Documento PDF', 'Artículo científico', 'Carpeta temática', 'Cita bibliográfica', 'Notas'],
    exportExampleLabel: 'Anexo de fuentes técnicas y científicas',
    authorshipNote:
      'Permite respaldar con citas precisas cualquier ejercicio adaptado o propuesta metodológica tomada de terceros.',
  },
  {
    id: 'planificador',
    index: '03',
    name: 'Planificador',
    shortName: 'Planificador',
    tagline: 'Estructura completa de clubes, temporadas, microciclos y sesiones.',
    summary:
      'Ordena el trabajo real desde la escala macro (club y temporada) hasta el detalle diario de cada sesión de entrenamiento.',
    purpose:
      'Comenzar con el contexto actual de Alsina y su pretemporada, manteniendo una arquitectura abierta para administrar cualquier club, equipo o categoría.',
    plannedStage: 'Etapa 2 — Estructura de planificación editable',
    capabilities: [
      {
        id: 'clubes',
        title: 'Clubes y equipos',
        description:
          'Gestión independiente por institución para mantener ordenadas las planificaciones históricas y actuales.',
        details: [
          'Contexto inicial configurado para Alsina.',
          'Posibilidad futura de cambiar de club o gestionar varios en paralelo.',
          'Identidad visual exportable adaptable a cada institución.',
        ],
        exportConnection: 'Portada automática personalizada con el club activo.',
      },
      {
        id: 'categorias',
        title: 'Categorías',
        description:
          'Organización diferenciada por división, edad o plantel con objetivos físicos y tácticos específicos.',
        details: [
          'Separación clara entre plantel superior y categorías formativas.',
          'Registro de características generales del grupo.',
          'Criterios de progresión propios por categoría.',
        ],
        exportConnection: 'Encabezado institucional de cada plan y rutina.',
      },
      {
        id: 'temporadas',
        title: 'Temporadas',
        description:
          'Calendario anual estructurado en etapas: pretemporada, período competitivo y transición.',
        details: [
          'Inicio pensado para la pretemporada de Alsina.',
          'Visión ordenada de bloques de trabajo y fechas clave.',
          'Conservación del historial completo de temporadas anteriores.',
        ],
        exportConnection: 'Dossier general de pretemporada o temporada.',
      },
      {
        id: 'microciclos',
        title: 'Microciclos',
        description:
          'Distribución semanal de cargas, contenidos tácticos, físicos y días de recuperación o competencia.',
        details: [
          'Vista semanal pensada para escritorio y lectura rápida en tablet.',
          'Articulación entre sesiones de campo y trabajo de fuerza.',
          'Propiedad exclusiva del entrenador para editar las versiones originales.',
        ],
        exportConnection: 'Resumen semanal listo para imprimir o compartir en lectura.',
      },
      {
        id: 'sesiones',
        title: 'Sesiones de entrenamiento',
        description:
          'Diseño paso a paso de cada práctica: objetivos, entrada en calor, bloque principal, vueltas a la calma, tiempos y materiales.',
        details: [
          'Vinculación con ejercicios de Mi Biblioteca, rutinas y pizarras.',
          'Visualización clara con botones amplios para consultar en cancha.',
          'Opción futura de compartir una copia de solo lectura con el cuerpo técnico.',
        ],
        exportConnection: 'Hoja de sesión PDF con firma y marca de agua.',
      },
    ],
    dataModelPreview: ['Club', 'Equipo / Categoría', 'Temporada', 'Microciclo', 'Sesión'],
    exportExampleLabel: 'Plan de sesión y microciclo con portada institucional',
    authorshipNote:
      'Solo el propietario puede modificar las planificaciones originales. Las vistas compartidas serán exclusivamente de consulta.',
  },
  {
    id: 'preparacion-fisica',
    index: '04',
    name: 'Preparación Física',
    shortName: 'Prep. Física',
    tagline: 'Fuerza, acondicionamiento, cargas y circuitos de trabajo.',
    summary:
      'Reúne la biblioteca de ejercicios de fuerza, la construcción de rutinas y el control estructurado de series, repeticiones, cargas e intensidades.',
    purpose:
      'Integrar la preparación física y el entrenamiento de fuerza al mismo ritmo del microciclo de fútbol, evitando planillas dispersas.',
    plannedStage: 'Etapa 2/3 — Constructor de rutinas y cargas',
    capabilities: [
      {
        id: 'fuerza',
        title: 'Biblioteca de ejercicios de fuerza',
        description:
          'Catálogo ordenado por patrón de movimiento, grupo muscular, material disponible y objetivo (fuerza máxima, potencia, estabilidad, prevención).',
        details: [
          'Indicaciones técnicas clave y progresiones o regresiones.',
          'Identificación de origen (Original, Adaptado o Fuente externa).',
          'Filtros ágiles según gimnasio o trabajo en campo.',
        ],
        exportConnection: 'Fichas de ejercicio integrables en rutinas impresas.',
      },
      {
        id: 'rutinas',
        title: 'Rutinas',
        description:
          'Armado de sesiones de gimnasio o campo organizadas por bloques de movilidad, activación, fuerza principal y zona media.',
        details: [
          'Plantillas reutilizables para pretemporada y mantenimiento.',
          'Duplicación segura para adaptar a distintos jugadores o categorías.',
          'Lectura clara en pantalla móvil durante el entrenamiento.',
        ],
        exportConnection: 'Rutina exportable firmada con datos del entrenador.',
      },
      {
        id: 'series',
        title: 'Series y repeticiones',
        description:
          'Estructura tabular precisa para definir volumen, pausas, cadencias y progresión semanal.',
        details: [
          'Alineación numérica clara para lectura inmediata en el gimnasio.',
          'Registro de trabajo bilateral, unilateral o por tiempo.',
          'Notas rápidas de ejecución y control postural.',
        ],
        exportConnection: 'Tablas limpias listas para impresión en formato A4.',
      },
      {
        id: 'cargas',
        title: 'Cargas e intensidades',
        description:
          'Definición de intensidad mediante peso, porcentaje de referencia o escala de esfuerzo percibido según la etapa.',
        details: [
          'Criterios flexibles adaptables a planteles con o sin equipamiento de medición.',
          'Seguimiento coherente con la exigencia del microciclo.',
          'Trazabilidad de cambios entre semanas de pretemporada.',
        ],
        exportConnection: 'Encabezado con referencia de semana y fase de carga.',
      },
      {
        id: 'circuitos',
        title: 'Circuitos y estaciones',
        description:
          'Organización visual y temporal de estaciones rotativas, tiempos de trabajo, pausas y distribución de materiales.',
        details: [
          'Ideal para grupos numerosos en campo o gimnasio.',
          'Detalle claro de cantidad de elementos por estación.',
          'Preparado para combinarse con diagramas de la Pizarra de Fútbol.',
        ],
        exportConnection: 'Planilla de estaciones lista para pegar en cancha.',
      },
    ],
    dataModelPreview: ['Ejercicio de fuerza', 'Rutina', 'Bloque / Serie', 'Carga e intensidad', 'Circuito / Estación'],
    exportExampleLabel: 'Planilla de rutina y circuito con marca de agua',
    authorshipNote:
      'Las rutinas exportadas mostrarán automáticamente el nombre del entrenador y la atribución de los ejercicios incluidos.',
  },
  {
    id: 'pizarra',
    index: '05',
    name: 'Pizarra de Fútbol',
    shortName: 'Pizarra',
    tagline: 'Diseño gráfico de tareas tácticas, espacios y secuencias.',
    summary:
      'Herramienta complementaria para graficar ejercicios, movimientos y escenarios reales sobre distintos tipos de cancha y espacios reducidos.',
    purpose:
      'Acompañar la planificación metodológica con diagramas claros y animaciones exportables, sin convertir la aplicación únicamente en una pizarra.',
    plannedStage: 'Etapa 4 — Lienzo interactivo y animaciones',
    capabilities: [
      {
        id: 'f11',
        title: 'Fútbol 11',
        description:
          'Cancha reglamentaria completa con orientación horizontal o vertical para sistemas, transiciones y pelota parada.',
        details: [
          'Referencia proporcional de áreas, círculo central y zonas de juego.',
          'Escenarios pensados para explicar organización colectiva.',
          'Compatible con computadora y uso táctil en tablet.',
        ],
        exportConnection: 'Exportación prevista en imagen de alta nitidez y PDF.',
      },
      {
        id: 'f7',
        title: 'Fútbol 7',
        description:
          'Dimensiones adaptadas para fútbol infantil, formativo o ejercicios específicos de menor escala.',
        details: [
          'Claridad visual para tareas de iniciación y desarrollo.',
          'Integración sencilla con fichas de categorías formativas.',
          'Orientación adaptable según la proyección deseada.',
        ],
        exportConnection: 'Integración directa en fichas de sesión formativa.',
      },
      {
        id: 'f5',
        title: 'Fútbol 5',
        description:
          'Escenario compacto para transiciones rápidas, coberturas, juego de pívot y trabajos técnicos en cancha reducida.',
        details: [
          'Lectura cómoda en pantallas pequeñas y tablets.',
          'Ideal para dinámicas indoor o calentamiento con pelota.',
          'Proporciones claras para ubicar jugadores y materiales.',
        ],
        exportConnection: 'Imagen limpia para compartir como consulta rápida.',
      },
      {
        id: 'media-cancha',
        title: 'Media cancha',
        description:
          'Vista focalizada en un sector ofensivo o defensivo para finalización, presión alta, salida o balón detenido.',
        details: [
          'Mayor detalle gráfico en áreas y zonas de remate.',
          'Permite mostrar líneas de pase y desmarques con nitidez.',
          'Guarda relación directa con tareas tácticas sectoriales.',
        ],
        exportConnection: 'Diagrama incrustable junto a objetivos y consignas.',
      },
      {
        id: 'reducidos',
        title: 'Espacios reducidos',
        description:
          'Superficies configurables para rondos, juegos de posesión, duelos y situaciones condicionadas.',
        details: [
          'Definición de zonas, comodines y subespacios de trabajo.',
          'Reutilización rápida en distintas sesiones de pretemporada.',
          'Etiquetado de dimensiones sugeridas en metros.',
        ],
        exportConnection: 'Incluye notas de espacio y reglas en el pie gráfico.',
      },
      {
        id: 'materiales',
        title: 'Materiales y elementos deportivos',
        description:
          'Conos, tortugas, estacas, vallas, escaleras, arcos auxiliares, balones y petos para representar con precisión cada armado.',
        details: [
          'Inventario claro para preparar la cancha antes de comenzar.',
          'Símbolos sobrios y reconocibles a simple vista.',
          'Pensado para facilitar la ubicación táctil en tablet.',
        ],
        exportConnection: 'Listado complementario de material por ejercicio.',
      },
      {
        id: 'dibujo-animaciones',
        title: 'Dibujo libre y animaciones',
        description:
          'Trazos de desplazamiento, pases, conducciones y secuencias paso a paso para explicar la dinámica temporal de la tarea.',
        details: [
          'Diferenciación visual clara entre pase, conducción y desmarque.',
          'Secuencia por cuadros para mostrar evoluciones tácticas.',
          'Prioridad de control con mouse/teclado en escritorio y tacto en campo.',
        ],
        exportConnection: 'Secuencia de gráficos y marca de agua personalizada.',
      },
    ],
    dataModelPreview: ['Lienzo', 'Tipo de cancha', 'Jugadores', 'Materiales', 'Secuencia / Cuadros'],
    exportExampleLabel: 'Diagrama táctico con firma y marca de agua',
    authorshipNote:
      'Toda pizarra exportada llevará opcionalmente tu firma, marca de agua y la clasificación de autoría correspondiente.',
  },
];

export const ASSISTANT_CAPABILITIES = [
  {
    id: 'busqueda',
    title: 'Búsqueda en tu propia biblioteca y bibliografía',
    description:
      'Localización contextual entre tus ejercicios guardados, sesiones previas y documentos PDF cargados para recuperar ideas con rapidez.',
  },
  {
    id: 'relacion',
    title: 'Relación entre conceptos y planificación',
    description:
      'Conexión entre objetivos tácticos, contenidos físicos y etapas de la temporada (como la pretemporada de Alsina) para detectar coherencias o vacíos.',
  },
  {
    id: 'fundamentacion',
    title: 'Fundamentación técnica y metodológica',
    description:
      'Apoyo para redactar justificaciones de sesiones, progresiones y tareas basadas en la bibliografía que hayas incorporado.',
  },
  {
    id: 'propuestas',
    title: 'Sugerencias de variantes y progresiones',
    description:
      'Propuestas orientativas para adaptar espacios, tiempos, materiales o consignas manteniendo siempre la decisión final en manos del entrenador.',
  },
] as const;
