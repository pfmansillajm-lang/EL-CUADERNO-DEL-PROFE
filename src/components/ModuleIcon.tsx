import {
  BookOpen,
  CalendarRange,
  Compass,
  Dumbbell,
  FolderArchive,
  LayoutDashboard,
  MessageSquareText,
  UserRound,
} from 'lucide-react';
import { RouteId } from '../types/domain';

interface ModuleIconProps {
  routeId: RouteId;
  className?: string;
}

export function ModuleIcon({ routeId, className = 'w-5 h-5' }: ModuleIconProps) {
  switch (routeId) {
    case 'inicio':
      return <LayoutDashboard className={className} aria-hidden="true" />;
    case 'mi-biblioteca':
      return <FolderArchive className={className} aria-hidden="true" />;
    case 'bibliografia':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'planificador':
      return <CalendarRange className={className} aria-hidden="true" />;
    case 'preparacion-fisica':
      return <Dumbbell className={className} aria-hidden="true" />;
    case 'pizarra':
      return <Compass className={className} aria-hidden="true" />;
    case 'asistente':
      return <MessageSquareText className={className} aria-hidden="true" />;
    case 'perfil':
      return <UserRound className={className} aria-hidden="true" />;
  }
}
