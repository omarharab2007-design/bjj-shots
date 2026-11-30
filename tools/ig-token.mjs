#!/usr/bin/env node
// Turn the client's Instagram approval into the site's access token, without the token ever being shown.
//   node tools/ig-token.mjs
// It asks for 3 things (pasted into this Terminal only, never into a chat):
//   1. the app's Login URL (developers.facebook.com → BJJ Shots Site Feed → Use cases → Instagram API → step 1, Copy)
//   2. the full address the client landed on after tapping Allow (it contains code=...; works for about an hour, once)
//   3. the app secret (App settings → Basic → App secret → Show), typed hidden
// It swaps the code for a token, makes it long-lived, checks it can read @bjj__shots, and copies it to the clipboard.
// Then paste it into GitHub: repo Settings → Secrets and variables → Actions → New repository secret → IG_TOKEN.
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

function ask(q, hidden = false) {
  return new Promise((res) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(q); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); res(a.trim()); });
  });
}
const fail = (m) => { console.error('\n✗ ' + m); process.exit(1); };
const clean = (s) => String(s).replace(/(access_token|client_secret|code)=[^&\s"]+/g, '$1=***');
async function call(url, opts) {
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.error_message) throw new Error(clean(j.error?.message || j.error_message || `${r.status} ${r.statusText}`));
  return j;
}

const login = new URL(await ask('1) Paste the Login URL: '));
const landed = new URL(await ask('2) Paste the address he landed on (with code=): '));
const secret = await ask('3) Paste the app secret (hidden): ', true);
const clientId = login.searchParams.get('client_id') || login.searchParams.get('app_id');
const redirect = login.searchParams.get('redirect_uri');
const code = (landed.searchParams.get('code') || '').replace(/#_$/, '');
if (!clientId || !redirect) fail('The Login URL has no client_id or redirect_uri. Copy it again from step 1.');
if (!code) fail('That address has no code= in it. Ask him for the full address bar after he taps Allow.');
if (!secret) fail('No app secret given.');

let token, kind;
try {
  if (/instagram\.com$/.test(login.hostname)) {
    // Instagram Login: short-lived token, then the 60-day one
    const body = new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: 'authorization_code', redirect_uri: redirect, code });
    const short = await call('https://api.instagram.com/oauth/access_token', { method: 'POST', body });
    const long = await call(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(secret)}&access_token=${encodeURIComponent(short.access_token)}`);
    token = long.access_token; kind = 'instagram';
  } else {
    // Facebook Login for Business (unified login config): the code gives the business token directly
    const j = await call(`https://graph.facebook.com/v21.0/oauth/access_token?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirect)}&client_secret=${encodeURIComponent(secret)}&code=${encodeURIComponent(code)}`);
    token = j.access_token; kind = 'facebook';
  }
} catch (e) { fail('Meta refused the swap: ' + e.message + '\n  (A code works once and for about an hour. If it is older or was used, he taps the Login URL again.)'); }

// check it reads his account (Instagram-login token: graph.instagram.com; unified-login token: graph.facebook.com)
const q = 'fields=username,media_count,followers_count&access_token=' + encodeURIComponent(token);
let me = await call('https://graph.instagram.com/v21.0/me?' + q).catch(() => null);
if (!me) {
  const dbg = await call(`https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`).catch(() => null);
  let id = (dbg?.data?.granular_scopes || []).filter(g => /^instagram_/.test(g.scope)).flatMap(g => g.target_ids || [])[0];
  if (!id) {
    const acc = await call('https://graph.facebook.com/v21.0/me/accounts?fields=instagram_business_account&access_token=' + encodeURIComponent(token)).catch(() => null);
    id = (acc?.data || []).find(p => p.instagram_business_account)?.instagram_business_account.id;
  }
  if (id) me = await call(`https://graph.facebook.com/v21.0/${id}?` + q).catch(() => null);
}
if (me) console.log(`\n✓ Token works: @${me.username}, ${me.media_count} posts, ${me.followers_count} followers.`);
else console.log('\n! Token received (type: ' + kind + ') but it could not read the Instagram account yet. Save it anyway and tell Claude.');

execFileSync('pbcopy', { input: token });
console.log('✓ Copied to the clipboard (not shown). Now paste it into GitHub as the secret IG_TOKEN.\n  Then copy something else so it leaves the clipboard.');
