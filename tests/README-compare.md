# Image comparison regression

Run from the repository root with Playwright available:

```sh
node tests/compare-browser.cjs
```

Optional environment variables:

- `PLAYWRIGHT_MODULE`: path to an existing Playwright module, instead of resolving `playwright` from this repository.
- `COMPARE_BROWSER`: an installed Chromium/Edge executable; the browser always launches headlessly.
- `COMPARE_QA_DIR`: screenshot destination. Defaults to the Hermes scratch cache under local app data.
- `COMPARE_LIVE_URL`: deployed Image Browser UI URL, for example `http://127.0.0.1:8188/gemini-image-browser/ui`. Enables an additional read-only check against the first two real output images.

The test creates an ephemeral loopback HTTP harness with realistic browser list, thumbnail, metadata, UI and JavaScript routes. Deterministic fixtures cover differing natural resolutions and aspect ratios. No fixture is written to the user's output library. Live checks block non-GET requests and use an isolated browser profile.

Acceptance checks exercise visible mode, zoom, reset and opacity controls; actual wheel/pointer drag events; normalized view preservation across mode/viewport changes; raw screenshot pixels for difference and overlay endpoints; Graphite/Nier themes; narrow comparison layout; repeated opening; and existing viewer/multi-selection behavior. `compare-acceptance.cjs` is a helper loaded by the main test, not a separate executable test.

Screenshot files are written outside the repository. The existing library toolbar is desktop-oriented; narrow-layout acceptance covers the comparison modal, not the entire library.
