interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'on-dark' | 'on-light';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

/**
 * Emblema oficial de EL CUADERNO DEL PROFE:
 * sintetiza un cuaderno de planificación con el trazo central de una cancha de fútbol.
 */
export function BrandMark({
  size = 'md',
  variant = 'default',
  className = '',
}: BrandMarkProps) {
  const palette =
    variant === 'on-dark'
      ? {
          bg: '#166534',
          border: 'rgba(255,255,255,0.28)',
          spine: '#86EFAC',
          line: '#FFFFFF',
          accent: '#86EFAC',
        }
      : variant === 'on-light'
        ? {
            bg: '#14532D',
            border: '#0F4023',
            spine: '#B5D3C0',
            line: '#FFFFFF',
            accent: '#B5D3C0',
          }
        : {
            bg: '#14532D',
            border: 'rgba(15,64,35,0.35)',
            spine: '#B5D3C0',
            line: '#FFFFFF',
            accent: '#C5DDD0',
          };

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Emblema de El Cuaderno del Profe"
      className={`${SIZE_CLASSES[size]} shrink-0 preserve-brand-mark ${className}`}
    >
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="9.5"
        fill={palette.bg}
        stroke={palette.border}
        strokeWidth="1.5"
      />
      {/* Lomo de cuaderno */}
      <rect x="8.5" y="8" width="3.5" height="24" rx="1.75" fill={palette.spine} />
      {/* Hoja y trazo táctico de campo */}
      <rect
        x="12"
        y="8"
        width="19.5"
        height="24"
        rx="2.5"
        stroke={palette.line}
        strokeWidth="1.8"
      />
      <line
        x1="12.5"
        y1="20"
        x2="31"
        y2="20"
        stroke={palette.accent}
        strokeWidth="1.5"
      />
      <circle
        cx="21.75"
        cy="20"
        r="4"
        stroke={palette.line}
        strokeWidth="1.6"
      />
      <circle cx="21.75" cy="20" r="1.2" fill={palette.accent} />
      {/* Señaladores discretos del lomo */}
      <line x1="7" y1="13" x2="10.5" y2="13" stroke={palette.line} strokeWidth="1.6" strokeLinecap="round" />
      <line x1="7" y1="20" x2="10.5" y2="20" stroke={palette.line} strokeWidth="1.6" strokeLinecap="round" />
      <line x1="7" y1="27" x2="10.5" y2="27" stroke={palette.line} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
