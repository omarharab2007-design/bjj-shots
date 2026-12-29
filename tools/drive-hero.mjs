// Google Drive → the home page background video. Called by drive-sync.mjs (the hourly Drive workflow), so no workflow change.
// The client drops a video into the "Home page video" folder of the shared Drive folder. The newest one there becomes
// media/hero-wide.mp4 (3:2 desktop crop), media/hero-tall.mp4 (phones) and their posters, the same files tools/set-hero.sh makes.
// An empty folder keeps the current video. data/hero.json remembers which Drive file is live, so nothing is re-made.
// Where the desktop crop sits, from the file name: "top", "middle" or "bottom" (default: a little above the middle, 0.3).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { list, layout, download, clean } from './drive-lib.mjs';

const ff = args => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const duration = f => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim() || 0;

export async function syncHero(ROOT, { dry = false } = {}) {
  const { home } = await layout();
  if (!home) return false;
  const vids = (await list(home, { mime: 'video/' })).sort((a, b) => b.createdTime.localeCompare(a.createdTime)) // upload time: Drive can keep a file's own edit date;
  if (!vids.length) return false;
  const f = vids[0];
  const stateFile = path.join(ROOT, 'data/hero.json');
  let state = {}; try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  if (state.driveId === f.id && state.modifiedTime === f.modifiedTime) return false;
  if (+f.size > 2 * 1024 ** 3) { console.log(`Home video "${f.name}" is over 2 GB: export it smaller and re-upload.`); return false; }
  const low = f.name.toLowerCase();
  const Y = /\btop\b/.test(low) ? 0.12 : /\bbottom\b/.test(low) ? 0.75 : /\bmiddle\b/.test(low) ? 0.5 : 0.3;
  console.log(`New home video: "${f.name}" (crop ${Y})`);
  if (dry) return true;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-'));
  const src = path.join(tmp, 'src' + (path.extname(f.name) || '.mp4'));
  const out = n => path.join(ROOT, 'media', n);
  const part = n => out(n + '.new');
  try {
    await download(f, src);
    const d = duration(src), at = String(Math.max(0, Math.min(5.5, d * 0.4)).toFixed(2));
    const E = ['-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-an', '-c:v', 'libx264', '-preset', 'slow', '-f', 'mp4'];
    const WIDE = `crop=iw:'min(ih,iw*2/3)':0:'(ih-min(ih,iw*2/3))*${Y}',scale='min(1600,iw)':-2`;
    ff(['-i', src, '-t', '30', '-vf', WIDE, '-crf', '25', ...E, part('hero-wide.mp4')]);
    ff(['-i', src, '-t', '30', '-vf', 'scale=720:-2', '-crf', '27', ...E, part('hero-tall.mp4')]);
    ff(['-ss', at, '-i', src, '-frames:v', '1', '-vf', WIDE, '-q:v', '4', '-f', 'image2', part('hero-wide.jpg')]);
    ff(['-ss', at, '-i', src, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', '-f', 'image2', part('hero-tall.jpg')]);
    // swap in only once all four files exist, so a failed run never leaves the home page half changed
    for (const n of ['hero-wide.mp4', 'hero-tall.mp4', 'hero-wide.jpg', 'hero-tall.jpg']) fs.renameSync(part(n), out(n));
  } catch (e) {
    console.log(`Could not process home video "${f.name}": ${clean(e.message)}`);
    for (const n of ['hero-wide.mp4', 'hero-tall.mp4', 'hero-wide.jpg', 'hero-tall.jpg']) fs.rmSync(part(n), { force: true });
    return false;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  fs.writeFileSync(stateFile, JSON.stringify({ source: 'drive', driveId: f.id, name: f.name, modifiedTime: f.modifiedTime, crop: Y, updated: new Date().toISOString() }, null, 1) + '\n');
  console.log('Home video updated.');
  return true;
}
