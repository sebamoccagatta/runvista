import { getGameBadges } from '@runvista/pokemon/badges';

/** Lo que el overlay necesita dibujar. El tope de nivel no se muestra, así que no se envía. */
export interface PublicOverlayBadge {
  key: string;
  name: string;
  colors: { primary: string; secondary: string };
  imageUrl: string;
  obtained: boolean;
}

/**
 * Medallas del juego del run, en orden de gimnasio, con su estado. Sin juego
 * configurado, o con un juego sin datos de medallas, la lista es vacía.
 */
export function buildPublicBadges(
  gameId: string | null,
  obtainedKeys: ReadonlySet<string>,
): PublicOverlayBadge[] {
  if (gameId === null) {
    return [];
  }

  return getGameBadges(gameId).map((badge) => ({
    key: badge.key,
    name: badge.name,
    colors: { ...badge.colors },
    imageUrl: badge.imageUrl,
    obtained: obtainedKeys.has(badge.key),
  }));
}
