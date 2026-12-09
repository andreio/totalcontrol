// The AmpliFIRE pane: the editor of the Atomic AmpliFIRE 12 running the NAM firmware
// (~/projects/amplifire-nam), straight over USB. The signal path is the centre: the chain
// as it is, one block open for editing under it, the pedal's libraries beside it; the
// pedal's settings and its insides on their own views.

import React from "react";
import { getChain, getSession, useSchemaGeneration, useView } from "./store";
import { TunerView } from "./tunerView";
import { ChainView } from "./chainView";
import { BlockEditor } from "./blockEditor";
import { Library } from "./library";
import { ConnectPanel, PedalBar } from "./pedalBar";
import { useAutoConnect } from "./connect";
import { SetupView } from "./setupView";
import { DiagView } from "./diagView";
import { AboutView } from "./aboutView";
import { FirmwareView } from "./firmwareView";
import { useAdvanced } from "./prefs";

/** The value App.tsx's pane selector uses for this pane. */
export const AMPLIFIRE_PANE = "AMPLIFIRE";

/** The block open for editing, kept while switching panes. */
let lastBlock: string | null = null;

/** The pane, built anew when the schema changes (a pedal of an older image: connect.ts). */
export function AmplifirePane() {
  const generation = useSchemaGeneration();
  return <PaneBody key={generation} />;
}

function PaneBody() {
  const view = useView();
  const [advanced] = useAdvanced();
  const chain = getChain();
  const [tab, setTab] = React.useState("sound");
  const [block, setBlock] = React.useState(
    () => (lastBlock && getSession().schema.block(lastBlock) ? lastBlock : null) ?? chain.units.find((u) => u.slot?.bank === "nam")?.block.id ?? chain.units[0]?.block.id
  );
  useAutoConnect();
  const select = (id: string) => {
    lastBlock = id;
    setBlock(id);
  };
  const connected = view.phase === "connected";
  const offline = view.phase === "idle" || view.phase === "lost" || view.phase === "refused";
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
            <ChainView selected={block} onSelect={select} />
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
      {tab === "setup" && (connected ? <SetupView /> : !offline && <p className="text-[13px] text-slate-400">Connect the pedal to edit its settings.</p>)}
      {tab === "diag" && advanced && (connected || view.phase === "mismatch") && <DiagView />}
      {tab === "firmware" && <FirmwareView onGo={setTab} />}
      {tab === "about" && <AboutView />}
    </div>
  );
}
