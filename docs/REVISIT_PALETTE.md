# Revisit palette / 重游色谱

Weekly candidate for 2027-01-01; isolated from main eb7e7bc and release v1.6.0. Proposed minor feature, no version change or release in this PR.

## Rationale and design references

- [Pinterest search: travel photography color palette editorial](https://www.pinterest.com/search/pins/?q=travel%20photography%20color%20palette%20editorial) could not be retrieved directly. The creator's [public collection of popular Pinterest palettes](https://kcolor.co/blog/collections/kcolors-top-50-pinned-palettes-on-pinterest/) provides a usable adjacent reference: let the photographs lead; employ limited, clearly labeled swatches and consistent typographic hierarchy. No pin artwork or specific palette is reused.
- [Color Thief](https://github.com/lokesh/color-thief) is a reference for photo-derived dominant colors; the implementation here independently samples a bounded canvas, does not copy its code, and adds no package dependency.
- [Color Walk Card](https://colorwalkcard.com/) illustrates photo-to-palette cards. This proposal instead grounds a comparison in two confirmed visit IDs of the same place, with independently editable colors and two intact photographs.
- Existing draft #11 is a single-photo specimen; #5 is a trip contact sheet; #4 is a same-place image wipe. This feature is a separate two-visit field sheet, not a new version of any of those. Branches #2/#3/#4/#5/#11 were reviewed for file overlap. No existing draft was edited.

## Use

Travel map → 我的行程 → 重游色谱. Choose one place with two independent, confirmed, photo-bearing visits. Choose each visit, then each photo; adjust or reset the four swatches independently. No guesses based on location names or overlapping dates. Select optional place/time captions, and download a native 1800×2400 PNG. Image pixels are fitted without cropping. A/B are chosen comparison slots, not a chronology assertion. Date-only evidence is marked 仅日期, with same-day order uncertainty only for a same-date pair. Both preview and export use the same renderer, Noto and a paper layout. No changes are written to the project, photo, time evidence, source or original EXIF; edits exist only in the active editor. No network call or map lookup is introduced. Hiding labels does not redact the photograph or required source credit (which may itself disclose place/time). Credit wraps at whole label/URL boundaries where possible without orphaning a final character. Required attribution is retained, and export fails instead of clipping a credit that will not fit.

## January UX audit

Real headless Chromium at 1440×900, 768×1024, 390×844; 11 captures per width (home, travel project, empty map, journey, photos, visit management, photo print, artwork, templates, layout, and export). No document-level horizontal overflow or uncaught page errors across those 33 captures. External map requests intentionally blocked; no claim of testing live map providers, physical GPU or devices. The explicit interaction test reproduced keyboard focus escaping the open travel-project dialog on first Shift+Tab on all three widths (focus landed on the underlying rose-window style carousel). Fix: shared Modal confines initial and wraparound Tab/Shift+Tab to the topmost dialog, filters hidden/disabled/inert controls, restores the opener on close and handles Escape without propagating to the lower layer. Tested through the actual travel-project entry at all three widths.

This is a deliberately bounded usability correction; the lower-priority mobile long-scroll layout and visible empty-preview affordances merit future evaluation with real-device testing. It does not rewrite global layout, assets or 3D.

## Acceptance

- npm check and production build; unit suite 319 passed, 2 existing skipped. Six pure revisit tests cover eligible groups, confirmed identities, extraction, and attribution.
- Existing visits browser suite includes two focused scenarios: A→B→A photo import and independent palette editing; real download and pixel/PNG checks; project package before/after preservation; mobile no horizontal overflow; no external POST or page errors; modal keyboard behavior at three viewport widths.
- Offline maps are intentional. The local test browser is Chromium Headless Shell 158.0.8127.18; video disabled only in the temporary local browser configuration because the normal Playwright browser CDN was unavailable. Existing CI and Playwright configuration are unchanged.
- Real photographic sample (not actual user's photos): USGS public domain [1941 image](https://www.usgs.gov/media/images/muir-and-riggs-glaciers-muir-inlet-alaska-1941) and [2004 image](https://www.usgs.gov/media/images/muir-and-riggs-glaciers-muir-inlet-alaska-2004), [repeat photography documentation](https://www.usgs.gov/media/before-after/muir-and-riggs-glaciers-retreat-between-1941-2004). Authors W.O. Field and Bruce Molnia are retained in output. [NOAA station 9452584](https://tidesandcurrents.noaa.gov/stationhome.html?id=9452584) was used as a regional reference, not claimed to be a camera coordinate. Both date-only observations are independent; no location of the user or real customer data is included. The example illustrates the presentation, not a scientific causal color comparison. Private evidence from app import and native export is not committed.
