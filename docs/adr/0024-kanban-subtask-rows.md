# 24. Kanban subtask rows

## Status

Accepted (2026-12-04). Records the requesting developer's R2–R6 decisions and accepted defaults. The revision applies binding decisions D1–D4 in `docs/plans/kanban-plan-review.md`. Implementation validation is pending.

Supersedes the Kanban parts of [ADR 22](0022-kanban.md) and [ADR 23](0023-unified-diagram-language.md) listed below. [Specification section 5.15](../spec/kanban.md#515-kanban) defines the behavior. The other views keep their existing rules.

## Context

Content-sized cards make status rows hard to scan. The separate family rows and detail lists hide the status-column structure of subtasks. Shared expansion also prevents Kanban from keeping only one parent open.

The requesting developer chose equal-height cards, subtask cards in a band directly below their parent row, and a parent toggle marked "+N" or "−". The developer also chose direct smooth dependency curves above the cards, dimming of all off-route card content, and persistent parent-to-subtask lines while a band is open. The visible family summary repeats information already shown by the cards.

These decisions conflict with the content-sized cards, shared chevron expansion, family rows and visible family summaries of ADR 23. They also replace the orthogonal paths behind cards and the limited border-and-icon dimming of the earlier Kanban contract. Curves require an exception to the design system's 90°/45° connector rule.

## Decision

- Keep the four derived columns, stage swimlanes, displayed top-level card counts and shared task order. Form card rows from the same position in each column. A subtask card never contributes to column counts. Canceled top-level tasks stay hidden. Show a canceled subtask in Done with its canceled icon and struck title, without changing its stored status or `boardColumn()`.
- Fit every screen card to fixed content slots. All cards on a device have the same height, without extra height. Use a `1.5rem` control row for fine pointers and `2.75rem` for coarse pointers. Cards are `calc(7.75rem + 2px)` and `calc(9rem + 2px)` high: 126 px and 146 px at default text size. Keep the `7.5rem` minimum status column. Scale screen slots with root text size. Paper cards use 75 px, with the 12 px status icon inline with the title and no control row. Paper dimensions use px only. These metrics replace ADR 23's content-sized cards and ADR 22's earlier dimensions.
- Remove family rows and family detail lists. Put the plus/count or minus toggle at the parent card's top-right corner. Reserve the same width in both states. Name it "Show subtasks of {task} ({count})" or "Hide subtasks of {task}". Set `aria-expanded` and `aria-controls`. Keep its hidden controlled container after the parent card row. Animate the icon change. Kanban uses this control instead of the shared expansion chevron.
- Use one local open parent id in Kanban. Do not use or persist `ViewerState.expanded`. Opening another parent replaces the band. Clear the id on plan activation, parent deletion, loss of all subtasks or loss of a displayed parent card. Reload and remount start closed. The Work plan, Gantt and Route map retain shared expansion.
- Insert a full-width muted neutral band directly below the parent's card row. Subtask cards use their own status columns and stack in row order within the band. Animate the band and all displaced rows through `motionDuration(GEOMETRY_MOTION_MS)`. Reduced motion applies the new positions immediately. Use the shared missing-target focus rule.
- Keep the family summary only in the parent's accessible description on screen and paper. Keep the shared family-count derivation. Route map retains its visible summary.
- Draw Kanban dependency lines as smooth S-curves aligned between status-icon centers. Stop at the icon radius plus a 1–2 px gap to keep glyphs readable. Paint above cards with local-ground casing and no arrowheads. Put the overlay in strip content coordinates, below raised focus-visible cards and both sticky axes. Scrolling changes clipping and visibility without resampling card geometry. Keep route-only visibility, edge projection and dotted cycle warnings. This is the Kanban exception to the 90°/45° bend rule. Declare `connectorSchema: 'kanban-v3'`; do not interpolate these paths as `kanban-v2`.
- Mix the border, icon, title, owners, dates, ready light and toggle of each off-route card with its local ground. Use the shared 30% source-color mix once, without element opacity. Keep focus outlines at full strength. During route focus, off-route cards are exempt from the normal text and graphic contrast minimums. Full-strength cards retain those minimums. Disable mixing in forced colors. Keep readable system colors, band borders and curve/toggle strokes.
- Draw neutral family curves from the parent bottom edge to each child top edge at their station x coordinates. Never cross the parent text. Keep them visible even without a dependency route. Use 1 px strokes on screen and 0.75 px on paper. They never dim and never create graph edges. Draw dependency lines above family lines. Use local-ground casing, including the muted band surface.
- Navigate Up/Down/Home/End through visible cards in each column, including band cards. Left/Right stay in the same visual row. Tab follows visual row order and visits each card's station, parent toggle and main action. A closed parent retains the hidden-child route proxy and union. An open parent and its subtask cards each have their own route.
- Print detail remains independent of screen expansion. With detail on, print every displayed parent's band immediately after its card row. If parents share a row, order bands by parent column from left to right. Start each printed band with the visible caption "Subtasks of {task}". Repeat it on continuation sheets. With detail off, print no subtask cards or family lines.
- Publish whole card rows and whole band rows as legal print items. A card never splits. Allow a page break between a parent row and its band, or between band rows. Draw a family line only when both endpoint cards are on the same fragment. Omit cross-sheet lines without stubs or duplicate parents. Keep band fill, the visible parent caption and accessible parent context on continuation sheets. This avoids keep groups that can exceed a sheet.

The plan schema, stored statuses, command seam, read-only actions, shared scroll regions, view registry, task identity marks, print pipeline and localization boundaries stay unchanged. `kanban-v3` identifies connector geometry, not the project file schema. No `schemaVersion` change is required.

## Consequences

- Equal card height makes rows stable. Fixed slots require title clamping and metadata truncation. Full values remain in hints, accessible text and Task details. Default and 200% text size need visual checks against the shared minimum Timeline region. A separate control row keeps two coarse-pointer targets clear of the title at minimum width. Slot-sized cards avoid unused height. The specification gives target metrics; it does not claim completed visual validation.
- One open band limits screen detail. Printing can show all bands. Screen and paper therefore use separate visibility inputs and the same card and column rules.
- Local expansion means a view switch can hide a subtask that was visible in another view. The shared focus resolver then uses its visible parent. Tests must not assume expansion transfers to Kanban.
- Above-card curves can cross labels. Casing, line weights, stacking, clipping and focus outlines need checks in narrow, dark and forced-color views. Family lines must remain distinct from dependency routes.
- A printed band can start on a sheet without its parent. The band keeps a visible parent caption and accessible parent context. Family lines appear only where both endpoints share a sheet.
- Tests for variable heights, shared Kanban expansion, unchanged same-swimlane positions, family lists, visible summaries, orthogonal routing and five paper item kinds must be rewritten. The required fixtures in section 5.15 define the new acceptance cases.
