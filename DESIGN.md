---
name: Taktblatt
description: One plan, drawn as a transit line diagram on white paper, the same on screen and on the printed sheet.
colors:
  paper-white: '#FFFFFF'
  timetable-ink: '#1A1D23'
  platform-gray: '#505663'
  timetable-gray: '#5A6070'
  caption-gray: '#767676'
  track-rule: '#C9CDD4'
  platform-rule: '#DDE0E5'
  faint-rule: '#F0F1F3'
  concourse-fill: '#EEF0F3'
  control-fill: '#F3F4F6'
  signal-red: '#C8352D'
  warning: '#A0690A'
  warning-night: '#E6A940'
  ready-green: '#2EB45C'
  ready-green-night: '#4BCB71'
  paper-ready-green: '#2E9D5B'
  night-ground: '#13161A'
  night-ink: '#E7E9EC'
  night-platform-gray: '#9BA3AF'
  night-rule: '#2B3037'
  night-control-fill: '#1D2126'
  night-signal-red: '#F07A70'
  harbour-line-blue: '#2456C9'
  signal-line-amber: '#A0690A'
  garden-line-green: '#1B835A'
  twilight-line-violet: '#6A4BC4'
  brick-line-red: '#C8352D'
  canal-line-teal: '#167A8A'
  blossom-line-pink: '#B4337E'
  slate-line-gray: '#5A6478'
  harbour-line-blue-night: '#6E97EC'
  signal-line-amber-night: '#E6A940'
  garden-line-green-night: '#4FC495'
  twilight-line-violet-night: '#A68CF0'
  brick-line-red-night: '#F07A70'
  canal-line-teal-night: '#4DBCCB'
  blossom-line-pink-night: '#EB7FBE'
  slate-line-gray-night: '#9BA5B8'
  frost-band-gray: '#EEF0F3'
  frost-band-blue: '#E5EDFA'
  frost-band-amber: '#FAF0DC'
  frost-band-green: '#E2F2EA'
typography:
  display:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '1.875rem'
    fontWeight: 600
    lineHeight: 1.2
  headline:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '1.125rem'
    fontWeight: 600
    lineHeight: 1.55
  title:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '0.875rem'
    fontWeight: 600
    lineHeight: 1.43
    letterSpacing: '0.025em'
  caption:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.33
    fontFeature: "'tnum'"
  paper-title:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '24px'
    fontWeight: 600
    lineHeight: 1.25
  paper-subhead:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '13px'
    fontWeight: 600
    lineHeight: 1.375
  paper-body:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '11px'
    fontWeight: 400
    lineHeight: 1.35
  paper-label:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '10px'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '0.05em'
  paper-caption:
    fontFamily: "'Source Sans 3 Variable', 'Source Sans 3', system-ui, sans-serif"
    fontSize: '9px'
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: '0.025em'
    fontFeature: "'tnum'"
rounded:
  badge: '4px'
  control: '6px'
  frame: '8px'
  line: '9999px'
spacing:
  hairline: '4px'
  tight: '8px'
  base: '16px'
  section: '24px'
  row: '28px'
  header: '48px'
components:
  button-primary:
    backgroundColor: '{colors.timetable-ink}'
    textColor: '{colors.paper-white}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    height: '36px'
    padding: '0 10px'
  button-outline:
    backgroundColor: '{colors.paper-white}'
    textColor: '{colors.timetable-ink}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    height: '36px'
    padding: '0 10px'
  button-outline-hover:
    backgroundColor: '{colors.control-fill}'
    textColor: '{colors.timetable-ink}'
  button-ghost:
    backgroundColor: 'transparent'
    textColor: '{colors.timetable-ink}'
    rounded: '{rounded.control}'
    size: '32px'
  button-ghost-hover:
    backgroundColor: '{colors.control-fill}'
  input:
    backgroundColor: 'transparent'
    textColor: '{colors.timetable-ink}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    height: '36px'
    padding: '4px 10px'
  stage-badge:
    backgroundColor: '{colors.garden-line-green}'
    textColor: '{colors.paper-white}'
    typography: '{typography.caption}'
    rounded: '{rounded.badge}'
    padding: '0 6px'
    height: '20px'
  owner-chip:
    backgroundColor: '{colors.control-fill}'
    textColor: 'rgb(26 29 35 / 0.8)'
    typography: '{typography.caption}'
    rounded: '{rounded.line}'
    height: '20px'
    padding: '0 8px'
  stage-card:
    backgroundColor: '{colors.paper-white}'
    textColor: '{colors.timetable-ink}'
    rounded: '{rounded.frame}'
    padding: '16px'
  today-tag:
    backgroundColor: '{colors.timetable-ink}'
    textColor: '{colors.paper-white}'
    typography: '{typography.paper-caption}'
    rounded: '{rounded.badge}'
    padding: '0 2px'
---

# Design System: Taktblatt

<!-- impeccable:design-map -->

Name: Taktblatt
Colors: primary: timetable-ink #1A1D23; secondary: harbour-line-blue #2456C9; tertiary: signal-red #C8352D; neutral: paper-white #FFFFFF; secondary: signal-line-amber #A0690A (+37 more in the sidecar)
Fonts: Source Sans 3 Variable (display, headline, title, body, label, caption, paper-title, paper-subhead, paper-body, paper-label, paper-caption)
Spacing: hairline 4px, tight 8px, base 16px, section 24px, row 28px, header 48px
Radius: badge 4px, control 6px, frame 8px, line 9999px
North Star: "The Linienplan"
Rules:

- The Lines Carry the Color Rule. Only plan content is colored: stage lines, bands and status signals.
- The Paper Is Always White Rule. Preview and print use light line values on Paper White in every screen theme.
- The Mix, Never Fade Rule. Dim a diagram mark by mixing its color with the ground, never by reducing element opacity. In Kanban, mix the whole off-route card: border, icon, title, owners, dates, ready light and toggle. Use the 30% source-color mix. Off-route cards are exempt from normal contrast minimums during route focus. Keep focus outlines and family lines at full strength. Preserve system colors in forced colors.
- The Connector Bend Rule. Use 90° and 45° bends. Kanban uses smooth curves above cards with local-ground casing. Dependency paths stop clear of status glyphs. Same-column paths bend through the inline-start gutter. Family paths join the parent bottom edge to subtask top edges at station x coordinates. They must not cross parent text. See ADR 24.
- The Tabular Figures Rule. Dates, counts, targets and stage numbers use tabular figures, so the columns align like a timetable.
- The One Family Rule. Do not add a second typeface.
- The Basic Layout Rule. Keep the split workspace and the bottom tabs.
- The Float Only What Floats Rule. A surface gets shadow or blur only if it is above the page: the header, the tab bar, popovers and dialogs.
- The No Squares Rule. Do not use square status signs or square subtask signs in any view.
- The Kanban Card Rule. Fit equal-height cards to the content slots on each device. At default text size, use about 126 px for fine pointers and 146 px for coarse pointers. Paper cards use 75 px and an inline status icon. Use a neutral muted subtask band, one open on screen. Its border uses Caption Gray (`--color-paper-muted`, `#767676`) in both themes, with at least 3:1 contrast against the band and page. Use `CanvasText` in forced colors. Keep the toggle width fixed in both states. Printed bands have visible parent captions. Check 200% text size at the default Timeline height. See section 5.15.
  Elevation:
- Control lift: shadow-xs
- Floating panel: shadow-md
- Dialog: shadow-xl
- Glass tab bar: 0 8px 24px -6px rgb(0 0 0 / 0.25), 0 2px 6px rgb(0 0 0 / 0.08)
  Don't:
- Don't put arrowheads on dependency connectors.
- Don't dim a mark with element opacity; mix its color with the ground.
- Don't use a stage line color for chrome such as buttons, links or menus.
- Don't add shadows or blur to panes, tables, cards, the chart frame or paper.
- Don't use square status signs, a `details` disclosure triangle or a text arrow for expansion.
- Don't use the native `title` attribute for hints.
- Don't let any element jump to a new position without a transition, except when reduced motion is on.
  Do:
- Do route every motion duration through `motionDuration(ms)`.
- Do keep each light line color at 4.5:1 or more against white and each night value at 6:1 or more against Night Ground.
- (+4 more)
  Full: .impeccable/design-full.md (read a section when you need its detail)
