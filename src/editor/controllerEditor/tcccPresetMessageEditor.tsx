import {
  IControllerMessageState,
  LOOP_MESSAGE_STATES,
  RACK_CHANNELS,
  RACK_LOOPS,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import { loopName } from "@/lib/utils";
import { LoopStateControl } from "../loopStateControl";
import { Hint } from "./messageFields";

export const TCCCPresetMessageEditor = ({
  state,
  presetIndex,
}: {
  state: IControllerMessageState;
  presetIndex: number;
}) => {
  const { setControllerMessage, getRackLoopNames } = useStateContext();
  const loopNames = getRackLoopNames();

  return (
    <>
      <div className="grid w-fit grid-cols-5 gap-2">
        {Array.from({ length: RACK_LOOPS + RACK_CHANNELS }).map((_, index) => (
          <LoopStateControl
            key={`loop-${index}`}
            name={
              index < RACK_LOOPS
                ? loopName(loopNames, index)
                : `Channel: ${loopName(loopNames, index)}`
            }
            value={state.loops[index]}
            states={LOOP_MESSAGE_STATES}
            onChange={(toggle) => {
              const loops = [...state.loops];
              loops[index] = toggle;
              setControllerMessage(presetIndex, {
                ...state,
                loops,
              });
            }}
          />
        ))}
      </div>
      <Hint>
        Keep leaves a loop as it is. On and Off set it, whatever it was before.
      </Hint>
    </>
  );
};
