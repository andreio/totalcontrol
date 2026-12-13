import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { IViewSlot, NAM_VIEW, TargetType, VIEW_NAMES } from "@/consts";
import { useMidiCommsContext } from "@/hooks/useMidiComms";
import { useMidiContext } from "@/hooks/useMidiContext";
import { useStateContext } from "@/hooks/useStateContext";
import { InfoIcon, MonitorDownIcon } from "lucide-react";
import React from "react";
import { ViewSlot } from "./viewsEditor/viewSlot";

const viewStatus = (slots: IViewSlot[] | undefined) => {
  if (!slots) {
    return "not read";
  }
  const used = slots.filter(({ type }) => type !== TargetType.none).length;
  return used ? `${used} of ${slots.length} set` : "empty";
};

// The views: what each of the 8 footswitches does in View 1, 2 and 3, and in
// the NAMplifire view. A view is written to the pedal on every change.
export const ViewsPane = () => {
  const state = useStateContext();
  const { output } = useMidiContext();
  const { requestViews, sendView } = useMidiCommsContext();
  const views = state.getViews();

  // Read the views when the pane opens, or when the pedal connects after
  // that. requestViews is a new function on every state change, so the
  // output that was asked is kept: each one is asked once.
  const asked = React.useRef<MIDIOutput>();
  React.useEffect(() => {
    if (output && asked.current !== output) {
      asked.current = output;
      requestViews();
    }
  }, [output, requestViews]);

  return (
    <Tabs defaultValue="0" className="flex w-[1200px] flex-col gap-3 p-3">
      <div className="flex flex-row items-center justify-between">
        <TabsList className="h-auto">
          {views.map((slots, view) => (
            <TabsTrigger
              key={`tab-${view}`}
              value={view.toString()}
              className="h-14 w-36 flex-col transition-colors duration-300"
            >
              {VIEW_NAMES[view] ?? `View ${view + 1}`}
              <span className="text-xs font-normal">{viewStatus(slots)}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <span className="text-sm text-slate-300">
          Changes are sent to the pedal at once.
        </span>
      </div>
      {views.map((slots, view) => (
        <TabsContent
          key={`content-${view}`}
          value={view.toString()}
          className="mt-0 rounded-sm bg-slate-600 p-3"
        >
          {slots ? (
            // As the footswitches are: 1 to 4 above, 5 to 8 below.
            <div className="grid grid-cols-4 gap-3">
              {slots.map((slot, index) => (
                <ViewSlot
                  key={`slot-${index}`}
                  index={index}
                  slot={slot}
                  onChange={(changed) => {
                    const changedSlots = slots.slice();
                    changedSlots[index] = changed;
                    state.setView(view, changedSlots);
                    sendView(view, changedSlots);
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-sm">
              <InfoIcon className="size-4 shrink-0" />
              Not read from the pedal yet. The pedal must be connected, with a
              firmware that has{" "}
              {view === NAM_VIEW ? "the NAMplifire view" : "views"}.
              <Button variant="secondary" size="sm" onClick={requestViews}>
                <MonitorDownIcon />
                Read
              </Button>
            </div>
          )}
        </TabsContent>
      ))}
      <p className="text-xs text-slate-300">
        A Loop or Rack preset slot toggles its target. A Preset slot does what
        that preset's own footswitch does, whichever bank the pedal shows. A
        Bank preset slot is preset 1 to 8 of the bank the pedal shows: it
        follows bank changes. A Function slot puts bank down, bank up, the
        next view of the flow, tap tempo or Save on a footswitch of its own.
        Save: hold the footswitch to save the loops into the active preset.
        Momentary, on a Loop, Rack preset or NAM block slot: the press toggles
        it, the release toggles it back.
      </p>
      <p className="text-xs text-slate-300">
        The NAMplifire, on the pedal's USB host port: a NAM block slot switches
        a block on and off, lit while it is on. A NAM preset slot loads that
        preset of the NAMplifire, lit while it is the NAMplifire's preset. A NAM
        function slot loads the preset before or after the NAMplifire's. They
        can be in any view; the NAMplifire view starts with Preset -, Preset +,
        Comp, Drive, Mod, Delay, Reverb and Tuner, and on the pedal its LEARN
        assigns what you change on the NAMplifire to the footswitch you press
        next. For a value of a block, use a preset with a NAMplifire message.
      </p>
      <div className="flex flex-col gap-2 rounded-sm bg-slate-800 p-3 text-sm">
        <p className="flex items-center gap-2">
          <InfoIcon className="size-4 shrink-0" />
          By foot: two neighbouring footswitches pressed together.
        </p>
        {/* The flow, the order of the views, is built on the pedal only. */}
        <p className="text-slate-300">
          7 + 8 tapped: the next view of your flow. Held: build the flow (on
          the pedal). 5 + 6 tapped: the view before. Held: back to Presets. 1
          + 2 and 2 + 3: bank or page down and up.
        </p>
        <p className="text-slate-300">
          With pairs on, every footswitch except 4 acts after a short wait (in
          the Loops view only 5 to 8 do). Turn pairs off on the pedal (Menu,
          Device, Foot pairs) and they act at once.
        </p>
      </div>
    </Tabs>
  );
};
