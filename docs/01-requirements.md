# 01 · Requirements

_Companion documents: [02-data-source.md](02-data-source.md) (the Oikotie API and compliance) and [03-design.md](03-design.md) (how the tool is built)._

## 1. Purpose
The user moves to Tampere by the end of January 2027 and needs a rental home. This tool collects Oikotie rental listings for a chosen area into a **local SQLite database** and offers a **local map and list web UI** for browsing them.

The guiding idea: **fetch broadly once, filter locally forever.** Only size and rent limit what is fetched. Every other choice (move-in date, lease type, housing form, build year…) is made locally, on stored data, without another request to Oikotie.

## 2. Scope
**In scope**
- Capturing listings from Oikotie with a script the user runs in their own browser.
- Importing capture files into a local database, with history (versions, changes, removals).
- Local querying through SQL views and a small CLI.
- A local web UI with a map, a list and filters.

**Out of scope**
- Scheduling or any automatic runs ("I will define it later").
- Other listing sources (Vuokraovi, Tori, landlords' own sites).
- Downloading images (only their URLs are stored).
- Notifications, e-mail, or sharing listing data with anyone else (the hosted copy, FR-39, is for the user alone).
- Contacting landlords or applying for homes.

## 3. Actors
| Actor | Role |
|---|---|
| **User** | Runs every command, pastes the capture script into their own browser, browses the results. The only human actor. |
| **Oikotie** (asunnot.oikotie.fi) | External system. Serves the search and detail APIs to the user's logged-out browser session. |
| **Capture script** | Runs inside the user's browser tab on Oikotie. Fetches and downloads a capture file. |
| **Local tool** | Node programs on the user's PC: build, import, rebuild, report, CLI, web server. |

## 4. Fixed parameters
| Parameter | Value |
|---|---|
| Listing type | Rentals (`cardType=101`) |
| Size | 40–80 m² |
| Rent | ≤ 1400 €/month |
| Area | 17 Tampere postal codes within about 5 km of Keskustori (list in [02-data-source.md §7](02-data-source.md#7-postal-codes-and-location-ids)) |
| Default window | Available date is unknown or before 2027-02-01 |
| Reference points | Keskustori (61.4978 N, 23.7610 E), Tampere railway station (61.4983 N, 23.7737 E) |

All of these live in `config.json`, not in code.

## 5. Use cases

### UC-1 Initial download
1. The user runs `npm run capture`. The script is built and copied to the clipboard.
2. The user opens asunnot.oikotie.fi in Chrome or Edge, opens DevTools → Console and pastes the script.
3. The script sweeps every search page, then fetches the detail of every listing (about 380 requests, about 13 minutes), showing progress.
4. The browser downloads `oikotie-<UTC timestamp>.json`.
5. The user runs `npm run import`. The database is created and filled; a report is written.

**Result:** every listing in scope is stored with its full JSON.

**Variations:** the user stops early, or Oikotie blocks the run (403/429). A partial file is downloaded and can be imported; the next capture fetches only what is missing.

### UC-2 Update run
1. Same steps as UC-1. The built script carries the current database state, so it decides by itself what to fetch.
2. Usually: one full sweep of the search (4 requests) or one age-filtered search (1 request), then details only for new, changed or stale listings.
3. After import, listings first seen in this run are flagged **new**.

**Result:** the database reflects Oikotie as of the run; new, changed and removed listings are recorded.

### UC-3 Query locally
The user explores the data without any network access: through the views (`v_active`, `v_window`), the CLI (`list`, `show`, `sql`), or any SQLite client, including `json_extract` on the stored raw JSON.

### UC-4 Track changes and removals
After each import the user can see what changed since the previous run, in the run log and the report: how many listings were added, rent or availability changes, and listings that disappeared (and any that came back).

### UC-5 Browse on the map
The user runs `npm run ui` and opens `http://localhost:3000`. They narrow the listings with range filters (build year first), compare them on the map and in the list, and open a listing's detail or its Oikotie page.

## 6. Functional requirements
Each requirement has at least one acceptance criterion in Given / When / Then form.

### 6.1 Capture (in the browser)

**FR-01 Build the capture script.** `npm run capture` writes `dist/capture.js`, with the configuration and the current database state built in, and copies it to the clipboard. `npm run capture -- --full` forces a full sweep; `npm run capture -- --max-details N` caps the details for one run (e.g. a 5-detail trial).
- *Given* an empty or missing database, *when* the user runs `npm run capture`, *then* `dist/capture.js` exists, plans an initial full run, and the clipboard holds the same text.
- *Given* a database with earlier runs, *when* the script is built, *then* it contains each active listing's id, search hash, detail fetch time and window flag.

**FR-54 Quick check** (the user's request, 2026-12-19). `npm run check` writes `dist/check.js` and copies it to the clipboard. Pasted like the capture, it reads the search pages only (about 5 requests, the same filters, pacing and stop rules) and compares them with the active listings of the last complete import. Its panel says "No changes since <date>" or counts and lists the new, gone and re-priced homes, with links. It downloads nothing and changes nothing. Move-in dates, lease texts and other details are not compared.
- *Given* the same homes at the same rents, *when* the check runs, *then* the panel says "No changes" even if visit counts or descriptions differ.
- *Given* a search cut short (403, 429, stop, errors), *when* it ends, *then* no verdict is given; *given* results that moved while reading, *then* gone homes are not listed and "No changes" is never claimed.
- *Given* no imported full sweep, *when* the user runs `npm run check`, *then* it builds nothing and points to `npm run capture`.

**FR-02 Run only on Oikotie.** The script reads the `OTA-*` tokens from the page's meta tags and refuses to start anywhere else or twice.
- *Given* the script is pasted on a page that is not `asunnot.oikotie.fi`, *when* it starts, *then* it makes no request and shows a clear message.
- *Given* a capture is already running in the tab, *when* the script is pasted again, *then* the second copy does nothing.

**FR-03 Crawl scope.** Searches use only the 17 postal codes, `size[min]=40`, `size[max]=80` (the user's choice, 2026-12-20) and `price[max]=1400`. No other content filter is ever sent.
- *Given* any run, *when* its request log is inspected, *then* every search URL carries exactly these filters (plus paging, sorting and, in incremental mode, `published`).

**FR-04 Run planning.** The script chooses between a full sweep and an incremental search:
- first run, forced, last full sweep older than `fullSweepEveryDays` (1), or more than 7 days since the last run → **full**;
- otherwise **incremental**, with the age filter chosen from the time since the last run plus a 2 h margin: ≤ 24 h → `published=1`, ≤ 48 h → `published=2`, ≤ 7 days → `published=4`.
- *Given* the last run started 20 h ago and the last full sweep 20 h ago, *when* a run is planned, *then* it is incremental with `published=1`.
- *Given* the last run started 3 days ago and `fullSweepEveryDays` is set to 30, *when* a run is planned, *then* it is incremental with `published=4`.
- *Given* the last run started 8 days ago, *when* a run is planned, *then* it is a full sweep.

**FR-05 Search paging.** The script fetches every page (`limit=100`) of the planned search. The sweep counts as complete only if every page was fetched and the number of cards equals `found`.
- *Given* `found` = 381, *when* a full sweep finishes, *then* 4 search requests were made and `sweepComplete` is true only if 381 distinct cards were collected.

**FR-06 Details due.** A listing's detail is fetched only when it is new, its search card changed, it has no stored detail, or its stored detail is stale (older than 2 days for listings in the window, 14 days for the rest).
- *Given* a second capture started right after a complete import, *when* it runs, *then* it fetches at most a handful of details (only genuinely new or changed listings).

**FR-07 Pacing.** One request at a time, at least 0.5 s apart with random jitter (the user's choice on 2026-11-15; it was 2 s).
- *Given* any run, *when* its request log is inspected, *then* no two requests overlap and consecutive requests start at least 0.5 s apart.

**FR-08 Stop when blocked.** An HTTP 403 or 429 ends the run at once; what was collected is still downloaded.
- *Given* Oikotie answers 429 during details, *when* the script sees it, *then* no further request is made, the file is downloaded and `stoppedReason` says `http-429`.

**FR-09 User stop.** The panel's Stop button and `captureStop()` in the console end the run and download a partial file.
- *Given* a running capture, *when* the user presses Stop, *then* the request in flight finishes, no new one starts, and a file with `stoppedReason: "user"` is downloaded.

**FR-10 Progress panel.** While running, the script shows the mode, pages and details done out of planned, an estimate of time left, errors, and a reminder to keep the tab in the foreground.

**FR-11 Capture file.** The run ends by downloading one JSON file, `oikotie-<UTC timestamp>.json`, in the format `tampere-city-boy/oikotie-capture@1`. It holds every search card and detail unmodified, plus a log of every request (time, URL, status, duration).

### 6.2 Import and storage

**FR-12 Import.** `npm run import [file]` loads a capture file. Without an argument it takes the newest `oikotie-*.json` in `%USERPROFILE%\Downloads`.
- *Given* two capture files in Downloads, *when* the user runs `npm run import`, *then* the newer one is imported and its name is printed.

**FR-13 Idempotent import.** Importing the same capture twice changes nothing.
- *Given* a capture already imported, *when* it is imported again, *then* the tool reports "already imported" and no row changes.

**FR-14 Store everything.** Each listing keeps its full search-card JSON and full detail JSON exactly as received.
- *Given* any field in Oikotie's JSON, *when* the user queries `json_extract(detail_json, '$.adData.<field>')`, *then* the value is available without a new fetch.

**FR-15 Extracted columns.** Common fields are also stored as typed columns (rent, size, rooms, build year, available date, lease text, fees, coordinates…; full list in [03-design.md §4](03-design.md#4-database-schema)). All timestamps are stored in UTC.
- *Given* a card priced "1 170 € / kk" and sized "42 m²", *when* it is imported, *then* `rent_eur` = 1170 and `size_m2` = 42.
- *Given* a detail timestamp in Finnish local time, *when* it is imported, *then* the stored value is the correct UTC instant in both winter and summer time.
- *Given* a detail whose `availabilityDate` is null, *when* it is imported, *then* `available_date` is NULL and the listing is still in `v_window`.

**FR-16 Distances.** Each listing gets straight-line distances to every place in `config.json` (initially `dist_centre_km` and `dist_station_km`).
- *Given* a new place is added to `config.json`, *when* the user runs `npm run rebuild`, *then* a new distance column is filled for every listing, offline.

**FR-17 No "new" flag** (the user's choice, 2026-11-15). The data is always shown as it is now: no listing is marked new, in the app, the views, the CLI or the report. Only the import's run log counts how many listings that run added ("new 327 · changed 24 · …").
- *Given* a crawl that added 3 listings, *when* the app, `v_active` or the report is looked at, *then* nothing marks those 3 apart from the others.

**FR-18 Versions.** Whenever a listing's detail content changes, the previous and new detail JSON are both kept (`listing_versions`).

**FR-19 Change log.** Changes to rent, available date, lease text and status, and every removal or reappearance, are recorded with old value, new value and run.

**FR-20 Removals.** A listing is marked removed only when (a) a **complete full sweep** no longer contains it, or (b) its detail request returns 404 or a non-active status. A listing that reappears is marked active again.
- *Given* a full sweep that stopped after page 2 of 4, *when* it is imported, *then* no listing is marked removed.
- *Given* an incremental run, *when* it is imported, *then* no listing is marked removed for being absent from the search.
- *Given* a complete full sweep without listing X, *when* it is imported, *then* X has `removed_at` set and a change-log row.

**FR-21 Resume.** After a partial capture is imported, the next capture fetches only what is still missing or due.

**FR-22 Report.** Each import writes a Markdown report `reports/<date>-run-<id>.md`: run summary, changes, removals, with links to Oikotie.

### 6.3 Local querying

**FR-23 Views.** `v_active` (not removed), and `v_window` (active and available date unknown or before the cutoff).

**FR-24 CLI.** `node src/cli.mjs list window|new|removed`, `show <id>`, `sql "<query>"` and `export <dir>` (dumps the stored JSON to files).

**FR-25 Offline rebuild.** `npm run rebuild` recomputes every extracted column from the stored JSON with no network access.
- *Given* the network is disconnected, *when* the user runs `npm run rebuild`, *then* it succeeds and row counts are unchanged.

### 6.4 Web UI

**FR-26 Local server.** `npm run ui` builds the UI and serves it with a read-only JSON API on `http://localhost:3000` (bound to 127.0.0.1 only; no write routes). `npm run ui:dev` runs it with hot reload. `--no-photos` replaces every Oikotie photo with a placeholder (used for agent previews); `--port N` changes the port. Without a database the UI says so and shows the commands to run.

**FR-27 Map.** One marker per listing, coloured by build year in five eras plus "unknown", with a legend; pins for Keskustori and the railway station; an optional overlay of the 17 postal areas; at least three switchable keyless base maps; listings that share one coordinate (same building) are spread out so each stays selectable; a button beside the zoom buttons fits the map to the current list (on phones and windows up to 1100 px it shows the icon and the count only); the legend can be folded into a small chip ("Hide"), and starts folded on phones.
- *Given* the UI is open with no filters, *when* markers are counted, *then* the count equals the number of active listings that have coordinates.
- *Given* a listing has `location_approx = 1`, *then* its marker, card and detail say the location is approximate and its distances are marked "≈".

**FR-28 List.** Every home shows build year, district and street, size, rooms, available date (or its text, or "no date"), distance to Keskustori and to the station, rent and rent per m². A compact-rows layout (the default, many homes visible at once) and a large-photo layout can be switched. Sortable by build year (newest first, the default), size, rent, rent per m², available date, distance to centre, distance to station and newest listing; listings missing the sort value come last. With a row focused, ↑/↓/Home/End move between homes and Enter opens the detail.

**FR-29 Hover sync.** Hovering a home in the list highlights its marker; hovering a marker highlights its home and scrolls it into view. Clicking either opens the detail.

**FR-30 Filters ("mission parameters").** Every numeric filter is a min–max range with a dual-handle slider and number inputs, bounded by the data: build year (first and most prominent), rent, size and rooms. Move-in is a row of chips (FR-48), and so are financing and housing type (FR-49). Plus postal codes (multi-select), "only shortlist" and "top floor only" (the listing's floor equals the building's floor count, so nobody lives above; a 1- or 2-storey building counts, the user's choice; listings without a known floor count drop out while it is on). Withdrawn (removed) listings are never shown and not mentioned anywhere: they simply leave the list and the map (the user's choice; there is no "hide removed" switch). The one exception is a home applied to (FR-55). In a wide window (≥ 1360 px) all filters sit in a panel on the left that is always open, so they are fast to set (layout: filters | map | list); narrower windows open the same panel from a header button. Reset clears all. The filter state lives in the URL. The build-year slider is stepped in decades (the user's choice): its handles snap to decades from 1960 (everything older is one step), every step has the same width, and the upper handle at a decade means "up to the year before" ('90 → '10 is 1990–2009); the typed fields still take any year. There is no "unknown" stop.
- *Given* the build-year handles are dragged to '90 and '10, *then* the fields read 1990 and 2009 and the URL holds `year=1990..2009`.
- *Given* a fresh address, *then* Cost / month is 650–1,200 € and Area is 45–80 m² (the user's choices); homes below 650 €, up to the crawl's 1,400 € or down to its 40 m² show only after the slider is pulled out (`rent=..`, `size=..` in the URL); Clear params returns to 650–1,200 € and 45–80 m².
- *Given* "Top floor only" is switched on, *then* only listings like 5 / 5 or 2 / 2 show, a listing with floor 3 and no known floor count is hidden, the URL holds `top=1`, and the switch shows how many listings are on a top floor.
- *Given* build year is set to 2010–2026, *when* the filter applies, *then* the list and the markers shrink together and the URL changes; reloading the URL restores the same view.

**FR-48 Move-in month** (the user's design). Each listing gets an inferred move-in month: the date field when set; "heti" (immediately) in the text means the month the listing was fetched; otherwise the first explicit date in the text (`2026-12-01`, `1.12.2026`, `Vapaa 01.12.2026`, `01.12.2026 mennessä`, `9.11.` without a year) or a Finnish month name ("joulukuussa", "tammikuun alussa"). A date already past counts as the fetch month. Anything else is unknown. The parameters panel shows one chip per month from the earliest month up to the month before the window cutoff (`config.json` `windowCutoff`: November, December, January), then **Later** (from the cutoff on) and **Unknown**, each with its count; any combination can be on. Default: all on except Later, so listings moving in from February on are out of view but still counted. The chips follow the data: after a December capture they read December, January, Later, Unknown. The list rows and the profile still show the move-in text as written.
- *Given* a listing fetched in November with the text "heti vapaa" and no date, *then* it counts under November.
- *Given* a listing with the date 26.3.2027, *then* it counts under Later and is hidden until Later is switched on.

**FR-49 Housing form** (the user's design). Oikotie's own search filter "Asumismuoto" works on the housing forms its AI guesses for each ad (`adData.aiHabitationRentTypes` in the detail, docs/02-data-source.md §4). The parameters panel shows two chip rows built from it, each chip with its count (removed listings not counted), so the operator sees how many listings each one rules out:
- **Financing**: **Free-market** and **Subsidised**. Every listing is exactly one of them (the user's rule): subsidised when its forms include *Arava / korkotukiasunto* (code 3), free-market otherwise, also when it has no forms at all (in practice an empty guess is an ordinary market flat). Like the move-in chips, a chip on means its listings show. Default: only Free-market on.
- **Housing type**: one chip per special form (Shared flat, Sublet, Senior, Employer, Service, Student; Arava is not here, it is Subsidised), all shown even at 0. None is selected by default, which means no type filter. Selecting chips shows only the listings that have at least one of the selected forms (the user's choice), on top of the financing chips (a free-market shared flat has both 9 and 4).
- *Given* a listing with forms [3] (Arava), *then* it counts under Subsidised and is hidden by default.
- *Given* a listing with forms [5] (senior, no Arava), *then* it counts under Free-market and Senior and shows by default.
- *Given* a listing with forms [4, 9], *then* it counts under Free-market and Shared flat; it shows by default, still shows when Shared flat is selected, and is hidden when only Student is selected.
- *Given* a listing with no forms, *then* it counts under Free-market only.
- *Given* a listing whose text says only "sopimuksen mukaan", *then* it counts under Unknown.
- *Given* November is switched off, *then* the URL holds `moveoff=2026-11` and reloading it restores the same chips.

**FR-31 Readouts.** The header shows how many listings are shown out of how many, how many are on the shortlist (not on upright phones, where the list's ★ Priority chip does the same), the median rent of the shown listings, when the last crawl ran, and the Helsinki time. The shortlist count toggles its filter. Every number shown is real data.

**FR-32 Target profile (detail).** A photo gallery, key fields, description (plain text and landlord HTML shown alike as paragraphs, line breaks and bold, never as raw HTML), a link to the Oikotie listing and the raw JSON (collapsed, and loaded only when opened). The lease text (`rentTermInfo`) is shown in full so the user can verify the lease type by reading it; lease type is deliberately **not** a filter, because Oikotie gives it only as free text. Previous/next controls (and ←/→) step through the current filtered, sorted list; Esc closes. Not shown (the user's choice): electricity, pets allowed, building type and first seen; furnished shows only as "Furnished: Yes" when the listing says so (hidden when it says no or nothing); water and deposit show only when the listing gives them (a 0 € deposit is a value and shows). The facts end with every distance together (the user's choice): the ranges to Keskustori and the railway station, then the nearest grocery and Alko (FR-52). Move-in is also shown up front, on the row with the priority star (the user's choice: on a phone's first screen): "IN" and the date, or the listing's own text when there is no date (cut to one line, at most 40 characters with "…"; the full text in its tooltip and in the facts); nothing when the listing gives neither. The open listing is part of the URL. In a wide window it docks over the right side of the map, so the list and the filters stay visible.
- *Given* a listing with only the text "heti vapaa", *when* its profile opens on a phone, *then* "IN heti vapaa" is on the star row without scrolling; a listing with no move-in shows no such field.

**FR-33 Narrow windows.** Below 1360 px the filters move into a slide-out panel; its Done button closes it and, when the filters changed while it was open (the order alone does not count), fits the map to the new list like "Fit N targets" (the user's choice); Esc and a click outside only close it; below 900 px the list stacks under the map with no horizontal scrolling. Phones are tuned for the user's Galaxy S24+ in Chrome and work from 360 to 430 px wide: a two-row header there, and a phone held sideways (landscape, ≤ 500 px tall) shows the map and the list side by side under a one-row header.
- *Given* a 384 × 740 phone screen held upright, *then* the header takes at most 120 px, nothing scrolls sideways, the order select shows its full text, and the first list row starts on the first screen.
- *Given* a phone held sideways (832 × 330 or 915 × 412), *then* the map and the list sit side by side at full height, and the target profile opens full screen with swipe between targets.
- *Given* the slide-out parameters, *when* the user picks one sector and presses Done, *then* the map fits that sector's targets (all in view); *when* they open the parameters and press Done without a change, *then* the map does not move.
- *Given* the phone layout, *when* the user taps a marker, *then* the target profile opens without scrolling the page to the list, and closing it shows the map.

**FR-34 Shortlist.** The user can star homes and filter to the starred ones. The shortlist lives only in the browser's `localStorage`; the server and database stay read-only, and the UI works if storage is blocked. Stars whose listing is no longer in the data, or is withdrawn, are ignored without a word (the user's choice): they count nowhere (header, list chip, parameters switch, boot line) and never show, but stay stored, so a listing that reappears gets its star back.
- *Given* a stored shortlist of five ids of which two are active listings, one withdrawn and two not in the data, *when* the console loads, *then* every Priority count says 2 and "Priority targets only" shows those two.

**FR-55 Applied** (the user's request, 2026-12-19). Priority → applied: the profile of a starred home has a **Mark as applied** button under the star; pressing it marks the home with today's date (Helsinki), pressing it again takes the mark off. Like the stars, the marks live only in that browser's `localStorage` (the user's choice: the hosted copy is open to anyone with its address), so a PC and a phone each have their own and nothing about them is in the data. A mark shows only while its home is starred; taking the star off hides it and starring again brings it back. An applied home carries an APPLIED tag with its day in the rows (day and month) and the photo cards, the day on the profile's button and in the marker's tooltip, and a ring around its marker; an **Applied** chip beside Priority and an "Applied only" switch under Flags show only those homes, together with the other filters (`applied=1`). With no applied home to show, the chip, the switch and the legend lines are not there. An applied home that is withdrawn from Oikotie stays in the list, on the map and in every count, marked WITHDRAWN, with a hollow marker in a broken ring, also after it has been pruned from the database: the mark keeps the home's facts, and its profile says that the photos, lease terms and description are gone. Scorched earth burns the marks too.
- *Given* a home without a star, *when* its profile opens, *then* there is no applied button.
- *Given* a browser with no stars, *when* the console loads, also with `applied=1` in the address, *then* nothing in it says that any home was applied to, and all targets show.
- *Given* an applied home, *when* its star is switched on or off, *then* its tag and ring appear or go at once.
- *Given* homes 1 and 2 are both withdrawn and starred and only 1 was applied to, *when* the console loads, *then* 1 shows with APPLIED and WITHDRAWN and 2 does not show at all.
- *Given* an applied home that is no longer in the database, *when* its profile opens, *then* it shows the saved facts and the note, and no error.

**FR-56 No-go** (the user's request, 2026-12-20; name and look proposed and approved first). The opposite of a priority target, for a home the user found unappealing but does not want hidden. A **Mark as no-go** button beside the star in the profile sets it; pressing it again takes it off. On the map the marker is struck out: a smaller grey ring with a slash and only a hint of its build-year colour, under the other markers; pointed at or locked it gets its colour back and keeps the slash. In the list the home keeps its place in the order, dimmed, with a NO-GO tag. It still counts everywhere and every filter treats it like any other home. A home is a priority target or a no-go, never both: marking one clears the other (so the applied mark hides with the star). Saved in that browser only, like the stars; scorched earth burns the marks too. There is no filter for it and no button in the list rows.
- *Given* a starred home, *when* it is marked as no-go, *then* its star goes, its marker is struck out and its row dims at once; starring it again reverses all of that.
- *Given* a no-go, *when* the list, the totals or the filters are read, *then* it is in them like any other home.
- *Given* night vision or a colour-blind eye, *then* the slash and the NO-GO tag still tell it apart without colour.

**FR-35 States.** Designed loading, empty ("no targets in sector", with Reset) and error states; a rendering error shows a message with a reload button instead of a blank page.

**FR-36 Boot sequence.** Opening the UI plays a short tactical boot log (about 3 s) while the data loads: uplink, secure channel, encryption, GPS coordinates of the map centre, the number of listings, sectors, last crawl, shortlist, "all systems armed". All values are real. Then the console "deploys" (header, map, panels animate in). It plays once per browser tab; any key or click skips it; it is skipped under `prefers-reduced-motion`.
- *Given* the database loads slowly, *then* the log waits on the database line instead of inventing a number.

**FR-37 Themes.** Two colour themes: RECON (navy, cyan, amber; the default) and night vision (green). An "NV" button in the header (or the Q or N key) switches between them with a short goggles effect; the choice is remembered in the browser (`localStorage` key `tcb.theme.v1`) and applied before the first paint.

**FR-38 Map effects.** Zooming shows a fast crosshair "strike" at the point zoomed at (the pointer, or the centre for buttons and keys). Selecting a listing locks a reticle onto its marker with a short animation and a "Target locked" label with the marker tooltip's facts (rent, build year, size, address) on a row of their own (the user's choice), without coordinates; the lock stays while the profile is open. Both are decorative, never block the pointer, and are off under `prefers-reduced-motion`.

**FR-40 Browser history.** Opening a target profile, and each ‹ › step inside it, adds one browser-history entry (the user's choice): Back (browser button, Android back gesture, mouse back button) goes to the previous target and finally to the main view as it was; Forward reopens. × and Esc go straight back to the main view, removing the profile entries. A link that opens a target gets a main-view entry under it, so Back closes the profile instead of leaving the site. Filter changes never add entries.
- *Given* the user opened a target and pressed › twice, *when* they press Back three times, *then* they see the second target, the first target, then the main view.

**FR-41 Targets in map view first.** The target list shows the targets whose marker is on the visible map first (a marker hidden by the open target profile counts as outside), then an "Outside map view · N" separator and the rest, each part in the chosen order; the panel head reads "N in view · M targets". The split follows the map after each pan or zoom (not during a drag), also while a target profile is open, and a reordered list jumps to its top. Selecting a target moves the map only when its marker is near the edge of the visible map (48 px); a target off the map is centred, also behind the full-screen profile on a phone, so every opened target has ‹ › and the swipe. ↑/↓ follow the list as shown; ‹ › in the profile step only through the targets in view, and wrap round (› on the last goes to the first, ‹ on the first to the last). With every target in view there is no separator. On load, the map frames every target in the list, like "Fit N targets" (once per page load, without animation), so they all start in view. Fit zooms to the exact level that fits the targets (e.g. 11.2, not the half step below; the user's choice); every other zoom (buttons, wheel, pinch, keys) keeps half steps, and the next one from a fitted level lands back on them.
- *Given* a phone (375 × 812), *when* the app loads with 333 targets in the list, *then* the list head reads "333 targets" (no separator), not "154 in view", and no marker is cut by the map's edge, under the zoom, Fit or layers buttons, or under the legend and attribution: Fit counts each target as drawn, including the ring that spreads the homes of one building (the user's report on 2026-11-15: a building's ring at Lielahti hung off the left edge).
- *Given* the map is zoomed into one district, *then* the list starts with that district's targets and every other target follows under the separator.
- *Given* the user scrolled down the list, *when* they pan the map, *then* the list shows its new first targets.
- *Given* a target well inside the visible map, *when* the user opens it from the list, *then* the map does not move.
- *Given* a target under the separator, *when* the user opens it, *then* the map centres it and ‹ › then step through the targets in view.
- *Given* no profile is open, *when* the user clicks a marker where the profile will dock, *then* the map moves it just beside the profile.
- *Given* a profile is open, *when* the user drags or zooms the map so that the locked target leaves the visible map (or goes under the profile), *then* the lock is released, the profile closes and the list shows its top.

**FR-42 Swipe on phones.** In the full-screen target profile on a phone, the photo is a carousel: a sideways swipe on it moves to the next or previous photo (the counter and the thumbnails follow), and it never changes the target ("photos stay photos", the user's choice). A sideways swipe anywhere else on the profile steps to the next (swipe left) or previous (swipe right) target exactly like ‹ ›: the targets in view, wrapping round, one history entry per step. A vertical drag still scrolls the profile. No swipe hints are shown (the user's wish). The ‹ › over the photo are hidden on touch phones. The carousel loops: a swipe left on the last photo shows the first, a swipe right on the first shows the last. On phones the profile header shows only "TARGET PROFILE" (no "TGT id").
- *Given* a profile with several photos, *when* the user swipes left on the photo, *then* the next photo snaps in and the counter reads 2 / n; the target does not change.
- *Given* a profile, *when* the user swipes left on the facts, *then* the next target in view slides in and Back returns to the previous one.
- *Given* a short or slow sideways drag (under a quarter of the width, no flick), *then* the profile springs back and stays on the same target.
- *Given* the user scrolls the profile up or down, *then* it scrolls and never changes target.

**FR-43 Ground intel in night vision.** With NV on, the map also shows tram stops, bus stops, grocery stores ("put NV mode to use", the user's words) and Alko stores (since 1.14.0); RECON shows none of them. Grocery stores are only Kesko (K-Citymarket, K-Supermarket, K-Market and other K stores), S-ryhmä (Prisma, S-market, Sale, Alepa) and Lidl (the user's choice); no kiosks, petrol-station shops, Tokmanni or independents. Alko is the only alcohol shop shown (no other liquor shops or wine bars); its card works like a grocery store's, and its hours are shown as OpenStreetMap has them (the user: the OSM data is correct, and Alkos can be open on Sundays). Area: the 17 postal areas plus a 1 km margin. Stores and tram stops show from zoom 13, bus stops from zoom 15 (there are about 950). They sit under the target markers and never cover a target. With a mouse, hovering one shows a one-line tooltip; a click or tap opens an intel card on the point: for a stop its type (tram or bus), name and stop number (no lines); for a store its chain, name, address, open or closed now (Helsinki time) with the next closing or opening time, the week's hours with today marked, and where the hours come from ("checked" date when OpenStreetMap has one). A store without hours says "Hours unknown"; hours the parser cannot read are shown as written. A card near an edge moves the map so it fits; that move never releases the target lock. Esc or a click on the map closes the card (Esc closes the card before the profile). The legend's "More" explains the glyphs in NV. The data comes from `npm run infra` (§6.5), not from the browser.
- *Given* NV is on at zoom 15, *when* the user clicks a tram stop, *then* a card shows "Tram stop", its name and its 4-digit number.
- *Given* a store open 07:00–22:00 and the time in Helsinki is 21:00, *then* its card says "Open · closes 22:00"; at 22:30 it says "Closed · opens 07:00" (or the next day's opening).
- *Given* a profile is open, *when* the user opens a card near the map edge, *then* the map moves to fit it and the profile stays open.
- *Given* NV is switched off, *then* every stop, store and card disappears from the map.
- *Given* NV is on at zoom 13, *then* each Alko shows as a hexagon with an A in its own pale tone, and its card says "Alko", its name or street, open or closed now and the week's hours.

**FR-44 Step keys.** D or → opens the next target and A or ← the previous one, like › and ‹ in the profile (the targets in view, in list order, wrapping round); with no profile open, D/→ opens the first target in the list and A/← the last. The letters go by position (A and D on any layout, for the left hand; W and S beside them zoom, FR-47); all are ignored while typing in a field and during the boot, and a focused photo gallery keeps ←/→ for its photos.
- *Given* no profile is open, *when* the user presses D twice, *then* the first and then the second target in the list are open, and A goes back to the first.

**FR-46 Hideable side panels.** Mission parameters and the Target list can be hidden for more map, wherever they are a column beside the map: the parameters in a wide window (≥ 1360 px), the list above the phone layout (> 900 px) and on a phone held sideways. A « / » button in the panel's title bar hides it; the panel becomes a slim rail at its edge with its number, an upright label and a count (active filters; targets in view), and clicking the rail shows it again. The map grows into the space with a short slide (off under reduced motion), and the target profile docks against the new edge. Both are shown by default; the choice is remembered in this browser (`tcb.panels.v1`, the user's choice). Keys (the user's choice; Q / E until 2026-11-15): R toggles the parameters (in a narrower window it opens or closes the slide-out parameters instead) and T the list; by position, ignored while typing (FR-47). On phones the list always shows.
- *Given* both panels shown, *when* the user clicks « on Mission parameters and » on the Target list, *then* the map takes the freed width, two rails remain, and after a reload they are still hidden.
- *Given* the list is hidden and a target profile opens, *then* it docks against the list's rail.

**FR-47 Desktop keys** (the user's choice). R shows or hides the left panel (Mission parameters) and T the right panel (Target list), as in FR-46; F zooms to the open target two levels in from the lowest zoom where night vision shows all its detail (bus stops from 15, so 17), centred in the visible map with a short flight (none under reduced motion), and with no target open fits the map to the targets in the list, like the Fit button; ↑ or W zooms in one level and ↓ or S out (the user's choice, 2026-11-15; Z / X and + / − no longer zoom; on a focused list row ↑ / ↓ still move between rows, FR-28, and the map no longer pans with the arrow keys), like the zoom buttons, but with a target open the zoom also centres it in the visible map (it keeps its lock), else it zooms around the centre of the visible map; E or M switches to the next base map (Night ops → Recon sat → Terrain → Night ops; the sectors overlay is untouched); Q or N switches night vision; Esc closes the topmost of the field manual, the slide-out parameters, an open intel card and the target profile (which also removes the lock marker, like ×); nothing when none is open (C no longer closes: the user's choice, 2026-11-15). With Q / N (night vision), E / M (base map), R / T (panels), F (focus), C (fit), A / D (FR-44) and W / S the letters go by key position, are ignored while typing in a field, with Ctrl / Alt / Cmd held (Ctrl+C still copies) and during the boot. Tooltips name the keys: "Hide for more map (R)" / "(T)", the rails' "Show … (R)" / "(T)", Fit "(C)", NV "(Q)", the profile's "Previous target (A)", "Next target (D)" and "Close (Esc)", and the slide-out parameters' "Close (R)": one key per tooltip (the user's choice), though the others (←, →, N, M) still work. The keys were remapped after 1.9.1 (the user's choice): Fit C → F, Close X → C, night vision N → V (X does nothing now); and on 2026-11-15: Fit F → C, F added for night vision, C no longer closes; then Q night vision, E base map, R parameters, T list (were Q parameters, E list, R base map), and F and V no longer switch night vision, and Fit went back from C to F (C does nothing), and F then became "zoom to the open target" and C fits the map to all targets, like the Fit button (its tooltip says "(C)"); then Q and E were swapped and swapped back: Q night vision, E base map, with N and M kept as second keys (the user's choice).
- *Given* a profile is open, *when* the user presses Esc, *then* it closes, the lock marker goes and Back does not reopen it. With the slide-out parameters open over the profile, the first Esc closes the parameters and the second the profile.
- *Given* a profile is open, *when* the user presses F, *then* the map flies to zoom 17 with the target in the middle of the visible map. *Given* no profile is open, *when* the user presses F, *then* the map fits the targets in the list, as the Fit button does. *Given* any view, *when* the user presses C, *then* the map fits all the targets in the list, as the Fit button does; an open profile stays open.
- *Given* the map is zoomed into one street, *when* the user presses F, *then* every target in the list is on the map.

**FR-50 Field manual** (the user's choice). A short guide to the desktop keys: H (by position) or a keyboard button in the header ("Field manual (H)") opens a modal "Field manual" with the keys drawn as a staggered keyboard block (Esc on a row of its own above Q W E R T, A S D F G H and Z X C V B N M, with the arrow cluster, ↑ above ← ↓ →, at the right, level with the two bottom rows; keys without an action dim), each labelled with what it does. Nothing else: no written list of other keys and no note (the user's choice). While it is open the app's keys rest: pressing one, or pointing at it, lights its key cap and shows its full description (practice). Esc, H, × or a click outside closes it and focus goes back. The header button and the boot line "Field manual · press H" appear only with a mouse or trackpad (`(hover: hover) and (pointer: fine)`), not on touch screens. The handler and the manual read one key table (`web/src/lib/keys.js`), so the manual always shows the keys that work.
- *Given* the console on a desktop, *when* the user presses H, *then* the field manual opens; *when* they press D, *then* the D key cap lights with "Next target" and no profile opens; Esc closes the manual and leaves an open profile open.

**FR-51 Scorched earth** (the user's design). The reset of last resort lives in two places, desktop and phone alike: the last section of the field manual (FR-50 otherwise stays keys only) and the very bottom of the mission parameters (the end of the scrolling part, after Flags). In the parameters it takes little room: one slim hazard bar with a warning sign, the label "Last resort · scorched earth" and "Lift the safety cover"; lifting it opens the brief and controls. Phones and desktop are separate cases (the user's choice): on a phone (`PHONE_QUERY`: up to 900 px wide, or a phone held sideways) it opens the manual's full brief with "Stand down" and "Burn it all"; on desktop, where the column is narrow and the manual holds the long version, a terse one for operators at speed: the title, "Burns stars, marks, params, settings and the address, then reboots from zero.", "No undo." and "Disarm" / "Burn". In the manual it is "for when the mission has failed and there are no choices left to make": a red, hazard-striped panel that says what it burns (priority targets, applied and no-go marks, mission parameters, night vision, panel layout, list view, the address) and that there is no undo (nothing about the database: the user knows it stays). The control is behind a safety cover: "Lift the safety cover" only arms it; then "Stand down" (in the cover's place, so a double-click never fires) and "Burn it all" (ignores presses in the first 0.5 s). Both fire the same sequence. Firing shows a full-screen burn log with a progress bar (about 2 s; at once under reduced motion), removes every `tcb.` key from `localStorage` and `sessionStorage` (only the app's keys: on localhost other apps can share the storage), and reloads the bare address with no parameters, so the boot sequence plays again as the loader and every setting is back to its default.
- *Given* stars, night vision, a hidden panel and filters in the address, *when* the user lifts the cover and presses "Burn it all", *then* the burn log plays, the app reloads at `/` with the boot sequence, Priority targets · 0, RECON and both panels shown.
- *Given* a phone, *when* the user opens Params, scrolls to the bottom and lifts the safety cover, *then* the brief opens with "Stand down" focused, and "Burn it all" runs the same sequence.

**FR-52 Nearest grocery and Alko** (the user's request, 2026-11-27: nice to know, not critical). The target profile ends its facts with the distances (after the ranges to Keskustori and the station, FR-32), the last two rows side by side, "Nearest grocery" and "Nearest Alko": the straight-line distance in km (as the ranges to Keskustori and the station, with "≈" for an approximate position) and, on a line under it, the store ("S-market Hyhky"; a store named only by its chain adds its street: "Alko, Harjuntausta 7"). The stores are the ground intel's (FR-43, `infra.json`): a grocery is any Kesko, S-ryhmä or Lidl store there, and Alko never counts as one. Not walking distance (that would need an outside routing service), and not in the list rows, filters or order. It works in RECON and NV alike: the store file loads the first time a profile opens (or NV turns on); while it loads the rows show "…", and if it fails, "—".
- *Given* a profile is open, *then* the last two facts are "Nearest grocery" and "Nearest Alko", each with a distance and a store name, side by side on desktop and one under the other on a phone.
- *Given* a target with an approximate position, *then* both distances start with "≈".

**FR-53 Kitchen model** (the user's request, 2026-12-12; outside the rental tool). A page of its own at `/rauma/`, not linked from the app, draws a 3D wireframe of the user's kitchen in Rauma, measured from their photos with a beer can for scale (`docs/03-design.md` §8.5). It opens on a 3D view, which like Cooking and Top can be turned, zoomed and panned with a mouse or touch; the Dining view sits at the table, on the chair nearest the doorway, where a drag (or the arrow keys) only turns the view and the viewpoint stays put; toggles for dimensions, labels and X-ray, and shows a tapped unit's name and size. It follows the app's RECON / NV theme and reduced motion.
- *Given* the hosted copy or `npm run ui`, *when* the user opens `/rauma` or `/rauma/`, *then* the kitchen model loads, and the app shows no link to it.
- *Given* the model, *when* the user taps a unit, *then* it lights up and a card gives its name and size; tapping empty space closes it.
- *Given* the Top view, *then* the room is seen from above, cut at 1.5 m, with its 3.23 × 3.42 m dimensions.
- *Given* the Dining view, *when* the user drags or presses an arrow key, *then* the view turns while the viewpoint stays on the seat; scrolling or pinching does not move it.
- *Given* the page opens, *then* every view draws the kitchen with its own surfaces, rising with the opening scan: fronts, worktop, splashback, striped wallpaper, oak-look floor, rug, table and chairs in their own colours (matched to the photos, no photo used), lit for the evening (LED strips, the chandelier), with the model's lines left as faint edges. Labels, dimensions, X-ray (surfaces turn to glass) and tapping a unit work as in the wireframe. *When* the user turns on the Wireframe toggle (after X-ray; key W; remembered like the others), *then* the surfaces sink away and the wireframe drawing is back; turning it off brings them back. The views bar has 3D, Cooking, Top and Dining. (The user's requests, 2026-12-14: first a Real view, then "make it default in all views ... add wireframe as an option like x-ray".)
- *Given* an item whose product the photos identify (the table, the chairs, the coffee maker, the oven, hob and microwave), *when* the user taps it in any view, *then* its card adds a Product section: the product's name, its designer or maker and how it was recognised ("Name on the base", "Logo in photo" or "Recognised design"). Items not identified show no such section; nothing is guessed (the AEG appliances give no model). (The user's request, 2026-12-14.)

### 6.5 Ground intel data

**FR-45 `npm run infra`.** Downloads the Nysse GTFS feed and asks OpenStreetMap's Overpass API for the stores and Alkos (two plain requests with an honest client name, retrying twice when Overpass is busy), keeps what FR-43 shows, and writes `web/public/infra.json`, one stop or store per line so a refresh gives a readable diff. The file is public open data, nothing personal, and is committed (the user's choice). It prints counts per chain and every opening-hours text the parser cannot read. `--dry-run` writes nothing; `--gtfs <zip>` and `--osm <json>` read files already on disk. Run it now and then by hand; there is no schedule.

**FR-39 Hosted copy.** `npm run deploy` publishes a read-only copy of the UI with the current local data to Azure Storage static website hosting, by hand only; the local database stays the master. Settings and the SAS token live in a git-ignored `.env`. `--dry-run` builds without uploading. The copy is kept out of search engines (`noindex`, `robots.txt`). Details in [03-design.md §8.4](03-design.md#84-hosted-copy-npm-run-deploy).
- *Given* a listing is gone from the local database export, *when* the deploy runs, *then* its old file is removed from the hosted copy.
- *Given* the SAS token is missing, a placeholder or expired, *then* the deploy stops before building anything and says which value to fix, without printing the token.

## 7. Non-functional requirements
| Id | Requirement |
|---|---|
| **NFR-01 Compliance** | Nothing in the project may disguise itself as a browser (no spoofed User-Agent, no headless or stealth automation). The bulk capture is run only by the user in their own browser, never by an AI agent's browser. |
| **NFR-02 Politeness** | Sequential requests, ≥ 0.5 s apart plus jitter. Stop on 403 or 429; never retry around a block. |
| **NFR-03 Local master, personal use** | The local database is the master; a hosted copy, if any, is updated only by hand from it and is for the user alone. Listing data stays out of Git: `data/`, `reports/`, `dist/` and capture files are git-ignored. The local web server listens on localhost only and is read-only. |
| **NFR-04 No re-fetch** | Any new column or filter must be derivable from stored JSON (FR-25). |
| **NFR-05 Dependencies** | Capture, import, database and CLI use only Node built-ins (`node:sqlite`, `node:test`, `fetch`). Only the web UI has npm dependencies; the deploy reuses them (Fastify for the export, Vite for the build) and talks to Azure with plain `fetch`, no SDK. |
| **NFR-06 Platform** | Windows 11, Node ≥ 26 (pinned 26.13.0 in `.nvmrc`), current Chrome or Edge. |
| **NFR-07 Atomic import** | An import runs in one transaction; a bad or truncated file leaves the database untouched. |
| **NFR-08 Testability** | Planning, hashing and normalising are pure functions. `npm test` needs no network and uses only synthetic fixtures; no real Oikotie JSON is committed. |
| **NFR-09 One logic, two runtimes** | The card hash and run planning give identical results in Node and in the built browser script (verified by a test). |
| **NFR-10 Traceability** | Every request the capture makes is logged in the capture file. |
| **NFR-11 Time** | Stored timestamps are UTC ISO 8601. Finnish local times are converted with the `Europe/Helsinki` zone, never a fixed offset. |
| **NFR-12 UI quality** | Components use only design tokens; text contrast meets WCAG AA; keyboard focus is visible; `prefers-reduced-motion` is respected; fonts are self-hosted. |
| **NFR-13 UI speed** | Filtering and sorting about 400 listings happens client-side with no perceptible delay; a slider thumb follows the finger at once on a mid-range Android phone (the list and map may catch up a moment later). Measured on the dev PC: one build-year step takes 12 ms (median), thanks to the deferred update of the list and map. |

## 8. Glossary (Finnish terms in listings)
| Finnish | Meaning |
|---|---|
| vuokra, €/kk | rent, euros per month (*kk* = *kuukausi*) |
| vapautuu | becomes available (date follows) |
| heti vapaa / vapaa heti | available immediately |
| sopimuksen mukaan | by agreement (no fixed date) |
| toistaiseksi voimassa oleva | indefinite lease (valid until further notice) |
| määräaikainen | fixed-term lease |
| vakuus / takuuvuokra | security deposit |
| vesimaksu, €/hlö/kk | water fee, per person per month (*hlö* = *henkilö*) |
| sähkö | electricity |
| postinumero | postal code |
| kaupunginosa | district |
| kerrostalo / rivitalo / omakotitalo / paritalo / luhtitalo | apartment block / terraced house / detached house / semi-detached house / gallery-access block |
| rakennusvuosi | build year |
| kerros | floor (e.g. 3/5 = third of five) |
| h, k, kk, kt, avok, tk | room, kitchen, kitchenette, cooking area, open kitchen, kitchen-living room (in room configurations such as `2h+kk+s`; here *kk* is *keittokomero*) |
| s, kph, vh, p / parv, las. parv | sauna, bathroom, walk-in wardrobe, balcony, glazed balcony |
| kalustettu | furnished |
| lemmikit sallittu | pets allowed |
| alivuokra | sublet |
| soluasunto | room in a shared flat |
| Arava / korkotuki (ARA) | state-subsidised rental housing |
| opiskelija-asunto / senioriasunto / palveluasunto / työsuhdeasunto | student / senior / service / employer housing |
| vapaarahoitteinen | privately financed (ordinary market rental) |
| Keskustori, rautatieasema | Tampere's central square, railway station |
