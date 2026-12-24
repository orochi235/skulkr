# Scour Page Context Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Mike approved building it natively, 2026-12-24.

**Goal:** A right-click menu on the Scour page's map and panels that acts on one area or the whole selection.

**Architecture:** `areaMenu.ts` holds the rules (what was hit, which areas an action takes, each row's words) with no React.
`useAreaMenu.tsx` registers the actions, defines the menu as it opens, and opens it on weasel's menu host. Rows carry their areas as data attributes.

**Tech Stack:** React, `@weasel-js/routing`, `@weasel-js/ui/components/Menu`, vitest.

**Spec:** docs/superpowers/specs/2026-12-24-scour-context-menu-design.md

## Global Constraints

- Works on the pinned weasel 2.1.0 and the linked checkout: open through `useMenuHost().open`, not `useContextMenu`, whose return changed
  and which ignores an event the canvas has already prevented.
- A lint or one test file may run here; typecheck and several test files go to the fleet through `onto do`.
- Stage by file.

## Review Focus

- A row's padding, outside the area's name: the row's menu, not the browser's.
- A name in a row of several areas (a History fix run): the whole row's areas.
- A branch row or name that is a group, not an area: the group's areas.
- A text field, or a place naming no area: the browser's own menu.
- Ctrl-click on a Mac over a selected queue row: the selection stays.

### Task 1: The rules (`areaMenu.ts`)

**Files:** Create `dashboard/src/saturation/areaMenu.ts`; Test `dashboard/src/saturation/areaMenu.test.ts`.

**Produces:**
- `areasUnder(el: Element): { ids: string[]; pick: string | null } | null` reads the nearest `[data-areas]` (comma-separated, with `data-pick`), else the
  nearest `[data-area]`, else the `[data-area]`s in the nearest row.
- `menuTargetsOf(hit: readonly string[], selected: readonly string[]): { ids: readonly string[]; keeps: boolean }`.
- `areaActionsOf(ids, state: AreaMenuState): AreaActions`, each of `delve`, `fix`, and `run` as `{ ids, hint, off }`, with `priority: number | null` and `ignored`.

- [ ] Tests: each Review Focus lookup; targets inside, outside, and partly inside the selection; counts, reasons, mixed priority, and mixed ignoring; `run` leaving out ignored, delving, planned, and already cut areas.
- [ ] Implement, run `npx vitest run --maxWorkers=1 src/saturation/areaMenu.test.ts` in `dashboard/`, and commit.

### Task 2: The menu on the page (`useAreaMenu.tsx`)

**Files:** Create `dashboard/src/saturation/useAreaMenu.tsx`; Modify `SaturationPage.tsx`, `SaturationMap.tsx`, `../audits/Treemap.tsx`,
`areaNames.tsx`, `HistoryList.tsx`, `RunRow.tsx`, `RunCard.tsx`, `LedgerDetail.tsx`, `GroupDetail.tsx`, `UnscouredArea.tsx`, `areaSelection.tsx`,
`useQueueSelection.ts`; Test `useAreaMenu.test.tsx`, `areaSelection.test.tsx`.

- [ ] Tests: the map's empty space gives only the first section; an area's row gives the second; right-click outside the selection picks; Run scours now POSTs the cut with the areas added; a refused POST shows its reason; Ctrl on a Mac toggles nothing.
- [ ] Implement, run each test file alone, and commit.

### Task 3: Check and document

- [ ] `dashboard/README.md`: the menu, and Ctrl-click. Fleet: typecheck and the dashboard's tests. Look at it in a browser. Commit.
