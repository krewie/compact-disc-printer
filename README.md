# Compact Disc Printer

A browser app for designing and printing CD packaging at home: front insert or booklet, back with spines, obi and disc face. Everything stays on your computer. There is no account and no server.

## Start it

You need [Node.js](https://nodejs.org) 20.19 or newer.

- **Windows:** double-click `start.bat`. The first run downloads the dependencies.
- **Any system:** run `npm install` once, then `npm start`.

Your browser opens with the app. After the first install it works offline.

To get the whole app as **one HTML file** that opens with a double-click and needs no Node.js, run `npm run build:single` and take `dist-single/index.html`. It is about 31 MB, because it includes the fonts.

## Print at the right size

1. Choose Export, then **Scale check**. Print it at **Actual size / 100%** with Fit to page off, and measure both 100 mm lines.
2. Export an **Outline test** on plain paper, cut it out and try it in your case.
3. Only then print the artwork on photo paper.

## Super Jewel Box measurements are provisional

The outer size, 152.4 × 131.2 mm, and the 121 × 120 mm booklet come from Digi Pres. The fold positions and corners are assumptions, and the hinge recesses and locking areas are not drawn. The app says so in the Case window and marks each measurement. To replace them, edit `src/profiles/sjb-standard.json` and raise `version`. Saved projects keep the measurements they were made with until you choose to update them.

## Development

| Command | What it does |
|---|---|
| `npm test` | Geometry, sorting, parsing, sheet planning and file validation |
| `npm run test:e2e` | Acceptance tests in Chromium (`npx playwright install chromium` first) |
| `npm run build` | Static site in `dist/` |

`docs/TESTING.md` lists what is covered and what still needs a printer and a case.

- `src/profiles` holds case measurements as versioned data. `src/model/geometry.ts` is the only code that reads them.
- `src/engine/scene.ts` draws the artwork through one interface with two outputs, screen and PDF, so both match.
- Text is shaped with HarfBuzz and exported as outlines.

The bundled fonts (Inter, Oswald, Playfair Display, Space Mono, Noto Sans JP, Shippori Mincho) are under the SIL Open Font License.
