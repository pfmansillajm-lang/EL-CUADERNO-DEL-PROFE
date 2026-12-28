import { useState } from 'react';
import { type User } from 'firebase/auth';
import { Cloud, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { signInWithGoogleDrive, signOutGoogleDrive } from '../../services/firebaseClient';

interface GoogleDriveConnectCardProps {
  user: User | null;
  accessToken: string | null;
  syncingCloud: boolean;
  onAuthUpdated: (user: User | null, token: string | null) => void;
  onOpenDriveBrowser: () => void;
}

function GoogleGlyph() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-[18px] h-[18px] shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GoogleDriveConnectCard({
  user,
  accessToken,
  syncingCloud,
  onAuthUpdated,
  onOpenDriveBrowser,
}: GoogleDriveConnectCardProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleConnect = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const { user: nextUser, accessToken: nextToken } = await signInWithGoogleDrive(true);
      onAuthUpdated(nextUser, nextToken);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'No se pudo completar el inicio de sesión.';
      if (raw.includes('popup-closed-by-user')) {
        setErrorMsg('Se cerró la ventana de Google antes de finalizar la autorización.');
      } else if (raw.includes('popup-blocked')) {
        setErrorMsg(
          'El navegador bloqueó la ventana emergente de Google. Permití ventanas emergentes para este sitio e intentá de nuevo.'
        );
      } else if (raw.includes('access_denied')) {
        setErrorMsg('Se canceló el permiso de acceso a Google Drive.');
      } else {
        setErrorMsg(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await signOutGoogleDrive();
      onAuthUpdated(null, null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo desconectar la cuenta de Google.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-[#E0E5E2] rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <p className="text-sm font-semibold text-[#131B18] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#14532D] shrink-0" />
              Conectá tu Google Drive personal como repositorio principal
            </p>
            <p className="text-xs text-[#43504B] leading-relaxed">
              Elegí tu cuenta personal de Google (no la institucional) para importar carpetas y
              documentos PDF, DOCX, TXT o Google Docs conservando los originales en Drive y
              sincronizando el índice privado en la nube entre tu computadora, tablet y teléfono.
            </p>
            <p className="text-[11px] text-[#66756F] flex items-center gap-1.5 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#14532D] shrink-0" />
              Permisos mínimos: solo lectura para importar y creación de archivos propios en la
              carpeta de EL CUADERNO DEL PROFE. No guardamos contraseñas ni tokens en almacenamiento local.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConnect()}
            className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 min-h-[44px] rounded-[4px] border border-[#747775] bg-white text-[#1F1F1F] text-sm font-medium hover:bg-[#F8F9FA] active:bg-[#EFEFEF] disabled:opacity-60 transition-colors shrink-0"
          >
            <GoogleGlyph />
            <span>{busy ? 'Conectando...' : 'Conectar Google Drive'}</span>
          </button>
        </div>

        {errorMsg && (
          <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  const hasActiveDriveToken = Boolean(accessToken);

  return (
    <div className="bg-white border border-[#CFE0D5] rounded-xl p-4 space-y-3">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || user.email || 'Cuenta Google'}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-[#E0E5E2] shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-[#E9F2EC] text-[#14532D] flex items-center justify-center text-sm font-semibold shrink-0">
              {(user.displayName || user.email || 'G').charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#131B18] truncate">
              {user.displayName || 'Cuenta personal de Google'}
            </p>
            <p className="text-xs text-[#43504B] truncate">
              {user.email} ·{' '}
              <span className={hasActiveDriveToken ? 'text-[#14532D] font-medium' : 'text-[#7A4F0B] font-medium'}>
                {syncingCloud
                  ? 'Sincronizando índice...'
                  : hasActiveDriveToken
                    ? 'Drive autorizado'
                    : 'Autorización de Drive expirada'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasActiveDriveToken ? (
            <button
              type="button"
              onClick={onOpenDriveBrowser}
              className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#14532D] text-white text-xs font-medium hover:bg-[#0F3F22] transition-colors inline-flex items-center gap-1.5"
            >
              <Cloud className="w-4 h-4" />
              Importar desde Drive
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnect()}
              className="px-3.5 py-2 min-h-[40px] rounded-lg bg-[#7A4F0B] text-white text-xs font-medium hover:bg-[#5E3C07] disabled:opacity-60 transition-colors inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Autorizando...' : 'Renovar autorización de Drive'}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDisconnect()}
            className="px-3 py-2 min-h-[40px] rounded-lg border border-[#E0E5E2] bg-white text-xs font-medium text-[#43504B] hover:text-[#9E2A2B] hover:border-[#E5B8B8] transition-colors inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Desconectar
          </button>
        </div>
      </div>

      {!hasActiveDriveToken && (
        <p className="text-[11px] text-[#5B3B08] bg-[#FAF5EB] border border-[#EADBBF] rounded-lg px-3 py-2">
          Tu biblioteca sincronizada en la nube sigue disponible para leer y consultar. Por
          seguridad, el permiso temporal de Google Drive se renueva al recargar la página cuando
          necesitás importar o actualizar archivos desde Drive.
        </p>
      )}

      {errorMsg && (
        <p className="text-xs text-[#9E2A2B] bg-[#FDF2F2] border border-[#F2D1D1] rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
