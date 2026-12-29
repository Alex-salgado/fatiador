import { describe, expect, it } from 'vitest';
import {
  UnsupportedImageFormatError,
  applyImageAdjustments,
  detectTrimBounds,
  isBlankPage,
  validateImageFile,
} from '../../src/engine/image-processor';

function createRgba(width: number, height: number, fill: [number, number, number, number]): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height * 4; i += 4) {
    buf[i] = fill[0];
    buf[i + 1] = fill[1];
    buf[i + 2] = fill[2];
    buf[i + 3] = fill[3];
  }
  return buf;
}

describe('Image Processor (Etapa 3)', () => {
  it('aceita JPEG/PNG/WebP e rejeita HEIC/SVG/arquivo vazio', () => {
    expect(() => validateImageFile({ name: 'foto.jpg', type: 'image/jpeg', size: 1024 })).not.toThrow();
    expect(() => validateImageFile({ name: 'cartaz.png', type: 'image/png', size: 1024 })).not.toThrow();
    expect(() => validateImageFile({ name: 'banner.webp', type: 'image/webp', size: 1024 })).not.toThrow();

    expect(() => validateImageFile({ name: 'iphone.heic', type: 'image/heic', size: 1024 })).toThrow(
      UnsupportedImageFormatError,
    );
    expect(() => validateImageFile({ name: 'vetor.svg', type: 'image/svg+xml', size: 1024 })).toThrow(
      UnsupportedImageFormatError,
    );
    expect(() => validateImageFile({ name: 'vazio.png', type: 'image/png', size: 0 })).toThrow(
      UnsupportedImageFormatError,
    );
    expect(() => validateImageFile({ name: 'doc.pdf', type: 'application/pdf', size: 1024 })).toThrow(
      UnsupportedImageFormatError,
    );
  });

  it('detectTrimBounds recorta bordas sólidas com tolerância JPEG e bordas transparentes', () => {
    const img = createRgba(6, 6, [255, 255, 255, 255]);
    // Ruído JPEG leve na borda (ΔRGB <= 12)
    img[4] = 248;
    img[5] = 250;
    img[6] = 246;
    // Bloco central 2x2 vermelho em (2,2)-(3,3)
    for (let y = 2; y <= 3; y++) {
      for (let x = 2; x <= 3; x++) {
        const idx = (y * 6 + x) * 4;
        img[idx] = 200;
        img[idx + 1] = 20;
        img[idx + 2] = 20;
      }
    }
    expect(detectTrimBounds(img, 6, 6)).toEqual({
      x: 2,
      y: 2,
      width: 2,
      height: 2,
      trimmed: true,
    });

    // Transparente
    const trans = createRgba(5, 5, [0, 0, 0, 0]);
    const center = (2 * 5 + 2) * 4;
    trans[center] = 10;
    trans[center + 1] = 20;
    trans[center + 2] = 30;
    trans[center + 3] = 255;
    expect(detectTrimBounds(trans, 5, 5)).toEqual({
      x: 2,
      y: 2,
      width: 1,
      height: 1,
      trimmed: true,
    });
  });

  it('isBlankPage respeita o limiar objetivo de 99,5% branco/transparente', () => {
    const white = createRgba(20, 20, [254, 254, 254, 255]);
    expect(isBlankPage(white, 20, 20)).toBe(true);

    // 1 pixel preto em 400 = 99,75% branco → ainda blank
    white[0] = 0;
    white[1] = 0;
    white[2] = 0;
    expect(isBlankPage(white, 20, 20)).toBe(true);

    // 3 pixels pretos em 400 = 99,25% branco → não é blank
    white[4] = 0;
    white[5] = 0;
    white[6] = 0;
    white[8] = 0;
    white[9] = 0;
    white[10] = 0;
    expect(isBlankPage(white, 20, 20)).toBe(false);
  });

  it('applyImageAdjustments aplica grayscale, brilho, contraste e nitidez', () => {
    const buf = createRgba(3, 3, [200, 100, 50, 255]);
    const gray = applyImageAdjustments(buf, 3, 3, {
      grayscale: true,
      brightness: 0,
      contrast: 0,
      sharpness: 0,
    });
    expect(gray[0]).toBe(gray[1]);
    expect(gray[1]).toBe(gray[2]);
    expect(gray[3]).toBe(255);

    const brighter = applyImageAdjustments(buf, 3, 3, {
      grayscale: false,
      brightness: 20,
      contrast: 10,
      sharpness: 0,
    });
    expect(brighter[0]).toBeGreaterThan(buf[0]);
  });

  it('detectTrimBounds exige consenso de cantos e não corta imagem sem borda uniforme (EV-055/EV-056)', () => {
    const img = createRgba(6, 6, [120, 130, 140, 255]);
    // Cada canto com uma cor diferente → sem consenso
    const setPx = (x: number, y: number, rgba: [number, number, number, number]) => {
      const i = (y * 6 + x) * 4;
      img[i] = rgba[0];
      img[i + 1] = rgba[1];
      img[i + 2] = rgba[2];
      img[i + 3] = rgba[3];
    };
    setPx(0, 0, [255, 0, 0, 255]);
    setPx(5, 0, [0, 255, 0, 255]);
    setPx(0, 5, [0, 0, 255, 255]);
    setPx(5, 5, [255, 255, 0, 255]);

    expect(detectTrimBounds(img, 6, 6)).toEqual({
      x: 0,
      y: 0,
      width: 6,
      height: 6,
      trimmed: false,
    });

    // Imagem 100% uniforme também não deve ser recortada
    const uniform = createRgba(4, 4, [245, 238, 220, 255]);
    expect(detectTrimBounds(uniform, 4, 4).trimmed).toBe(false);
  });

  it('applyImageAdjustments mantém canais RGB válidos nos extremos -100/+100 (EV-057/EV-058)', () => {
    const buf = createRgba(3, 3, [180, 90, 40, 255]);
    const minAll = applyImageAdjustments(buf, 3, 3, {
      grayscale: false,
      brightness: -100,
      contrast: -100,
      sharpness: 0,
    });
    const maxAll = applyImageAdjustments(buf, 3, 3, {
      grayscale: false,
      brightness: 100,
      contrast: 100,
      sharpness: 0,
    });
    for (let i = 0; i < buf.length; i += 4) {
      expect(minAll[i]).toBeGreaterThanOrEqual(0);
      expect(minAll[i]).toBeLessThanOrEqual(255);
      expect(maxAll[i]).toBeGreaterThanOrEqual(0);
      expect(maxAll[i]).toBeLessThanOrEqual(255);
      expect(Number.isNaN(minAll[i])).toBe(false);
      expect(Number.isNaN(maxAll[i])).toBe(false);
    }
  });
});
