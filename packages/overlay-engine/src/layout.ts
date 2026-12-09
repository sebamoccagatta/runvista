import { hasOnlyKeys, isInteger, isRecord } from './guards.js';
import {
  cloneOverlayStyle,
  DEFAULT_ITEM_STYLE,
  DEFAULT_OVERLAY_STYLE,
  isValidOverlayStyle,
  isValidStylePatch,
  type OverlayStyle,
  type OverlayStylePatch,
} from './styles.js';

export const OVERLAY_CANVAS_WIDTH = 1920;
export const OVERLAY_CANVAS_HEIGHT = 1080;

export const OVERLAY_SLOT_COUNT = 6;

export const OVERLAY_ELEMENT_SIZE = Object.freeze({ min: 80, max: 600 });

export interface OverlayElementGeometry {
  slot: number;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  showNickname: boolean;
  showSpecies: boolean;
  showLevel: boolean;
  /** Dibuja el objeto equipado del Pokémon. Sin valor se trata como activo. */
  showItem?: boolean;
}

export interface OverlayElement extends OverlayElementGeometry {
  /** Ajuste opcional de este espacio. Sin él se usa el estilo común. */
  style?: OverlayStylePatch;
}

export interface OverlayLayoutV1 {
  version: 1;
  canvas: { width: typeof OVERLAY_CANVAS_WIDTH; height: typeof OVERLAY_CANVAS_HEIGHT };
  elements: OverlayElementGeometry[];
}

/** Bloque de medallas: una fila de iconos, independiente de los seis espacios. */
export interface OverlayBadgesGeometry {
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverlayLayout {
  version: 2;
  canvas: { width: typeof OVERLAY_CANVAS_WIDTH; height: typeof OVERLAY_CANVAS_HEIGHT };
  /** Estilo común para los seis espacios. */
  style: OverlayStyle;
  animations: { enabled: boolean };
  elements: OverlayElement[];
  badges: OverlayBadgesGeometry;
}

/**
 * Posición por defecto de las medallas. Empieza oculta: un overlay que no la
 * configuró se ve exactamente igual que antes.
 */
export function createDefaultBadgesGeometry(): OverlayBadgesGeometry {
  return { visible: false, x: 120, y: 40, width: 1680, height: 120 };
}

export function createDefaultOverlayLayout(): OverlayLayout {
  return {
    version: 2,
    canvas: {
      width: OVERLAY_CANVAS_WIDTH,
      height: OVERLAY_CANVAS_HEIGHT,
    },
    style: cloneOverlayStyle(DEFAULT_OVERLAY_STYLE),
    animations: { enabled: true },
    elements: Array.from({ length: OVERLAY_SLOT_COUNT }, (_, index) => ({
      slot: index + 1,
      x: 120 + index * 280,
      y: 820,
      width: 220,
      height: 190,
      visible: true,
      showNickname: true,
      showSpecies: false,
      showLevel: true,
    })),
    badges: createDefaultBadgesGeometry(),
  };
}

const GEOMETRY_KEYS = [
  'slot',
  'x',
  'y',
  'width',
  'height',
  'visible',
  'showNickname',
  'showSpecies',
  'showLevel',
  'showItem',
] as const;

function isValidGeometry(element: unknown, allowStyle: boolean): element is OverlayElementGeometry {
  if (!isRecord(element)) {
    return false;
  }

  // Sin propiedades desconocidas. `style` solo existe a partir de la versión 2.
  if (!hasOnlyKeys(element, allowStyle ? [...GEOMETRY_KEYS, 'style'] : GEOMETRY_KEYS)) {
    return false;
  }

  const { slot, x, y, width, height, visible, showNickname, showSpecies, showLevel, showItem } =
    element;

  if (
    !isInteger(slot) ||
    !isInteger(x) ||
    !isInteger(y) ||
    !isInteger(width) ||
    !isInteger(height)
  ) {
    return false;
  }

  const { min, max } = OVERLAY_ELEMENT_SIZE;

  return (
    slot >= 1 &&
    slot <= OVERLAY_SLOT_COUNT &&
    x >= 0 &&
    y >= 0 &&
    width >= min &&
    width <= max &&
    height >= min &&
    height <= max &&
    x + width <= OVERLAY_CANVAS_WIDTH &&
    y + height <= OVERLAY_CANVAS_HEIGHT &&
    typeof visible === 'boolean' &&
    typeof showNickname === 'boolean' &&
    typeof showSpecies === 'boolean' &&
    typeof showLevel === 'boolean' &&
    (showItem === undefined || typeof showItem === 'boolean')
  );
}

/** Seis espacios, slots únicos del 1 al 6 y geometría dentro del lienzo. */
function areElementsValid(
  elements: unknown,
  allowStyle: boolean,
): elements is OverlayElementGeometry[] {
  if (!Array.isArray(elements) || elements.length !== OVERLAY_SLOT_COUNT) {
    return false;
  }

  if (!elements.every((element) => isValidGeometry(element, allowStyle))) {
    return false;
  }

  return new Set(elements.map((element) => element.slot)).size === OVERLAY_SLOT_COUNT;
}

function isCanvasValid(canvas: unknown): boolean {
  return (
    isRecord(canvas) &&
    hasOnlyKeys(canvas, ['width', 'height']) &&
    canvas.width === OVERLAY_CANVAS_WIDTH &&
    canvas.height === OVERLAY_CANVAS_HEIGHT
  );
}

function copyGeometry(element: OverlayElementGeometry): OverlayElementGeometry {
  return {
    slot: element.slot,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    visible: element.visible,
    showNickname: element.showNickname,
    showSpecies: element.showSpecies,
    showLevel: element.showLevel,
    ...(element.showItem !== undefined ? { showItem: element.showItem } : {}),
  };
}

function isValidBadgesGeometry(value: unknown): value is OverlayBadgesGeometry {
  if (!isRecord(value) || !hasOnlyKeys(value, ['visible', 'x', 'y', 'width', 'height'])) {
    return false;
  }

  const { visible, x, y, width, height } = value;

  if (!isInteger(x) || !isInteger(y) || !isInteger(width) || !isInteger(height)) {
    return false;
  }

  // La fila de medallas ocupa lo que necesite el lienzo, no un espacio de Pokémon.
  const { min } = OVERLAY_ELEMENT_SIZE;

  return (
    typeof visible === 'boolean' &&
    x >= 0 &&
    y >= 0 &&
    width >= min &&
    height >= min &&
    x + width <= OVERLAY_CANVAS_WIDTH &&
    y + height <= OVERLAY_CANVAS_HEIGHT
  );
}

function upgradeV1(value: Record<string, unknown>): OverlayLayout | null {
  if (
    !hasOnlyKeys(value, ['version', 'canvas', 'elements']) ||
    !areElementsValid(value.elements, false)
  ) {
    return null;
  }

  return {
    version: 2,
    canvas: { width: OVERLAY_CANVAS_WIDTH, height: OVERLAY_CANVAS_HEIGHT },
    style: cloneOverlayStyle(DEFAULT_OVERLAY_STYLE),
    animations: { enabled: true },
    elements: value.elements.map(copyGeometry),
    badges: createDefaultBadgesGeometry(),
  };
}

function upgradeV2(value: Record<string, unknown>): OverlayLayout | null {
  const { style, animations, elements, badges } = value;

  // `badges` es opcional: los layouts guardados antes de existir no lo tienen.
  if (!hasOnlyKeys(value, ['version', 'canvas', 'style', 'animations', 'elements', 'badges'])) {
    return null;
  }

  if (badges !== undefined && !isValidBadgesGeometry(badges)) {
    return null;
  }

  if (
    !isValidOverlayStyle(style) ||
    !isRecord(animations) ||
    !hasOnlyKeys(animations, ['enabled']) ||
    typeof animations.enabled !== 'boolean'
  ) {
    return null;
  }

  if (!areElementsValid(elements, true)) {
    return null;
  }

  const withStyles = elements as (OverlayElementGeometry & { style?: unknown })[];

  if (
    !withStyles.every((element) => element.style === undefined || isValidStylePatch(element.style))
  ) {
    return null;
  }

  return {
    version: 2,
    canvas: { width: OVERLAY_CANVAS_WIDTH, height: OVERLAY_CANVAS_HEIGHT },
    style,
    animations: { enabled: animations.enabled },
    elements: withStyles.map((element) => ({
      ...copyGeometry(element),
      ...(element.style !== undefined ? { style: element.style as OverlayStylePatch } : {}),
    })),
    badges:
      badges !== undefined
        ? { ...(badges as OverlayBadgesGeometry) }
        : createDefaultBadgesGeometry(),
  };
}

/**
 * Convierte cualquier layout admitido a la versión 2. Los layouts v1 reciben el
 * estilo por defecto. Devuelve null si el valor no es un layout válido.
 */
export function upgradeLayout(value: unknown): OverlayLayout | null {
  if (!isRecord(value) || !isCanvasValid(value.canvas)) {
    return null;
  }

  if (value.version === 1) {
    return upgradeV1(value);
  }

  if (value.version === 2) {
    return upgradeV2(value);
  }

  return null;
}

/**
 * Desplaza todos los espacios la misma distancia, conservando su disposición.
 * El desplazamiento se limita para que el grupo entero siga dentro del lienzo:
 * si un espacio toca el borde, todos se detienen ahí en vez de apilarse.
 * Se consideran también los espacios ocultos, porque el layout debe seguir siendo válido.
 */
export function translateElements<T extends OverlayElementGeometry>(
  elements: readonly T[],
  deltaX: number,
  deltaY: number,
): T[] {
  if (elements.length === 0) {
    return [];
  }

  const minX = Math.min(...elements.map((element) => element.x));
  const minY = Math.min(...elements.map((element) => element.y));
  const maxRight = Math.max(...elements.map((element) => element.x + element.width));
  const maxBottom = Math.max(...elements.map((element) => element.y + element.height));

  const appliedX = Math.max(-minX, Math.min(deltaX, OVERLAY_CANVAS_WIDTH - maxRight));
  const appliedY = Math.max(-minY, Math.min(deltaY, OVERLAY_CANVAS_HEIGHT - maxBottom));

  return elements.map((element) => ({
    ...element,
    x: element.x + appliedX,
    y: element.y + appliedY,
  }));
}

/**
 * Estilo efectivo de un espacio: el estilo común con el ajuste del espacio
 * encima, grupo por grupo (card, label, ball).
 */
export function resolveElementStyle(
  layout: OverlayLayout,
  element: OverlayElement,
): Required<OverlayStyle> {
  const patch = element.style ?? {};

  return {
    card: { ...layout.style.card, ...patch.card },
    label: { ...layout.style.label, ...patch.label },
    ball: { ...layout.style.ball, ...patch.ball },
    item: { ...DEFAULT_ITEM_STYLE, ...layout.style.item, ...patch.item },
  };
}
