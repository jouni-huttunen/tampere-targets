# Rauma kitchen: source data and calculations

The data behind the kitchen model at `/rauma/` (the page itself is `web/rauma/`; design notes in `docs/03-design.md` §8.5).

| File | What it is |
|---|---|
| `photos/` | The 12 photos (P01–P12) and a contact sheet. **Git-ignored**: they show your home, so they stay on this PC. Back them up yourself if you want them kept. |
| `measurements.json` | Every pixel coordinate read from the photos, the can's size and the assumptions. Its `_` fields explain each value. |
| `survey.mjs` | The calculations. `npm run rauma:survey` prints the results and compares them with the model. |
| `survey-output.txt` | That output when the model was built (2026-12-12), for reference. |
| `tools/crop.ps1`, `tools/montage.ps1` | Zoom into a photo with a pixel grid, to read coordinates (Windows PowerShell). |
| `tools/profile.ps1` | Brightness along a row or a column of a photo, to find an edge to the pixel where the eye can't. |

The model itself is `web/rauma/model.js`, in centimetres. **The model does not read the survey.** The survey's results were copied into `model.js` by hand, rounded, with standard sizes where the survey agreed with one. Change either one and the comparison at the end of the survey output shows where they differ.

## Changing the model

**You measured something with a tape** (the best fix for anything marked *assumed* or flagged below):
1. Find the item in `web/rauma/model.js` by its `id` (the ids are listed below). Change its numbers: a `box(x0, y0, z0, x1, y1, z1)` is its corners, and the `rectX` / `rectZ` / `handle` lines are its door fronts and handles. Also change its `size` text, which the info card shows.
2. A unit that is wider pushes its neighbours along. The units on each wall must still fill the wall end to end, so move the neighbours too; `npm test` checks this.
3. If it was an assumption, change it in `measurements.json` (`assumed`) too, and run `npm run rauma:survey` to see what it moves.
4. `npm test`, then `npm run ui` and open http://localhost:3000/rauma/ to look at it.

**You want to re-read a photo:**
1. Zoom in on the spot:
   ```powershell
   powershell -File rauma/tools/crop.ps1 -In rauma/photos/P12-doorway-1x-with-can.jpg -X 830 -Y 1040 -W 90 -H 110 -Scale 7 -Grid 5 -Out can.png
   ```
   The grid is labelled in the photo's own pixels.
2. Change the value in `measurements.json`.
3. `npm run rauma:survey`. If you trust the new result, copy it into `model.js` as above.

**Axes of the model:** x runs from the doorway wall (0) to the sink and oven wall (323); y is up from the floor; z runs from the window wall (0) to the fridge wall (342).

| Wall | Units, from the window wall or the corner (ids) |
|---|---|
| Sink and oven wall (x 263–323) | `b-drawers` z 0–70, `sink-cab` 70–130, `dishwasher` 130–190, `oven` 190–250, `narrow` 250–280, `corner-b` 280–342. Also `worktop`, `sink`, `hob`, `coffee`, `paper`. |
| Its wall cabinets (y 138–212) | `wc-1` z 0–70, `wc-2` 70–130, `wc-3` 130–190, `wc-4` 190–250, `wc-5` 250–307; `hood`, `led`, `soffit` |
| Fridge wall (z 282–342) | `pantry` x 0–60, `fridge` 60–123, `c-drawers` 123–243, `filler` 243–263 |
| Its wall cabinets | `microwave` and `wc-mw` x 123–183, `wc-6` 183–263, `wc-corner` 263–323 |
| Room | `table`, `chair-*`, `stool`, `rug`, `chandelier`, `can`; on the walls: `window`, `blind`, `valance`, `hatch`, `clock`, `doorway`, `switch` |

## The photos

All 2212 × 1659 (P12 and P16–P18 1659 × 2212, portrait), from a Galaxy S24+. Some were taken with the 0.6× lens. The lens isn't recorded, because the photos came without EXIF data. P12 is 1× (your word). P5 fits the 1× focal length: its table corners come out square.

| Photo | Shows | Used for |
|---|---|---|
| P01 dining corner | Window wall, chandelier, table and chairs | Layout of the window wall |
| P02 doorway | The doorway to the hall, the tall cabinet beside it | Doorway (90 × 205, assumed from its proportions) |
| P03 oven corner | Hob and oven, the corner, drawers, microwave, fridge | Layout of the L |
| P04 dining end, wide | Window wall, table, the sink run's end | Window and blind (agrees on the 155 cm width) |
| P05 table with can | The table from above, the can on it | **Table size, window width and position (method 3)** |
| P06 sink run | Coffee maker, sink, hob and oven | Layout, fittings |
| P07 doorway and window | The doorway wall and the window wall | Layout |
| P08 fridge wall | Drawers, microwave, tall units, doorway | Layout of the fridge wall |
| P09 fridge wall, wide | The L from the window end | Layout |
| P10 sink run from the table | The whole sink and oven wall | **Unit and fitting positions along it (method 2)** |
| P11 kitchen from the table | The whole L | Layout |
| P12 doorway, 1×, with can | The L from the doorway, the can by the oven | **Camera, heights, oven, narrow cabinet, corner, fridge wall, room width (method 1)** |
| P13 tall units' top, to the doorway | From the wall cabinets' tops, west over the fridge to the doorway wall | **Doorway head, tall units' height (method 4)** |
| P14 sink wall's top, from the fridge | The wall cabinets' tops, the crown and the duct boxing, nearly square-on | **Camera, cabinet top and bottom, ceiling, crown, boxing's sides (method 4)** |
| P15 sink wall's top, along | Along the cabinet tops to the boxing's side | **Duct boxing's depth and cap (method 4)** |
| P16 window corner from the table | The window end of the sink run (blurred) | The gap between the wall cabinets and the window wall (as in P10) |
| P17 wall cabinet's end, with can | The can held up in that gap | Shows the gap is open and wider than the can |
| P18 the same, close | The can in the gap, closer | As P17 |

## The calculations

**1. Doorway camera (P12).** A pinhole camera: focal length 1520 px (the S24+ main camera at this crop; the 85° diagonal gives about 1509, the 24 mm equivalent about 1533). The rug's edges and the drawer run's worktop edge meet at a vanishing point (840, 930), which gives the pitch (6.6° down) and the yaw (0.4°). Three unknowns are solved by least squares from four measurements: the camera's height, the worktop's height and its distance.
- The worktop's front and back edges, assuming the worktop is 62 cm deep.
- The floor under the oven's plinth.
- The can's width, 35.4 px for 6.6 cm.

The result: camera 126.7 cm up, worktop 92.2 cm. Pixels are then projected onto known planes:
- The door fronts give the oven's width (61.0) and the narrow cabinet's (30.0).
- The drawer run's fronts give the fridge (60–124), the drawer unit's end (243) and the filler's (265).
- The floor gives the rug.
- The wall-cabinet plane gives the cabinets' bottom and top (138 and 212; method 4 puts the top at 209).

The room's width comes from the sink wall's distance less the doorway wall's: 331.6 − 8.3 = 323.2. The doorway wall's position assumes the tall cabinet is 60 cm wide.

**2. Sink run (P10).** Any straight edge in any photo maps pixels to distance along the edge as d = (a·u + b) / (c·u + 1). Three or more known points fix a, b and c, with no focal length needed, so it works for the 0.6× lens too. The gaps between the sink run's units fit 70 / 60 / 60 / 60 / 30 to within 0.5 cm. Fitted from the gaps alone, the drawer unit by the window comes out 69.7 wide, so its 70 cm is measured, not assumed. Then the sink, tap, hob and coffee maker are read off the run, and the wall cabinets and hood off a second fit along the wall cabinets. That fit uses the four gaps between the wall cabinets, in line with the units' gaps below; the first cabinet's door edge then reads 10.4 cm from the window wall. The wall cabinets stop short of the window wall: P16–P18 show the can held up in the gap. The shade inside the gap starts at 0.9, on the window wall, where the worktop also ends. So the first wall cabinet is a 60 cm one, and the gap is 10 cm.

**3. Table (P5).** The table top's corners give two vanishing points. With the focal length, those give the top's tilt and shape:
- The corners meet at 90.0°, which confirms the 1520 px focal length.
- Length ÷ width is 1.576.
- The camera was 78 cm above the top, 56° from vertical.

The can on the table gives the scale: its distance follows from its 73 px width. With the table's width set, points above the table are placed too, such as the blind's corners 27 cm up. The blind is 155 cm wide, its left edge is 19.5 cm past the table's side, and the table stands 20 cm from the window wall, turned 3°.

**4. The top (P13–P15).** P14 was taken from up at the cabinet tops, so the sink wall's top is nearly square-on. A full pinhole camera in the model's coordinates (position, yaw, pitch, roll, focal length) is solved together with the unknowns, from 22 points read on edges whose position is known:
- the gaps between the 60 cm wall cabinets (z 130, 190, 250), on the fronts 35 cm out from the wall;
- the worktop's back and front edges, at method 1's 92.2 cm;
- the wall cabinets' top and bottom edges, the ceiling's edge 3 cm out from the wall and the crown's foot on the wall, at heights the solve finds.

The fit leaves 0.7 px on average (1.3 at worst), with a 1496 px focal length. It gives the cabinets 138.2 to 208.9, the ceiling 239.9 and a 3.0 cm crown. Moving the worktop depth by ±2 cm, the cabinet depth by ±2 cm or any edge reading by a few pixels moves these by about 1 cm.

P15 sees the duct boxing's side square-on: its width over its height (cabinet tops to ceiling) gives the depth, 19.2, and the cap moulding, 3.4. The boxing's two front edges in P14, put on its front plane, give z 207.7 to 266.2: 58.5 wide, from over the hood to the next cabinet rather than centred on the hood.

P13 sees the doorway wall square-on over the fridge. The cabinets' top front edge runs into the fridge's top at the same row, and P15 shows no step between them, so the tall units are as tall as the wall cabinets. Their top and the ceiling scale the rows, levelled with the casing's slope: the casing's top is at 208.1, the opening 202.6 high, the crown 2.8.

**Room depth.** The sink run's narrow cabinet ends at z 280 (method 2). The corner to the fridge wall adds 62.1 (method 1), which gives 342.1.

## Measured and assumed

| | Value (cm) | Source |
|---|---|---|
| Room | 323 × 342 | Measured: methods 1 and 2 |
| Worktop height | 92 | Measured (92.2) |
| Oven, narrow cabinet | 60, 30 | Measured 61.0 and 30.0; the oven is drawn at the standard 60 |
| Sink run | 70 / 60 / 60 / 60 / 30 / 62 | Measured |
| Wall cabinets | 138 to 209 high, 10 cm short of the window wall | Measured (P14, method 4; the gap P10, method 2) |
| Fridge, wide drawer unit, filler | 63, 120, 20 | Measured |
| Table | 86 × 136, 72 high | Shape measured. The width is set to 86 (see below); the height is assumed |
| Window | 155 wide | Measured in P5, agrees with P4 |
| Worktop depth | 62 | Assumed |
| Tall cabinet by the doorway | 60 wide | Assumed: it places the doorway wall |
| Ceiling, crown moulding | 240, 3 | Measured (239.9 and 3.0, method 4) |
| Tall units | 209 high | Measured: level with the wall cabinets' tops (P13, P15) |
| Duct boxing | 58.5 wide, 19 deep, to the ceiling | Measured (P14, P15) |
| Doorway | 90 × 202.5, casing to 208 | Height measured (P13); width assumed |
| Wall cabinet depth | 35 | Assumed (method 4 uses it) |
| Rug, chairs, stool, chandelier | | Approximate |

## Where the model and the survey differ

The comparison at the end of `survey-output.txt` stars the rows that differ by more than 3 cm. A tape measure would settle each one:
- **Table size.** The can in P5 scales the table to 89.6 × 141.2, but the model uses 86 × 136. The shape agrees (1.58), and the blind's 155 cm width (from the same photo at the 86 scale) agrees with P4. One pixel on the can's width is about 1.2 cm on the table, so this is the least certain number here. If the table is really about 90 wide, the window is wider too.
- **Wall cabinets' top.** P12 reads 211.9 and P14 208.9; the model uses P14. P14's camera is level with the tops, while in P12 they are 85 cm above the camera, where a small error in the camera's tilt grows.
- **Hood.** The survey reads z 187.6–255, but the model draws 191–249: a 58 cm hood centred over the hob.
- **The last wall cabinet** over the corner. The survey reads its end at z 299.6, but the model has 307.
- **Oven.** Measured at 61.0, drawn at 60.
