// The standalone editor shares its device session and controls with the embedded pane,
// but owns its layout and visual design. Only this entry loads the standalone stylesheet.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import "./editor.css";
import { AmplifirePane } from "@/editor/amplifire/amplifirePane";
import { COLLAB_URL, FOOTER_NOTICE, MADE_BY_LINE } from "@/amplifire/credits";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="nam-workbench" id="editor">
      <AmplifirePane standalone />
    </main>
    {/* Shared credits follow the page content on every tab. */}
    <footer className="nam-footer">
      <p>
        {MADE_BY_LINE} Developed in collaboration with{" "}
        <a href={COLLAB_URL}>OED.ro</a>
      </p>
      <p>{FOOTER_NOTICE}</p>
    </footer>
  </StrictMode>
);
