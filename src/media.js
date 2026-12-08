// Media processing with ffmpeg: photos, avatars, reels, frames for AI checks and album recaps.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('./db');

const MEDIA = path.join(DATA_DIR, 'media');
const TMP = path.join(DATA_DIR, 'tmp');
// ffmpeg: use the system one if FFMPEG/FFPROBE are set (Docker), otherwise the copy npm installed.
const tryReq = (name, pick) => { try { return pick(require(name)); } catch { return null; } };
const FFMPEG = process.env.FFMPEG || tryReq('ffmpeg-static', (m) => m) || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || tryReq('@ffprobe-installer/ffprobe', (m) => m.path) || 'ffprobe';
const MAX_REEL_SECONDS = Number(process.env.MAX_REEL_SECONDS || 90);

const newName = (ext) => crypto.randomBytes(16).toString('hex') + ext;
const mediaPath = (name) => path.join(MEDIA, name);
const tmpPath = (ext) => path.join(TMP, newName(ext));

function sh(cmd, args, timeoutMs = 10 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('timeout')); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${err.slice(-500)}`)); });
  });
}

async function probe(file) {
  const out = await sh(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], 60000);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  if (!v) throw new Error('no video stream');
  let w = v.width, h = v.height;
  const rot = Number((v.side_data_list || []).find((s) => s.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0);
  if (Math.abs(rot) % 180 === 90) [w, h] = [h, w];
  return { width: w, height: h, duration: Number(j.format?.duration || v.duration || 0), hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio') };
}

// Photo: max 1440px, re-encoded as JPEG so all metadata (incl. GPS location) is removed.
async function processPhoto(input, max = 1440) {
  const info = await probe(input);
  const name = newName('.jpg');
  await sh(FFMPEG, ['-v', 'error', '-y', '-i', input, '-map_metadata', '-1', '-frames:v', '1',
    '-vf', `scale='if(gt(iw,ih),min(${max},iw),-2)':'if(gt(iw,ih),-2,min(${max},ih))',format=yuvj420p`,
    '-q:v', '3', mediaPath(name)]);
  const out = await probe(mediaPath(name)).catch(() => info);
  return { media: name, width: out.width, height: out.height };
}

async function processAvatar(input) {
  const name = newName('.jpg');
  await sh(FFMPEG, ['-v', 'error', '-y', '-i', input, '-map_metadata', '-1', '-frames:v', '1',
    '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=320:320,format=yuvj420p", '-q:v', '4', mediaPath(name)]);
  return name;
}

async function processBanner(input) {
  const name = newName('.jpg');
  await sh(FFMPEG, ['-v', 'error', '-y', '-i', input, '-map_metadata', '-1', '-frames:v', '1',
    '-vf', 'scale=1500:500:force_original_aspect_ratio=increase,crop=1500:500,format=yuvj420p', '-q:v', '4', mediaPath(name)]);
  return name;
}

// Reel: H.264 720p max, AAC audio, faststart so it plays instantly; plus a cover image.
async function processVideo(input, maxSeconds = MAX_REEL_SECONDS) {
  const info = await probe(input);
  if (!info.duration || info.duration < 0.5) throw new Error('too short');
  const name = newName('.mp4');
  const thumb = newName('.jpg');
  const portrait = info.height >= info.width;
  const scale = portrait ? "scale='trunc(min(720,iw)/2)*2':-2" : "scale=-2:'trunc(min(720,ih)/2)*2'";
  await sh(FFMPEG, ['-v', 'error', '-y', '-i', input, '-t', String(maxSeconds), '-map_metadata', '-1',
    '-map', '0:v:0', '-map', '0:a:0?', '-vf', `${scale},format=yuv420p`, '-r', '30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', mediaPath(name)]);
  const at = Math.min(1, info.duration / 3).toFixed(2);
  await sh(FFMPEG, ['-v', 'error', '-y', '-ss', at, '-i', mediaPath(name), '-frames:v', '1',
    '-vf', "scale='trunc(min(540,iw)/2)*2':-2", '-q:v', '4', mediaPath(thumb)]);
  const out = await probe(mediaPath(name));
  return { media: name, thumb, width: out.width, height: out.height, duration: Math.min(out.duration, maxSeconds) };
}

// A few still frames from a video for the AI check.
async function frames(videoFile, count = 4) {
  const info = await probe(videoFile);
  const files = [];
  for (let i = 0; i < count; i++) {
    const t = ((info.duration || 1) * (i + 0.5)) / count;
    const f = tmpPath('.jpg');
    try {
      await sh(FFMPEG, ['-v', 'error', '-y', '-ss', t.toFixed(2), '-i', videoFile, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', f], 60000);
      files.push(f);
    } catch { /* skip frame */ }
  }
  return files;
}

// Album recap: photos (2.5 s each) and video clips (max 3 s each) into one vertical 720x1280 reel.
async function makeRecap(items, title) {
  const W = 720, H = 1280, parts = [];
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x111111,setsar=1,fps=30,format=yuv420p`;
  try {
    for (const it of items.slice(0, 30)) {
      const part = tmpPath('.mp4');
      const src = mediaPath(it.media);
      if (it.is_video) {
        await sh(FFMPEG, ['-v', 'error', '-y', '-i', src, '-t', '3', '-an', '-vf', fit, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', part]);
      } else {
        const still = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x111111,setsar=1`;
        await sh(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', `${still},zoompan=z='min(zoom+0.0012,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=75:s=${W}x${H}:fps=30,format=yuv420p`, '-frames:v', '75', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', part]);
      }
      parts.push(part);
    }
    if (!parts.length) throw new Error('empty album');
    const list = tmpPath('.txt');
    fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
    const name = newName('.mp4');
    const thumb = newName('.jpg');
    await sh(FFMPEG, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', mediaPath(name)]);
    await sh(FFMPEG, ['-v', 'error', '-y', '-ss', '0.5', '-i', mediaPath(name), '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', mediaPath(thumb)]);
    fs.rmSync(list, { force: true });
    const out = await probe(mediaPath(name));
    return { media: name, thumb, width: out.width, height: out.height, duration: out.duration, caption: title };
  } finally {
    for (const p of parts) fs.rmSync(p, { force: true });
  }
}

function remove(...names) {
  for (const n of names) if (n && /^[a-f0-9]{32}\.(jpg|mp4|m4a)$/.test(n)) fs.rmSync(mediaPath(n), { force: true });
}

// Music library: any audio file becomes AAC (max 3 minutes).
async function processSound(input) {
  const name = newName('.m4a');
  await sh(FFMPEG, ['-v', 'error', '-y', '-i', input, '-vn', '-map_metadata', '-1', '-t', '180', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', mediaPath(name)]);
  const out = await sh(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', mediaPath(name)], 60000);
  return { file: name, duration: Number(out) || 0 };
}

// Put a sound under a video: replace its audio, or mix it with the original sound.
async function addSound(videoName, soundName, keepOriginal) {
  const out = newName('.mp4');
  const info = await probe(mediaPath(videoName));
  const args = ['-v', 'error', '-y', '-i', mediaPath(videoName), '-stream_loop', '-1', '-i', mediaPath(soundName)];
  if (keepOriginal && info.hasAudio) {
    args.push('-filter_complex', '[0:a]volume=1.0[a0];[1:a]volume=0.55[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0[a]', '-map', '0:v', '-map', '[a]');
  } else {
    args.push('-map', '0:v', '-map', '1:a', '-af', `afade=t=out:st=${Math.max(0, info.duration - 1.2).toFixed(2)}:d=1.2`);
  }
  args.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(info.duration), '-movflags', '+faststart', mediaPath(out));
  await sh(FFMPEG, args);
  remove(videoName);
  return out;
}

// Simple one-at-a-time job queue so a laptop doesn't melt when 5 people upload reels at once.
const queue = [];
let busy = false;
function enqueue(job) {
  return new Promise((resolve, reject) => {
    queue.push({ job, resolve, reject });
    pump();
  });
}
async function pump() {
  if (busy) return;
  const next = queue.shift();
  if (!next) return;
  busy = true;
  try { next.resolve(await next.job()); } catch (e) { next.reject(e); }
  busy = false;
  pump();
}

module.exports = { MEDIA, TMP, mediaPath, tmpPath, probe, processPhoto, processAvatar, processBanner, processVideo, processSound, addSound, frames, makeRecap, remove, enqueue };
