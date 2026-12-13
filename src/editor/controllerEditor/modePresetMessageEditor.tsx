import {
  FOOTSWITCH_MODE_NAM,
  FOOTSWITCH_MODE_VIEW_1,
  FOOTSWITCH_MODES,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Choice,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

const FOOTSWITCH_MODE_HINTS = [
  "Presets: the footswitches fire the bank's presets.",
  "Loops: footswitches 1 to 7 toggle L1 to L7; footswitch 8 toggles S1, held it toggles S2.",
  "Rack: the footswitches toggle 8 rack presets, paged on the pedal.",
];
// View 1, 2 and 3.
const VIEW_MODE_HINT =
  "View 1 to 3: each footswitch does what its slot says. The slots are set in the Views editor.";
const NAM_MODE_HINT =
  "NAMplifire: the footswitches act on the NAMplifire, as the slots of the NAMplifire view say. The slots are set in the Views editor.";

// View: what the footswitches do. Only the option byte (omni).
export const ModePresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Choice
          label="View"
          options={FOOTSWITCH_MODES}
          value={state.omni}
          onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
        />
      </MessageFields>
      <Hint>
        After the other messages of the action the pedal changes to this view
        and shows its page.{" "}
        {state.omni === FOOTSWITCH_MODE_NAM
          ? NAM_MODE_HINT
          : state.omni >= FOOTSWITCH_MODE_VIEW_1
          ? VIEW_MODE_HINT
          : FOOTSWITCH_MODE_HINTS[state.omni]}
      </Hint>
    </>
  );
};
