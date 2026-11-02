/**
 * Setup > Models on the server: keeps the slot choices (server/graphs/slots.ts)
 * in the database, and describes every slot with what ComfyUI lists for it.
 */
import { meta } from './jobs.js';
import { MODEL_SLOTS, SLOT_FAMILIES, resolveSlot, setSlotChoices, slotChoices } from './graphs/slots.js';
import { CORE_FILES } from './models.js';
import { clearPreflightCache, folderListings } from './preflight.js';
import { SLOT_CHOICES_KEY, mergeSlotChoices, parseSlotChoices } from './slotStore.js';
import type { ModelSlotsState } from '../src/modelSlots.js';

/** Load the saved choices. Called once at start. */
export function loadSlotChoices(): void {
  setSlotChoices(parseSlotChoices(meta.get(SLOT_CHOICES_KEY)));
}

/** Apply and save changes (see mergeSlotChoices). Returns an error message, or null when applied. */
export function updateSlotChoices(changes: unknown): string | null {
  const r = mergeSlotChoices(slotChoices(), changes);
  if ('error' in r) return r.error;
  const { next } = r;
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
          // A stock file of an optional bundle may be absent; a chosen file or a core file may not.
          required: r.source !== 'stock' || CORE_FILES.has(s.stock),
        };
      }),
    })),
  };
}
