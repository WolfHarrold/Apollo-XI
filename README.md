# Apollo-XI

Two 3D web pages about Apollo 11. Both run in a web browser on a phone or a computer. You do not need to install anything.

## Open It

| Page | What it is | Live link |
|---|---|---|
| **Tranquility At Ant Scale** | Fly over the Apollo 11 landing site at the size of an ant. Visit the Lunar Module, the flag, the experiments, the Command Module and its scanned interior. | https://wolfharrold.github.io/Apollo-XI/ |
| **Apollo XI: Inside Columbia** | A guided tour of the Command Module Columbia from Smithsonian scans. Look around the cabin, follow 10 numbered stops and turn the real crew hatch. | https://wolfharrold.github.io/Apollo-XI/columbia/ |

## Tranquility At Ant Scale

An explorable 3D surface of the Moon at the Apollo 11 landing site, seen from the size of an ant. You fly low over craters, pebbles and astronaut bootprints toward the Lunar Module, past the Command Module and into its scanned interior. The sun is low and Earth hangs overhead.

It is built with [three.js](https://threejs.org/) (r187). The terrain is procedural and at real scale, so a single pebble looks like a boulder when you are down at ant height.

### What Is In The Scene

- **Lunar Module** at real size, with gold foil, footpads and surface probes.
- **Surface hardware:** the flag, the TV camera, the seismometer, the laser reflector and the solar wind foil.
- **Little West crater**, the blast zone under the LM and astronaut bootprints.
- **Command Module Columbia:** the real exterior scan, the real crew hatch scan and the scanned interior.
- **Extras:** a real-scale Starship launch site 300 m west of the LM and a SpaceX-style lunar base around it. A ring of markers keeps 75 m clear around the Apollo 11 site.

### Controls

- **Touch (phones and tablets):** drag on the left half of the screen to fly. Drag anywhere else to look. Hold **Up** or **Down** to change height. Use `−` and `+` for speed.
- **Desktop:** `W A S D` or the arrow keys fly where you look. Drag the mouse to look. `Space` or `E` goes up. `Q` or `Shift` goes down. The scroll wheel changes speed.
- **Places menu:** jumps you to a spot, for example the first bootprint, the LM footpad, the flag, the Command Module hatch or the inside of the capsule.
- **Stats:** Places → Show stats (or add `?stats` to the URL) shows frame rate, draw calls and triangle count.
- **AR (Android):** Places → See the Lander in your room opens `site/lm_ar.glb`, a life-size copy of the LM, in Google's Scene Viewer.

### Open At A Place

Add `?place=` and a place ID to the link to open straight at that spot. Example: https://wolfharrold.github.io/Apollo-XI/?place=cmin

| ID | Place | ID | Place |
|---|---|---|---|
| `ant` | Ant's eye | `tv` | TV camera |
| `print` | Bootprint | `lw` | Little West crater |
| `pad` | LM footpad | `base` | Lunar base |
| `lmtop` | Above the Lunar Module | `solar` | Solar farm |
| `flag` | Foot of the flag | `pad2` | Landing pad |
| `cmwin` | Command Module hatch | `starship` | Starship launch tower |
| `cmin` | Inside the capsule | `towertop` | Top of the tower |
| `easep` | Experiments left behind | `high` | High above the site |

## Apollo XI: Inside Columbia

A first-person tour of the Apollo 11 Command Module Columbia, built from the Smithsonian 3D scans of the cabin and the crew hatch.

- Look around the cabin and step through 10 numbered stops. Each stop has a short fact and its source.
- Open the hatch, or select **Hatch** at the top to turn the real hatch around on its own.
- Use **Model detail → Low** on older phones.

The page is in `columbia/`. Its models are in `columbia/models/` (high and low detail of the cabin and the hatch).

## Project Layout

```
site/              Tranquility At Ant Scale, ready to serve: index.html, bundled main.js and models
src/               source for the moon scene (main.js, terrain.js, easep.js, launchsite.js, lunarbase.js)
columbia/          Apollo XI: Inside Columbia (one HTML file, fonts and models)
assets/si/         Smithsonian web models of the cabin and hatch, fetched by tools/fetch_si.mjs
assets/sketchfab/  a library of Sketchfab models (the pages do not use them yet); CATALOG.md lists authors and licences
tools/             fetch and build scripts
```

GitHub Pages serves the `gh-pages` branch. It holds a copy of `site/` at the top level and `columbia/` in its own folder.

## Run It On Your Computer

You need Node.js 18 or newer. The `.glb` models load over HTTP, so open the pages through a local server, not as a `file://` path.

```bash
npm install
npm run build      # bundles src/ into site/main.js with esbuild
npm run serve      # serves site/ at http://localhost:8080
```

`npm start` does both. To open the Columbia tour, serve the whole repo and open the `columbia/` folder:

```bash
npx --yes http-server . -p 8080 -c-1
# then open http://localhost:8080/columbia/
```

The Columbia page loads three.js from the jsDelivr CDN, so it needs an internet connection.

## Model Credits

- **Command Module interior, exterior and crew hatch:** *Command Module, Apollo 11* and *Hatch, Crew, Apollo 11* 3D scans, Smithsonian National Air and Space Museum, via [Smithsonian 3D](https://3d.si.edu/) (Smithsonian Open Access, CC0). They were made smaller for the web with [gltf-transform](https://gltf-transform.dev/) (meshopt geometry, WebP textures).
- **Hatch part names:** Project Egress technical drawings by Andrew Barth, 2019.
- **Lunar Module:** "Apollo Lunar Module" from [nasa/NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources), used under the [NASA media usage guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/).
- **Surface hardware (TV camera, seismometer, laser reflector, solar wind foil, flag):** modelled part by part in `src/easep.js` and `src/main.js` from the real dimensions and the Apollo 11 surface photos.
- **Terrain, regolith, footprints, Starship launch site, lunar base and sky:** procedural, made in code.
- **Sketchfab library:** each model keeps its author's licence (CC BY or CC BY-NC-SA). Authors and links are in `assets/sketchfab/CATALOG.md`.

This is an independent fan project. It is not affiliated with or endorsed by NASA or the Smithsonian.
