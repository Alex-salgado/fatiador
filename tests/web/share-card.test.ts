import { describe, expect, it } from 'vitest';
import { createSafeDefaultContract, mergeContractPatch } from '../../src/contract/schema';
import { computeSlicePlan } from '../../src/engine/slicer';
import {
  PUBLIC_SITE_URL,
  SHARE_CARD_FORMATS,
  SHARE_CARD_SIGNATURE,
  buildShareCardModel,
  formatPhysicalDimensionsPtBr,
  resolveInitialCardSilhouette,
  resolvePublicSiteUrl,
} from '../../src/ui/share-card';

describe('Share Card (Etapa 4)', () => {
  it('expõe dimensões exatas de WhatsApp (4:5 = 1080x1350) e Stories (9:16 = 1080x1920)', () => {
    expect(SHARE_CARD_FORMATS.whatsapp).toEqual({
      id: 'whatsapp',
      label: 'WhatsApp (4:5)',
      widthPx: 1080,
      heightPx: 1350,
    });
    expect(SHARE_CARD_FORMATS.stories).toEqual({
      id: 'stories',
      label: 'Stories (9:16)',
      widthPx: 1080,
      heightPx: 1920,
    });
  });

  it('formata dimensões físicas em cm (< 1 m) e em metros (>= 1 m) no padrão PT-BR', () => {
    expect(formatPhysicalDimensionsPtBr(580, 840)).toBe('58 × 84 cm');
    expect(formatPhysicalDimensionsPtBr(585, 842)).toBe('58,5 × 84,2 cm');
    expect(formatPhysicalDimensionsPtBr(1500, 1050)).toBe('1,50 × 1,05 m');
    expect(formatPhysicalDimensionsPtBr(900, 1200)).toBe('0,90 × 1,20 m');
  });

  it('mantém o padrão Sem referência no cartão quando a tela principal está sem referência', () => {
    expect(resolveInitialCardSilhouette('none')).toEqual({
      silhouette: 'none',
      suggested: false,
    });
    expect(resolveInitialCardSilhouette('crianca')).toEqual({
      silhouette: 'crianca',
      suggested: false,
    });
    expect(resolveInitialCardSilhouette('pessoa')).toEqual({
      silhouette: 'pessoa',
      suggested: false,
    });
  });

  it('desconta folhas em branco puladas, respeita restauradas e mantém guarda de mínimo 1 folha', () => {
    const contract = mergeContractPatch(createSafeDefaultContract(), {
      sizing: { mode: 'grid', grid_cols: 3, grid_rows: 3 },
      skip_blank_pages: true,
    });
    const plan = computeSlicePlan(900, 1200, contract);

    // 2 folhas em branco, 1 restaurada → apenas 1 pulada → 8 folhas efetivas
    const model = buildShareCardModel({
      plan,
      contract,
      blankCoords: new Set(['L1C1', 'L1C3']),
      restoredCoords: new Set(['L1C1']),
      silhouette: 'crianca',
    });
    expect(model.effectiveSheets).toBe(8);
    expect(model.skippedBlankSheets).toBe(1);
    expect(model.sheetsText).toBe('8 folhas A4');
    expect(model.signature).toBe(SHARE_CARD_SIGNATURE);
    expect(model.batchSummaryText).toBeNull();

    // Todas as 9 folhas em branco → guarda mantém mínimo 1 folha
    const allBlankCoords = new Set(plan.tiles.map((t) => t.coordinate));
    const fallbackModel = buildShareCardModel({
      plan,
      contract,
      blankCoords: allBlankCoords,
      restoredCoords: new Set(),
      silhouette: 'pessoa',
    });
    expect(fallbackModel.effectiveSheets).toBe(1);
    expect(fallbackModel.sheetsText).toBe('1 folha A4');
  });

  it('formata resumo agregado do lote quando batchSummary tem múltiplas imagens', () => {
    const contract = createSafeDefaultContract();
    const plan = computeSlicePlan(2000, 2000, contract);
    const model = buildShareCardModel({
      plan,
      contract,
      blankCoords: new Set(),
      restoredCoords: new Set(),
      silhouette: 'pessoa',
      batchSummary: { imageCount: 3, totalPages: 14, pdfCount: 2 },
    });
    expect(model.batchSummaryText).toBe('Lote completo: 3 imagens • 14 páginas em 2 PDFs');
  });

  it('limita dimensões exibidas à grade real impressa quando fit_mode é cover', () => {
    const contract = mergeContractPatch(createSafeDefaultContract(), {
      sizing: { mode: 'grid', grid_cols: 2, grid_rows: 2 },
      fit_mode: 'cover',
    });
    // Imagem panorâmica extrema (4000x400) em cover sobre 2x2 A4 (390x564 mm)
    const plan = computeSlicePlan(4000, 400, contract);
    expect(plan.placedWidthMm).toBeGreaterThan(plan.gridWidthMm);

    const model = buildShareCardModel({
      plan,
      contract,
      blankCoords: new Set(),
      restoredCoords: new Set(),
      silhouette: 'none',
    });
    expect(model.dimensionsText).toBe('39 × 56,4 cm');
  });

  it('resolve URL oficial do GitHub Pages em ambiente local e preserva domínio próprio em produção', () => {
    expect(PUBLIC_SITE_URL).toBe('https://alex-salgado.github.io/fatiador/');
    expect(resolvePublicSiteUrl('http://localhost:5173/')).toEqual({
      url: 'https://alex-salgado.github.io/fatiador/',
      displayUrl: 'alex-salgado.github.io/fatiador',
    });
    expect(resolvePublicSiteUrl('http://192.168.0.15:5173/')).toEqual({
      url: 'https://alex-salgado.github.io/fatiador/',
      displayUrl: 'alex-salgado.github.io/fatiador',
    });
    expect(resolvePublicSiteUrl('https://alex-salgado.github.io/fatiador/index.html#p=abc')).toEqual({
      url: 'https://alex-salgado.github.io/fatiador/',
      displayUrl: 'alex-salgado.github.io/fatiador',
    });
    expect(resolvePublicSiteUrl('https://fatiador.exemplo.com.br/')).toEqual({
      url: 'https://fatiador.exemplo.com.br/',
      displayUrl: 'fatiador.exemplo.com.br',
    });
  });
});
