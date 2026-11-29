/**
 * Aviso de cómo llega el equipo a OBS. Ya no hay un botón: el equipo se publica
 * solo cada vez que cambia lo que se ve en el overlay.
 */
export function ObsAutoUpdateNotice() {
  return (
    <div className="rounded-xl border border-accent/20 bg-surface p-4 sm:p-5">
      <h4 className="text-sm font-bold text-text-primary">Equipo en OBS</h4>

      <p className="mt-1 text-xs leading-5 text-text-secondary">
        El overlay se actualiza solo cuando cambia el equipo: al sumar, mover, quitar o editar un
        Pokémon del equipo. Los cambios en la caja no lo modifican.
      </p>
    </div>
  );
}
