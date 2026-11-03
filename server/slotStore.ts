/**
 * Where the Setup > Models choices are kept: the `model_slots` key of the meta
 * table, a JSON object of slot id -> file.
 *
 * The server reads and writes it through jobs.meta (server/modelSlots.ts). The
 * command line scripts (npm run models, npm run doctor) read it here, read
 * only, so they check for the chosen files without opening the database the
 * way the server does.
 */
import Database from 'better-sqlite3';
import { existsSync } from 'fs';
import { join } from 'path';
import { config } from './config.js';
import { isSlotId, setSlotChoices, type SlotChoices } from './graphs/slots.js';

export const SLOT_CHOICES_KEY = 'model_slots';

/** Parse a stored value; anything that is not an object of strings counts as no choice. */
export function parseSlotChoices(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

/** A file name as ComfyUI lists it: one line, no control characters, a sane length. */
const okName = (v: string) => v.length > 0 && v.length <= 400 && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Apply changes (slot id -> file, or null to go back to .env or the stock
 * file) to the current choices. Any invalid entry rejects the whole change.
 */
export function mergeSlotChoices(current: Readonly<SlotChoices>, changes: unknown): { next: SlotChoices } | { error: string } {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return { error: 'choices is an object of slot id -> file name (or null)' };
  const next: SlotChoices = { ...current };
  for (const [id, v] of Object.entries(changes as Record<string, unknown>)) {
    if (!isSlotId(id)) return { error: `unknown model slot: ${id}` };
    if (v === null) { delete next[id]; continue; }
    if (typeof v !== 'string' || !okName(v.trim())) return { error: `${id}: a file name as ComfyUI lists it, or null` };
    next[id] = v.trim();
  }
  return { next };
}

/** Read the saved choices into this process (for scripts). No database yet: no choices. */
export function loadSavedSlotChoices(): void {
  const file = join(config.dataDir, 'openfield.db');
  if (!existsSync(file)) return;
  try {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      const row = db.prepare('SELECT value FROM meta WHERE key=?').get(SLOT_CHOICES_KEY) as { value: string } | undefined;
      setSlotChoices(parseSlotChoices(row?.value));
    } finally {
      db.close();
    }
  } catch (e) {
    console.warn(`Could not read the Setup > Models picks from ${file} (${e instanceof Error ? e.message : e}); checking for the .env and stock files only.`);
  }
}
