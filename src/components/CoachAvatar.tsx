import { CoachProfile } from '../types/domain';

interface CoachAvatarProps {
  profile: Pick<CoachProfile, 'fullName' | 'avatarDataUrl' | 'avatarDisplayMode'>;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

function getInitials(fullName: string): string {
  const cleaned = fullName
    .replace(/\b(Prof\.?|Lic\.?|DT\.?|Entrenador)\b/gi, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const SIZE_CLASSES = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
} as const;

export function CoachAvatar({ profile, size = 'md', className = '' }: CoachAvatarProps) {
  const isLogo = profile.avatarDisplayMode === 'logo';
  const radiusClass = isLogo ? 'rounded-xl' : 'rounded-full';
  const initials = getInitials(profile.fullName);

  if (profile.avatarDataUrl) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} ${radiusClass} overflow-hidden shrink-0 border border-[#CBD3CE] bg-white ${className}`}
      >
        <img
          src={profile.avatarDataUrl}
          alt={profile.fullName}
          referrerPolicy="no-referrer"
          className={`w-full h-full ${isLogo ? 'object-contain p-1' : 'object-cover'}`}
        />
      </div>
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} ${radiusClass} shrink-0 bg-[#14532D] text-white font-display font-semibold flex items-center justify-center tracking-wide select-none ${className}`}
      aria-label={profile.fullName}
    >
      {initials}
    </div>
  );
}
