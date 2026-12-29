import { describe, expect, it } from 'vitest';
import {
  ContractV1Schema,
  createSafeDefaultContract,
  mergeContractPatch,
} from '../../src/contract/schema';
import { computeSlicePlan } from '../../src/engine/slicer';
import {
  DEFAULT_SAMPLE_ASSET,
  SAMPLE_ASSETS,
  SAMPLE_SILHOUETTE,
  createSampleDemoContract,
  pickSampleAsset,
  resolveSampleAssetUrl,
  shouldRecordLastUsed,
  shouldRevokeObjectUrl,
  transitionSampleToBatchState,
} from '../../src/ui/sample-asset';

describe('Sample Asset & Onboarding (Etapa 3)', () => {
  it('expõe os 3 modelos otimizados (bailarina, astronauta e robô) e sorteia corretamente', () => {
    expect(SAMPLE_ASSETS).toHaveLength(3);
    expect(DEFAULT_SAMPLE_ASSET.relativePath).toBe('samples/modelo-bailarina.webp');

    expect(pickSampleAsset(() => 0.0).id).toBe('builtin-sample-bailarina');
    expect(pickSampleAsset(() => 0.4).id).toBe('builtin-sample-astronauta');
    expect(pickSampleAsset(() => 0.9).id).toBe('builtin-sample-robo');

    // Excluindo a bailarina, só sorteia entre astronauta e robô
    expect(pickSampleAsset(() => 0.0, 'builtin-sample-bailarina').id).toBe(
      'builtin-sample-astronauta',
    );
    expect(pickSampleAsset(() => 0.9, 'builtin-sample-bailarina').id).toBe('builtin-sample-robo');
  });

  it('cria contrato de demonstração válido (grade 3x3 = 9 folhas, page_numbers: false, sem referência inicial)', () => {
    const demo = createSampleDemoContract();
    expect(() => ContractV1Schema.parse(demo)).not.toThrow();
    expect(demo.paper).toBe('A4');
    expect(demo.orientation).toBe('portrait');
    expect(demo.sizing).toEqual({
      mode: 'grid',
      anchor: 'max_side',
      value_cm: null,
      grid_cols: 3,
      grid_rows: 3,
      max_sheets: null,
    });
    expect(demo.marks.page_numbers).toBe(false);
    expect(SAMPLE_SILHOUETTE).toBe('none');

    // Garante que os modelos abrem na faixa verde "Ótimo" (>= 150 DPI) no 3×3
    const plan = computeSlicePlan(
      DEFAULT_SAMPLE_ASSET.widthPx,
      DEFAULT_SAMPLE_ASSET.heightPx,
      demo,
    );
    expect(plan.dpi.band).toBe('otimo');
    expect(plan.dpi.effectiveDpi).toBeGreaterThanOrEqual(150);
  });

  it('resolve URL relativa dos assets modelo para ./, / e subcaminho GitHub Pages', () => {
    expect(resolveSampleAssetUrl()).toBe('./samples/modelo-bailarina.webp');
    expect(resolveSampleAssetUrl('./', 'samples/modelo-robo.webp')).toBe(
      './samples/modelo-robo.webp',
    );
    expect(resolveSampleAssetUrl('/', 'samples/modelo-astronauta.webp')).toBe(
      '/samples/modelo-astronauta.webp',
    );
    expect(resolveSampleAssetUrl('/fatiador-web/', 'samples/modelo-bailarina.webp')).toBe(
      '/fatiador-web/samples/modelo-bailarina.webp',
    );
    expect(resolveSampleAssetUrl('/fatiador-web', 'samples/modelo-robo.webp')).toBe(
      '/fatiador-web/samples/modelo-robo.webp',
    );
  });

  it('não grava Última usada para o exemplo e nunca revoga URL do asset estático', () => {
    expect(shouldRecordLastUsed([])).toBe(false);
    expect(shouldRecordLastUsed([{ isSample: true }])).toBe(false);
    expect(shouldRecordLastUsed([{ isSample: false }])).toBe(true);
    expect(shouldRecordLastUsed([{ isSample: true }, { isSample: false }])).toBe(true);

    expect(
      shouldRevokeObjectUrl({ isSample: true, url: './samples/modelo-bailarina.webp' }),
    ).toBe(false);
    expect(shouldRevokeObjectUrl({ isSample: true, url: 'blob:http://localhost/abc' })).toBe(
      false,
    );
    expect(shouldRevokeObjectUrl({ isSample: false, url: 'blob:http://localhost/abc' })).toBe(true);
    expect(shouldRevokeObjectUrl({ isSample: false, url: 'https://example.com/a.png' })).toBe(
      false,
    );
  });

  it('ao entrar no Modo Lote descarta o exemplo e restaura grid 2x2 se usuário não editou', () => {
    const demoContract = createSampleDemoContract();
    const res = transitionSampleToBatchState({
      items: [{ id: 'builtin-sample-bailarina', isSample: true }],
      selectedId: 'builtin-sample-bailarina',
      batchContract: demoContract,
      silhouette: 'crianca',
      userEditedContract: false,
    });

    expect(res.discardedSample).toBe(true);
    expect(res.items).toEqual([]);
    expect(res.selectedId).toBeNull();
    expect(res.batchContract).toEqual(createSafeDefaultContract());
    expect(res.silhouette).toBe('none');
  });

  it('ao entrar no Modo Lote preserva contrato/silhueta se usuário já editou controles', () => {
    const edited = mergeContractPatch(createSafeDefaultContract(), {
      paper: 'A3',
      sizing: { mode: 'physical_cm', anchor: 'width', value_cm: 180 },
    });
    const res = transitionSampleToBatchState({
      items: [{ id: 'builtin-sample-robo', isSample: true }],
      selectedId: 'builtin-sample-robo',
      batchContract: edited,
      silhouette: 'pessoa',
      userEditedContract: true,
    });

    expect(res.discardedSample).toBe(true);
    expect(res.items).toEqual([]);
    expect(res.batchContract).toEqual(edited);
    expect(res.silhouette).toBe('pessoa');
  });
});
