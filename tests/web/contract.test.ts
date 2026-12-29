import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONTRACT_LIMITS,
  ContractPatchSchema,
  ContractV1Schema,
  SAFE_DEFAULT_CONTRACT,
  createSafeDefaultContract,
  mergeContractPatch,
} from '../../src/contract/schema';

describe('Contract v1 (TypeScript / zod)', () => {
  it('usa o estado oficial de abertura segura (grid 2x2, A4 retrato)', () => {
    const def = createSafeDefaultContract();
    expect(def).toEqual(SAFE_DEFAULT_CONTRACT);
    expect(def.schema_version).toBe(1);
    expect(def.paper).toBe('A4');
    expect(def.orientation).toBe('portrait');
    expect(def.sizing).toEqual({
      mode: 'grid',
      anchor: 'max_side',
      value_cm: null,
      grid_cols: 2,
      grid_rows: 2,
      max_sheets: null,
    });
    expect(def.fit_mode).toBe('contain');
    expect(def.overlap_mm).toBe(10);
    expect(def.marks.page_numbers).toBe(false);
    expect(def.skip_blank_pages).toBe(true);
    expect(() => ContractV1Schema.parse(def)).not.toThrow();
  });

  it('rejeita overlap_mm fora de [1, 15] estritamente (sem clamping)', () => {
    const base = createSafeDefaultContract();
    expect(() => ContractV1Schema.parse({ ...base, overlap_mm: 0 })).toThrow();
    expect(() => ContractV1Schema.parse({ ...base, overlap_mm: 0.9 })).toThrow();
    expect(() => ContractV1Schema.parse({ ...base, overlap_mm: 15.1 })).toThrow();
    expect(() => ContractV1Schema.parse({ ...base, overlap_mm: 30 })).toThrow();
    expect(() => ContractPatchSchema.parse({ overlap_mm: 30 })).toThrow();

    expect(ContractV1Schema.parse({ ...base, overlap_mm: CONTRACT_LIMITS.overlapMm.min }).overlap_mm).toBe(1);
    expect(ContractV1Schema.parse({ ...base, overlap_mm: CONTRACT_LIMITS.overlapMm.max }).overlap_mm).toBe(15);
  });

  it('valida invariantes condicionais de sizing por mode', () => {
    const base = createSafeDefaultContract();

    // grid válido, mas com value_cm não nulo deve falhar
    expect(() =>
      ContractV1Schema.parse({
        ...base,
        sizing: { ...base.sizing, mode: 'grid', value_cm: 100 },
      }),
    ).toThrow();

    // physical_cm sem value_cm deve falhar
    expect(() =>
      ContractV1Schema.parse({
        ...base,
        sizing: {
          mode: 'physical_cm',
          anchor: 'max_side',
          value_cm: null,
          grid_cols: null,
          grid_rows: null,
          max_sheets: null,
        },
      }),
    ).toThrow();

    // max_sheets com grid_cols preenchido deve falhar
    expect(() =>
      ContractV1Schema.parse({
        ...base,
        sizing: {
          mode: 'max_sheets',
          anchor: 'max_side',
          value_cm: null,
          grid_cols: 2,
          grid_rows: null,
          max_sheets: 6,
        },
      }),
    ).toThrow();
  });

  it('mergeContractPatch limpa campos de modos inativos ao trocar sizing.mode', () => {
    const base = createSafeDefaultContract();

    const physical = mergeContractPatch(base, {
      sizing: { mode: 'physical_cm', anchor: 'width', value_cm: 150 },
      overlap_mm: 12,
    });
    expect(physical.sizing).toEqual({
      mode: 'physical_cm',
      anchor: 'width',
      value_cm: 150,
      grid_cols: null,
      grid_rows: null,
      max_sheets: null,
    });
    expect(physical.overlap_mm).toBe(12);

    const limited = mergeContractPatch(physical, {
      sizing: { mode: 'max_sheets', max_sheets: 8 },
    });
    expect(limited.sizing).toEqual({
      mode: 'max_sheets',
      anchor: 'width',
      value_cm: null,
      grid_cols: null,
      grid_rows: null,
      max_sheets: 8,
    });
  });

  it('rejeita campos extras e mantém paridade com schemas/contract_v1.schema.json', () => {
    const schemaPath = path.resolve(process.cwd(), 'schemas', 'contract_v1.schema.json');
    const jsonSchema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));

    expect(jsonSchema.properties.schema_version.const).toBe(1);
    expect(jsonSchema.properties.overlap_mm.minimum).toBe(CONTRACT_LIMITS.overlapMm.min);
    expect(jsonSchema.properties.overlap_mm.maximum).toBe(CONTRACT_LIMITS.overlapMm.max);
    expect(jsonSchema.properties.sizing.properties.grid_cols.default).toBe(2);
    expect(jsonSchema.properties.sizing.properties.grid_rows.default).toBe(2);
    expect(jsonSchema.properties.sizing.properties.mode.default).toBe('grid');
    expect(jsonSchema.properties.marks.properties.page_numbers.default).toBe(false);

    expect(() =>
      ContractV1Schema.parse({ ...createSafeDefaultContract(), extra_field: true }),
    ).toThrow();
  });
});
