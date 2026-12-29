import { describe, expect, it } from 'vitest';
import { createSafeDefaultContract, mergeContractPatch } from '../../src/contract/schema';
import {
  PRINTER_MARGIN_MM,
  classifyDpi,
  computeSlicePlan,
  getSheetDimensionsMm,
} from '../../src/engine/slicer';

describe('Slicer Engine (Etapa 2)', () => {
  it('calcula dimensões A4/A3 e margem fixa de 5 mm corretamente', () => {
    expect(getSheetDimensionsMm('A4', 'portrait')).toEqual({ widthMm: 210, heightMm: 297 });
    expect(getSheetDimensionsMm('A4', 'landscape')).toEqual({ widthMm: 297, heightMm: 210 });
    expect(getSheetDimensionsMm('A3', 'portrait')).toEqual({ widthMm: 297, heightMm: 420 });
    expect(getSheetDimensionsMm('A3', 'landscape')).toEqual({ widthMm: 420, heightMm: 297 });

    const plan = computeSlicePlan(2000, 1000, createSafeDefaultContract());
    expect(plan.printerMarginMm).toBe(PRINTER_MARGIN_MM);
    expect(plan.usableWidthMm).toBe(200);
    expect(plan.usableHeightMm).toBe(287);
  });

  it('preserva proporção em physical_cm com anchor max_side e width', () => {
    const base = createSafeDefaultContract();

    // Foto 16:9 (3200x1800) com max_side 150 cm
    const maxSidePlan = computeSlicePlan(
      3200,
      1800,
      mergeContractPatch(base, {
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 150 },
      }),
    );
    expect(maxSidePlan.placedWidthMm).toBeCloseTo(1500, 3);
    expect(maxSidePlan.placedHeightMm).toBeCloseTo(843.75, 3);

    // Cartaz 2:3 (2000x3000) com max_side 150 cm → altura = 1500 mm
    const portraitMax = computeSlicePlan(
      2000,
      3000,
      mergeContractPatch(base, {
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 150 },
      }),
    );
    expect(portraitMax.placedHeightMm).toBeCloseTo(1500, 3);
    expect(portraitMax.placedWidthMm).toBeCloseTo(1000, 3);

    // Cartaz 2:3 com width 100 cm → largura = 1000 mm, altura = 1500 mm
    const portraitWidth = computeSlicePlan(
      2000,
      3000,
      mergeContractPatch(base, {
        sizing: { mode: 'physical_cm', anchor: 'width', value_cm: 100 },
      }),
    );
    expect(portraitWidth.placedWidthMm).toBeCloseTo(1000, 3);
    expect(portraitWidth.placedHeightMm).toBeCloseTo(1500, 3);
  });

  it('respeita teto max_sheets sem distorcer e maximiza área útil', () => {
    const base = createSafeDefaultContract();
    const plan = computeSlicePlan(
      3200,
      1800,
      mergeContractPatch(base, {
        sizing: { mode: 'max_sheets', max_sheets: 6 },
        paper: 'A4',
        orientation: 'landscape',
      }),
    );
    expect(plan.cols * plan.rows).toBeLessThanOrEqual(6);
    const imgRatio = 3200 / 1800;
    expect(plan.placedWidthMm / plan.placedHeightMm).toBeCloseTo(imgRatio, 3);
  });

  it('gera rótulos com coordenada fixa (simples e lote) e respeita overlap 1–15 mm', () => {
    const base = createSafeDefaultContract();
    const simplePlan = computeSlicePlan(2000, 2000, { ...base, overlap_mm: 1 });
    expect(simplePlan.tiles.map((t) => t.label)).toEqual([
      'L1C1 • 1/4',
      'L1C2 • 2/4',
      'L2C1 • 3/4',
      'L2C2 • 4/4',
    ]);

    const batchPlan = computeSlicePlan(2000, 2000, { ...base, overlap_mm: 15 }, { batchIndex: 2 });
    expect(batchPlan.tiles[2].coordinate).toBe('L2C1');
    expect(batchPlan.tiles[2].label).toBe('L2C1 • P2-3/4');
    // Sobreposição maior reduz a largura total coberta pela mesma grade 2x2
    expect(batchPlan.gridWidthMm).toBeLessThan(simplePlan.gridWidthMm);
  });

  it('classifica DPI exatamente nas fronteiras 89 / 90 / 149 / 150', () => {
    expect(classifyDpi(89).band).toBe('pixelizado');
    expect(classifyDpi(90).band).toBe('aceitavel');
    expect(classifyDpi(149).band).toBe('aceitavel');
    expect(classifyDpi(150).band).toBe('otimo');
  });

  it('suporta proporções extremas panorâmica e vertical sem distorcer (EV-019/EV-020)', () => {
    const base = createSafeDefaultContract();
    const pano = computeSlicePlan(
      5000,
      400,
      mergeContractPatch(base, {
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 150 },
      }),
    );
    expect(pano.placedWidthMm).toBeCloseTo(1500, 3);
    expect(pano.placedHeightMm).toBeCloseTo(120, 3);
    expect(pano.cols).toBeGreaterThan(pano.rows);

    const tall = computeSlicePlan(
      400,
      5000,
      mergeContractPatch(base, {
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 150 },
      }),
    );
    expect(tall.placedHeightMm).toBeCloseTo(1500, 3);
    expect(tall.placedWidthMm).toBeCloseTo(120, 3);
    expect(tall.rows).toBeGreaterThan(tall.cols);
  });

  it('aceita extremos de grade 1x1 e 20x20 corretamente (EV-027/EV-028)', () => {
    const base = createSafeDefaultContract();
    const single = computeSlicePlan(
      1200,
      1600,
      mergeContractPatch(base, { sizing: { mode: 'grid', grid_cols: 1, grid_rows: 1 } }),
    );
    expect(single.totalTiles).toBe(1);
    expect(single.tiles[0].label).toBe('L1C1 • 1/1');

    const maxGrid = computeSlicePlan(
      2000,
      2000,
      mergeContractPatch(base, { sizing: { mode: 'grid', grid_cols: 20, grid_rows: 20 } }),
    );
    expect(maxGrid.totalTiles).toBe(400);
    expect(maxGrid.tiles[399].coordinate).toBe('L20C20');
  });
});
