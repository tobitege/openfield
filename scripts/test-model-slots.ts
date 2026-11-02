/**
 * Model slots, no GPU or engine needed: `npm run test:model-slots`.
 *
 * Checks server/graphs/slots.ts and everything that reads it:
 *   - each slot falls back to its stock file, takes its .env variable, and a
 *     Setup choice wins over both;
 *   - every stock file is a file of the manifest, in the slot's folder, and no
 *     graph builder keeps a copy of one;
 *   - every workflow `npm run workflows` exports builds exactly the committed
 *     workflows/*.json without choices, and with choices loads the chosen
 *     files and no stock one;
 *   - activeBundles() and preflight check for the chosen files, keep the stock
 *     ones without choices, and never offer a chosen file for download.
 */
import assert from 'assert/strict';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { ROOT } from '../server/config.js';
import { MODEL_SLOTS, SLOT_FAMILIES, clearSlotOverrides, modelSlot, resolveSlot, setSlotChoices, slotChoices, slotFile } from '../server/graphs/slots.js';
import { buildLtx25Graph } from '../server/graphs/ltx25.js';
import { buildEditGraph, editLightning, EDIT_LIGHTNING_2509 } from '../server/graphs/edit.js';
import { BUNDLES, CORE_FILES, activeBundles, type Bundle } from '../server/models.js';
import { reasonFor, statusFor } from '../server/preflight.js';
import { mergeSlotChoices, parseSlotChoices } from '../server/slotStore.js';
import { BLOCKED_ROUTES } from '../server/judge.js';
import { isUserLora } from '../server/loras.js';
import { familyHealth, type ModelFamilyState, type ModelSlotState } from '../src/modelSlots.js';
import { ENTRIES, OUT } from './export-workflows.js';

// The four LTX-2.5 core slots by their short names.
const LTX_KEYS = ['transformer', 'textEncoder', 'videoVae', 'audioVae'];
const ltxEach = (f: (k: string) => string) => Object.fromEntries(LTX_KEYS.map((k) => [k, f(k)]));
const LTX25_STOCK = ltxEach((k) => modelSlot(`ltx25.${k}`)!.stock);
const LTX25_ENV = ltxEach((k) => modelSlot(`ltx25.${k}`)!.env);
const ltx25Files = (env: NodeJS.ProcessEnv = process.env) => ltxEach((k) => slotFile(`ltx25.${k}`, env));

let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${e instanceof Error ? e.message : e}`);
  }
}

const STOCK_NAMES = MODEL_SLOTS.map((s) => s.stock);
// Names as ComfyUI on Windows lists files in a subfolder.
const CUSTOM = Object.fromEntries(MODEL_SLOTS.map((s) => [s.id, `custom\\${s.id}.safetensors`])) as Record<string, string>;
const setAllEnv = () => { for (const s of MODEL_SLOTS) process.env[s.env] = CUSTOM[s.id]; };

// This machine's .env may set slots; every check starts from none.
clearSlotOverrides();

// ------------------------------------------------------------ module ----
console.log('\nslots.ts');

check('slot ids, variables and stock files are unique, and every slot has a family', () => {
  for (const key of ['id', 'env', 'stock'] as const) {
    const all = MODEL_SLOTS.map((s) => s[key]);
    assert.equal(new Set(all).size, all.length, key);
  }
  for (const s of MODEL_SLOTS) assert.ok(SLOT_FAMILIES.some((f) => f.id === s.family), s.id);
});

check('every stock file is a manifest file in the slot\'s folder', () => {
  for (const s of MODEL_SLOTS) {
    assert.ok(BUNDLES.some((b) => b.files.some((f) => f.file === s.stock && f.dir === s.dir)), `${s.id}: ${s.stock} in models/${s.dir}/`);
  }
});

check('without choices every slot is its stock file', () => {
  for (const s of MODEL_SLOTS) assert.deepEqual(resolveSlot(s.id), { file: s.stock, source: 'stock' });
  assert.deepEqual(ltx25Files(), LTX25_STOCK);
});

check('each variable sets its own slot only, trimmed', () => {
  const env = { [LTX25_ENV.videoVae]: '  ltx25\\v.safetensors \n' };
  assert.deepEqual(ltx25Files(env), { ...LTX25_STOCK, videoVae: 'ltx25\\v.safetensors' });
  assert.equal(resolveSlot('ltx25.videoVae', env).source, 'env');
  assert.equal(resolveSlot('qwen.vae', env).source, 'stock');
});

check('an empty or blank variable keeps the stock file', () => {
  assert.deepEqual(ltx25Files({ [LTX25_ENV.transformer]: '', [LTX25_ENV.audioVae]: '   ' }), LTX25_STOCK);
});

check('a Setup choice wins over the variable', () => {
  try {
    setSlotChoices({ 'qwen.model': 'chosen.safetensors' });
    assert.deepEqual(resolveSlot('qwen.model', { OPENFIELD_QWEN_MODEL: 'env.safetensors' }), { file: 'chosen.safetensors', source: 'setup' });
  } finally {
    setSlotChoices({});
  }
});

check('setSlotChoices drops unknown slots and blank values', () => {
  try {
    setSlotChoices({ 'qwen.model': '  a.safetensors ', 'no.such': 'x', 'qwen.vae': '  ' });
    assert.deepEqual(slotChoices(), { 'qwen.model': 'a.safetensors' });
  } finally {
    setSlotChoices({});
  }
});

check('a stored value that is not an object of names counts as no choice', () => {
  assert.deepEqual(parseSlotChoices(undefined), {});
  assert.deepEqual(parseSlotChoices('not json'), {});
  assert.deepEqual(parseSlotChoices('["a"]'), {});
  assert.deepEqual(parseSlotChoices('{"qwen.model":"a","qwen.vae":3}'), { 'qwen.model': 'a' });
});

check('mergeSlotChoices: sets and trims, null goes back to the default, the rest is kept', () => {
  const cur = { 'qwen.model': 'a.safetensors', 'qwen.vae': 'v.safetensors' };
  assert.deepEqual(mergeSlotChoices(cur, { 'qwen.model': null, 'flux2.vae': ' f.safetensors ' }), { next: { 'qwen.vae': 'v.safetensors', 'flux2.vae': 'f.safetensors' } });
  assert.deepEqual(cur, { 'qwen.model': 'a.safetensors', 'qwen.vae': 'v.safetensors' }, 'the current choices are not touched');
});

check('mergeSlotChoices: one invalid entry rejects the whole change', () => {
  for (const bad of [null, ['x'], 'x', { 'no.such': 'x' }, { 'qwen.model': '' }, { 'qwen.model': 3 }, { 'qwen.model': 'a\nb' }, { 'qwen.model': 'x'.repeat(401) }]) {
    assert.ok('error' in mergeSlotChoices({}, bad), JSON.stringify(bad));
  }
  assert.ok('error' in mergeSlotChoices({}, { 'qwen.vae': 'ok.safetensors', 'no.such': 'x' }));
});

check('the judge preview cannot change the model slots', () => {
  assert.ok(BLOCKED_ROUTES.has('PUT /api/model-slots'));
});

check('a LoRA picked for a slot is not offered as your own LoRA', () => {
  const mine = 'sub\\my-ingredients-v2.safetensors';
  assert.equal(isUserLora(mine), true);
  try {
    setSlotChoices({ 'ltx25-loras.cast': mine });
    assert.equal(isUserLora(mine), false);
  } finally {
    setSlotChoices({});
  }
  assert.equal(isUserLora(slotFile('ltx25-loras.cast')), false, 'the stock file stays built in');
});

check('core files are the non-optional bundles: Qwen-Image and LTX-2.5 yes, Edit and app LoRAs no', () => {
  for (const id of ['qwen.model', 'qwen.textEncoder', 'ltx25.transformer', 'ltx25.upscaler']) assert.ok(CORE_FILES.has(slotFile(id)), id);
  for (const id of ['qwen.editModel', 'ltx25-loras.cast', 'flux2.model', 'h3.model', 'zimage.control']) assert.ok(!CORE_FILES.has(slotFile(id)), id);
});

check('familyHealth: only a required file that is missing is an error', () => {
  const slot = (present: boolean | null, required: boolean) => ({ present, required }) as ModelSlotState;
  const fam = (...slots: ModelSlotState[]) => ({ slots }) as ModelFamilyState;
  assert.equal(familyHealth(fam(slot(true, true), slot(false, false))), 'ok', 'an optional stock file may be absent');
  assert.equal(familyHealth(fam(slot(true, true), slot(false, true))), 'missing');
  assert.equal(familyHealth(fam(slot(false, false), slot(false, false))), 'absent');
  assert.equal(familyHealth(fam(slot(false, true), slot(false, false))), 'missing', 'a chosen file that is missing is an error even in an absent family');
  assert.equal(familyHealth(fam(slot(null, true))), 'unknown');
});

check('clearSlotOverrides removes every slot variable and every Setup choice', () => {
  const env: NodeJS.ProcessEnv = { OTHER: 'x' };
  for (const s of MODEL_SLOTS) env[s.env] = CUSTOM[s.id];
  setSlotChoices({ 'qwen.model': 'a.safetensors' });
  clearSlotOverrides(env);
  assert.deepEqual(env, { OTHER: 'x' });
  assert.deepEqual(slotChoices(), {});
});

check('no server source outside slots.ts and the manifest spells out a stock name', () => {
  const skip = new Set(['slots.ts', 'models.ts']);
  const hits: string[] = [];
  for (const d of ['server/graphs', 'server']) {
    for (const f of readdirSync(join(ROOT, d)).filter((x) => x.endsWith('.ts') && !skip.has(x))) {
      const text = readFileSync(join(ROOT, d, f), 'utf8');
      for (const n of STOCK_NAMES) if (text.includes(n)) hits.push(`${d}/${f}: ${n}`);
    }
  }
  assert.deepEqual(hits, []);
});

check('edits: the 2509 Lightning LoRA only replaces the stock draft LoRA', () => {
  const have = new Set([EDIT_LIGHTNING_2509]);
  assert.equal(editLightning(have), EDIT_LIGHTNING_2509);
  assert.equal(editLightning(new Set()), slotFile('qwen.lightning'));
  try {
    setSlotChoices({ 'qwen.lightning': 'mine.safetensors' });
    assert.equal(editLightning(have), 'mine.safetensors');
  } finally {
    setSlotChoices({});
  }
});

// ------------------------------------------------------- graph builders ----
console.log('\nGraph builders (every workflow that `npm run workflows` exports)');

const built = (e: (typeof ENTRIES)[number]) => JSON.stringify(e.build(), null, 2) + '\n';
const committed = (file: string) => readFileSync(join(OUT, `${file}.json`), 'utf8').replace(/\r\n/g, '\n');
const stock = new Map(ENTRIES.map((e) => [e.file, built(e)]));
const usesSlots = ENTRIES.filter((e) => STOCK_NAMES.some((n) => stock.get(e.file)!.includes(JSON.stringify(n))));
const ltxStock = Object.values(LTX25_STOCK);

check('without choices each graph equals the committed workflows/*.json', () => {
  const differ = ENTRIES.filter((e) => stock.get(e.file) !== committed(e.file)).map((e) => e.file);
  assert.deepEqual(differ, []);
});

check('the LTX-2.5 apps are covered (more than 30 workflows load the stock files)', () => {
  assert.ok(ENTRIES.filter((e) => ltxStock.some((n) => stock.get(e.file)!.includes(JSON.stringify(n)))).length > 30);
});

check('every slot is loaded by at least one exported workflow', () => {
  const unused = MODEL_SLOTS.filter((s) => !ENTRIES.some((e) => stock.get(e.file)!.includes(JSON.stringify(s.stock)))).map((s) => s.id);
  assert.deepEqual(unused, []);
});

setAllEnv();
try {
  check('with every slot set no graph loads a stock file', () => {
    const left = ENTRIES.flatMap((e) => STOCK_NAMES.filter((n) => built(e).includes(JSON.stringify(n))).map((n) => `${e.file}: ${n}`));
    assert.deepEqual(left, []);
  });

  check('with every slot set each stock file input holds its slot\'s file, and nothing else changes', () => {
    type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    const slotOf = new Map(MODEL_SLOTS.map((s) => [s.stock, s.id]));
    for (const e of usesSlots) {
      const before = JSON.parse(stock.get(e.file)!) as Graph;
      const after = e.build() as Graph;
      assert.deepEqual(Object.keys(after), Object.keys(before), `${e.file}: node ids`);
      for (const [id, node] of Object.entries(before)) {
        for (const [k, v] of Object.entries(node.inputs)) {
          const slot = typeof v === 'string' ? slotOf.get(v) : undefined;
          const want = slot ? CUSTOM[slot] : v;
          assert.deepEqual(after[id].inputs[k], want, `${e.file}: ${id}.${k} (${node.class_type})`);
        }
      }
    }
  });

  check('with every slot set the graphs without slot files stay the same', () => {
    const changed = ENTRIES.filter((e) => !usesSlots.includes(e) && built(e) !== stock.get(e.file)).map((e) => e.file);
    assert.deepEqual(changed, []);
  });

  check('a checkpoint picked for one render still wins over the transformer slot', () => {
    const g = buildLtx25Graph({ prompt: 'p', width: 768, height: 512, seconds: 2, seed: 1, transformer: 'picked.safetensors' }) as Record<string, { inputs: Record<string, unknown> }>;
    assert.equal(g.unet.inputs.unet_name, 'picked.safetensors');
    assert.equal(g.clip.inputs.clip_name, CUSTOM['ltx25.textEncoder']);
  });

  check('a Setup choice reaches the graph over the variable', () => {
    try {
      setSlotChoices({ 'qwen.editModel': 'chosen-edit.safetensors' });
      const g = buildEditGraph({ images: ['a.png'], instruction: 'x', width: 512, height: 512, seed: 1, quality: 'quality' }) as Record<string, { inputs: Record<string, unknown> }>;
      assert.equal(g.u.inputs.unet_name, 'chosen-edit.safetensors');
      assert.equal(g.c.inputs.clip_name, CUSTOM['qwen.textEncoder']);
    } finally {
      setSlotChoices({});
    }
  });
} finally {
  clearSlotOverrides();
}

// ------------------------------------------------------ model check ----
console.log('\nModel manifest and preflight');

const byId = (bs: Bundle[], id: string) => bs.find((b) => b.id === id)!;
const ltx = (bs: Bundle[]) => byId(bs, 'ltx25');
const LTX_NAMES = Object.values(LTX25_STOCK);
// What preflight sees: each loader's list as ComfyUI returns it.
const listing = (names: string[]) => ({
  diffusion_models: new Set(names), text_encoders: new Set(names), vae: new Set(names), latent_upscale_models: new Set(names),
});
const UPSCALER = slotFile('ltx25.upscaler');
const LTX_CUSTOM = Object.fromEntries(Object.entries(LTX25_ENV).map(([k, v]) => [v, CUSTOM[`ltx25.${k}`]]));

check('without choices activeBundles() is the manifest itself', () => {
  assert.equal(activeBundles({}), BUNDLES);
});

check('BUNDLES (and so docs/MODELS.md) keeps the stock files', () => {
  const files = BUNDLES.flatMap((b) => b.files.map((f) => f.file));
  for (const n of STOCK_NAMES) assert.ok(files.includes(n), n);
});

const env: NodeJS.ProcessEnv = {};
for (const s of MODEL_SLOTS) env[s.env] = CUSTOM[s.id];
const active = activeBundles(env);

check('with every slot set each bundle lists the chosen files, marked, with nothing to download', () => {
  for (const s of MODEL_SLOTS) {
    const holders = BUNDLES.filter((b) => b.files.some((f) => f.file === s.stock)).map((b) => b.id);
    for (const id of holders) {
      const f = byId(active, id).files.find((x) => x.file === CUSTOM[s.id]);
      assert.ok(f, `${id}: ${s.id} missing`);
      assert.equal(f!.override, s.env);
      assert.equal(f!.gb, 0);
      assert.ok(!byId(active, id).files.some((x) => x.file === s.stock), `${id} still lists ${s.stock}`);
    }
  }
});

check('a shared file chosen once is replaced in every bundle that has it (qwen and edit)', () => {
  const a = activeBundles({ OPENFIELD_QWEN_TEXT_ENCODER: 'enc.safetensors' });
  for (const id of ['qwen', 'edit']) assert.ok(byId(a, id).files.some((f) => f.file === 'enc.safetensors'), id);
});

check('bundles without slot files are unchanged', () => {
  const stockOnly = new Set(STOCK_NAMES);
  for (const b of active) if (!BUNDLES.find((x) => x.id === b.id)!.files.some((f) => stockOnly.has(f.file))) assert.equal(b, BUNDLES.find((x) => x.id === b.id));
});

check('one variable replaces one file only', () => {
  const files = ltx(activeBundles({ [LTX25_ENV.audioVae]: CUSTOM['ltx25.audioVae'] })).files;
  assert.deepEqual(files.filter((f) => f.override).map((f) => f.file), [CUSTOM['ltx25.audioVae']]);
  assert.ok(files.some((f) => f.file === LTX25_STOCK.transformer));
});

check('a Setup choice is marked as such, and choosing the stock file changes nothing', () => {
  try {
    setSlotChoices({ 'flux2.model': 'f.safetensors', 'qwen.model': slotFile('qwen.model') });
    const a = activeBundles({});
    assert.equal(byId(a, 'flux2').files.find((f) => f.file === 'f.safetensors')?.override, 'Setup');
    assert.equal(byId(a, 'qwen'), byId(BUNDLES, 'qwen'));
  } finally {
    setSlotChoices({});
  }
});

check('preflight: the stock files under their own names make the stock bundle ready', () => {
  const st = statusFor(ltx(BUNDLES), listing([...LTX_NAMES, UPSCALER]), new Set());
  assert.equal(st.ready, true, st.missingFiles.map((f) => f.file).join());
});

check('preflight: a stock file in a subfolder is missing (ComfyUI would refuse the bare name)', () => {
  const st = statusFor(ltx(BUNDLES), listing([...LTX_NAMES.slice(1), `sub\\${LTX_NAMES[0]}`, UPSCALER]), new Set());
  assert.deepEqual(st.missingFiles.map((f) => f.file), [LTX_NAMES[0]]);
});

check('preflight: a chosen name without its subfolder does not match the file in it', () => {
  const bare = 'ltx25.transformer.safetensors';
  const st = statusFor(ltx(activeBundles({ [LTX25_ENV.transformer]: bare })), listing([...LTX_NAMES.slice(1), CUSTOM['ltx25.transformer'], UPSCALER]), new Set());
  assert.deepEqual(st.missingFiles.map((f) => f.file), [bare]);
});

check('preflight: chosen files listed by ComfyUI make the bundle ready', () => {
  const st = statusFor(ltx(active), listing(Object.values(CUSTOM)), new Set());
  assert.equal(st.ready, true, st.missingFiles.map((f) => f.file).join());
});

check('preflight: with choices the stock files alone are not enough', () => {
  const st = statusFor(ltx(active), listing(STOCK_NAMES), new Set());
  assert.equal(st.missingFiles.length, ltx(BUNDLES).files.length);
});

check('the message for a missing file from .env names its variable and no download', () => {
  const st = statusFor(ltx(activeBundles(LTX_CUSTOM)), listing([...Object.values(LTX_CUSTOM).slice(1), UPSCALER]), new Set());
  const msg = reasonFor([st], ['ltx25'])!;
  assert.match(msg, /custom\\ltx25\.transformer\.safetensors \(models\/diffusion_models\/, set by OPENFIELD_LTX25_TRANSFORMER in \.env\)/);
  assert.doesNotMatch(msg, /npm run models/);
  assert.match(msg, /match the name ComfyUI lists/);
});

check('the message for a missing file chosen in Setup says so', () => {
  try {
    setSlotChoices({ 'ltx25.videoVae': 'gone.safetensors' });
    const st = statusFor(ltx(activeBundles({})), listing([...LTX_NAMES, UPSCALER]), new Set());
    assert.match(reasonFor([st], ['ltx25'])!, /gone\.safetensors \(models\/vae\/, chosen in Setup > Models\)/);
  } finally {
    setSlotChoices({});
  }
});

check('the message for a missing stock file still points at npm run models', () => {
  const st = statusFor(ltx(BUNDLES), listing([UPSCALER]), new Set());
  const msg = reasonFor([st], ['ltx25'])!;
  assert.match(msg, /npm run models/);
  assert.doesNotMatch(msg, /set by|chosen in/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
