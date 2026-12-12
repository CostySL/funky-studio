import type { Clip, EncoderId, ExportOptions, FitMode, MediaKind, Project } from './types';
import { EMOJI_FPS_RATIONAL, emojiDef, emojiRows } from './emojis';
import { resolveTransition } from './transitions';
import { ffmpegFx } from './fx';
import { motionExprs } from './motion';
import { PRESETS } from './presets';
import { gifPlan } from './gif';
import { buildCleanupChain } from './cleanup';
import { audioEffectiveLength, clipDur, clipEnd, projectDuration } from './timeline';

export interface MediaLite {
  id: string;
  path: string;
  kind: MediaKind;
  hasAudio: boolean;
  durationSec: number;
  width: number;
  height: number;
}

export interface PlanInput {
  project: Project;
  media: Map<string, MediaLite>;
  opts: ExportOptions;
  encoder: EncoderId;
  outPath: string;
  assFile: string | null;        // file name of the subtitle file (ffmpeg runs in its folder)
  fontsDir: string | null;       // already escaped for use inside a filter
  wmImagePath: string | null;
  emojiFiles?: Record<string, string>;   // emoji id -> sprite sheet path
  gifFiles?: Record<string, string>;     // gif item id -> file path (only the ones that exist)
  hwaccel: boolean;
}

export interface Plan {
  inputArgs: string[];
  graph: string;
  outputArgs: string[];
  duration: number;
  warnings: string[];
}

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

export function encoderArgs(enc: EncoderId, maxrateM: number): string[] {
  const mr = `${maxrateM}M`, buf = `${maxrateM * 2}M`;
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-maxrate', mr, '-bufsize', buf, '-profile:v', 'high'];
    case 'hevc_nvenc': return ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '23', '-b:v', '0', '-maxrate', mr, '-bufsize', buf, '-tag:v', 'hvc1'];
    case 'av1_nvenc': return ['-c:v', 'av1_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '28', '-b:v', '0', '-maxrate', mr, '-bufsize', buf];
    case 'h264_amf': return ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-b:v', `${Math.round(maxrateM * 0.75)}M`, '-maxrate', mr, '-bufsize', buf, '-profile:v', 'high'];
    case 'hevc_amf': return ['-c:v', 'hevc_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-b:v', `${Math.round(maxrateM * 0.6)}M`, '-maxrate', mr, '-bufsize', buf, '-tag:v', 'hvc1'];
    case 'av1_amf': return ['-c:v', 'av1_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-b:v', `${Math.round(maxrateM * 0.5)}M`, '-maxrate', mr, '-bufsize', buf];
    case 'libx265': return ['-c:v', 'libx265', '-preset', 'medium', '-crf', '23', '-maxrate', mr, '-bufsize', buf, '-tag:v', 'hvc1'];
    default: return ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-maxrate', mr, '-bufsize', buf, '-profile:v', 'high'];
  }
}

/** atempo only accepts 0.5 to 2 per stage, so chain stages for other speeds. */
function tempo(speed: number): string {
  if (Math.abs(speed - 1) < 1e-6) return '';
  const parts: string[] = [];
  let s = speed;
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  parts.push(`atempo=${f(s)}`);
  return ',' + parts.join(',');
}

/** Filters that turn a source into a W x H frame: centre-crop, blurred background, or letterbox. */
function fitFilters(inLabel: string, outLabel: string, key: string, W: number, H: number, fit: FitMode, cropX: number, pre: string, post: string): string[] {
  if (fit === 'blur') {
    const bw = even(W / 10), bh = even(H / 10);
    return [
      `[${inLabel}]${pre},split=2[bg${key}][fg${key}]`,
      `[bg${key}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=${bw}:${bh},boxblur=6:2,scale=${W}:${H}[bb${key}]`,
      `[fg${key}]scale=${W}:${H}:force_original_aspect_ratio=decrease[ff${key}]`,
      `[bb${key}][ff${key}]overlay=(W-w)/2:(H-h)/2,${post}[${outLabel}]`,
    ];
  }
  const fitChain = fit === 'letterbox'
    ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`
    : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:(iw-${W})*${f(cropX)}:(ih-${H})*0.5`;
  return [`[${inLabel}]${pre},${fitChain},${post}[${outLabel}]`];
}

export function planExport(input: PlanInput): Plan {
  const { project, media, opts, encoder } = input;
  const preset = PRESETS[opts.presetId];
  const W = preset.w, H = preset.h, F = opts.fps;
  const T = projectDuration(project);
  const warnings: string[] = [];
  const inputs: string[][] = [];
  const filters: string[] = [];
  const hw = input.hwaccel ? ['-hwaccel', 'auto'] : [];
  const addInput = (args: string[]): number => inputs.push(args) - 1;

  const videoTracks = new Set(project.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const audioTracks = new Set(project.tracks.filter(t => t.kind === 'audio').map(t => t.id));
  const vclips = project.clips.filter(c => videoTracks.has(c.trackId)).sort((a, b) => a.start - b.start);

  // ---------- video + original sound, laid out back to back with black / silence in the gaps ----------
  const order: string[] = [];
  let cursor = 0, n = 0;
  const gap = (d: number) => {
    const k = n++;
    filters.push(`color=c=black:s=${W}x${H}:r=${F}:d=${f(d)},format=yuv420p,setsar=1[gv${k}]`);
    filters.push(`anullsrc=r=48000:cl=stereo:d=${f(d)}[ga${k}]`);
    order.push(`[gv${k}][ga${k}]`);
  };

  const usable = vclips.filter(c => {
    if (media.get(c.mediaId)) return true;
    warnings.push('A clip uses media that is no longer in the library and was skipped.');
    return false;
  });

  // A transition blends the end of the previous clip into the start of this one. Each side holds a still frame for
  // half the transition, so the video keeps exactly the same length and everything after it stays in sync.
  const tdur = usable.map((c, i) => {
    const prev = usable[i - 1];
    if (!c.transition || !prev || Math.abs(c.start - clipEnd(prev)) > 0.01) return 0;
    const d = Math.min(c.transition.dur, clipDur(c) * 0.9, clipDur(prev) * 0.9, 2);
    return d >= 0.05 ? d : 0;
  });

  let chain: { v: string; a: string; len: number } | null = null;
  const commit = () => { if (chain) { order.push(`[${chain.v}][${chain.a}]`); chain = null; } };

  usable.forEach((c, i) => {
    const m = media.get(c.mediaId)!;
    if (c.start < cursor - 0.002) warnings.push('Overlapping video clips were placed one after another.');
    if (tdur[i] === 0) {
      commit();
      if (c.start > cursor + 0.002) gap(c.start - cursor);
    }
    const d = clipDur(c);
    const pre = tdur[i] / 2, post = (tdur[i + 1] ?? 0) / 2, L = d + pre + post;
    const k = n++;
    const isImg = m.kind === 'image';
    const idx = isImg
      ? addInput(['-loop', '1', '-framerate', String(F), '-t', f(d), '-i', m.path])
      : addInput([...hw, '-ss', f(c.in), '-t', f(c.out - c.in), '-i', m.path]);

    const speedPts = Math.abs(c.speed - 1) > 1e-6 ? `,setpts=PTS/${f(c.speed)}` : '';
    const pre0 = `setpts=PTS-STARTPTS${speedPts},fps=${F}`;
    const extra: string[] = [];
    const fx = ffmpegFx(c.fx);
    if (fx) extra.push(fx);
    if (c.motion?.length) {
      const ex = motionExprs(c.motion);
      extra.push(`scale=w='trunc(${W}*(${ex.s})/2)*2':h='trunc(${H}*(${ex.s})/2)*2':eval=frame`);
      if (c.motion.some(kf => Math.abs(kf.r) > 1e-3)) extra.push(`rotate=a='(${ex.r})*PI/180':ow=iw:oh=ih:c=black`);
      extra.push(`crop=${W}:${H}:x='max(0,min(iw-${W},(iw-${W})/2-(${ex.x})*${W}))':y='max(0,min(ih-${H},(ih-${H})/2-(${ex.y})*${H}))'`);
    }
    const postF = [...extra, 'setsar=1', 'format=yuv420p', `trim=duration=${f(d)}`, 'setpts=PTS-STARTPTS'].join(',');
    // Remove tab: repair caption boxes on the original frame, before it is resized, cropped or zoomed.
    let fitIn = `${idx}:v:0`, fitPre = pre0;
    if (!isImg && c.cleanup?.length) {
      const cl = buildCleanupChain(c.cleanup, m.width, m.height, `cs${k}`, `cc${k}`, `k${k}`, { clipIn: c.in, clipOut: c.out, speed: c.speed });
      if (cl.length) {
        filters.push(`[${idx}:v:0]${pre0}[cs${k}]`, ...cl);
        fitIn = `cc${k}`; fitPre = 'null';
      }
    }
    filters.push(...fitFilters(fitIn, `sv${k}`, String(k), W, H, project.fit, project.cropX, fitPre, postF));
    let vl = `sv${k}`;
    if (pre > 0 || post > 0) {
      filters.push(`[${vl}]tpad=start_mode=clone:start_duration=${f(pre)}:stop_mode=clone:stop_duration=${f(post)}[sx${k}]`);
      vl = `sx${k}`;
    }

    const vol = c.volume ?? 1;
    const hold = pre > 0 || post > 0 ? `,adelay=${Math.round(pre * 1000)}|${Math.round(pre * 1000)},apad=whole_dur=${f(L)},atrim=0:${f(L)},asetpts=PTS-STARTPTS` : '';
    if (m.hasAudio && !isImg && c.speed >= 0.5) {
      filters.push(`[${idx}:a:0]asetpts=PTS-STARTPTS${tempo(c.speed)},volume=${f(vol)},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${f(d)},atrim=0:${f(d)},asetpts=PTS-STARTPTS${hold}[sa${k}]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=stereo:d=${f(L)}[sa${k}]`);
    }

    if (tdur[i] > 0 && chain) {
      const dd = tdur[i];
      filters.push(`[${chain.v}][${vl}]xfade=transition=${resolveTransition(c.transition!.type, c.id, i)}:duration=${f(dd)}:offset=${f(chain.len - dd)}[cv${k}]`);
      filters.push(`[${chain.a}][sa${k}]acrossfade=d=${f(dd)}:c1=tri:c2=tri[ca${k}]`);
      chain = { v: `cv${k}`, a: `ca${k}`, len: chain.len + L - dd };
    } else {
      chain = { v: vl, a: `sa${k}`, len: L };
    }
    cursor = Math.max(cursor, c.start) + d;
  });
  commit();
  if (!order.length) throw new Error('There is nothing on the video track to export.');
  filters.push(`${order.join('')}concat=n=${order.length}:v=1:a=1[vcat][acat]`);

  // ---------- picture overlays: image watermark, then subtitles ----------
  let cur = 'vcat';
  const wi = project.watermarkImage;
  if (wi && input.wmImagePath) {
    const idx = addInput(['-loop', '1', '-t', f(T), '-i', input.wmImagePath]);
    const wpx = even(W * 0.05 * wi.scale);
    const m = Math.round((wi.margin / 100) * Math.min(W, H));
    const x = wi.corner === 'tl' || wi.corner === 'bl' ? `${m}` : `W-w-${m}`;
    const y = wi.corner === 'tl' || wi.corner === 'tr' ? `${m}` : `H-h-${m}`;
    const enable = wi.whole ? '' : `:enable='between(t,${f(wi.start)},${f(Math.min(wi.end, T))})'`;
    filters.push(`[${idx}:v]format=rgba,scale=${wpx}:-1,colorchannelmixer=aa=${f(wi.opacity)}[wmi]`);
    filters.push(`[${cur}][wmi]overlay=x=${x}:y=${y}${enable}[vwm]`);
    cur = 'vwm';
  } else if (wi) {
    warnings.push('The watermark image file could not be found and was skipped.');
  }
  if (input.assFile) {
    filters.push(`[${cur}]ass=${input.assFile}${input.fontsDir ? `:fontsdir=${input.fontsDir}` : ''}[vsub]`);
  } else {
    filters.push(`[${cur}]null[vsub]`);
  }
  cur = 'vsub';
  // animated emojis from sprite sheets: one frame is cut out per output frame, looping while the emoji is shown
  project.emojis.forEach((e, i) => {
    const d = emojiDef(e.emoji), file = input.emojiFiles?.[e.emoji];
    if (!d || !file) { warnings.push('An emoji image could not be found and was skipped.'); return; }
    if (e.start >= T) return;
    const S = even(W * e.size / 100), rows = emojiRows(d);
    const idx = addInput(['-i', file]);
    const x = Math.round(e.x * W - S / 2), y = Math.round(e.y * H - S / 2);
    filters.push(
      `[${idx}:v]format=rgba,scale=${d.cols * S}:${rows * S},loop=loop=-1:size=1,setpts=N/(${EMOJI_FPS_RATIONAL}*TB)+${f(e.start)}/TB,` +
      `crop=w=${S}:h=${S}:x='mod(mod(n\\,${d.frames})\\,${d.cols})*${S}':y='floor(mod(n\\,${d.frames})/${d.cols})*${S}',trim=end=${f(T)}[em${i}]`);
    filters.push(`[${cur}][em${i}]overlay=x=${x}:y=${y}:enable='between(t,${f(e.start)},${f(Math.min(e.end, T))})'[ve${i}]`);
    cur = `ve${i}`;
  });
  // animated GIFs: sized, cleaned, shifted to their start time and overlaid
  (project.gifs ?? []).forEach((g, i) => {
    if (!input.gifFiles?.[g.id]) { warnings.push(`The GIF "${g.name}" could not be found and was skipped.`); return; }
    if (g.start >= T) return;
    const gp = gifPlan({ ...g, path: input.gifFiles[g.id] }, W, H, T, String(i));
    const idx = addInput(gp.inputArgs);
    filters.push(`[${idx}:v]${gp.chain}[gif${i}]`);
    filters.push(`[${cur}][gif${i}]overlay=${gp.overlay}[vg${i}]`);
    cur = `vg${i}`;
  });
  filters.push(`[${cur}]null[vout]`);

  // ---------- music / voice tracks ----------
  const mixes: string[] = [], voices: string[] = [];
  project.clips.filter(c => audioTracks.has(c.trackId)).forEach((c: Clip, j) => {
    const m = media.get(c.mediaId);
    if (!m || m.kind !== 'audio') return;
    if (c.start >= T - 0.01) return;
    const L = c.out - c.in;
    const E = audioEffectiveLength(c, T);
    if (E <= 0.01) return;
    const piece = (from: number, to: number, label: string, extraFilters = ''): void => {
      const idx = addInput(['-i', m.path]);
      filters.push(`[${idx}:a:0]atrim=start=${f(from)}:end=${f(to)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${extraFilters}[${label}]`);
    };
    let chain: string;
    if (c.loop && E > L + 0.01) {
      // Looping. With a crossfade, build one seamless unit (the end of the track blended into its start)
      // and repeat that, so there is no click or gap at the seam. aloop repeats it without extra filters.
      const xf = (c.crossfade ?? true) ? Math.min(0.5, L / 4) : 0;
      const SR = 48000;
      if (xf > 0) {
        const unitLen = L - xf;
        const reps = Math.min(2000, Math.ceil((E - unitLen) / unitLen));
        piece(c.in, c.out - xf, `alf${j}`);                                                         // first pass, plain
        piece(c.in, c.in + xf, `alh${j}`, `,afade=t=in:st=0:d=${f(xf)}:curve=tri`);                  // start of track, fading in
        piece(c.out - xf, c.out, `alt${j}`, `,afade=t=out:st=0:d=${f(xf)}:curve=tri`);               // end of track, fading out
        piece(c.in + xf, c.out - xf, `alm${j}`);                                                    // the middle
        filters.push(`[alh${j}][alt${j}]amix=inputs=2:normalize=0:duration=longest[alb${j}]`);
        filters.push(`[alb${j}][alm${j}]concat=n=2:v=0:a=1,aloop=loop=${reps - 1}:size=${Math.ceil(unitLen * SR) + SR}[alu${j}]`);
        filters.push(`[alf${j}][alu${j}]concat=n=2:v=0:a=1,atrim=0:${f(E)},asetpts=PTS-STARTPTS[alx${j}]`);
      } else {
        const reps = Math.min(2000, Math.ceil(E / L));
        piece(c.in, c.out, `alu${j}`);
        filters.push(`[alu${j}]aloop=loop=${reps - 1}:size=${Math.ceil(L * SR) + SR},atrim=0:${f(E)},asetpts=PTS-STARTPTS[alx${j}]`);
      }
      chain = `[alx${j}]anull`;
    } else {
      piece(c.in, Math.min(c.out, c.in + E), `alx${j}`);
      chain = `[alx${j}]anull`;
    }
    chain += `,volume=${f(c.volume ?? 1)}`;
    if (c.fadeOut ?? true) {
      const fo = Math.min(2, E / 2);
      chain += `,afade=t=out:st=${f(E - fo)}:d=${f(fo)}`;
    }
    const ms = Math.round(c.start * 1000);
    if (ms > 0) chain += `,adelay=${ms}|${ms}`;
    filters.push(`${chain}[am${j}]`);
    (c.trackId === 'a2' ? voices : mixes).push(`[am${j}]`);
  });

  let aLabel = 'acat';
  const mixOf = (labels: string[], out: string): string => {
    if (labels.length === 1) { filters.push(`${labels[0]}anull[${out}]`); return out; }
    filters.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0[${out}]`);
    return out;
  };
  if (mixes.length || voices.length) {
    if (project.duck && mixes.length) {
      // music goes down while the original sound or the voice is speaking
      const mus = mixOf(mixes, 'mus');
      const voc = voices.length ? mixOf(voices, 'voc') : null;
      if (voc) {
        filters.push(`[${voc}]asplit=2[vocA][vocB]`);
        filters.push('[acat]asplit=2[acatA][acatB]');
        filters.push('[acatA][vocA]amix=inputs=2:normalize=0[duckkey]');
      } else {
        filters.push('[acat]asplit=2[acatA][acatB]');
        filters.push('[acatA]anull[duckkey]');
      }
      filters.push(`[${mus}][duckkey]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=400:makeup=1[musd]`);
      const parts = voc ? '[acatB][vocB][musd]' : '[acatB][musd]';
      filters.push(`${parts}amix=inputs=${voc ? 3 : 2}:duration=first:normalize=0:dropout_transition=0,alimiter=limit=0.95:level=0[amix]`);
    } else {
      const all = [...mixes, ...voices];
      filters.push(`[acat]${all.join('')}amix=inputs=${all.length + 1}:duration=first:normalize=0:dropout_transition=0,alimiter=limit=0.95:level=0[amix]`);
    }
    aLabel = 'amix';
  }
  if (opts.normalize) {
    filters.push(`[${aLabel}]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`);
  } else {
    filters.push(`[${aLabel}]aresample=48000[aout]`);
  }

  const outputArgs = [
    '-map', '[vout]', '-map', '[aout]',
    ...encoderArgs(encoder, preset.maxrateM),
    '-pix_fmt', 'yuv420p', '-r', String(F),
    '-c:a', 'aac', '-b:a', `${preset.audioK}k`, '-ar', '48000',
    '-movflags', '+faststart', '-t', f(T), '-f', 'mp4', input.outPath,
  ];

  return { inputArgs: inputs.flat(), graph: filters.join(';'), outputArgs, duration: T, warnings };
}

/** Full ffmpeg argument list. Very long graphs go through a file to stay under the Windows command-line limit. */
export function assembleArgs(plan: Plan, graphFile?: { path: string; flag: string }): string[] {
  return [
    '-y', '-hide_banner', '-v', 'error', '-progress', 'pipe:1', '-nostats',
    ...plan.inputArgs,
    ...(graphFile ? [graphFile.flag, graphFile.path] : ['-filter_complex', plan.graph]),
    ...plan.outputArgs,
  ];
}

export interface SpeechPlan { inputArgs: string[]; graph: string; outputArgs: string[]; duration: number }

/** The original sound of the video track, laid out on the timeline, as 16 kHz mono audio for speech recognition. */
export function planSpeechAudio(project: Project, media: Map<string, MediaLite>, outPath: string): SpeechPlan | null {
  const videoTracks = new Set(project.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const clips = project.clips.filter(c => videoTracks.has(c.trackId)).sort((a, b) => a.start - b.start);
  const inputs: string[][] = [], filters: string[] = [], parts: string[] = [];
  let cursor = 0, n = 0;
  const gap = (d: number) => { const k = n++; filters.push(`anullsrc=r=16000:cl=mono:d=${f(d)}[g${k}]`); parts.push(`[g${k}]`); };
  for (const c of clips) {
    const m = media.get(c.mediaId);
    if (!m || m.kind !== 'video' || !m.hasAudio) continue;
    const d = clipDur(c);
    if (c.start > cursor + 0.002) gap(c.start - cursor);
    else if (c.start < cursor - 0.002) continue;
    const k = n++;
    inputs.push(['-ss', f(c.in), '-t', f(c.out - c.in), '-i', m.path]);
    filters.push(`[${inputs.length - 1}:a:0]asetpts=PTS-STARTPTS${tempo(c.speed)},aresample=16000,aformat=sample_fmts=s16:channel_layouts=mono,apad=whole_dur=${f(d)},atrim=0:${f(d)},asetpts=PTS-STARTPTS[s${k}]`);
    parts.push(`[s${k}]`);
    cursor = c.start + d;
  }
  if (!parts.length) return null;
  filters.push(`${parts.join('')}concat=n=${parts.length}:v=0:a=1[out]`);
  return {
    inputArgs: inputs.flat(), graph: filters.join(';'),
    outputArgs: ['-map', '[out]', '-c:a', 'pcm_s16le', '-ar', '16000', '-ac', '1', '-f', 'wav', outPath], duration: cursor,
  };
}
