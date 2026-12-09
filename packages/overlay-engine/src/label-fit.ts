/**
 * Ancho medio de un carácter en negrita, en múltiplos del tamaño de fuente.
 * Medido en Chromium: Inter (fuente por defecto) ≈ 0.46 em, Georgia ≈ 0.52 em,
 * monoespaciada ≈ 0.55 em. Usamos 0.5 para la fuente por defecto; en las más anchas
 * el elipsis del renglón recorta lo que sobra. El overlay no puede medir el DOM
 * antes de pintarlo, así que estimamos a partir del largo del texto.
 */
const AVERAGE_CHAR_WIDTH_EM = 0.5;

/** Por debajo de este tamaño un texto deja de leerse en stream; ahí corta con «…». */
export const MIN_FITTED_FONT_SIZE = 14;

export interface FitFontSizeInput {
  text: string;
  /** Tamaño deseado en píxeles del lienzo. Es también el máximo. */
  fontSize: number;
  /** Espacio horizontal disponible para el texto, en píxeles del lienzo. */
  availableWidth: number;
  minFontSize?: number;
}

/**
 * Tamaño de fuente con el que `text` entra en una sola línea. Los textos cortos
 * conservan el tamaño pedido; los largos se achican hasta `minFontSize`.
 * Así la etiqueta mantiene siempre su alto y no empuja ni achica el sprite.
 */
export function fitFontSize({
  text,
  fontSize,
  availableWidth,
  minFontSize = MIN_FITTED_FONT_SIZE,
}: FitFontSizeInput): number {
  const floor = Math.min(minFontSize, fontSize);
  const length = text.length;

  if (length === 0 || availableWidth <= 0) {
    return fontSize;
  }

  const fitting = Math.floor(availableWidth / (length * AVERAGE_CHAR_WIDTH_EM));

  return Math.max(floor, Math.min(fontSize, fitting));
}
