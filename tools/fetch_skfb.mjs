// Catalogue (and, with a token, download) the Sketchfab models listed in tools/sketchfab-links.txt.
// Runs in GitHub Actions (the build container can't reach Sketchfab).
//  - Always: resolves short links, profiles and collections, reads each model's public metadata
//    (name, author, license, downloadable, face count) into assets/sketchfab/catalog.json + CATALOG.md.
//  - With SKETCHFAB_TOKEN set (a repo secret): downloads every model that its author made
//    downloadable, as GLB, into assets/sketchfab/raw/<slug>.glb for the optimise step.
import fs from 'fs';

const API = 'https://api.sketchfab.com/v3';
const TOKEN = process.env.SKETCHFAB_TOKEN || '';
const OUT = 'assets/sketchfab';
const MAX_MODELS_FROM_LISTS = 24; // per profile or collection
const MAX_DL_BYTES = 150e6;
fs.mkdirSync(OUT + '/raw', { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url, auth) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: auth && TOKEN ? { Authorization: 'Token ' + TOKEN } : {} });
    if (r.status === 429) { await sleep(5000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  }
  throw new Error('rate limited: ' + url);
}
async function resolve(url) {
  if (!/skfb\.ly/.test(url)) return url;
  // skfb.ly/<code> forwards to sketchfab.com/s/<code>, which forwards to the model. Try both,
  // with a pause between attempts (the short-link host throttles bursts), and read the model id
  // from the final URL or, failing that, from the page.
  const code = url.split('/').pop();
  let last = '';
  for (let i = 0; i < 3; i++) {
    for (const u of [`https://sketchfab.com/s/${code}`, url]) {
      try {
        const r = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', Accept: 'text/html' } });
        if (/[0-9a-f]{32}/.test(r.url) || /\/collections\//.test(r.url)) return r.url;
        const html = await r.text();
        const m = html.match(/sketchfab\.com\/(?:3d-models\/[^"'\s<>]*?[0-9a-f]{32}|models\/[0-9a-f]{32}|[^"'\s<>\/]+\/collections\/[^"'\s<>]*?[0-9a-f]{32})/)
          || html.match(/"uid"\s*:\s*"([0-9a-f]{32})"/);
        if (m) return m[1] ? `https://sketchfab.com/models/${m[1]}` : 'https://' + m[0];
        last = `${r.status} ${r.url} ${html.slice(0, 120).replace(/\s+/g, ' ')}`;
      } catch (e) { last = e.message; }
    }
    await sleep(15000 * (i + 1));
  }
  throw new Error('could not resolve ' + url + ': ' + last);
}
const uidOf = (u) => (u.match(/([0-9a-f]{32})(?:[/?#]|$)/) || [])[1];

const links = fs.readFileSync('tools/sketchfab-links.txt', 'utf8').split(/\s+/).filter(Boolean);
const uids = new Map(); // uid -> source link
const notes = [];
for (const link of links) {
  try {
    const url = await resolve(link);
    if (/\/collections\//.test(url)) {
      const cuid = uidOf(url);
      const res = await getJSON(`${API}/collections/${cuid}/models?count=${MAX_MODELS_FROM_LISTS}`);
      for (const m of res.results || []) uids.set(m.uid, link);
      notes.push(`collection ${url}: ${res.results?.length || 0} models`);
    } else if (/\/3d-models\/|\/models\//.test(url)) {
      const uid = uidOf(url); if (uid) uids.set(uid, link); else notes.push('no uid in ' + url);
    } else if (/^https:\/\/sketchfab\.com\/[^/]+\/?$/.test(url)) {
      const user = url.replace(/\/$/, '').split('/').pop();
      const res = await getJSON(`${API}/models?user=${encodeURIComponent(user)}&downloadable=true&sort_by=-likeCount&count=${MAX_MODELS_FROM_LISTS}`);
      for (const m of res.results || []) uids.set(m.uid, link);
      notes.push(`profile ${user}: ${res.results?.length || 0} downloadable models`);
    } else notes.push('unrecognised link ' + link + ' -> ' + url);
  } catch (e) { notes.push(`FAILED ${link}: ${e.message}`); }
  await sleep(/skfb\.ly/.test(link) ? 8000 : 400); // short-link host challenges fast clients
}

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const catalog = [];
for (const [uid, src] of uids) {
  try {
    const m = await getJSON(`${API}/models/${uid}`);
    const entry = {
      uid, slug: slugify(m.name) + '-' + uid.slice(0, 6), name: m.name, author: m.user?.displayName || m.user?.username,
      authorUrl: m.user?.profileUrl, url: m.viewerUrl, source: src,
      license: m.license?.label || m.license?.slug || (m.isDownloadable ? 'unknown' : 'not downloadable'),
      licenseUrl: m.license?.url, downloadable: !!m.isDownloadable, faces: m.faceCount, vertices: m.vertexCount,
      tags: (m.tags || []).map((t) => t.name), categories: (m.categories || []).map((c) => c.name),
      description: (m.description || '').slice(0, 300), file: null,
    };
    if (TOKEN && entry.downloadable) {
      try {
        const d = await getJSON(`${API}/models/${uid}/download`, true);
        const pick = d.glb || d.gltf;
        if (pick && pick.size < MAX_DL_BYTES) {
          const r = await fetch(pick.url);
          const buf = Buffer.from(await r.arrayBuffer());
          const ext = d.glb ? 'glb' : 'zip';
          fs.writeFileSync(`${OUT}/raw/${entry.slug}.${ext}`, buf);
          entry.file = `${entry.slug}.${ext}`; entry.bytes = buf.length;
        } else entry.skipped = pick ? `too big (${Math.round(pick.size / 1e6)} MB)` : 'no glb/gltf archive';
      } catch (e) { entry.skipped = 'download failed: ' + e.message; }
    }
    catalog.push(entry);
  } catch (e) { notes.push(`FAILED model ${uid}: ${e.message}`); }
  await sleep(400);
}

fs.writeFileSync(`${OUT}/catalog.json`, JSON.stringify({ fetched: new Date().toISOString(), token: !!TOKEN, notes, models: catalog }, null, 1));
const md = ['# Sketchfab models', '', `Fetched ${new Date().toISOString()} ${TOKEN ? '(with token: downloadable models saved)' : '(metadata only: no SKETCHFAB_TOKEN secret)'}`, '',
  '| Model | Author | License | Downloadable | Faces | File |', '|---|---|---|---|---|---|',
  ...catalog.map((m) => `| [${m.name.replace(/\|/g, '/')}](${m.url}) | ${m.author} | ${m.license} | ${m.downloadable ? 'yes' : 'no'} | ${m.faces ?? ''} | ${m.file || m.skipped || ''} |`),
  '', '## Notes', ...notes.map((n) => '- ' + n)];
fs.writeFileSync(`${OUT}/CATALOG.md`, md.join('\n') + '\n');
console.log(md.join('\n'));
