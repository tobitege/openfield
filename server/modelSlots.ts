/**
 * Setup > Models on the server: keeps the slot choices (server/graphs/slots.ts)
 * in the database, and describes every slot with what ComfyUI lists for it.
 */
import { meta } from './jobs.js';
import { MODEL_SLOTS, SLOT_FAMILIES, modelSlot, resolveSlot, setSlotChoices, slotChoices } from './graphs/slots.js';
import { clearPreflightCache, folderListings } from './preflight.js';
import { SLOT_CHOICES_KEY, parseSlotChoices } from './slotStore.js';
import type { ModelSlotsState } from '../src/modelSlots.js';

/** Load the saved choices. Called once at start. */
export function loadSlotChoices(): void {
  setSlotChoices(parseSlotChoices(meta.get(SLOT_CHOICES_KEY)));
}

/** A file name as ComfyUI lists it: one line, no control characters, a sane length. */
const okName = (v: string) => v.length > 0 && v.length <= 400 && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Apply changes: slot id -> file, or null to go back to .env or the stock file.
 * Returns an error message, or null when everything was applied. Nothing is
 * applied when any entry is invalid.
 */
export function updateSlotChoices(changes: unknown): string | null {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return 'choices is an object of slot id -> file name (or null)';
  const next: Record<string, string> = { ...slotChoices() };
  for (const [id, v] of Object.entries(changes as Record<string, unknown>)) {
    if (!modelSlot(id)) return `unknown model slot: ${id}`;
    if (v === null) { delete next[id]; continue; }
    if (typeof v !== 'string' || !okName(v.trim())) return `${id}: a file name as ComfyUI lists it, or null`;
    next[id] = v.trim();
  }
  if (Object.keys(next).length) meta.set(SLOT_CHOICES_KEY, JSON.stringify(next));
  else meta.delete(SLOT_CHOICES_KEY);
  setSlotChoices(next);
  // Preflight now has to look for other files.
  clearPreflightCache();
  return null;
}

export async function modelSlotsState(refresh = false): Promise<ModelSlotsState> {
  const { seen, engine } = await folderListings(refresh).catch(() => ({ seen: {} as Record<string, Set<string>>, engine: false }));
  const dirs = [...new Set(MODEL_SLOTS.map((s) => s.dir))];
  const options = Object.fromEntries(dirs.map((d) => [d, [...(seen[d] ?? [])].sort((a, b) => a.localeCompare(b))]));
  return {
    engine,
    options,
    families: SLOT_FAMILIES.map((f) => ({
      ...f,
      slots: MODEL_SLOTS.filter((s) => s.family === f.id).map((s) => {
        const r = resolveSlot(s.id);
        const envValue = (process.env[s.env] ?? '').trim();
        return {
          id: s.id,
          label: s.label,
          dir: s.dir,
          stock: s.stock,
          env: s.env,
          ...(envValue ? { envValue } : {}),
          file: r.file,
          source: r.source,
          present: engine ? !!seen[s.dir]?.has(r.file) : null,
        };
      }),
    })),
  };
}
