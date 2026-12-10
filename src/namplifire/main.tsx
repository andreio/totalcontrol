// The AmpliFIRE editor on its own, as published at oed.ro/namplifire: the same pane as in this
// app's editor selector, without the Total Control editor (vite.namplifire.config.ts builds it).

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { AmplifirePane } from "@/editor/amplifire/amplifirePane";
import { COLLAB_URL, MADE_BY_LINE } from "@/amplifire/credits";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="flex min-h-screen flex-col items-center bg-slate-950 pb-14 pt-4">
      <AmplifirePane />
    </main>
    {/* the owner, 2026-12-08: "Show the developed in collaboration with OED.ro at the bottom so it's visible
        everywhere": fixed to the window's bottom edge, over every tab and state, with the link back to the site;
        2026-12-10: "Made by Andrei Oprea" in front of it (credits.ts) */}
    <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950 py-2 text-center text-[12px] text-slate-400">
      {MADE_BY_LINE} Developed in collaboration with{" "}
      <a href={COLLAB_URL} className="font-medium text-sky-300 hover:underline">
        OED.ro
      </a>
    </footer>
  </StrictMode>
);
