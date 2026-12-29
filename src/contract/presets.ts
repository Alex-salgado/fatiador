import {
  ContractV1Schema,
  createSafeDefaultContract,
  mergeContractPatch,
  type ContractV1,
} from './schema';

export interface PresetItem {
  id: string;
  name: string;
  builtIn: boolean;
  contract: ContractV1;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PresetStoreState {
  presets: PresetItem[];
  lastUsed: ContractV1 | null;
  storageAvailable: boolean;
  warning: string | null;
}

const STORAGE_KEY_PRESETS = 'fatiador.presets.v1';
const STORAGE_KEY_LAST_USED = 'fatiador.last_used.v1';
export const MAX_PRESET_NAME_LEN = 80;

function fitPresetName(base: string, suffix = ''): string {
  const maxBase = Math.max(1, MAX_PRESET_NAME_LEN - suffix.length);
  return `${base.slice(0, maxBase).trimEnd()}${suffix}`;
}

const BASE = createSafeDefaultContract();

/** 3 presets de fábrica imutáveis (T4.1). */
export const BUILT_IN_PRESETS: readonly PresetItem[] = Object.freeze([
  Object.freeze({
    id: 'builtin-cartaz-porta',
    name: 'Cartaz Porta',
    builtIn: true,
    contract: Object.freeze(
      mergeContractPatch(BASE, {
        paper: 'A4',
        orientation: 'portrait',
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 120 },
        fit_mode: 'contain',
        overlap_mm: 10,
        skip_blank_pages: true,
      }),
    ),
  }),
  Object.freeze({
    id: 'builtin-painel-parede-150',
    name: 'Painel Parede 150 cm',
    builtIn: true,
    contract: Object.freeze(
      mergeContractPatch(BASE, {
        paper: 'A4',
        orientation: 'portrait',
        sizing: { mode: 'physical_cm', anchor: 'max_side', value_cm: 150 },
        fit_mode: 'contain',
        overlap_mm: 10,
        skip_blank_pages: true,
      }),
    ),
  }),
  Object.freeze({
    id: 'builtin-poster-rapido',
    name: 'Pôster Rápido',
    builtIn: true,
    contract: Object.freeze(
      mergeContractPatch(BASE, {
        paper: 'A4',
        orientation: 'portrait',
        sizing: { mode: 'grid', grid_cols: 2, grid_rows: 2 },
        fit_mode: 'contain',
        overlap_mm: 10,
        skip_blank_pages: true,
      }),
    ),
  }),
]);

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function cloneContract(c: ContractV1): ContractV1 {
  return {
    ...c,
    sizing: { ...c.sizing },
    marks: { ...c.marks },
    image_adjust: { ...c.image_adjust },
  };
}

function uniqueId(prefix = 'user'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export class PresetStore {
  private storage: StorageLike | null;
  private userPresets: PresetItem[] = [];
  private lastUsed: ContractV1 | null = null;
  private storageAvailable = true;
  private warning: string | null = null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
  }

  /** Abertura segura: sempre retorna o padrão 2x2 A4 retrato (ignora "Última usada"). */
  getSafeOpeningContract(): ContractV1 {
    return createSafeDefaultContract();
  }

  getState(): PresetStoreState {
    return {
      presets: [
        ...BUILT_IN_PRESETS.map((p) => ({ ...p, contract: cloneContract(p.contract) })),
        ...this.userPresets.map((p) => ({ ...p, contract: cloneContract(p.contract) })),
      ],
      lastUsed: this.lastUsed ? cloneContract(this.lastUsed) : null,
      storageAvailable: this.storageAvailable,
      warning: this.warning,
    };
  }

  listUserPresets(): PresetItem[] {
    return this.userPresets.map((p) => ({ ...p, contract: cloneContract(p.contract) }));
  }

  saveUserPreset(name: string, contract: ContractV1): PresetItem {
    const cleanName = fitPresetName(name.trim());
    if (!cleanName) {
      throw new Error('Informe um nome para o preset.');
    }
    const valid = ContractV1Schema.parse(contract);
    const item: PresetItem = {
      id: uniqueId('preset'),
      name: cleanName,
      builtIn: false,
      contract: valid,
    };
    this.userPresets.push(item);
    this.persistPresets();
    return { ...item, contract: cloneContract(valid) };
  }

  deleteUserPreset(id: string): boolean {
    const before = this.userPresets.length;
    this.userPresets = this.userPresets.filter((p) => p.id !== id);
    if (this.userPresets.length === before) return false;
    this.persistPresets();
    return true;
  }

  recordLastUsed(contract: ContractV1): void {
    const valid = ContractV1Schema.parse(contract);
    this.lastUsed = valid;
    if (!this.storage) {
      this.storageAvailable = false;
      this.warning = 'Armazenamento local indisponível: presets salvos apenas nesta sessão.';
      return;
    }
    try {
      this.storage.setItem(STORAGE_KEY_LAST_USED, JSON.stringify(valid));
      this.storageAvailable = true;
    } catch {
      this.storageAvailable = false;
      this.warning = 'Não foi possível salvar em localStorage (cheio ou bloqueado). Usando memória.';
    }
  }

  /** Mescla presets importados preservando os existentes e renomeando colisões. */
  mergeImportedPresets(incoming: Array<{ name: string; contract: ContractV1 }>): PresetItem[] {
    const usedNames = new Set(
      [...BUILT_IN_PRESETS, ...this.userPresets].map((p) => p.name.trim().toLowerCase()),
    );
    const added: PresetItem[] = [];

    for (const raw of incoming) {
      const validContract = ContractV1Schema.parse(raw.contract);
      const baseName = fitPresetName(raw.name.trim() || 'Preset importado');
      let finalName = baseName;

      if (usedNames.has(finalName.toLowerCase())) {
        finalName = fitPresetName(baseName, ' (importado)');
        let counter = 2;
        while (usedNames.has(finalName.toLowerCase())) {
          finalName = fitPresetName(baseName, ` (importado ${counter})`);
          counter++;
        }
      }

      usedNames.add(finalName.toLowerCase());
      const item: PresetItem = {
        id: uniqueId('imp'),
        name: finalName,
        builtIn: false,
        contract: validContract,
      };
      this.userPresets.push(item);
      added.push({ ...item, contract: cloneContract(validContract) });
    }

    this.persistPresets();
    return added;
  }

  private load(): void {
    if (!this.storage) {
      this.storageAvailable = false;
      this.warning = 'Armazenamento local indisponível: presets salvos apenas nesta sessão.';
      return;
    }
    try {
      const rawPresets = this.storage.getItem(STORAGE_KEY_PRESETS);
      if (rawPresets) {
        const parsed = JSON.parse(rawPresets);
        if (Array.isArray(parsed)) {
          const validList: PresetItem[] = [];
          for (const entry of parsed) {
            if (!entry || typeof entry !== 'object') continue;
            const c = ContractV1Schema.safeParse((entry as { contract?: unknown }).contract);
            const name = String((entry as { name?: unknown }).name ?? '').trim();
            const id = String((entry as { id?: unknown }).id ?? '').trim() || uniqueId('preset');
            if (c.success && name) {
              validList.push({ id, name, builtIn: false, contract: c.data });
            }
          }
          this.userPresets = validList;
        } else {
          this.warning = 'Dados antigos de presets corrompidos foram ignorados com segurança.';
        }
      }
    } catch {
      this.userPresets = [];
      this.warning = 'Dados salvos em localStorage estavam corrompidos e foram ignorados.';
    }

    try {
      const rawLast = this.storage.getItem(STORAGE_KEY_LAST_USED);
      if (rawLast) {
        const parsed = JSON.parse(rawLast);
        const c = ContractV1Schema.safeParse(parsed);
        if (c.success) {
          this.lastUsed = c.data;
        }
      }
    } catch {
      this.lastUsed = null;
    }
  }

  private persistPresets(): void {
    if (!this.storage) {
      this.storageAvailable = false;
      this.warning = 'Armazenamento local indisponível: presets salvos apenas nesta sessão.';
      return;
    }
    try {
      this.storage.setItem(STORAGE_KEY_PRESETS, JSON.stringify(this.userPresets));
      this.storageAvailable = true;
    } catch {
      this.storageAvailable = false;
      this.warning = 'Não foi possível salvar em localStorage (cheio ou bloqueado). Usando memória.';
    }
  }
}
