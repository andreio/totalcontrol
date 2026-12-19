import { NumberSelect } from "@/components/ui/numberSelect";
import { ValueSlider } from "@/components/ui/valueSlider";
import { NOTE_OPTION_OFF, NOTE_OPTIONS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  ChannelField,
  Choice,
  Field,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// Note: ccNumber is the note, ccValue the velocity, omni Note On or Note Off.
export const NotePresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <MessageFields>
      <Choice
        label="Note On or Note Off"
        options={NOTE_OPTIONS}
        value={state.omni}
        onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
      />
      <Field label="Note:">
        <NumberSelect
          min={0}
          max={127}
          value={state.ccNumber.toString()}
          onValueChange={(val) =>
            setMessage(presetIndex, { ...state, ccNumber: +val })
          }
        ></NumberSelect>
      </Field>
      {/* A Note Off is sent with velocity 0. */}
      <Field label="Velocity:">
        <ValueSlider
          label="Velocity"
          min={1}
          max={127}
          disabled={state.omni === NOTE_OPTION_OFF}
          value={state.ccValue}
          onChange={(ccValue) => setMessage(presetIndex, { ...state, ccValue })}
        />
      </Field>
      <ChannelField
        value={state.midiChannel}
        onChange={(midiChannel) =>
          setMessage(presetIndex, { ...state, midiChannel })
        }
      />
    </MessageFields>
  );
};
