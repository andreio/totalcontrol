import { EDITOR_PANE } from "@/consts";
import { PresetSelector } from "./presetSelector";
import { LoopNamesEditor } from "./rackEditor/loopNamesEditor";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Edit2, MonitorDownIcon, MonitorUpIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStateContext } from "@/hooks/useStateContext";
import { RackPresetEditor } from "./rackEditor/rackPresetEditor";
import { useMidiCommsContext } from "@/hooks/useMidiComms";
import { SaveStatusText } from "./saveStatusText";

export const TotalControlRackPane = () => {
  const state = useStateContext();
  const rackState = state.getRackState();
  const { sendRackPreset, reloadRackPreset } = useMidiCommsContext();
  return (
    <div className="flex flex-col w-[1200px] gap-3 p-3">
      <Collapsible className="mb-3">
        {/* The Button is the trigger: a button inside a button is not HTML. */}
        <CollapsibleTrigger asChild>
          <Button variant="secondary">
            Edit loop names <Edit2 />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <LoopNamesEditor />
        </CollapsibleContent>
      </Collapsible>
      <div className="flex flex-row justify-between">
        <div className="flex justify-start items-center gap-4">
          <span>Presets:</span>
          <PresetSelector pane={EDITOR_PANE.RACK} />
        </div>
        <div className="flex flex-row gap-3 items-center justify-end">
          <SaveStatusText
            dirty={state.isRackDirty()}
            status={state.getRackSaveStatus()}
          />
          <Button
            variant="secondary"
            title="Read this preset and the names from the rack's presets on the pedal again"
            onClick={reloadRackPreset}
          >
            <MonitorDownIcon />
            Reload
          </Button>
          <Button onClick={sendRackPreset}>
            <MonitorUpIcon />
            Save preset
          </Button>
        </div>
      </div>
      <div className="p-3 flex flex-col gap-3 bg-slate-800 rounded-sm my-3">
        <div className="flex gap-3 bg-slate-800 rounded-sm  items-center">
          <span>Name:</span>
          <Input
            type="text"
            className="bg-slate-900 w-40"
            placeholder="Name..."
            value={rackState.name}
            maxLength={8}
            onChange={({ target: { value } }) => state.setRackPresetName(value)}
          ></Input>
          <span>Bank name:</span>
          <Input
            type="text"
            className="bg-slate-900 w-40"
            placeholder="Bank name..."
            value={rackState.bankName}
            onChange={({ target: { value } }) => state.setRackBankName(value)}
            maxLength={8}
          ></Input>
        </div>
      </div>
      <RackPresetEditor />
    </div>
  );
};
