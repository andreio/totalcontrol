import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "../../components/ui/button";
import {
  IControllerMessageState,
  MSG_TYPE_GROUPS,
  MsgAction,
  MsgActionToHint,
  MsgActionToText,
  MsgType,
  MsgTypeToText,
  PresetMode,
  TargetType,
} from "@/consts";
import { CCPresetMessageEditor } from "./ccPresetMessageEditor";
import { TCCCPresetMessageEditor } from "./tcccPresetMessageEditor";
import { TCPCPresetMessageEditor } from "./tcpcPresetMessageEditor";
import { PCPresetMessageEditor } from "./pcPresetMessageEditor";
import { NotePresetMessageEditor } from "./notePresetMessageEditor";
import { RealtimePresetMessageEditor } from "./realtimePresetMessageEditor";
import { DelayPresetMessageEditor } from "./delayPresetMessageEditor";
import { BankPresetMessageEditor } from "./bankPresetMessageEditor";
import { EngagePresetMessageEditor } from "./engagePresetMessageEditor";
import { PCScrollPresetMessageEditor } from "./pcScrollPresetMessageEditor";
import { CCScrollPresetMessageEditor } from "./ccScrollPresetMessageEditor";
import { TAEPresetMessageEditor } from "./taePresetMessageEditor";
import { ModePresetMessageEditor } from "./modePresetMessageEditor";
import { NAMPresetMessageEditor } from "./namPresetMessageEditor";
import {
  ClipboardCheckIcon,
  ClipboardPasteIcon,
  DeleteIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { TapPresetMessageEditor } from "./tapPresetMessageEditor";
import { useStateContext } from "@/hooks/useStateContext";
import { clashesWithRackLink, emptyMessage, messageOfType } from "@/lib/utils";

// The action select, in this order. 2nd Press is only offered where it can
// fire (see showSecondPress).
const ACTIONS = [
  MsgAction.none,
  MsgAction.press,
  MsgAction.release,
  MsgAction.longPress,
  MsgAction.longPressRelease,
  MsgAction.tap,
  MsgAction.secondPress,
  MsgAction.doubleTap,
  MsgAction.onLeave,
];

export const PresetMessage = ({ index }: { index: number }) => {
  const state = useStateContext();
  const controllerState = state.getControllerState();
  const message = controllerState.messages[index];
  // A preset with a quick link works as an On/Off preset: it is on while its
  // target is on.
  const isOnOff =
    controllerState.mode === PresetMode.onOff ||
    controllerState.linkType !== TargetType.none;
  // A Scene preset keeps a 2nd Press message it has, but never fires it.
  const showSecondPress = isOnOff || message.action === MsgAction.secondPress;
  const actionHint = MsgActionToHint[message.action];
  const messageCopy = state.getMessageCopy();
  return (
    <div className="flex flex-col items-start my-3 bg-slate-700 rounded-sm overflow-hidden">
      <div className="grid grid-cols-4 grid-rows-1 p-3 gap-3  items-center">
        <span>Msg{index + 1}</span>
        <div className="flex items-center gap-x-3 w-60">
          <span>Action:</span>
          <Select
            value={message.action.toString()}
            onValueChange={(value) =>
              state.setControllerMessage(index, { ...message, action: +value })
            }
          >
            <SelectTrigger className="bg-slate-900">
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              {ACTIONS.filter(
                (action) => action !== MsgAction.secondPress || showSecondPress
              ).map((action) => (
                <SelectItem key={action} value={action.toString()}>
                  {MsgActionToText[action]}
                </SelectItem>
              ))}
              {/* From a newer firmware: shown as it is, and kept. */}
              {!ACTIONS.includes(message.action) && (
                <SelectItem value={message.action.toString()}>
                  Action {message.action}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-x-3">
          {message.action !== MsgAction.tap && (
            <>
              <span>Type:</span>
              <Select
                value={message.type.toString()}
                onValueChange={(value) =>
                  state.setControllerMessage(
                    index,
                    messageOfType(+value, message)
                  )
                }
              >
                <SelectTrigger className="bg-slate-900">
                  <SelectValue placeholder="select" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={MsgType.none.toString()}>
                    {MsgTypeToText[MsgType.none]}
                  </SelectItem>
                  {MSG_TYPE_GROUPS.map(({ label, types }) => (
                    <SelectGroup key={label}>
                      <SelectLabel className="pt-2 text-xs font-normal uppercase tracking-wide text-slate-400">
                        {label}
                      </SelectLabel>
                      {types.map((type) => (
                        <SelectItem key={type} value={type.toString()}>
                          {MsgTypeToText[type]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                  {/* From a newer firmware: shown as it is, and kept. */}
                  {!(message.type in MsgTypeToText) && (
                    <SelectItem value={message.type.toString()}>
                      Type {message.type}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => state.setMessageCopy(message)}
          >
            <ClipboardCheckIcon />
            Copy
          </Button>
          <Button
            variant="secondary"
            disabled={!messageCopy}
            onClick={() =>
              messageCopy && state.setControllerMessage(index, messageCopy)
            }
          >
            <ClipboardPasteIcon />
            Paste
          </Button>
          <Button
            variant="secondary"
            onClick={() => state.setControllerMessage(index, emptyMessage())}
          >
            <DeleteIcon />
            Clear
          </Button>
        </div>
      </div>
      {message.action === MsgAction.secondPress && !isOnOff && (
        <p className="flex items-center gap-2 px-3 pb-3 text-sm text-amber-300">
          <InfoIcon className="size-4 shrink-0" />
          2nd Press only fires on On/Off presets: this preset is a Scene.
        </p>
      )}
      {actionHint && (
        <p className="flex items-center gap-2 px-3 pb-3 text-sm text-slate-300">
          <InfoIcon className="size-4 shrink-0" />
          {actionHint}
        </p>
      )}
      {(message.type !== MsgType.none || message.action === MsgAction.tap) && (
        <div className=" bg-slate-600 p-3 w-full">
          {getMessageEditor(message.action, message.type, message, index)}
          {clashesWithRackLink(message) && (
            <p className="flex items-center gap-2 mt-3 text-sm text-amber-300">
              <TriangleAlertIcon className="size-4 shrink-0" />
              {message.action !== MsgAction.tap && message.type === MsgType.note
                ? "Note"
                : "CC"}{" "}
              {message.ccNumber} on channel 15 is also used by the rack link (CC
              8, 23, 24): the rack may read it. Pick another channel or number.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

function getMessageEditor(
  msgAction: MsgAction,
  msgType: MsgType,
  messageState: IControllerMessageState,
  index: number
) {
  if (msgAction === MsgAction.tap) {
    return <TapPresetMessageEditor state={messageState} presetIndex={index} />;
  }
  switch (msgType) {
    case MsgType.none:
      return null;
    case MsgType.cc:
      return <CCPresetMessageEditor state={messageState} presetIndex={index} />;
    case MsgType.pc:
      return <PCPresetMessageEditor state={messageState} presetIndex={index} />;
    case MsgType.tccc:
      return (
        <TCCCPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.tcpc:
      return (
        <TCPCPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.note:
      return (
        <NotePresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.realtime:
      return (
        <RealtimePresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.delay:
      return (
        <DelayPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.bank:
      return (
        <BankPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.preset:
      return (
        <EngagePresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.pcScroll:
      return (
        <PCScrollPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.ccScroll:
      return (
        <CCScrollPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.tae:
      return (
        <TAEPresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.mode:
      return (
        <ModePresetMessageEditor state={messageState} presetIndex={index} />
      );
    case MsgType.nam:
      return (
        <NAMPresetMessageEditor state={messageState} presetIndex={index} />
      );
    // A type from a newer firmware: nothing to edit.
    default:
      return null;
  }
}
