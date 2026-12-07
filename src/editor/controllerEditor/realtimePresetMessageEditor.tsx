import { REALTIME_OPTIONS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Choice,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// Start / Stop / Continue: only the option byte (omni).
export const RealtimePresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Choice
          label="Start, Stop or Continue"
          options={REALTIME_OPTIONS}
          value={state.omni}
          onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
        />
      </MessageFields>
      <Hint>
        Sends MIDI Start, Stop or Continue, for a sequencer or a looper. It has
        no channel.
      </Hint>
    </>
  );
};
