import { useEffect, useMemo, useState } from 'react';
import { usePrefsState } from '@weasel-js/prefs/react';
import { Button } from '@weasel-js/ui/components/Button';
import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import { PrefsDialog } from '@weasel-js/ui/components/Prefs';
import { AgentsTab } from './AgentsTab';
import { GatesTab } from './GatesTab';
import { resetMachineAgents } from './useAgentsTable';
import { resetMachineGates } from './useGatesTable';
import { useDashPref, useDashPrefs } from './dashPrefs';

/** Whether `e` is the prefs shortcut: Cmd+comma, or Ctrl+comma off a Mac. */
export const isPrefsShortcut = (e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): boolean =>
  e.key === ',' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

/** The header's button that opens the dashboard's prefs, which apply as they change; Cmd+comma opens them too. */
export function PrefsButton() {
  const [open, setOpen] = useState(false);
  const { form, reset } = usePrefsState(useDashPrefs());
  const [resets, setResets] = useState(0);
  const renderers = useMemo(() => ({ agents: () => <AgentsTab resets={resets} />, gates: () => <GatesTab resets={resets} /> }), [resets]);
  const resetAll = () => {
    reset();
    resetMachineAgents().catch((e: Error) => console.error(`the agents table did not reset: ${e.message}`));
    resetMachineGates().catch((e: Error) => console.error(`the gates table did not reset: ${e.message}`));
    setResets((n) => n + 1);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPrefsShortcut(e)) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} title="Prefs (⌘,)" aria-label="Prefs" aria-keyshortcuts="Meta+Comma">
        <Icon name={icon('ui:settings')} size={16} />
      </Button>
      <PrefsDialog
        {...form} renderers={renderers} open={open} onOpenChange={setOpen} title="Dashboard prefs" layout="rail"
        footer={<Button size="sm" onClick={resetAll}>Reset all</Button>}
      />
    </>
  );
}

/** The header's loupe toggle: the magnifier over the map, which F2 toggles too. */
export function LoupeButton() {
  const [loupe, setLoupe] = useDashPref('map.loupe');
  return (
    <Button size="sm" variant="ghost" pressed={loupe} onClick={() => setLoupe(!loupe)} title="Loupe (F2)" aria-label="Loupe" aria-keyshortcuts="F2">
      <Icon name={icon('ui:loupe')} size={16} />
    </Button>
  );
}

/** The header's toggle for zooming and panning the map, which F3 toggles too. */
export function ZoomButton() {
  const [zoom, setZoom] = useDashPref('map.zoom');
  return (
    <Button size="sm" variant="ghost" pressed={zoom} onClick={() => setZoom(!zoom)} title="Zoom and pan the map: drag or scroll to pan, pinch or ⌘-scroll to zoom (F3)" aria-label="Zoom and pan the map" aria-keyshortcuts="F3">
      <Icon name={icon('ui:pan')} size={16} />
    </Button>
  );
}
