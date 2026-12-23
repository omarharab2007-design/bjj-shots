#!/usr/bin/env node
// Upcoming events in the UAE → data/events.json, for events.html (the client's own version of fluxpodium.com/events).
// Sources (all Smoothcomp calendars, the same feeds as the Team Zone 10 app's lib/smoothcomp.js):
//   UAEJJF  events.uaejjf.org: the federation's events, KBMZ (Khaled bin Mohamed bin Zayed Championship) rounds among them
//   AJP     ajptour.com: AJP Tour and the Abu Dhabi Grand Slam
//   Others  smoothcomp.com: every other BJJ / grappling / no-gi event held in the UAE
// Runs every 6 hours in .github/workflows/events.yml. A calendar that fails keeps its last good list, so the page never empties.
//   node tools/events-sync.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'events.json');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const GRAPPLING = new Set(['1', '3', '4', '7']); // Smoothcomp category groups: BJJ, grappling, submission only, no-gi
// Order matters: an event listed by two calendars keeps the first one's entry.
const SOURCES = [
  { id: 'uaejjf', url: 'https://events.uaejjf.org/en/events/upcoming' },
  { id: 'ajp', url: 'https://ajptour.com/en/events/upcoming' },
  { id: 'smoothcomp', url: 'https://smoothcomp.com/en/events/upcoming' },
];

const titleCase = s => s.toLowerCase().replace(/(^|[\s(/-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(Ajp|Uae|Uaejjf|Bjj|Ibjjf|Adcc|Kbmz|Mma|Gcc)\b/g, w => w.toUpperCase())
  .replace(/\bNo[- ]?Gi\b/gi, 'No-Gi').replace(/\bGi\b/g, 'Gi').replace(/\b(And|Of|The|In)\b/g, w => w.toLowerCase());
const cleanCity = s => titleCase(String(s || '').trim()).replace(/^Alain$/, 'Al Ain');

function organiser(source, title, url) {
  if (/khaled\s+bin\s+mohamed|\bkbmz\b/i.test(title)) return 'KBMZ';
  if (source === 'uaejjf') return 'UAEJJF';
  if (source === 'ajp') return 'AJP';
  const host = (url.match(/^https?:\/\/([a-z0-9-]+)\.smoothcomp\.com/i) || [])[1];
  return host && host !== 'smoothcomp' ? host.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Smoothcomp';
}
const style = t => /no[- ]?gi/i.test(t) ? (/\bgi\s*(&|and|\/)\s*no[- ]?gi/i.test(t) ? 'Gi & No-Gi' : 'No-Gi') : 'Gi';

async function pull({ id, url }) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${id} answered ${res.status}`);
  const html = await res.text();
  const i = html.indexOf('var events = ');
  if (i < 0) throw new Error(`${id}: no event list on the page`);
  const raw = html.slice(i + 13);
  const list = JSON.parse(raw.slice(0, raw.indexOf('\n')).trim().replace(/;$/, ''));
  return list
    .filter(e => e.location_country === 'AE')
    .filter(e => id !== 'smoothcomp' || (e.categoryGroups || []).some(g => GRAPPLING.has(String(g))))
    .map(e => {
      // the style shows in its own column, so the title drops a trailing "- Gi & No-Gi"
      const title = titleCase(e.title.trim().replace(/\s+/g, ' ')).replace(/\s*-\s*(Gi\s*(&|And)\s*No-Gi|No-Gi|Gi)\s*$/i, '').replace(/\s+\d{4}-\d{4}\s*-\s*/, ' · ');
      return {
        id: `${id}-${e.id}`,
        organiser: organiser(id, e.title, e.url),
        title,
        style: style(e.title),
        start: e.startdate,
        end: e.enddate || e.startdate,
        city: cleanCity(e.location_city),
        url: e.url,
      };
    });
}

let old = { sources: {} };
try { old = JSON.parse(await readFile(OUT, 'utf8')); old.sources ||= {}; } catch {}

const sources = {};
const results = await Promise.allSettled(SOURCES.map(pull));
results.forEach((r, i) => {
  const id = SOURCES[i].id;
  if (r.status === 'fulfilled') sources[id] = { ok: true, at: new Date().toISOString(), events: r.value };
  else { console.warn(`${id} failed, keeping its last list: ${r.reason.message}`); sources[id] = { ...(old.sources[id] || { events: [] }), ok: false }; }
});

const today = new Date().toISOString().slice(0, 10);
const seen = new Set();
const events = SOURCES.flatMap(s => sources[s.id].events)
  .filter(e => (e.end || e.start) >= today)
  .filter(e => { const k = `${e.start}|${e.title.toUpperCase().replace(/[^A-Z0-9]/g, '')}`; if (seen.has(k)) return false; seen.add(k); return true; })
  .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));

const next = { source: 'smoothcomp', events, sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, { ok: v.ok, at: v.at, events: v.events }])) };
const same = JSON.stringify(old.events) === JSON.stringify(events);
next.syncedAt = same && old.syncedAt ? old.syncedAt : new Date().toISOString();
await mkdir(dirname(OUT), { recursive: true });
// written only when the list changed, so the workflow commits nothing on a quiet day
if (!same || !old.events) await writeFile(OUT, JSON.stringify(next, null, 1) + '\n');
console.log(`${events.length} upcoming UAE events (${SOURCES.map(s => `${s.id} ${sources[s.id].events.length}${sources[s.id].ok ? '' : ' (kept)'}`).join(', ')})${same ? ', no change' : ', written'}`);
