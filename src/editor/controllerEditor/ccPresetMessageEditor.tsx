import { NumberSelect } from "@/components/ui/numberSelect";
import { ValueSlider } from "@/components/ui/valueSlider";
import {
  IControllerMessageState,
  MIDI_CHANNEL_LABEL_OFFSET,
  MsgType,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";

export const CCPresetMessageEditor = ({
  state,
  presetIndex,
}: {
  state: IControllerMessageState;
  presetIndex: number;
}) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <div className="grid grid-cols-3 w-fit gap-3 items-center justify-start">
      <div className="flex flex-row items-center gap-3">
        <span>CC Number:</span>
        <NumberSelect
          min={0}
          max={127}
          onValueChange={(val) =>
            setMessage(presetIndex, {
              ...state,
              ccNumber: +val,
              type: MsgType.cc,
            })
          }
          value={state.ccNumber.toString()}
        ></NumberSelect>
      </div>
      <div className="flex flex-row items-center gap-3">
        <span>CC Value:</span>
        <ValueSlider
          label="CC Value"
          min={0}
          max={127}
          value={state.ccValue}
          onChange={(ccValue) =>
            setMessage(presetIndex, {
              ...state,
              ccValue,
              type: MsgType.cc,
            })
          }
        />
      </div>
      <div className="flex flex-row items-center gap-3">
        <span>MIDI Channel:</span>
        <NumberSelect
          min={0}
          max={15}
          labelOffset={MIDI_CHANNEL_LABEL_OFFSET}
          onValueChange={(val) =>
            setMessage(presetIndex, {
              ...state,
              midiChannel: +val,
              type: MsgType.cc,
            })
          }
          value={state.midiChannel.toString()}
        ></NumberSelect>
      </div>
    </div>
  );
};
