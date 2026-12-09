# TELECOOP SLNE Management System — UI Revision History

This file records every UI revision made to the static management app so that bugs and conflicts can be traced back to the change that introduced them. Read this before debugging layout, filter, sync-label or routing problems.

The app is a static bundle (`index.html`, `style.css`, `*.js`, `assets/`, `Code.gs`) served next to each other. There is no build step and no test runner. Tailwind Play CDN is loaded with `corePlugins.preflight = false`, so `style.css` is the authoritative stylesheet; Tailwind is only used for utility classes. Lucide UMD is loaded from unpkg and `lucide.createIcons()` is called once at the end of `app.js`.

---

## Revision 1 — Overdue Accounts layout and filters

**Status:** implemented, cache-bust `?v=16`.

### Goal
Move the Overdue search/filters into a narrow left rail, keep the table wide on the right, remove the Modem Status filter, and move the "Last Update" value into the top header next to the sync chip.

### Files changed

| File | Change |
|---|---|
| `index.html` | `#od` section wrapped in `.od-layout` / `.od-rail` / `.od-main` (later renamed to `.split-*` in Revision 2). `#oStages` and `#oFilters` moved into the rail. `#oStats` reduced to three boxes and centered. `#oMeta` moved below the summary row. `?v=15` bumped to `?v=16`. |
| `overdue.js` | `O.f` now defaults to `{ Year: currentYear }`. Added `extOf` / `ovVal` for the derived "Account state" filter (Paid / Disconnected / Disabled / Extended / Overdue). `renderFilters()` rewritten to render the rail with vertical stage buttons and labeled selects for Due Date, Status, Account state, Month, Year, plus compact Clear/Refresh buttons. Modem Status filter removed. `renderOv()` now filters through `ovVal`. `#oStats` renders Records / Unpaid / For Claim from the filtered rows; Last Update removed. Added `odSync()` (later superseded by `pageSync()` in Revision 2). `Clear filters` resets to the current year via `oDefaults()`. |
| `sync.js` | `Q.render()` uses `odSync()` for the idle chip label. |
| `app.js` | `go()` calls `Q.render()` after route changes. |
| `style.css` | Added `.ghost.sm` / `.solid.sm` compact button sizing. Added `.od-layout`, `.od-rail`, `.od-main`, `.fblk`, `.fbtns`, vertical `#oStages`, centered `#oStats`. Responsive rules at 1199px / 1023px / 767px. |

### Decisions and behavior notes

- **Default year.** The Year filter is pre-set to the current calendar year on first load. If the current year has no records, the loader falls back to the newest year present in the data. This fallback is guarded by `O.yearInit` so it only runs once and does not override a user's manual selection.
- **Account state filter.** This is a derived, non-sheet field. It is computed from `Gamot` / `TOD` / `Disabled` / `Status === 'Extended'` and does not mutate any row. The filter key `Ext` is handled by `ovVal` inside the generic filter loop.
- **Counts.** `Records`, `Unpaid` and `For Claim` all follow the active search/filter set, including the stage selector. Stage buttons also show counts that respect the other active filters.
- **Modem Status.** The filter was removed from the rail, but the Modem column and the Modem tab inside the record detail dialog are unchanged.
- **Clear filters.** Resets search, stage, filters and sorting, and restores the default year (current year).
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=15` to `?v=16`.

### Known risks

- The rail is `position: sticky` with a `max-height` and internal scroll. On very short viewports the bottom filters may require scrolling inside the rail.
- If `O.yearInit` logic is changed, verify that a manual year selection survives a refresh.

---

## Revision 2 — Payments page redesign

**Status:** implemented, cache-bust `?v=17`.

### Goal
Remove the in-page Payments / Monthly Dashboard selector, move source and field filters into the same left rail pattern used by Overdue, remove the Payments stat boxes, and move Last Update into the header next to the sync chip.

### Files changed

| File | Change |
|---|---|
| `index.html` | Removed `#pView` selector and `#pStats` container. `#paPay` moved out of the page header into a new `.pay-top` row beside `#pq`. `#payView` now contains `.pay-top` + `.split` with `.split-rail` (`#pTabs`, `#pFilters`) and `.split-main` (meta, pager, `#pTable`). `#mdView` left structurally unchanged. Overdue layout classes renamed from `.od-layout` / `.od-rail` / `.od-main` to the shared `.split` / `.split-rail` / `.split-main`. Assets bumped `?v=16` to `?v=17`. |
| `payments.js` | `fillPF()` rewritten to render labeled selects for Month, Year, Mode of Payment and Remarks inside `.fblk`, plus compact Clear/Refresh buttons in `.fbtns`. The `(none)` Remarks value is displayed as `None` while still filtering as `(none)`. `#pStats` rendering removed from `renderPay()`. `loadPay()` calls `Q.render()` after a successful load. The dead `data-k` click branch in the `#pFilters` click handler was removed. |
| `monthly.js` | Removed the `#pView` click handler (view switching now lives in `app.js`). Removed the Last Update stat from `#mStats`. `loadMd()` calls `Q.render()` after a successful load. |
| `sync.js` | Replaced `odSync()` with `shown()` + `pageSync()`. The header chip now reads `Overdue synced: …` on Overdue, `Payments synced: …` on Payments, `Monthly synced: …` on Monthly Dashboard, and plain `Synced` elsewhere. Busy and attention states still take priority. |
| `app.js` | Removed the `#pView` click listener. `go()` now explicitly toggles `#payView` / `#mdView` based on `pg.view` and lazy-loads `loadPay()` or `loadMd()`. `setActive()` still toggles `#paPay` / `#paMd`. |
| `database.js` | Added shared `fmtUpd()` helper next to `norm()`. |
| `overdue.js` | Removed the local `fmtUpd()` and `odSync()`; the header label is now owned by `sync.js`. |
| `style.css` | Renamed `.od-layout` / `.od-rail` / `.od-main` to `.split` / `.split-rail` / `.split-main`. Generalized vertical list styling to `#oStages, #pTabs`. Added `.pay-top` row styling. Removed dead `#pStats` rules. Updated responsive media queries. Removed unused `.vt`. |

### Decisions and behavior notes

- **View switching.** Payments and Monthly Dashboard share the `#pay` section. The sidebar is the only switch: `PAGES.pay.view = 'pay'` and `PAGES.md.view = 'md'`. `go()` sets `#payView.hidden` / `#mdView.hidden` and lazily loads the corresponding data. The old in-page tab bar is gone.
- **Search and Add Payment.** `#pq` and `#paPay` sit together in `.pay-top` above the two columns. The search field is capped at 560px and flexes down on narrow screens.
- **Filters.** The rail contains source tabs (`All / GCASH / POS1 / POS2`) followed by Month, Year, Mode of Payment and Remarks selects. Counts on the source tabs are unchanged. Filter options are built from the currently loaded source rows, excluding `cloudnerdz` and `combined months` values.
- **Stats.** Payments no longer shows Payments / Total Amount / Last Update. Monthly Dashboard still shows Members / Counts for / status counts, but no longer shows Last Update.
- **Header label.** `pageSync()` checks visibility of `#od`, then `#pay` (and inside it `#mdView`). It uses `O.upd`, `P.upd` and `MD.upd`. If the relevant timestamp is null, it falls back to plain `Synced`.
- **Clear filters.** Payments `Clear filters` resets search, filters, sorting and pagination. It does not reload data.
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=16` to `?v=17`.

### Known risks

- `P.upd` is only set when new tab data was fetched (`if (need.length)` in `loadPay`). A quiet refresh that reuses cached tabs will not update the header timestamp. This matches the previous stat behavior.
- The left rail is sticky with internal scroll. On short viewports the bottom filters may need scrolling.
- If `#pView` is reintroduced anywhere, remove the corresponding branch in `app.js` `go()` and `monthly.js` to avoid double switching.
- The `(none)` Remarks sentinel is intentional. Do not change the option value to `None` or the filter will stop matching rows with an empty Remarks field.

---

## Revision 3 — Payments alignment, default year and table badges

**Status:** implemented, cache-bust `?v=18`.

### Goal
Move the pagination onto the search / Add Payment row (far right), remove the gap that stopped the filter rail and the table from lining up, default the Year filter to the current year, and turn the `Mode of Payment`, `Source` and `Remarks` cells into colored badges. No size changes.

### Files changed

| File | Change |
|---|---|
| `index.html` | The `.pagerbar` (rows per page + `#pPager`) moved out of `.split-main` into `.pay-top`, after `#paPay`. `.split-main` now holds only the loader, `#pMeta` and the table. `?v=17` bumped to `?v=18`. |
| `payments.js` | `P.f` now defaults to `{ Year: currentYear }` and `P` gained `yearInit`. `loadPay()` applies a one-time fallback to the newest year with data when the current year has none. `fillPF()` always lists the current year. `renderTabs()` adds `src-gcash` / `src-cash` to the active tab. `renderPay()` wraps `Mode of Payment`, `Source` and `Remarks` in badges via `cellHtml()` / `badge()`. `#pTabs` and `#pClear` reset filters with `pDefaults()`. |
| `style.css` | `.pay-top .pagerbar` (flush right), `#pMeta:empty{display:none}`, `.b.blue`, `.b.red`, `.b.sm` (compact table badge), `#pTabs button.on.src-gcash` (blue) and `#pTabs button.on.src-cash` (green). |

### Decisions and behavior notes

- **Top row.** `[search] [+ Add Payment] .......... [Rows per page ▾] [First 1 2 3 Next Last]`. The pager is pushed right with `margin-left:auto`; it wraps to a new line on narrow screens.
- **Alignment.** The empty `#pMeta` paragraph previously added ~26px above the table, so the rail card and the table did not start at the same height. `#pMeta:empty{display:none}` removes the gap; the rail and table now share the same top edge.
- **Year filter.** Defaults to the current year. If the loaded data has no rows for that year, the loader falls back to the newest year present. The fallback is guarded by `P.yearInit`, so a manual choice survives later loads. The current year is always offered in the dropdown.
- **Badges.**
  - `Mode of Payment`: `GCASH` and `Bank Transfer` → `.b.sm.blue`, `CASH` → `.b.sm` (green), anything else → `.b.sm.src` (gray), empty → blank.
  - `Source`: `GCASH` → `.b.sm.blue`, `POS1` / `POS2` → `.b.sm` (green).
  - `Remarks`: `Delayed` → `.b.sm.red`, `Advanced` → `.b.sm` (green), empty → blank, other values stay plain text.
  - Matching is case-insensitive (`/^gcash$/i` etc.).
- **Source tabs.** The selected tab is blue for GCASH, green for POS1 / POS2, and the original dark style for All. Unselected tabs are unchanged.
- **Sizes.** Rail width, search max-width, table min-width and font sizes were not touched.

### Known risks

- `.b.sm` is table-only. Do not reuse it for modal badges; `.b src` in dialogs keeps the full size.
- If `#pMeta` ever contains a text node (even a space), `:empty` stops matching and the gap returns.
- `P.yearInit` is set on the first successful load. If the first load only fetches one source tab, later tabs do not re-run the fallback.

---

## Revision 4 — Sidebar arrow toggle and Monthly Dashboard compaction

**Status:** implemented, cache-bust `?v=19`.

### Goal
Replace the disabled Dashboard sidebar item with a small collapse/expand arrow at the top of the sidebar, remove the desktop header hamburger (keep it as the phone drawer opener, turning into a back arrow while open), and compact the Monthly Dashboard header into a single filter card with a search row, a Due/Clear/Refresh row and five small count pills. Status cells become inset rounded badges whose Paid cells recolor on hover by payment channel. The month header turns gray.

### Files changed

| File | Change |
|---|---|
| `index.html` | Removed the `Overview` group and the disabled `Dashboard` nav item. Added `.sb-top` with `#sideBtn` (two Lucide icons: `chevron-left` / `chevron-right`) as the first child of `#sidebar`. `#menuBtn` now holds two icon spans (`ic-menu` / `ic-back`). `#mdView` header rebuilt as one `.filters.md-filters` card containing `.search.md-search` (`#mdq`), `#mFilterRows` and `.stats.md-stats#mStats`; `.load` and `#mMeta` moved back below the card. `?v=18` bumped to `?v=19`. |
| `app.js` | `sideBtn` added to the shell lookup. `setCollapsed()` now updates the ARIA state of both `menuBtn` and `sideBtn`. The old `menuBtn.onclick` body became `toggleSidebar()`, bound to both buttons; `sideBtn` closes the drawer on mobile and toggles collapse on desktop. |
| `monthly.js` | `mdFilters()` now writes `#mFilterRows` with exactly two rows: `.md-row1` (Year, Month, Status) and `.md-row2` (Due Date segment + `.grow` + Clear + Refresh); the third `acts` row is gone. `grp()` gained `cls` and `tail` parameters. `#mStats` renders five `.mbadge` pills (Paid, Unpaid, Unpaid Ext, DC, New) instead of `Members` / `Counts for` / per-status `.st` boxes. Added `mdMode()` (GCASH → `p-gcash`, POS1/POS2 → `p-cash`, both → `p-mixed`) and each status cell now wraps its label in `<span class="mcell">`. |
| `style.css` | Added `.sb-top`, `.side-toggle` (+ hover, icon swap on `.shell.collapsed`) and `#menuBtn` icon swap (`.shell.open`). `@media(min-width:768px){#menuBtn{display:none}}`. Added the `.md-filters` grid (`#mFilterRows{display:contents}`), `.md-search`, `.md-row1`, `.md-row2`, `.md-row2 .grow`, `.md-stats`, `.mbadge`. Status fill moved from `td` to `#mdView td .mcell`; `#mdView td[class^="c-"]:not(.c-blank){background:transparent}`; added the Paid hover colors. `#mdView th` is gray (`#F3F4F6`) and the pink `th.mo` rule was deleted. The dead `.st b.c-*` rule was removed. Responsive reset for the monthly grid at ≤1199px. |

### Decisions and behavior notes

- **One toggle path.** `toggleSidebar()` owns both the drawer (mobile) and the collapse (desktop) behavior, so `menuBtn` and `sideBtn` can never disagree. `localStorage.sidebar` is still the only persisted state.
- **Header button visibility.** The hamburger is `display:none` at ≥768px; on phones it is the drawer opener and switches to a back arrow through `.shell.open #menuBtn .ic-back`. `setCollapsed()` still writes ARIA to it harmlessly.
- **Filter card.** `#mdFilterRows` is `display:contents`, so its two rows become direct grid items of `.md-filters` (column 1 = search, column 2 = row 1, row 2 spans both, row 3 = pills). `#mdq` is never re-rendered, so typing keeps focus and the existing `#mdq` handlers are untouched.
- **Count pills.** The counting rule is unchanged (selected Month, else current month, else December for past years); only the on-screen `Counts for …` label and the `Members` / `No Record` boxes are gone.
- **Cell badges.** The fill lives on `.mcell` (inset, 6px radius) so the grid keeps white gutters; `td` padding is 2px. Hover recolor applies only to `Paid` cells and is driven by `mdMode()`: blue for GCASH, green for POS1/POS2, a 50/50 gradient when both channels paid. All other statuses keep their color on hover.
- **Gray header.** `#mdView th` uses `#F3F4F6` with muted text; the sort indicator (`.s` / `.d`) is unchanged.
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=18` to `?v=19`.

### Known risks

- `#mFilterRows{display:contents}` is required for the two-column card grid. If it breaks in an old browser, fall back to a nested grid with row 2 offset to column 2.
- `#mdView .wrap{max-height:calc(100vh - 300px)}` was tuned for the old three-block header. Re-measure on a short viewport; the table is now inside a taller card.
- The sidebar arrow depends on `lucide.createIcons()` having run once (end of `app.js`); both chevrons must exist in the markup.
- `PAGES` has no `dash` key, so removing the disabled nav item leaves no dangling route.
- `.st`, `.stats.wide` and the generic `.c-*` fills are still in `style.css` (the `.c-*` fills are now used by `.mbadge` and overridden on `#mdView td`).

---

## Revision 5 — unified pill buttons and Monthly filter row

**Status:** implemented, cache-bust `?v=20`.

### Goal
Give every page action button the same size and shape (36px pill, `border-radius: 99px`) across the Monthly Dashboard, Payments and Overdue tabs, without changing any color, icon or DOM position, and move the Monthly `Clear filters` / `Refresh` buttons from row 2 to the right end of row 1.

### Files changed

| File | Change |
|---|---|
| `style.css` | Added `.pill` (`height:36px; padding:0 16px; border-radius:99px; font-size:13.5px; font-weight:600; gap:9px; line-height:1`) and `.pill svg{width:18px;height:18px}` plus a `.pill.sm` guard, declared after `.addpay.sm` so it wins over `.ghost` / `.solid` / `.addpay` and their `.sm` variants. Replaced `.md-row2 .grow{flex:1}` with `.md-row1 .grow{flex:1;min-width:0}`. |
| `index.html` | `pill` added to `#mAdd` (`.solid pill`), `#mPay` (`.addpay pill`), `#pAdd` (`.addpay pill`), `#oSelect` (`.ghost pill`, `.sm` removed) and `#oAdd` (`.solid pill`, `.sm` removed). `?v=19` bumped to `?v=20`. |
| `monthly.js` | `mdFilters()` now appends `<span class="grow">` + `#mClear` + `#mRefresh` to the end of the `.md-row1` template (both `.ghost pill`) and calls `grp('Due', 'Due Date', ['AKINSE','ATRENTA'], 'md-row2')`; the `tail` parameter was removed from `grp()`. |
| `payments.js` | `#pClear` / `#pRefresh` in `.fbtns` changed from `.ghost sm` to `.ghost pill`. |
| `overdue.js` | `#oClear` / `#oRefresh` in `.fbtns` changed from `.ghost sm` to `.ghost pill`. |

### Decisions and behavior notes

- **One pill recipe.** Height 36px, padding 16px, 13.5px / weight 600, 99px radius, 9px gap. `.pill` carries geometry only — background, border, color and shadow stay on `.solid` / `.addpay` / `.ghost`, so red stays red, green stays green and Select stays white.
- **`.sm` removed.** `#oSelect` / `#oAdd` and the six rail buttons no longer use `.sm`; `.pill.sm` exists only as a guard in case a `.sm` button is combined with `.pill` later (it must stay declared after `.pill`).
- **Monthly row 1.** `[search] [Year] [Month] [Status] … [Clear filters] [Refresh]`; the `.grow` span pushes the two buttons to the right edge of column 2. Row 2 keeps only the Due Date segment, row 3 the five count pills.
- **`.grow` min-width.** `.md-row1 .grow{min-width:0}` stops the ≤767px `.frow>span{min-width:100%}` rule from giving the empty spacer a full row.
- **Handlers unchanged.** `#mFilters` delegation still resolves `mClear` / `mRefresh` by id and the Due segment via `b.parentElement.dataset.k`; no JS event code was touched.
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=19` to `?v=20`.

### Known risks

- `.pill` must stay after `.ghost.sm` / `.solid.sm` / `.addpay.sm` in `style.css`; a future `.pill.sm` must also come after `.pill`.
- The `.addpay` SVG is authored at 20×20; `.pill svg` renders it at 18px, which is the only change to the green button's contents.
- Database `#clear` / `#refresh` (`.fld.acts`, 32px rounded rect) were intentionally left alone, so the Database filter row still looks different from the Monthly pills.
- Overdue bulk bar (`Disable`, `Disconnect`, `Confirm`, `Back`) and all dialog footers keep their current size; only the header and rail buttons were unified.
- `.frow.acts{justify-content:flex-start}` is dead (the row was removed in v19) and can be deleted.

---

## Revision 6 — Add Overdue modal redesign

**Status:** implemented, cache-bust `?v=21`.

### Goal
Turn the Add Overdue dialog into a 1120px two-column modal (440px form + ~600px context), promote the member picker to a real selection state, replace the Status select with a segmented control, move validation inline, and make the footer buttons match the page pills. No change to the lookup, duplicate check, validation rules, default month or the queued payload.

### Files changed

| File | Change |
|---|---|
| `overdue.js` | `openOvAdd()` rewritten. Header gains a subtitle and a `×` close button (`data-x`); the footer Close is gone. Body becomes `.addbody` (`.addmain` = `.pick` + Overdue details card, `.addside` = Member details + `#mDup` warning + Payment history). Search moves out of the header into the picker; picking a member shows a `.picked` row with `Change` and hides the search. `#mStatus` is now a `.seg` with `data-s` buttons; Extended toggles `.extp#mExt`. Added `err()` / `clearErr()` inline messages (`#mErrPick`, `#mErrYear`, `#mErrDate`, `#mErrRem`), `statusVal()` / `statusSet()`, `reset()` and `choose()`. Duplicate now shows `#mDup` and disables `#mSave` / `#mMore`. Footer buttons are `ghost pill` / `solid pill`. `Q.enqueue` payload, key and label unchanged. |
| `style.css` | Added an `#oadd`-scoped block: `width:min(1120px,calc(100% - 32px))`, `.sub`, `.xbtn`, `.addbody` grid (440px / 1fr), `.addmain`/`.addside`, `.pick`, `#oadd .msearch{max-width:none;margin:0}`, `.picked`, equal-width status `.seg` buttons, `.extp`, `#oaPay{overflow-x:auto}`, `#oadd .mf .ghost,#oadd .mf .solid{height:36px;padding:0 18px;border-radius:99px;font-size:13.5px}`, sticky `.addmain` ≥1024px, single column ≤1023px. |

### Decisions and behavior notes

- **Two columns.** The form stays left; the context (member details, duplicate warning, full `payHTML`) is right. The modal grows to 1120px because the 12-card month strip needs ~480px.
- **Picker.** Before a pick the search is visible; after a pick it collapses to a selected row (name, account, status badge, `Change`). `Change` restores the search and clears the context.
- **Status.** Segmented `Disconnect` / `Extended`; Extended reveals an inset sub-panel with Extension Date + Remarks and a visible "required" hint.
- **Validation.** Inline messages under each field plus one footer summary line (also used for success). Save is blocked while any error is shown.
- **Duplicate.** Warning card in the right column and both save buttons disabled until the month/year changes. `dup()` itself is unchanged.
- **Footer.** `Save and add another` and `Save` use the same `.pill` as the page header (36px, 99px radius); `.mf .ghost` needed an `#oadd`-scoped override because it outranks `.pill`.
- **Shared code untouched.** `.msearch`, `.ares`, `.strip`, `.mc`, `.pt` and `payHTML()` are shared with `#mdadd`, `#padd`, `#mdmodal` and `#pdetail`; only `#oadd`-scoped CSS was added.
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=20` to `?v=21`.

### Known risks

- `.msearch` is shared by three dialogs. Any future override must stay scoped to `#oadd`.
- `payHTML` is shared; only the `#oaPay` container scrolls horizontally, so the 6-column `.pt` tables scroll rather than clip inside the ~600px column.
- Sticky `.addmain` only applies ≥1024px; if the left column ever becomes taller than the right, the sticky has no visible effect.
- `openOv` (record view) still uses a text `Close` while Add Overdue uses `×`; aligning them is an optional follow-up.
- Add Disconnected and Add Payment still have 10px-radius footer buttons.

---

## Revision 7 — Add Overdue member card and payment card

**Status:** implemented, cache-bust `?v=22`.

### Goal
Rework the Add Overdue body only: replace the standalone "Member details" card with a single Member card, turn the payment history into a highlighted-latest panel plus plain rows, and give every `.grp` header inside `#oadd` an icon chip with a hairline underline instead of the red accent. No change to lookup, duplicate check, validation rules, default month or the queued payload.

### Files changed

| File | Change |
|---|---|
| `overdue.js` | `openOvAdd()` markup rewritten: the `.pick` wrapper is gone; `.addmain` now holds two cards — `Member` (`h3` + `.mbody` wrapping `.msearch`, `#mPick`, `#mErrPick` and `#mDl`) and `Overdue details`. `.addside` drops the "Member details" card and keeps only `#mDup` + Payment history. `#oadd` body gains `#mNoPay` (`.nopay` banner) above `.addbody`. `show()` now renders only Account Number / PPPoE Name / Due Date (no Fullname, no Status). `choose()` renders name + badge + `Change` (no account number) and hides `#mNoPay`; `reset()` hides it too. `check()` renders `payCard(rows)` and shows `#mNoPay` with `No payment found for <b>Month Year</b>` when the selected month has no payment. Added `srcBadge()` and `payCard()` (most recent payment as a headerless single-row panel, then up to 5 remaining rows with a 6-column fixed layout; strip, legend and repeated header dropped). `lucide.createIcons()` is called after the full render. |
| `style.css` | New `#oadd`-scoped block after the existing one: `#oadd .grp{margin-top:0;overflow:visible}`, `#oadd .grp h3` (flex, 8px gap, 10px/16px padding, no fill, no left border, hairline bottom border, 14px top radii, 11.5px), `.hic` 22px chip (`var(--soft)` background, `var(--mute)` icon, 14px svg), `#oadd .mbody{padding:14px 16px}`, `#oadd .msearch{margin:0 0 10px}`, `#oadd .mbody dl` (no padding, 110–160px label column, 6px row gap), `#oadd .picked`, `#oadd .nopay` + `.npdot` (amber centered pill), `#oadd .payh{padding:14px 16px}`, `#oaPay .pt{table-layout:fixed}` with wrapping cells, `#oaPay .lastp` panel (green tint, left border, padding 10px/8px, 12.5px). |

### Decisions and behavior notes

- **One member card.** Search, selected row, inline error and the three details rows live in one `.grp`; the separate "Member details" card is gone. The card is `overflow:visible` so the `.ares` dropdown is not clipped.
- **Header recipe.** Icon chip + uppercase label + hairline underline, neutral gray chip, no fill and no red accent — scoped to `#oadd`. Other dialogs keep the red left accent.
- **Payment card.** Most recent payment = one headerless row inside `.lastp` (green tint, 3px green left edge on the first cell); remaining rows are a plain 6-column table (Date, Amount, Month Year, Reference No., Source, Remarks) with a fixed `<colgroup>` (15/15/17/20/13/20) and wrapping cells. Capped at 5 rows; `No earlier payments.` when there is only one.
- **No-payment banner.** Shows only when the selected month/year has no payment row; the warning is no longer repeated inside the payment table (`payHTML` unchanged for the other dialogs).
- **Source badges.** `srcBadge()` reuses the badge palette — GCASH blue, POS1/POS2 green, anything else plain text.
- **Shared code untouched.** `.msearch`, `.ares`, `.strip`, `.mc`, `.pt`, `.lastp` and `payHTML()` keep their base rules; only `#oadd` / `#oaPay` scoped CSS was added.
- **Cache-bust.** All assets referenced by `index.html` were bumped from `?v=21` to `?v=22`.

### Known risks

- `srcBadge()` duplicates the GCASH/POS check that `payBlue()` performs in `payHTML()`; if a third source is added, both must be updated.
- `#oaPay .pt{table-layout:fixed}` means long Remarks wrap to two lines instead of scrolling; the table no longer needs horizontal scroll.
- The payment card drops the 12-card month strip inside Add Overdue; `payHTML()` still renders it in `#mdmodal` / `#pdetail`.

---

## Revision 8 — Add Overdue payment rows stay single-line

**Status:** implemented, cache-bust `?v=23`.

### Goal
Stop the `Source` badge from wrapping to two lines (and the row from growing) when the Add Overdue dialog gets a vertical scrollbar — which happens as soon as **Extended** is selected and `.dbody` scrolls. Rows must stay exactly one line at any dialog width.

### Root cause

- Base `.pt` is already single-line: `style.css:253` `table-layout:auto` and `style.css:254` `white-space:nowrap`.
- Revision 7 overrode both inside `#oaPay`: `table-layout:fixed` plus `white-space:normal; word-break:break-word`.
- `.b` is `display:inline-block` (`style.css:170`), so `word-break:break-word` split the `GCASH` text inside the badge.
- `.dbody` is `overflow-y:auto` (`style.css:216`). Revealing `.extp` grows the content, the scrollbar appears, the content width drops ~15px, and the fixed 13% `Source` column falls below the badge's ~51px intrinsic width.

### Files changed

| File | Change |
|---|---|
| `style.css` | `#oaPay .pt{table-layout:fixed}` → `table-layout:auto;min-width:100%`; `#oaPay .pt th,#oaPay .pt td{white-space:normal;word-break:break-word;vertical-align:top}` → `white-space:nowrap;vertical-align:middle`. Added `#oaPay .pt .b{white-space:nowrap}` as a guard. |
| `index.html` | `?v=22` bumped to `?v=23` on all nine assets. |

### Decisions and behavior notes

- **Single line, no truncation.** Cells keep `white-space:nowrap`; with `table-layout:auto` a column may grow past its `<colgroup>` percentage, and `#oaPay{overflow-x:auto}` (unchanged) scrolls instead of wrapping.
- **`payCard()` untouched.** The `<colgroup>` at 15/15/17/20/13/20 now acts as preferred widths; only a column's minimum content width wins.
- **Vertical alignment** returns to `middle`, the table-cell default.
- **Version bump.** The user was already running `?v=22`, so this went out as `?v=23` rather than editing Revision 7 in place.

### Known risks

- At a narrow window (~1000px) the payment table may need a small horizontal scroll inside `#oaPay`. If that is undesirable, reduce `#oaPay .pt` cell padding to 6px; do not re-enable `table-layout:fixed`.
- Long `Remarks` values stretch the table rather than wrapping; no ellipsis truncation is applied.

---

## Revision 10 — Add GCASH / POS2 Payment modal redesign

**Status:** implemented, cache-bust `?v=25`.

### Goal
Bring the Add GCASH / POS2 Payment modal (`#padd`) in line with the Add Overdue v2 design language: 1120px two-column layout (`.addbody` / `.addmain` / `.addside`), combined Member card (search + picked row + 5 details rows), payment history card using `payCard(rows)`, payment-found banner (`#pNoPay`), and structured Payment details section.

### Files changed

| File | Change |
|---|---|
| `payments.js` | `openAdd()` completely rewritten. Header gains a subtitle and `×` close button (`data-x`). Body is now `.addbody` with `.addmain` (Member card + Payment details form) and `.addside` (Possible duplicates + Payment history card). Added `#pNoPay` banner above `.addbody`. `show()` renders Account Number, PPPoE Name, Due Date, Membership Level, Server. `choose()` renders member badge and `Change` button. `hist()` calls `check(rows)` which renders `payCard(rows)` and toggles `#pNoPay` ("No payment found for Month Year"). Footer buttons are `ghost pill` / `solid pill`. `lucide.createIcons()` called after render. |
| `style.css` | Extended all `#oadd` layout and card header styles to `#padd` (e.g. `#oadd, #padd{width:min(1120px,calc(100% - 32px))}`, `#padd .grp h3`, `#padd .mbody`, `#padd .nopay`, `#aPay .pt`, `#aPay .lastp`). |
| `index.html` | All nine asset references bumped from `?v=24` to `?v=25`. |

### Decisions and behavior notes

- **Two columns.** Form and Member card on the left (sticky); Payment history and Duplicates on the right. Modal is 1120px wide.
- **Member card.** Search input collapses into a `.picked` row when a member is selected, with a `Change` button to reset.
- **Payment card.** Reuses `payCard(rows)` (highlighted latest payment panel + up to 5 plain fixed-layout rows).
- **Payment found banner.** Amber pill `#pNoPay` alerts if the selected month/year has no prior payment.
- **Footer.** 36px pill buttons (`Save and add another` and `Save`).

---

## Revision 11 — Skeleton shimmer loading preview

**Status:** implemented, cache-bust `?v=26`.

### Goal
Replace the spinner and "Please wait, gathering data…" text across the entire application with modern, animated skeleton shimmer placeholders (`.sk-box`, `.sk-row`, `.sk-shimmer`, `.sk-stat-group`) previewing the shape of incoming table rows and stat cards during data fetches.

### Files changed

| File | Change |
|---|---|
| `style.css` | Replaced centered spinner rules on `.load` with a full-width container (`gap:12px; padding:16px 0`). Added `@keyframes skShimmer`, `.sk-shimmer` gradient animation, `.sk-box` container, `.sk-row`, `.sk-pill`, and `.sk-stat-group` / `.sk-stat`. |
| `index.html` | Updated `.load` markup inside `#db` (Customers), `#payView` (Payments), `#mdView` (Monthly Dashboard), and `#od` (Overdue Accounts) to render wireframe skeleton tables and stat boxes. |
| `index.html` | All nine asset references bumped from `?v=25` to `?v=26`. |

### Decisions and behavior notes

- **Zero JS changes.** Toggle classes (`.loading` on `#db`, `#pay`, `#mdView`, `#od`) and all table/pager DOM IDs remain 100% untouched.
- **Layout preservation.** Skeletons mirror the shape of the real data so layout shifts upon data load are minimal.

---

## Revision 12 — Monthly Dashboard Member Payments modal redesign

**Status:** implemented, cache-bust `?v=27`.

### Goal
Redesign the Member Payments pop-up modal (`#mdmodal`) into a compact, modern two-column layout (`.addbody` / `.addmain` / `.addside`). Move the Year select into the member info subtitle line, replace the inline Add Payment button with a floating circular action button (FAB) in the lower-right area of the modal, and style Overdue and Disconnected sections as modern stacked `.grp` cards.

### Files changed

| File | Change |
|---|---|
| `monthly.js` | `mdOpen()` rewritten: `.mt` header gains a `×` close button (`.xbtn`). `.ac` row holds Account Number, Due Date, and the Year selector. Body is `.addbody` with `.addmain` (Payment History with 12-month cards strip) and `.addside` (Overdue records + Disconnected months cards with `.hic` icon chips). Replaced `.mtool` with floating `.fab-pay` button for Add Payment. Calls `lucide.createIcons()` after render. |
| `style.css` | Extended two-column `.addbody` grid and `.grp` card styles to `#mdmodal` (`#mdmodal .addbody` uses `1.35fr 1fr`). Added `#mdmodal .ac` flex layout, `#mdmodal .ac select`, and `.fab-pay` circular floating button styling. |
| `index.html` | All nine asset references bumped from `?v=26` to `?v=27`. |

### Decisions and behavior notes

- **Two columns.** Left column keeps the 12-month payment cards and payment history table; right column stacks Overdue records and Disconnected months cards.
- **Header integration.** Year dropdown is placed next to member metadata; `.mtool` row is completely removed.
- **Floating button.** Circular green FAB (`.fab-pay`) in the lower right triggers `payChoose({ account, year })`.

---

## Revision 13 — Add Disconnected Data modal redesign

**Status:** implemented, cache-bust `?v=28`.

### Goal
Redesign the Add Disconnected Data dialog (`#mdadd`) into a compact 560px modal with a combined Member card (search input + picked row with status badge + Change button + 2 details rows), an inline Year selector, and a clean 4-column month chips grid (`.mchips`) with pill action buttons in the footer.

### Files changed

| File | Change |
|---|---|
| `monthly.js` | `mdAddOpen()` rewritten. Added header subtitle and `×` close button (`.xbtn`). Member section now combines `#dq` search, `#dPick` picked row with status badge and `Change` button, and `#dDl` details (Account Number, Due Date). Disconnected months card features an inline Year select, a 4-column `.mchips` grid, and an "already listed" `#dList` table. Footer buttons changed to `ghost pill` / `solid pill`. Calls `lucide.createIcons()` after render. |
| `style.css` | Extended card and header rules to `#mdadd` (`#mdadd{width:min(560px,calc(100% - 32px))}`, `#mdadd .grp h3`, `#mdadd .mbody`, `#mdadd .picked`). Added `.mchips` 4-column grid and `#mdadd .inline-lbl` styling. |
| `index.html` | All nine asset references bumped from `?v=27` to `?v=28`. |

### Decisions and behavior notes

- **Single column 560px.** Clean vertical stacking optimal for a focused form.
- **Member card unification.** Unifies the member picker interaction across Overdue, Payments, and Disconnected modals.
- **Compact month grid.** 4-column grid of rectangular pill chips with smooth hover/selected states.

---

## Revision 15 — Overdue Information modal redesign

**Status:** implemented, cache-bust `?v=30`.

### Goal
Redesign the Overdue Information pop-up modal (`#odetail`) for a compact and modern presentation:
- Combine Information and Member Status into a single unified card with icon chips (`info`).
- Revise payment history to use the modern `payCard(rows)` layout with an icon chip (`credit-card`).
- Revise Modem Information with an icon chip (`router`).
- Add smooth sliding pill styles and transitions to tab buttons (`.mtabs`).
- Revise stage status indicator pills (`Overdue`, `Disabled`, `Disconnected`, `Paid`) with color-coded states.

### Files changed

| File | Change |
|---|---|
| `overdue.js` | `openOv()` rewritten. Added header `×` close button (`.xbtn`). Information tab now renders a single unified `.grp` card combining member metadata and status flags. Payments tab renders payment details (if paid) and `payCard(rows)` for payment history. Modem tab renders a unified modem info card. Calls `lucide.createIcons()` after render. |
| `style.css` | Added `#odetail` scoped rules (`width:min(680px,calc(100% - 32px))`, `.grp`, `.grp h3`, `.hic`, `dl`), `.ov-steps` status pill styling, and `.mtabs` sliding background transitions. |
| `index.html` | All nine asset references bumped from `?v=29` to `?v=30`. |

### Decisions and behavior notes

- **Unified Info Card.** Combines personal info and member status attributes in one clean table.
- **Modern Stage Indicator.** Stage pills highlight current status with distinct colors (Amber for Disabled, Red for Disconnected/Overdue, Green for Paid).
- **Tab Transitions.** Modern pill-style tab buttons with subtle background hover and active states.


---

## Revision 16 — Collection page under Financial Management

**Status:** implemented, cache-bust `?v=31`.

### Goal
Add a new **Collection** tab under Financial Management to compute and present monthly collection sums exclusively from **POS1** payment records according to scheduled collection days:
- Dropdown selector for Collection Schedules: `Akinse` (16th), `Akinse - GP` (20th), `Atrenta` (1st), `Atrenta GP` (5th).
- Year dropdown auto-populated and defaulted to the current calendar year.
- A 3-column table: **Month** | **Collection Day** (clickable pill) | **Total Collection**.
- Editable collection day: clicking any day pill opens an edit dialog (`#cedit`) allowing the user to customize or postpone the day (1–31) for that month, persisted in `localStorage`.
- Reset days button in the filter rail to restore default schedule days.
- Real-time aggregation of POS1 data by `Received Date`.

### Files changed

| File | Change |
|---|---|
| `collection.js` | New module containing `C` state, schedule configs, `localStorage` persistence for custom days, `loadCol()`, `renderColFilters()`, `renderCol()`, and `openColEdit()` dialog handler. |
| `index.html` | Added Collection nav item (`data-go="col"`, `banknote` icon) under Financial Management. Added `<section id="col">` with split rail and table layout. Added `#cedit` dialog. Added script import for `collection.js?v=31`. Bumped all assets from `?v=30` to `?v=31`. |
| `app.js` | Added `col` route to `PAGES` object, added `loadCol()` call in `go()` on route activation. |
| `sync.js` | Added `shown('col')` check to `pageSync()` to display `Collection synced: …` in header chip. |
| `style.css` | Added `#cedit`, `#cTable`, `.col-day-btn`, `.col-day-btn.custom`, `#cFilters`, `#cMeta:empty`, and responsive rules for Collection. |

### Decisions and behavior notes

- **Strict POS1 Source:** Only records where `Source === 'POS1'` are included in the totals.
- **Exact Received Date Matching:** Payments are matched by extracting the day and month of the `Received Date` column and comparing against the scheduled day for that month.
- **Per-Month Day Customization:** If an event causes the collection day to be postponed, the user can click the day pill to adjust the day. Custom days are highlighted with an amber pill.
- **Persistence:** Custom days are stored in `localStorage` under `telecoop_collection_days` formatted as `${schedKey}|${year}|${monthIdx}`.
- **Cache-Busting:** All 10 CSS/JS assets in `index.html` updated to `?v=31`.


---

## Revision 17 — Compact Collection table & Payments detail modal

**Status:** implemented, cache-bust `?v=32`.

### Goal
Redesign the Collection table into a compact presentation, and allow clicking any month row to view a detailed pop-up breakdown modal of all POS1 payments collected on that specific date:
- Shrink the table width using `.wrap-col` (`max-width: 620px`) and reduce cell heights (`padding: 8px 12px`, 26px day pill).
- Add row click event (`#cBody tr[data-mi]`) opening `#cdetail` modal showing receipt number, account number, member name, amount, remarks badge, and time.
- Day edit button retains `e.stopPropagation()` so clicking the day still opens `#cedit` without triggering the row detail.

### Files changed

| File | Change |
|---|---|
| `collection.js` | Updated `renderCol()` with row `data-mi` and hover titles. Added `openColPayments(monthIdx)` modal renderer for `#cdetail`. Updated `#cBody.onclick` to delegate day editing vs row payment breakdown. |
| `index.html` | Added `<dialog id="cdetail"></dialog>`, wrapped collection table in `.wrap-col`, and bumped asset versions to `?v=32`. |
| `style.css` | Added `.wrap-col` (`max-width: 620px`), compact table cell and header sizing, row hover styles (`#cTable tbody tr:hover`), compact `.col-day-btn` (26px), `#cdetail` modal, and `.cbreak-table` styling. |


## Revision 18 — Salary table, cross-month date editing & uniform pill buttons

**Status:** implemented, cache-bust `?v=33`.

### Goal
Enhance the Collection page with a dedicated Salary table, enable cross-month/year date editing for rescheduled collections (e.g., July collection moved to August 2), auto-clear day input on edit, add dynamic section titles, and enforce uniform 36px rounded pill buttons across all dialog footers:
- **Dynamic Title:** Added `#cTableTitle` displaying `Collections for [Selected Schedule]` above the collection table.
- **Cross-Month/Year Collection Date:** Upgraded `#cedit` with Month, Year, and Day fields so postponed collections that fall into the next month can be accurately configured and match the exact POS1 `Received Date`.
- **Auto-cleared Day Input:** Day input in `#cedit` no longer forces manual erasure; it provides a clean input with a placeholder for direct typing.
- **Salary Table:** Added a 5-column table (`Employee`, `Salary`, `Singil Salary`, `Advances`, `Remaining Salary`) with `+ Add Employee` modal (`#cemp`). Default `Singil Salary` is 300 (0 for employee name "Eron"). Remaining salary is automatically computed as `(Salary + Singil Salary) - Advances`.
- **Uniform Rounded Buttons:** All modal footers (`.mf .ghost`, `.mf .solid`, `.cf .ghost`, `.cf .solid`) now use `height: 36px; border-radius: 99px;` so no rectangular buttons remain.

### Files changed

| File | Change |
|---|---|
| `collection.js` | Added target object structure (`year`, `monthIdx`, `day`) in `cGetTarget()` / `cSaveTarget()`. Upgraded `openColEdit()` with Month/Year selects and auto-empty day input. Added `renderSal()`, `salGetEmployees()`, `salSaveEmployees()`, `openEmpModal()`, and event listeners for Salary table. |
| `index.html` | Added `.col-grid`, dynamic `#cTableTitle`, Salary table markup (`#salTable`), and `<dialog id="cemp">`. Bumped all assets to `?v=33`. |
| `style.css` | Added `.col-grid`, `.col-panel`, `.col-table-hdr`, `.wrap-salary`, `#salTable`, and uniform `border-radius: 99px; height: 36px` rules for `.mf .ghost`, `.mf .solid`, `.cf .ghost`, `.cf .solid`. |


## Revision 19 — Top pane filters, horizontal table layout & Salary employee modal fix

**Status:** implemented, cache-bust `?v=34`.

### Goal
Fix `renderSal is not defined` error, relocate filters to a single compact top horizontal pane, position Collections table on the left with Salary table immediately next to it on the right, enlarge Employee column width, and ensure `+ Add Employee` modal functions properly:
- **Bug Fix:** Embedded complete implementations of `renderSal()`, `salGetEmployees()`, `salSaveEmployees()`, and `openEmpModal()` in `collection.js`.
- **Top Filter Pane (`.col-top`):** Removed the left sidebar rail from `#col`. Schedule selector, Year, and action buttons (`Reset days`, `Refresh`) now span a clean, single horizontal row above the tables.
- **Side-by-side Table Layout (`.col-tables`):** Collections table (`.col-left`, 460px) sits on the left, and Salary table (`.col-right`) fills the adjacent space on the right.
- **Employee Column Sizing:** Employee column expanded (`32%`) to accommodate staff full names without clipping.
- **Add Employee Button & Modal:** Global click delegation ensures clicking `+ Add Employee` triggers `#cemp` modal seamlessly with inputs for Employee Name, Salary, Singil Salary (defaults to 0 for Eron, 300 for others), and Advances.

### Files changed

| File | Change |
|---|---|
| `collection.js` | Full `renderSal()` and `openEmpModal()` functions linked. Global event listeners for employee add/edit clicks added. |
| `index.html` | Removed `.split` / `.split-rail` wrapper in `#col`, added `.col-top` filter bar, and `.col-tables` containing `.col-left` (Collections) and `.col-right` (Salary). Bumped assets to `?v=34`. |
| `style.css` | Added styles for `.col-top`, `.col-tables`, `.col-panel.col-left` (460px), `.col-panel.col-right`, and `#salTable td.emp-name`. |


## Revision 23 — Overall Computation under Salary (receipt-style)

**Status:** implemented, cache-bust `?v=38`.

### Goal
Move Overall Computation under the Salary table, remove the separate Additional Expenses table (keep `+ Add Expense`), and rewrite the computation as an ultra-compact receipt-style summary for thermal/screenshot printing:
- Header subtitle: `Collection for [Month] - [Schedule] - [Year]`
- Header actions: `Edit Collection` + `+ Add Expense`
- Rows: Due Date | dropdown, Total Collection, Advances, Expenses section with each employee Remaining + each additional expense, Total Expenses, Total Income

### Files changed

| File | Change |
|---|---|
| `index.html` | Nested `.sum-block` under Salary panel; removed `#expTable`; added `#sumPeriod`, header `Edit Collection` / `+ Add Expense`; bumped to `?v=38`. |
| `collection.js` | Rewrote `renderSum()` for per-employee + expense lines and period label; removed table `renderExp()`; click handlers for sum expense/employee rows. |
| `style.css` | Ultra-compact `#sumTable` (~360px, 11px, tight padding) for thermal print width. |

### Formula
`Total Expenses = Advances + Σ(employee Remaining) + Σ(additional expenses)`  
`Total Income = Total Collection − Total Expenses`

---

## Revision 31 — Log out button in top bar

**Status:** implemented, cache-bust `?v=52`.

### Goal
Add a **Log out** button to the main app's top bar (right side, next to the Sync chip). Clicking it clears the session and redirects the user back to `login.html`. (Staff access-limiting was discussed but intentionally NOT implemented.)

### Changes

| File | Change |
|---|---|
| `index.html` | Added `<button id="signOut" class="signout">Log out</button>` inside `.top-r`, to the left of the `#sync` chip. Bumped `?v=51` → `?v=52`. |
| `app.js` | Wired `#signOut`: clears `sessionStorage` keys `tc_token` + `tc_user`, then `location.href = 'login.html'`. |
| `style.css` | Refined `.signout` (inline-flex, 30px pill, 600 weight) + `.signout:hover` (red accent). Reused the pre-existing rule. |

### Behavior
- Top-right: `[ Log out ] [ sync chip ]`
- **Log out** → session cleared → redirected to `login.html`

### Regression checks
- [ ] Log out button visible top-right, aligned with the Sync chip
- [ ] Click clears session and lands on `login.html`
- [ ] CSS braces balanced; `app.js` syntax OK
- [ ] No staff page-restriction code was added

---

## Revision 30 — Standalone auth web app + login success modal (testing)

**Status:** implemented, cache-bust `?v=51`.

### Goal
Make `login.html` actually work (verify credentials against a real server) with a **success pop-up modal** for pure testing — no redirect to `index.html` yet. Keep the auth logic in a **separate standalone script** (`AUTH_CODE.gs`) so the working `Code.gs` (data app) is never touched.

### How it works
- **`AUTH_CODE.gs`** — brand-new standalone auth-only Apps Script web app (its own project, its own `/exec` URL). Its own `doGet` handles `op=login`, `op=whoami`, `op=logout`. Reads `USERS_JSON` + `AUTH_SECRET` from ITS OWN script properties. No spreadsheet access.
- **`config.js`** — added `AUTH_URL` (placeholder `PASTE_AUTH_EXEC_URL`; user pastes the new auth web app `/exec` URL).
- **`api.js`** — added thin `API.auth(op, params)` helper that calls `AUTH_URL`. No token, no auto-redirect.
- **`login.html`** — form submit → `API.auth('login')`. On success → opens `#loginSuccess` modal ("Login successful · Signed in as Admin · Role: admin") with a **Close** button only (no redirect). On failure → inline error. Stores `tc_user`/`tc_token` in `sessionStorage` for later use.
- **`style.css`** — `.login-success` modal styles (centered card, green check icon, pill Close button).
- **`Code.gs`** — **NO CHANGE** (left working as-is).

### Credentials (default)
- Username: `admintelecoop`
- Password: `telecoopadmin`
- Stored in the auth app's `USERS_JSON` script property (plain value; it is server-side, not shipped to the browser).

### Your one-time setup
1. New Apps Script project → paste `AUTH_CODE.gs`.
2. Script Properties → add `AUTH_SECRET` (long random) and `USERS_JSON` = `[{"u":"admintelecoop","p":"telecoopadmin","n":"Admin","r":"admin"}]`.
3. Deploy → New deployment → Web app (Execute as: Me, Access: Anyone) → copy `/exec` URL.
4. Paste that URL into `config.js` → `AUTH_URL`.
5. Open `login.html`, sign in → success modal confirms it works.

### Later (not done in this revision)
- Wire `index.html` to require a valid session (redirect to `login.html` when absent).
- Add token guard on the main data `Code.gs` for real security.
- Add "Continue to Dashboard" redirect in the success modal.

### Files changed

| File | Change |
|---|---|
| `AUTH_CODE.gs` | New standalone auth-only web app script. |
| `config.js` | Added `AUTH_URL` placeholder. |
| `api.js` | Added `API.auth(op, params)` helper. |
| `login.html` | Wired form to `API.auth('login')`; added `#loginSuccess` modal; removed redirect. |
| `style.css` | Added `.login-success` modal styles. |
| `Code.gs` | No change. |

### Regression checks

- [ ] `login.html` with correct `AUTH_URL` + creds → success modal appears
- [ ] Wrong password → "Invalid username or password"
- [ ] No redirect to `index.html` on success (modal only)
- [ ] `api.js`, `config.js` syntax valid; CSS braces balanced
- [ ] `index.html` / main app still loads normally (unaffected)

---

## Revision 29 — Server-side auth + role-based access

**Status:** implemented, cache-bust `?v=49`.

### Goal
Add secure username/password login via server-side Apps Script auth. Admin user: `adminintelecoop`. Role-based sidebar: admin sees all pages, staff sees Payments + Monthly Dashboard only. Sign out / auto-expiry redirects to `login.html`.

### Auth Architecture

| Layer | Detail |
|---|---|
| **Credentials** | Stored in Apps Script **Script Properties** (`USERS_JSON`) — never in front-end. SHA-256 hash + 16-char salt per user. |
| **Token** | HMAC-SHA256 signed, 12-hour expiry. Payload: `username:exp:role`. No state to track. |
| **Login** | `GET ?op=login&user=...&pass=...` → `{ok, token, username, name, role}` |
| **Verify** | `GET ?op=whoami&token=...` → `{ok, user: {username, role, name}}` |
| **Logout** | `GET ?op=logout&token=...` → `{ok}` (client clears session) |
| **Data access** | All existing `action=...` GET ops + all POST ops require valid `token`. Return `{ok:false, error:"auth"}` if missing/invalid. |
| **Session** | `sessionStorage` only (`tc_token`, `tc_user`). Cleared on browser close. No cookies. |

### Role-Based Access

| Page | Admin | Staff |
|---|---|---|
| Database | ✅ | ❌ |
| Overdue | ✅ | ❌ |
| Payments | ✅ | ✅ |
| Monthly Dashboard | ✅ | ✅ |
| Collection | ✅ | ❌ |

Staff default landing page: Payments.

### Files changed

| File | Change |
|---|---|
| `Code.gs` | Added `generateUserHash()`, `authSecret()`, `usersJson()`, `makeToken()`, `verifyToken()`, `handleLogin()`. Auth guard on all GET ops. Token check in `doPost`. |
| `api.js` | Added `token` getter, `auth(op, params)` helper. GET/POST now send token. Auto-redirect to `login.html` on `auth` error. |
| `app.js` | Auth gate on load (`whoami` check). `applyRole()` hides/shows sidebar items. `startApp()` sets sign-out + user label. Staff lands on Payments. |
| `index.html` | Added `#authUser` label + `#signOut` button in topbar. Bumped `?v=48` → `?v=49`. |
| `login.html` | Wired form → `API.auth('login')` → store token → redirect. Loading state on button. |
| `style.css` | `.auth-user`, `.signout` button styles. |

### One-Time Setup (in Apps Script editor)

1. **Project Settings → Script properties:**
   - Add `AUTH_SECRET` = any long random string (64+ chars)
   - Run `generateUserHash('telecoopadmin#0014')` → copy output
   - Add `USERS_JSON` = `[{"u":"adminintelecoop","h":"<hash>","s":"<salt>","n":"Admin","r":"admin"}]`
2. **Deploy → Manage deployments → Edit → Version: New version → Deploy**
3. Test: open `login.html` → log in as `adminintelecoop` / `telecoopadmin#0014`

### Regression checks

- [ ] `login.html` → correct credentials → redirect to `index.html`
- [ ] Wrong password → "Invalid username or password" error
- [ ] No token → `index.html` redirects to `login.html`
- [ ] Admin sees all 5 sidebar items
- [ ] Staff sees only Payments + Monthly Dashboard
- [ ] Sign out button → clears session → redirects to `login.html`
- [ ] Token expiry (12h) → auto-redirect to `login.html`
- [ ] All existing data fetches still work with valid token
- [ ] CSS braces balanced
- [ ] `Code.gs` syntax valid

---

## Revision 28 — Login page design (`login.html`)

**Status:** design only (no auth wiring), cache-bust `?v=48`.

### Goal
Create a standalone `login.html` page with a polished sign-in card design that will be wired to authentication in a future revision. Design includes:
- Centered white card on a light gray background
- TELECOOP SLNE logo + title + "Management System" subtitle
- **Sign in with Google** — full-width white pill button with the 4-color Google "G" SVG (disabled placeholder for now)
- "or continue with" divider
- **Username** / **Password** inputs (rounded pill, 99px border-radius) with a show/hide password eye toggle
- **Sign In** — full-width red solid pill button
- Error message area (hidden by default)
- Footer "© 2026 TELECOOP SLNE — Admin Access Only"

The page is a **separate file** (`login.html`) and does not modify `index.html`. No auth logic, no `config.js`, no `Code.gs` changes.

### Files changed

| File | Change |
|---|---|
| `login.html` | New standalone login page (design only, ~59 lines). |
| `style.css` | Appended `/* login page */` block: `.login-page`, `.login-wrap`, `.login-card`, `.login-header`, `.login-title`, `.login-subtitle`, `.login-note`, `.login-divider`, `.login-form`, `.login-label`, `.login-input-wrap`, `.btn-eye`, `.btn-login` (google/solid variants), `.login-error`, `.login-footer`, mobile breakpoint. |
| `index.html` | Bumped `?v=47` → `?v=48` (10 occurrences). |

### Regression checks

- [ ] `login.html` opens in browser and renders the card, Google button (disabled), username/password inputs, Sign In button, footer
- [ ] Password eye toggle works (eye ↔ eye-off icon swap)
- [ ] Submit shows the "Auth wiring not implemented yet" error message
- [ ] CSS braces balanced
- [ ] No changes to `index.html`, `app.js`, `collection.js`, or any other existing files
- [ ] Existing pages (Database, Payments, Collection, etc.) still work after `?v=48` hard refresh

---

## Revision 27 — Neutral Total Income color, spacing tweaks

**Status:** implemented, cache-bust `?v=47`.

### Goal
Remove the auto green/red color on the Total Income row, move the computation block a bit lower, and add vertical space between the header buttons and the "Collections for ..." line.

### Changes

| File | Change |
|---|---|
| `collection.js` | `renderSum()` no longer emits the `neg` class on the Total Income cell (always neutral text). |
| `style.css` | Removed `#sumTable tr.sum-income td` green background and `.sum-amt` green/red color rules; replaced with a plain top border. Bumped `.sum-block` margin-top `16px` → `28px`. Increased `.sum-period` top margin `2px` → `14px` for space between buttons and the "Collections for ..." line. |
| `index.html` | Bumped assets to `?v=47`. |

---

## Revision 26 — Narrower width & taller rows for Overall Computation table

**Status:** implemented, cache-bust `?v=46`.

### Goal
Make the `#sumTable` narrower (220px) with taller, more spacious rows (7px vertical padding) for a cleaner, more readable computation summary that also prints well on a Bluetooth thermal terminal.

### Changes

| File | Change |
|---|---|
| `style.css` | `.wrap-sum` and `.sum-block` max-width 280px → 220px. `#sumTable td` padding `2px 4px` → `7px 6px`. `#sumDue` max-width 110px → 95px. `tr.sum-exp-hdr td` and `tr.sum-total td` padding-top `4px` → `7px`. `tr.sum-exp-item td.sum-exp-name` padding-left `8px` → `10px`. Removed duplicate `#sumDue` rule. Updated `@media(max-width:1120px)` override to 220px. |
| `index.html` | Bumped assets to `?v=46`. |

---

## Revision 25 — Move Due Date selector to header (outside table)

**Status:** implemented, cache-bust `?v=45`.

### Goal
Remove the Due Date row from inside `#sumTable` and place a static Due Date selector in the Overall Computation header area, so the table only shows pure computation rows.

### New layout
```
Overall Computation          [Edit Collection] [+ Add Expense]
Due Date : [ January ▾ ]
Collection for January - Akinse - 2026
+------------------------------------------+
| Total Collection        | ₱58,000.00    |
| Advances                |  ₱0.00        |
| EXPENSES                                |
|  · Shervin               |  ₱8,300.00   |
|  · Jonald                |  ₱7,200.00   |
| Total Expenses           | ₱29,200.00   |
| Total Income             | ₱28,800.00   |
+------------------------------------------+
```

### Files changed

| File | Change |
|---|---|
| `index.html` | Added static `<select id="sumDue">` inside `.sum-hdr-text` (below the title, above the period line). Bumped assets to `?v=45`. |
| `collection.js` | `renderSum()` no longer renders the Due Date `<tr>` in `#sumBody`. Instead it populates `$('#sumDue').innerHTML` with the month options. The global `change` listener for `#sumDue` (line 632) still works as before. |
| `style.css` | Added `.sum-due-row`, `.sum-due-label` styles for the new header-area selector. Removed obsolete `#sumTable #sumDue` in-table rules. |

---

## Revision 24 — Fix missing renderSum() definition

**Status:** implemented, cache-bust `?v=44`.

### Goal
The `renderSum()` function was lost/truncated during a prior edit to `collection.js`. It is called 15+ times (from `loadCol()`, filter changes, salary/expense editors, `pay-changed` listener, and `openSumEdit`/`openExpModal`) but its definition was missing entirely, causing `Could not load POS1 collection data (renderSum is not defined)` on the Collection tab.

### Root cause
- During Revision 23 the `renderSum()` body was never actually written to the file; only `openExpModal()` and `openSumEdit()` were present at the end of `collection.js`.

### Files changed

| File | Change |
|---|---|
| `collection.js` | Appended the full `renderSum()` definition at the end of the file. It reads `salGetEmployees()`, computes Advances + Remaining Salary + additional expenses via `expGetList()`, applies any `sumGetOverride()` for Total Collection, renders `#sumBody` (Due Date select, Total Collection, Advances, per-employee + per-expense rows, Total Expenses, Total Income) and updates `#sumPeriod` (`Collection for [Month] - [Schedule] - [Year]`). |
| `index.html` | Bumped all assets from `?v=43` to `?v=44`. |

### Behavior notes
- The Due Date `<select id="sumDue">` is rendered inside `#sumBody`; changing it triggers the existing global `change` listener (lines ~632–637) which re-runs `renderSum()`.
- Employee rows (`.sum-emp`) open the salary editor; additional expense rows (`.sum-addl`) open the expense editor via the existing global click listeners.
- No new DOM elements or CSS rules were required — all `.sum-*` styles already exist from Revision 23.

---

## Revision 22 — Fix renderExp nesting & compact equal-width Expenses table

**Status:** implemented, cache-bust `?v=37`.

### Goal
Fix `renderExp is not defined` (functions were accidentally nested inside the `pay-changed` listener), make `+ Add Expense` modal work with fields **Expense** / **Amount**, and shrink the Additional Expenses table to a super-compact equal-width 2-column layout (`50% | 50%`, max-width 360px).

### Files changed

| File | Change |
|---|---|
| `collection.js` | Closed `pay-changed` listener properly; moved `renderExp()` / `openExpModal()` to top level; simplified modal labels to Expense / Amount. |
| `index.html` | Equal `50%/50%` colgroup on `#expTable`; bumped assets to `?v=37`. |
| `style.css` | Super-compact `#expTable` padding/fonts; `.wrap-exp` + `.col-bottom .col-right` constrained to 360px. |

---

## Revision 21 — Overall Computation & Additional Expenses tables

**Status:** implemented, cache-bust `?v=36`.

### Goal
Add two computation panels under Collections / Salary:
1. **Overall Computation** — Due Date month selector, Total Collection (looked up from Collections, editable override), Advances (Salary sum), Expenses from Salary Remaining, Additional Expenses sum, Total Expenses, and Total Income (`Collection − Advances − Salary Remaining − Additional Expenses`).
2. **Additional Expenses** — editable expense list scoped by schedule + year + due month, with `+ Add Expense` modal (`#cexp`).

### Files changed

| File | Change |
|---|---|
| `index.html` | Added `.col-bottom` panels (`#sumTable`, `#expTable`), dialogs `#cexp` / `#csumedit`, bumped assets to `?v=36`. |
| `collection.js` | Added expense/override localStorage helpers, `renderExp()`, `openExpModal()`, `renderSum()`, `openSumEdit()`, due-month change wiring, and refresh hooks from salary/collection edits. |
| `style.css` | Added compact styles for `#sumTable`, `#expTable`, `.sum-val`, `.col-bottom`, and dialog widths for `#cexp` / `#csumedit`. |

### Decisions and behavior notes

- Expenses and collection overrides are stored in `localStorage` keyed by `schedule|year|dueMonth`.
- Changing Due Date reloads both Additional Expenses and Overall Computation for that month.
- Total Collection Edit opens with an empty input (placeholder shows looked-up amount); blank + Save restores the looked-up value.

---

## Revision 20 — Single-row top filters & right-aligned action buttons

**Status:** implemented, cache-bust `?v=35`.

### Goal
Format the Collection page filters strictly into a single horizontal row (`Collection Schedule : [Schedule] | Year : [Year]`) and push the action buttons (`Reset days` and `Refresh`) to the right-most side of the same row:
- **Clean Flex Bar (`#cFilters.col-top`):** Removed legacy `#cFilters` column/grid overrides from `style.css`. Enabled `#cFilters.col-top` as a single horizontal flex line with inline labels.
- **Labels Formatted:** Updated markup in `collection.js` to render `<div class="fblk"><span class="fl">Collection Schedule :</span>...</div>` and `<div class="fblk"><span class="fl">Year :</span>...</div>`.
- **Right-Aligned Buttons:** Applied `margin-left: auto` to `#cFilters.col-top .fbtns` to keep `Reset days` and `Refresh` flush right.

### Files changed

| File | Change |
|---|---|
| `style.css` | Removed conflicting `#cFilters` vertical/grid overrides from responsive media queries and column styles. Styled `#cFilters.col-top` with inline flex items and `margin-left: auto` on `.fbtns`. |
| `collection.js` | Updated `renderColFilters()` to output `.fblk` items with colon labels (`Collection Schedule :` and `Year :`). |
| `index.html` | Bumped cache-bust version on all 10 CSS/JS assets from `?v=34` to `?v=35`. |

---

## Revision 9 — Compact Add Payment chooser

**Status:** implemented, cache-bust `?v=24`.

### Goal
Redesign the GCASH / POS2 payment method chooser modal (`#paychoose`) into a compact, modern card list matching the new Add Overdue card language. Remove the `<small>` descriptions, shrink the modal to 440px, replace the filled blue/green buttons with clean white row tiles featuring a tinted 34px icon chip (smartphone for GCASH, banknote for POS2) and a chevron, and drop the subtitle and footer Cancel in favor of a clean header with title and `×`.

### Files changed

| File | Change |
|---|---|
| `payments.js` | `payChoose()` rewritten: dialog innerHTML renders a header with title and `×` close button (`data-x`), followed by `.dbody.pay-choose` containing two `.popt` buttons (`data-k="GCASH"` and `data-k="POS2"`) with `.pico` icon chips, labels, and chevrons. Calls `lucide.createIcons()` after render. |
| `style.css` | Replaced the old `#paychoose` / `.choose` / `.opt` rules with new rules: `#paychoose{width:min(440px,calc(100% - 32px))}`, `#paychoose .dbody.pay-choose` (flex column, 12px gap, 20px padding), `.popt` (flex row, border, 14px radius, hover tint), and `.pico` (`.g` blue tint, `.c` green tint, 34px round-rect icon chip). |
| `index.html` | All nine asset references bumped from `?v=23` to `?v=24`. |

### Decisions and behavior notes

- **Compact rows.** Two stacked full-width row tiles instead of two side-by-side large colored cards. Descriptions removed.
- **Icon chips.** 34px soft-tinted chips (`rgba(37,99,235,.12)` for GCASH with `smartphone`, `rgba(22,163,74,.12)` for POS2 with `banknote`) mirroring the Add Overdue `.hic` style.
- **Chrome reduction.** Subtitle and footer Cancel removed; header keeps title and a round `×` close button.
- **Flow preserved.** Clicking either tile closes `#paychoose` and invokes `openAdd()` with `pos2: true/false` and any passed `opts` (such as monthly dashboard context).

### Known risks

- First-time users lose the descriptive subtitle ("Online payment · with a Reference Number"); the icon chips and labels are now self-explanatory.

---

## Shared UI pieces introduced

These are safe to reuse in future revisions unless noted otherwise.

- `.split`, `.split-rail`, `.split-main` — two-column filter rail + table layout. Rail is 244px wide on desktop, sticky below the topbar, and stacks above the table below 1023px.
- `.fblk`, `.fbtns` — labeled filter block and compact Clear/Refresh row used inside rails.
- `.ghost.sm`, `.solid.sm` — compact button sizing.
- `.pill` — unified 36px pill geometry for header action buttons and rail Clear/Refresh (`class="solid pill"`, `class="addpay pill"`, `class="ghost pill"`). Colors stay on the base class.
- `.b.blue`, `.b.red`, `.b.sm` — badge color/size variants used by the Payments table.
- Vertical `.seg` lists (`#oStages`, `#pTabs`) — stage/source pickers inside the rail.
- `fmtUpd(date)` in `database.js` — short date/time formatter used by the header sync label.
- `pageSync()` in `sync.js` — page-aware sync label for the topbar chip.
- `#sideBtn` / `.side-toggle` — sidebar collapse arrow. Desktop toggles `.shell.collapsed`; mobile closes the drawer. `toggleSidebar()` in `app.js` is the single owner of both buttons.
- `.md-filters` / `.md-row1` / `.md-row2` / `.md-stats` / `.mbadge` — Monthly Dashboard filter card grid and count pills.
- `#mdView td .mcell` — inset status chip; `mdMode()` + `p-gcash` / `p-cash` / `p-mixed` add the Paid hover colors.
- `#oadd` layout — `.addbody` / `.addmain` / `.addside` / `.picked` / `.extp` / `.xbtn` / `.hic` / `.mbody` / `.nopay` / `#oaPay .lastp`. Scoped to the Add Overdue dialog; the shared `.msearch` / `.ares` / `.strip` / `.pt` rules were not touched.

---

## Regression checklist

Run through this after any future UI change.

### Static checks

- [ ] `node --check` passes on `database.js`, `payments.js`, `overdue.js`, `monthly.js`, `sync.js`, `app.js`.
- [ ] CSS braces balance.
- [ ] `index.html` div / section / aside tags balance.
- [ ] No remaining references to removed IDs (`#pView`, `#pStats`, `odSync`, `od-layout`, `od-rail`, `od-main`, `data-go="dash"`, `#mFilters .frow`).
- [ ] `#mFilters` only wraps `#mdq`, `#mFilterRows` and `#mStats`; `mdFilters()` never overwrites `#mFilterRows`'s siblings.
- [ ] All assets in `index.html` use the same `?v=` value.
- [ ] `.pill` is declared after `.addpay.sm` / `.solid.sm` / `.ghost`; no `ghost sm` / `solid sm` remains on `#mAdd`, `#mPay`, `#pAdd`, `#oSelect`, `#oAdd`, `#mClear`, `#mRefresh`, `#pClear`, `#pRefresh`, `#oClear`, `#oRefresh`.

### Database page

- [ ] Search, filters, Clear/Refresh, pagination and table still work.
- [ ] Header chip reads plain `Synced` when idle.

### Overdue page

- [ ] Left rail shows search, stage buttons, Due Date / Status / Account state / Month / Year filters, and Clear/Refresh.
- [ ] Year defaults to the current year on first load, with fallback to the newest year if needed.
- [ ] Stage counts, Records / Unpaid / For Claim update together with search and filters.
- [ ] Modem Status filter is absent; Modem column and detail dialog still show modem info.
- [ ] Header: Select and + Add Overdue are the same 36px pill (previously 32px rects); bulk bar and dialogs unchanged.
- [ ] Rail Clear/Refresh are 36px pills, still two equal full-width halves.
- [ ] Header chip reads `Overdue synced: …` after a successful load.
- [ ] Clear filters resets to the default year.

### Payments page

- [ ] No in-page Payments / Monthly Dashboard selector.
- [ ] Top row: search, Add Payment, then rows-per-page and pager flush right; wraps cleanly on narrow screens.
- [ ] Rail card top and table top line up (no gap above the table).
- [ ] Left rail shows source tabs and Month / Year / Mode of Payment / Remarks filters, plus Clear/Refresh.
- [ ] Year defaults to the current year on first open, with fallback to the newest year if the current one is empty; Clear filters and source-tab switches return to it.
- [ ] No Payments / Total Amount / Last Update stat boxes.
- [ ] Table is on the right.
- [ ] Badges: `GCASH` / `Bank Transfer` blue, `CASH` green, other Mode of Payment gray; `Source` GCASH blue and POS1 / POS2 green; `Remarks` Delayed red and Advanced green; empty stays blank.
- [ ] Source tabs: selected GCASH blue, selected POS1 / POS2 green, selected All dark.
- [ ] Header chip reads `Payments synced: …` after a successful load.
- [ ] Row click opens View/Edit as before; Add Payment opens the chooser; background sync updates rows.
- [ ] Add Payment is a 36px pill inline with search and pager; rail Clear/Refresh are 36px pills.

### Monthly Dashboard page

- [ ] Accessed from the sidebar only.
- [ ] Filter card: row 1 = search + Year + Month + Status + Clear filters + Refresh (buttons flush right); row 2 = Due Date; row 3 = five compact pills (Paid, Unpaid, Unpaid Ext, DC, New).
- [ ] No `Members`, `Counts for` or `No Record` boxes; no Last Update stat box.
- [ ] Search keeps focus while typing (the input is never re-rendered).
- [ ] Status cells are inset rounded chips with white gutters; the month header is gray.
- [ ] Hovering a Paid cell turns blue (GCASH only), green (POS1/POS2 only) or split blue/green (both); Unpaid / Unpaid Ext / DC / No Record / New / blank cells do not change.
- [ ] Year defaults to the current year; Month/Status/Due filters, Clear and Refresh still work; table scrolls inside `#mdView .wrap` and the pager is unchanged.
- [ ] Header chip reads `Monthly synced: …` after a successful load.
- [ ] Add Disconnected / Add Payment still appear in the page header.

### Add Overdue dialog

- [ ] Modal is 1120px on a wide screen; below 1024px the context column stacks under the form.
- [ ] Header shows the title, the subtitle and a `×` close button; there is no footer Close.
- [ ] Left column: two cards — `Member` (icon chip + hairline header) and `Overdue details`; no separate Member details card.
- [ ] Card headers show a gray icon chip, an uppercase label and a hairline underline — no gray fill, no red left accent.
- [ ] Search → pick shows the selected row (name, status badge, `Change`) and hides the search; `Change` restores it; the account number is not repeated in the row.
- [ ] Member card lists only Account Number, PPPoE Name and Due Date.
- [ ] Right column shows the duplicate warning and the payment history only.
- [ ] Payment history: `Most recent payment` is a green-tinted panel with one headerless row; the remaining rows (≤5) are a plain 6-column table (Date, Amount, Month Year, Reference No., Source, Remarks); no month strip, no legend, no repeated header.
- [ ] Every payment row is exactly one line — the `Source` badge never breaks (select Extended so the dialog scrolls, then re-check); if the table is too wide it scrolls inside `#oaPay` instead of wrapping.
- [ ] `No payment found for <b>Month Year</b>` shows as an amber centered banner above the columns when the selected month has no payment, and hides as soon as it does.
- [ ] Status is a segmented control; Extended reveals the Extension Date + Remarks sub-panel, Disconnect hides it.
- [ ] Inline errors appear under the member picker, Year, Extension Date and Remarks; the footer keeps one summary line.
- [ ] Duplicate month shows the warning card and disables `Save and add another` + `Save`; changing the month re-enables them.
- [ ] `Save and add another` resets to the search (status back to Disconnect, Remarks/Date cleared) and keeps the success line.
- [ ] Footer buttons are 36px pills; `×` and backdrop click close the dialog; `#mdadd` and `#padd` are unchanged.

### Navigation and header

- [ ] Switching between Database, Overdue, Payments and Monthly Dashboard updates the breadcrumb and header chip correctly.
- [ ] Sidebar: arrow at the top collapses (left chevron) and expands (right chevron); the state persists across reloads; no disabled Dashboard item.
- [ ] Busy and attention sync states still override the idle label.
- [ ] Mobile/tablet: no header hamburger at ≥768px; below that the hamburger opens the drawer and becomes a back arrow, the sidebar arrow closes it, rails stack, `.pay-top` wraps, and the Monthly filter card stacks to one column.

---

## Debugging guide

If something looks wrong after a change:

1. **Check the cache-bust version.** If the browser is serving old CSS/JS, bump `?v=` in `index.html` for every changed asset.
2. **Check the rail classes.** The shared layout classes are `.split`, `.split-rail`, `.split-main`. The old `.od-*` names no longer exist.
3. **Check the header label.** `pageSync()` in `sync.js` depends on `shown('od')`, `shown('pay')` and `shown('mdView')`. If a section is hidden via a different mechanism, the label will be wrong.
4. **Check removed IDs.** `#pView`, `#pStats`, `#oStats` and `#mStats` have specific histories. `#oStats` and `#mStats` still exist; `#pView` and `#pStats` do not.
5. **Check filter state keys.** Overdue uses `Due`, `Status`, `Ext`, `Month`, `Year`. Payments uses `Month`, `Year`, `Mode of Payment`, `Remarks`. The `(none)` Remarks sentinel is intentional. Both pages default `Year` to the current year, each with its own `yearInit` fallback.
6. **Check view switching.** Payments and Monthly Dashboard are toggled in `app.js` `go()`. The old `monthly.js` `#pView` handler is gone.
7. **Check badges.** Payments table badges are `.b.sm` plus `.blue`, `.red` or `.src`; the green base `.b` is used for `CASH`, `POS1` / `POS2` and `Advanced`. Source-tab colors are `#pTabs button.on.src-gcash` (blue) and `.src-cash` (green). Modal badges keep the full-size `.b`.
8. **Check the top row.** The pager lives in `.pay-top` and is pushed right with `margin-left:auto`; it is not inside `.split-main` any more.
9. **Check encoding.** `index.html` and `style.css` are UTF-8. Avoid bulk PowerShell rewrites; use the edit tool. A previous rewrite mangled `…` into `â€¦`.
10. **Check the sidebar arrow.** `#sideBtn` and `#menuBtn` both call `toggleSidebar()` in `app.js`. If only one of them reacts, the handler binding was changed. `setCollapsed()` writes ARIA to both; the icon shown is decided by `.shell.collapsed` (sidebar) and `.shell.open` (header).
11. **Check the Monthly filter card.** `#mdFilters` no longer receives `.frow` markup — `mdFilters()` writes into `#mFilterRows`, which is `display:contents` inside the `.md-filters` grid. If the rows stack instead of forming two columns, `display:contents` is being overridden. Status fills live on `#mdView td .mcell`, not on the `td`; `td[class^="c-"]` is forced transparent on purpose.
12. **Check the Add Overdue modal.** Layout classes are `.addbody` / `.addmain` / `.addside`, all inside `#oadd`. Status is `#mStatus .seg` with `data-s` buttons (`statusVal()` reads the `.on` one). `.msearch` and `payHTML()` are shared with the other dialogs — any change must be scoped to `#oadd`.
13. **Check the Add Overdue payment card.** `payCard()` (own function, not `payHTML`) renders `#oaPay`: a headerless `.lastp` panel for the newest row plus a plain `.pt` table for the rest. `#oaPay .pt{table-layout:fixed}` relies on the `<colgroup>` widths, so if a column is added the widths must be rebalanced there. `#mNoPay` is only toggled by `check()`, so a missing banner usually means `rows` is still `null`.

---

## Version log

| Version | Scope | Key changes |
|---|---|---|
| `?v=15` | Pre-revision baseline | Initial design system: tokens, light sidebar/topbar, soft cards, badge palette, redesigned modals. |
| `?v=16` | Overdue Accounts | Left filter rail, derived Account state filter, Modem Status filter removed, compact stat boxes, Last Update moved toward header, shared `fmtUpd` helper. |
| `?v=17` | Payments | In-page view selector removed, search + Add Payment row, shared split layout for Payments, filter rail, stat boxes removed, page-aware header sync label (`pageSync`), Monthly Dashboard Last Update removed. |
| `?v=18` | Payments polish | Pager moved onto the search / Add Payment row (far right), `#pMeta` gap removed so rail and table align, Year filter defaults to the current year with fallback, `Mode of Payment` / `Source` / `Remarks` table badges, source tab colors (GCASH blue, POS1/POS2 green). |
| `?v=19` | Sidebar + Monthly Dashboard | Disabled Dashboard nav item replaced by a sidebar collapse arrow (`#sideBtn`), header hamburger hidden ≥768px and turned into a back arrow on mobile, Monthly header rebuilt as one filter card (search row, Due/Clear/Refresh row, five compact count pills), status cells became inset rounded chips with Paid hover colors by channel (GCASH blue, POS1/POS2 green, both split), gray month header, dead `.st b.c-*` rule removed. |
| `?v=20` | Unified pill buttons | `.pill` (36px, 99px radius) applied to `#mAdd`, `#mPay`, `#pAdd`, `#oSelect`, `#oAdd` and the Monthly/Payments/Overdue Clear-Refresh buttons; `.sm` dropped from the header buttons; Monthly Clear/Refresh moved to the right end of filter row 1 (`.md-row1 .grow`); colors and positions unchanged. |
| `?v=21` | Add Overdue modal | Two-column 1120px dialog (form + context), member picker with a selected row and `Change`, segmented Status with an Extended sub-panel, inline validation, duplicate warning card that disables saving, payment history kept in full in the right column, header `×`, pill footer buttons. |
| `?v=22` | Add Overdue member + payment card | Single `Member` card (search + picked row + 3 details rows) replacing the separate Member details card; `No payment found` amber banner above the columns; payment history as a green-tinted latest-payment panel plus up to 5 plain rows; `.grp` headers inside `#oadd` use an icon chip and hairline underline instead of the red accent. |
| `?v=23` | Add Overdue rows | Payment rows forced to a single line (`white-space:nowrap`, `table-layout:auto`, `min-width:100%`, `vertical-align:middle`, badge nowrap guard) so the `Source` badge no longer wraps when the dialog scrollbar appears on Extended. |
| `?v=24` | Compact payment chooser | Redesigned `#paychoose` modal into a 440px dialog with two compact row tiles (`.popt`), soft-tinted icon chips (`.pico`), chevrons, and no descriptions/subtitle/footer. |
| `?v=25` | Add GCASH/POS2 Payment modal | Redesigned `#padd` into an 1120px two-column modal matching Add Overdue v2: Member card (search + picked state + 5 details rows), Payment history card using `payCard()`, Payment-found banner (`#pNoPay`), and structured Payment details form. |
| `?v=26` | Skeleton shimmer loading | Replaced basic spinner and text across Database, Payments, Monthly, and Overdue with modern wireframe skeleton tables, shimmer animations, and stat cards. |
| `?v=27` | Member Payments modal | Redesigned `#mdmodal` into a compact two-column modal: year selector moved to subtitle row, circular green floating action button (FAB) for Add Payment, and modern stacked cards for Overdue and Disconnected months. |
| `?v=28` | Add Disconnected modal | Redesigned `#mdadd` into a compact 560px modal: combined Member card (search + picked state + details), inline Year select, 4-column month chips grid, and pill buttons. |
| `?v=29` | Add Disconnected payment guard | Month chips in `#mdadd` are now automatically disabled when `MD.paid` indicates that the member has a recorded payment for that month and selected year. |
| `?v=30` | Overdue Information modal | Redesigned `#odetail` with a unified Info & Status card (`info` icon chip), modern `payCard(rows)` payment history, `router` icon chip for modem info, smooth sliding tab button transitions, and color-coded stage status pills (`Overdue`, `Disabled`, `Disconnected`, `Paid`). |
| `?v=31` | Collection page | New Collection tab under Financial Management for POS1 monthly collections by schedule (Akinse 16th, Akinse GP 20th, Atrenta 1st, Atrenta GP 5th), editable postponed days with `localStorage` persistence, Year & Schedule dropdowns, and `#cedit` dialog. |
| `?v=32` | Compact Collection table & details | Compact table width (`max-width: 620px`), smaller row heights and day pills, row click to view payments detail modal (`#cdetail`), separated day edit click propagation. |
| `?v=33` | Salary table & cross-month date edit | Added dynamic `Collections for [Schedule]` title, Salary table with add/edit employee modal (`#cemp`), cross-month date editor in `#cedit` with auto-cleared input, and uniform 36px rounded pill buttons across all dialogs. |
| `?v=34` | Collection top pane & Salary table fix | Moved filters to a single top horizontal row, placed Collections on left with Salary table on right, expanded Employee column, and fixed `renderSal is not defined` with working `#cemp` modal. |
| `?v=35` | Single-row top filters & right-aligned buttons | Formatted Collection Schedule and Year inline (`Collection Schedule : [Schedule] \| Year : [Year]`) with Reset days and Refresh aligned flush to the right-most side. |




