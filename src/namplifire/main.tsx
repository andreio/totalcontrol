// The AmpliFIRE editor on its own, as published at oed.ro/namplifire: the same pane as in this
// app's editor selector, without the Total Control editor (vite.namplifire.config.ts builds it).

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { AmplifirePane } from "@/editor/amplifire/amplifirePane";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="flex min-h-screen justify-center bg-slate-950 py-6">
      <AmplifirePane />
    </main>
  </StrictMode>
);
