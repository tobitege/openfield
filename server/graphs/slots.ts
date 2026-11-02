/**
 * Model slots: every weight file a graph builder loads for a model family, in
 * one place, so another file (a fine-tune, another quantization) can take a
 * slot without a code change.
 *
 * Each slot has a stock file (the one its bundle in server/models.ts
 * downloads), the ComfyUI models folder its loader lists, and an environment
 * variable. The file a slot loads is, first match wins:
 *
 *   1. the choice made in Setup > Models (stored by the server, see
 *      server/modelSlots.ts, and handed in through setSlotChoices),
 *   2. the slot's variable in the environment or .env,
 *   3. the stock file.
 *
 * A value is the name exactly as ComfyUI lists it in that loader, so a file in
 * a subfolder keeps its folder prefix (ComfyUI on Windows writes it with a
 * backslash: ltx25\my-transformer.safetensors).
 *
 * Builders call slotFile() while they build a graph, so a choice applies to
 * the next render without a restart.
 */

export type SlotDir =
  | 'diffusion_models'
  | 'text_encoders'
  | 'vae'
  | 'loras'
  | 'latent_upscale_models'
  | 'model_patches';

export interface SlotFamily {
  id: string;
  label: string;
  /** Where the family's files are used. */
  note: string;
}

export interface ModelSlot {
  id: string;
  family: string;
  label: string;
  stock: string;
  dir: SlotDir;
  env: string;
}

export const SLOT_FAMILIES: SlotFamily[] = [
  { id: 'ltx25', label: 'LTX-2.5 video', note: 'Every LTX-2.5 app: Video, Director, Extend, Transition, Add sound, Speak, Effects, Restyle, Mirror, Reshoot, Cast, Stage, HDR, Seam Doctor and Upscale Dream.' },
  { id: 'ltx25-loras', label: 'LTX-2.5 app LoRAs', note: 'The IC-LoRA each app loads on top of the LTX-2.5 transformer.' },
  { id: 'qwen', label: 'Qwen-Image stills and edits', note: 'Image (Qwen-Image), Edit and its one-click apps. The text encoder, VAE and Lightning LoRA are shared by both.' },
  { id: 'flux2', label: 'FLUX.2 stills', note: 'Image with the FLUX.2 model, and Cast stills on FLUX.2.' },
  { id: 'zimage', label: 'Stage look frames (Z-Image Turbo)', note: 'The look frame of a Stage shot, drawn on the depth pass of the blocking.' },
  { id: 'h3', label: 'MiniMax H3 video', note: 'Video and Loop on the H3 engine, and Refs mode.' },
];

const slot = (family: string, key: string, label: string, dir: SlotDir, env: string, stock: string): ModelSlot =>
  ({ id: `${family}.${key}`, family, label, dir, env, stock });

export const MODEL_SLOTS: ModelSlot[] = [
  slot('ltx25', 'transformer', 'Transformer', 'diffusion_models', 'OPENFIELD_LTX25_TRANSFORMER', 'ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors'),
  slot('ltx25', 'textEncoder', 'Text encoder', 'text_encoders', 'OPENFIELD_LTX25_TEXT_ENCODER', 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors'),
  slot('ltx25', 'videoVae', 'Video VAE', 'vae', 'OPENFIELD_LTX25_VIDEO_VAE', 'ltx-2.5-video-vae-bf16.safetensors'),
  slot('ltx25', 'audioVae', 'Audio VAE', 'vae', 'OPENFIELD_LTX25_AUDIO_VAE', 'ltx-2.5-audio-vae-bf16.safetensors'),
  slot('ltx25', 'upscaler', 'Latent upscaler', 'latent_upscale_models', 'OPENFIELD_LTX25_UPSCALER', 'ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors'),

  slot('ltx25-loras', 'cast', 'Cast (Ingredients)', 'loras', 'OPENFIELD_LTX25_CAST_LORA', 'ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors'),
  slot('ltx25-loras', 'stage', 'Stage (Layout to Render)', 'loras', 'OPENFIELD_LTX25_STAGE_LORA', 'ltx-2.5-22b-ic-lora-layout-to-render-1.0.safetensors'),
  slot('ltx25-loras', 'hdr', 'Finish in HDR (SDR to HDR)', 'loras', 'OPENFIELD_LTX25_HDR_LORA', 'ltx-2.5-22b-ic-lora-sdr-to-hdr-1.0.safetensors'),
  slot('ltx25-loras', 'mirror', 'Mirror and Restyle (Union Control)', 'loras', 'OPENFIELD_LTX25_MIRROR_LORA', 'ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors'),
  slot('ltx25-loras', 'reshoot', 'Reshoot (CrossView-Warp)', 'loras', 'OPENFIELD_LTX25_RESHOOT_LORA', 'LTX2.3-22B_IC-LoRA-CrossView-Warp_v2_6000.safetensors'),
  slot('ltx25-loras', 'swap', 'Object swap (In/outpainting)', 'loras', 'OPENFIELD_LTX25_SWAP_LORA', 'ltx-2.3-22b-ic-lora-in-outpainting-0.9.safetensors'),

  slot('qwen', 'model', 'Qwen-Image model', 'diffusion_models', 'OPENFIELD_QWEN_MODEL', 'qwen_image_fp8_e4m3fn.safetensors'),
  slot('qwen', 'editModel', 'Qwen-Image-Edit model', 'diffusion_models', 'OPENFIELD_QWEN_EDIT_MODEL', 'qwen_image_edit_2509_fp8_e4m3fn.safetensors'),
  slot('qwen', 'textEncoder', 'Text encoder', 'text_encoders', 'OPENFIELD_QWEN_TEXT_ENCODER', 'qwen_2.5_vl_7b_fp8_scaled.safetensors'),
  slot('qwen', 'vae', 'VAE', 'vae', 'OPENFIELD_QWEN_VAE', 'qwen_image_vae.safetensors'),
  slot('qwen', 'lightning', 'Draft LoRA (Lightning)', 'loras', 'OPENFIELD_QWEN_LIGHTNING_LORA', 'Qwen-Image-Lightning-8steps-V1.0.safetensors'),

  slot('flux2', 'model', 'Model', 'diffusion_models', 'OPENFIELD_FLUX2_MODEL', 'flux2_dev_fp8mixed.safetensors'),
  slot('flux2', 'textEncoder', 'Text encoder', 'text_encoders', 'OPENFIELD_FLUX2_TEXT_ENCODER', 'mistral_3_small_flux2_fp4_mixed.safetensors'),
  slot('flux2', 'vae', 'VAE', 'vae', 'OPENFIELD_FLUX2_VAE', 'flux2-vae.safetensors'),
  slot('flux2', 'turbo', 'Draft LoRA (Turbo)', 'loras', 'OPENFIELD_FLUX2_TURBO_LORA', 'Flux2TurboComfyv2.safetensors'),

  slot('zimage', 'model', 'Model', 'diffusion_models', 'OPENFIELD_ZIMAGE_MODEL', 'z_image_turbo_bf16.safetensors'),
  slot('zimage', 'textEncoder', 'Text encoder', 'text_encoders', 'OPENFIELD_ZIMAGE_TEXT_ENCODER', 'qwen_3_4b.safetensors'),
  slot('zimage', 'vae', 'VAE', 'vae', 'OPENFIELD_ZIMAGE_VAE', 'ae.safetensors'),
  slot('zimage', 'control', 'Depth control (Fun ControlNet Union)', 'model_patches', 'OPENFIELD_ZIMAGE_CONTROL', 'Z-Image-Turbo-Fun-Controlnet-Union.safetensors'),

  slot('h3', 'model', 'Model (Video, Loop)', 'diffusion_models', 'OPENFIELD_H3_MODEL', 'minimax_h3_fl2va_pruned_fp8_scaled.safetensors'),
  slot('h3', 'refsModel', 'Model (Refs mode)', 'diffusion_models', 'OPENFIELD_H3_REFS_MODEL', 'minimax_h3_ref2va_pruned_fp8_scaled.safetensors'),
  slot('h3', 'textEncoder', 'Text encoder', 'text_encoders', 'OPENFIELD_H3_TEXT_ENCODER', 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'),
  slot('h3', 'videoVae', 'Video VAE', 'vae', 'OPENFIELD_H3_VIDEO_VAE', 'minimax_h3_video_vae_fp16.safetensors'),
  slot('h3', 'audioVae', 'Audio VAE', 'vae', 'OPENFIELD_H3_AUDIO_VAE', 'minimax_h3_audio_vae_fp32.safetensors'),
];

const BY_ID = new Map(MODEL_SLOTS.map((s) => [s.id, s]));

export const modelSlot = (id: string): ModelSlot | undefined => BY_ID.get(id);

/** The Setup choices, slot id -> file. Empty outside the server (scripts, tests, the workflow export). */
let choices: Record<string, string> = {};

/** Replace the Setup choices. Unknown slot ids and empty values are dropped. */
export function setSlotChoices(next: Record<string, string>): void {
  const clean: Record<string, string> = {};
  for (const [id, file] of Object.entries(next)) {
    const v = typeof file === 'string' ? file.trim() : '';
    if (BY_ID.has(id) && v) clean[id] = v;
  }
  choices = clean;
}

export const slotChoices = (): Readonly<Record<string, string>> => choices;

export type SlotSource = 'setup' | 'env' | 'stock';

/** The file a slot loads and where that name came from. */
export function resolveSlot(id: string, env: NodeJS.ProcessEnv = process.env): { file: string; source: SlotSource } {
  const s = BY_ID.get(id);
  if (!s) throw new Error(`unknown model slot: ${id}`);
  const chosen = choices[id];
  if (chosen) return { file: chosen, source: 'setup' };
  const fromEnv = (env[s.env] ?? '').trim();
  if (fromEnv) return { file: fromEnv, source: 'env' };
  return { file: s.stock, source: 'stock' };
}

/** The file a slot loads. What the graph builders call. */
export const slotFile = (id: string, env: NodeJS.ProcessEnv = process.env): string => resolveSlot(id, env).file;

/**
 * Drop every slot variable from this process and every Setup choice, so the
 * graphs built afterwards use the stock files. `npm run workflows` calls this:
 * the exported workflows are the shared examples in the repo and must not pick
 * up one machine's settings.
 */
export function clearSlotOverrides(env: NodeJS.ProcessEnv = process.env): void {
  for (const s of MODEL_SLOTS) delete env[s.env];
  choices = {};
}
