import {
  ContractV1Schema,
  createSafeDefaultContract,
  mergeContractPatch,
  type ContractV1,
} from '../contract/schema';
import type { ScaleSilhouette } from './preview';

export interface SampleAssetDefinition {
  id: string;
  name: string;
  relativePath: string;
  widthPx: number;
  heightPx: number;
}

export const SAMPLE_ASSETS: readonly SampleAssetDefinition[] = Object.freeze([
  Object.freeze({
    id: 'builtin-sample-bailarina',
    name: 'Exemplo — Bailarina 3×3 (9 folhas)',
    relativePath: 'samples/modelo-bailarina.webp',
    widthPx: 3450,
    heightPx: 4600,
  }),
  Object.freeze({
    id: 'builtin-sample-astronauta',
    name: 'Exemplo — Astronauta 3×3 (9 folhas)',
    relativePath: 'samples/modelo-astronauta.webp',
    widthPx: 3450,
    heightPx: 4600,
  }),
  Object.freeze({
    id: 'builtin-sample-robo',
    name: 'Exemplo — Robô 3×3 (9 folhas)',
    relativePath: 'samples/modelo-robo.webp',
    widthPx: 3450,
    heightPx: 4600,
  }),
]);

export const DEFAULT_SAMPLE_ASSET: SampleAssetDefinition = SAMPLE_ASSETS[0];
export const SAMPLE_SILHOUETTE: ScaleSilhouette = 'none';

/**
 * Sorteia uma das imagens modelo disponíveis (apenas a escolhida é baixada pelo navegador,
 * sem pesar no carregamento inicial). Permite excluir um `excludeId` para variar ao trocar.
 */
export function pickSampleAsset(
  randomFn: () => number = Math.random,
  excludeId?: string | null,
): SampleAssetDefinition {
  const pool =
    excludeId && SAMPLE_ASSETS.length > 1
      ? SAMPLE_ASSETS.filter((item) => item.id !== excludeId)
      : SAMPLE_ASSETS;
  const raw = randomFn();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  const idx = Math.floor(clamped * pool.length);
  return pool[idx] ?? DEFAULT_SAMPLE_ASSET;
}

/**
 * Resolve o caminho do asset estático de exemplo respeitando `import.meta.env.BASE_URL`
 * (funciona tanto em `./` local quanto em `/<repo>/` no GitHub Pages).
 */
export function resolveSampleAssetUrl(
  baseUrl?: string,
  relativePath: string = DEFAULT_SAMPLE_ASSET.relativePath,
): string {
  const raw = (baseUrl ?? './').trim();
  if (!raw || raw === './') {
    return `./${relativePath}`;
  }
  const normalized = raw.endsWith('/') ? raw : `${raw}/`;
  return `${normalized}${relativePath}`;
}

/**
 * Preset inicial de demonstração para a imagem modelo:
 * grade 3×3 (9 folhas A4 retrato), sem numeração sobre a arte e sem referência inicial.
 * Não altera o `SAFE_DEFAULT_CONTRACT` canônico (`grid 2×2`) usado em schema/resets.
 */
export function createSampleDemoContract(): ContractV1 {
  const demo = mergeContractPatch(createSafeDefaultContract(), {
    paper: 'A4',
    orientation: 'portrait',
    sizing: {
      mode: 'grid',
      grid_cols: 3,
      grid_rows: 3,
    },
    fit_mode: 'contain',
    overlap_mm: 10,
    marks: {
      crop_marks: true,
      guide_lines: true,
      page_numbers: false,
    },
    skip_blank_pages: true,
  });
  return ContractV1Schema.parse(demo);
}

/**
 * Evita gravar `"Última usada"` em localStorage quando a ação envolve apenas o exemplo.
 */
export function shouldRecordLastUsed(items: ReadonlyArray<{ isSample?: boolean }>): boolean {
  return items.some((item) => !item.isSample);
}

/**
 * Nunca chama `URL.revokeObjectURL` para o asset estático da imagem modelo.
 */
export function shouldRevokeObjectUrl(item: { isSample?: boolean; url: string }): boolean {
  return !item.isSample && item.url.startsWith('blob:');
}

export interface BatchTransitionInput<T extends { id: string; isSample?: boolean }> {
  items: T[];
  selectedId: string | null;
  batchContract: ContractV1;
  silhouette: ScaleSilhouette;
  userEditedContract: boolean;
}

export interface BatchTransitionResult<T extends { id: string; isSample?: boolean }> {
  items: T[];
  selectedId: string | null;
  batchContract: ContractV1;
  silhouette: ScaleSilhouette;
  discardedSample: boolean;
}

/**
 * Ao alternar para o Modo Lote: descarta a imagem modelo para iniciar fila limpa.
 * Se o usuário ainda não editou controles manualmente, restaura `SAFE_DEFAULT_CONTRACT`
 * (`grid 2×2`) e `silhouette = 'none'`.
 */
export function transitionSampleToBatchState<T extends { id: string; isSample?: boolean }>(
  input: BatchTransitionInput<T>,
): BatchTransitionResult<T> {
  const remaining = input.items.filter((item) => !item.isSample);
  const discardedSample = remaining.length !== input.items.length;

  const nextSelectedId = remaining.some((i) => i.id === input.selectedId)
    ? input.selectedId
    : (remaining[0]?.id ?? null);

  if (discardedSample && !input.userEditedContract) {
    return {
      items: remaining,
      selectedId: nextSelectedId,
      batchContract: createSafeDefaultContract(),
      silhouette: 'none',
      discardedSample: true,
    };
  }

  return {
    items: remaining,
    selectedId: nextSelectedId,
    batchContract: input.batchContract,
    silhouette: input.silhouette,
    discardedSample,
  };
}
