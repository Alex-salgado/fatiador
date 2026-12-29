import type { ContractV1 } from '../contract/schema';
import type { EphemeralImageState } from '../engine/image-processor';
import type { BatchExportMode, ExportedPdfArtifact } from '../engine/pdf-exporter';
import { buildPostPdfSuccessCard, type BatchExportSummary } from './share-card';

export interface BatchImageEntry {
  id: string;
  name: string;
  url: string;
  widthPx: number;
  heightPx: number;
  isSample?: boolean;
  trimmedBounds?: { x: number; y: number; width: number; height: number } | null;
  overrideContract: ContractV1 | null;
  ephemeral: EphemeralImageState;
  blankCoords: Set<string>;
}

export interface BatchBarOptions {
  container: HTMLElement;
  items: BatchImageEntry[];
  selectedId: string | null;
  exportMode: BatchExportMode;
  isExporting: boolean;
  progressText: string | null;
  progressPct: number;
  warnings: string[];
  fallbackArtifacts: ExportedPdfArtifact[];
  lastExportSummary: BatchExportSummary | null;
  onOpenShareCard: () => void;
  onSelect: (id: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onResetOverride: (id: string) => void;
  onRemove: (id: string) => void;
  onExportModeChange: (mode: BatchExportMode) => void;
  onExportBatch: () => void;
  onDownloadArtifact: (artifact: ExportedPdfArtifact) => void;
}

export function isBatchItemCustomized(item: BatchImageEntry): boolean {
  return (
    item.overrideContract !== null ||
    item.ephemeral.crop !== null ||
    item.ephemeral.restoredCoords.size > 0
  );
}

export function renderBatchBar(opts: BatchBarOptions): void {
  const { container, items, selectedId } = opts;
  container.innerHTML = '';

  const card = document.createElement('div');
  card.className = 'panel';
  card.style.display = 'flex';
  card.style.flexDirection = 'column';
  card.style.gap = '8px';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.flexWrap = 'wrap';
  header.style.gap = '8px';

  const title = document.createElement('div');
  title.className = 'section-title';
  title.style.margin = '0';
  title.textContent = `Fila do Lote (${items.length} imagem(ns))`;

  const exportRow = document.createElement('div');
  exportRow.style.display = 'flex';
  exportRow.style.alignItems = 'center';
  exportRow.style.gap = '8px';

  const modeSel = document.createElement('select');
  modeSel.style.width = 'auto';
  modeSel.innerHTML =
    '<option value="single_merged">PDF único com tudo</option>' +
    '<option value="per_image">Um PDF por imagem</option>';
  modeSel.value = opts.exportMode;
  modeSel.onchange = () => opts.onExportModeChange(modeSel.value as BatchExportMode);

  const exportBtn = document.createElement('button');
  exportBtn.className = 'btn btn-primary';
  exportBtn.textContent = opts.isExporting ? 'Exportando...' : 'Exportar Lote';
  exportBtn.disabled = items.length === 0 || opts.isExporting;
  exportBtn.onclick = opts.onExportBatch;

  exportRow.append(modeSel, exportBtn);
  header.append(title, exportRow);
  card.appendChild(header);

  if (items.length > 20) {
    const warn = document.createElement('div');
    warn.className = 'notice notice-warn';
    warn.textContent = `Aviso: ${items.length} imagens no lote podem exigir mais tempo e memória RAM em PCs escolares.`;
    card.appendChild(warn);
  }

  const list = document.createElement('div');
  list.className = 'batch-list';
  let draggedIndex: number | null = null;

  items.forEach((item, idx) => {
    const chip = document.createElement('div');
    chip.className = `batch-chip${item.id === selectedId ? ' selected' : ''}`;
    chip.draggable = items.length > 1;
    chip.onclick = () => opts.onSelect(item.id);

    chip.addEventListener('dragstart', (e) => {
      draggedIndex = idx;
      chip.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-fatiador-index', String(idx));
      }
    });
    chip.addEventListener('dragend', () => {
      draggedIndex = null;
      chip.classList.remove('dragging');
      list.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    });
    chip.addEventListener('dragover', (e) => {
      if (draggedIndex === null) return;
      e.preventDefault();
      if (draggedIndex !== idx) {
        chip.classList.add('drag-over');
      }
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'move';
      }
    });
    chip.addEventListener('dragleave', () => {
      chip.classList.remove('drag-over');
    });
    chip.addEventListener('drop', (e) => {
      e.preventDefault();
      chip.classList.remove('drag-over');
      const rawIdx = e.dataTransfer?.getData('application/x-fatiador-index') ?? '';
      const from = draggedIndex !== null ? draggedIndex : rawIdx !== '' ? Number(rawIdx) : NaN;
      draggedIndex = null;
      if (Number.isInteger(from) && from >= 0 && from < items.length && from !== idx) {
        opts.onReorder(from, idx);
      }
    });

    if (items.length > 1) {
      const grip = document.createElement('span');
      grip.className = 'drag-grip';
      grip.textContent = '⋮⋮';
      grip.title = 'Arraste para reordenar';
      chip.appendChild(grip);
    }

    const name = document.createElement('span');
    name.textContent = item.name;
    chip.appendChild(name);

    if (isBatchItemCustomized(item)) {
      const badge = document.createElement('span');
      badge.className = 'badge-custom';
      badge.textContent = 'Personalizada';
      chip.appendChild(badge);

      const reset = document.createElement('button');
      reset.className = 'btn btn-sm';
      reset.textContent = 'Voltar ao padrão';
      reset.onclick = (e) => {
        e.stopPropagation();
        opts.onResetOverride(item.id);
      };
      chip.appendChild(reset);
    }

    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-danger';
    del.textContent = '×';
    del.title = 'Remover do lote';
    del.onclick = (e) => {
      e.stopPropagation();
      opts.onRemove(item.id);
    };
    chip.appendChild(del);

    list.appendChild(chip);
  });
  card.appendChild(list);

  if (opts.isExporting && opts.progressText) {
    const pText = document.createElement('div');
    pText.style.fontSize = '11px';
    pText.style.color = '#cbd5e1';
    pText.textContent = opts.progressText;
    const bar = document.createElement('div');
    bar.className = 'progress-bar';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${Math.min(100, Math.max(0, opts.progressPct))}%`;
    bar.appendChild(fill);
    card.append(pText, bar);
  }

  for (const w of opts.warnings) {
    const wn = document.createElement('div');
    wn.className = 'notice notice-warn';
    wn.textContent = w;
    card.appendChild(wn);
  }

  if (!opts.isExporting && opts.fallbackArtifacts.length > 0 && opts.lastExportSummary) {
    const successCard = buildPostPdfSuccessCard({
      isBatchMode: true,
      imageCount: opts.lastExportSummary.imageCount,
      totalPages: opts.lastExportSummary.totalPages,
      artifacts: opts.fallbackArtifacts,
      dimensionsText: null,
      onOpenShareCard: opts.onOpenShareCard,
      onDownloadArtifact: opts.onDownloadArtifact,
    });
    card.appendChild(successCard);
  }

  container.appendChild(card);
}
