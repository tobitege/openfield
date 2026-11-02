/**
 * The four LTX-2.5 weight files every LTX-2.5 graph loads: the ltx25 slots of
 * server/graphs/slots.ts, by their short names.
 *
 *   OPENFIELD_LTX25_TRANSFORMER    UNETLoader      models/diffusion_models/
 *   OPENFIELD_LTX25_TEXT_ENCODER   CLIPLoader      models/text_encoders/
 *   OPENFIELD_LTX25_VIDEO_VAE      VAELoader       models/vae/
 *   OPENFIELD_LTX25_AUDIO_VAE      VAELoader       models/vae/
 *
 * A choice in Setup > Models wins over the variable, which wins over the stock
 * file. The values are read when a graph is built, not when this module loads.
 */
import { clearSlotOverrides, modelSlot, resolveSlot } from './slots.js';

export type Ltx25Slot = 'transformer' | 'textEncoder' | 'videoVae' | 'audioVae';

const SLOTS: Ltx25Slot[] = ['transformer', 'textEncoder', 'videoVae', 'audioVae'];
const def = (s: Ltx25Slot) => modelSlot(`ltx25.${s}`)!;
const each = <T>(f: (s: Ltx25Slot) => T) => Object.fromEntries(SLOTS.map((s) => [s, f(s)])) as Record<Ltx25Slot, T>;

/** The stock Lightricks files, as the ltx25 bundle downloads them. */
export const LTX25_STOCK: Readonly<Record<Ltx25Slot, string>> = each((s) => def(s).stock);

/** The environment variable that overrides each slot. */
export const LTX25_ENV: Readonly<Record<Ltx25Slot, string>> = each((s) => def(s).env);

/** Only the slots that do not load their stock file, with the file they load. */
export function ltx25Overrides(env: NodeJS.ProcessEnv = process.env): Partial<Record<Ltx25Slot, string>> {
  const out: Partial<Record<Ltx25Slot, string>> = {};
  for (const s of SLOTS) {
    const r = resolveSlot(`ltx25.${s}`, env);
    if (r.source !== 'stock') out[s] = r.file;
  }
  return out;
}

/** The file each slot loads: a Setup choice, else the variable, else the stock file. */
export function ltx25Files(env: NodeJS.ProcessEnv = process.env): Record<Ltx25Slot, string> {
  return each((s) => resolveSlot(`ltx25.${s}`, env).file);
}

/** See clearSlotOverrides: every slot back to its stock file in this process. */
export const clearLtx25Overrides = (env: NodeJS.ProcessEnv = process.env): void => clearSlotOverrides(env);
