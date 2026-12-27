# 🌍 Footprints

<p align="center">
  <img src="assets/social-preview.png" alt="Footprints" width="800">
</p>

An interactive, single-page visualization of personal travel history built with D3.js. No build tooling, no backend — just a static HTML page served over HTTP.

## Features

- **Interactive world map** with pan/zoom (D3 zoom, scale 1–15) and six projections in Controls → Projection. Open the gallery to choose Mercator (default), Natural Earth, Globe, Dual Hemisphere, Flat Earth or Home Centered. Previews reflect the active month, companion filter and home city. Press Escape to close without changing the map.
- **Globe and Dual Hemisphere**. Drag to rotate, use Shift + drag to pan, and scroll to zoom. The two hemispheres rotate together and stack vertically in portrait mode. The globe hides markers beyond the horizon.
- **Home Centered**. Controls → Center lists only cities of residence, ordered by the first date of residence. The earliest city (Tomsk, Russia) is selected by default. Rings show 1,000, 3,000, 5,000, 10,000 and 15,000 km on a spherical Earth. Labels are hidden when crowded.
- **Timeline scrubber** that steps through months with recorded visits or flights with a play/pause button; countries and city dots appear as the timeline advances.
- **Location types** with priority-based coloring per country:
  - 🟣 Residence (highest priority)
  - 🔵 Trip / Visit
  - 🟠 Layover (lowest priority, dashed outline)
  - UK subdivided into England/Scotland/Wales/Northern Ireland on the data side but aggregated under the United Kingdom on the map.
- **Zoom and detail**. Click a numbered cluster to zoom into its cities. At 15×, a remaining cluster opens a shared visit list. Marker size reflects matching visit count. Labels appear where space permits from 4×. Map detail switches from 110m to 50m at 2× and to 10m at 6×.
- **Island insets**. The Maldives chain, Mahé in Seychelles and the main island of Mauritius appear at independent scales next to their visit markers. Click an inset to open the country history. Insets appear when markers are separate and space permits. Run `node scripts/islands.mjs` to regenerate the outlines from Natural Earth 10m.
- **Filters**. The selected month includes all visits through its last day. Companion and date filters apply to countries, cities, cards, flights and statistics. Flights without a companion appear only under All.
- **Aviation layer** (toggleable) showing plane/helicopter markers per city.
- **Stats overlay**: country count, % of world, travel-year count, continent coverage accordions, cardinal extremes (northernmost/southernmost/easternmost/westernmost), companion breakdown (solo/partner/family), aviation log, and a yearly accordion breakdown.
- **Sidebar** showing visit cards for a clicked country or city dot.
- **Light/dark theme** via `data-theme` attribute, defaults to OS preference.

## Project structure

```
index.html        # markup + inline event handlers; links styles and scripts
src/
  styles.css      # all CSS (themes, map, panels, sidebar, stats overlay)
  app.js          # timeline, stats, sidebar, theme
  map.js          # SVG layers, zoom, rotation and labels
  projections.mjs # projection layout and visibility
  gallery.js      # on-demand SVG projection previews
  model.mjs       # visit filtering, aggregation and clustering
  geography.mjs   # country codes and TopoJSON conversion
  vendor/         # local D3 and topojson-client with licenses
data/maps/        # Natural Earth at three resolutions
tests/            # Node regression tests
data/
  data.json       # travel entries and flight data
```

## Data format

`data/data.json` contains two top-level keys:

- `travels` — array of trip/residence/layover entries. Each entry has `country_code`, `country_name`, `city`, `continent`, `coordinates` (`[lon, lat]`), `type`, `companion`, and a `visits` array of `{ date, end_date?, approximate? }`. Special flags: `exclude_from_stats` (e.g. birthplace) and `custom_date_label` (e.g. "1994 - 1999").
- `flightData` — array of aviation entries by city with plane/helicopter modes and dates.

The local SVG sprite in `src/icons.svg` supplies interface and aviation icons. The header and browser tab share `src/footprints.svg`.

## Running locally

A local web server is required because `app.js` fetches `data/data.json` via `d3.json`, which is blocked under `file://`.

```bash
make serve
```

This starts Python's built-in HTTP server on http://localhost:8000. Open that URL in your browser.

## Deployment

The site is deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main` (or manually via **Actions → Deploy to GitHub Pages → Run workflow**). Only `index.html`, `src/` and `data/` are published.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.

Once deployed, the map is available at https://ai-pavel.github.io/footprints/.

## Tests

Run `node --test tests/map.test.mjs` with Node.js 20 or later. No package installation is needed.

## Local dependencies

- [D3.js 7.9.0](https://d3js.org/) and [topojson-client 3.1.0](https://github.com/topojson/topojson-client) are served from `src/vendor/`.
- [Natural Earth](https://www.naturalearthdata.com/) country boundaries are packaged by [world-atlas 2.0.2](https://github.com/topojson/world-atlas) in `data/maps/`. Files are loaded on demand and reused across filters and window resizes. Small territories may only appear at higher zoom levels.
- When adding a new country, check its numeric ISO mapping in `src/geography.mjs` and flag in `src/app.js`. Optional `companion` on a flight event overrides the companion on its city entry.
