import { z } from 'zod';

/** Limites oficiais do Contrato v1 — sem clamping silencioso. */
export const CONTRACT_LIMITS = {
  schemaVersion: 1,
  overlapMm: { min: 1, max: 15 },
  valueCm: { min: 10, max: 600 },
  grid: { min: 1, max: 20 },
  maxSheets: { min: 1, max: 100 },
  brightness: { min: -100, max: 100 },
  contrast: { min: -100, max: 100 },
  sharpness: { min: 0, max: 100 },
} as const;

export const PaperSchema = z.enum(['A4', 'A3']);
export const OrientationSchema = z.enum(['portrait', 'landscape']);
export const SizingModeSchema = z.enum(['physical_cm', 'max_sheets', 'grid']);
export const AnchorSchema = z.enum(['max_side', 'width']);
export const FitModeSchema = z.enum(['contain', 'cover']);

export const MarksSchema = z
  .object({
    crop_marks: z.boolean(),
    guide_lines: z.boolean(),
    page_numbers: z.boolean(),
  })
  .strict();

export const ImageAdjustSchema = z
  .object({
    grayscale: z.boolean(),
    brightness: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.brightness.min)
      .max(CONTRACT_LIMITS.brightness.max),
    contrast: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.contrast.min)
      .max(CONTRACT_LIMITS.contrast.max),
    sharpness: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.sharpness.min)
      .max(CONTRACT_LIMITS.sharpness.max),
  })
  .strict();

const SizingBaseSchema = z
  .object({
    mode: SizingModeSchema,
    anchor: AnchorSchema,
    value_cm: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.valueCm.min)
      .max(CONTRACT_LIMITS.valueCm.max)
      .nullable(),
    grid_cols: z
      .number()
      .int()
      .min(CONTRACT_LIMITS.grid.min)
      .max(CONTRACT_LIMITS.grid.max)
      .nullable(),
    grid_rows: z
      .number()
      .int()
      .min(CONTRACT_LIMITS.grid.min)
      .max(CONTRACT_LIMITS.grid.max)
      .nullable(),
    max_sheets: z
      .number()
      .int()
      .min(CONTRACT_LIMITS.maxSheets.min)
      .max(CONTRACT_LIMITS.maxSheets.max)
      .nullable(),
  })
  .strict();

/** Valida invariantes condicionais de sizing conforme mode (A02). */
export const SizingSchema = SizingBaseSchema.superRefine((sizing, ctx) => {
  if (sizing.mode === 'physical_cm') {
    if (sizing.value_cm === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value_cm'],
        message: 'mode "physical_cm" exige value_cm preenchido (10–600).',
      });
    }
    if (sizing.grid_cols !== null || sizing.grid_rows !== null || sizing.max_sheets !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mode'],
        message: 'mode "physical_cm" exige grid_cols, grid_rows e max_sheets como null.',
      });
    }
  } else if (sizing.mode === 'grid') {
    if (sizing.grid_cols === null || sizing.grid_rows === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['grid_cols'],
        message: 'mode "grid" exige grid_cols e grid_rows preenchidos (1–20).',
      });
    }
    if (sizing.value_cm !== null || sizing.max_sheets !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mode'],
        message: 'mode "grid" exige value_cm e max_sheets como null.',
      });
    }
  } else if (sizing.mode === 'max_sheets') {
    if (sizing.max_sheets === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['max_sheets'],
        message: 'mode "max_sheets" exige max_sheets preenchido (1–100).',
      });
    }
    if (sizing.value_cm !== null || sizing.grid_cols !== null || sizing.grid_rows !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mode'],
        message: 'mode "max_sheets" exige value_cm, grid_cols e grid_rows como null.',
      });
    }
  }
});

/** Contrato v1 completo — validação estrita sem clamping silencioso. */
export const ContractV1Schema = z
  .object({
    schema_version: z.literal(1),
    paper: PaperSchema,
    orientation: OrientationSchema,
    sizing: SizingSchema,
    fit_mode: FitModeSchema,
    auto_trim: z.boolean(),
    overlap_mm: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.overlapMm.min)
      .max(CONTRACT_LIMITS.overlapMm.max),
    marks: MarksSchema,
    image_adjust: ImageAdjustSchema,
    skip_blank_pages: z.boolean(),
  })
  .strict();

/** Patch parcial usado por NLU / Evals / overrides rápidos. */
export const ContractPatchSchema = z
  .object({
    paper: PaperSchema.optional(),
    orientation: OrientationSchema.optional(),
    sizing: SizingBaseSchema.partial().optional(),
    fit_mode: FitModeSchema.optional(),
    auto_trim: z.boolean().optional(),
    overlap_mm: z
      .number()
      .finite()
      .min(CONTRACT_LIMITS.overlapMm.min)
      .max(CONTRACT_LIMITS.overlapMm.max)
      .optional(),
    marks: MarksSchema.partial().optional(),
    image_adjust: ImageAdjustSchema.partial().optional(),
    skip_blank_pages: z.boolean().optional(),
  })
  .strict();

export type Paper = z.infer<typeof PaperSchema>;
export type Orientation = z.infer<typeof OrientationSchema>;
export type SizingMode = z.infer<typeof SizingModeSchema>;
export type Anchor = z.infer<typeof AnchorSchema>;
export type FitMode = z.infer<typeof FitModeSchema>;
export type Marks = z.infer<typeof MarksSchema>;
export type ImageAdjust = z.infer<typeof ImageAdjustSchema>;
export type Sizing = z.infer<typeof SizingSchema>;
export type ContractV1 = z.infer<typeof ContractV1Schema>;
export type ContractPatch = z.infer<typeof ContractPatchSchema>;

/** Estado inicial oficial (abertura segura): grid 2x2 em A4 retrato. */
export const SAFE_DEFAULT_CONTRACT: Readonly<ContractV1> = Object.freeze({
  schema_version: 1,
  paper: 'A4',
  orientation: 'portrait',
  sizing: Object.freeze({
    mode: 'grid',
    anchor: 'max_side',
    value_cm: null,
    grid_cols: 2,
    grid_rows: 2,
    max_sheets: null,
  }),
  fit_mode: 'contain',
  auto_trim: false,
  overlap_mm: 10,
  marks: Object.freeze({
    crop_marks: true,
    guide_lines: true,
    page_numbers: false,
  }),
  image_adjust: Object.freeze({
    grayscale: false,
    brightness: 0,
    contrast: 0,
    sharpness: 0,
  }),
  skip_blank_pages: true,
});

export function createSafeDefaultContract(): ContractV1 {
  return {
    ...SAFE_DEFAULT_CONTRACT,
    sizing: { ...SAFE_DEFAULT_CONTRACT.sizing },
    marks: { ...SAFE_DEFAULT_CONTRACT.marks },
    image_adjust: { ...SAFE_DEFAULT_CONTRACT.image_adjust },
  };
}

/**
 * Aplica um ContractPatch validado sobre um ContractV1 base.
 * Ao trocar `sizing.mode`, zera para `null` os campos exclusivos dos modos inativos.
 */
export function mergeContractPatch(base: ContractV1, rawPatch: ContractPatch): ContractV1 {
  const validBase = ContractV1Schema.parse(base);
  const patch = ContractPatchSchema.parse(rawPatch);

  let nextSizing: Sizing = { ...validBase.sizing };
  if (patch.sizing) {
    const targetMode = patch.sizing.mode ?? validBase.sizing.mode;
    const modeChanged = targetMode !== validBase.sizing.mode;

    if (modeChanged) {
      if (targetMode === 'physical_cm') {
        nextSizing = {
          mode: 'physical_cm',
          anchor: patch.sizing.anchor ?? validBase.sizing.anchor,
          value_cm: patch.sizing.value_cm ?? null,
          grid_cols: null,
          grid_rows: null,
          max_sheets: null,
        };
      } else if (targetMode === 'grid') {
        nextSizing = {
          mode: 'grid',
          anchor: patch.sizing.anchor ?? validBase.sizing.anchor,
          value_cm: null,
          grid_cols: patch.sizing.grid_cols ?? null,
          grid_rows: patch.sizing.grid_rows ?? null,
          max_sheets: null,
        };
      } else {
        nextSizing = {
          mode: 'max_sheets',
          anchor: patch.sizing.anchor ?? validBase.sizing.anchor,
          value_cm: null,
          grid_cols: null,
          grid_rows: null,
          max_sheets: patch.sizing.max_sheets ?? null,
        };
      }
    } else {
      nextSizing = {
        ...validBase.sizing,
        ...patch.sizing,
        mode: targetMode,
      };
    }
  }

  const candidate: ContractV1 = {
    schema_version: 1,
    paper: patch.paper ?? validBase.paper,
    orientation: patch.orientation ?? validBase.orientation,
    sizing: nextSizing,
    fit_mode: patch.fit_mode ?? validBase.fit_mode,
    auto_trim: patch.auto_trim ?? validBase.auto_trim,
    overlap_mm: patch.overlap_mm ?? validBase.overlap_mm,
    marks: {
      ...validBase.marks,
      ...(patch.marks ?? {}),
    },
    image_adjust: {
      ...validBase.image_adjust,
      ...(patch.image_adjust ?? {}),
    },
    skip_blank_pages: patch.skip_blank_pages ?? validBase.skip_blank_pages,
  };

  return ContractV1Schema.parse(candidate);
}
