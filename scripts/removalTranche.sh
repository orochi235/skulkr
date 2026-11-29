#!/bin/bash
# The removal test's tranche (docs/TODO.md): each cycled area delved fresh, at main's tip, after its landed fix.
# Not started. Run: nohup scripts/removalTranche.sh > .playwright-mcp/logs/removal-tranche.log 2>&1 &
cd "$(dirname "$0")/.." || exit 1
# One `scour run`, so the Scour page's queue shows the areas it has left as planned.
node bin/skulkr.mjs scour run diagram-elk apps.chart.src.pipeline simulation prefs-editor apps.draw.src.modality \
  forge.timeline ui.components.Field rig --fresh --tenant weasel
