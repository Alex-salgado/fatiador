import QRCode from 'qrcode';
import { z } from 'zod';
import { ContractV1Schema, type ContractV1 } from './schema';

/** Limite objetivo para geração de QR Code: 1536 bytes UTF-8 na URL final #p=... */
export const QR_MAX_URL_BYTES = 1536;
/** Limite defensivo máximo de entrada antes de decodificar Base64url/JSON (64 KB). */
export const MAX_PORTABLE_INPUT_BYTES = 64 * 1024;
export const SHARE_CODE_PREFIX = 'FAT1:';

const PortablePresetSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    contract: ContractV1Schema,
  })
  .strict();

export const PortableBundleSchema = z
  .object({
    v: z.literal(1),
    presets: z.array(PortablePresetSchema).min(1).max(30),
  })
  .strict();

export type PortablePreset = z.infer<typeof PortablePresetSchema>;
export type PortableBundle = z.infer<typeof PortableBundleSchema>;

export interface ExportedPortability {
  bundle: PortableBundle;
  hashFragment: string; // "#p=..."
  shareUrl: string;
  shareCode: string; // "FAT1:..."
  urlByteLength: number;
  qrAvailable: boolean;
  qrReason: string | null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('Código de portabilidade contém caracteres inválidos.');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Codifica um pacote de presets para URL hash `#p=...` e código curto copiar/colar. */
export function encodePortablePresets(
  presets: Array<{ name: string; contract: ContractV1 }>,
  baseUrl = 'https://localhost/',
): ExportedPortability {
  const bundle = PortableBundleSchema.parse({ v: 1, presets });
  const json = JSON.stringify(bundle);
  const bytes = new TextEncoder().encode(json);
  const payload = bytesToBase64Url(bytes);
  const hashFragment = `#p=${payload}`;
  const cleanBase = baseUrl.split('#')[0];
  const shareUrl = `${cleanBase}${hashFragment}`;
  const shareCode = `${SHARE_CODE_PREFIX}${payload}`;
  const urlByteLength = utf8ByteLength(shareUrl);
  const qrAvailable = urlByteLength <= QR_MAX_URL_BYTES;

  return {
    bundle,
    hashFragment,
    shareUrl,
    shareCode,
    urlByteLength,
    qrAvailable,
    qrReason: qrAvailable
      ? null
      : `O link (${urlByteLength} bytes) excede o limite confortável do QR Code (${QR_MAX_URL_BYTES} bytes). Use o link ou o código de texto.`,
  };
}

/** Decodifica e valida estritamente um hash `#p=...`, URL completa ou código `FAT1:...`. */
export function decodePortablePresets(input: string): PortableBundle {
  const raw = input.trim();
  if (!raw) {
    throw new Error('Código vazio.');
  }
  if (utf8ByteLength(raw) > MAX_PORTABLE_INPUT_BYTES) {
    throw new Error('Código excede o tamanho máximo permitido (64 KB).');
  }

  let payload = raw;
  const hashIdx = raw.indexOf('#p=');
  if (hashIdx >= 0) {
    payload = raw.slice(hashIdx + 3).split('&')[0].trim();
  } else if (raw.startsWith('p=')) {
    payload = raw.slice(2).split('&')[0].trim();
  } else if (raw.toUpperCase().startsWith(SHARE_CODE_PREFIX)) {
    payload = raw.slice(SHARE_CODE_PREFIX.length).trim();
  }

  if (!payload) {
    throw new Error('Payload de presets ausente.');
  }

  let parsed: unknown;
  try {
    const bytes = base64UrlToBytes(payload);
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Não foi possível decodificar o link/código (corrompido ou truncado).');
  }

  const result = PortableBundleSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error('Formato ou versão de preset inválido (esperado v1 válido).');
  }

  return result.data;
}

/** Gera data URL PNG do QR Code com boa margem e nível L para facilitar leitura no celular. */
export async function generateQrDataUrl(exported: ExportedPortability): Promise<string | null> {
  if (!exported.qrAvailable) return null;
  return QRCode.toDataURL(exported.shareUrl, {
    errorCorrectionLevel: 'L',
    margin: 4,
    width: 300,
  });
}
