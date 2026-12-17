// The standalone editor shares its device session and controls with the embedded pane,
// but owns its layout and visual design. Only this entry loads the standalone stylesheet.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import "./editor.css";
import { AmplifirePane } from "@/editor/amplifire/amplifirePane";
import { COLLAB_URL, DISCORD_URL, FOOTER_NOTICE, MADE_BY_LINE, PAYPAL_BUTTON_ID } from "@/amplifire/credits";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="nam-workbench" id="editor">
      <AmplifirePane standalone />
    </main>
    {/* Shared credits follow the page content on every tab. */}
    <footer className="nam-footer">
      <div>
        <p>
          {MADE_BY_LINE} Developed in collaboration with{" "}
          <a href={COLLAB_URL}>OED.ro</a>
        </p>
        <p>{FOOTER_NOTICE}</p>
      </div>
      <a className="nam-community" href={DISCORD_URL} target="_blank" rel="noopener noreferrer" title="The NAMplifire community on Discord (opens in a new tab)">
        Join the community on Discord
      </a>
      <form className="nam-support" action="https://www.paypal.com/donate" method="post" target="_blank" rel="noopener noreferrer">
        <span>Support NAMplifire</span>
        <input type="hidden" name="hosted_button_id" value={PAYPAL_BUTTON_ID} />
        <input type="image" src="https://www.paypalobjects.com/en_US/i/btn/btn_donate_LG.gif" width="92" height="26" name="submit" alt="Donate with PayPal (opens in a new tab)" title="Donate with PayPal (opens in a new tab)" />
        <img alt="" src="https://www.paypal.com/en_US/i/scr/pixel.gif" width="1" height="1" hidden />
      </form>
    </footer>
  </StrictMode>
);
