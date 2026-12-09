// Fetch Smithsonian 3D web derivatives (CC0) into assets/si/<name>/.
// Runs in GitHub Actions, because the Claude sandbox can't reach 3d-api.si.edu. Node 20+.
import fs from 'fs';
import path from 'path';

const PKGS = {
  cm: 'd8c63e8a-4ebc-11ea-b77f-2e728ce88125',    // Command Module, Apollo 11 (CC0)
  hatch: 'e7514eea-3f12-490d-a2d0-999f2a1a70f7', // Hatch, Crew, Apollo 11 (CC0)
};
const OUT = 'assets/si';
const log = [];
fs.mkdirSync(OUT, { recursive: true });

for (const [name, uuid] of Object.entries(PKGS)) {
  let doc = null, base = null;
  for (const u of [
    `https://3d-api.si.edu/content/document/3d_package:${uuid}/document.json`,
    `https://3d-api.si.edu/content/document/${uuid}/document.json`,
  ]) {
    const r = await fetch(u);
    log.push(`${r.status} ${u}`);
    if (r.ok) { doc = await r.json(); base = u.replace(/document\.json$/, ''); break; }
  }
  if (!doc) continue;
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'document.json'), JSON.stringify(doc, null, 1));
  for (const [mi, m] of (doc.models || []).entries()) {
    for (const d of m.derivatives || []) {
      if (!/^(medium|high|low)$/i.test(d.quality || '')) continue;
      for (const a of d.assets || []) {
        if (!a.uri || !/\.(glb|gltf)$/i.test(a.uri)) continue;
        const url = new URL(a.uri, base).href;
        const r = await fetch(url);
        log.push(`${r.status} model${mi} ${d.usage} ${d.quality} ${url}`);
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 95e6) { log.push(`  skipped: ${buf.length} bytes is over GitHub's file limit`); continue; }
        fs.writeFileSync(path.join(dir, `m${mi}_${d.quality.toLowerCase()}_${path.basename(a.uri)}`), buf);
        log.push(`  saved ${buf.length} bytes`);
      }
    }
  }
}
// list the full-resolution download links on the object pages (for the exterior scan)
for (const page of ['https://3d.si.edu/object/3d/command-module-apollo-11:d8c63e8a-4ebc-11ea-b77f-2e728ce88125']) {
  try {
    const r = await fetch(page); const html = await r.text(); log.push(`${r.status} ${page}`);
    const links = [...new Set(html.match(/https?:[^"'\s<>]+\.(zip|obj|glb|gltf|usdz)/gi) || [])];
    for (const l of links) log.push(`  link ${l}`);
    fs.writeFileSync(path.join(OUT, 'cm-page.html'), html);
  } catch (e) { log.push(`ERR ${page} ${e}`); }
}
fs.writeFileSync(path.join(OUT, 'fetch-log.txt'), log.join('\n') + '\n');
console.log(log.join('\n'));
