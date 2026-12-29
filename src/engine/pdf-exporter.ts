import { jsPDF } from 'jspdf';
import type { ContractV1 } from '../contract/schema';
import type { EphemeralImageState } from './image-processor';
import { computeSlicePlan, type SlicePlan, type SliceTile } from './slicer';

/** Limiar objetivo de divisão automática do PDF único: 80 MB (83.886.080 bytes). */
export const MAX_PDF_BYTES = 80 * 1024 * 1024;
/** Limiar objetivo de páginas por documento no PDF único. */
export const MAX_PDF_PAGES = 40;

export type BatchExportMode = 'single_merged' | 'per_image';

export interface RenderedSlice {
  /** Data URL PNG/JPEG ou bytes brutos preservando alta resolução (sem limitar DPI). */
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  /** Tamanho estimado em bytes da fatia codificada. */
  estimatedBytes: number;
  /** true se a heurística classificou a folha como em branco. */
  isBlank: boolean;
}

export interface ExportImageItem {
  id: string;
  name: string;
  widthPx: number;
  heightPx: number;
  contract: ContractV1;
  ephemeral?: EphemeralImageState;
  /** Renderiza a fatia em resolução total (injetável para testes offline). */
  renderTile: (tile: SliceTile, plan: SlicePlan) => Promise<RenderedSlice> | RenderedSlice;
  /** Liberação explícita de Canvas intermediários e ObjectURL após processar a imagem. */
  releaseResources?: () => void;
}

export interface ExportedPdfArtifact {
  fileName: string;
  partIndex: number;
  totalParts: number;
  pageCount: number;
  estimatedBytes: number;
  bytes: Uint8Array;
  skippedBlankCount: number;
  keptFallbackPage: boolean;
}

export interface ExportProgress {
  currentImage: number;
  totalImages: number;
  imageName: string;
  phase: 'rendering' | 'building_pdf' | 'done';
}

export interface ExportBatchOptions {
  mode: BatchExportMode;
  baseFileName?: string;
  maxBytes?: number;
  maxPages?: number;
  onProgress?: (progress: ExportProgress) => void;
}

export interface ExportBatchResult {
  artifacts: ExportedPdfArtifact[];
  splitApplied: boolean;
  warnings: string[];
  totalPages: number;
  totalSkippedBlanks: number;
}

function sanitizeFileBase(name: string): string {
  const withoutExt = name.replace(/\.[^.]+$/, '');
  const clean = withoutExt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return clean || 'fatiado';
}

function drawTileOverlay(doc: jsPDF, tile: SliceTile, plan: SlicePlan, contract: ContractV1): void {
  const { xMm, yMm, widthMm, heightMm } = tile.usableRectMm;

  if (contract.marks.guide_lines) {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([2, 2], 0);
    doc.rect(xMm, yMm, widthMm, heightMm);
    doc.setLineDashPattern([], 0);
  }

  if (contract.marks.crop_marks) {
    const arm = 2.5;
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.3);
    for (const pt of tile.cropMarks) {
      doc.line(pt.xMm - arm, pt.yMm, pt.xMm + arm, pt.yMm);
      doc.line(pt.xMm, pt.yMm - arm, pt.xMm, pt.yMm + arm);
    }
  }

  if (contract.marks.page_numbers) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(tile.label, plan.sheetWidthMm - plan.printerMarginMm - 1, plan.sheetHeightMm - 1.5, {
      align: 'right',
    });
  }
}

interface PreparedPage {
  plan: SlicePlan;
  tile: SliceTile;
  contract: ContractV1;
  rendered: RenderedSlice;
}

function buildPdfBytes(pages: PreparedPage[]): Uint8Array {
  const first = pages[0];
  const doc = new jsPDF({
    orientation: first.plan.orientation,
    unit: 'mm',
    format: first.plan.paper.toLowerCase() as 'a4' | 'a3',
    compress: true,
  });

  pages.forEach((p, idx) => {
    if (idx > 0) {
      doc.addPage(p.plan.paper.toLowerCase() as 'a4' | 'a3', p.plan.orientation);
    }
    if (p.tile.destRectMm && p.rendered.dataUrl) {
      const { xMm, yMm, widthMm, heightMm } = p.tile.destRectMm;
      doc.addImage(p.rendered.dataUrl, p.rendered.format, xMm, yMm, widthMm, heightMm);
    }
    drawTileOverlay(doc, p.tile, p.plan, p.contract);
  });

  const arrayBuffer = doc.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

/**
 * Exporta 1 ou mais imagens em PDF(s) 100% client-side, em processamento sequencial,
 * sem limitar artificialmente o DPI. Divide automaticamente o PDF único se ultrapassar
 * `80 MB` (`83.886.080 bytes`) ou `40` páginas. Nunca gera PDF com 0 páginas.
 */
export async function exportBatchToPdf(
  items: ExportImageItem[],
  options: ExportBatchOptions,
): Promise<ExportBatchResult> {
  if (items.length === 0) {
    throw new Error('Nenhuma imagem selecionada para exportação.');
  }

  const maxBytes = options.maxBytes ?? MAX_PDF_BYTES;
  const maxPages = options.maxPages ?? MAX_PDF_PAGES;
  const baseFileName = sanitizeFileBase(options.baseFileName ?? (items.length === 1 ? items[0].name : 'fatiador-lote'));
  const warnings: string[] = [];
  const artifacts: ExportedPdfArtifact[] = [];
  let totalSkippedBlanks = 0;

  if (options.mode === 'per_image') {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      options.onProgress?.({
        currentImage: i + 1,
        totalImages: items.length,
        imageName: item.name,
        phase: 'rendering',
      });

      const batchIndex = items.length > 1 ? i + 1 : null;
      const plan = computeSlicePlan(item.widthPx, item.heightPx, item.contract, { batchIndex });
      const { pages, skippedBlanks, keptFallbackPage } = await renderImagePages(item, plan);
      totalSkippedBlanks += skippedBlanks;

      if (keptFallbackPage) {
        warnings.push(
          `"${item.name}": todas as folhas pareciam em branco; mantida a 1ª folha (${pages[0].tile.coordinate}) para evitar PDF vazio.`,
        );
      }

      options.onProgress?.({
        currentImage: i + 1,
        totalImages: items.length,
        imageName: item.name,
        phase: 'building_pdf',
      });

      const bytes = buildPdfBytes(pages);
      const estimatedBytes = pages.reduce((acc, p) => acc + p.rendered.estimatedBytes, 0);
      artifacts.push({
        fileName: `${sanitizeFileBase(item.name)}.pdf`,
        partIndex: 1,
        totalParts: 1,
        pageCount: pages.length,
        estimatedBytes,
        bytes,
        skippedBlankCount: skippedBlanks,
        keptFallbackPage,
      });

      // Liberação explícita de memória após cada imagem (RNF02)
      item.releaseResources?.();
    }

    return {
      artifacts,
      splitApplied: false,
      warnings,
      totalPages: artifacts.reduce((acc, a) => acc + a.pageCount, 0),
      totalSkippedBlanks,
    };
  }

  // Modo single_merged (padrão no lote) com divisão automática acima de maxBytes / maxPages
  const parts: Array<{ pages: PreparedPage[]; estimatedBytes: number; skippedBlanks: number; keptFallback: boolean }> = [];
  let currentPages: PreparedPage[] = [];
  let currentBytes = 0;
  let currentSkipped = 0;
  let currentKeptFallback = false;

  const flushCurrentPart = (): void => {
    if (currentPages.length === 0) return;
    parts.push({
      pages: currentPages,
      estimatedBytes: currentBytes,
      skippedBlanks: currentSkipped,
      keptFallback: currentKeptFallback,
    });
    currentPages = [];
    currentBytes = 0;
    currentSkipped = 0;
    currentKeptFallback = false;
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    options.onProgress?.({
      currentImage: i + 1,
      totalImages: items.length,
      imageName: item.name,
      phase: 'rendering',
    });

    const batchIndex = items.length > 1 ? i + 1 : null;
    const plan = computeSlicePlan(item.widthPx, item.heightPx, item.contract, { batchIndex });
    const { pages, skippedBlanks, keptFallbackPage } = await renderImagePages(item, plan);
    totalSkippedBlanks += skippedBlanks;

    if (keptFallbackPage) {
      warnings.push(
        `"${item.name}": todas as folhas pareciam em branco; mantida a 1ª folha (${pages[0].tile.coordinate}) para evitar PDF vazio.`,
      );
      currentKeptFallback = true;
    }

    currentSkipped += skippedBlanks;
    for (const page of pages) {
      const wouldExceedPages = currentPages.length >= maxPages;
      const wouldExceedBytes = currentPages.length > 0 && currentBytes + page.rendered.estimatedBytes > maxBytes;
      if (wouldExceedPages || wouldExceedBytes) {
        flushCurrentPart();
      }
      currentPages.push(page);
      currentBytes += page.rendered.estimatedBytes;
    }

    // Liberação explícita de memória após cada imagem (RNF02)
    item.releaseResources?.();
  }
  flushCurrentPart();

  const splitApplied = parts.length > 1;
  if (splitApplied) {
    warnings.push(
      `PDF muito grande (acima de ${Math.round(maxBytes / (1024 * 1024))} MB ou ${maxPages} páginas): dividido automaticamente em ${parts.length} partes para preservar a resolução original.`,
    );
  }

  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const part = parts[pIdx];
    const fileName = splitApplied
      ? `${baseFileName}-parte-${pIdx + 1}.pdf`
      : `${baseFileName}.pdf`;

    artifacts.push({
      fileName,
      partIndex: pIdx + 1,
      totalParts: parts.length,
      pageCount: part.pages.length,
      estimatedBytes: part.estimatedBytes,
      bytes: buildPdfBytes(part.pages),
      skippedBlankCount: part.skippedBlanks,
      keptFallbackPage: part.keptFallback,
    });
  }

  return {
    artifacts,
    splitApplied,
    warnings,
    totalPages: artifacts.reduce((acc, a) => acc + a.pageCount, 0),
    totalSkippedBlanks,
  };
}

async function renderImagePages(
  item: ExportImageItem,
  plan: SlicePlan,
): Promise<{ pages: PreparedPage[]; skippedBlanks: number; keptFallbackPage: boolean }> {
  const restored = item.ephemeral?.restoredCoords ?? new Set<string>();
  const pages: PreparedPage[] = [];
  let skippedBlanks = 0;
  let firstCandidate: PreparedPage | null = null;

  for (const tile of plan.tiles) {
    const rendered = await item.renderTile(tile, plan);
    const prepared: PreparedPage = { plan, tile, contract: item.contract, rendered };
    if (!firstCandidate) {
      firstCandidate = prepared;
    }

    const shouldSkip =
      item.contract.skip_blank_pages && rendered.isBlank && !restored.has(tile.coordinate);
    if (shouldSkip) {
      skippedBlanks++;
      continue;
    }
    pages.push(prepared);
  }

  // Guarda obrigatória: nunca gerar PDF com 0 páginas
  if (pages.length === 0 && firstCandidate) {
    return {
      pages: [firstCandidate],
      skippedBlanks: Math.max(0, skippedBlanks - 1),
      keptFallbackPage: true,
    };
  }

  return { pages, skippedBlanks, keptFallbackPage: false };
}

/**
 * Dispara downloads sequenciais escalonados (~300 ms) para evitar bloqueio de múltiplos
 * downloads pelo navegador. Retorna os objetos prontos para fallback manual na UI.
 */
export async function triggerStaggeredDownloads(
  artifacts: ExportedPdfArtifact[],
  downloader: (artifact: ExportedPdfArtifact) => void,
  delayMs = 300,
): Promise<void> {
  for (let i = 0; i < artifacts.length; i++) {
    downloader(artifacts[i]);
    if (i < artifacts.length - 1 && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
