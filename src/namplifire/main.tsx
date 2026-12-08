// The AmpliFIRE editor on its own, as published at oed.ro/namplifire: the same pane as in this
// app's editor selector, without the Total Control editor (vite.namplifire.config.ts builds it).

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { AmplifirePane } from "@/editor/amplifire/amplifirePane";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="flex min-h-screen flex-col items-center bg-slate-950 py-6">
      <AmplifirePane />
      {/* the owner, 2026-12-08: "developed in collaboration with oed.ro", with a link back to the site */}
      <footer className="mt-6 pb-2 text-center text-[12px] text-slate-500">
        Developed in collaboration with{" "}
        <a href="https://oed.ro/" className="text-sky-300 hover:underline">
          oed.ro
        </a>
      </footer>
    </main>
  </StrictMode>
);
