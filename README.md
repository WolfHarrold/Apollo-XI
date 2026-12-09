# Apollo-XI

**Tranquility at ant scale**: an explorable 3D surface of the Moon at the Apollo 11 landing site, seen from the size of an ant. You fly low over craters, pebbles and astronaut bootprints toward the Lunar Module, past the Command Module and into its scanned interior. The sun is low and Earth hangs overhead.

It's built with [three.js](https://threejs.org/) (r187). The terrain is procedural and at real scale, so a single pebble looks like a boulder when you're down at ant height.

## Controls

- **Touch (phones and tablets):** drag on the left half of the screen to fly and drag anywhere else to look. Hold **Up** or **Down** to change height, and use `−`/`+` for speed.
- **Desktop:** `W A S D` or the arrow keys fly where you look, and you drag the mouse to look. `Space`/`E` goes up and `Q`/`Shift` goes down. The scroll wheel changes speed.
- The **Places** menu jumps you to spots like the first bootprint, the LM footpad, the flag, the Command Module hatch and the inside of the capsule.

- **Stats:** Places → Show stats (or add `?stats` to the URL) shows frame rate, draw calls and triangle count.
- **AR (Android):** Places → See the Lander in your room opens `site/lm_ar.glb`, a life-size copy of the LM, in Google's Scene Viewer. Rebuild it with `node tools/make-ar-glb.mjs site/lm.glb site/lm_ar.glb` (needs `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, `meshoptimizer` and `sharp`).
Add `?place=cmin` (or any Places id: ant, print, pad, lmtop, flag, cmwin, cmin, high) to open straight at that spot.

## Project layout

```
src/        source (main.js = scene, controls, models; terrain.js = procedural terrain + footprints)
site/       ready-to-serve build: index.html, bundled main.js, lm.glb, cm_interior.glb
```

`site/` is already built, so it runs as-is from any static web server (GitHub Pages works too).

## Build and run

You need Node.js 18 or newer.

```bash
npm install
npm run build     # bundles src/ -> site/main.js with esbuild
npm run serve     # serves site/ at http://localhost:8080
```

`npm start` does both. The `.glb` models load over HTTP, so open the page through a server and not as a `file://` path.

## Model credits

- **Command Module interior:** *Apollo 11 Command Module "Columbia"* interior scan, Smithsonian National Air and Space Museum, via [Smithsonian 3D](https://3d.si.edu/) (CC0). It was compressed for the web with [gltf-transform](https://gltf-transform.dev/) `optimize` (meshopt geometry, 2K WebP textures, 50% simplification), which took it from 40 MB to 6.5 MB.
- **Lunar Module:** "Apollo Lunar Module" from [nasa/NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources), used under the [NASA media usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/).
- **Command Module exterior:** modeled procedurally in code and sized to enclose the interior scan.
- **Terrain, regolith, footprints, flag, sky:** procedural, generated in `src/terrain.js` and `src/main.js`.

This is an independent fan project and isn't affiliated with or endorsed by NASA or the Smithsonian.
