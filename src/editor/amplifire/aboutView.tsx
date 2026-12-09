// About: the editor, its changelog, who made it, the projects the pedal's effects are
// ported from with their licences and links (src/amplifire/credits.ts), Neural Amp Modeler's
// MIT notice, where to write. Also the switch for the advanced views (diagnostics).

import React from "react";
import { ExternalLink } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { CHANGELOG } from "@/amplifire/changelog";
import { CONTACT_EMAIL, CONTACT_IS_PLACEHOLDER, CREDITS, EDITOR_LIBRARIES, MADE_BY, MADE_BY_TEXT, MIT_TEXT, NAM_COPYRIGHTS } from "@/amplifire/credits";
import { NAM_VERSION } from "@/amplifire/firmwareManifest";
import { useAdvanced } from "./prefs";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 border-t border-slate-800 py-4">
      <h3 className="text-[14px] font-semibold text-slate-100">{title}</h3>
      {children}
    </section>
  );
}

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 hover:underline">
    {children}
    <ExternalLink className="size-3" />
  </a>
);

export function AboutView() {
  const [advanced, setAdvanced] = useAdvanced();
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card title="NAMplifire">
          <p className="text-[13px] leading-relaxed text-slate-300">
            USB editor for the Atomic AmpliFIRE 12 with NAM firmware. Manage amp models, cabinet IRs, effects and presets in Chrome or Edge.
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-slate-400">
            <li>Preset edits are heard immediately. Press Store to keep them.</li>
            <li>Pedal settings save automatically.</li>
            <li>Install or update pedal firmware from the Firmware tab.</li>
          </ul>
          <p className="text-[12px] text-slate-500">AmpliFIRE is a product of Atomic. This project is not made, endorsed or supported by Atomic.</p>
        </Card>
        <Card title="Changelog">
          <p className="text-[12px] text-slate-400">Firmware offered in the Firmware tab: {NAM_VERSION}.</p>
          <ol className="flex flex-col gap-4">
            {CHANGELOG.map((release) => (
              <li key={release.version} className="border-t border-slate-800 pt-4 first:border-0 first:pt-0">
                <h4 className="mb-2 flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-200">
                  {release.version}
                  {release.unreleased ? (
                    <span className="text-[11px] font-normal text-amber-300">Unreleased</span>
                  ) : release.version === NAM_VERSION ? (
                    <span className="text-[11px] font-normal text-slate-400">Available</span>
                  ) : null}
                </h4>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-slate-300">
                  {release.changes.map((change) => <li key={change}>{change}</li>)}
                </ul>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Credits and licences">
          <p className="text-[12px] text-slate-500">The pedal's effects are ported from these projects (or checked against them), each under its own licence.</p>
          <div className="overflow-x-auto rounded-md border border-slate-800">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/60 text-left text-slate-400">
                  <th className="px-2 py-1.5 font-normal">In the pedal</th>
                  <th className="px-2 py-1.5 font-normal">From</th>
                  <th className="px-2 py-1.5 font-normal">By</th>
                  <th className="px-2 py-1.5 font-normal">Licence</th>
                </tr>
              </thead>
              <tbody>
                {CREDITS.map((c, i) => (
                  <tr key={i} className="border-b border-slate-900 align-top last:border-0">
                    <td className="px-2 py-1 text-slate-300">{c.block}</td>
                    <td className="px-2 py-1">
                      <A href={c.url}>{c.project}</A>
                      {c.kind === "reference" && <span className="ml-1 text-slate-500">(reference)</span>}
                    </td>
                    <td className="px-2 py-1 text-slate-400">{c.author}</td>
                    <td className="whitespace-nowrap px-2 py-1 text-slate-300">{c.licence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-slate-500">This editor is built with {EDITOR_LIBRARIES}</p>
        </Card>
        <Card title="Neural Amp Modeler: MIT licence">
          <div className="flex flex-col gap-1 text-[12px] text-slate-300">
            {NAM_COPYRIGHTS.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-400">{MIT_TEXT}</p>
        </Card>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Card title="Made by">
          <A href={MADE_BY.url}>{MADE_BY.name}</A>
          {/* credits.ts MADE_BY_TEXT: the owner's text about OED; not shown while it is still the bracketed placeholder */}
          {!/^\[.*\]$/.test(MADE_BY_TEXT) && <p className="text-[13px] text-slate-300">{MADE_BY_TEXT}</p>}
        </Card>
        <Card title="Contact">
          {/* PLACEHOLDER (credits.ts CONTACT_EMAIL): the owner sets the address */}
          <a href={`mailto:${CONTACT_EMAIL}`} className={CONTACT_IS_PLACEHOLDER ? "text-[13px] text-amber-300/90" : "text-[13px] text-sky-300 hover:underline"}>
            {CONTACT_EMAIL}
          </a>
        </Card>
        <Card title="Advanced">
          <label className="flex items-center justify-between gap-3 text-[13px] text-slate-300">
            Show the diagnostics view
            <Switch checked={advanced} onCheckedChange={setAdvanced} aria-label="Show the diagnostics view" className="data-[state=checked]:bg-sky-500" />
          </label>
          <span className="text-[12px] text-slate-500">DSP load, signal levels, warnings and storage status.</span>
        </Card>
      </div>
    </div>
  );
}
