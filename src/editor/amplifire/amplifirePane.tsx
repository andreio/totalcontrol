// The AmpliFIRE pane: the editor of the Atomic AmpliFIRE 12 and 6 running NAM firmware
// (~/projects/amplifire-nam), straight over USB. The signal path is the centre: the chain
// as it is, one block open for editing under it, the pedal's libraries beside it; the
// pedal's settings and its insides on their own views.

import React from "react";
import { ChevronDown, Library as LibraryIcon } from "lucide-react";
import { getChain, getSession, useSchemaGeneration, useView } from "./store";
import { TunerView } from "./tunerView";
import { LooperView } from "./looperView";
import { ChainView } from "./chainView";
import { BlockEditor } from "./blockEditor";
import { Library } from "./library";
import { ConnectPanel, PedalBar, PresetBar } from "./pedalBar";
import { useAutoConnect } from "./connect";
import { SetupView } from "./setupView";
import { DiagView } from "./diagView";
import { AboutView } from "./aboutView";
import { FirmwareView } from "./firmwareView";
import { useAdvanced } from "./prefs";
import { StandaloneEditor, useStandaloneEditor } from "./presentation";

/** The value App.tsx's pane selector uses for this pane. */
export const AMPLIFIRE_PANE = "AMPLIFIRE";

/** The block open for editing, kept while switching panes. */
let lastBlock: string | null = null;

/** The pane, built anew when the schema changes (a pedal of an older image: connect.ts). */
export function AmplifirePane({ standalone = false }: { standalone?: boolean }) {
  const generation = useSchemaGeneration();
  return <StandaloneEditor.Provider value={standalone}><PaneBody key={generation} /></StandaloneEditor.Provider>;
}

function PaneBody() {
  const standalone = useStandaloneEditor();
  const view = useView();
  const [advanced] = useAdvanced();
  const chain = getChain();
  const [tab, setTab] = React.useState("sound");
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  React.useEffect(() => setLibraryOpen(false), [view.preset]);
  const [block, setBlock] = React.useState(
    () => (lastBlock && getSession().schema.block(lastBlock) ? lastBlock : null) ?? chain.units.find((u) => u.block.id === "nam")?.block.id ?? chain.units[0]?.block.id
  );
  useAutoConnect();
  const select = (id: string) => {
    lastBlock = id;
    setBlock(id);
  };
  const connected = view.phase === "connected";
  const offline = view.phase === "idle" || view.phase === "lost" || view.phase === "refused";
  if (standalone) {
    return (
      <div className="nam-editor">
        <PedalBar tab={tab} setTab={setTab} />
        {tab === "sound" && connected ? (
          <div className="nam-workspace">
            <button type="button" className="nam-library-toggle" aria-expanded={libraryOpen} aria-controls="nam-library" onClick={() => setLibraryOpen(!libraryOpen)}>
              <LibraryIcon size={16} /> Library <ChevronDown size={16} />
            </button>
            <aside id="nam-library" className="nam-sidebar" data-open={libraryOpen} aria-label="Preset and model library"><Library /></aside>
            <div className="nam-sound">
              <PresetBar />
              <div className="nam-signal">
                <div className="nam-section-heading"><h2>Signal path</h2><span>Select a block to edit</span></div>
                <ChainView selected={block} onSelect={select} onLooper={() => setTab("looper")} />
              </div>
              <BlockEditor key={block} blockId={block} />
              <p className="nam-control-help">Drag a knob to adjust <span>·</span> Shift for fine adjustment <span>·</span> Double-click to reset <span>·</span> Click a value to type</p>
            </div>
          </div>
        ) : (
          <div className="nam-page" data-view={tab}>
            {offline && tab !== "firmware" && tab !== "about" && <ConnectPanel onFirmware={() => setTab("firmware")} />}
            {view.phase === "connecting" && <p role="status" className="nam-connecting">{view.message}…</p>}
            {tab === "sound" && view.phase === "mismatch" && <Library />}
            {tab === "tuner" && connected && (getSession().tunerParams ? <TunerView /> : <p>The connected firmware does not support the tuner.</p>)}
            {tab === "looper" && connected && (getSession().looperParams ? <LooperView /> : <p>The connected firmware has no looper.</p>)}
            {tab === "setup" && connected && <SetupView />}
            {tab === "diag" && advanced && (connected || view.phase === "mismatch") && <DiagView />}
            {tab === "firmware" && <FirmwareView onGo={setTab} />}
            {tab === "about" && <AboutView />}
          </div>
        )}
      </div>
    );
  }
  return (
    // The pane is as wide as the window, whatever is in it (the page's body grows with its
    // content otherwise): what is too wide, a table or the chain, scrolls in its own box. Its
    // side padding is narrower below 1440 px, so that the whole chain fits (chainView.tsx).
    <div className="flex w-full max-w-[1680px] flex-col gap-3 px-4 text-slate-200 [contain:inline-size] min-[1440px]:px-6">
      <PedalBar tab={tab} setTab={setTab} />
      {offline && tab !== "firmware" && <ConnectPanel onFirmware={() => setTab("firmware")} />}
      {tab === "sound" && (
        <>
          <div className={connected ? "" : "pointer-events-none opacity-50"} aria-disabled={!connected}>
            <ChainView selected={block} onSelect={select} onLooper={() => setTab("looper")} />
          </div>
          {view.phase === "connecting" && <p className="text-center text-[13px] text-slate-400">{view.message}...</p>}
          {connected && (
            <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <BlockEditor key={block} blockId={block} />
              <Library />
            </div>
          )}
          {view.phase === "mismatch" && (
            <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div />
              <Library />
            </div>
          )}
        </>
      )}
      {tab === "tuner" &&
        (connected && getSession().tunerParams ? (
          <TunerView />
        ) : (
          !offline && <p className="text-[13px] text-slate-400">Connect a pedal with supported firmware to use the tuner.</p>
        ))}
      {tab === "looper" &&
        (connected && getSession().looperParams ? (
          <LooperView />
        ) : (
          !offline && <p className="text-[13px] text-slate-400">Connect a pedal with firmware 1.5 or later to use the looper.</p>
        ))}
      {tab === "setup" && (connected ? <SetupView /> : !offline && <p className="text-[13px] text-slate-400">Connect the pedal to edit its settings.</p>)}
      {tab === "diag" && advanced && (connected || view.phase === "mismatch") && <DiagView />}
      {tab === "firmware" && <FirmwareView onGo={setTab} />}
      {tab === "about" && <AboutView />}
    </div>
  );
}
