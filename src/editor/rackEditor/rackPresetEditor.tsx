import {
  RACK_LOOPS,
  RACK_CHANNELS,
  RACK_PRESET_LOOP_STATES,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import { loopName } from "@/lib/utils";
import { LoopStateControl } from "../loopStateControl";

export const RackPresetEditor = () => {
  const state = useStateContext();
  const currentState = state.getRackState();
  return (
    <div className=" bg-slate-600 p-3 w-full">
      <div className="grid grid-cols-5 gap-2 w-fit mx-auto">
        {Array.from({ length: RACK_LOOPS + RACK_CHANNELS }).map((_, index) => (
          <LoopStateControl
            key={`loop-${index}`}
            name={loopName(state.getRackLoopNames(), index)}
            value={currentState.loops[index]}
            states={RACK_PRESET_LOOP_STATES}
            onChange={(val) => {
              const loops = currentState.loops.slice(0);
              loops[index] = val;
              state.setRackPresetLoops(loops);
            }}
          />
        ))}
      </div>
    </div>
  );
};
