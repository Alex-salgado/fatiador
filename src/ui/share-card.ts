import QRCode from 'qrcode';
import type { ContractV1 } from '../contract/schema';
import type { EphemeralImageState } from '../engine/image-processor';
import type { ExportedPdfArtifact } from '../engine/pdf-exporter';
import type { SlicePlan } from '../engine/slicer';
import { SCALE_SILHOUETTES, type ScaleSilhouette } from './preview';

export type ShareCardFormatId = 'whatsapp' | 'stories';

export interface ShareCardFormatSpec {
  id: ShareCardFormatId;
  label: string;
  widthPx: number;
  heightPx: number;
}

export const SHARE_CARD_FORMATS: Readonly<Record<ShareCardFormatId, ShareCardFormatSpec>> =
  Object.freeze({
    whatsapp: Object.freeze({
      id: 'whatsapp',
      label: 'WhatsApp (4:5)',
      widthPx: 1080,
      heightPx: 1350,
    }),
    stories: Object.freeze({
      id: 'stories',
      label: 'Stories (9:16)',
      widthPx: 1080,
      heightPx: 1920,
    }),
  });

export const PUBLIC_SITE_URL = 'https://alex-salgado.github.io/fatiador/';
export const SHARE_CARD_BRAND_NAME = 'Fatiador Web do Alex';
export const SHARE_CARD_SIGNATURE = 'Fatiador Web do Alex • 100% no navegador • Sem nuvem';

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '[::1]' ||
    host === '::1' ||
    host.endsWith('.local')
  ) {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host)) {
    return true;
  }
  const m172 = /^172\.(\d+)\.\d+\.\d+$/.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Resolve a URL pública exibida e codificada no QR Code do cartão.
 * Em produção com domínio próprio ou GitHub Pages usa a URL pública ativa;
 * em ambiente local/testes usa o endereço oficial do GitHub Pages.
 */
export function resolvePublicSiteUrl(currentHref?: string): {
  url: string;
  displayUrl: string;
} {
  let targetUrl = PUBLIC_SITE_URL;
  const candidate =
    currentHref ?? (typeof window !== 'undefined' ? window.location.href : undefined);

  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !isLocalHostname(parsed.hostname)
      ) {
        const cleanPath = parsed.pathname.replace(/\/index\.html$/i, '/');
        const normalizedPath = cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`;
        targetUrl = `${parsed.origin}${normalizedPath}`;
      }
    } catch {
      targetUrl = PUBLIC_SITE_URL;
    }
  }

  const displayUrl = targetUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return { url: targetUrl, displayUrl };
}

export interface BatchExportSummary {
  imageCount: number;
  totalPages: number;
  pdfCount: number;
}

export interface ShareCardModelInput {
  plan: SlicePlan;
  contract: ContractV1;
  blankCoords: ReadonlySet<string>;
  restoredCoords: ReadonlySet<string>;
  silhouette: ScaleSilhouette;
  batchSummary?: BatchExportSummary | null;
}

export interface ShareCardModel {
  title: string;
  dimensionsText: string;
  sheetsText: string;
  effectiveSheets: number;
  skippedBlankSheets: number;
  gridText: string;
  qualityLabel: string;
  qualityBand: SlicePlan['dpi']['band'];
  effectiveDpi: number;
  silhouette: ScaleSilhouette;
  silhouetteLabel: string;
  printTip: string;
  signature: string;
  siteUrl: string;
  siteDisplayUrl: string;
  batchSummaryText: string | null;
}

function formatNumberPtBr(value: number, decimals: number): string {
  const fixed = value.toFixed(decimals);
  const cleaned = decimals > 0 ? fixed.replace(/\.0+$/, '') : fixed;
  return cleaned.replace('.', ',');
}

/** Formata dimensões físicas em cm (< 1 m) ou m (>= 1 m) no padrão PT-BR. */
export function formatPhysicalDimensionsPtBr(widthMm: number, heightMm: number): string {
  const maxMm = Math.max(widthMm, heightMm);
  if (maxMm >= 1000) {
    const wM = (widthMm / 1000).toFixed(2).replace('.', ',');
    const hM = (heightMm / 1000).toFixed(2).replace('.', ',');
    return `${wM} × ${hM} m`;
  }
  const wCm = formatNumberPtBr(widthMm / 10, 1);
  const hCm = formatNumberPtBr(heightMm / 10, 1);
  return `${wCm} × ${hCm} cm`;
}

/**
 * Mantém a silhueta atualmente selecionada na tela (padrão: `Sem referência`).
 */
export function resolveInitialCardSilhouette(current: ScaleSilhouette): {
  silhouette: ScaleSilhouette;
  suggested: boolean;
} {
  return { silhouette: current, suggested: false };
}

/** Constrói todas as métricas puras exibidas no Cartão Visual Screenshotável. */
export function buildShareCardModel(input: ShareCardModelInput): ShareCardModel {
  const { plan, contract, blankCoords, restoredCoords, silhouette, batchSummary } = input;
  let skippedBlankSheets = 0;

  if (contract.skip_blank_pages) {
    for (const tile of plan.tiles) {
      if (blankCoords.has(tile.coordinate) && !restoredCoords.has(tile.coordinate)) {
        skippedBlankSheets++;
      }
    }
  }

  // Paridade com guarda de 0 páginas do pdf-exporter: sempre pelo menos 1 folha
  const effectiveSheets = Math.max(1, plan.totalTiles - skippedBlankSheets);
  const sheetsWord = effectiveSheets === 1 ? 'folha' : 'folhas';

  let batchSummaryText: string | null = null;
  if (batchSummary && batchSummary.imageCount > 1) {
    const imgWord = batchSummary.imageCount === 1 ? 'imagem' : 'imagens';
    const pgWord = batchSummary.totalPages === 1 ? 'página' : 'páginas';
    const pdfWord = batchSummary.pdfCount === 1 ? 'PDF' : 'PDFs';
    batchSummaryText = `Lote completo: ${batchSummary.imageCount} ${imgWord} • ${batchSummary.totalPages} ${pgWord} em ${batchSummary.pdfCount} ${pdfWord}`;
  }

  // Dimensões efetivas impressas na grade (em `cover`, a imagem excedente é recortada pela grade)
  const effectiveWidthMm = Math.min(plan.placedWidthMm, plan.gridWidthMm);
  const effectiveHeightMm = Math.min(plan.placedHeightMm, plan.gridHeightMm);

  const site = resolvePublicSiteUrl();

  return {
    title: 'Seu painel pronto para imprimir',
    dimensionsText: formatPhysicalDimensionsPtBr(effectiveWidthMm, effectiveHeightMm),
    sheetsText: `${effectiveSheets} ${sheetsWord} ${contract.paper}`,
    effectiveSheets,
    skippedBlankSheets: Math.min(skippedBlankSheets, Math.max(0, plan.totalTiles - 1)),
    gridText: `${plan.cols}×${plan.rows}`,
    qualityLabel: plan.dpi.label,
    qualityBand: plan.dpi.band,
    effectiveDpi: plan.dpi.effectiveDpi,
    silhouette,
    silhouetteLabel: SCALE_SILHOUETTES[silhouette].label,
    printTip: `Imprima em "Tamanho real (100%)" • margem 5 mm + ${contract.overlap_mm} mm de colagem`,
    signature: SHARE_CARD_SIGNATURE,
    siteUrl: site.url,
    siteDisplayUrl: site.displayUrl,
    batchSummaryText,
  };
}

export interface ShareCardRenderOptions {
  format: ShareCardFormatId;
  image: HTMLImageElement;
  sourceRect: { x: number; y: number; width: number; height: number };
  plan: SlicePlan;
  contract: ContractV1;
  ephemeral: EphemeralImageState;
  blankCoords: ReadonlySet<string>;
  silhouette: ScaleSilhouette;
  batchSummary?: BatchExportSummary | null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawHumanSilhouetteOnCanvas(
  ctx: CanvasRenderingContext2D,
  kind: Exclude<ScaleSilhouette, 'none'>,
  x: number,
  baselineY: number,
  pxPerMm: number,
): { width: number; height: number } {
  const spec = SCALE_SILHOUETTES[kind];
  const w = Math.max(24, spec.widthMm * pxPerMm);
  const h = Math.max(24, spec.heightMm * pxPerMm);
  const topY = baselineY - h;

  const headR = Math.max(4, h * 0.085);
  const cx = x + w / 2;

  ctx.save();
  ctx.fillStyle = '#64748b';
  // Cabeça
  ctx.beginPath();
  ctx.arc(cx, topY + headR + 2, headR, 0, Math.PI * 2);
  ctx.fill();

  // Corpo estilizado
  const bodyW = Math.max(10, w * 0.52);
  const bodyX = cx - bodyW / 2;
  const bodyY = topY + headR * 2 + Math.min(12, Math.max(4, h * 0.03));
  const bodyH = Math.max(8, baselineY - bodyY);
  drawRoundedRect(ctx, bodyX, bodyY, bodyW, bodyH, Math.min(18, bodyW / 3));
  ctx.fill();

  // Legenda abaixo da linha de base
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(spec.label, cx, baselineY + 14, Math.max(160, w + 80));
  ctx.restore();

  return { width: w, height: h };
}

/** Desenha um QR Code nítido diretamente no Canvas (100% offline), alinhado aos cartões de métricas. */
function drawCompactQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number,
  radius = 16,
): void {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const quietModules = 2;
    const totalModules = count + quietModules * 2;
    const cell = boxSize / totalModules;

    ctx.save();
    drawRoundedRect(ctx, x, y, boxSize, boxSize, radius);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          const rx = x + (c + quietModules) * cell;
          const ry = y + (r + quietModules) * cell;
          // Sobreposição mínima de 0.35px evita linhas finas entre módulos por anti-aliasing
          ctx.fillRect(rx, ry, cell + 0.35, cell + 0.35);
        }
      }
    }
    ctx.restore();
  } catch {
    // Fallback silencioso caso o encoder QR falhe em ambiente restrito
  }
}

/**
 * Renderiza o Cartão Visual Screenshotável em um `<canvas>` 100% client-side,
 * aplicando `sourceRect` (`crop`/`auto_trim`), `fit_mode`, filtros e folhas puladas.
 */
export function renderShareCardCanvas(opts: ShareCardRenderOptions): HTMLCanvasElement {
  const spec = SHARE_CARD_FORMATS[opts.format];
  const model = buildShareCardModel({
    plan: opts.plan,
    contract: opts.contract,
    blankCoords: opts.blankCoords,
    restoredCoords: opts.ephemeral.restoredCoords,
    silhouette: opts.silhouette,
    batchSummary: opts.batchSummary,
  });

  const canvas = document.createElement('canvas');
  canvas.width = spec.widthPx;
  canvas.height = spec.heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const W = spec.widthPx;
  const H = spec.heightPx;
  const isStories = opts.format === 'stories';

  // Fundo editorial em gradiente suave
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#0b1220');
  bgGrad.addColorStop(0.55, '#111c33');
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Cartão interno principal
  const padX = 56;
  const padY = isStories ? 88 : 48;
  const cardW = W - padX * 2;
  const cardH = H - padY * 2;

  ctx.save();
  drawRoundedRect(ctx, padX, padY, cardW, cardH, 32);
  ctx.fillStyle = '#17233b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.stroke();
  ctx.restore();

  // Cabeçalho
  let curY = padY + (isStories ? 56 : 42);
  const centerX = W / 2;

  // Pill de marca
  ctx.save();
  const pillText = 'FATIADOR WEB DO ALEX';
  ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, centerX - pillW / 2, curY, pillW, 38, 19);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#7dd3fc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, centerX, curY + 20);
  ctx.restore();

  curY += 58;
  ctx.save();
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${isStories ? 44 : 40}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(model.title, centerX, curY);
  ctx.restore();

  curY += isStories ? 64 : 54;
  if (model.batchSummaryText) {
    ctx.save();
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 23px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(model.batchSummaryText, centerX, curY);
    ctx.restore();
    curY += 38;
  }

  // Área do palco visual (painel fatiado + silhueta na mesma linha de base)
  // Rodapé ultra compacto preserva área máxima para a imagem do painel
  const metricsBlockH = isStories ? 326 : 254;
  const stageTop = curY + 14;
  const stageBottom = padY + cardH - metricsBlockH;
  const stageH = Math.max(320, stageBottom - stageTop);
  const stageX = padX + 40;
  const stageW = cardW - 80;

  ctx.save();
  drawRoundedRect(ctx, stageX, stageTop, stageW, stageH, 22);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  const innerPadX = 48;
  const innerPadTop = 40;
  const innerPadBottom = 64;
  const availW = stageW - innerPadX * 2;
  const availH = stageH - innerPadTop - innerPadBottom;

  const hasSil = opts.silhouette !== 'none';
  const silSpec = SCALE_SILHOUETTES[opts.silhouette];
  const gapMm = hasSil ? 140 : 0;
  const totalWidthMm = opts.plan.gridWidthMm + (hasSil ? gapMm + silSpec.widthMm : 0);
  const maxHeightMm = hasSil
    ? Math.max(opts.plan.gridHeightMm, silSpec.heightMm)
    : opts.plan.gridHeightMm;

  // Considera margem mínima de separação e silhueta no cálculo para nunca vazar do palco
  let pxPerMm = Math.min(availW / totalWidthMm, availH / maxHeightMm);
  if (hasSil) {
    const rawSilW = silSpec.widthMm * pxPerMm;
    const rawGapPx = gapMm * pxPerMm;
    const minExtraW = Math.max(0, 24 - rawSilW) + Math.max(0, 28 - rawGapPx);
    if (minExtraW > 0 && availW > minExtraW + 80) {
      pxPerMm = Math.min((availW - minExtraW) / totalWidthMm, availH / maxHeightMm);
    }
  }
  const panelW = opts.plan.gridWidthMm * pxPerMm;
  const panelH = opts.plan.gridHeightMm * pxPerMm;
  const silW = hasSil ? Math.max(24, silSpec.widthMm * pxPerMm) : 0;
  const gapPx = hasSil ? Math.max(28, gapMm * pxPerMm) : 0;
  const contentW = panelW + (hasSil ? gapPx + silW : 0);

  const startX = stageX + Math.max(innerPadX, (stageW - contentW) / 2);
  const baselineY = stageTop + stageH - innerPadBottom;
  const panelX = startX;
  const panelY = baselineY - panelH;

  // Recorta desenho interno aos limites do palco para impedir overflow visual
  ctx.save();
  drawRoundedRect(ctx, stageX, stageTop, stageW, stageH, 22);
  ctx.clip();

  // Linha de chão sutil alinhando painel e silhueta
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(stageX + 36, baselineY + 1);
  ctx.lineTo(stageX + stageW - 36, baselineY + 1);
  ctx.stroke();
  ctx.restore();

  // Sombra + fundo branco do painel
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(panelX, panelY, panelW, panelH);
  ctx.restore();

  // Desenho da imagem com sourceRect, fit_mode e filtros ativos
  const placedX = panelX + opts.plan.placedOffsetXMm * pxPerMm;
  const placedY = panelY + opts.plan.placedOffsetYMm * pxPerMm;
  const placedW = opts.plan.placedWidthMm * pxPerMm;
  const placedH = opts.plan.placedHeightMm * pxPerMm;

  ctx.save();
  ctx.beginPath();
  ctx.rect(panelX, panelY, panelW, panelH);
  ctx.clip();

  const filters: string[] = [];
  if (opts.contract.image_adjust.grayscale) filters.push('grayscale(100%)');
  if (opts.contract.image_adjust.brightness !== 0) {
    filters.push(`brightness(${100 + opts.contract.image_adjust.brightness}%)`);
  }
  if (opts.contract.image_adjust.contrast !== 0) {
    filters.push(`contrast(${100 + opts.contract.image_adjust.contrast}%)`);
  }
  if (filters.length > 0 && 'filter' in ctx) {
    ctx.filter = filters.join(' ');
  }

  ctx.drawImage(
    opts.image,
    opts.sourceRect.x,
    opts.sourceRect.y,
    opts.sourceRect.width,
    opts.sourceRect.height,
    placedX,
    placedY,
    placedW,
    placedH,
  );
  ctx.filter = 'none';

  // Sobreposição da grade e marcação de folhas puladas
  const cellW = panelW / opts.plan.cols;
  const cellH = panelH / opts.plan.rows;

  for (const tile of opts.plan.tiles) {
    const cx = panelX + tile.col * cellW;
    const cy = panelY + tile.row * cellH;
    const isBlank = opts.blankCoords.has(tile.coordinate);
    const isRestored = opts.ephemeral.restoredCoords.has(tile.coordinate);
    const willSkip = opts.contract.skip_blank_pages && isBlank && !isRestored;

    if (willSkip) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.30)';
      ctx.fillRect(cx, cy, cellW, cellH);
    }

    ctx.strokeStyle = 'rgba(59, 130, 246, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(cx, cy, cellW, cellH);
    ctx.setLineDash([]);

    // Número curto no canto inferior direito de cada folha (1/9, 2/9...)
    if (cellW >= 42 && cellH >= 36) {
      const label = `${tile.index}/${opts.plan.totalTiles}`;
      const fontSize = Math.max(14, Math.min(20, Math.round(cellW * 0.14)));
      ctx.font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      const bw = tw + 12;
      const bh = fontSize + 8;
      const bx = cx + cellW - bw - 5;
      const by = cy + cellH - bh - 5;

      drawRoundedRect(ctx, bx, by, bw, bh, 5);
      ctx.fillStyle = willSkip ? 'rgba(254, 243, 199, 0.90)' : 'rgba(255, 255, 255, 0.78)';
      ctx.fill();
      ctx.fillStyle = willSkip ? '#92400e' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);
    }
  }
  ctx.restore();

  // Legenda da medida abaixo do painel
  ctx.save();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 23px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(model.dimensionsText, panelX + panelW / 2, baselineY + 14);
  ctx.restore();

  // Silhueta humana proporcional alinhada na mesma base
  if (opts.silhouette !== 'none') {
    drawHumanSilhouetteOnCanvas(ctx, opts.silhouette, panelX + panelW + gapPx, baselineY, pxPerMm);
  }
  ctx.restore(); // Encerra clip do palco

  // 3 cartões de métricas + bloco do QR Code alinhado à direita (mais alto e legível)
  const metricsTop = stageBottom + (isStories ? 28 : 18);
  const gapCard = 14;
  const metricH = isStories ? 158 : 134;
  const qrSize = metricH;
  const metricW = (stageW - qrSize - gapCard * 3) / 3;

  const qualityColors: Record<SlicePlan['dpi']['band'], { bg: string; text: string }> = {
    otimo: { bg: 'rgba(16, 185, 129, 0.18)', text: '#6ee7b7' },
    aceitavel: { bg: 'rgba(245, 158, 11, 0.18)', text: '#fcd34d' },
    pixelizado: { bg: 'rgba(239, 68, 68, 0.18)', text: '#fca5a5' },
  };
  const qCol = qualityColors[model.qualityBand];

  const metrics: Array<{ label: string; value: string; sub: string; accent?: string }> = [
    {
      label: 'TAMANHO REAL',
      value: model.dimensionsText,
      sub: `Grade ${model.gridText}`,
    },
    {
      label: 'FOLHAS',
      value: model.sheetsText,
      sub:
        model.skippedBlankSheets > 0
          ? `${model.skippedBlankSheets} em branco pulada(s)`
          : `${opts.contract.orientation === 'portrait' ? 'Retrato' : 'Paisagem'}`,
    },
    {
      label: 'QUALIDADE',
      value: model.qualityLabel,
      sub: `${model.effectiveDpi} DPI efetivo`,
      accent: qCol.text,
    },
  ];

  metrics.forEach((m, idx) => {
    const mx = stageX + idx * (metricW + gapCard);
    ctx.save();
    drawRoundedRect(ctx, mx, metricsTop, metricW, metricH, 16);
    ctx.fillStyle = idx === 2 ? qCol.bg : '#0f172a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const maxTextW = metricW - 20;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 ${isStories ? 17 : 16}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(m.label, mx + metricW / 2, metricsTop + (isStories ? 26 : 20), maxTextW);

    ctx.fillStyle = m.accent ?? '#f8fafc';
    ctx.font = `800 ${isStories ? 30 : 27}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(m.value, mx + metricW / 2, metricsTop + (isStories ? 62 : 52), maxTextW);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${isStories ? 18 : 17}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(m.sub, mx + metricW / 2, metricsTop + (isStories ? 110 : 94), maxTextW);
    ctx.restore();
  });

  // QR Code quadrado do site alinhado à direita na mesma altura dos 3 blocos
  const qrX = stageX + stageW - qrSize;
  drawCompactQrOnCanvas(ctx, model.siteUrl, qrX, metricsTop, qrSize, 16);

  // Rodapé enxuto e destacado: marca + endereço oficial + nota discreta de privacidade
  const footerDividerY = metricsTop + metricH + (isStories ? 24 : 16);
  const footerTextTop = footerDividerY + (isStories ? 22 : 14);

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(stageX, footerDividerY);
  ctx.lineTo(stageX + stageW, footerDividerY);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.fillStyle = '#7dd3fc';
  ctx.font = `700 ${isStories ? 26 : 24}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillText(
    `${SHARE_CARD_BRAND_NAME}  •  ${model.siteDisplayUrl}`,
    centerX,
    footerTextTop,
    stageW,
  );

  ctx.fillStyle = '#64748b';
  ctx.font = `500 ${isStories ? 18 : 17}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillText(
    '100% no seu navegador • Suas imagens não são salvas na nuvem',
    centerX,
    footerTextTop + (isStories ? 38 : 34),
    stageW,
  );
  ctx.restore();

  return canvas;
}

export interface ShareCardModalOptions {
  image: HTMLImageElement;
  sourceRect: { x: number; y: number; width: number; height: number };
  plan: SlicePlan;
  contract: ContractV1;
  ephemeral: EphemeralImageState;
  blankCoords: ReadonlySet<string>;
  currentSilhouette: ScaleSilhouette;
  batchSummary?: BatchExportSummary | null;
}

let activeCloseShareCardModal: (() => void) | null = null;

/** Abre o modal do Cartão Visual Screenshotável (WhatsApp 4:5 e Stories 9:16 + download PNG). */
export function openShareCardModal(opts: ShareCardModalOptions): void {
  activeCloseShareCardModal?.();

  let selectedFormat: ShareCardFormatId = 'whatsapp';
  const initialSil = resolveInitialCardSilhouette(opts.currentSilhouette);
  let selectedSilhouette: ScaleSilhouette = initialSil.silhouette;
  let lastCanvas: HTMLCanvasElement | null = null;

  const releaseLastCanvas = (): void => {
    if (lastCanvas) {
      lastCanvas.width = 0;
      lastCanvas.height = 0;
      lastCanvas = null;
    }
  };

  const backdrop = document.createElement('div');
  backdrop.id = 'fatiador-share-card-modal';
  backdrop.className = 'modal-backdrop';

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') closeModal();
  };
  const closeModal = (): void => {
    document.removeEventListener('keydown', onKeyDown);
    releaseLastCanvas();
    backdrop.remove();
    if (activeCloseShareCardModal === closeModal) {
      activeCloseShareCardModal = null;
    }
  };
  activeCloseShareCardModal = closeModal;
  document.addEventListener('keydown', onKeyDown);
  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };

  const card = document.createElement('div');
  card.className = 'modal-card share-card-modal';
  backdrop.appendChild(card);

  const renderModal = (): void => {
    releaseLastCanvas();
    card.innerHTML = '';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.gap = '8px';

    const title = document.createElement('h2');
    title.style.margin = '0';
    title.style.fontSize = '16px';
    title.textContent = '📤 Compartilhar (WhatsApp / Instagram Stories)';

    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn btn-sm';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Fechar';
    closeBtn.onclick = closeModal;
    header.append(title, closeBtn);
    card.appendChild(header);

    // Barra de controles do cartão (formato + silhueta)
    const controls = document.createElement('div');
    controls.className = 'share-card-controls';

    const fmtGroup = document.createElement('div');
    fmtGroup.className = 'share-card-btn-group';
    (['whatsapp', 'stories'] as ShareCardFormatId[]).forEach((fmtId) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-sm${selectedFormat === fmtId ? ' btn-active' : ''}`;
      btn.textContent = SHARE_CARD_FORMATS[fmtId].label;
      btn.onclick = () => {
        selectedFormat = fmtId;
        renderModal();
      };
      fmtGroup.appendChild(btn);
    });

    const silGroup = document.createElement('div');
    silGroup.className = 'share-card-sil-group';
    const silLabel = document.createElement('label');
    silLabel.textContent = 'Escala no cartão:';
    const silSel = document.createElement('select');
    for (const [k, v] of Object.entries(SCALE_SILHOUETTES)) {
      const opt = document.createElement('option');
      opt.value = k;
      opt.textContent = v.label;
      silSel.appendChild(opt);
    }
    silSel.value = selectedSilhouette;
    silSel.onchange = () => {
      selectedSilhouette = silSel.value as ScaleSilhouette;
      renderModal();
    };
    silGroup.append(silLabel, silSel);
    controls.append(fmtGroup, silGroup);
    card.appendChild(controls);

    // Prévia ao vivo do Canvas
    const previewWrap = document.createElement('div');
    previewWrap.className = 'share-card-preview-wrap';
    lastCanvas = renderShareCardCanvas({
      format: selectedFormat,
      image: opts.image,
      sourceRect: opts.sourceRect,
      plan: opts.plan,
      contract: opts.contract,
      ephemeral: opts.ephemeral,
      blankCoords: opts.blankCoords,
      silhouette: selectedSilhouette,
      batchSummary: opts.batchSummary,
    });
    lastCanvas.className = 'share-card-canvas';
    previewWrap.appendChild(lastCanvas);
    card.appendChild(previewWrap);

    // Ação de download local PNG
    const actions = document.createElement('div');
    actions.className = 'share-card-actions';

    const savePngBtn = document.createElement('button');
    savePngBtn.type = 'button';
    savePngBtn.className = 'btn btn-primary';
    savePngBtn.textContent = 'Salvar imagem do resumo (PNG)';
    savePngBtn.onclick = () => {
      if (!lastCanvas) return;
      const fileName = `fatiador-resumo-${selectedFormat}.png`;
      const triggerHrefDownload = (href: string, revokeAfter: boolean): void => {
        const a = document.createElement('a');
        a.href = href;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revokeAfter) {
          setTimeout(() => URL.revokeObjectURL(href), 5000);
        }
      };

      if (typeof lastCanvas.toBlob === 'function') {
        lastCanvas.toBlob((blob) => {
          if (blob) {
            triggerHrefDownload(URL.createObjectURL(blob), true);
          } else if (lastCanvas) {
            triggerHrefDownload(lastCanvas.toDataURL('image/png'), false);
          }
        }, 'image/png');
      } else {
        triggerHrefDownload(lastCanvas.toDataURL('image/png'), false);
      }
    };

    const tip = document.createElement('span');
    tip.className = 'share-card-footer-tip';
    tip.textContent = 'Gerado 100% no seu navegador — pronto para enviar no WhatsApp ou Stories.';

    actions.append(savePngBtn, tip);
    card.appendChild(actions);
  };

  renderModal();
  document.body.appendChild(backdrop);
}

export interface PostPdfSuccessCardOptions {
  isBatchMode: boolean;
  imageCount: number;
  totalPages: number;
  artifacts: ExportedPdfArtifact[];
  dimensionsText: string | null;
  onOpenShareCard: () => void;
  onDownloadArtifact: (artifact: ExportedPdfArtifact) => void;
}

/**
 * Cartão de Sucesso Pós-PDF unificado (substitui barra cinza / fallback duplicado no Simples e no Lote).
 */
export function buildPostPdfSuccessCard(opts: PostPdfSuccessCardOptions): HTMLElement {
  const box = document.createElement('div');
  box.className = 'post-pdf-card';

  const top = document.createElement('div');
  top.className = 'post-pdf-header';

  const left = document.createElement('div');
  left.className = 'post-pdf-title-group';
  const title = document.createElement('strong');
  title.textContent = '✅ PDF pronto para imprimir!';
  const summary = document.createElement('span');
  summary.className = 'post-pdf-summary';

  const pgWord = opts.totalPages === 1 ? 'página' : 'páginas';
  const pdfWord = opts.artifacts.length === 1 ? 'PDF' : 'PDFs';
  if (opts.isBatchMode && opts.imageCount > 1) {
    summary.textContent = `Lote: ${opts.imageCount} imagens • ${opts.totalPages} ${pgWord} em ${opts.artifacts.length} ${pdfWord}`;
  } else {
    const dimPart = opts.dimensionsText ? ` • ${opts.dimensionsText}` : '';
    summary.textContent = `${opts.totalPages} ${pgWord} em ${opts.artifacts.length} ${pdfWord}${dimPart}`;
  }
  left.append(title, summary);

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'btn btn-primary btn-sm';
  shareBtn.textContent = '📤 Compartilhar resumo';
  shareBtn.onclick = opts.onOpenShareCard;

  top.append(left, shareBtn);
  box.appendChild(top);

  if (opts.artifacts.length > 0) {
    const dlRow = document.createElement('div');
    dlRow.className = 'fallback-downloads';
    for (const art of opts.artifacts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.textContent =
        opts.artifacts.length > 1
          ? `Baixar ${art.fileName} (${art.pageCount} pág.)`
          : `Baixar novamente (${art.fileName})`;
      btn.onclick = () => opts.onDownloadArtifact(art);
      dlRow.appendChild(btn);
    }
    box.appendChild(dlRow);
  }

  return box;
}
