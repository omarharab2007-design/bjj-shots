// Shared Google Drive access for the sync scripts (drive-sync.mjs: videos, drive-gallery.mjs: photos).
//
// One private Drive folder holds everything:
//   BJJ Shots website/                 ← DRIVE_FOLDER_ID points here
//     Highlights (videos)/             ← reels for the Highlights page
//     Home page video/                 ← the newest video in here becomes the home page background (drive-hero.mjs)
//     Gallery (photos)/
//       2026-12-12 ACBJJ World Open, Dubai/   ← one folder per event: date, name, place
//         IMG_0001.jpg …                      ← the full-resolution photos (they never go online)
//         payment link                        ← optional: a Google Doc or .txt holding the event's payment URL
// Subfolders are found by name ("highlight"/"video"/"reel" and "gallery"/"photo"). With no such subfolders the
// folder itself is the video folder (how the first version worked).
//
// Auth, either:
//   DRIVE_SA_KEY   the JSON key of a Google service account the folder is shared with (Viewer). Keeps the folder private:
//                  use this, because the gallery folder holds the full-resolution photos people pay for.
//   DRIVE_API_KEY  a Google Cloud API key; only works when the folder is "Anyone with the link".
// Test without Drive: DRIVE_FIXTURE=/path/to/a/local/folder laid out the same way.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const FOLDER = process.env.DRIVE_FOLDER_ID;
const KEY = process.env.DRIVE_API_KEY, SA = process.env.DRIVE_SA_KEY, FIXTURE = process.env.DRIVE_FIXTURE;
export const fixture = !!FIXTURE;
const API = 'https://www.googleapis.com/drive/v3/files';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function ready() {
  if (FIXTURE) return true;
  if (!FOLDER) { console.error('Set DRIVE_FOLDER_ID (GitHub: Settings → Secrets → Actions).'); return false; }
  if (!SA && !KEY) { console.error('Set DRIVE_SA_KEY (service account JSON) or DRIVE_API_KEY.'); return false; }
  return true;
}

// never print a key, a token or a private key
let token = '';
export const clean = s => [KEY, token].filter(Boolean).reduce((t, k) => t.split(k).join('***'), String(s)).replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, '***');

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
let tokenExp = 0;
async function auth() {
  if (!SA) return '';
  if (token && Date.now() < tokenExp - 60e3) return token;
  let sa; try { sa = JSON.parse(SA); } catch { throw new Error('DRIVE_SA_KEY is not valid JSON: paste the whole key file.'); }
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64u(crypto.createSign('RSA-SHA256').update(`${head}.${claims}`).sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Error(`Service account sign-in failed (${r.status}): ${clean(body.error_description || body.error || r.statusText)}`);
  token = body.access_token; tokenExp = Date.now() + (body.expires_in || 3600) * 1000;
  return token;
}
async function get(url) {
  const t = await auth();
  const r = await fetch(t ? url : url + (url.includes('?') ? '&' : '?') + 'key=' + KEY, { headers: t ? { Authorization: 'Bearer ' + t } : {} });
  return r;
}

// children of a folder: [{ id, name, mimeType, createdTime, modifiedTime, size, thumbnailLink, local? }]
export async function list(folderId, { folders = false, mime = '' } = {}) {
  if (FIXTURE) {
    const dir = folderId || FIXTURE;
    return fs.readdirSync(dir).filter(n => !n.startsWith('.')).map(n => {
      const p = path.join(dir, n), st = fs.statSync(p);
      return { id: 'fx' + crypto.createHash('sha1').update(path.relative(FIXTURE, p)).digest('hex').slice(0, 20), name: n, mimeType: st.isDirectory() ? FOLDER_MIME : mimeOf(n),
        createdTime: st.mtime.toISOString(), modifiedTime: st.mtime.toISOString(), size: String(st.size), local: p, folderId: st.isDirectory() ? p : undefined };
    }).filter(f => folders ? f.mimeType === FOLDER_MIME : f.mimeType !== FOLDER_MIME && (!mime || f.mimeType.startsWith(mime)));
  }
  const files = []; let page = '';
  const kind = folders ? ` and mimeType = '${FOLDER_MIME}'` : ` and mimeType != '${FOLDER_MIME}'` + (mime ? ` and mimeType contains '${mime}'` : '');
  do {
    const q = encodeURIComponent(`'${folderId || FOLDER}' in parents and trashed = false${kind}`);
    const r = await get(`${API}?q=${q}&fields=nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size,thumbnailLink)&pageSize=500&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? '&pageToken=' + page : ''}`);
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Drive ${r.status}: ${clean(body?.error?.message || r.statusText)}. ${SA ? 'Is the folder shared with the service account\'s email?' : 'Is the folder shared as "Anyone with the link"?'}`);
    files.push(...(body.files || []).map(f => ({ ...f, folderId: f.mimeType === FOLDER_MIME ? f.id : undefined })));
    page = body.nextPageToken || '';
  } while (page);
  return files;
}

// the two working folders inside the main one
export async function layout() {
  const subs = await list(FIXTURE || FOLDER, { folders: true });
  const home = subs.find(f => /home|hero/i.test(f.name));
  const videos = subs.find(f => f !== home && /highlight|video|reel/i.test(f.name));
  const photos = subs.find(f => f !== home && /gallery|photo/i.test(f.name));
  return { videos: videos ? videos.folderId : (FIXTURE || FOLDER), photos: photos ? photos.folderId : null, home: home ? home.folderId : null };
}

export async function download(f, to) {
  if (f.local) { fs.copyFileSync(f.local, to); return; }
  const r = await get(`${API}/${f.id}?alt=media&acknowledgeAbuse=true&supportsAllDrives=true`);
  if (!r.ok) throw new Error(`Drive download ${r.status} for "${f.name}"`);
  const out = fs.createWriteStream(to);
  for await (const chunk of r.body) if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
  await new Promise((res, rej) => out.end(err => err ? rej(err) : res()));
}

// Drive's own rendering of an image at `size` px on the long edge: works for HEIC too and saves downloading the original
export async function thumbnail(f, size, to) {
  if (f.local || !f.thumbnailLink) return false;
  const r = await fetch(f.thumbnailLink.replace(/=s\d+(-[a-z]+)?$/, '') + `=s${size}`);
  if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) return false;
  fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()));
  return true;
}

// text of a Google Doc or a plain text file (for the "payment link" note)
export async function text(f) {
  if (f.local) return fs.readFileSync(f.local, 'utf8');
  const url = f.mimeType === 'application/vnd.google-apps.document' ? `${API}/${f.id}/export?mimeType=text/plain` : `${API}/${f.id}?alt=media&supportsAllDrives=true`;
  const r = await get(url);
  return r.ok ? r.text() : '';
}

function mimeOf(n) {
  const e = path.extname(n).toLowerCase();
  return { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.heic': 'image/heic', '.webp': 'image/webp', '.txt': 'text/plain' }[e] || 'application/octet-stream';
}
