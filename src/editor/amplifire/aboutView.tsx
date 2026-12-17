// About: the editor, who made it, DSP sources and references (src/amplifire/credits.ts), Neural Amp Modeler's
// MIT notice, where to write. Also the switch for the advanced views (diagnostics).

import React from "react";
import { ExternalLink } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { ABOUT_CREDITS, COLLAB_URL, CONTACT_EMAIL, DISCORD_URL, CONTACT_IS_PLACEHOLDER, EDITOR_LIBRARIES, INDEPENDENCE_NOTICE, MADE_BY, MADE_BY_TEXT, MIT_TEXT, NAM_COPYRIGHTS, TRADEMARK_NOTICE } from "@/amplifire/credits";
import { useAdvanced } from "./prefs";
import { useStandaloneEditor } from "./presentation";
import { CHANGELOG, grouped } from "@/amplifire/changelog";
import { NAM_VERSION } from "@/amplifire/firmwareManifest";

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
  const standalone = useStandaloneEditor();
  const [advanced, setAdvanced] = useAdvanced();
  const latest = CHANGELOG[0];
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card title="NAMplifire">
          <p className="text-[13px] leading-relaxed text-slate-300">
            USB editor for the Atomic AmpliFIRE 12, 6 and 3 with NAM firmware. Manage amp models, cabinet IRs, effects and presets in Chrome or Edge.
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-slate-400">
            <li>Preset edits are heard immediately. Press {standalone ? "Save" : "Store"} to keep them.</li>
            <li>Pedal settings save automatically.</li>
            <li>Install or update pedal firmware from the Firmware tab.</li>
          </ul>
          <p className="text-[12px] leading-relaxed text-slate-400">{INDEPENDENCE_NOTICE}</p>
          <p className="text-[12px] leading-relaxed text-slate-400">{TRADEMARK_NOTICE}</p>
        </Card>
        <Card title={`What’s new in ${latest.version}${latest.unreleased ? " · Unreleased" : ""}`}>
          <p className="text-[13px] text-slate-300">{latest.summary}</p>
          <p className="text-[12px] text-slate-400">Available in the Firmware tab: {NAM_VERSION}.</p>
          <details className="text-[13px] text-slate-300">
            <summary className="cursor-pointer text-sky-300">Changes in {latest.version}</summary>
            {grouped(latest).map(({ kind, heading, changes }) => (
              <div key={kind} className="mt-4">
                <h4 className="mb-2 font-semibold text-slate-100">{heading}</h4>
                <ul className="space-y-2 text-slate-400">
                  {changes.map(({ title, text }) => (
                    <li key={title}><strong className="font-medium text-slate-200">{title}.</strong> {text}</li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
          <p className="text-[13px]"><A href={standalone ? `${import.meta.env.BASE_URL}#changelog` : "https://namplifire.oed.ro/#changelog"}>Release notes on the NAMplifire website</A></p>
        </Card>
        <Card title="Credits and licences">
          <p className="text-[13px] leading-relaxed text-slate-300">
            NAMplifire’s audio engine runs in native SHARC assembly. It combines original designs,
            including the Doubler and our Tri Chorus model, with work from the projects below.
          </p>
          <div className="overflow-x-auto rounded-md border border-slate-800">
            <table aria-label="Audio credits and licences" className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/60 text-slate-400">
                  <th scope="col" className="px-2 py-1.5 font-normal">In NAMplifire</th>
                  <th scope="col" className="px-2 py-1.5 font-normal">Project or paper</th>
                  <th scope="col" className="hidden px-2 py-1.5 font-normal md:table-cell">By</th>
                  <th scope="col" className="px-2 py-1.5 font-normal">Licence</th>
                </tr>
              </thead>
              <tbody>
                {ABOUT_CREDITS.map((c) => (
                  <tr key={c.block + c.project} className="border-b border-slate-800 align-top text-slate-300 last:border-0">
                    <td className="px-2 py-1.5">{c.block}</td>
                    <td className="px-2 py-1.5">
                      {c.url.endsWith(".pdf") ? <A href={c.url}>{c.project}</A> : c.project}
                      <span className="block text-slate-400 md:hidden">{c.author}</span>
                    </td>
                    <td className="hidden px-2 py-1.5 text-slate-400 md:table-cell">{c.author}</td>
                    <td className="px-2 py-1.5">{c.licence === "paper" ? "—" : c.licence}</td>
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
        {/* "Made by Andrei Oprea", then the owner's line about OED (credits.ts), its OED.ro the link */}
        <Card title="Made by">
          <p className="text-[13px] font-medium text-slate-100">{MADE_BY.name}</p>
          <p className="text-[13px] text-slate-300">
            {MADE_BY_TEXT.replace(/OED\.ro\.$/, "")}
            <A href={COLLAB_URL}>OED.ro</A>.
          </p>
        </Card>
        <Card title="Contact">
          {/* PLACEHOLDER (credits.ts CONTACT_EMAIL): the owner sets the address */}
          <a href={`mailto:${CONTACT_EMAIL}`} className={CONTACT_IS_PLACEHOLDER ? "text-[13px] text-amber-300/90" : "text-[13px] text-sky-300 hover:underline"}>
            {CONTACT_EMAIL}
          </a>
          <p className="text-[13px] text-slate-300">
            Questions, presets and ideas: the <A href={DISCORD_URL}>NAMplifire community on Discord</A>.
          </p>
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
