import { useEffect, useState } from 'react';
import { libraryRepository } from '../../services/libraryRepository';
import { LibraryMediaRef } from '../../types/library';

export function useStoredMediaUrl(media: LibraryMediaRef | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!media?.id) {
      setUrl(null);
      return;
    }

    libraryRepository.getMediaBlob(media.id).then((blob) => {
      if (!active || !blob) {
        if (active) setUrl(null);
        return;
      }
      createdUrl = URL.createObjectURL(blob);
      setUrl(createdUrl);
    });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [media?.id]);

  return url;
}
