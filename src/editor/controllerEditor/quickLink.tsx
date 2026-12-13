import { Switch } from "@/components/ui/switch";
import {
  LINK_TYPE_OPTIONS,
  LinkTypeToHint,
  MOMENTARY_HINT,
  MOMENTARY_TYPES,
  TargetType,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import { TargetIcon, TargetSelect } from "../targetSelect";
import { Choice } from "./messageFields";

// Quick link: makes the button a loop or a rack preset. It is saved with the
// preset and leaves the preset's messages alone.
export const QuickLink = () => {
  const state = useStateContext();
  const { linkType, linkTarget, linkMomentary } = state.getControllerState();
  // A loop or a rack preset: the types that have a target, and Momentary.
  // The NAMplifire's types are for the views only.
  const isLinked =
    linkType !== TargetType.none && linkType < LINK_TYPE_OPTIONS.length;
  return (
    <div className="flex gap-3 items-start">
      <span className="h-9 flex items-center">Quick link:</span>
      <div className="flex flex-col gap-1">
        <div className="flex gap-3 items-center">
          <Choice
            label="Quick link"
            options={LINK_TYPE_OPTIONS}
            value={linkType}
            onChange={(type) => {
              // The target of one type means nothing to another.
              if (type !== linkType) {
                state.setControllerLink(
                  type,
                  0,
                  linkMomentary && MOMENTARY_TYPES.includes(type)
                );
              }
            }}
          />
          {isLinked && (
            <>
              <TargetIcon type={linkType} className="size-5" />
              <TargetSelect
                type={linkType}
                target={linkTarget}
                onChange={(target) =>
                  state.setControllerLink(linkType, target, linkMomentary)
                }
              />
              <label
                className="flex items-center gap-2 text-sm"
                title={MOMENTARY_HINT}
              >
                Momentary
                <Switch
                  className="bg-slate-900"
                  checked={linkMomentary}
                  onCheckedChange={(momentary) =>
                    state.setControllerLink(linkType, linkTarget, momentary)
                  }
                />
              </label>
            </>
          )}
          {/* From a newer firmware: shown as it is, and kept. */}
          {!(linkType in LINK_TYPE_OPTIONS) && (
            <span className="text-sm text-slate-300">Type {linkType}</span>
          )}
        </div>
        <span className="text-xs text-slate-400">
          {LinkTypeToHint[linkType]}
          {isLinked &&
            " The messages below still fire: Press when it turns on, 2nd Press when it turns off."}
          {isLinked && linkMomentary && ` ${MOMENTARY_HINT}`}
        </span>
      </div>
    </div>
  );
};
