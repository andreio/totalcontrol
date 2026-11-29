import React from "react";
import {
  CopyCheck,
  CopyPlus,
  Ellipsis,
  FileCode2,
  Hash,
  Images,
  Link2,
  Search,
  Keyboard,
  Palette,
  PenLine,
  Plus,
  Route,
  Trash2,
  Workflow,
  LucideIcon,
  PanelTop,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Catalog, DisplayPage, DisplayProject } from "../api";
import { layoutsOf } from "../blocks/layout";
import { themeOf } from "../blocks/storage";
import { isKeyboardPageName } from "../code/rename";
import { BLANK_TEMPLATE, Doc, isPendingTemplate } from "../document";
import { FontProvider, PictureImages } from "../render";
import { View } from "../useDisplayEditor";
import { Structure, STRUCTURE_OFF_REASON } from "./actions";
import { InlineName } from "./inlineName";
import { PageThumb } from "./pageThumb";
import { useReorder } from "./useReorder";

export type Problems = { pages: number[]; program: number; macros: number };

type Props = {
  project: DisplayProject;
  doc: Doc;
  /** The pages as they are to be drawn, where that differs (blocks whose pictures are not made yet). */
  drawn?: DisplayPage[];
  images: PictureImages;
  fontProvider?: FontProvider;
  view: View;
  pageIndex: number;
  problems: Problems;
  structure: Structure;
  catalog: Catalog | null;
  onSelectPage: (index: number) => void;
  onView: (view: View) => void;
  onAddPage: (template: string) => void;
  onDuplicatePage: (index: number) => void;
  onDeletePage: (index: number) => void;
  onMovePage: (from: number, before: number) => void;
  onRenamePage: (index: number, name: string) => void;
  /** Why the page at `index` can't be called `name`, or null; also says when it can't be renamed at all. */
  pageNameProblem?: (index: number, name: string) => string | null;
  className?: string;
  style?: React.CSSProperties;
};

export const SectionHeading = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <h2 className={cn("text-[11px] font-medium uppercase tracking-wide text-slate-500", className)}>
    {children}
  </h2>
);

export const ProblemDot = ({ count }: { count: number }) =>
  count > 0 ? (
    <Tip label={`${count} code problem${count === 1 ? "" : "s"}`}>
      <span data-problems={count} className="size-1.5 shrink-0 rounded-full bg-red-400" />
    </Tip>
  ) : null;

const iconButton =
  "flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-700 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-40";

const ProjectRow = ({
  icon: Icon,
  label,
  meta,
  problems = 0,
  active,
  onClick,
  name,
}: {
  icon: LucideIcon;
  label: string;
  meta?: string;
  problems?: number;
  active: boolean;
  onClick: () => void;
  name: string;
}) => (
  <button
    data-nav={name}
    onClick={onClick}
    className={cn(
      "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
      active ? "bg-sky-500/15 text-sky-100" : "text-slate-300 hover:bg-slate-800"
    )}
  >
    <Icon className={cn("size-4 shrink-0", active ? "text-sky-300" : "text-slate-500")} />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    <ProblemDot count={problems} />
    {meta && <span className="shrink-0 text-xs tabular-nums text-slate-500">{meta}</span>}
  </button>
);

/** The project's structure: its pages, then its code and its assets. */
export const Navigator = ({
  project,
  doc,
  drawn,
  images,
  fontProvider,
  view,
  pageIndex,
  problems,
  structure,
  catalog,
  onSelectPage,
  onView,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onRenamePage,
  pageNameProblem,
  className,
  style,
}: Props) => {
  const [renaming, setRenaming] = React.useState<number | null>(null);
  const off = structure === "off";
  const reorder = useReorder(onMovePage, !off && renaming === null);

  // A page shown from elsewhere (a search result, the command palette) may be out of sight in a long list.
  React.useEffect(() => {
    if (view !== "page") return;
    reorder.containerRef.current
      ?.querySelector('[data-page-row][data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another page is shown
  }, [pageIndex, view]);
  const templates = catalog?.pages.filter((t) => t.template !== BLANK_TEMPLATE) ?? [];

  return (
    <section
      data-navigator
      className={cn("flex min-h-0 flex-col rounded-lg border border-slate-800 bg-slate-900", className)}
      style={style}
    >
      <header className="flex h-9 shrink-0 items-center justify-between pl-3 pr-1.5">
        <SectionHeading>Pages</SectionHeading>
        {off ? (
          <Tip label={STRUCTURE_OFF_REASON}>
            <span>
              <button className={iconButton} disabled aria-label="Add a page">
                <Plus className="size-4" />
              </button>
            </span>
          </Tip>
        ) : (
          <DropdownMenu>
            <Tip label="Add a page">
              <DropdownMenuTrigger className={iconButton} aria-label="Add a page" data-action="add-page">
                <Plus className="size-4" />
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem data-template={BLANK_TEMPLATE} onSelect={() => onAddPage(BLANK_TEMPLATE)}>
                <PanelTop /> Blank page
              </DropdownMenuItem>
              {templates.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Nextion's own pages</DropdownMenuLabel>
                  {templates.map((template) => {
                    // These pages go by their own name, so a project holds each one once.
                    const there = doc.pages.some((page) => page.name === template.template);
                    return (
                      <DropdownMenuItem
                        key={template.template}
                        data-template={template.template}
                        disabled={there}
                        onSelect={() => onAddPage(template.template)}
                      >
                        <Keyboard /> {template.label}
                        {there && <span className="ml-auto pl-3 text-[11px] text-slate-500">in the project</span>}
                      </DropdownMenuItem>
                    );
                  })}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      <div ref={reorder.containerRef} className="relative min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        {doc.pages.map((page, index) => {
          const active = view === "page" && index === pageIndex;
          const others = new Set(doc.pages.filter((_, i) => i !== index).map((p) => p.name));
          // A page waiting to be made, and Nextion's keyboard pages, keep their names.
          const fixedName = isPendingTemplate(page) || isKeyboardPageName(page.name, templates.map((t) => t.template));
          return (
            <div
              key={`${page.key ?? "new"}/${index}`}
              {...reorder.rowProps(index)}
              data-page-row={page.name}
              data-active={active}
              role="button"
              tabIndex={0}
              onClick={() => onSelectPage(index)}
              onDoubleClick={() => !fixedName && setRenaming(index)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.target === event.currentTarget) onSelectPage(index);
              }}
              className={cn(
                "group flex h-11 cursor-default items-center gap-2 rounded-md pl-1.5 pr-1 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                active ? "bg-sky-500/15" : "hover:bg-slate-800",
                reorder.drag?.from === index && "opacity-50"
              )}
            >
              <span className={cn("rounded-[4px] p-px", active && "ring-1 ring-sky-400")}>
                <PageThumb project={project} page={drawn?.[index] ?? page} images={images} fontProvider={fontProvider} width={56} />
              </span>
              <span className="w-3 shrink-0 text-right text-[11px] tabular-nums text-slate-500">{index}</span>
              {renaming === index ? (
                <InlineName
                  value={page.name}
                  others={others}
                  validate={pageNameProblem && ((name) => pageNameProblem(index, name))}
                  onCommit={(name) => onRenamePage(index, name)}
                  onDone={() => setRenaming(null)}
                />
              ) : (
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px]",
                    active ? "font-medium text-sky-100" : "text-slate-200"
                  )}
                >
                  {page.name}
                  {page.key == null && <span className="ml-1.5 text-[11px] font-normal text-sky-300">new</span>}
                </span>
              )}
              <ProblemDot count={problems.pages[index] ?? 0} />
              <DropdownMenu>
                <DropdownMenuTrigger
                  data-no-drag
                  data-page-menu={page.name}
                  aria-label={`Page ${page.name}: more`}
                  onClick={(event) => event.stopPropagation()}
                  className={cn(iconButton, "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100")}
                >
                  <Ellipsis className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" onClick={(event) => event.stopPropagation()}>
                  <DropdownMenuItem disabled={fixedName} data-page-action="rename" onSelect={() => setTimeout(() => setRenaming(index), 0)}>
                    <PenLine /> Rename
                    {fixedName && !isPendingTemplate(page) && (
                      <span className="ml-auto pl-3 text-[11px] text-slate-500">found by its name</span>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={off} data-page-action="duplicate" onSelect={() => onDuplicatePage(index)}>
                    <CopyPlus /> Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    danger
                    data-page-action="delete"
                    disabled={off || doc.pages.length <= 1}
                    onSelect={() => onDeletePage(index)}
                  >
                    <Trash2 className="!text-red-400" /> Delete page
                  </DropdownMenuItem>
                  {off && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="max-w-56 normal-case tracking-normal">
                        {STRUCTURE_OFF_REASON}
                      </DropdownMenuLabel>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
        {reorder.drag && (
          <span
            className="pointer-events-none absolute inset-x-1.5 h-0.5 -translate-y-px rounded bg-sky-400"
            style={{ top: reorder.drag.top }}
          />
        )}
      </div>

      <div className="shrink-0 border-t border-slate-800 p-1.5">
        <SectionHeading className="px-1.5 pb-1 pt-1">Behaviour and assets</SectionHeading>
        {doc.macros && (
          <ProjectRow
            name="macros"
            icon={Workflow}
            label="Macros"
            meta={String(doc.macros.length)}
            problems={problems.macros}
            active={view === "macros"}
            onClick={() => onView("macros")}
          />
        )}
        <ProjectRow
          name="program"
          icon={FileCode2}
          label="Startup script"
          problems={problems.program}
          active={view === "program"}
          onClick={() => onView("program")}
        />
        <ProjectRow
          name="flow"
          icon={Route}
          label="Flow"
          active={view === "flow"}
          onClick={() => onView("flow")}
        />
        <ProjectRow
          name="theme"
          icon={Palette}
          label="Theme"
          meta={themeOf(doc)?.name}
          active={view === "theme"}
          onClick={() => onView("theme")}
        />
        <ProjectRow
          name="layouts"
          icon={CopyCheck}
          label="Shared layout"
          meta={layoutsOf(doc).length > 0 ? String(layoutsOf(doc).length) : undefined}
          active={view === "layouts"}
          onClick={() => onView("layouts")}
        />
        <ProjectRow
          name="search"
          icon={Search}
          label="Search all code"
          active={view === "search"}
          onClick={() => onView("search")}
        />
        <ProjectRow
          name="linked"
          icon={Link2}
          label="Repeated code"
          active={view === "linked"}
          onClick={() => onView("linked")}
        />
        <ProjectRow
          name="assets"
          icon={Images}
          label="Pictures and fonts"
          meta={`${project.pictures.length} · ${project.fonts.length}`}
          active={view === "assets"}
          onClick={() => onView("assets")}
        />
        <ProjectRow
          name="ids"
          icon={Hash}
          label="Ids"
          active={view === "ids"}
          onClick={() => onView("ids")}
        />
      </div>
    </section>
  );
};
