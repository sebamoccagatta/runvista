import { useOutletContext } from 'react-router';

import type { useSaveReview } from '../components/use-save-review';
import type { RunLiveVersions } from '../live/use-run-live-updates';
import type { Run } from '../types';

/** Lo que el contenedor de la partida comparte con sus secciones. */
export interface StudioContext {
  run: Run;
  isOwner: boolean;
  /** Contadores de cambios en vivo. La conexión es del contenedor: las secciones no abren otra. */
  live: RunLiveVersions;
  onRunChange: (run: Run) => void;
  /**
   * Vuelve a pedir la partida sin desmontar la sección. Devuelve `null` si no quedó disponible:
   * cuando ya no existe o venció la sesión, el contenedor pasa a mostrarlo.
   */
  refreshRun: () => Promise<Run | null>;
  /**
   * Edición, eliminación o salida con resultado desconocido. Es del contenedor para que cambiar de
   * sección no levante el bloqueo sin haber vuelto a consultar la partida.
   */
  runReview: ReturnType<typeof useSaveReview>;
}

export function useStudio(): StudioContext {
  return useOutletContext<StudioContext>();
}
