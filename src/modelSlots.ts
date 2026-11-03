/** Model slots as the Setup page sees them (server/modelSlots.ts builds this). */

export type SlotSource = 'setup' | 'env' | 'stock';

export interface ModelSlotState {
  id: string;
  label: string;
  /** ComfyUI models folder the slot's loader lists. */
  dir: string;
  stock: string;
  /** The .env variable for this slot. */
  env: string;
  /** Its value, when set. */
  envValue?: string;
  /** The file the next render loads, and where that name came from. */
  file: string;
  source: SlotSource;
  /** Whether ComfyUI lists `file`; null when the engine could not be asked. */
  present: boolean | null;
  /** Its absence is a problem: a chosen file, or a stock file of the core install. */
  required: boolean;
}

export interface ModelFamilyState {
  id: string;
  label: string;
  note: string;
  slots: ModelSlotState[];
}

export interface ModelSlotsState {
  families: ModelFamilyState[];
  /** What each folder's loader lists, keyed by folder. Empty when the engine is down. */
  options: Record<string, string[]>;
  engine: boolean;
}

/**
 * A family's state for Setup > Models: a required file is missing, nothing of
 * it is installed, all is well, or the engine could not be asked. A stock file
 * of an optional bundle (Edit, an app's LoRA) that is absent is not an error.
 */
export function familyHealth(f: ModelFamilyState): 'ok' | 'missing' | 'absent' | 'unknown' {
  if (f.slots.some((s) => s.present === null)) return 'unknown';
  if (f.slots.some((s) => s.present === false && s.required)) return 'missing';
  return f.slots.some((s) => s.present) ? 'ok' : 'absent';
}

/** How a replaced stock file came to be replaced, for messages ("Setup" or a variable name). */
export const describeOverride = (by: string): string =>
  by === 'Setup' ? 'chosen in Setup > Models' : `set by ${by} in .env`;
