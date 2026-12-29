import type { ContractV1 } from '../contract/schema';
import type { EphemeralImageState } from '../engine/image-processor';
import type { SlicePlan } from '../engine/slicer';

export type ScaleSilhouette = 'none' | 'pessoa' | 'crianca';

export const SCALE_SILHOUETTES: Readonly<
  Record<ScaleSilhouette, { label: string; widthMm: number; heightMm: number }>
> = {
  none: { label: 'Sem referência', widthMm: 0, heightMm: 0 },
  pessoa: { label: 'Pessoa (1,70 m)', widthMm: 520, heightMm: 1700 },
  crianca: { label: 'Criança (1,00 m)', widthMm: 340, heightMm: 1000 },
};

export interface PreviewRenderInput {
  container: HTMLElement;
  imageUrl: string | null;
  imageName: string | null;
  naturalWidthPx: number;
  naturalHeightPx: number;
  plan: SlicePlan | null;
  contract: ContractV1;
  ephemeral: EphemeralImageState;
  blankCoords: Set<string>;
  silhouette: ScaleSilhouette;
  cropMode: boolean;
  isBatchMode?: boolean;
  isExporting?: boolean;
  onCropChange: (crop: { x: number; y: number; width: number; height: number } | null) => void;
  onToggleRestoreCoord: (coord: string) => void;
  onZoomChange: (zoom: number) => void;
  onFilesDropped?: (files: FileList) => void;
}

function buildSilhouetteSvg(kind: ScaleSilhouette, pxPerMm: number): HTMLElement | null {
  if (kind === 'none') return null;
  const spec = SCALE_SILHOUETTES[kind];
  const w = Math.max(24, Math.round(spec.widthMm * pxPerMm));
  const h = Math.max(40, Math.round(spec.heightMm * pxPerMm));

  const wrapper = document.createElement('div');
  wrapper.className = 'scale-ref';

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('viewBox', `0 0 ${spec.widthMm} ${spec.heightMm}`);

  const headR = spec.heightMm * 0.08;
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  head.setAttribute('cx', String(spec.widthMm / 2));
  head.setAttribute('cy', String(headR + 10));
  head.setAttribute('r', String(headR));
  head.setAttribute('fill', '#64748b');
  const body = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  body.setAttribute('x', String(spec.widthMm * 0.25));
  body.setAttribute('y', String(headR * 2 + 20));
  body.setAttribute('width', String(spec.widthMm * 0.5));
  body.setAttribute('height', String(spec.heightMm - headR * 2 - 30));
  body.setAttribute('rx', '40');
  body.setAttribute('fill', '#64748b');
  svg.append(head, body);

  const caption = document.createElement('span');
  caption.textContent = spec.label;
  wrapper.append(svg, caption);
  return wrapper;
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

function renderInteractiveCropEditor(input: PreviewRenderInput): void {
  const { container, imageUrl, naturalWidthPx, naturalHeightPx, ephemeral } = input;
  if (!imageUrl || naturalWidthPx <= 0 || naturalHeightPx <= 0) return;

  const maxH = 380 * Math.min(2, Math.max(0.5, ephemeral.zoom));
  const maxW = 580 * Math.min(2, Math.max(0.5, ephemeral.zoom));
  const scale = Math.min(maxW / naturalWidthPx, maxH / naturalHeightPx);
  const dispW = Math.max(120, Math.round(naturalWidthPx * scale));
  const dispH = Math.max(120, Math.round(naturalHeightPx * scale));

  const wrap = document.createElement('div');
  wrap.className = 'crop-editor-wrap';
  wrap.style.width = `${dispW}px`;
  wrap.style.height = `${dispH}px`;
  wrap.style.overflow = 'hidden';

  const img = document.createElement('img');
  img.src = imageUrl;
  img.alt = input.imageName ?? 'Cortar imagem';
  img.style.width = `${dispW}px`;
  img.style.height = `${dispH}px`;
  wrap.appendChild(img);

  const cur = ephemeral.crop ?? {
    x: 0,
    y: 0,
    width: naturalWidthPx,
    height: naturalHeightPx,
  };

  let boxX = (cur.x / naturalWidthPx) * dispW;
  let boxY = (cur.y / naturalHeightPx) * dispH;
  let boxW = (cur.width / naturalWidthPx) * dispW;
  let boxH = (cur.height / naturalHeightPx) * dispH;

  const rectEl = document.createElement('div');
  rectEl.className = 'crop-rect';

  const syncRect = (): void => {
    rectEl.style.left = `${boxX}px`;
    rectEl.style.top = `${boxY}px`;
    rectEl.style.width = `${boxW}px`;
    rectEl.style.height = `${boxH}px`;
  };
  syncRect();

  const minPx = 24;
  let drag: {
    dir: HandleDir;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null = null;

  const startDrag = (dir: HandleDir, e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    drag = {
      dir,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: boxX,
      origY: boxY,
      origW: boxW,
      origH: boxH,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onMove = (e: PointerEvent): void => {
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    let nx = drag.origX;
    let ny = drag.origY;
    let nw = drag.origW;
    let nh = drag.origH;

    if (drag.dir === 'move') {
      nx = Math.max(0, Math.min(dispW - nw, drag.origX + dx));
      ny = Math.max(0, Math.min(dispH - nh, drag.origY + dy));
    } else {
      if (drag.dir.includes('w')) {
        const clampedDx = Math.max(-drag.origX, Math.min(drag.origW - minPx, dx));
        nx = drag.origX + clampedDx;
        nw = drag.origW - clampedDx;
      }
      if (drag.dir.includes('e')) {
        nw = Math.max(minPx, Math.min(dispW - drag.origX, drag.origW + dx));
      }
      if (drag.dir.includes('n')) {
        const clampedDy = Math.max(-drag.origY, Math.min(drag.origH - minPx, dy));
        ny = drag.origY + clampedDy;
        nh = drag.origH - clampedDy;
      }
      if (drag.dir.includes('s')) {
        nh = Math.max(minPx, Math.min(dispH - drag.origY, drag.origH + dy));
      }
    }

    boxX = nx;
    boxY = ny;
    boxW = nw;
    boxH = nh;
    syncRect();
  };

  const finishDrag = (): void => {
    if (!drag) return;
    drag = null;
    const x = Math.round((boxX / dispW) * naturalWidthPx);
    const y = Math.round((boxY / dispH) * naturalHeightPx);
    const width = Math.max(10, Math.round((boxW / dispW) * naturalWidthPx));
    const height = Math.max(10, Math.round((boxH / dispH) * naturalHeightPx));
    const clampedW = Math.min(naturalWidthPx - x, width);
    const clampedH = Math.min(naturalHeightPx - y, height);

    const isFull = x <= 1 && y <= 1 && clampedW >= naturalWidthPx - 2 && clampedH >= naturalHeightPx - 2;
    input.onCropChange(isFull ? null : { x, y, width: clampedW, height: clampedH });
  };

  rectEl.addEventListener('pointerdown', (e) => startDrag('move', e));
  rectEl.addEventListener('pointermove', onMove);
  rectEl.addEventListener('pointerup', finishDrag);
  rectEl.addEventListener('pointercancel', finishDrag);

  const dirs: Array<Exclude<HandleDir, 'move'>> = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  for (const d of dirs) {
    const h = document.createElement('div');
    h.className = `crop-handle crop-handle-${d}`;
    h.addEventListener('pointerdown', (e) => startDrag(d, e));
    h.addEventListener('pointermove', onMove);
    h.addEventListener('pointerup', finishDrag);
    h.addEventListener('pointercancel', finishDrag);
    rectEl.appendChild(h);
  }

  wrap.appendChild(rectEl);
  container.appendChild(wrap);
}

function isFileDragEvent(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

function attachPreviewFileDrop(container: HTMLElement, input: PreviewRenderInput): void {
  if (!input.onFilesDropped || input.isExporting) {
    container.ondragenter = null;
    container.ondragover = null;
    container.ondragleave = null;
    container.ondrop = null;
    return;
  }
  let dragDepth = 0;

  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'preview-drop-overlay';
  dropOverlay.textContent = input.isBatchMode
    ? 'Solte as imagens aqui para adicionar ao lote'
    : 'Solte sua imagem aqui para fatiar';
  container.appendChild(dropOverlay);

  container.ondragenter = (e) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    dragDepth++;
    container.classList.add('is-drop-active');
  };

  container.ondragover = (e) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    container.classList.add('is-drop-active');
  };

  container.ondragleave = (e) => {
    if (!isFileDragEvent(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      container.classList.remove('is-drop-active');
    }
  };

  container.ondrop = (e) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    dragDepth = 0;
    container.classList.remove('is-drop-active');
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      input.onFilesDropped?.(files);
    }
  };
}

export function renderPreview(input: PreviewRenderInput): void {
  const { container, imageUrl, plan, contract, ephemeral, blankCoords, silhouette, cropMode } = input;
  container.innerHTML = '';
  container.classList.remove('is-drop-active');
  attachPreviewFileDrop(container, input);

  if (!imageUrl || !plan) {
    const empty = document.createElement('div');
    empty.className = 'preview-empty';
    empty.innerHTML =
      '<strong>Arraste ou selecione uma imagem</strong><br/>Formatos aceitos: JPEG, PNG ou WebP.<br/>Tudo é processado localmente no seu navegador.';
    container.appendChild(empty);
    return;
  }

  if (cropMode) {
    renderInteractiveCropEditor(input);
    return;
  }

  const maxH = 340 * Math.min(2, Math.max(0.5, ephemeral.zoom));
  const maxW = 540 * Math.min(2, Math.max(0.5, ephemeral.zoom));
  const refH =
    silhouette === 'none'
      ? plan.gridHeightMm
      : Math.max(plan.gridHeightMm, SCALE_SILHOUETTES[silhouette].heightMm);
  const pxPerMm = Math.min(maxW / plan.gridWidthMm, maxH / refH);

  const boxW = Math.max(120, Math.round(plan.gridWidthMm * pxPerMm));
  const boxH = Math.max(120, Math.round(plan.gridHeightMm * pxPerMm));

  const box = document.createElement('div');
  box.className = 'sheet-preview-box';
  box.style.width = `${boxW}px`;
  box.style.height = `${boxH}px`;

  // Recorta visualmente usando ephemeral.crop quando definido
  const placedW = Math.round(plan.placedWidthMm * pxPerMm);
  const placedH = Math.round(plan.placedHeightMm * pxPerMm);
  const placedLeft = Math.round(plan.placedOffsetXMm * pxPerMm);
  const placedTop = Math.round(plan.placedOffsetYMm * pxPerMm);

  const imgFrame = document.createElement('div');
  imgFrame.style.position = 'absolute';
  imgFrame.style.left = `${placedLeft}px`;
  imgFrame.style.top = `${placedTop}px`;
  imgFrame.style.width = `${placedW}px`;
  imgFrame.style.height = `${placedH}px`;
  imgFrame.style.overflow = 'hidden';

  const img = document.createElement('img');
  img.src = imageUrl;
  img.alt = input.imageName ?? 'Prévia';
  if (ephemeral.crop) {
    const sx = placedW / ephemeral.crop.width;
    const sy = placedH / ephemeral.crop.height;
    img.style.position = 'absolute';
    img.style.width = `${Math.round(input.naturalWidthPx * sx)}px`;
    img.style.height = `${Math.round(input.naturalHeightPx * sy)}px`;
    img.style.left = `${Math.round(-ephemeral.crop.x * sx)}px`;
    img.style.top = `${Math.round(-ephemeral.crop.y * sy)}px`;
  } else {
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = contract.fit_mode === 'cover' ? 'cover' : 'contain';
  }

  const filters: string[] = [];
  if (contract.image_adjust.grayscale) filters.push('grayscale(100%)');
  if (contract.image_adjust.brightness !== 0) {
    filters.push(`brightness(${100 + contract.image_adjust.brightness}%)`);
  }
  if (contract.image_adjust.contrast !== 0) {
    filters.push(`contrast(${100 + contract.image_adjust.contrast}%)`);
  }
  img.style.filter = filters.join(' ');
  imgFrame.appendChild(img);
  box.appendChild(imgFrame);

  const overlay = document.createElement('div');
  overlay.className = 'sheet-grid-overlay';
  overlay.style.gridTemplateColumns = `repeat(${plan.cols}, 1fr)`;
  overlay.style.gridTemplateRows = `repeat(${plan.rows}, 1fr)`;

  for (const tile of plan.tiles) {
    const cell = document.createElement('div');
    cell.className = 'tile-cell';
    const isBlank = blankCoords.has(tile.coordinate);
    const isRestored = ephemeral.restoredCoords.has(tile.coordinate);
    const willSkip = contract.skip_blank_pages && isBlank && !isRestored;

    if (willSkip) {
      cell.classList.add('is-blank');
    }

    const label = document.createElement('span');
    label.className = 'tile-label';
    const shortNumber = `${tile.index}/${plan.totalTiles}`;
    if (isBlank && contract.skip_blank_pages) {
      label.textContent = shortNumber;
      label.classList.add(isRestored ? 'tile-label-restored' : 'tile-label-blank');
      label.style.cursor = 'pointer';
      label.title = isRestored
        ? `${tile.coordinate} (Restaurada) — clique para voltar a pular`
        : `${tile.coordinate} (Em branco) — clique para restaurar esta folha`;
      label.onclick = () => input.onToggleRestoreCoord(tile.coordinate);
    } else {
      label.textContent = shortNumber;
      label.title = tile.label;
    }
    cell.appendChild(label);
    overlay.appendChild(cell);
  }

  box.appendChild(overlay);
  container.appendChild(box);

  const silEl = buildSilhouetteSvg(silhouette, pxPerMm);
  if (silEl) {
    container.appendChild(silEl);
  }
}
