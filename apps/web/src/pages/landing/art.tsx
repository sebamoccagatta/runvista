import { useId, type CSSProperties, type ReactNode } from 'react';

/*
 * Arte de la landing.
 *
 * Los paisajes son vectoriales y propios: cordilleras en chevrón y colinas en "D"
 * derivadas del isotipo, con la paleta de Runvista (durazno, lavanda, grafito).
 * Son el arte vigente y también el respaldo de las ilustraciones definitivas:
 * si existe un archivo con el nombre de un slot en src/assets/landing/ (webp, avif,
 * png o jpg), reemplaza al SVG sin tocar código. Ver docs/product/landing-art-inventory.md.
 */
const artFiles = import.meta.glob<string>('../../assets/landing/*.{webp,avif,png,jpg}', {
  eager: true,
  query: '?url',
  import: 'default',
});

function findArt(name: string): string | undefined {
  const entry = Object.entries(artFiles).find(([path]) =>
    path.split('/').pop()?.startsWith(`${name}.`),
  );

  return entry?.[1];
}

/**
 * Muestra la ilustración definitiva del slot si existe; si no, el SVG de respaldo.
 * `priority` es para el arte que se ve al cargar (hero); el resto se carga en diferido.
 * `width` y `height` son las dimensiones intrínsecas del archivo (evitan saltos de layout).
 */
export function ArtSlot({
  name,
  className = '',
  width,
  height,
  priority = false,
  children,
}: {
  name: string;
  className?: string;
  width?: number;
  height?: number;
  priority?: boolean;
  children: ReactNode;
}) {
  const url = findArt(name);

  if (!url) {
    return <>{children}</>;
  }

  return (
    <img
      className={`landing-art-image ${className}`}
      src={url}
      alt=""
      aria-hidden="true"
      width={width}
      height={height}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
    />
  );
}

const markerDelay = (index: number): CSSProperties => ({ '--i': index }) as CSSProperties;

const DOT_FOREGROUND = '#14151c';

/** Escena de aventura: cielo al atardecer, cordilleras, colinas y una ruta con hitos. */
export function AdventureLandscape({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  const sky = `${id}-sky`;
  const core = `${id}-core`;
  const haze = `${id}-haze`;
  const mark = `${id}-mark`;

  return (
    <svg
      className={`lsc ${className}`}
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#181924" />
          <stop offset=".48" stopColor="#2b2a42" />
          <stop offset=".8" stopColor="#5a4756" />
          <stop offset="1" stopColor="#8f6a62" />
        </linearGradient>
        <radialGradient id={core} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffd9c0" />
          <stop offset="1" stopColor="#ffbe98" />
        </radialGradient>
        <linearGradient id={haze} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffbe98" stopOpacity="0" />
          <stop offset="1" stopColor="#ffbe98" stopOpacity=".24" />
        </linearGradient>
        <symbol id={mark} viewBox="0 0 32 32">
          <path d="M3 7h12a10 10 0 0 1 0 20H3V7Z" fill="currentColor" />
        </symbol>
      </defs>

      <rect width="1600" height="900" fill={`url(#${sky})`} />

      <path
        d="M240 130h18M249 121v18M610 70h12M616 64v12M1290 150h16M1298 142v16M1450 80h10M1455 75v10M90 260h12M96 254v12M820 190h10M825 185v10"
        stroke="#bdb7ff"
        strokeOpacity=".55"
        strokeWidth="2"
        strokeLinecap="round"
      />

      <g className="lsc-sun">
        <circle cx="1080" cy="540" r="280" fill="#ffbe98" fillOpacity=".07" />
        <circle cx="1080" cy="540" r="205" fill="#ffbe98" fillOpacity=".1" />
        <circle cx="1080" cy="540" r="140" fill={`url(#${core})`} />
        <circle
          cx="1080"
          cy="540"
          r="236"
          stroke="#ffbe98"
          strokeOpacity=".3"
          strokeWidth="2"
          strokeDasharray="3 14"
          strokeLinecap="round"
        />
      </g>

      <path
        d="M0 660V540l120-70 100 60 160-120 140 110 120-65 120 85 140-40 110 60 140-90 150 70 140-110 160 90v140Z"
        fill="#3d3a58"
      />
      <rect y="540" width="1600" height="180" fill={`url(#${haze})`} />
      <path
        d="M0 740V620l180-80 120 70 170-110 170 100 120-40 140 80 200-60 180 70 150-90 170 80v100Z"
        fill="#2e2d48"
      />
      <path
        d="M-100 900V770Q200 650 520 770Q780 850 1000 750Q1300 630 1700 770V900Z"
        fill="#222338"
      />

      <path
        d="M560 900C640 810 760 770 880 705S1004 620 1030 566L1040 566C1030 622 960 684 902 724S800 792 782 900Z"
        fill="#ffbe98"
        fillOpacity=".3"
      />
      <path
        d="M672 900C712 818 832 776 922 708S1012 626 1035 566"
        stroke="#ffbe98"
        strokeWidth="5"
        strokeDasharray="26 22"
        strokeLinecap="round"
        strokeOpacity=".85"
      />

      <use
        className="lsc-marker"
        style={markerDelay(0)}
        href={`#${mark}`}
        x="664"
        y="742"
        width="56"
        height="56"
        color="#ffbe98"
      />
      <use
        className="lsc-marker"
        style={markerDelay(1)}
        href={`#${mark}`}
        x="818"
        y="668"
        width="38"
        height="38"
        color="#ffbe98"
      />
      <use
        className="lsc-marker"
        style={markerDelay(2)}
        href={`#${mark}`}
        x="922"
        y="610"
        width="26"
        height="26"
        color="#ffbe98"
      />
      <use
        className="lsc-marker"
        style={markerDelay(3)}
        href={`#${mark}`}
        x="996"
        y="574"
        width="18"
        height="18"
        color="#bdb7ff"
      />
      <g className="lsc-marker" style={markerDelay(4)}>
        <path d="M1034 566v-58" stroke="#ffbe98" strokeWidth="3" strokeLinecap="round" />
        <path d="m1034 508 30 14-30 14Z" fill="#ffbe98" />
      </g>

      <path d="M-40 900V805Q60 735 170 795Q240 830 310 900Z" fill={DOT_FOREGROUND} />
      <path d="M62 826l28-86 28 86ZM126 850l20-62 20 62Z" fill="#1b1c27" />
      <path d="M1330 900V832Q1430 770 1540 822Q1600 852 1650 900Z" fill={DOT_FOREGROUND} />
    </svg>
  );
}

/**
 * Horizonte del cierre (respaldo de la ilustración definitiva). Mantiene la misma proporción
 * 8:3 y el sol en el mismo punto que la imagen, así el isotipo queda alineado con ambos.
 * El isotipo no está dibujado acá: lo renderiza HomePage con el BrandMark oficial.
 */
export function FinaleHorizon({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  const sky = `${id}-sky`;
  const mark = `${id}-mark`;

  return (
    <svg
      className={`lsc ${className}`}
      viewBox="0 0 1600 600"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#14151c" />
          <stop offset=".5" stopColor="#3a3150" />
          <stop offset="1" stopColor="#8f6a62" />
        </linearGradient>
        <symbol id={mark} viewBox="0 0 32 32">
          <path d="M3 7h12a10 10 0 0 1 0 20H3V7Z" fill="currentColor" />
        </symbol>
      </defs>
      <rect width="1600" height="600" fill={`url(#${id}-sky)`} />
      <path
        d="M180 90h16M188 82v16M520 150h12M526 144v12M760 60h14M767 53v14M1420 120h16M1428 112v16"
        stroke="#bdb7ff"
        strokeOpacity=".5"
        strokeWidth="2"
        strokeLinecap="round"
      />

      <circle cx="1312" cy="198" r="230" fill="#ffbe98" fillOpacity=".08" />
      <circle cx="1312" cy="198" r="150" fill="#fcb494" />
      <circle
        cx="1312"
        cy="198"
        r="200"
        stroke="#ffbe98"
        strokeOpacity=".35"
        strokeWidth="2"
        strokeDasharray="3 14"
        strokeLinecap="round"
      />

      <path
        d="M0 430V370l140-60 110 56 150-90 130 84 130-52 140 70 150-80 150 64 120-56 140 70 160-90 150 80 120-50v140Z"
        fill="#2f2c4a"
      />
      <path
        d="M-60 600V500Q220 410 560 500Q800 560 1010 470Q1300 370 1660 480V600Z"
        fill="#1a1b25"
      />

      <path
        d="M300 600C400 540 560 520 700 490S1000 440 1240 400L1256 400C1020 452 800 510 700 546S560 600 520 600Z"
        fill="#ffbe98"
        fillOpacity=".3"
      />
      <path
        d="M410 600C480 554 640 530 760 496S1040 436 1248 402"
        stroke="#ffbe98"
        strokeWidth="4"
        strokeDasharray="22 18"
        strokeLinecap="round"
        strokeOpacity=".85"
      />
      <use href={`#${mark}`} x="470" y="528" width="38" height="38" color="#ffbe98" />
      <use href={`#${mark}`} x="700" y="474" width="26" height="26" color="#ffbe98" />
      <use href={`#${mark}`} x="980" y="432" width="18" height="18" color="#bdb7ff" />
    </svg>
  );
}
