import type { ContractV1, Orientation, Paper } from '../contract/schema';

/** Dimensões físicas oficiais em milímetros. */
export const PAPER_SIZES_MM: Readonly<Record<Paper, { widthMm: number; heightMm: number }>> = {
  A4: { widthMm: 210, heightMm: 297 },
  A3: { widthMm: 297, heightMm: 420 },
};

/** Margem fixa de segurança não-imprimível das impressoras escolares (5 mm em cada borda). */
export const PRINTER_MARGIN_MM = 5;

/** Atalhos rápidos herdados do v2.0 Pro. */
export const GRID_PRESETS = [
  { cols: 2, rows: 2, label: '2×2' },
  { cols: 3, rows: 2, label: '3×2' },
  { cols: 3, rows: 3, label: '3×3' },
  { cols: 4, rows: 3, label: '4×3' },
] as const;

export type DpiQualityBand = 'otimo' | 'aceitavel' | 'pixelizado';

export interface DpiDiagnosis {
  effectiveDpi: number;
  band: DpiQualityBand;
  label: string;
}

export interface RectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface RectPx {
  xPx: number;
  yPx: number;
  widthPx: number;
  heightPx: number;
}

export interface CropMarkPoint {
  xMm: number;
  yMm: number;
}

export interface SliceTile {
  row: number; // 0-indexed
  col: number; // 0-indexed
  index: number; // 1-indexed na grade completa
  totalTiles: number;
  coordinate: string; // ex.: "L2C1"
  label: string; // ex.: "L2C1 • 3/4" ou "L2C1 • P1-3/4"
  /** Retângulo visível no painel total (em mm, origem no canto sup. esq. da grade). */
  panelRectMm: RectMm;
  /** Porção da imagem fonte (em pixels) que cabe dentro desta folha. Null se folha inteiramente vazia fora da imagem. */
  sourceRectPx: RectPx | null;
  /** Posição onde sourceRectPx será desenhado dentro da folha (em mm, origem no canto sup. esq. da folha). */
  destRectMm: RectMm | null;
  /** Retângulo útil da folha (descontada a margem de 5 mm). */
  usableRectMm: RectMm;
  cropMarks: CropMarkPoint[];
}

export interface SlicePlan {
  paper: Paper;
  orientation: Orientation;
  sheetWidthMm: number;
  sheetHeightMm: number;
  printerMarginMm: number;
  overlapMm: number;
  usableWidthMm: number;
  usableHeightMm: number;
  cols: number;
  rows: number;
  totalTiles: number;
  /** Tamanho total da grade de folhas montada (em mm). */
  gridWidthMm: number;
  gridHeightMm: number;
  /** Dimensão física efetiva da imagem posicionada (em mm), sem distorção. */
  placedWidthMm: number;
  placedHeightMm: number;
  /** Posição da imagem posicionada dentro da grade total (em mm). */
  placedOffsetXMm: number;
  placedOffsetYMm: number;
  dpi: DpiDiagnosis;
  tiles: SliceTile[];
}

export interface SliceOptions {
  /** Se informado (1-indexed), prefixa rótulos com P{batchIndex}- (ex.: "L2C1 • P1-3/4"). */
  batchIndex?: number | null;
}

export function getSheetDimensionsMm(
  paper: Paper,
  orientation: Orientation,
): { widthMm: number; heightMm: number } {
  const base = PAPER_SIZES_MM[paper];
  if (orientation === 'portrait') {
    return { widthMm: base.widthMm, heightMm: base.heightMm };
  }
  return { widthMm: base.heightMm, heightMm: base.widthMm };
}

export function computeCoverableSpanMm(
  count: number,
  usableSpanMm: number,
  overlapMm: number,
): number {
  if (count <= 1) return usableSpanMm;
  const step = Math.max(1, usableSpanMm - overlapMm);
  return usableSpanMm + (count - 1) * step;
}

function minSheetsForSpan(targetMm: number, usableSpanMm: number, overlapMm: number): number {
  if (targetMm <= usableSpanMm) return 1;
  const step = usableSpanMm - overlapMm;
  if (step <= 0) {
    throw new Error('overlap_mm inválido: maior ou igual à área útil da folha.');
  }
  return Math.max(1, Math.ceil((targetMm - usableSpanMm) / step) + 1);
}

/** Classificação de qualidade DPI em 3 faixas simples para leigos. */
export function classifyDpi(effectiveDpi: number): DpiDiagnosis {
  const rounded = Math.round(effectiveDpi);
  if (effectiveDpi >= 150) {
    return { effectiveDpi: rounded, band: 'otimo', label: 'Ótimo' };
  }
  if (effectiveDpi >= 90) {
    return { effectiveDpi: rounded, band: 'aceitavel', label: 'Aceitável' };
  }
  return { effectiveDpi: rounded, band: 'pixelizado', label: 'Pixelizado' };
}

function solveContainRect(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number,
): { width: number; height: number; offsetX: number; offsetY: number } {
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    width,
    height,
    offsetX: (boxWidth - width) / 2,
    offsetY: (boxHeight - height) / 2,
  };
}

function solveCoverRect(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number,
): { width: number; height: number; offsetX: number; offsetY: number } {
  const scale = Math.max(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    width,
    height,
    offsetX: (boxWidth - width) / 2,
    offsetY: (boxHeight - height) / 2,
  };
}

function solveBestGridForMaxSheets(
  imageAspect: number,
  maxSheets: number,
  usableWidthMm: number,
  usableHeightMm: number,
  overlapMm: number,
): { cols: number; rows: number } {
  let bestCols = 1;
  let bestRows = 1;
  let bestArea = -1;
  let bestCount = Number.POSITIVE_INFINITY;
  let bestAspectDiff = Number.POSITIVE_INFINITY;

  for (let cols = 1; cols <= maxSheets; cols++) {
    const maxRows = Math.floor(maxSheets / cols);
    for (let rows = 1; rows <= maxRows; rows++) {
      const boxW = computeCoverableSpanMm(cols, usableWidthMm, overlapMm);
      const boxH = computeCoverableSpanMm(rows, usableHeightMm, overlapMm);
      const placed = solveContainRect(imageAspect, 1, boxW, boxH);
      const area = placed.width * placed.height;
      const count = cols * rows;
      const aspectDiff = Math.abs(boxW / boxH - imageAspect);

      const isBetterArea = area > bestArea + 1e-6;
      const isTieArea = Math.abs(area - bestArea) <= 1e-6;
      if (
        isBetterArea ||
        (isTieArea && count < bestCount) ||
        (isTieArea && count === bestCount && aspectDiff < bestAspectDiff)
      ) {
        bestCols = cols;
        bestRows = rows;
        bestArea = area;
        bestCount = count;
        bestAspectDiff = aspectDiff;
      }
    }
  }

  return { cols: bestCols, rows: bestRows };
}

export function formatTileLabel(
  row: number,
  col: number,
  index: number,
  totalTiles: number,
  batchIndex?: number | null,
): { coordinate: string; label: string } {
  const coordinate = `L${row + 1}C${col + 1}`;
  if (batchIndex != null && batchIndex > 0) {
    return {
      coordinate,
      label: `${coordinate} • P${batchIndex}-${index}/${totalTiles}`,
    };
  }
  return {
    coordinate,
    label: `${coordinate} • ${index}/${totalTiles}`,
  };
}

/**
 * Calcula o plano completo de fatiamento sem depender de DOM ou Canvas.
 * Preserva sempre a proporção original da imagem (sem distorção).
 */
export function computeSlicePlan(
  imageWidthPx: number,
  imageHeightPx: number,
  contract: ContractV1,
  options: SliceOptions = {},
): SlicePlan {
  if (imageWidthPx <= 0 || imageHeightPx <= 0) {
    throw new Error('Dimensões da imagem devem ser maiores que zero.');
  }

  const { widthMm: sheetWidthMm, heightMm: sheetHeightMm } = getSheetDimensionsMm(
    contract.paper,
    contract.orientation,
  );
  const overlapMm = contract.overlap_mm;
  const usableWidthMm = sheetWidthMm - 2 * PRINTER_MARGIN_MM;
  const usableHeightMm = sheetHeightMm - 2 * PRINTER_MARGIN_MM;
  const stepXMm = usableWidthMm - overlapMm;
  const stepYMm = usableHeightMm - overlapMm;
  const imageAspect = imageWidthPx / imageHeightPx;

  let cols = 1;
  let rows = 1;
  let placedWidthMm = 0;
  let placedHeightMm = 0;
  let placedOffsetXMm = 0;
  let placedOffsetYMm = 0;

  if (contract.sizing.mode === 'physical_cm') {
    const valueMm = (contract.sizing.value_cm ?? 0) * 10;
    if (valueMm <= 0) {
      throw new Error('sizing.value_cm inválido para mode "physical_cm".');
    }

    if (contract.sizing.anchor === 'width') {
      placedWidthMm = valueMm;
      placedHeightMm = valueMm / imageAspect;
    } else {
      // max_side
      if (imageWidthPx >= imageHeightPx) {
        placedWidthMm = valueMm;
        placedHeightMm = valueMm / imageAspect;
      } else {
        placedHeightMm = valueMm;
        placedWidthMm = valueMm * imageAspect;
      }
    }

    cols = minSheetsForSpan(placedWidthMm, usableWidthMm, overlapMm);
    rows = minSheetsForSpan(placedHeightMm, usableHeightMm, overlapMm);
    const gridW = computeCoverableSpanMm(cols, usableWidthMm, overlapMm);
    const gridH = computeCoverableSpanMm(rows, usableHeightMm, overlapMm);
    placedOffsetXMm = (gridW - placedWidthMm) / 2;
    placedOffsetYMm = (gridH - placedHeightMm) / 2;
  } else if (contract.sizing.mode === 'max_sheets') {
    const maxSheets = contract.sizing.max_sheets ?? 1;
    const solved = solveBestGridForMaxSheets(
      imageAspect,
      maxSheets,
      usableWidthMm,
      usableHeightMm,
      overlapMm,
    );
    cols = solved.cols;
    rows = solved.rows;
    const gridW = computeCoverableSpanMm(cols, usableWidthMm, overlapMm);
    const gridH = computeCoverableSpanMm(rows, usableHeightMm, overlapMm);
    const placed =
      contract.fit_mode === 'cover'
        ? solveCoverRect(imageWidthPx, imageHeightPx, gridW, gridH)
        : solveContainRect(imageWidthPx, imageHeightPx, gridW, gridH);
    placedWidthMm = placed.width;
    placedHeightMm = placed.height;
    placedOffsetXMm = placed.offsetX;
    placedOffsetYMm = placed.offsetY;
  } else {
    // grid
    cols = contract.sizing.grid_cols ?? 2;
    rows = contract.sizing.grid_rows ?? 2;
    const gridW = computeCoverableSpanMm(cols, usableWidthMm, overlapMm);
    const gridH = computeCoverableSpanMm(rows, usableHeightMm, overlapMm);
    const placed =
      contract.fit_mode === 'cover'
        ? solveCoverRect(imageWidthPx, imageHeightPx, gridW, gridH)
        : solveContainRect(imageWidthPx, imageHeightPx, gridW, gridH);
    placedWidthMm = placed.width;
    placedHeightMm = placed.height;
    placedOffsetXMm = placed.offsetX;
    placedOffsetYMm = placed.offsetY;
  }

  const gridWidthMm = computeCoverableSpanMm(cols, usableWidthMm, overlapMm);
  const gridHeightMm = computeCoverableSpanMm(rows, usableHeightMm, overlapMm);
  const totalTiles = cols * rows;

  const mmPerPxX = placedWidthMm / imageWidthPx;
  const mmPerPxY = placedHeightMm / imageHeightPx;
  const effectiveDpi = imageWidthPx / (placedWidthMm / 25.4);

  const usableRectMm: RectMm = {
    xMm: PRINTER_MARGIN_MM,
    yMm: PRINTER_MARGIN_MM,
    widthMm: usableWidthMm,
    heightMm: usableHeightMm,
  };
  const cropMarks: CropMarkPoint[] = [
    { xMm: PRINTER_MARGIN_MM, yMm: PRINTER_MARGIN_MM },
    { xMm: PRINTER_MARGIN_MM + usableWidthMm, yMm: PRINTER_MARGIN_MM },
    { xMm: PRINTER_MARGIN_MM, yMm: PRINTER_MARGIN_MM + usableHeightMm },
    { xMm: PRINTER_MARGIN_MM + usableWidthMm, yMm: PRINTER_MARGIN_MM + usableHeightMm },
  ];

  const tiles: SliceTile[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = row * cols + col + 1;
      const { coordinate, label } = formatTileLabel(
        row,
        col,
        index,
        totalTiles,
        options.batchIndex,
      );

      const panelX = col * stepXMm;
      const panelY = row * stepYMm;
      const panelRectMm: RectMm = {
        xMm: panelX,
        yMm: panelY,
        widthMm: usableWidthMm,
        heightMm: usableHeightMm,
      };

      // Interseção entre a folha e a imagem posicionada na grade
      const interLeft = Math.max(panelX, placedOffsetXMm);
      const interTop = Math.max(panelY, placedOffsetYMm);
      const interRight = Math.min(panelX + usableWidthMm, placedOffsetXMm + placedWidthMm);
      const interBottom = Math.min(panelY + usableHeightMm, placedOffsetYMm + placedHeightMm);

      let sourceRectPx: RectPx | null = null;
      let destRectMm: RectMm | null = null;

      if (interRight > interLeft + 1e-6 && interBottom > interTop + 1e-6) {
        const srcX = (interLeft - placedOffsetXMm) / mmPerPxX;
        const srcY = (interTop - placedOffsetYMm) / mmPerPxY;
        const srcW = (interRight - interLeft) / mmPerPxX;
        const srcH = (interBottom - interTop) / mmPerPxY;

        sourceRectPx = {
          xPx: srcX,
          yPx: srcY,
          widthPx: srcW,
          heightPx: srcH,
        };
        destRectMm = {
          xMm: PRINTER_MARGIN_MM + (interLeft - panelX),
          yMm: PRINTER_MARGIN_MM + (interTop - panelY),
          widthMm: interRight - interLeft,
          heightMm: interBottom - interTop,
        };
      }

      tiles.push({
        row,
        col,
        index,
        totalTiles,
        coordinate,
        label,
        panelRectMm,
        sourceRectPx,
        destRectMm,
        usableRectMm,
        cropMarks,
      });
    }
  }

  return {
    paper: contract.paper,
    orientation: contract.orientation,
    sheetWidthMm,
    sheetHeightMm,
    printerMarginMm: PRINTER_MARGIN_MM,
    overlapMm,
    usableWidthMm,
    usableHeightMm,
    cols,
    rows,
    totalTiles,
    gridWidthMm,
    gridHeightMm,
    placedWidthMm,
    placedHeightMm,
    placedOffsetXMm,
    placedOffsetYMm,
    dpi: classifyDpi(effectiveDpi),
    tiles,
  };
}
