import './styles.css';
import { decodePortablePresets } from '../contract/portability';
import { PresetStore } from '../contract/presets';
import {
  createSafeDefaultContract,
  mergeContractPatch,
  type ContractPatch,
  type ContractV1,
} from '../contract/schema';
import {
  applyImageAdjustments,
  createDefaultEphemeralImageState,
  detectTrimBounds,
  isBlankPage,
  validateImageFile,
} from '../engine/image-processor';
import {
  exportBatchToPdf,
  triggerStaggeredDownloads,
  type BatchExportMode,
  type ExportedPdfArtifact,
  type RenderedSlice,
} from '../engine/pdf-exporter';
import { computeSlicePlan, type SliceTile } from '../engine/slicer';
import { ENABLE_NLU_ASSISTANT } from '../nlu/provider';
import { isBatchItemCustomized, renderBatchBar, type BatchImageEntry } from './batch-view';
import { openWebManualModal } from './manual-modal';
import { openPresetsModal } from './presets-modal';
import {
  SCALE_SILHOUETTES,
  renderPreview,
  type ScaleSilhouette,
} from './preview';
import {
  SAMPLE_SILHOUETTE,
  createSampleDemoContract,
  pickSampleAsset,
  resolveSampleAssetUrl,
  shouldRecordLastUsed,
  shouldRevokeObjectUrl,
  transitionSampleToBatchState,
} from './sample-asset';
import {
  buildPostPdfSuccessCard,
  formatPhysicalDimensionsPtBr,
  openShareCardModal,
  type BatchExportSummary,
} from './share-card';
import { renderControlsSidebar, type BatchEditScope } from './simple-view';

interface AppState {
  mode: 'simple' | 'batch';
  batchEditScope: BatchEditScope;
  extrasOpen: boolean;
  cropMode: boolean;
  userEditedContract: boolean;
  batchContract: ContractV1;
  items: BatchImageEntry[];
  selectedId: string | null;
  silhouette: ScaleSilhouette;
  exportMode: BatchExportMode;
  isExporting: boolean;
  progressText: string | null;
  progressPct: number;
  warnings: string[];
  fallbackArtifacts: ExportedPdfArtifact[];
  lastExportSummary: BatchExportSummary | null;
}

const store = new PresetStore();
const state: AppState = {
  mode: 'simple',
  batchEditScope: 'selected',
  extrasOpen: false,
  cropMode: false,
  userEditedContract: false,
  batchContract: store.getSafeOpeningContract(), // Abertura segura canônica: grid 2x2 A4 retrato
  items: [],
  selectedId: null,
  silhouette: 'none',
  exportMode: 'single_merged',
  isExporting: false,
  progressText: null,
  progressPct: 0,
  warnings: [],
  fallbackArtifacts: [],
  lastExportSummary: null,
};

function revokeItemUrlSafely(item: BatchImageEntry): void {
  if (shouldRevokeObjectUrl(item)) {
    URL.revokeObjectURL(item.url);
  }
}

let mediaLoadSeq = 0;
let analysisSeq = 0;
let shareCardOpening = false;

function clearPostPdfState(): void {
  state.fallbackArtifacts = [];
  state.lastExportSummary = null;
}

function scheduleImageAnalysis(item: BatchImageEntry | null): void {
  if (!item) return;
  const seq = ++analysisSeq;
  void refreshImageAnalysis(item).then(() => {
    if (seq !== analysisSeq) return;
    renderApp();
  });
}

function getEffectiveSourceRect(
  item: BatchImageEntry,
  contract: ContractV1,
): { x: number; y: number; width: number; height: number } {
  if (item.ephemeral.crop) {
    return item.ephemeral.crop;
  }
  if (contract.auto_trim && item.trimmedBounds) {
    return item.trimmedBounds;
  }
  return { x: 0, y: 0, width: item.widthPx, height: item.heightPx };
}

function getEffectiveDims(
  item: BatchImageEntry,
  contract: ContractV1,
): { widthPx: number; heightPx: number } {
  const rect = getEffectiveSourceRect(item, contract);
  return {
    widthPx: Math.max(1, rect.width),
    heightPx: Math.max(1, rect.height),
  };
}

function getSelectedItem(): BatchImageEntry | null {
  if (!state.selectedId) return state.items[0] ?? null;
  return state.items.find((i) => i.id === state.selectedId) ?? state.items[0] ?? null;
}

function getEffectiveContract(item: BatchImageEntry | null): ContractV1 {
  if (state.mode === 'batch' && item?.overrideContract) {
    return item.overrideContract;
  }
  return state.batchContract;
}

function downloadArtifact(artifact: ExportedPdfArtifact): void {
  const blob = new Blob([new Uint8Array(artifact.bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = artifact.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem.'));
    img.src = url;
  });
}

async function computeTrimmedBoundsOnce(
  img: HTMLImageElement,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const temp = document.createElement('canvas');
  temp.width = img.naturalWidth;
  temp.height = img.naturalHeight;
  const tctx = temp.getContext('2d');
  let bounds = { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
  if (tctx) {
    tctx.drawImage(img, 0, 0);
    const data = tctx.getImageData(0, 0, temp.width, temp.height);
    const trimmed = detectTrimBounds(data.data, temp.width, temp.height);
    bounds = { x: trimmed.x, y: trimmed.y, width: trimmed.width, height: trimmed.height };
  }
  temp.width = 0;
  temp.height = 0;
  return bounds;
}

/** Calcula trim (se ativo) e folhas em branco (amostragem leve) uma única vez para preview (C5). */
async function refreshImageAnalysis(item: BatchImageEntry): Promise<void> {
  const contract = getEffectiveContract(item);
  try {
    const img = await loadImageElement(item.url);
    if (contract.auto_trim && !item.trimmedBounds) {
      item.trimmedBounds = await computeTrimmedBoundsOnce(img);
    }
    const eff = getEffectiveDims(item, contract);
    const srcRect = getEffectiveSourceRect(item, contract);
    const plan = computeSlicePlan(eff.widthPx, eff.heightPx, contract);
    const blanks = new Set<string>();

    const probe = document.createElement('canvas');
    const pctx = probe.getContext('2d');
    for (const tile of plan.tiles) {
      if (!tile.sourceRectPx || !tile.destRectMm) {
        blanks.add(tile.coordinate);
        continue;
      }
      if (!pctx) continue;
      // Amostragem leve (máx 64px por lado) para resposta instantânea no preview
      const pw = Math.max(8, Math.min(64, Math.round(tile.sourceRectPx.widthPx)));
      const ph = Math.max(8, Math.min(64, Math.round(tile.sourceRectPx.heightPx)));
      probe.width = pw;
      probe.height = ph;
      pctx.fillStyle = '#ffffff';
      pctx.fillRect(0, 0, pw, ph);
      const sx = srcRect.x + (tile.sourceRectPx.xPx / eff.widthPx) * srcRect.width;
      const sy = srcRect.y + (tile.sourceRectPx.yPx / eff.heightPx) * srcRect.height;
      const sw = Math.max(1, (tile.sourceRectPx.widthPx / eff.widthPx) * srcRect.width);
      const sh = Math.max(1, (tile.sourceRectPx.heightPx / eff.heightPx) * srcRect.height);
      pctx.drawImage(img, sx, sy, sw, sh, 0, 0, pw, ph);
      const pixels = pctx.getImageData(0, 0, pw, ph).data;
      if (isBlankPage(pixels, pw, ph)) {
        blanks.add(tile.coordinate);
      }
    }
    probe.width = 0;
    probe.height = 0;
    item.blankCoords = blanks;
  } catch {
    // Análise de preview é auxiliar; não bloqueia a UI
  }
}

function renderTileWithLoadedImage(
  img: HTMLImageElement,
  srcRect: { x: number; y: number; width: number; height: number },
  eff: { widthPx: number; heightPx: number },
  tile: SliceTile,
  contract: ContractV1,
): RenderedSlice {
  if (!tile.sourceRectPx || !tile.destRectMm) {
    return { dataUrl: '', format: 'PNG', estimatedBytes: 0, isBlank: true };
  }

  const sx = srcRect.x + (tile.sourceRectPx.xPx / eff.widthPx) * srcRect.width;
  const sy = srcRect.y + (tile.sourceRectPx.yPx / eff.heightPx) * srcRect.height;
  const sw = Math.max(1, (tile.sourceRectPx.widthPx / eff.widthPx) * srcRect.width);
  const sh = Math.max(1, (tile.sourceRectPx.heightPx / eff.heightPx) * srcRect.height);

  // Sem limitar artificialmente o DPI (preserva nitidez original da fonte)
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw));
  canvas.height = Math.max(1, Math.round(sh));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', format: 'PNG', estimatedBytes: 0, isBlank: false };
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hasAdjust =
    contract.image_adjust.grayscale ||
    contract.image_adjust.brightness !== 0 ||
    contract.image_adjust.contrast !== 0 ||
    contract.image_adjust.sharpness > 0;

  let pixels: Uint8ClampedArray = imgData.data;
  if (hasAdjust) {
    const adjusted = applyImageAdjustments(pixels, canvas.width, canvas.height, contract.image_adjust);
    pixels = adjusted;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(adjusted.buffer as ArrayBuffer), canvas.width, canvas.height), 0, 0);
  }

  const isBlank = isBlankPage(pixels, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  const estimatedBytes = Math.round((dataUrl.length * 3) / 4);

  // Libera Canvas intermediário imediatamente
  canvas.width = 0;
  canvas.height = 0;

  return {
    dataUrl,
    format: 'JPEG',
    estimatedBytes,
    isBlank,
  };
}

async function loadSampleImage(
  applyDemoPreset = true,
  opts: { preserveWarnings?: boolean } = {},
): Promise<void> {
  if (state.isExporting) return;
  const seq = ++mediaLoadSeq;
  const currentSampleId = getSelectedItem()?.isSample ? getSelectedItem()?.id : null;
  const chosen = pickSampleAsset(Math.random, currentSampleId);
  const sampleUrl = resolveSampleAssetUrl(import.meta.env.BASE_URL, chosen.relativePath);
  let widthPx = chosen.widthPx;
  let heightPx = chosen.heightPx;
  try {
    const img = await loadImageElement(sampleUrl);
    widthPx = img.naturalWidth || widthPx;
    heightPx = img.naturalHeight || heightPx;
  } catch {
    // Se o asset não puder ser decodificado (ex.: ambiente restrito), mantém tela limpa sem travar
    return;
  }

  // Aborta se o usuário já trocou de modo, subiu foto ou iniciou exportação durante o carregamento
  if (seq !== mediaLoadSeq || state.isExporting) return;

  for (const old of state.items) {
    revokeItemUrlSafely(old);
  }

  const sampleEntry: BatchImageEntry = {
    id: chosen.id,
    name: chosen.name,
    url: sampleUrl,
    widthPx,
    heightPx,
    isSample: true,
    overrideContract: null,
    ephemeral: createDefaultEphemeralImageState(),
    blankCoords: new Set<string>(),
  };

  state.mode = 'simple';
  state.cropMode = false;
  if (!opts.preserveWarnings) {
    state.warnings = [];
  }
  clearPostPdfState();
  state.progressText = null;
  state.items = [sampleEntry];
  state.selectedId = sampleEntry.id;

  if (applyDemoPreset) {
    state.batchContract = createSampleDemoContract();
    state.silhouette = SAMPLE_SILHOUETTE;
    state.userEditedContract = false;
  }

  await refreshImageAnalysis(sampleEntry);
  if (seq !== mediaLoadSeq) return;
  renderApp();
}

async function handleFilesSelected(files: FileList): Promise<void> {
  if (state.isExporting) return;
  const seq = ++mediaLoadSeq;
  const modeAtStart = state.mode;
  const localWarnings: string[] = [];
  const decoded: BatchImageEntry[] = [];

  for (const file of Array.from(files)) {
    try {
      validateImageFile(file);
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(url);
        decoded.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          url,
          widthPx: img.naturalWidth,
          heightPx: img.naturalHeight,
          overrideContract: null,
          ephemeral: createDefaultEphemeralImageState(),
          blankCoords: new Set<string>(),
        });
      } catch (err) {
        URL.revokeObjectURL(url);
        localWarnings.push(
          `Não foi possível ler "${file.name}": ${err instanceof Error ? err.message : 'arquivo inválido'}.`,
        );
      }
    } catch (err) {
      localWarnings.push(err instanceof Error ? err.message : `Arquivo inválido: "${file.name}".`);
    }
    if (modeAtStart === 'simple' && decoded.length >= 1) break;
  }

  // Se outra operação mais recente ganhou ou exportação começou, libera URLs criadas e aborta
  if (seq !== mediaLoadSeq || state.isExporting) {
    for (const d of decoded) {
      revokeItemUrlSafely(d);
    }
    return;
  }

  state.warnings = localWarnings;
  if (decoded.length === 0) {
    // Mantém imagem válida anterior intacta quando todos os arquivos enviados eram inválidos
    renderApp();
    return;
  }

  clearPostPdfState();
  state.progressText = null;
  state.cropMode = false;

  if (state.mode === 'simple') {
    for (const old of state.items) {
      revokeItemUrlSafely(old);
    }
    state.items = [decoded[0]];
    state.selectedId = decoded[0].id;
    for (let i = 1; i < decoded.length; i++) {
      revokeItemUrlSafely(decoded[i]);
    }
  } else {
    const existing = state.items.filter((item) => !item.isSample);
    state.items = [...existing, ...decoded];
    if (!state.items.some((i) => i.id === state.selectedId)) {
      state.selectedId = state.items[0]?.id ?? null;
    }
  }

  const active = getSelectedItem();
  if (active) {
    await refreshImageAnalysis(active);
    if (seq !== mediaLoadSeq) return;
  }
  renderApp();
}

async function runExport(itemsToExport: BatchImageEntry[], mode: BatchExportMode): Promise<void> {
  if (itemsToExport.length === 0 || state.isExporting) return;
  state.isExporting = true;
  state.warnings = [];
  clearPostPdfState();
  state.progressText = 'Preparando exportação...';
  state.progressPct = 5;
  renderApp();

  try {
    // Prepara metadados sem manter todas as imagens decodificadas simultaneamente em RAM
    const preparedItems = [];
    for (const item of itemsToExport) {
      const contract = getEffectiveContract(item);
      if (contract.auto_trim && !item.ephemeral.crop && !item.trimmedBounds) {
        const trimImg = await loadImageElement(item.url);
        item.trimmedBounds = await computeTrimmedBoundsOnce(trimImg);
      }
      const srcRect = getEffectiveSourceRect(item, contract);
      const eff = getEffectiveDims(item, contract);
      let cachedImg: HTMLImageElement | null = null;
      preparedItems.push({
        id: item.id,
        name: item.name,
        widthPx: eff.widthPx,
        heightPx: eff.heightPx,
        contract,
        ephemeral: item.ephemeral,
        renderTile: async (tile: SliceTile) => {
          if (!cachedImg) {
            cachedImg = await loadImageElement(item.url);
          }
          return renderTileWithLoadedImage(cachedImg, srcRect, eff, tile, contract);
        },
        releaseResources: () => {
          cachedImg = null;
        },
      });
    }

    const result = await exportBatchToPdf(preparedItems, {
      mode,
      onProgress: (p) => {
        state.progressText = `Processando (${p.currentImage}/${p.totalImages}): ${p.imageName}`;
        state.progressPct = Math.round((p.currentImage / p.totalImages) * 90);
        renderApp();
      },
    });

    state.warnings = result.warnings;
    state.fallbackArtifacts = result.artifacts;
    state.lastExportSummary = {
      imageCount: itemsToExport.length,
      totalPages: result.totalPages,
      pdfCount: result.artifacts.length,
    };
    state.progressText = null;
    state.progressPct = 100;

    if (shouldRecordLastUsed(itemsToExport)) {
      store.recordLastUsed(state.batchContract);
    }
    await triggerStaggeredDownloads(result.artifacts, downloadArtifact, 300);
  } catch (err) {
    state.warnings = [err instanceof Error ? err.message : 'Erro ao gerar PDF.'];
    state.progressText = null;
    clearPostPdfState();
  } finally {
    state.isExporting = false;
    renderApp();
  }
}

async function openCurrentShareCard(): Promise<void> {
  if (shareCardOpening || state.isExporting) return;
  const selected = getSelectedItem();
  if (!selected) return;
  shareCardOpening = true;
  const targetId = selected.id;
  const targetMode = state.mode;
  const contract = getEffectiveContract(selected);
  try {
    const img = await loadImageElement(selected.url);
    if (getSelectedItem()?.id !== targetId || state.mode !== targetMode || state.isExporting) {
      return;
    }
    if (contract.auto_trim && !selected.ephemeral.crop && !selected.trimmedBounds) {
      selected.trimmedBounds = await computeTrimmedBoundsOnce(img);
    }
    const sourceRect = getEffectiveSourceRect(selected, contract);
    const eff = getEffectiveDims(selected, contract);
    const plan = computeSlicePlan(eff.widthPx, eff.heightPx, contract, {
      batchIndex:
        state.mode === 'batch' && state.items.length > 1
          ? state.items.findIndex((i) => i.id === selected.id) + 1
          : null,
    });
    openShareCardModal({
      image: img,
      sourceRect,
      plan,
      contract,
      ephemeral: selected.ephemeral,
      blankCoords: selected.blankCoords,
      currentSilhouette: state.silhouette,
      batchSummary: state.mode === 'batch' ? state.lastExportSummary : null,
    });
  } catch {
    state.warnings.push('Não foi possível montar o resumo para compartilhar desta imagem.');
    renderApp();
  } finally {
    shareCardOpening = false;
  }
}

function renderApp(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = '';

  // Header
  const topbar = document.createElement('header');
  topbar.className = 'topbar';

  const brand = document.createElement('div');
  brand.className = 'brand';
  brand.innerHTML =
    '<h1>Fatiador Web do Alex</h1><div class="privacy-group"><span class="privacy-badge">🔒 100% no seu navegador</span><span class="privacy-note">Suas imagens não são enviadas nem salvas na nuvem.</span></div>';

  const actions = document.createElement('div');
  actions.className = 'topbar-actions';

  const simpleBtn = document.createElement('button');
  simpleBtn.className = `btn btn-sm${state.mode === 'simple' ? ' btn-active' : ''}`;
  simpleBtn.textContent = 'Modo Simples';
  simpleBtn.onclick = () => {
    if (state.isExporting) return;
    mediaLoadSeq++;
    state.mode = 'simple';
    state.cropMode = false;
    clearPostPdfState();
    renderApp();
  };

  const batchBtn = document.createElement('button');
  batchBtn.className = `btn btn-sm${state.mode === 'batch' ? ' btn-active' : ''}`;
  batchBtn.textContent = 'Modo Lote / Avançado';
  batchBtn.onclick = () => {
    if (state.isExporting) return;
    mediaLoadSeq++;
    const next = transitionSampleToBatchState({
      items: state.items,
      selectedId: state.selectedId,
      batchContract: state.batchContract,
      silhouette: state.silhouette,
      userEditedContract: state.userEditedContract,
    });
    state.mode = 'batch';
    state.cropMode = false;
    clearPostPdfState();
    state.items = next.items;
    state.selectedId = next.selectedId;
    state.batchContract = next.batchContract;
    state.silhouette = next.silhouette;
    renderApp();
  };

  const manualBtn = document.createElement('button');
  manualBtn.className = 'btn btn-sm';
  manualBtn.textContent = '📖 Manual';
  manualBtn.title = 'Abrir guia rápido e manual completo do Fatiador Web do Alex';
  manualBtn.onclick = () => openWebManualModal();

  actions.append(simpleBtn, batchBtn, manualBtn);
  topbar.append(brand, actions);
  root.appendChild(topbar);

  // Feature flag garantida: ENABLE_NLU_ASSISTANT === false na Fase 1 (barra oculta)
  if (ENABLE_NLU_ASSISTANT) {
    // Reservado para Fase 3 (SLM local opt-in)
  }

  const workspace = document.createElement('main');
  workspace.className = 'workspace';

  const selected = getSelectedItem();
  const activeContract = getEffectiveContract(selected);
  const effSelected = selected ? getEffectiveDims(selected, activeContract) : null;
  const plan =
    selected && effSelected
      ? computeSlicePlan(effSelected.widthPx, effSelected.heightPx, activeContract, {
          batchIndex:
            state.mode === 'batch' && state.items.length > 1
              ? state.items.findIndex((i) => i.id === selected.id) + 1
              : null,
        })
      : null;

  const sidebar = document.createElement('aside');
  sidebar.className = 'panel sidebar';
  const presetState = store.getState();

  renderControlsSidebar(
    sidebar,
    activeContract,
    presetState.presets,
    presetState.lastUsed,
    selected !== null,
    selected?.isSample === true,
    state.mode === 'batch',
    state.isExporting,
    state.extrasOpen,
    state.batchEditScope,
    {
      onExtrasToggle: (open) => {
        state.extrasOpen = open;
      },
      onBatchEditScopeChange: (scope) => {
        state.batchEditScope = scope;
        renderApp();
      },
      onPatch: (patch: ContractPatch) => {
        state.userEditedContract = true;
        clearPostPdfState();
        if (state.mode === 'batch' && selected && state.batchEditScope === 'selected') {
          selected.overrideContract = mergeContractPatch(
            selected.overrideContract ?? state.batchContract,
            patch,
          );
        } else {
          state.batchContract = mergeContractPatch(state.batchContract, patch);
        }
        scheduleImageAnalysis(selected);
        renderApp();
      },
      onApplyPreset: (c) => {
        state.userEditedContract = true;
        clearPostPdfState();
        state.batchContract = mergeContractPatch(createSafeDefaultContract(), {
          paper: c.paper,
          orientation: c.orientation,
          sizing: c.sizing,
          fit_mode: c.fit_mode,
          auto_trim: c.auto_trim,
          overlap_mm: c.overlap_mm,
          marks: c.marks,
          image_adjust: c.image_adjust,
          skip_blank_pages: c.skip_blank_pages,
        });
        if (selected) {
          selected.overrideContract = null;
        }
        scheduleImageAnalysis(selected);
        renderApp();
      },
      onOpenPresetsModal: () =>
        openPresetsModal({
          store,
          activeContract: state.batchContract,
          onApplyContract: (c) => {
            state.userEditedContract = true;
            clearPostPdfState();
            state.batchContract = c;
            scheduleImageAnalysis(getSelectedItem());
            renderApp();
          },
          onStoreChanged: renderApp,
          onClose: renderApp,
        }),
      onFileSelected: (files) => {
        void handleFilesSelected(files);
      },
      onExportSingle: () => {
        if (selected) void runExport([selected], 'single_merged');
      },
      onLoadSample: () => {
        void loadSampleImage(true);
      },
    },
  );
  workspace.appendChild(sidebar);

  // Palco principal (Preview + Batch Bar)
  const stage = document.createElement('section');
  stage.className = 'main-stage';

  if (state.mode === 'batch') {
    const batchWrap = document.createElement('div');
    renderBatchBar({
      container: batchWrap,
      items: state.items,
      selectedId: selected?.id ?? null,
      exportMode: state.exportMode,
      isExporting: state.isExporting,
      progressText: state.progressText,
      progressPct: state.progressPct,
      warnings: state.warnings,
      fallbackArtifacts: state.fallbackArtifacts,
      lastExportSummary: state.lastExportSummary,
      onOpenShareCard: () => {
        void openCurrentShareCard();
      },
      onSelect: (id) => {
        state.selectedId = id;
        scheduleImageAnalysis(getSelectedItem());
        renderApp();
      },
      onReorder: (fromIndex, toIndex) => {
        const [moved] = state.items.splice(fromIndex, 1);
        if (moved) {
          state.items.splice(toIndex, 0, moved);
          clearPostPdfState();
          renderApp();
        }
      },
      onResetOverride: (id) => {
        const target = state.items.find((i) => i.id === id);
        if (target) {
          target.overrideContract = null;
          target.ephemeral = createDefaultEphemeralImageState();
          clearPostPdfState();
          scheduleImageAnalysis(target);
        }
        renderApp();
      },
      onRemove: (id) => {
        const idx = state.items.findIndex((i) => i.id === id);
        if (idx >= 0) {
          revokeItemUrlSafely(state.items[idx]);
          state.items.splice(idx, 1);
          state.fallbackArtifacts = [];
          state.lastExportSummary = null;
          if (state.selectedId === id) state.selectedId = state.items[0]?.id ?? null;
        }
        renderApp();
      },
      onExportModeChange: (m) => {
        state.exportMode = m;
        renderApp();
      },
      onExportBatch: () => {
        void runExport(state.items, state.exportMode);
      },
      onDownloadArtifact: downloadArtifact,
    });
    stage.appendChild(batchWrap);
  } else {
    if (state.isExporting && state.progressText) {
      const pWrap = document.createElement('div');
      pWrap.className = 'panel';
      pWrap.style.display = 'flex';
      pWrap.style.flexDirection = 'column';
      pWrap.style.gap = '6px';
      const pText = document.createElement('div');
      pText.style.fontSize = '11px';
      pText.style.color = '#cbd5e1';
      pText.textContent = state.progressText;
      const bar = document.createElement('div');
      bar.className = 'progress-bar';
      const fill = document.createElement('div');
      fill.className = 'progress-fill';
      fill.style.width = `${Math.min(100, Math.max(0, state.progressPct))}%`;
      bar.appendChild(fill);
      pWrap.append(pText, bar);
      stage.appendChild(pWrap);
    }
    for (const w of state.warnings) {
      const wn = document.createElement('div');
      wn.className = 'notice notice-warn';
      wn.textContent = w;
      stage.appendChild(wn);
    }
    if (!state.isExporting && state.fallbackArtifacts.length > 0 && state.lastExportSummary) {
      const effDimText = plan
        ? formatPhysicalDimensionsPtBr(
            Math.min(plan.placedWidthMm, plan.gridWidthMm),
            Math.min(plan.placedHeightMm, plan.gridHeightMm),
          )
        : null;
      const successCard = buildPostPdfSuccessCard({
        isBatchMode: false,
        imageCount: state.lastExportSummary.imageCount,
        totalPages: state.lastExportSummary.totalPages,
        artifacts: state.fallbackArtifacts,
        dimensionsText: effDimText,
        onOpenShareCard: () => {
          void openCurrentShareCard();
        },
        onDownloadArtifact: downloadArtifact,
      });
      stage.appendChild(successCard);
    }
  }

  const previewCard = document.createElement('div');
  previewCard.className = 'panel';
  previewCard.style.display = 'flex';
  previewCard.style.flexDirection = 'column';
  previewCard.style.gap = '8px';

  const toolbar = document.createElement('div');
  toolbar.className = 'stage-toolbar';

  const infoLeft = document.createElement('div');
  infoLeft.style.display = 'flex';
  infoLeft.style.alignItems = 'center';
  infoLeft.style.gap = '8px';
  infoLeft.style.flexWrap = 'wrap';

  if (plan) {
    if (selected?.isSample) {
      const sampleBadge = document.createElement('span');
      sampleBadge.className = 'badge-sample';
      sampleBadge.textContent = 'Exemplo interativo';
      infoLeft.appendChild(sampleBadge);
    }
    const dim = document.createElement('span');
    const printedW = Math.min(plan.placedWidthMm, plan.gridWidthMm);
    const printedH = Math.min(plan.placedHeightMm, plan.gridHeightMm);
    dim.textContent = `${plan.cols}×${plan.rows} (${plan.totalTiles} folhas) • ${formatPhysicalDimensionsPtBr(printedW, printedH)}`;
    const dpiBadge = document.createElement('span');
    dpiBadge.className = `dpi-badge dpi-${plan.dpi.band}`;
    dpiBadge.textContent = `Resolução: ${plan.dpi.label} (${plan.dpi.effectiveDpi} DPI)`;
    infoLeft.append(dim, dpiBadge);

    if (state.mode === 'batch' && selected && isBatchItemCustomized(selected)) {
      const customBadge = document.createElement('span');
      customBadge.className = 'badge-custom';
      customBadge.textContent = 'Personalizada';
      const resetBtn = document.createElement('button');
      resetBtn.className = 'btn btn-sm';
      resetBtn.textContent = 'Voltar ao padrão';
      resetBtn.onclick = () => {
        selected.overrideContract = null;
        selected.ephemeral = createDefaultEphemeralImageState();
        state.cropMode = false;
        clearPostPdfState();
        scheduleImageAnalysis(selected);
        renderApp();
      };
      infoLeft.append(customBadge, resetBtn);
    }
  } else {
    infoLeft.innerHTML = '<span style="color:#94a3b8">Envie uma imagem para fatiar em folhas A4 ou A3</span>';
  }

  const toolsRight = document.createElement('div');
  toolsRight.style.display = 'flex';
  toolsRight.style.alignItems = 'center';
  toolsRight.style.gap = '6px';

  const silSel = document.createElement('select');
  silSel.style.width = 'auto';
  for (const [k, v] of Object.entries(SCALE_SILHOUETTES)) {
    const opt = document.createElement('option');
    opt.value = k;
    opt.textContent = v.label;
    silSel.appendChild(opt);
  }
  silSel.value = state.silhouette;
  silSel.onchange = () => {
    state.silhouette = silSel.value as ScaleSilhouette;
    renderApp();
  };

  const zoomOut = document.createElement('button');
  zoomOut.className = 'btn btn-sm';
  zoomOut.textContent = '−';
  zoomOut.onclick = () => {
    if (selected) {
      selected.ephemeral.zoom = Math.max(0.5, selected.ephemeral.zoom - 0.15);
      renderApp();
    }
  };
  const zoomIn = document.createElement('button');
  zoomIn.className = 'btn btn-sm';
  zoomIn.textContent = '+';
  zoomIn.onclick = () => {
    if (selected) {
      selected.ephemeral.zoom = Math.min(2.0, selected.ephemeral.zoom + 0.15);
      renderApp();
    }
  };

  const shareCardBtn = document.createElement('button');
  shareCardBtn.className = 'btn btn-sm';
  shareCardBtn.type = 'button';
  shareCardBtn.textContent = '📤 Compartilhar resumo';
  shareCardBtn.title = 'Gerar imagem de resumo para WhatsApp (4:5) ou Instagram Stories (9:16)';
  shareCardBtn.disabled = !selected;
  shareCardBtn.onclick = () => {
    void openCurrentShareCard();
  };
  toolsRight.appendChild(shareCardBtn);

  const cropBtn = document.createElement('button');
  cropBtn.className = `btn btn-sm${state.cropMode ? ' btn-active' : ''}`;
  cropBtn.textContent = state.cropMode ? 'Concluir corte' : 'Cortar / Redimensionar';
  cropBtn.disabled = !selected;
  cropBtn.onclick = () => {
    state.cropMode = !state.cropMode;
    renderApp();
  };
  toolsRight.appendChild(cropBtn);

  if (selected?.ephemeral.crop) {
    const resetCropBtn = document.createElement('button');
    resetCropBtn.className = 'btn btn-sm';
    resetCropBtn.textContent = 'Resetar corte';
    resetCropBtn.onclick = () => {
      selected.ephemeral.crop = null;
      clearPostPdfState();
      scheduleImageAnalysis(selected);
      renderApp();
    };
    toolsRight.appendChild(resetCropBtn);
  }

  toolsRight.append(silSel, zoomOut, zoomIn);
  toolbar.append(infoLeft, toolsRight);
  previewCard.appendChild(toolbar);

  const previewArea = document.createElement('div');
  previewArea.className = 'preview-area';
  renderPreview({
    container: previewArea,
    imageUrl: selected?.url ?? null,
    imageName: selected?.name ?? null,
    naturalWidthPx: selected?.widthPx ?? 0,
    naturalHeightPx: selected?.heightPx ?? 0,
    plan,
    contract: activeContract,
    ephemeral: selected?.ephemeral ?? createDefaultEphemeralImageState(),
    blankCoords: selected?.blankCoords ?? new Set(),
    silhouette: state.silhouette,
    cropMode: state.cropMode,
    isBatchMode: state.mode === 'batch',
    isExporting: state.isExporting,
    onCropChange: (crop) => {
      if (selected) {
        selected.ephemeral.crop = crop;
        clearPostPdfState();
        scheduleImageAnalysis(selected);
        renderApp();
      }
    },
    onToggleRestoreCoord: (coord) => {
      if (!selected) return;
      if (selected.ephemeral.restoredCoords.has(coord)) {
        selected.ephemeral.restoredCoords.delete(coord);
      } else {
        selected.ephemeral.restoredCoords.add(coord);
      }
      renderApp();
    },
    onZoomChange: (z) => {
      if (selected) {
        selected.ephemeral.zoom = z;
        renderApp();
      }
    },
    onFilesDropped: (files) => {
      void handleFilesSelected(files);
    },
  });
  previewCard.appendChild(previewArea);
  stage.appendChild(previewCard);
  workspace.appendChild(stage);
  root.appendChild(workspace);
}

// Impede abertura acidental de arquivo pelo navegador se solto fora do preview
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
    e.preventDefault();
  }
});
window.addEventListener('drop', (e) => {
  if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
    e.preventDefault();
  }
});

// Detecta importação via URL hash #p=... ao abrir o site; caso contrário carrega exemplo interativo
function checkInitialHashImport(): boolean {
  if (!window.location.hash.includes('#p=')) return false;
  try {
    const bundle = decodePortablePresets(window.location.hash);
    openPresetsModal({
      store,
      activeContract: state.batchContract,
      incomingBundle: bundle,
      onApplyContract: (c) => {
        state.userEditedContract = true;
        clearPostPdfState();
        state.batchContract = c;
        scheduleImageAnalysis(getSelectedItem());
        renderApp();
      },
      onStoreChanged: renderApp,
      onClose: () => {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        renderApp();
      },
    });
    return true;
  } catch {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    state.warnings.push('Link de presets (#p=...) inválido ou corrompido.');
    renderApp();
    return false;
  }
}

renderApp();
const hasIncomingHash = checkInitialHashImport();
if (!hasIncomingHash) {
  void loadSampleImage(true, { preserveWarnings: true });
}
