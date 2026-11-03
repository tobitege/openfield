/**
 * Preflight against a fake engine, no GPU needed: `npm run test:preflight`.
 *
 * A local HTTP server stands in for ComfyUI and counts requests:
 *   - engine down (500 on everything): preflight sends one request, not one per folder;
 *   - engine up: it lists the folders and reports what is there.
 */
import assert from 'assert/strict';
import { createServer } from 'http';
import type { AddressInfo } from 'net';

const hits: string[] = [];
let up = false;
const server = createServer((req, res) => {
  hits.push(req.url ?? '');
  if (!up) { res.statusCode = 500; res.end(); return; }
  res.setHeader('content-type', 'application/json');
  const cls = decodeURIComponent((req.url ?? '').replace(/^\/object_info\/?/, ''));
  if (req.url === '/object_info') res.end(JSON.stringify({ UNETLoader: {} }));
  else if (cls === 'UNETLoader') res.end(JSON.stringify({ UNETLoader: { input: { required: { unet_name: [['a.safetensors']] } } } }));
  else res.end('{}');
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
process.env.COMFY_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
// config.ts reads COMFY_URL at import, so the modules load after it is set.
const { folderListings } = await import('../server/preflight.js');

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

await check('engine down: one request, and the engine counts as not answering', async () => {
  hits.length = 0;
  const r = await folderListings(true);
  assert.equal(r.engine, false);
  assert.deepEqual(hits, ['/object_info']);
});

await check('engine up: every folder is listed, and a listed file is seen', async () => {
  up = true;
  hits.length = 0;
  const r = await folderListings(true);
  assert.equal(r.engine, true);
  assert.ok(hits.length > 5, `only ${hits.length} requests`);
  assert.ok(r.seen.diffusion_models?.has('a.safetensors'));
});

server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
if (failed) process.exit(1);
