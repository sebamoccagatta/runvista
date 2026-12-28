const ROUTE_PATH =
  'M-20 160H90q20 0 20-20V93q0-20 20-20h105q20 0 20-20V30q0-14 14-14h65q20 0 20 20v68q0 20 20 20h86';

/** Hitos de la ruta: decorativos, sin significado de datos. */
const MILESTONES: ReadonlyArray<readonly [number, number]> = [
  [90, 160],
  [110, 100],
  [235, 73],
  [334, 16],
  [374, 124],
];

/** Motivo de ruta de la cabecera de la biblioteca. Decorativo: se oculta a lectores de pantalla. */
export function RouteMotif({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 440 180"
      preserveAspectRatio="xMaxYMid meet"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <pattern id="runvista-route-dots" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#bdb7ff" fillOpacity="0.11" />
        </pattern>
      </defs>
      <rect width="440" height="180" fill="url(#runvista-route-dots)" />
      <path
        d={ROUTE_PATH}
        fill="none"
        stroke="#ffbe98"
        strokeWidth="1.5"
        strokeDasharray="6 5"
        strokeOpacity="0.75"
      />
      {MILESTONES.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="10" fill="#1d1f29" stroke="#ffbe98" strokeWidth="1.5" />
          <circle cx={x} cy={y} r="3" fill="#ffbe98" />
        </g>
      ))}
    </svg>
  );
}
