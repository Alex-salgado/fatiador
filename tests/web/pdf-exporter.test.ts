import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { createSafeDefaultContract, mergeContractPatch } from '../../src/contract/schema';
import {
  exportBatchToPdf,
  type ExportImageItem,
} from '../../src/engine/pdf-exporter';

// PNG 1x1 válido mínimo para testes offline com jsPDF
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeItem(
  id: string,
  name: string,
  overrides: Partial<ExportImageItem> = {},
): ExportImageItem {
  return {
    id,
    name,
    widthPx: 1000,
    heightPx: 1000,
    contract: createSafeDefaultContract(),
    renderTile: () => ({
      dataUrl: TINY_PNG,
      format: 'PNG',
      estimatedBytes: 1024,
      isBlank: false,
    }),
    ...overrides,
  };
}

describe('PDF Exporter (Etapa 3)', () => {
  it('pula folhas em branco e libera recursos sequencialmente no lote', async () => {
    const order: string[] = [];
    const releaseA = vi.fn(() => order.push('release-a'));
    const releaseB = vi.fn(() => order.push('release-b'));

    const itemA = makeItem('a', 'Cartaz A.png', {
      renderTile: (tile) => {
        order.push(`render-a-${tile.coordinate}`);
        return {
          dataUrl: TINY_PNG,
          format: 'PNG',
          estimatedBytes: 1024,
          isBlank: tile.coordinate === 'L1C2', // 1 folha em branco pulada
        };
      },
      releaseResources: releaseA,
    });
    const itemB = makeItem('b', 'Cartaz B.png', {
      renderTile: (tile) => {
        order.push(`render-b-${tile.coordinate}`);
        return {
          dataUrl: TINY_PNG,
          format: 'PNG',
          estimatedBytes: 1024,
          isBlank: false,
        };
      },
      releaseResources: releaseB,
    });

    const result = await exportBatchToPdf([itemA, itemB], { mode: 'single_merged' });
    expect(result.artifacts).toHaveLength(1);
    expect(result.totalPages).toBe(7); // 3 (A) + 4 (B)
    expect(result.totalSkippedBlanks).toBe(1);
    expect(result.splitApplied).toBe(false);
    expect(releaseA).toHaveBeenCalledTimes(1);
    expect(releaseB).toHaveBeenCalledTimes(1);
    expect(order.indexOf('release-a')).toBeLessThan(order.indexOf('render-b-L1C1'));
  });

  it('guarda contra PDF de 0 páginas quando 100% das folhas são brancas', async () => {
    const item = makeItem('all-blank', 'Branco.png', {
      renderTile: () => ({
        dataUrl: TINY_PNG,
        format: 'PNG',
        estimatedBytes: 512,
        isBlank: true,
      }),
    });

    const result = await exportBatchToPdf([item], { mode: 'single_merged' });
    expect(result.artifacts).toHaveLength(1);
    expect(result.artifacts[0].pageCount).toBe(1);
    expect(result.artifacts[0].keptFallbackPage).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('divide automaticamente em parte-1.pdf e parte-2.pdf por limiar de bytes ou páginas', async () => {
    const itemBig = makeItem('big', 'Grande.png', {
      contract: mergeContractPatch(createSafeDefaultContract(), {
        sizing: { mode: 'grid', grid_cols: 2, grid_rows: 3 }, // 6 páginas
      }),
      renderTile: () => ({
        dataUrl: TINY_PNG,
        format: 'PNG',
        estimatedBytes: 4000,
        isBlank: false,
      }),
    });

    // Limiar baixo (10.000 bytes) força divisão em partes
    const byBytes = await exportBatchToPdf([itemBig], {
      mode: 'single_merged',
      maxBytes: 10000,
      maxPages: 40,
    });
    expect(byBytes.splitApplied).toBe(true);
    expect(byBytes.artifacts.length).toBeGreaterThan(1);
    expect(byBytes.artifacts[0].fileName).toMatch(/-parte-1\.pdf$/);
    expect(byBytes.artifacts[1].fileName).toMatch(/-parte-2\.pdf$/);

    // Limiar de páginas (4 páginas) força divisão de 6 em 4 + 2
    const byPages = await exportBatchToPdf([itemBig], {
      mode: 'single_merged',
      maxBytes: 80 * 1024 * 1024,
      maxPages: 4,
    });
    expect(byPages.splitApplied).toBe(true);
    expect(byPages.artifacts.map((a) => a.pageCount)).toEqual([4, 2]);
  });

  it('exporta 1 PDF por imagem no modo per_image', async () => {
    const res = await exportBatchToPdf(
      [makeItem('1', 'Um.png'), makeItem('2', 'Dois.png')],
      { mode: 'per_image' },
    );
    expect(res.artifacts).toHaveLength(2);
    expect(res.artifacts.map((a) => a.fileName)).toEqual(['um.pdf', 'dois.pdf']);
    expect(res.totalPages).toBe(8);
  });

function extractPdfStreamsText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const markerStart = Buffer.from('stream\n');
  const markerEnd = Buffer.from('\nendstream');
  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < raw.length) {
    const startIdx = raw.indexOf(markerStart, cursor);
    if (startIdx < 0) break;
    const dataStart = startIdx + markerStart.length;
    const endIdx = raw.indexOf(markerEnd, dataStart);
    if (endIdx < 0) break;
    const slice = raw.subarray(dataStart, endIdx);
    try {
      chunks.push(zlib.inflateSync(slice).toString('latin1'));
    } catch {
      chunks.push(slice.toString('latin1'));
    }
    cursor = endIdx + markerEnd.length;
  }
  return chunks.join('\n');
}

  it('não desenha numeração L1C1 no PDF com o contrato padrão (page_numbers: false) e desenha quando true', async () => {
    const withoutNumbers = await exportBatchToPdf([makeItem('no-num', 'Limpo.png')], {
      mode: 'single_merged',
    });
    expect(extractPdfStreamsText(withoutNumbers.artifacts[0].bytes)).not.toContain('L1C1');

    const withNumbersItem = makeItem('with-num', 'Numerado.png', {
      contract: mergeContractPatch(createSafeDefaultContract(), {
        marks: { page_numbers: true },
      }),
    });
    const withNumbers = await exportBatchToPdf([withNumbersItem], { mode: 'single_merged' });
    expect(extractPdfStreamsText(withNumbers.artifacts[0].bytes)).toContain('L1C1');
  });

  it('sanitiza nomes de arquivo com acentos, espaços e símbolos especiais (EV-072)', async () => {
    const res = await exportBatchToPdf([makeItem('spec', 'Mural Criança #1 (Final)!.png')], {
      mode: 'per_image',
    });
    expect(res.artifacts[0].fileName).toBe('mural-crianca-1-final.pdf');

    const onlySymbols = await exportBatchToPdf([makeItem('sym', '@@@.png')], {
      mode: 'per_image',
    });
    expect(onlySymbols.artifacts[0].fileName).toBe('fatiado.pdf');
  });
});
