# Compact Disc Printer

A browser app for designing and printing CD packaging at home: front insert or booklet, back with spines, obi and disc face. Everything stays on your computer. There is no account and no server.

## Start it

You need [Node.js](https://nodejs.org) 20.19 or newer.

- **Windows:** double-click `start.bat`. The first run downloads the dependencies.
- **Any system:** run `npm install` once, then `npm start`.

Your browser opens with the app. After the first install it works offline.

To get the whole app as **one HTML file** that opens with a double-click and needs no Node.js, run `npm run build:single` and take `dist-single/index.html`. It is about 37 MB, because it includes the fonts.

## Vaporwave tools

- **Templates** (top bar): seven styles that fill the cover, spines, back, obi and disc from the album details, with your own picture or a drawing. **Minuit** has a plain rectangle where the picture goes. Drop a picture on it and it takes the frame and the warm black and white look. Undo brings the earlier design back.
- **Kit** (left panel): gradient backgrounds, patterns such as grid floors, striped suns and skylines, old computer windows, obi details and invented label logos.
- **Effects** (select a picture): VHS tape, colour shift, scanlines, dithering, halftone, grain and two-colour looks. The original picture is never changed.
- **Type** (select a text): Japanese and pixel fonts, italic for any font, fullwidth letters, chrome and neon styles, and Shrink to fit.
- **Album**: Japanese title, Japanese artist and price feed the obi.

## Spine and back texts

Artist and title from the Album panel fill every case edge, on one line that shrinks when it is too long. Tracks fill a two-column list on the back. The bottom left of the back shows artist and catalogue number once there is a catalogue number. Change, hide or relink each one under **Case edges and back** in the Album panel. Older projects keep their wording until you press **Use the usual texts** there. New text is white on a dark background picture.

## Print at the right size

1. Choose Export, then **Scale check**. Print it at **Actual size / 100%** with Fit to page off, and measure both 100 mm lines.
2. Export an **Outline test** on plain paper, cut it out and try it in your case.
3. Only then print the artwork on photo paper.

## Super Jewel Box

The back follows the Discpartner drawing for the Super Jewel Box King Size, new version (spec 5.019E, version 01.04), including the hinge recesses and locking area. A second supplier's cut path agrees within 0.2 mm. The 121 × 120 mm front comes from Digi Pres. Nobody has tried a print in a real case yet, so do an outline test first. Then tick the box in the Case window.

Measurements live in `src/profiles`. Raise `version` when you change them. Saved projects keep the measurements they were made with until you choose to update them.

## Development

| Command | What it does |
|---|---|
| `npm test` | Geometry, sorting, parsing, sheet planning and file validation |
| `npm run test:e2e` | Acceptance tests in Chromium (`npx playwright install chromium` first) |
| `npm run build` | Static site in `dist/` |

`docs/TESTING.md` lists what is covered and what still needs a printer and a case.

- `src/profiles` holds case measurements as versioned data. `src/model/geometry.ts` is the only code that reads them.
- `src/engine/scene.ts` draws the artwork through one interface with two outputs, screen and PDF, so both match.
- `src/engine/patterns.ts` and `src/engine/effects.ts` hold the drawings and picture effects. Kit parts are in `src/model/kit.ts`, templates in `src/model/templates.ts`.
- Text is shaped with HarfBuzz and exported as outlines.

The bundled fonts (Inter, Oswald, Playfair Display, Bodoni Moda, Space Mono, Orbitron, Press Start 2P, VT323, Monoton, Mr Dafoe, Pacifico, Noto Sans JP, Shippori Mincho, DotGothic16, Dela Gothic One, Reggae One, RocknRoll One, Rampart One, M PLUS Rounded 1c) are under the SIL Open Font License.
