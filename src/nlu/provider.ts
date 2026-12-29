import type { ContractPatch, ContractV1 } from '../contract/schema';

/**
 * Feature flag da Fase 1 no GitHub Pages:
 * Mantém a barra de assistente de linguagem natural TOTALMENTE OCULTA até a Fase 3.
 */
export const ENABLE_NLU_ASSISTANT = false;

export type NluStatus = 'ok' | 'ambiguous' | 'out_of_scope';

export interface NluResult {
  status: NluStatus;
  patch: ContractPatch | null;
  summary_ptbr: string;
  missing_or_question: string | null;
  suggested_patch: ContractPatch | null;
}

export interface NluProvider {
  readonly id: string;
  parse(userTextPtBr: string, currentContract: ContractV1): Promise<NluResult>;
}
