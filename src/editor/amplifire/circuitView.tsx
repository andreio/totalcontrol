import React from "react";
import { circuitRouting, type Circuit } from "@/amplifire/circuit";
import { formatValue, parseValue, position, units, type SchemaParam } from "@/amplifire/schema";
import { getChain, getSession, useEditable, useParam, useView } from "./store";
import { chooseEnum, Fader, Toggle, useValueControl, ValueEntry } from "./controls";
import { SlotPicker } from "./slotViews";
import "./circuit.css";

export function AmpEngines({ param }: { param: SchemaParam }) {
  const raw = useParam(param.index);
  const editable = useEditable();
  const name = React.useId();
  return (
    <div className="af-amp-engines" role="radiogroup" aria-label="Amp engine">
      {param.values.map((title, i) => (
        <label key={i}>
          <input type="radio" name={name} checked={raw === i} disabled={!editable} onChange={() => chooseEnum(param, i)} />
          <span>{title}</span>
        </label>
      ))}
    </div>
  );
}

/** Cast lettering and the two model plates. The grille occupies the upper baffle
 * of the head, but sits below the chassis on the combos. */
function Grille({ model }: { model: Circuit["prefix"] }) {
  return (
    <div className="af-baffle" aria-hidden>
      {model === "px" ? (
        <svg className="af-script" viewBox="0 0 234 76" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <g strokeWidth="5.5" transform="rotate(-6 115 38)">
            <path d="M14 23C4 32 2 14 36 11C81 7 70 39 30 38M43 17L17 59" />
            <path d="M38 54C59 47 99 4 85 12C73 18 47 59 63 55C78 52 106 30 93 31C81 32 68 60 91 53L109 40M107 34Q114 27 119 39L124 50Q127 58 139 45M135 31L99 56M153 31C123 72 166 47 174 39" />
            <path d="M159 22l-1 1" strokeWidth="7" />
            <path d="M11 67Q72 56 164 58" strokeWidth="3" />
            <path d="M205 25H190L184 37C209 29 195 55 177 49M213 32C199 52 211 59 225 36C236 17 220 19 213 32Z" strokeWidth="4" />
          </g>
        </svg>
      ) : model === "bf" ? (
        <div className="af-super-badge"><span>Super</span> 40</div>
      ) : (
        <div className="af-boost-badge"><span>AC30</span><small>Top Boost</small></div>
      )}
    </div>
  );
}

const rotation = (p: SchemaParam, raw: number) => -135 + 270 * position(p, raw);

/** Major marks are actual parameter values, not divisions of the knob graphic.
 * The Super's numbers turn with the skirt under a fixed silver index. */
const Graduations = React.memo(function Graduations({ param: p, skirt }: { param: SchemaParam; skirt: boolean }) {
  const volts = p.key === "nam.px_mains";
  const divisions = volts ? 8 : 10;
  return (
    <svg viewBox="0 0 120 120" className="af-graduations" fill="currentColor">
      {Array.from({ length: 2 * divisions + 1 }, (_, k) => {
        const r = p.min + (p.max - p.min) * k / (2 * divisions);
        const angle = rotation(p, r) * (skirt ? -1 : 1);
        const major = k % 2 === 0;
        const y = skirt ? 19 : 8;
        return (
          <g key={k} transform={`rotate(${angle} 60 60)`}>
            <path d={`M60 ${skirt ? 9 : 21}v${skirt ? (major ? 4 : 2) : (major ? -5 : -2.5)}`} stroke="currentColor" strokeWidth={major ? 1.6 : 1} />
            {major && (!volts || k % 4 === 0 || k === 14) && (
              <text x="60" y={y} dy=".34em" textAnchor="middle" fontSize={volts ? 10 : 12}
                transform={skirt ? undefined : `rotate(${-angle} 60 ${y})`}>
                {Number(units(p, r).toFixed(p.decimals))}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
});

function DialFace({ param, raw, model }: { param: SchemaParam; raw: number; model: Circuit["prefix"] }) {
  const angle = rotation(param, raw);
  return (
    <span className="af-dial-face" aria-hidden style={{ "--turn": `${angle}deg` } as React.CSSProperties}>
      <Graduations param={param} skirt={model === "bf"} />
      {model === "vx" ? (
        <svg className="af-chicken" viewBox="0 0 120 120">
          <path d="M58 24Q60 21 62 24L77 47Q81 53 79 65L73 84Q60 92 47 84L41 65Q39 53 43 47Z" fill="#9e8359" stroke="#3e2419" />
          <path d="M58 24Q60 21 62 24L76 47Q79 51 77 60L72 80Q60 86 48 80L43 60Q41 51 44 47Z" fill="#f1dcb1" stroke="#fff4d9" />
          <path d="M61 26L72 48Q76 53 74 61L70 79L66 77L68 53Z" fill="#d2b788" />
          <path d="M58 28L52 50L51 76L47 56Q46 51 49 46Z" fill="#fffae5" />
          <path d="M60 27V54" stroke="#552e21" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M57 78H64" stroke="#fff8df" strokeLinecap="round" />
        </svg>
      ) : (
        <span className="af-dial-core"><span /></span>
      )}
    </span>
  );
}

interface DialProps {
  param: SchemaParam;
  label: string;
  model: Circuit["prefix"];
}

function LiveDial({ param: p, label, model }: DialProps) {
  const c = useValueControl(p, "vertical", 220);
  const value = formatValue(p, c.raw);
  return (
    <div className="af-pot" title={`${label}: ${value}`} data-param={p.key}>
      <span className="af-legend">{label}</span>
      <div className="af-dial" ref={c.ref} {...c.a11y} {...c.handlers} aria-label={label}>
        <DialFace param={p} raw={c.raw} model={model} />
      </div>
      <div className="af-dial-value">
        {c.typing ? (
          <ValueEntry
            p={p}
            label={label}
            raw={c.raw}
            parse={p.unit === "V" ? (text) => parseValue(p, text.replace(/v\s*$/i, "")) : undefined}
            done={(v) => {
              c.setTyping(false);
              if (v !== undefined) c.set(v);
            }}
          />
        ) : (
          <button type="button" disabled={!c.editable} tabIndex={-1} aria-label={`Type ${label} value`} onClick={() => c.setTyping(true)}>
            {value}
          </button>
        )}
      </div>
    </div>
  );
}

function IdleDial({ param, label, model, reason }: DialProps & { reason: string }) {
  const raw = useParam(param.index);
  return (
    <div className="af-pot" aria-disabled="true" title={reason} data-param={param.key}>
      <span className="af-legend">{label}</span>
      <div className="af-dial"><DialFace param={param} raw={raw} model={model} /></div>
      <span className="af-dial-value">{param.key === "nam.bf_mid" ? "Fixed" : "—"}</span>
    </div>
  );
}

function Lever({ param, power = false }: { param: SchemaParam; power?: boolean }) {
  const on = !!useParam(param.index);
  const editable = useEditable();
  const label = power ? "Power" : "Bright";
  return (
    <button type="button" className="af-lever" role="switch" aria-checked={on} aria-label={power ? "Amp power" : label}
      title={power ? (on ? "Bypass the amp" : "Switch the amp on") : `${label}: ${on ? "On" : "Off"}`}
      disabled={!editable} onClick={() => getSession().setParam(param.index, on ? 0 : 1)}>
      <span className="af-legend">{label}</span>
      {power && <span className="af-jewel" aria-hidden />}
      <span className="af-nut" aria-hidden><span /></span>
      <span className="af-legend">{on ? "On" : "Off"}</span>
    </button>
  );
}

/** The lead leaves from the outside of the chosen socket. In jumped mode the
 * short patch goes from Bright Lo to Normal Hi, leaving Normal Lo free. */
function Lead({ input }: { input: number }) {
  const id = React.useId();
  const jumped = input === 4;
  const right = input === 2 || input === 3;
  const y = input === 1 || input === 3 ? 69 : 23;
  const cable = (d: string, patch = false) => (
    <g fill="none">
      <path d={d} stroke="#100d0c" strokeWidth="8" />
      <path d={d} stroke={patch ? "#a9441b" : "#302f2d"} strokeWidth="6.5" />
      <path d={d} stroke={patch ? "#ffac5f" : "#96938c"} strokeOpacity=".83" strokeWidth="1.4" transform="translate(-1 -1.4)" />
    </g>
  );
  const plug = (
    <g>
      <rect x="-24" y="-6" width="24" height="12" rx="2" fill={`url(#${id})`} stroke="#181514" />
      <path d="M-20 -5v10m2 -10v10m2 -10v10m6 -10v10" stroke="#171515" strokeOpacity=".65" />
      <circle r="10" fill={`url(#${id})`} stroke="#100e0d" />
      <circle r="6.8" fill="#191817" stroke="#bcb7ad" />
      <path d="M-4 -3Q0 -7 4 -3" fill="none" stroke="#87847c" />
    </g>
  );
  return (
    <svg className="af-lead" aria-hidden viewBox="0 0 144 120">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#565552" /><stop offset=".24" stopColor="#fffef6" /><stop offset=".5" stopColor="#a29f98" />
          <stop offset=".78" stopColor="#393531" /><stop offset="1" stopColor="#c6c4be" />
        </linearGradient>
      </defs>
      <g transform={right ? "translate(144 0) scale(-1 1)" : undefined}>
        {cable(`M17 ${y} C-6 ${y} 2 ${y + 18} 2 92 V200`)}
        <g transform={`translate(36 ${y})`}>{plug}</g>
      </g>
      {jumped && <>
        {cable("M36 69C-15 69 21 46 66 46S148 23 108 23", true)}
        <g transform="translate(36 69)">{plug}</g>
        <g transform="translate(108 23) scale(-1 1)">{plug}</g>
      </>}
    </svg>
  );
}

function Jacks({ param, raw }: { param: SchemaParam; raw: number }) {
  const name = React.useId();
  const editable = useEditable();
  const radio = (i: number) => (
    <input name={name} type="radio" aria-label={param.values[i]} disabled={!editable}
      checked={raw === i} onChange={() => chooseEnum(param, i)} />
  );
  return (
    <div role="radiogroup" aria-label="Amp input" className="af-jacks">
      <div className="af-channels af-legend" aria-hidden>
        {[0, 2].map((i) => <span key={i}>{param.values[i]?.replace(/\s+hi$/i, "")}</span>)}
      </div>
      <div className="af-sockets">
        {param.values.slice(0, 4).map((v, i) => (
          <label key={i} title={v}>{radio(i)}<span className="af-socket" /></label>
        ))}
        <span className="af-sensitivity af-legend" aria-hidden><span>Hi</span><span>Lo</span></span>
        <Lead input={raw} />
      </div>
      {param.values.length > 4 ? (
        <label className="af-jump" title="Link Bright Lo to Normal Hi">{radio(4)}<span>{param.values[4]}</span></label>
      ) : <span className="af-legend">{param.values[raw]}</span>}
    </div>
  );
}

/** A cabinet is a separate block, not an amp profile. Use the same pick list
 * and bypass as the Cab page, without loading a response to draw a preview. */
function Levels() {
  const schema = getSession().schema;
  const gain = schema.param("nam.gain");
  const master = schema.param("nam.master");
  const cab = getChain().units.find((u) => u.slot?.bank === "cab");
  const slot = useParam(cab?.slot?.param.index);
  const on = useParam(cab?.on?.index);
  const entry = useView().cabs?.[slot];
  return (
    <div className="af-circuit-levels">
      {gain && <Fader param={gain} label="Input trim" />}
      {master && <Fader param={master} label="Output level" />}
      {cab && (
        <div className="af-circuit-cab">
          <div>
            <span>Cabinet IR</span>
            {cab.on && <Toggle param={cab.on} compact label="Cabinet IR" />}
            {((cab.on && !on) || (entry && entry.state !== "ok")) && <span className="text-amber-300">Bypassed</span>}
          </div>
          <SlotPicker unit={cab} label="Cabinet IR" />
        </div>
      )}
    </div>
  );
}

export function CircuitView({ circuit, power }: { circuit: Circuit; power?: SchemaParam }) {
  const { prefix, dials } = circuit;
  const param = (id: string) => getSession().schema.param(`nam.${prefix}_${id}`);
  const input = param("input");
  const raw = useParam(input?.index);
  const { idle, note } = circuitRouting(circuit, raw);
  const mains = param("mains");
  const bright = param("bright");
  const sockets = input && <Jacks param={input} raw={raw} />;
  const switchBank = power && <div className="af-mains-switch"><Lever param={power} power /></div>;
  const super40 = prefix === "bf";
  return (
    <div className="af-circuit" data-circuit={prefix}>
      <div className="af-cabinet">
        <Grille model={prefix} />
        <div className="af-faceplate">
          {super40 ? sockets : switchBank}
          {mains && <div className="af-aux"><LiveDial model={prefix} param={mains} label="Mains" /></div>}
          {bright && <div className="af-aux"><Lever param={bright} /></div>}
          <div className="af-dial-bank">
            {dials.map(([id, label]) => {
              const p = param(id);
              if (!p) return null;
              return idle.includes(id)
                ? <IdleDial key={id} param={p} label={label} model={prefix} reason={note} />
                : <LiveDial key={id} param={p} label={label} model={prefix} />;
            })}
          </div>
          {super40 ? switchBank : sockets}
        </div>
        {["tl", "tr", "bl", "br"].map((corner) => <span key={corner} className={`af-corner ${corner}`} aria-hidden />)}
      </div>
      <p className="af-routing" role="status">{note}</p>
      <Levels />
    </div>
  );
}
