import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BANK_OPTION_JUMP,
  BANK_OPTIONS,
  BANKS,
  PRESETS_TO_BANK,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Choice,
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// Bank: omni is Up, Down or Jump; ccValue is the bank a Jump goes to (0-15,
// numbered as on the pedal).
export const BankPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage, getAllControllerPresetIds } =
    useStateContext();
  const presetIds = getAllControllerPresetIds();
  const isJump = state.omni === BANK_OPTION_JUMP;
  return (
    <>
      <MessageFields>
        <Choice
          label="Bank up, down or jump"
          options={BANK_OPTIONS}
          value={state.omni}
          onChange={(omni) =>
            setMessage(presetIndex, {
              ...state,
              omni,
              // Only a Jump has a bank.
              ccValue: omni === BANK_OPTION_JUMP ? state.ccValue : 0,
            })
          }
        />
        {isJump && (
          <Field label="Bank:">
            <Select
              value={state.ccValue.toString()}
              onValueChange={(val) =>
                setMessage(presetIndex, { ...state, ccValue: +val })
              }
            >
              <SelectTrigger className="bg-slate-900 w-44">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: BANKS }).map((_, bank) => (
                  <SelectItem key={bank} value={bank.toString()}>
                    {`${bank.toString().padStart(2, "0")}.${
                      presetIds[bank * PRESETS_TO_BANK]?.bankName ?? ""
                    }`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </MessageFields>
      <Hint>
        Changes the bank the pedal shows, after the other messages of the
        action. Up and Down wrap around. Nothing is sent to the rack.
      </Hint>
    </>
  );
};
