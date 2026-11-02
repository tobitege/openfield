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
import { setSlotChoices } from './graphs/slots.js';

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
  } catch {
    // An unreadable or older database: the scripts fall back to .env and the stock files.
  }
}
