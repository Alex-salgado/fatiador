import type { ImageAdjust } from '../contract/schema';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

export class UnsupportedImageFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedImageFormatError';
  }
}

/** Valida se o arquivo é JPEG, PNG ou WebP (rejeita HEIC, SVG e inválidos). */
export function validateImageFile(file: { name: string; type?: string; size?: number }): void {
  const name = file.name.trim().toLowerCase();
  const extIdx = name.lastIndexOf('.');
  const ext = extIdx >= 0 ? name.slice(extIdx) : '';
  const mime = (file.type ?? '').trim().toLowerCase();

  if (file.size !== undefined && file.size <= 0) {
    throw new UnsupportedImageFormatError(`Arquivo vazio ou corrompido: "${file.name}".`);
  }

  const mimeOk = mime !== '' && ALLOWED_IMAGE_MIME_TYPES.has(mime);
  const extOk = ext !== '' && ALLOWED_EXTENSIONS.has(ext);

  if (mime === 'image/svg+xml' || ext === '.svg') {
    throw new UnsupportedImageFormatError(
      `Formato SVG não suportado: "${file.name}". Use JPEG, PNG ou WebP.`,
    );
  }
  if (mime === 'image/heic' || mime === 'image/heif' || ext === '.heic' || ext === '.heif') {
    throw new UnsupportedImageFormatError(
      `Formato HEIC/HEIF não suportado: "${file.name}". Converta para JPEG, PNG ou WebP.`,
    );
  }
  if (!mimeOk && !extOk) {
    throw new UnsupportedImageFormatError(
      `Formato inválido: "${file.name}". Envie uma imagem JPEG, PNG ou WebP.`,
    );
  }
  if (mime !== '' && !mimeOk) {
    throw new UnsupportedImageFormatError(
      `Tipo MIME não suportado (${mime}) em "${file.name}". Use JPEG, PNG ou WebP.`,
    );
  }
}

export interface TrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  trimmed: boolean;
}

export interface TrimOptions {
  /** Tolerância máxima por canal RGB (artefatos JPEG). Padrão: 12. */
  colorTolerance?: number;
  /** Pixels com alpha <= alphaThreshold são considerados transparentes. Padrão: 5. */
  alphaThreshold?: number;
}

function rgbWithinTolerance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  tol: number,
): boolean {
  return Math.abs(r1 - r2) <= tol && Math.abs(g1 - g2) <= tol && Math.abs(b1 - b2) <= tol;
}

/**
 * Detecta bounding box de recorte automático (`auto_trim`) para bordas transparentes
 * ou de cor sólida (tolerância `ΔRGB <= 12` para artefatos JPEG).
 */
export function detectTrimBounds(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: TrimOptions = {},
): TrimBounds {
  const colorTolerance = options.colorTolerance ?? 12;
  const alphaThreshold = options.alphaThreshold ?? 5;

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    data.length < width * height * 4
  ) {
    return { x: 0, y: 0, width: Math.max(0, width || 0), height: Math.max(0, height || 0), trimmed: false };
  }

  // Consenso de 4 cantos: só recorta se ao menos 3 cantos concordarem com o fundo,
  // evitando cortes indevidos quando apenas o canto superior esquerdo coincide com a arte.
  const cornerIndices = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  const matchesPixel = (refIdx: number, idx: number): boolean => {
    const refTrans = data[refIdx + 3] <= alphaThreshold;
    const curTrans = data[idx + 3] <= alphaThreshold;
    if (refTrans && curTrans) return true;
    if (refTrans || curTrans) return false;
    return rgbWithinTolerance(
      data[idx],
      data[idx + 1],
      data[idx + 2],
      data[refIdx],
      data[refIdx + 1],
      data[refIdx + 2],
      colorTolerance,
    );
  };

  let bgRefIdx = -1;
  for (const candidate of cornerIndices) {
    let matches = 0;
    for (const other of cornerIndices) {
      if (matchesPixel(candidate, other)) matches++;
    }
    if (matches >= 3) {
      bgRefIdx = candidate;
      break;
    }
  }
  if (bgRefIdx < 0) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }

  const bgR = data[bgRefIdx];
  const bgG = data[bgRefIdx + 1];
  const bgB = data[bgRefIdx + 2];
  const bgTransparent = data[bgRefIdx + 3] <= alphaThreshold;

  const isBgPixel = (idx: number): boolean => {
    const a = data[idx + 3];
    if (a <= alphaThreshold) return true;
    if (bgTransparent) return false;
    return rgbWithinTolerance(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB, colorTolerance);
  };

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (!isBgPixel(idx)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Imagem inteira uniforme/vazia: não recorta para 0x0
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }

  const trimmedW = maxX - minX + 1;
  const trimmedH = maxY - minY + 1;
  const trimmed = minX > 0 || minY > 0 || trimmedW < width || trimmedH < height;
  return { x: minX, y: minY, width: trimmedW, height: trimmedH, trimmed };
}

export interface BlankPageOptions {
  /** Limiar de luminância branca (0–255). Padrão: 250. */
  whiteLuminance?: number;
  /** Pixels com alpha <= alphaThreshold contam como vazios. Padrão: 5. */
  alphaThreshold?: number;
  /** Fração mínima de pixels vazios/brancos (0–1). Padrão: 0.995 (99,5%). */
  minBlankRatio?: number;
}

/**
 * Heurística objetiva de folha em branco:
 * `>= 99,5%` dos pixels com luminância `>= 250` ou `alpha <= 5`.
 */
export function isBlankPage(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: BlankPageOptions = {},
): boolean {
  const whiteLuminance = options.whiteLuminance ?? 250;
  const alphaThreshold = options.alphaThreshold ?? 5;
  const minBlankRatio = options.minBlankRatio ?? 0.995;

  const totalPixels = width * height;
  if (totalPixels <= 0 || data.length < totalPixels * 4) return true;

  let blankPixels = 0;
  for (let i = 0; i < totalPixels * 4; i += 4) {
    const a = data[i + 3];
    if (a <= alphaThreshold) {
      blankPixels++;
      continue;
    }
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum >= whiteLuminance) {
      blankPixels++;
    }
  }

  return blankPixels / totalPixels >= minBlankRatio;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/**
 * Aplica ajustes de imagem em buffer RGBA puro:
 * grayscale (Rec. 601), brilho (-100..100), contraste (-100..100) e nitidez (0..100).
 */
export function applyImageAdjustments(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  adjust: ImageAdjust,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const brightOffset = (adjust.brightness / 100) * 255;
  const cVal = (adjust.contrast / 100) * 255;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (adjust.grayscale) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum;
      g = lum;
      b = lum;
    }

    if (adjust.brightness !== 0) {
      r += brightOffset;
      g += brightOffset;
      b += brightOffset;
    }

    if (adjust.contrast !== 0) {
      r = contrastFactor * (r - 128) + 128;
      g = contrastFactor * (g - 128) + 128;
      b = contrastFactor * (b - 128) + 128;
    }

    out[i] = clampByte(r);
    out[i + 1] = clampByte(g);
    out[i + 2] = clampByte(b);
    out[i + 3] = data[i + 3];
  }

  if (adjust.sharpness <= 0 || width < 3 || height < 3) {
    return out;
  }

  // Kernel leve de nitidez (unsharp 3x3 ponderado por sharpness 0..100)
  const amount = adjust.sharpness / 100;
  const sharpened = new Uint8ClampedArray(out);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const top = ((y - 1) * width + x) * 4;
      const bottom = ((y + 1) * width + x) * 4;
      const left = (y * width + (x - 1)) * 4;
      const right = (y * width + (x + 1)) * 4;

      for (let ch = 0; ch < 3; ch++) {
        const edge = 5 * out[idx + ch] - out[top + ch] - out[bottom + ch] - out[left + ch] - out[right + ch];
        sharpened[idx + ch] = clampByte(out[idx + ch] * (1 - amount) + edge * amount);
      }
    }
  }

  return sharpened;
}

/** Estado efêmero por imagem na sessão (fora do Contrato v1 e de presets #p=). */
export interface EphemeralImageState {
  crop: { x: number; y: number; width: number; height: number } | null;
  zoom: number;
  /** Coordenadas (ex.: "L2C1") restauradas manualmente pelo usuário. */
  restoredCoords: Set<string>;
}

export function createDefaultEphemeralImageState(): EphemeralImageState {
  return {
    crop: null,
    zoom: 1.45, // Equivalente a +3 cliques no zoom (+) para abertura mais nítida e ampla
    restoredCoords: new Set<string>(),
  };
}
