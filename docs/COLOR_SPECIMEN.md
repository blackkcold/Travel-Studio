# 色彩标本 · weekly candidate

Main baseline: v1.6.0 (d366c9d). This draft targets a future minor version; version, lockfile, tag, public site and project package remain unchanged. The main branch lacks ROADMAP.md and DESIGN_SYSTEM.md (older draft #2 is not published); this focused tool does not supersede those drafts.

## What changes

One actual photograph becomes an editorial specimen: its whole image remains visible, up to five observed RGB colors are laid out as equal editorial swatches (not claimed proportions), and users can replace any selected color by sampling a spot on the image or entering normalized coordinates. A monochrome photo can legitimately have fewer swatches. Both portrait 4:5 (1800 × 2250) and horizontal 8:5 (2400 × 1500) have their own geometry. No map is inferred, no coordinate is printed, and no AI model is used. Optional title/date are editable; export doesn't copy original EXIF. Preview and export share one renderer.

Enter from the homepage navigation or workspace toolbar, use an existing project photo or import via the existing photo service. The original remains untouched. Draft save is explicitly browser-local for this project/photo; it is not a portable .travelstudio artwork. The PNG is the shareable deliverable. sRGB values reflect browser-decoded reduced pixels with a local 3×3 mean, not calibrated colorimetry, not Pantone matching and not an objective place identity.

## References / decision

- Pinterest search attempted: https://www.pinterest.com/search/pins/?q=photography%20colour%20palette%20editorial (public search index and direct page were inaccessible; no pin viewed). Public index reference for the principle that limited contrast colors can anchor an editorial palette: https://kcolor.co/blog/collections/kcolors-top-50-pinned-palettes-on-pinterest/ . No pin art, brand layout, colors or assets reused.
- Artist reference, Julieanne Kost's Color of Place: https://blog.adobe.com/en/publish/2019/02/20/color-of-place-julieanne-kosts-color-palettes-from-around-the-world . Place memory through chosen photographic hues, not an objective geographic fingerprint. We preserve the complete image and interactive sample points rather than reproducing Kost's blurred panorama.
- GitHub reference: https://github.com/lokesh/color-thief (MIT), image-derived representative palettes and normalized regions. We use a separate bounded histogram and local 3×3 sample implementation in M08 rather than importing or copying the package.

## Verification

Run npm run check, npm test, npm run build, and the dedicated Playwright color-specimen.e2e.spec.ts. Fixtures are existing synthetic public test data, not user photos. No map or network service is needed for the new tool. Test explicit draft restore, transparent/monochrome and outside-image rejection, desktop and mobile entry and decoded native PNG dimensions. The exact browser/device and screenshot evidence belong to the draft PR, not a claim of release.
