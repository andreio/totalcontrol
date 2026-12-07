import { NumberSelect } from "@/components/ui/numberSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TAE_FUNCTION_RIG,
  TAE_FUNCTIONS,
  TAE_RIGS,
  TAE_STATES,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Choice,
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// BOSS WAZA Tube Amp Expander: ccNumber is the function. RIG takes a RIG
// number in ccValue (1-10); the others a state in omni (Off, On, Toggle).
// The message has no channel and no CC number of its own: both are settings
// of the pedal.
export const TAEPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  const isRig = state.ccNumber === TAE_FUNCTION_RIG;
  return (
    <>
      <MessageFields>
        <Field label="Function:">
          <Select
            value={state.ccNumber.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, {
                ...state,
                ccNumber: +val,
                // Keep a RIG the TAE has, so RIG is ready when it is chosen.
                ccValue:
                  state.ccValue >= 1 && state.ccValue <= TAE_RIGS
                    ? state.ccValue
                    : 1,
              })
            }
          >
            <SelectTrigger className="bg-slate-900 w-48">
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              {TAE_FUNCTIONS.map((name, index) => (
                <SelectItem key={name} value={index.toString()}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {isRig ? (
          <Field label="RIG:">
            <NumberSelect
              min={1}
              max={TAE_RIGS}
              value={state.ccValue.toString()}
              onValueChange={(val) =>
                setMessage(presetIndex, { ...state, ccValue: +val })
              }
            ></NumberSelect>
          </Field>
        ) : (
          <Choice
            label="Off, on or toggle"
            options={TAE_STATES}
            value={state.omni}
            onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
          />
        )}
      </MessageFields>
      <Hint>
        The TAE's channel and CC numbers are set on the pedal (MIDI &gt; TAE)
        and must match the TAE editor's MIDI SETTING. Over MIDI its delay is
        on/off only: no delay time, tap or clock (BOSS documents none).
      </Hint>
      {isRig && (
        <Hint>
          RIG {state.ccValue} is sent as PC#{state.ccValue}. In the TAE's MIDI
          PROGRAM MAP, PC#1-10 must point to RIG1-10.
        </Hint>
      )}
    </>
  );
};
