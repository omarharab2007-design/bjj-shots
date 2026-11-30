#!/usr/bin/env node
// Google Drive → Photo gallery. Runs in GitHub Actions (.github/workflows/drive.yml) after the video sync.
// Every folder inside "Gallery (photos)" is one event:
//   "2026-12-12 ACBJJ World Open, Dubai"  → date 2026-12-12, name ACBJJ World Open, place Dubai
//   (no date in front → the folder's creation date)
// For each new photo it makes a watermarked 1600 px preview and a 640 px thumbnail in media/gallery/<event>/ with all
// camera/GPS data removed, and adds it to data/gallery.json. The full-resolution files stay in Drive: the site only
// stores each photo's file name ("orig") so an order can be matched to the original.
// Photos deleted from Drive leave the site; a deleted event folder takes its gallery with it. Renaming the folder
// renames the event (its web address stays). A photo with "cover" in its name becomes the event cover.
// Optional, per event: a Google Doc or .txt named "payment link" holding the payment URL → the "Pay & get my photos" button.
// The first real event replaces the two sample galleries.
// Env: see drive-lib.mjs. Options: --max 400 (new photos per run; the rest follow next hour), --dry
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ready, list, layout, download, thumbnail, text, clean } from './drive-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) : d; };
const MAX = +arg('max', 400), DRY = !!arg('dry', false);
if (!ready()) process.exit(1);

const gfile = path.join(ROOT, 'data/gallery.json');
const g = fs.existsSync(gfile) ? JSON.parse(fs.readFileSync(gfile, 'utf8')) : { events: [] };
const lay = await layout();
if (!lay.photos) { console.log('No "Gallery (photos)" folder in Drive yet.'); process.exit(0); }

const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
function parseFolder(f) {
  const m = f.name.match(/^\s*(\d{4}-\d{2}-\d{2})\s*[-–·_]?\s*(.*)$/);
  const date = m ? m[1] : (f.createdTime || new Date().toISOString()).slice(0, 10);
  let rest = (m ? m[2] : f.name).trim(), place = '';
  const c = rest.lastIndexOf(',');
  if (c > 0) { place = rest.slice(c + 1).trim(); rest = rest.slice(0, c).trim(); }
  return { date, name: rest || f.name.trim(), place };
}

// watermarked preview + thumbnail, the same look as tools/add-event.mjs
const LOGO = path.join(ROOT, 'logo.png');
const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf'].find(f => fs.existsSync(f));
const ff = a => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
const probe = f => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', f]).toString().trim().split('x').map(Number);
const dt = (t, extra) => FONT ? `drawtext=fontfile='${FONT}':text='${t}':fontcolor=white@0.55:${extra}` : 'null';
function preview(src, id, big, thumb) {
  const fc = [
    `[0:v]scale='if(gt(iw,ih),1600,-2)':'if(gt(iw,ih),-2,1600)':flags=lanczos,setsar=1[p]`,
    `[1:v]format=rgba,colorchannelmixer=aa=0.32[lg0]`, `[lg0][p]scale2ref=w='min(main_w,main_h)*0.74':h=ow/mdar[lg][pp]`,
    `[pp][lg]overlay=(W-w)/2:(H-h)/2[w1]`,
    `[w1]${dt(`BJJ SHOTS · PREVIEW · ${id.toUpperCase()}`, 'fontsize=h*0.022:x=(w-tw)/2:y=h-th-h*0.03:box=1:boxcolor=black@0.35:boxborderw=12')},${dt('BJJSHOTS.NET', 'fontsize=h*0.03:x=(w-tw)/2:y=h*0.06')}[o]`,
  ].join(';');
  ff(['-i', src, '-i', LOGO, '-filter_complex', fc, '-map', '[o]', '-map_metadata', '-1', '-frames:v', '1', '-q:v', '4', big]);
  ff(['-i', big, '-vf', "scale='if(gt(iw,ih),640,-2)':'if(gt(iw,ih),-2,640)':flags=lanczos", '-map_metadata', '-1', '-q:v', '5', thumb]);
  return probe(big);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-'));
const folders = (await list(lay.photos, { folders: true })).sort(byName);
const seen = new Set();
let added = 0, removed = 0, budget = MAX, changed = false;

for (const fo of folders) {
  seen.add(fo.id);
  const meta = parseFolder(fo);
  let ev = g.events.find(e => e.driveId === fo.id);
  if (!ev) {
    let slug = slugify(`${meta.name}-${meta.date.slice(0, 4)}`) || 'event';
    while (g.events.some(e => e.slug === slug)) slug += '-2';
    ev = { slug, name: meta.name, date: meta.date, place: meta.place, source: 'drive', driveId: fo.id, cover: '', count: 0, photos: [] };
    g.events.push(ev); changed = true;
    console.log(`New event: "${fo.name}" → ${slug}`);
  }
  if (ev.name !== meta.name || ev.date !== meta.date || ev.place !== meta.place) { Object.assign(ev, meta); changed = true; }

  const files = await list(fo.folderId);
  const images = files.filter(f => /^image\//.test(f.mimeType)).sort(byName);
  const note = files.find(f => /^payment[\s_-]*link/i.test(f.name));
  const payUrl = note ? ((await text(note)).match(/https?:\/\/[^\s<>"']+/) || [null])[0] : null;
  if ((ev.payUrl || null) !== payUrl) { if (payUrl) ev.payUrl = payUrl; else delete ev.payUrl; changed = true; console.log(`${ev.slug}: payment link ${payUrl ? 'set' : 'removed'}`); }

  // photos deleted from Drive
  const inDrive = new Set(images.map(f => f.id));
  for (const p of ev.photos.filter(p => p.driveId && !inDrive.has(p.driveId))) {
    if (!DRY) for (const f of [p.src, p.thumb]) fs.rmSync(path.join(ROOT, f), { force: true });
    removed++; changed = true; console.log(`Removed ${p.id} (${p.orig}, deleted from Drive)`);
  }
  ev.photos = ev.photos.filter(p => !p.driveId || inDrive.has(p.driveId));

  // new photos, numbered after the highest number used so far (IDs never change once given)
  const have = new Set(ev.photos.map(p => p.driveId));
  let n = ev.photos.reduce((m, p) => Math.max(m, +(p.id.match(/-(\d+)$/) || [0, 0])[1]), 0);
  const outDir = path.join(ROOT, 'media/gallery', ev.slug);
  for (const f of images.filter(f => !have.has(f.id))) {
    if (budget <= 0) { console.log(`Photo limit for this run reached: the rest of "${fo.name}" follows next hour.`); break; }
    const id = `${ev.slug}-${String(++n).padStart(3, '0')}`;
    if (DRY) { added++; budget--; console.log(`New photo ${id} ← ${f.name}`); continue; }
    fs.mkdirSync(outDir, { recursive: true });
    const src = path.join(tmp, id + '.jpg'), big = path.join(outDir, `${id}.jpg`), thumb = path.join(outDir, `${id}-t.jpg`);
    try {
      // Drive's own 1600 px rendering (no full-size download, and it reads HEIC); the original only if that fails
      if (!(await thumbnail(f, 1600, src))) {
        if (+f.size > 80 * 1024 ** 2) { console.log(`Skipped "${f.name}": over 80 MB.`); n--; continue; }
        await download(f, src);
      }
      const [w, h] = preview(src, id, big, thumb);
      ev.photos.push({ id, driveId: f.id, orig: f.name, src: `media/gallery/${ev.slug}/${id}.jpg`, thumb: `media/gallery/${ev.slug}/${id}-t.jpg`, w, h });
      added++; budget--; changed = true;
    } catch (e) { console.log(`Could not process "${f.name}" (${clean(e.message).slice(0, 160)}). Export it as JPG and upload again.`); n--; }
    finally { fs.rmSync(src, { force: true }); }
  }
  ev.photos.sort((a, b) => String(a.orig || a.id).localeCompare(String(b.orig || b.id), undefined, { numeric: true }));
  const cover = ev.photos.find(p => /cover/i.test(p.orig || '')) || ev.photos[0];
  const next = { cover: cover ? cover.thumb : '', count: ev.photos.length };
  if (ev.cover !== next.cover || ev.count !== next.count) { Object.assign(ev, next); changed = true; }
}

// event folders deleted from Drive
for (const ev of g.events.filter(e => e.source === 'drive' && !seen.has(e.driveId))) {
  if (!DRY) fs.rmSync(path.join(ROOT, 'media/gallery', ev.slug), { recursive: true, force: true });
  console.log(`Removed event "${ev.name}" (its Drive folder is gone)`); changed = true;
}
g.events = g.events.filter(e => e.source !== 'drive' || seen.has(e.driveId));

// the first real gallery replaces the samples
if (g.events.some(e => e.source === 'drive' && e.count) && g.events.some(e => e.sample)) {
  for (const ev of g.events.filter(e => e.sample)) { if (!DRY) fs.rmSync(path.join(ROOT, 'media/gallery', ev.slug), { recursive: true, force: true }); console.log(`Removed sample gallery "${ev.name}"`); }
  g.events = g.events.filter(e => !e.sample); changed = true;
}
fs.rmSync(tmp, { recursive: true, force: true });

if (!changed) { console.log('Nothing new in the Drive gallery.'); process.exit(0); }
// events without photos yet stay in the data but off the page (the page lists events with photos)
g.events.sort((a, b) => b.date.localeCompare(a.date));
g.updated = new Date().toISOString().slice(0, 10);
g.source = 'drive';
if (!DRY) fs.writeFileSync(gfile, JSON.stringify(g, null, 1));
console.log(`${added} photos added, ${removed} removed. ${g.events.filter(e => e.count).length} events in the gallery.`);
