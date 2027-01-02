# 🌍 My Footprints

<p align="center">
  <img src="assets/social-preview.png" alt="My Footprints" width="800">
</p>

An interactive, single-page visualization of personal travel history built with D3.js. No build tooling, no backend — just a static HTML page served over HTTP.

## Features

- **Interactive world map** with pan/zoom (D3 zoom, scale 1–15) and six projections in Advanced → Projection. Open the gallery to choose Mercator (default, centered at 11.04° E to keep Chukotka together), Natural Earth, Globe, Dual Hemisphere, Flat Earth or Home Centered. Previews reflect the active month, companion filter and home city. Press Escape to close without changing the map.
- **Advanced → Grid** toggles the grid on the map, in gallery previews and during playback. The grid starts on. Home Centered shows bearings every 30° from the selected city instead of geographic meridians. Distance rings stay visible independently.
- **Globe and Dual Hemisphere**. Drag to rotate, use Shift + drag to pan, and scroll to zoom. The two hemispheres rotate together and stack vertically in portrait mode. The globe hides markers beyond the horizon.
- **Home Centered**. Advanced → Center lists only cities of residence, ordered by the first date of residence. The earliest city (Tomsk, Russia) is selected by default. Rings show 1,000, 3,000, 5,000, 10,000 and 15,000 km on a spherical Earth. Labels are hidden when crowded.
- **Timeline scrubber** that steps through months with visits, returns or flights with a play/pause button; countries and city dots appear as the timeline advances.
- **Routes** draws the recorded trip sequence, the same one Story Mode plays. The distance estimate sums great-circle legs, including the return to base. Lines and planes illustrate the sequence, not verified flights.
- **Story Mode**<sup>beta</sup> plays visits through the selected month for the selected companion. Use the visit slider, previous/next buttons, pause and speed selector (0.5×–5×). The story includes its own route animation even if Routes is off. Escape or the close button returns to the map. Reduced motion skips animated travel.
- **Confirmed flights**. A visit can specify `flight_from` as a country code and city (for example, `LTU/Vilnius`). This connects the preceding matching stop in the same trip even when dates overlap.
- **Same-day and approximate stops**. When several visits share a date, or the exact dates are unknown and the same approximate date is used, give each visit an `order` (1, 2, 3…). Routes and Story Mode then connect them in that sequence, for example Tomsk → Novosibirsk → Seoul → Daejeon. Without `order`, no leg is drawn between visits on the same date unless `flight_from` or `route_from` names it.
- **Itinerary details**. Use `route_from` for an ordered overland or unspecified leg and `depart_from` for a departure city or ordered list of stops between the residence and the first visit. Use `return_via` for the ordered stops on the way back. Both appear in Routes and Story Mode without counting extra visits. If `route_from` or `flight_from` names an earlier stop of the same trip that is not the preceding one, the route passes through that stop again first.
- **Story Mode follows the data**. It plays exactly the recorded stops that Routes draws, with nothing added for playback. Connections are recorded as layover visits, so trips from Tomsk pass through Moscow (or go to Novosibirsk directly) because the data says so.
- **Return to base**. The most recent residence remains the base until the next move, regardless of companion. Temporary stays in Daejeon, Kiev and Malaga use `return_to: "RUS/Tomsk"` on the visit to restore Tomsk as the base on the end date. Overlapping visits and adjacent layovers are grouped into one trip. Trips ending on a move lead directly to the new residence. Return scenes use approximate dates inferred from the last day of the trip and do not affect recorded visits or visit statistics.
- **Phone controls**. Pinch to zoom and drag to move or rotate. Pull down on the header to dismiss the visit or statistics sheet.
- **Preferences**. Theme, projection, home city, companion, grid, route and aviation visibility and story speed are saved locally in this browser. The app works without storage. History opens at the latest month.
- **Location types** with priority-based coloring per country:
  - 🟣 Residence (highest priority)
  - 🔵 Trip / Visit
  - 🟠 Layover (lowest priority, dashed outline)
  - UK subdivided into England/Scotland/Wales/Northern Ireland on the data side but aggregated under the United Kingdom on the map.
- **Zoom and detail**. Click a numbered cluster to zoom into its cities. At 15×, a remaining cluster opens a shared visit list. Marker size reflects matching visit count. Labels appear where space permits from 4×. Map detail switches from 110m to 50m at 2× and to 10m at 6×. At high zoom, touch gestures temporarily use 50m coastlines (110m while rotating the globe or if 50m is unavailable). Full detail returns when movement stops.
- **Island insets**. The Maldives chain, Mahé in Seychelles and the main island of Mauritius appear at independent scales next to their visit markers. Click an inset to open the country history. Insets appear when markers are separate and space permits. Run `node scripts/islands.mjs` to regenerate the outlines from Natural Earth 10m.
- **Filters**. The selected month includes all visits through its last day. Companion and date filters apply to countries, cities, cards, flights and statistics. Flights without a companion appear only under All.
- **Aviation layer** (toggleable) showing plane/helicopter markers per city.
- **Stats overlay**: country count, % of world, travel-year count, continent coverage accordions, cardinal extremes (northernmost/southernmost/easternmost/westernmost), companion breakdown (solo/partner/family), aviation log, and a yearly accordion breakdown.
- **Sidebar** showing visit cards for a clicked country or city dot.
- **Light/dark theme** via `data-theme` attribute, defaults to OS preference.
- **Installable, works offline**. The published site has a web app manifest and a service worker: install it from the browser, and after the first visit the map, all three map resolutions and the travel data open without a connection. A new deployment is picked up on the next visit.

## Project structure

```
index.html        # markup + inline event handlers; links styles and scripts
manifest.webmanifest # web app manifest (name, colors, icons)
sw.js             # service worker template; `make site` fills in files and cache name
src/
  styles.css      # all CSS (themes, map, panels, sidebar, stats overlay)
  app.js          # timeline, stats, sidebar, theme
  map.js          # SVG layers, zoom, rotation and labels
  projections.mjs # projection layout and visibility
  gallery.js      # on-demand SVG projection previews
  routes.js       # route arcs, distances and arrival animation
  story.js        # playback and visit cards
  settings.js     # optional local preferences
  pwa.js          # registers the service worker over HTTPS
  app-icons/      # app icon (icon.svg) and PNG renders from `make icons`
  model.mjs       # visit filtering, aggregation and clustering
  geography.mjs   # country codes and TopoJSON conversion
  vendor/         # local D3 and topojson-client with licenses
data/maps/        # Natural Earth at three resolutions
tests/            # Node regression tests
data/
  data.json       # travel entries and flight data
```

## Data format

`data/data.json` stores visits and aviation entries.

- `travels` — array of trip/residence/layover entries. Each entry has `country_code`, `country_name`, `city`, `continent`, `coordinates` (`[lon, lat]`), `type`, `companion`, and a `visits` array of `{ date, end_date?, approximate?, order? }`. `order` sequences visits that share a date. Special flags: `exclude_from_stats` (e.g. birthplace) and `custom_date_label` (e.g. "1994 - 1999").
- `flightData` — array of aviation entries by city with plane/helicopter modes and dates.

A connection is normally a layover visit with the same date as the next stop and an `order` before it:

```json
{ "city": "Moscow", "type": "layover", "visits": [{ "date": "2017-07-13", "order": 1 }, { "date": "2017-07-17" }] }
```

Every stop in the current data is a recorded visit. `depart_from`, `return_via` and a `route_from` that names an earlier stop are still supported for a stop that should be on the route without a visit.

The local SVG sprite in `src/icons.svg` supplies interface and aviation icons. The header and browser tab share `src/footprints.svg`.

## Running locally

A local web server is required because `app.js` fetches `data/data.json` via `d3.json`, which is blocked under `file://`.

```bash
make serve
```

This starts Python's built-in HTTP server on http://localhost:8000. Open that URL in your browser.

## Deployment

The site is deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main` (or manually via **Actions → Deploy to GitHub Pages → Run workflow**). The workflow runs `make site`, which assembles `index.html`, `manifest.webmanifest`, `src/`, `data/` and `assets/social-preview.png` into `_site/` and generates `sw.js` with the list of files to keep offline and a cache name from their hash. The service worker registers only over HTTPS, so `make serve` always shows your latest edits. The Advanced panel footer shows the workflow run number and short commit SHA on Pages, or “Local build” when served directly.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.

Once deployed, the map is available at https://ai-pavel.github.io/my-footprints/.

## Tests

Run `make test` (`node --test tests/map.test.mjs`) with Node.js 20 or later. No package installation is needed. The Pages workflow runs the same tests before deployment, including continuity checks for Routes and Story Mode with every companion filter.

## Local dependencies

- [D3.js 7.9.0](https://d3js.org/) and [topojson-client 3.1.0](https://github.com/topojson/topojson-client) are served from `src/vendor/`.
- [Natural Earth](https://www.naturalearthdata.com/) country boundaries are packaged by [world-atlas 2.0.2](https://github.com/topojson/world-atlas) in `data/maps/`. Files are loaded on demand and reused across filters and window resizes. Small territories may only appear at higher zoom levels.
- When adding a new country, check its numeric ISO mapping in `src/geography.mjs` and flag in `src/app.js`. Optional `companion` on a flight event overrides the companion on its city entry.
