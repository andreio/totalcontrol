import React from "react";
import { barShare } from "@/amplifire/input";
import type { SchemaBlock, SchemaParam } from "@/amplifire/schema";
import type { Hardware } from "./hardware";
import { useBlockRun } from "./running";
import { getSession, useEditable, useMeterEffect, useParam } from "./store";
import "./hardware.css";

/** Original screen prints. The hardware and lettering change together, not the controls. */
function Print({ motif }: { motif: Hardware["emblem"] }) {
  if (motif === "vents") return <span className="af-vents" />;
  if (motif === "reels") return (
    <span className="af-tape-window">
      <i /><i /><span />
    </span>
  );
  if (motif === "patch") return <span className="af-hw-jacks"><i /><i /></span>;
  if (motif === "pickup") return <span className="af-pickup">
    {[0, 1].map((i) => <span key={i}>{Array.from({ length: 6 }, (_, j) => <i key={j} />)}</span>)}
  </span>;
  return (
    <svg className="af-silk" viewBox="0 0 128 50" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
      {motif === "wing" && <>
        <path d="M10 6Q38 7 54 20L64 39 74 20Q90 7 118 6L108 17 81 23 101 22 91 30 77 31 85 35 64 44 43 35 51 31 37 30 27 22 47 23 20 17Z" />
        <path d="M29 14L49 19M99 14L79 19M64 5L69 15 64 24 59 15Z" fill="currentColor" />
      </>}
      {motif === "crown" && <>
        <path d="M32 12L48 26 53 13 59 23 64 6 69 23 75 13 80 26 96 12 86 36H42ZM43 41H85M4 32H28M100 32H124M14 26H26M102 26H114" />
        {[32,64,96].map((x) => <circle key={x} cx={x} cy={x === 64 ? 5 : 11} r="3" fill="currentColor" />)}
      </>}
      {motif === "teeth" && <path strokeWidth="4" d="M8 10H120L103 39 93 22 82 42 72 23 64 34 56 23 46 42 35 22 25 39Z" />}
      {motif === "triangle" && <>
        <path strokeWidth="5" d="M27 43L64 5 101 43ZM13 43L42 13M115 43L86 13" />
        <path fill="currentColor" d="M51 35L64 22 77 35Z" />
      </>}
      {motif === "rays" && Array.from({ length: 17 }, (_, i) =>
        <path key={i} transform={`rotate(${(i - 8) * 10} 64 46)`} d={`M64 27V${i % 2 ? 10 : 4}`} />)}
      {motif === "wave" && [0, 6, 12].map((dy) =>
        <path key={dy} d="M4 26H23C38 26 39 4 54 4S74 33 89 33 103 11 124 11" transform={`translate(0 ${dy})`} />)}
      {motif === "phase" && Array.from({ length: 6 }, (_, i) =>
        <ellipse key={i} cx={40 + i * 10} cy="25" rx="20" ry="21" strokeWidth="2" />)}
      {motif === "spring" && <>
        <path d="M4 25H17M111 25H124" />
        {Array.from({ length: 12 }, (_, i) => <ellipse key={i} rx="6" ry="16" transform={`translate(${20 + i * 8} 25) rotate(16)`} />)}
      </>}
      {/* the Drop: a string's wave, and below it the same wave stretched (a lower pitch) */}
      {motif === "drop" && <>
        <path d="M4 13C10 4 16 4 22 13S34 22 40 13 52 4 58 13 70 22 76 13 88 4 94 13" strokeWidth="2" opacity=".7" />
        <path d="M4 37C16 22 28 22 40 37S64 52 76 37 100 22 112 37" strokeWidth="3.5" />
        <path d="M112 6V24M105 17L112 25 119 17" strokeWidth="3" />
      </>}
      {motif === "space" && Array.from({ length: 5 }, (_, i) =>
        <path key={i} d="M4 44V18L64 4 124 18V44" transform={`translate(64 44) scale(${1 - i * .19}) translate(-64 -44)`} strokeWidth="3" />)}
    </svg>
  );
}

/** This is the pedal's input/output peak, never a simulated gain-reduction reading. */
function Needle({ source }: { source: "inLo" | "outL" | "outR" }) {
  const hand = React.useRef<SVGLineElement>(null);
  useMeterEffect((m) => {
    const pos = m ? barShare(m[source]) : 0;
    hand.current?.setAttribute("transform", `rotate(${pos * 76 - 38} 80 108)`);
  });
  return (
    <svg className="af-needle" viewBox="0 0 160 82">
      <path d="M22 34Q77 -4 138 34" fill="none" stroke="#29231d" strokeWidth="2" />
      <path d="M114 22Q128 27 138 34" fill="none" stroke="#af3424" strokeWidth="4" />
      {Array.from({ length: 21 }, (_, i) => <path key={i} d={`M80 14v${i % 5 ? 4 : 8}`} stroke="#2b2925" transform={`rotate(${(i - 10) * 3.8} 80 108)`} />)}
      <g fill="#2b2925" fontFamily="monospace" fontSize="9" textAnchor="middle">
        <text x="20" y="26">-60</text><text x="47" y="14">-45</text><text x="80" y="9">-30</text>
        <text x="113" y="14">-15</text><text x="141" y="26">0</text>
        <text x="80" y="49" fontWeight="bold" fontSize="11">{source === "inLo" ? "INPUT" : source === "outL" ? "LEFT" : "RIGHT"}</text>
        <text x="80" y="62">dBFS</text>
      </g>
      <line ref={hand} x1="80" x2="80" y1="108" y2="16" stroke="#ad3825" strokeWidth="1.7" transform="rotate(-38 80 108)" />
      <circle cx="80" cy="97" r="23" fill="#3e3933" />
    </svg>
  );
}

function Bypass({ block, param }: { block: SchemaBlock; param: SchemaParam }) {
  const on = !!useParam(param.index);
  const editable = useEditable();
  const run = useBlockRun(block);
  const state = !on ? "Bypass" : run.kept ? "Held" : "Active";
  return (
    <button type="button" className="af-hw-bypass" aria-pressed={on} data-state={state}
      aria-label={`${block.name} enabled`} title={on ? `Bypass ${block.name}` : `Engage ${block.name}`}
      disabled={!editable} onClick={() => getSession().setParam(param.index, on ? 0 : 1)}>
      <span className="af-hw-lamp" aria-hidden />
      <span className="af-hw-plunger" aria-hidden />
      <span className="af-hw-state">{state}</span>
    </button>
  );
}

interface HardwareProps {
  panel: Hardware;
  block: SchemaBlock;
  power?: SchemaParam;
  detail?: string;
  display?: React.ReactNode;
  children: React.ReactNode;
}

export function HardwarePanel({ panel, block, power, detail, display, children }: HardwareProps) {
  return (
    <div className="af-hardware" data-case={panel.chassis} data-face={panel.id} data-cap={panel.cap} data-detail={detail}
      style={{ "--paint": panel.paint, "--print": panel.ink, "--silk": panel.accent } as React.CSSProperties}>
      <div className="af-enclosure">
        <div className="af-studs" aria-hidden><i /><i /><i /><i /></div>
        <div className="af-nameplate" aria-hidden>
          <Print motif={panel.emblem} />
          <div className="af-lettering">
            <strong>{panel.title}</strong>
            <span>{panel.legend}</span>
            {detail && <small>{detail}</small>}
          </div>
        </div>
        {power && <Bypass block={block} param={power} />}
        {(block.id === "gate" || block.id === "comp" || block.id === "out") &&
          <div className="af-hw-meters" aria-hidden>
            {block.id === "out" ? <><Needle source="outL" /><Needle source="outR" /></> : <Needle source="inLo" />}
          </div>}
        {display && <div className="af-scope">{display}</div>}
        <div className="af-hw-bank">{children}</div>
      </div>
    </div>
  );
}
