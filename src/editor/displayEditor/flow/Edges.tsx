// The lines of the map, drawn over the nodes in the map's own coordinates.

import React from "react";
import { arrowHead, Wire } from "./geometry";
import { DrawnLink } from "./wires";

const TONE = { sky: "#38bdf8", emerald: "#34d399", amber: "#fbbf24" };
const DASH = { solid: undefined, dashed: "6 5", dotted: "1 6" };

type Props = {
  drawn: DrawnLink[];
  /** Links to bring out; the others fade. Null brings out none in particular. */
  active: ReadonlySet<string> | null;
  selected: string | null;
  /** Name every line; otherwise only the firmware's and the active ones. */
  labelAll: boolean;
  /** Kinds of link that stay faint until something is picked: the ones every page has, on a crowded map. */
  quiet?: ReadonlySet<string>;
  /** A link being dragged out of a control. */
  loose: Wire | null;
  onPick: (id: string) => void;
  onHover: (id: string | null) => void;
};

export const Edges = React.memo(function Edges({ drawn, active, selected, labelAll, quiet, loose, onPick, onHover }: Props) {
  return (
    <svg data-flow-edges className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1}>
      {drawn.map(({ link, wire, tone, stroke, width, fromControl, label, labelSide, twin }) => {
        const on = active === null || active.has(link.id) || (twin !== undefined && active.has(twin));
        const isSelected = selected === link.id || (twin !== undefined && selected === twin);
        const colour = TONE[tone];
        const faint = active === null && !isSelected && quiet?.has(link.kind) === true;
        const named = label !== "" && !faint && (isSelected || (active !== null && on) || labelAll || tone === "emerald" || stroke === "dotted");
        return (
          <g
            key={link.id}
            data-flow-link={link.id}
            data-link-kind={link.kind}
            data-link-from={link.from}
            data-link-to={link.to}
            data-link-conditional={link.conditional}
            // On a crowded map the lines step back until something is picked.
            opacity={on ? (faint ? 0.22 : active === null && !labelAll && tone === "sky" ? 0.55 : 1) : 0.16}
            className="transition-opacity duration-150"
          >
            {isSelected && <path d={wire.d} fill="none" stroke={colour} strokeOpacity={0.25} strokeWidth={width + 6} strokeLinecap="round" />}
            <path
              d={wire.d}
              fill="none"
              stroke={colour}
              strokeWidth={isSelected ? width + 0.75 : width}
              strokeDasharray={DASH[stroke]}
              strokeLinecap="round"
              strokeOpacity={active === null && tone === "sky" && stroke === "dotted" ? 0.75 : 1}
            />
            <path d={arrowHead(wire.end, wire.angle)} fill="none" stroke={colour} strokeWidth={Math.min(width, 2)} strokeLinecap="round" strokeLinejoin="round" />
            {twin !== undefined && (
              <path d={arrowHead(wire.start, wire.startAngle)} fill="none" stroke={colour} strokeWidth={Math.min(width, 2)} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {fromControl && <circle cx={wire.start.x} cy={wire.start.y} r={3} fill={colour} stroke="#020617" strokeWidth={1} />}
            {named && (
              <text
                x={wire.label.x + (labelSide === "left" ? -8 : labelSide === "right" ? 8 : 0)}
                y={wire.label.y + (labelSide === "over" ? -5 : 3.5)}
                textAnchor={labelSide === "left" ? "end" : labelSide === "right" ? "start" : "middle"}
                fontSize={10.5}
                fill={tone === "emerald" ? "#a7f3d0" : tone === "amber" ? "#fde68a" : "#bae6fd"}
                stroke="#020617"
                strokeWidth={3.5}
                strokeLinejoin="round"
                paintOrder="stroke"
                style={{ fontFamily: link.kind === "firmware" || link.kind === "page" ? "ui-monospace, SFMono-Regular, Menlo, monospace" : undefined }}
              >
                {label}
              </text>
            )}
            <path
              d={wire.d}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              className="pointer-events-auto cursor-pointer"
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={() => onHover(link.id)}
              onPointerLeave={() => onHover(null)}
              onClick={(event) => {
                event.stopPropagation();
                onPick(link.id);
              }}
            />
          </g>
        );
      })}
      {loose && (
        <g data-flow-loose>
          <path d={loose.d} fill="none" stroke={TONE.sky} strokeWidth={1.75} strokeDasharray="4 4" strokeLinecap="round" />
          <circle cx={loose.start.x} cy={loose.start.y} r={3.5} fill={TONE.sky} />
          <circle cx={loose.end.x} cy={loose.end.y} r={4} fill="#020617" stroke={TONE.sky} strokeWidth={1.75} />
        </g>
      )}
    </svg>
  );
});
