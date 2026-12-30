# Acceptance tests

Numbers refer to section 8 of the specification. "Automated" means `npm run test:e2e` in Chromium or `npm test`.

| Test | Automated | Still open |
|---|---|---|
| 1 Physical dimensions | A4 size, trim and fold positions within 0.01 mm for both cases, identical at 25% and 200% zoom. Calibration lines are 100 mm. | Print the scale check and measure it. |
| 2 Case fit | The exported outline equals the case data, which was transcribed from the cited drawing and cross-checked against a second supplier's vector file (within 0.2 mm). Standard has two spines, SJB has four. | **Paper dummy in a real Super Jewel Box:** hinges, latch and the reading direction of all four edges. |
| 3 Layer independence | One photo twice with separate crops, logo above, reorder, lock, hide, undo, redo, original bytes unchanged | |
| 4 Portable save | Opens in a clean browser profile with an identical project and PDF. An added font travels with it. | |
| 5 Metadata | FLAC and MP3 with tracks 1, 10, 2, a missing title, Japanese tags, a damaged file and two covers. Only linked spines change. Edges and the back panel line fill in on one line each, readable on a dark photo. Older projects keep their wording until asked. | |
| 6 Booklet and obi | Page order, folds, 「東京の夜。」 with Latin text, PDF compared with the screen | Two-sided print on a real printer |
| 7 Disc mask | 1417 px PNG, transparent hole and edge, reversed diameters refused | Print on a disc |
| 8 Export fidelity | Gradients, opacity, multiply, screen, overlay, shadow, colour adjustment and Japanese text compared in PDF.js. 127 ppi warning. | |
| 9 Recovery | Reload after autosave, corrupt project refused, unreadable audio reported, no network requests | A full browser store has not been provoked |
| Vaporwave tools | All seven templates applied with no warnings, also with long names, and front, back and obi compared with the PDF. A dropped picture takes the place of the rectangle in Minuit. Effects, slanted Japanese and kit parts compared with the PDF. Version 1 projects still open. | Print a dithered or halftone picture and judge the dot size |

## Known limits

- Tested in Chromium only. Edge uses the same engine. **Firefox has not been run.** There, Save downloads a new copy each time, because Firefox cannot write back to a chosen file.
- SVG pictures become 600 ppi pixels in the PDF. Text, shapes, gradients and barcodes stay vector. Shadows are 300 ppi pixels.
- Picture effects become pixels in the PDF, 2400 to 4800 along the longest side. Kit patterns stay vector.
- Fonts without an italic are slanted by 12°.
- Colours are sRGB. There is no CMYK or printer profile support.
- Right-to-left scripts are not reordered within mixed lines.
- Added fonts must be `.ttf` or `.otf`. A font whose license flags restrict embedding is not put in the project file, so other computers must add it again.

## Next step

Do the physical tests in the right-hand column and record the results here.
