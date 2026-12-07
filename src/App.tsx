import "./App.css";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select";
import React from "react";
import { TotalControlPane } from "./editor/totalControlPane";
import { TotalControlRackPane } from "./editor/totalControlRackPane";
import { EDITOR_PANE } from "./consts";
import { useMidiContext } from "./hooks/useMidiContext";
import { Circle } from "lucide-react";
import { useMidiCommsContext } from "./hooks/useMidiComms";
import { Button } from "./components/ui/button";
import { FirmwarePane } from "./editor/firmwarePane";
import { ViewsPane } from "./editor/viewsPane";
import { DisplayPane } from "./editor/displayEditor/displayPane";
import { AmplifirePane, AMPLIFIRE_PANE } from "./editor/amplifire/amplifirePane";

function App() {
  const initialized = React.useRef(false);
  const [pane, selectPane] = React.useState<string>(EDITOR_PANE.CONTROL);
  const midiContext = useMidiContext();
  const { init, requestFactoryReset } = useMidiCommsContext();
  React.useEffect(() => {
    initialized.current = init();
  }, [init]);
  return (
    <>
      <div
        className={`relative flex flex-row items-center w-full bg-slate-800 p-3 ${
          pane === EDITOR_PANE.DISPLAY ? "shrink-0" : "mb-9"
        }`}
      >
        {/* The Display and AmpliFIRE panes fill the window, so the logo would lie over them. */}
        {pane !== EDITOR_PANE.DISPLAY && pane !== AMPLIFIRE_PANE && (
          <img
            src="Logo2.png"
            className="w-48 rounded-sm fixed left-0 bottom-0"
          />
        )}
        <div className="flex justify-start items-center gap-3 m-auto">
          <span>Editor: </span>
          <Select value={pane} onValueChange={selectPane}>
            <SelectTrigger className="bg-slate-900">
              <SelectValue placeholder="Control unit" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EDITOR_PANE.CONTROL}>Control unit</SelectItem>
              <SelectItem value={EDITOR_PANE.RACK}>Rack unit</SelectItem>
              <SelectItem value={EDITOR_PANE.VIEWS}>Views</SelectItem>
              <SelectItem value={EDITOR_PANE.FIRMWARE}>Firmware</SelectItem>
              <SelectItem value={EDITOR_PANE.DISPLAY}>Display</SelectItem>
              <SelectItem value={AMPLIFIRE_PANE}>AmpliFIRE</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {/* Total Control's own: they say nothing about the AmpliFIRE, which has its pane's bar. */}
        {pane !== AMPLIFIRE_PANE && (
          <>
            <div className="flex items-center justify-end gap-3 absolute left-0 p-3">
              Connection <Circle fill={midiContext.output ? "green" : ""} />
            </div>
            <div className="flex items-center justify-end gap-3 absolute right-0 p-3">
              <Button variant="destructive" onClick={requestFactoryReset}>
                Reset
              </Button>
            </div>
          </>
        )}
      </div>
      {pane === EDITOR_PANE.DISPLAY ? (
        // Takes all the room under the header; see .display-pane-host in App.css.
        <div className="display-pane-host">
          <DisplayPane />
        </div>
      ) : (
        // Room under the last row for the logo: it would lie over the first
        // field of message 8 in a window as wide as the pane.
        <div className="flex flex-col items-center pb-20">
          {pane === EDITOR_PANE.CONTROL && <TotalControlPane />}
          {pane === EDITOR_PANE.RACK && <TotalControlRackPane />}
          {pane === EDITOR_PANE.VIEWS && <ViewsPane />}
          {pane === EDITOR_PANE.FIRMWARE && <FirmwarePane />}
          {pane === AMPLIFIRE_PANE && <AmplifirePane />}
        </div>
      )}
    </>
  );
}

export default App;
