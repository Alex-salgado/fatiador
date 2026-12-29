import { describe, expect, it } from 'vitest';
import {
  QR_MAX_URL_BYTES,
  decodePortablePresets,
  encodePortablePresets,
} from '../../src/contract/portability';
import {
  BUILT_IN_PRESETS,
  PresetStore,
  type StorageLike,
} from '../../src/contract/presets';
import { createSafeDefaultContract, mergeContractPatch } from '../../src/contract/schema';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Presets & Portability (Etapa 4)', () => {
  it('expõe os 3 presets de fábrica e mantém abertura segura mesmo com Última usada', () => {
    const storage = createMemoryStorage();
    const store = new PresetStore(storage);
    const names = BUILT_IN_PRESETS.map((p) => p.name);
    expect(names).toEqual(['Cartaz Porta', 'Painel Parede 150 cm', 'Pôster Rápido']);
    expect(BUILT_IN_PRESETS.every((p) => p.contract.marks.page_numbers === false)).toBe(true);

    const giant = mergeContractPatch(createSafeDefaultContract(), {
      paper: 'A3',
      sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 300 },
    });
    store.recordLastUsed(giant);

    const reopened = new PresetStore(storage);
    expect(reopened.getSafeOpeningContract()).toEqual(createSafeDefaultContract());
    expect(reopened.getState().lastUsed?.paper).toBe('A3');
  });

  it('faz round-trip em #p= e código FAT1: e rejeita payload inválido/corrompido', () => {
    const custom = mergeContractPatch(createSafeDefaultContract(), {
      paper: 'A3',
      orientation: 'landscape',
      overlap_mm: 12,
      image_adjust: { grayscale: true },
    });

    const exported = encodePortablePresets(
      [{ name: 'Meu Banner', contract: custom }],
      'https://alex.github.io/fatiador/',
    );
    expect(exported.qrAvailable).toBe(true);
    expect(exported.urlByteLength).toBeLessThanOrEqual(QR_MAX_URL_BYTES);

    const fromUrl = decodePortablePresets(exported.shareUrl);
    const fromCode = decodePortablePresets(exported.shareCode);
    expect(fromUrl.presets[0].name).toBe('Meu Banner');
    expect(fromCode.presets[0].contract).toEqual(custom);

    expect(() => decodePortablePresets('FAT1:!!!invalido!!!')).toThrow();
    expect(() => decodePortablePresets('#p=')).toThrow();

    // Versão desconhecida deve falhar
    const badVersion = Buffer.from(JSON.stringify({ v: 99, presets: [] })).toString('base64url');
    expect(() => decodePortablePresets(`#p=${badVersion}`)).toThrow();
  });

  it('desabilita QR Code acima de 1536 bytes UTF-8 na URL #p=...', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      name: `Preset Escolar Muito Longo Número ${i + 1}`,
      contract: createSafeDefaultContract(),
    }));
    const exported = encodePortablePresets(many, 'https://alex.github.io/fatiador/');
    expect(exported.urlByteLength).toBeGreaterThan(QR_MAX_URL_BYTES);
    expect(exported.qrAvailable).toBe(false);
    expect(exported.qrReason).toMatch(/1536 bytes/);
  });

  it('mescla presets com sufixo (importado) em colisões e faz fallback se localStorage falhar', () => {
    const store = new PresetStore(createMemoryStorage());
    store.saveUserPreset('Cartaz Escola', createSafeDefaultContract());

    const added = store.mergeImportedPresets([
      { name: 'Cartaz Escola', contract: createSafeDefaultContract() },
      { name: 'Cartaz Porta', contract: createSafeDefaultContract() },
      { name: 'Cartaz Escola', contract: createSafeDefaultContract() },
    ]);
    expect(added.map((p) => p.name)).toEqual([
      'Cartaz Escola (importado)',
      'Cartaz Porta (importado)',
      'Cartaz Escola (importado 2)',
    ]);

    // localStorage que sempre lança erro (cheio/bloqueado)
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const fallbackStore = new PresetStore(broken);
    expect(fallbackStore.getState().warning).toBeTruthy();
    const saved = fallbackStore.saveUserPreset('Em memória', createSafeDefaultContract());
    expect(saved.name).toBe('Em memória');
    expect(fallbackStore.getState().storageAvailable).toBe(false);
  });

  it('trunca nomes acima de 80 caracteres (inclusive após sufixo importado) e rejeita entrada > 64 KB', () => {
    const store = new PresetStore(createMemoryStorage());
    const longName = 'A'.repeat(95);
    const saved = store.saveUserPreset(longName, createSafeDefaultContract());
    expect(saved.name.length).toBeLessThanOrEqual(80);

    const imported = store.mergeImportedPresets([
      { name: saved.name, contract: createSafeDefaultContract() },
    ]);
    expect(imported[0].name.length).toBeLessThanOrEqual(80);
    expect(imported[0].name.endsWith('(importado)')).toBe(true);

    // Deve continuar codificável sem ZodError
    const exp = encodePortablePresets([{ name: imported[0].name, contract: imported[0].contract }]);
    expect(exp.shareCode.startsWith('FAT1:')).toBe(true);

    // Payload gigante > 64 KB deve ser rejeitado antes de decodificar
    expect(() => decodePortablePresets(`FAT1:${'A'.repeat(70000)}`)).toThrow(/64 KB/);
  });

  it('rejeita URL com #p= contendo lixo ou JSON inválido (EV-095)', () => {
    expect(() => decodePortablePresets('https://alex.github.io/fatiador/#p=invalido123')).toThrow();
    expect(() => decodePortablePresets('#p=lixo-nao-base64-valido!')).toThrow();
    const badJson = Buffer.from('{nao-json').toString('base64url');
    expect(() => decodePortablePresets(`#p=${badJson}`)).toThrow();
  });
});
