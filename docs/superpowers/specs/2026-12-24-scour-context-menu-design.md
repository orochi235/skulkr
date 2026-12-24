# Scour page context menu

Approved by Mike, 2026-12-24 ("yes"), from his ask: "i want to add context menu support when you right-click on the map
(add 'select all unscanned' as the first action), and also have other actions in another section when you right-click on
specific items either in a panel or on the map. we should also have a plan for multiple selections".

## Intent

Act on areas where they are drawn, one or many, without going to the detail panel. The page already has one selection of
areas (`areaSelection.tsx`); the menu acts on it.

## The menu

    Select all unscoured
    Select all               ⌘A
    Clear selection
    ───────────────────────────
    14 areas
    Scour next         12 of 14
    Fix next            5 of 14
    Run scours now     12 of 14
    Priority                  ▸
    Ignore

- "Unscanned" is the page's "unscoured" (`unscouredOf`): `skulkr scan` is another command.
- The map's empty space gives the first section, a cell or a group's title band both, and a panel's row or a card the second.
  A title band is all its areas.
- **Several areas.** A right-click on something wholly inside the selection acts on the whole selection. One outside it picks that item
  first, replacing the selection.
- **Mixed selections.** An action takes the areas it can and shows how many (`12 of 14`, only where that is not all of them). With
  none, it is disabled and says why. A priority is checked where every area has it. Ignore is checked where every area is
  ignored, and on a mixed selection ignores the rest.
- **Scour next** and **Fix next** are the bumps the detail panel's buttons make (docs/scour.md "Bumps").
- **Run scours now** adds the areas to those above the delve queue's cut and starts its drain, which spends money, with no
  confirmation, as dragging the cut has none. It leaves out areas ignored, delving, planned, or already above the cut. An area whose delve had
  stopped runs one pass at least (docs/scour.md "Delve queue cut").
- On a Mac, Ctrl-click opens the menu and no longer toggles; Cmd-click still does. Elsewhere Ctrl-click toggles as before.
- A failed action says so in a note at the top of the page.

## Not in it

The Audits map (it selects one area at a time), stopping a live run (no server route), and actions on one defect (a defect row gives its
area's menu).

## Approaches

1. **weasel's menu host, one handler over the page, rows marked with their areas** (picked): one place holds the selection rule.
2. A handler for each panel: repeats that rule about ten times.
3. A menu of our own: duplicates weasel's focus, keyboard, and placement.
