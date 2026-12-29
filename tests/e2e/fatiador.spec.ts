import fs from 'node:fs';
import zlib from 'node:zlib';
import { expect, test } from '@playwright/test';

// PNG 2x2 com pixels transparentes + um pixel colorido para testar EV-012 (fundo branco limpo)
const TRANSPARENT_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8AARAwMDAwMABoBAwH5K52VAAAAAElFTkSuQmCC';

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

test.describe('Fatiador Web — E2E Crítico (Etapa 5)', () => {
  test('abre com exemplo 3x3 em 151 DPI (Ótimo), Sem referência, Numeração desmarcada e zero requisições externas', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (
        !url.startsWith('http://127.0.0.1:4173') &&
        !url.startsWith('http://localhost:4173') &&
        !url.startsWith('data:') &&
        !url.startsWith('blob:')
      ) {
        externalRequests.push(url);
      }
    });

    await page.goto('/');

    // Cabeçalho com nome do projeto e garantia de privacidade sem nuvem
    await expect(page.locator('.brand h1')).toHaveText('Fatiador Web do Alex');
    await expect(page.locator('.privacy-badge')).toContainText('100% no seu navegador');
    await expect(page.locator('.privacy-note')).toContainText('não são enviadas nem salvas na nuvem');

    // Exemplo interativo carregado sem tela vazia em 3×3 (9 folhas) e selo verde Ótimo
    await expect(page.locator('.badge-sample')).toHaveText('Exemplo interativo');
    await expect(page.locator('.stage-toolbar')).toContainText('3×3 (9 folhas)');
    await expect(page.locator('.dpi-badge.dpi-otimo')).toContainText('Ótimo');
    await expect(page.locator('.tile-label').first()).toHaveText('1/9');

    // Padrão Sem referência na abertura
    const silSelect = page.locator('.stage-toolbar select');
    await expect(silSelect).toHaveValue('none');

    // Numeração desmarcada por padrão e Modo Simples limpo (sem Gerenciar / QR)
    const numCheckbox = page.locator('label', { hasText: 'Numeração' }).locator('input[type="checkbox"]');
    await expect(numCheckbox).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Gerenciar / QR' })).toHaveCount(0);

    // Zero requisições externas (EV-006)
    expect(externalRequests).toEqual([]);
  });

  test('substitui por PNG transparente, gera PDF limpo sem L1C1 e exibe Cartão Pós-PDF (EV-004/EV-012/EV-061/EV-062)', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.badge-sample')).toBeVisible();

    // Sobe PNG transparente no lugar do exemplo
    const fileInput = page.locator('#fatiador-simple-file-input');
    await fileInput.setInputFiles({
      name: 'arte-transparente.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TRANSPARENT_PNG_BASE64, 'base64'),
    });

    await expect(page.locator('.badge-sample')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ver exemplo' })).toBeVisible();

    // Gera PDF e valida arquivo baixado
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Gerar PDF' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('arte-transparente.pdf');

    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (filePath) {
      const bytes = fs.readFileSync(filePath);
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('%PDF');
      // Numeração desmarcada por padrão → sem L1C1 no PDF
      expect(extractPdfStreamsText(bytes)).not.toContain('L1C1');
    }

    // Cartão de Sucesso Pós-PDF visível
    await expect(page.locator('.post-pdf-card')).toBeVisible();
    await expect(page.locator('.post-pdf-card')).toContainText('PDF pronto para imprimir');
  });

  test('alternar para Modo Lote descarta exemplo e restaura grid 2x2 quando não editado (RF06)', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.badge-sample')).toBeVisible();

    await page.getByRole('button', { name: 'Modo Lote / Avançado' }).click();
    await expect(page.locator('.badge-sample')).toHaveCount(0);
    await expect(page.locator('.preview-empty')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gerenciar / QR' })).toBeVisible();
    await expect(page.locator('.grid-chips .btn-active')).toHaveText('2×2');
  });

  test('Compartilhar resumo alterna 4:5 e 9:16 e modais fecham com Escape e backdrop (EV-097/EV-101/EV-102)', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('.badge-sample')).toBeVisible();

    // Abre modal Compartilhar resumo
    await page.getByRole('button', { name: /Compartilhar resumo/ }).click();
    const shareModal = page.locator('#fatiador-share-card-modal');
    await expect(shareModal).toBeVisible();
    await expect(shareModal.locator('h2')).toContainText('Compartilhar (WhatsApp / Instagram Stories)');
    await expect(shareModal.locator('select')).toHaveValue('none');

    // Alterna WhatsApp (4:5) → Stories (9:16)
    const canvas = shareModal.locator('canvas.share-card-canvas');
    await expect(canvas).toHaveAttribute('width', '1080');
    await expect(canvas).toHaveAttribute('height', '1350');
    await shareModal.getByRole('button', { name: 'Stories (9:16)' }).click();
    await expect(canvas).toHaveAttribute('height', '1920');

    // Fecha com Escape
    await page.keyboard.press('Escape');
    await expect(shareModal).toHaveCount(0);

    // Manual abre e fecha com Escape
    await page.getByRole('button', { name: /Manual/ }).click();
    await expect(page.locator('#fatiador-manual-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#fatiador-manual-modal')).toHaveCount(0);

    // Presets (no Modo Lote) abre e fecha clicando no backdrop
    await page.getByRole('button', { name: 'Modo Lote / Avançado' }).click();
    await page.getByRole('button', { name: 'Gerenciar / QR' }).click();
    const presetsBackdrop = page.locator('.modal-backdrop');
    await expect(presetsBackdrop).toBeVisible();
    await presetsBackdrop.click({ position: { x: 5, y: 5 } });
    await expect(presetsBackdrop).toHaveCount(0);
  });

  test('layout responsivo sem overflow horizontal em desktop 1366x768 e mobile 375x812 (EV-008/EV-009)', async ({
    page,
  }) => {
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await expect(page.locator('.badge-sample')).toBeVisible();
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      expect(hasHorizontalOverflow).toBe(false);
    }
  });

  test('preserva aviso de #p= inválido após carregar exemplo, limpa pós-PDF ao trocar modo e protege foto em upload inválido', async ({
    page,
  }) => {
    // 1. EV-095: #p= inválido deve manter o aviso visível mesmo após o exemplo carregar
    await page.goto('/#p=invalido123');
    await expect(page.locator('.badge-sample')).toBeVisible();
    await expect(page.locator('.notice-warn')).toContainText('inválido ou corrompido');

    // 2. Upload de SVG inválido não apaga o exemplo/imagem atual
    const fileInput = page.locator('#fatiador-simple-file-input');
    await fileInput.setInputFiles({
      name: 'vetor.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf-8'),
    });
    await expect(page.locator('.badge-sample')).toBeVisible();
    await expect(page.locator('.notice-warn')).toContainText('SVG não suportado');

    // 3. Gerar PDF no Simples e alternar para Modo Lote não vaza o card Pós-PDF
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Gerar PDF' }).click();
    await downloadPromise;
    await expect(page.locator('.post-pdf-card')).toBeVisible();

    await page.getByRole('button', { name: 'Modo Lote / Avançado' }).click();
    await expect(page.locator('.post-pdf-card')).toHaveCount(0);
    await expect(page.locator('.preview-empty')).toBeVisible();
  });
});
