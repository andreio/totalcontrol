import React from "react";
import { ChevronDown, ChevronRight, Link2, Unlink2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { macroNameProblem } from "../codeCheck";
import { CodeDoc, CodePlace, placeKey } from "./context";
import { extractTwinsToMacro, suggestMacroName } from "./extract";
import { resolveShared, SharedGroup, sharedGroups, sharedNameProblem, unlinkShared } from "./shared";
import {
  applyVersion,
  diffLines,
  findTwinGroups,
  linkableGroups,
  linkAllIdentical,
  linkTwins,
  suggestSharedName,
  TwinGroup,
} from "./twins";
import { Btn, Chip, CodeBlock, Heading, TextField } from "./ui";

type Apply<D> = (doc: D, description: string) => void;
type Jump = (place: CodePlace, line: number) => void;

const pages = (count: number) => `${count} page${count === 1 ? "" : "s"}`;

/** A row that opens to show more. */
const Fold = ({
  title,
  chips,
  open,
  onToggle,
  children,
}: {
  title: React.ReactNode;
  chips: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) => (
  <div className={cn("rounded-md border", open ? "border-slate-700 bg-slate-950/40" : "border-transparent")}>
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left outline-none hover:bg-slate-800/60 focus-visible:ring-1 focus-visible:ring-sky-500"
    >
      {open ? <ChevronDown className="size-3.5 shrink-0 text-slate-500" /> : <ChevronRight className="size-3.5 shrink-0 text-slate-500" />}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {chips}
    </button>
    {open && <div className="flex flex-col gap-2.5 px-2.5 pb-2.5 pt-1">{children}</div>}
  </div>
);

const PlaceLinks = ({ places, onJump }: { places: { place: CodePlace; label: string; line: number }[]; onJump?: Jump }) => (
  <div className="flex flex-wrap gap-1">
    {places.map(({ place, label, line }) => (
      <button
        key={`${placeKey(place)}/${line}`}
        type="button"
        disabled={!onJump}
        onClick={() => onJump?.(place, line)}
        className="h-5 rounded bg-slate-800 px-1.5 text-[11px] text-slate-300 outline-none enabled:hover:bg-slate-700 enabled:hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
      >
        {label}
      </button>
    ))}
  </div>
);

// ---- A linked block ------------------------------------------------------------

export function SharedCard<D extends CodeDoc>({
  doc,
  group,
  open,
  onToggle,
  onApply,
  onJump,
}: {
  doc: D;
  group: SharedGroup;
  open: boolean;
  onToggle: () => void;
  onApply: Apply<D>;
  onJump?: Jump;
}) {
  const reference = group.versions[0];
  return (
    <Fold
      open={open}
      onToggle={onToggle}
      title={<span className="font-mono text-xs text-slate-100">{group.name}</span>}
      chips={
        <>
          <Chip>{group.copies.length === 1 ? "1 copy" : `${group.copies.length} copies`}</Chip>
          {group.inSync ? <Chip tone="good">same</Chip> : <Chip tone="warn">{group.versions.length} versions</Chip>}
        </>
      }
    >
      {group.inSync ? (
        <>
          <PlaceLinks
            onJump={onJump}
            places={group.copies.map((c) => ({ place: c.place, label: c.title, line: c.block.start + 1 }))}
          />
          <CodeBlock lines={reference.body.map((text) => ({ text }))} maxLines={8} />
        </>
      ) : (
        <>
          <p className="text-xs text-amber-300">
            The copies differ, probably after an edit outside this editor. Choose the version to keep everywhere.
          </p>
          {group.versions.map((version, index) => (
            <div key={index} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <PlaceLinks
                  onJump={onJump}
                  places={version.copies.map((c) => ({
                    place: group.copies[c].place,
                    label: group.copies[c].title,
                    line: group.copies[c].block.start + 1,
                  }))}
                />
                <Btn
                  className="ml-auto"
                  tone={index === 0 ? "primary" : "plain"}
                  onClick={() => onApply(resolveShared(doc, group.name, index), `Use one version of ${group.name} everywhere`)}
                >
                  Keep this version
                </Btn>
              </div>
              <CodeBlock
                maxLines={8}
                lines={
                  index === 0
                    ? version.body.map((text) => ({ text }))
                    : diffLines(reference.body.join("\n"), version.body.join("\n")).map((d) => ({ text: d.text, kind: d.kind }))
                }
              />
            </div>
          ))}
        </>
      )}
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-500">
          Marked by <code className="font-mono">{"//@shared " + group.name}</code> and <code className="font-mono">{"//@end"}</code> comments.
        </span>
        <Btn
          className="ml-auto"
          tone="quiet"
          onClick={() => onApply(unlinkShared(doc, group.name), `Unlink ${group.name}`)}
        >
          <Unlink2 /> Unlink
        </Btn>
      </div>
    </Fold>
  );
}

// ---- Twins that are not linked yet ---------------------------------------------

export function TwinCard<D extends CodeDoc>({
  doc,
  group,
  open,
  onToggle,
  onApply,
  onJump,
}: {
  doc: D;
  group: TwinGroup;
  open: boolean;
  onToggle: () => void;
  onApply: Apply<D>;
  onJump?: Jump;
}) {
  const [version, setVersion] = React.useState(0);
  const [linkName, setLinkName] = React.useState<string | null>(null);
  const [macroName, setMacroName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const chosen = Math.min(version, group.versions.length - 1);
  const owner = group.componentName || "page";
  const what = `${owner} ${group.label}`;
  const name = linkName ?? suggestSharedName(doc, group);
  const nameProblem = sharedNameProblem(name);
  const macro = macroName ?? suggestMacroName(doc, group.members[0].place);
  const macroProblem = macroNameProblem(macro, (doc.macros ?? []).map((m) => m.name));

  return (
    <Fold
      open={open}
      onToggle={onToggle}
      title={
        <>
          <span className="font-mono text-xs text-slate-100">{owner}</span>
          <span className="ml-1.5 text-xs text-slate-400">{group.label}</span>
        </>
      }
      chips={
        <>
          <Chip>{pages(group.members.length)}</Chip>
          {group.identical ? <Chip tone="good">same</Chip> : <Chip tone="warn">{group.versions.length} versions</Chip>}
        </>
      }
    >
      {group.versions.map((v, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            {!group.identical && (
              <input
                type="radio"
                className="accent-sky-500"
                aria-label={`Version ${index + 1}`}
                checked={chosen === index}
                onChange={() => setVersion(index)}
              />
            )}
            <PlaceLinks
              onJump={onJump}
              places={v.members.map((m) => ({ place: group.members[m].place, label: group.members[m].pageName, line: 1 }))}
            />
            {!group.identical && index > 0 && (
              <span className="text-xs text-slate-500">{Math.round(v.similarity * 100)}% alike</span>
            )}
          </div>
          <CodeBlock
            maxLines={group.identical ? 8 : 6}
            lines={
              index === 0
                ? v.code.split("\n").map((text) => ({ text }))
                : diffLines(group.versions[0].code, v.code).map((d) => ({ text: d.text, kind: d.kind }))
            }
          />
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <TextField
          className="w-40"
          mono
          aria-label="Name of the link"
          invalid={nameProblem !== null}
          value={name}
          onChange={(event) => setLinkName(event.target.value)}
        />
        <Btn
          tone="primary"
          disabled={nameProblem !== null}
          title="Wrap the code in //@shared comments so the pages stay the same"
          onClick={() => onApply(linkTwins(doc, group, chosen, name), `Link ${what} on ${pages(group.members.length)}`)}
        >
          <Link2 /> {group.identical ? "Keep linked" : "Use this version and link"}
        </Btn>
        {!group.identical && (
          <Btn onClick={() => onApply(applyVersion(doc, group, chosen), `Make ${what} the same on ${pages(group.members.length)}`)}>
            Make the same once
          </Btn>
        )}
      </div>
      {nameProblem && <p className="text-xs text-red-400">{nameProblem}</p>}

      {doc.macros !== null && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5">
          <span className="text-xs text-slate-400">Or one macro for all of them:</span>
          <TextField
            className="w-32"
            mono
            maxLength={14}
            aria-label="Name of the macro"
            invalid={macroProblem !== null}
            value={macro}
            onChange={(event) => {
              setMacroName(event.target.value);
              setError(null);
            }}
          />
          <Btn
            disabled={macroProblem !== null}
            title="The code moves to a macro that reaches components through p[dp]; each page calls it"
            onClick={() => {
              const result = extractTwinsToMacro(doc, group, chosen, macro);
              if (result.ok) onApply(result.doc, `Move ${what} to macro ${macro}`);
              else setError(result.error);
            }}
          >
            Move to macro
          </Btn>
          {(error ?? macroProblem) && <p className="w-full text-xs text-red-400">{error ?? macroProblem}</p>}
        </div>
      )}
    </Fold>
  );
}

// ---- The panel -----------------------------------------------------------------

type Props<D extends CodeDoc> = {
  doc: D;
  /** A changed document and what was done, for one undo step. */
  onApply: Apply<D>;
  /** Go to code: the place and a line from 1. Without it the place chips are not clickable. */
  onJump?: Jump;
  className?: string;
};

/**
 * Everything about code that repeats across pages: the blocks that are linked
 * (kept the same by this editor), and events that hold the same code on
 * several pages and could be linked or moved to a macro.
 */
export function LinkedCodePanel<D extends CodeDoc>({ doc, onApply, onJump, className }: Props<D>) {
  const [open, setOpen] = React.useState<string | null>(null);
  const shared = sharedGroups(doc);
  const twins = findTwinGroups(doc).filter((g) => g.linkedAs === null);
  const linkable = linkableGroups(doc);
  const toggle = (key: string) => setOpen((current) => (current === key ? null : key));

  return (
    <div className={cn("flex min-h-0 flex-col rounded-lg border border-slate-800 bg-slate-900 text-[13px] text-slate-200", className)}>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <div className="flex h-7 items-center px-1.5">
          <Heading>Linked code</Heading>
        </div>
        {shared.length === 0 ? (
          <p className="px-1.5 pb-2 text-xs text-slate-400">
            Nothing is linked yet. Linked code is kept the same wherever it appears: edit one copy and the others follow.
          </p>
        ) : (
          shared.map((group) => (
            <SharedCard
              key={group.name}
              doc={doc}
              group={group}
              open={open === `s/${group.name}`}
              onToggle={() => toggle(`s/${group.name}`)}
              onApply={onApply}
              onJump={onJump}
            />
          ))
        )}

        <div className="mt-2 flex h-7 items-center gap-2 px-1.5">
          <Heading>Same code on several pages</Heading>
          {linkable.length > 0 && (
            <Btn
              className="ml-auto"
              tone="quiet"
              title="Links every event that is the same on its pages and has two or more lines"
              onClick={() => {
                const result = linkAllIdentical(doc);
                const count = result.linked.length;
                onApply(result.doc, `Link ${count} event${count === 1 ? "" : "s"} that ${count === 1 ? "is" : "are"} the same on several pages`);
              }}
            >
              <Link2 /> Link all of 2+ lines ({linkable.length})
            </Btn>
          )}
        </div>
        {twins.length === 0 ? (
          <p className="px-1.5 pb-1 text-xs text-slate-400">
            No event repeats on another page under the same component name.
          </p>
        ) : (
          twins.map((group) => (
            <TwinCard
              key={group.key}
              doc={doc}
              group={group}
              open={open === `t/${group.key}`}
              onToggle={() => toggle(`t/${group.key}`)}
              onApply={onApply}
              onJump={onJump}
            />
          ))
        )}
      </div>
    </div>
  );
}
