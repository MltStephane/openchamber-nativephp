# NativePHP: design system

Direction: one quiet line above the phone. It answers "which app, what is it doing, what can I do", and opens only when there is something to read.

## Tokens (`panel/index.html`, `:root`)

Colours never get hard-coded: each `--native-*` token maps to an OpenChamber theme variable (`--oc-*`, set by `applyHostReady`). Every text of every harness state was measured on the light and dark themes: the lowest ratio is 5.13 (the "other project" badge, light). Any new text colour gets measured on both and stays at 4.5:1 or above.

- Type: `--native-text-sm` 12, `--native-text-md` 13 px. Commands and logs in `--native-mono`.
- Spacing: `--native-space-1..3` = 4, 8, 12 px. Radius 8.
- Bar: 44 px. Targets: `--native-target` 28 px with a mouse, 44 px under `@media (pointer: coarse)`.

## The bar

Name in bold, branch in grey, state in words with a coloured dot, then the buttons.

- What gives way in a narrow panel, in order: the branch, button texts (icons, except Start), the name. Never the state nor the buttons.
- State tones: grey (stopped), accent and elapsed time (a step), green (up to date), amber (rebuild needed, something missing), red (error).
- One filled button at most: the way forward. Start when stopped, Rebuild when needed, the way out of an error.
- Another project's app is on the phone: a badge says so and the filled button is "Show <app> here".

## The details

Closed by default. They open on their own on an error, or when an action needs an answer. OpenChamber caps the bar at half the panel, the rest scrolls.

- Every error says what happened, what to do, then the useful lines.
- Every missing item has a button or a command to copy. Nothing is downloaded without a click.
- Creating the Android project may change files tracked by git: the question says which, focus lands on "Cancel", Escape cancels.

## Patterns

- Focus survives redraws: focusable elements carry `data-fk`, `renderPanel()` restores it.
- Assistive technologies hear the state through a polite live region, without the running clock.
- Motion: only the dot of a step pulses, under `prefers-reduced-motion: no-preference`.
- Time on 24 hours in both languages: it has to fit in 320 px.
