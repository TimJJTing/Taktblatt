---
name: taktblatt-ui-validation
description: Validate Taktblatt UI changes in the workspace, paginated Preview dialog, print output, and installed PWA, including offline use. Use after UI changes or for a requested UI regression check in this repository.
---

# Taktblatt UI validation

Validate the changed behavior across the app's rendering modes. Keep the scope tied to the change. This skill supplements the checks required by `AGENTS.md`.

All repository paths below are relative to the repository root. Use the [specification index](../../../docs/spec.md) to find the affected topic documents. Read these documents for expected behavior. Use `e2e/helpers.ts` and the relevant E2E suites as the source for test setup and existing assertions.

## Prepare the browser and build

Use the repository's Playwright agent CLI. Follow `README.md`, section “Browser automation for coding agents”, for setup. Read `.agents/skills/playwright-cli/SKILL.md` and substitute `pnpm browser` for `playwright-cli`. Use element references from a fresh snapshot for interactive checks. Save temporary screenshots and PDFs in `.playwright-cli/`.

Use an isolated test profile and example or disposable plan data. Do not clear a user's browser storage to prepare a test.

The development server supports workspace exploration. For service-worker and offline checks, run `pnpm build`, then serve that build with `pnpm preview`. Use the URL reported by the server. The `preview` command does not open the app's Preview dialog.

Before final E2E validation, stop the preview server you started and ensure port 4173 is free. Local Playwright runs reuse a server on that port and skip the build. See `playwright.config.ts`; this applies to both `pnpm test:e2e` and `pnpm test`.

## Workspace and interaction

Reproduce the changed behavior with representative plan data. Check the affected layout in split view (1024 px or wider) and with tabs (below 1024 px). With tabs, check both tabs, the collapsed Timeline and the automatic collapse on scroll. For menu changes, also emulate a coarse pointer to check the bottom sheets. Include empty, long, or overflowing content when it exercises the change.

For changed controls, check accessible names, keyboard activation, focus placement, and focus return after dismissal. For position changes, check normal motion and reduced motion. Check affected translated labels and theme variants when their length or colors can alter the result.

For diagram changes, check Gantt, Route map and Kanban with the same plan. Expand a parent in the Work plan, Gantt or Route map. Confirm shared expansion only among those three places. Check Route map stations, status icons, visible family summaries and connected double-line child branches. Check Kanban stage swimlanes, aligned card rows, equal card heights and one open muted subtask band. Its state must be independent of shared expansion. Opening it must move later rows without changing column counts. Check canceled subtask cards in Done and accessible-only parent summaries. Check fine and coarse pointers, 200% text size at the default Timeline height, and a real touch tap on the toggle. Check normal, interrupted and reduced motion. In dark mode, check band contrast. In forced colors, check the band boundary, curves, toggle and focus outline.

Change views with the real view switch, by pointer and keyboard. Check focus transfer and return from Task details. Check each view pair with normal motion and reduced motion. Repeat with the diagram scrollers at nonzero offsets. Interrupt a switch with another choice. Check that cues continue from their current positions and that connectors fade. After motion ends, confirm that no flight copy or hidden real cue remains. Reduced motion must change views at once.

Use these rules when writing or running interaction checks:

- For hover-intent checks, move the real pointer. The timers are 300 ms cold rest, 120 ms warm switch and 250 ms leave grace. Wait for observable route state in browser checks. Check exact timer boundaries in controlled unit tests. Do not use the Playwright clock, because it also stops animation-frame tweens.
- Check hover on the full Gantt row, including the label cell and the empty timeline band. Sweeps across rows must keep the route and the dim until the pointer rests. In forced colors, check that the highlighted label cell uses `Highlight` and `HighlightText`.
- Check hover on Route map stations and names, and on Kanban status icons. Check keyboard route focus and touch route activation on the affected targets.
- For `:focus-visible` checks, use `keyboard.press('Tab')` to move focus. `locator.focus()` does not set `:focus-visible`.
- In calendar tests, select a date different from the initial date. Derive local-date expectations from the browser date.
- In history tests, start with empty history and check both Undo and Redo.
- Wait for focus and animation completion before asserting popover state.
- Read related animated geometry in one snapshot and retry the assertions together.
- In scroll tests, observe the full interaction, including temporary jumps.
- The page does not scroll. Scroll the pane or group region (`workspace-content`, `plan-pane`, `work-pane`), not the window.
- Read geometry after the animation of a resize or collapse ends, for example with `waitForAnimations`.

## App Preview dialog

Check this mode when the change affects sheets, print controls, diagrams, or shared plan data and styles.

Open the app's Preview dialog through its UI. Use `openPreview` in `e2e/helpers.ts` for automated tests. Wait for fonts and pagination to settle before recording sheet counts or geometry.

Check the changed content on the sheets, including labels, clipping, overlap, and page numbers. Check a page boundary when the change affects size or pagination. Compare the preview with the workspace for data and label consistency. Verify dialog dismissal and focus return when the change affects interaction.

Select Gantt, Route map and Kanban in **Diagrams to print**, separately and together. Confirm that the last selected diagram cannot be cleared. Close Preview, change the workspace view and reopen Preview. Confirm that the print selection stays unchanged. Toggle **Show subtasks in printed diagrams**. Check that it changes detail in every selected diagram. The printed Work plan must show all subtasks with either choice. Close Preview, expand or collapse a parent on screen and reopen Preview. Confirm that the sheets do not change. The print detail checkbox must also show when only Gantt is registered.

The workspace and sheets use separate components. Read `docs/adr/0008-print-blocks.md` when a change affects both. Do not infer that sheets are correct from a workspace screenshot. Use `e2e/print.e2e.ts` for existing pagination cases and assertions.

## Print output

Check this mode when the change affects sheets, print styles, diagrams, or pagination.

Check print media and generate a PDF when the available browser supports it. Inspect the rendered PDF pages, not only the preview DOM. Confirm that the sheets contain the expected content, fit the selected paper, and exclude workspace controls. Allow the clipping of oversized indivisible blocks specified in [specification section 7](../../../docs/spec/print.md#7-preview-and-print). When geometry or pagination changes, check both A4 and Letter. When printed colors change, also check output with background graphics off. Check page breaks, page count, and the affected colors or graphics against the Preview dialog.

For diagram changes, generate A4 and US Letter PDFs with all three diagrams and with print detail off and on. Confirm landscape Route map and Kanban sheets, portrait Gantt and shared plan sections, diagram order and one page-number total. Each later diagram and each orientation change must start a new sheet. Check repeated diagram headings and keys at page breaks. Confirm that subtask detail follows the print detail choice and that the Work plan stays complete. In Kanban, check 75 px cards, inline status icons, visible parent captions and gray subtask bands. Check that Kanban sheets have no family lines and repeat captions on continuation sheets. No visible family summary or dependency line may print.

Use the PDF options and print setup in `e2e/print.e2e.ts` as a reference. CSS print emulation checks styles; it does not by itself validate PDF pagination or a native print dialog. A generated PDF does not prove physical printer output. State which evidence was available.

## Installed PWA and offline use

Check this mode when the change affects persistence, state hydration, assets, routing, the manifest, or the service worker.

Use the fresh production build. The default CLI profile is isolated and headless; a normal browser tab or manifest check does not prove installed-app behavior. When an installed app window is available, launch it and check the affected layout and interactions. Confirm standalone display mode. If installation or an installed window cannot be exercised, report that mode as unvalidated and continue with the browser-based offline checks.

For offline checks:

1. Load the test plan online. Wait for `navigator.serviceWorker.ready` and confirm that `navigator.serviceWorker.controller` is non-null. Set the diagram view, print selection, print detail choice and shared expansion through the Work plan, Gantt or Route map. Open a Kanban band separately. Record the choices.
2. Set the browser context offline, then reload. Check the plan content and the affected controls. Confirm that `diagramView`, `printDiagrams`, `printSubtasks` and the plan's `expanded` state retain the recorded choices. Confirm that the Kanban band starts closed. Open it offline and check its cards, family curves and toggle. Confirm that shared expansion stays unchanged. Check Route map offline with its shared expansion control. Open Preview and confirm the saved diagram selection and print detail choice.
3. Make a relevant edit in the disposable plan. Reload offline and confirm that it persists when persistence is part of the expected behavior. Check the Preview dialog offline.
4. Restore the browser context to online in cleanup, including after failures.

Use `e2e/pwa.e2e.ts` for the readiness and offline sequence. Its manifest and offline-tab tests do not validate an installed window.

An old worker can serve an old build. Use a fresh test profile, or close all test tabs and installed test windows before reopening after an update. Do not force `skipWaiting` to make the check pass. See `docs/adr/0007-static-spa-offline.md` for the update lifecycle.

## Evidence and completion

Run the regression checks required by `AGENTS.md`. Interactive checks supplement those tests. Close the CLI session and stop servers started for this validation.

Report the result for workspace, Preview dialog, print output, installed PWA, and offline reload. For each mode, state whether it passed, failed, was skipped as unaffected, or was not validated. Link useful artifacts. For an affected mode that was unavailable, give the specific limitation and identify any narrower check that did run. Do not count that narrower check as a pass for the unavailable mode.
