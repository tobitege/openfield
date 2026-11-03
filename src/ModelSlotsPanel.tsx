/** Setup > Models: pick the file each model slot loads, from what ComfyUI lists. */
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { familyHealth, type ModelSlotState, type ModelSlotsState } from './modelSlots';
import { toast, useStore } from './store';

const sourceNote = (s: ModelSlotState) =>
  s.source === 'setup' ? 'Your pick.' : s.source === 'env' ? `Set by ${s.env}.` : 'Stock file.';

function SlotRow({ slot, options, busy, onPick }: {
  slot: ModelSlotState;
  options: string[];
  busy: boolean;
  onPick: (file: string | null) => void;
}) {
  // A variable that names the stock file changes nothing (resolveSlot), so it is no .env default.
  const fromEnv = !!slot.envValue && slot.envValue !== slot.stock;
  const fallback = fromEnv ? slot.envValue! : slot.stock;
  const value = slot.source === 'setup' ? slot.file : '';
  // The current pick stays selectable even when ComfyUI does not list it (any more).
  const list = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <div className="slot-row">
      <div className="slot-label">{slot.label}</div>
      <div style={{ minWidth: 0 }}>
        <select className="field slot-select" value={value} disabled={busy} title={slot.file}
          onChange={(e) => onPick(e.target.value || null)}>
          <option value="">Default: {fallback}{fromEnv ? ' (.env)' : ' (stock)'}</option>
          {list.filter((f) => f !== fallback || value === f).map((f) => (
            <option key={f} value={f}>
              {f}{f === slot.stock ? ' · stock' : ''}{options.includes(f) ? '' : ' (not found)'}
            </option>
          ))}
        </select>
        <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
          {slot.required && slot.present === false
            ? <span style={{ color: 'var(--bad)' }}>ComfyUI does not list {slot.file} in models/{slot.dir}/. </span>
            : null}
          {sourceNote(slot)}
        </div>
      </div>
    </div>
  );
}

export function ModelSlots({ onChanged }: { onChanged?: () => void }) {
  const [state, setState] = useState<ModelSlotsState | null>(null);
  const [working, setWorking] = useState(false);
  // The judge preview never changes the machine (server/judge.ts blocks the route).
  const judge = useStore((s) => !!s.status?.judge);
  const busy = working || judge;
  // Each family opens once on its first state; afterwards it stays as the user left it.
  const opened = useRef<Record<string, boolean>>({});
  const load = async (refresh = false) => {
    setWorking(true);
    try { setState(await api.modelSlots(refresh)); } catch (e) { toast(e instanceof Error ? e.message : 'could not read the model slots', true); } finally { setWorking(false); }
  };
  useEffect(() => { void load(); }, []);

  async function pick(id: string, file: string | null) {
    setWorking(true);
    try {
      setState(await api.setModelSlots({ [id]: file }));
      onChanged?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'could not save the model', true);
    } finally {
      setWorking(false);
    }
  }

  async function reset(ids: string[]) {
    setWorking(true);
    try {
      setState(await api.setModelSlots(Object.fromEntries(ids.map((id) => [id, null]))));
      onChanged?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'could not save the models', true);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0 4px' }}>
        <div className="label">Models</div>
        <button type="button" className="btn sm" disabled={working} onClick={() => void load(true)}>{working ? 'Checking...' : 'Re-check'}</button>
      </div>
      <div className="dim" style={{ fontSize: 12.5, marginBottom: 4 }}>
        Each model family loads these files. Pick another file of the same model, such as a fine-tune or another
        quantization, from what ComfyUI lists in that folder. The next render uses it. A pick here wins over .env,
        which wins over the stock file. A different architecture (Wan, HunyuanVideo) needs its own graph and is not offered here.
      </div>
      {judge && <div className="dim" style={{ fontSize: 12 }}>Fixed in the judge preview.</div>}
      {state && !state.engine && <div className="empty">ComfyUI is not answering, so its files cannot be listed. Your picks still apply. Start ComfyUI and press Re-check.</div>}
      {state?.families.map((f) => {
        const picked = f.slots.filter((s) => s.source === 'setup').map((s) => s.id);
        const health = familyHealth(f);
        const missing = health === 'missing';
        return (
          <details key={f.id} className="tile slot-family" open={(opened.current[f.id] ??= picked.length > 0 || missing)}>
            <summary>
              <b>{f.label}</b>
              {picked.length > 0 && <span className="badge cool">{picked.length} picked</span>}
              {missing && <span className="badge" style={{ background: 'rgba(255,93,108,.14)', color: 'var(--bad)' }}>file missing</span>}
              {health === 'absent' && <span className="badge">not installed</span>}
            </summary>
            <div className="dim" style={{ fontSize: 12.5, margin: '6px 0 10px' }}>{f.note}</div>
            {f.slots.map((s) => (
              <SlotRow key={s.id} slot={s} options={state.options[s.dir] ?? []} busy={busy} onPick={(file) => void pick(s.id, file)} />
            ))}
            {picked.length > 0 && (
              <button type="button" className="linkish" style={{ marginTop: 8 }} disabled={busy} onClick={() => void reset(picked)}>
                Back to the defaults for {f.label}
              </button>
            )}
          </details>
        );
      })}
    </div>
  );
}
