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

/** How a replaced stock file came to be replaced, for messages ("Setup" or a variable name). */
export const describeOverride = (by: string): string =>
  by === 'Setup' ? 'chosen in Setup > Models' : `set by ${by} in .env`;
