# AGENTS.md: Apollo-XI

This file tells AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini CLI and others) how to work on this repo. People read README.md. Format: https://agents.md

## Project Overview

"Tranquility at ant scale": an explorable 3D surface of the Moon at the Apollo 11 landing site, seen at the size of an ant. It includes the Lunar Module and the Command Module Columbia (cabin and crew hatch) from Smithsonian 3D scans. Built with three.js (r187).

## Files

- `src/`: the source code (`main.js`, `terrain.js`, `lunarbase.js`, `launchsite.js`). Make code changes here.
- `site/`: the published page. `site/main.js` is built output. Do not edit it by hand.
- `site/*.glb`: the 3D models that the page loads.
- `assets/si/` and `assets/sketchfab/`: source scans. The GitHub Actions in `.github/workflows/` fetch them.
- `tools/`: scripts that fetch and prepare models.
- `index.html` (root): sends the browser to `site/`.

## Build And Test

1. `npm install`
2. `npm run build`: bundles `src/main.js` into `site/main.js` with esbuild.
3. `npm run serve`: serves `site/` at http://localhost:8080.
4. Open the page. Go to each item in the Places menu. Make sure that the console shows no errors.
5. Add `?stats` to the address to check the frame rate on a phone.

- There is no unit test suite.
- After a change to `src/`, run the build and commit the new `site/main.js`.

## Code Style And Look

- Use plain JavaScript modules and three.js only. Do not add a framework.
- Keep real-world scale (1 unit = 1 metre).
- Keep the current look: low sun, black sky, Earth overhead and gold accents.
- Keep the touch controls (left half flies, right half looks) and the desktop keys in README.md.

## Assets And Licences

- The repo is large (about 235 MB). Ask Davi before you add a file over 10 MB.
- Compress each new model with gltf-transform (meshopt and WebP) before you add it to `site/`.
- Keep the "Model credits" section of README.md correct. Check the licence of each new model before you add it.
- This is a fan project. Do not imply that NASA or the Smithsonian made or approved it.

## Rules For Every Agent

- **Owner:** Davi (Wolf Harrold). He is a beginner coder. After each change, explain what you did in short, plain steps.
- **Writing:** Write replies and page text in short, plain ASD-STE100 style (ASD-100). Use Australian spelling and English only. Use Title Case for titles.
- **Access:** Meet WCAG 2.1 AA (HCD-100). Make each page work on a phone first. Keep text contrast at 4.5:1 or more and touch targets at 44 px or more. Keep a visible keyboard focus. Stop animation when the device asks for reduced motion.
- **Facts:** Do not invent facts. If a fact is missing, ask Davi. On a public page, link each fact to its source.
- **Secrets:** Never write an API key, password or token in a file or a commit.
- **Privacy:** Keep home and work separate. Put no Employment Plus data and no personal details in this repo. In screenshots, hide names, emails, IDs and exact times.
- **Scope:** Change only what the task needs. Ask Davi before you delete a file, add a dependency or rename the repo.
- **Commands:** You can run the commands in "Build And Test". Do not run deploy commands.

## Commits And Pull Requests

- Work on a new branch. Open a pull request. Davi reviews and merges it.
- Write a short commit message that says what changed and why.
- Do the checks in "Build And Test" before you commit.

## About This File

- This file is the master set of agent rules for this repo. If a CLAUDE.md file exists, it only imports this file.
- When a rule changes, update this file in the same pull request.
- If a sub-folder needs different rules, add an AGENTS.md file in that folder. The nearest file wins.
