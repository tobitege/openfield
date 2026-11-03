/**
 * Setup > Models on the server, no GPU needed: `npm run test:setup-models`.
 *
 * A local HTTP server stands in for ComfyUI, and the database lives in a
 * temporary folder:
 *   - every slot is described with its file, source, presence and whether its
 *     absence is a problem;
 *   - a pick is saved, survives a restart, is read by the scripts, and makes
 *     preflight look for it at once;
 *   - an invalid change is refused and changes nothing; removing every pick
 *     removes the stored value.
 */
import assert from 'assert/strict';
import { mkdtempSync } from 'fs';
import { createServer } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';

const LISTS: Record<string, [string, string[]]> = {
  UNETLoader: ['unet_name', ['qwen_image_fp8_e4m3fn.safetensors', 'picked\\edit.safetensors', 'b.safetensors', 'a.safetensors']],
  VAELoader: ['vae_name', ['qwen_image_vae.safetensors']],
};
let up = true;
const server = createServer((req, res) => {
  if (!up) { res.statusCode = 500; res.end(); return; }
  res.setHeader('content-type', 'application/json');
  const cls = decodeURIComponent((req.url ?? '').replace(/^\/object_info\/?/, ''));
  if (req.url === '/object_info') res.end(JSON.stringify(Object.fromEntries(Object.keys(LISTS).map((k) => [k, {}]))));
  else if (LISTS[cls]) res.end(JSON.stringify({ [cls]: { input: { required: { [LISTS[cls][0]]: [LISTS[cls][1]] } } } }));
  else if ((req.url ?? '').startsWith('/models/')) res.end('[]');
  else res.end('{}');
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
// config.ts reads these at import, so the modules load after they are set.
process.env.COMFY_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.OPENFIELD_DATA = mkdtempSync(join(tmpdir(), 'openfield-setup-models-'));
const { clearSlotOverrides, setSlotChoices, slotChoices } = await import('../server/graphs/slots.js');
// This machine's .env may set slots; every check starts from none.
clearSlotOverrides();
const { loadSlotChoices, modelSlotsState, updateSlotChoices } = await import('../server/modelSlots.js');
const { SLOT_CHOICES_KEY, loadSavedSlotChoices } = await import('../server/slotStore.js');
const { meta } = await import('../server/jobs.js');
const { preflight } = await import('../server/preflight.js');

let failed = 0;
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${e instanceof Error ? e.message : e}`);
  }
}

const slotIn = async (id: string, refresh = false) => {
  const s = (await modelSlotsState(refresh)).families.flatMap((f) => f.slots).find((x) => x.id === id);
  assert.ok(s, id);
  return s;
};

await check('without picks: stock files, what ComfyUI lists, and only a core file is required', async () => {
  const st = await modelSlotsState(true);
  assert.equal(st.engine, true);
  assert.deepEqual(st.options.diffusion_models, ['a.safetensors', 'b.safetensors', 'picked\\edit.safetensors', 'qwen_image_fp8_e4m3fn.safetensors']);
  assert.deepEqual(st.options.loras, []);
  const model = await slotIn('qwen.model');
  assert.deepEqual([model.file, model.source, model.present, model.required], ['qwen_image_fp8_e4m3fn.safetensors', 'stock', true, true]);
  const edit = await slotIn('qwen.editModel');
  assert.deepEqual([edit.source, edit.present, edit.required], ['stock', false, false], 'an optional stock file may be absent');
});

await check('a pick is used, listed or not, and its absence is a problem', async () => {
  assert.equal(updateSlotChoices({ 'qwen.editModel': ' picked\\edit.safetensors ', 'flux2.model': 'gone.safetensors' }), null);
  const edit = await slotIn('qwen.editModel');
  assert.deepEqual([edit.file, edit.source, edit.present, edit.required], ['picked\\edit.safetensors', 'setup', true, true]);
  const flux = await slotIn('flux2.model');
  assert.deepEqual([flux.file, flux.source, flux.present, flux.required], ['gone.safetensors', 'setup', false, true]);
});

await check('a pick makes preflight look for it at once', async () => {
  const before = (await preflight(true)).find((b) => b.id === 'flux2')!;
  assert.ok(before.missingFiles.some((f) => f.file === 'gone.safetensors'));
  assert.equal(updateSlotChoices({ 'flux2.model': null }), null);
  const after = (await preflight()).find((b) => b.id === 'flux2')!;
  assert.ok(!after.missingFiles.some((f) => f.file === 'gone.safetensors'), 'the cached status still has the old pick');
  assert.equal(updateSlotChoices({ 'flux2.model': 'gone.safetensors' }), null);
});

await check('the picks survive a restart, and the scripts read the same picks', async () => {
  const saved = { ...slotChoices() };
  assert.deepEqual(saved, { 'qwen.editModel': 'picked\\edit.safetensors', 'flux2.model': 'gone.safetensors' });
  setSlotChoices({});
  loadSlotChoices();
  assert.deepEqual(slotChoices(), saved);
  setSlotChoices({});
  loadSavedSlotChoices();
  assert.deepEqual(slotChoices(), saved);
});

await check('an invalid change is refused and changes nothing', async () => {
  const saved = { ...slotChoices() };
  const stored = meta.get(SLOT_CHOICES_KEY);
  assert.match(updateSlotChoices({ 'qwen.vae': 'ok.safetensors', 'no.such': 'x' }) ?? '', /unknown model slot: no\.such/);
  assert.match(updateSlotChoices({ 'qwen.vae': 3 }) ?? '', /qwen\.vae/);
  assert.ok(updateSlotChoices('x'));
  assert.deepEqual(slotChoices(), saved);
  assert.equal(meta.get(SLOT_CHOICES_KEY), stored);
});

await check('a variable is shown as such; picking the stock file overrides it', async () => {
  process.env.OPENFIELD_QWEN_VAE = 'custom\\v.safetensors';
  try {
    const env = await slotIn('qwen.vae');
    assert.deepEqual([env.file, env.source, env.envValue, env.present, env.required], ['custom\\v.safetensors', 'env', 'custom\\v.safetensors', false, true]);
    assert.equal(updateSlotChoices({ 'qwen.vae': 'qwen_image_vae.safetensors' }), null);
    const picked = await slotIn('qwen.vae');
    assert.deepEqual([picked.file, picked.source, picked.present], ['qwen_image_vae.safetensors', 'setup', true]);
  } finally {
    delete process.env.OPENFIELD_QWEN_VAE;
  }
});

await check('removing every pick removes the stored value', async () => {
  assert.equal(updateSlotChoices({ 'qwen.editModel': null, 'flux2.model': null, 'qwen.vae': null }), null);
  assert.deepEqual(slotChoices(), {});
  assert.equal(meta.get(SLOT_CHOICES_KEY), undefined);
  assert.equal((await slotIn('qwen.editModel')).source, 'stock');
});

await check('engine down: nothing is listed and presence is unknown', async () => {
  up = false;
  const st = await modelSlotsState(true);
  assert.equal(st.engine, false);
  assert.deepEqual(st.options.diffusion_models, []);
  assert.ok(st.families.every((f) => f.slots.every((s) => s.present === null)));
});

server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
if (failed) process.exit(1);
