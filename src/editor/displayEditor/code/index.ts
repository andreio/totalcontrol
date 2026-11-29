// The code tools of the Display pane, in one place for the shell and the
// inspector to import from. The editor itself is ../codeEditor.

export type {
  CodeContext,
  CodeDoc,
  CodePlace,
  CodeUnit,
  EventPlace,
  MacroPlace,
  ProgramPlace,
} from "./context";
export { getCode, listCode, placeKey, placeTitle, samePlace, setCode, setCodes } from "./context";

export type { SearchGroup, SearchMatch, SearchOptions, SearchPlace, SearchResult, ReplaceChange } from "./search";
export { replaceInProject, searchProject } from "./search";
export { ProjectSearch } from "./ProjectSearch";
export type { ReplaceSummary } from "./ProjectSearch";

export type { SharedBlock, SharedCopy, SharedGroup } from "./shared";
export {
  linkPlaces,
  parseShared,
  propagatedBlocks,
  propagateShared,
  resolveShared,
  sharedGroups,
  sharedNameProblem,
  unlinkShared,
} from "./shared";

export type { TwinGroup, TwinMember, TwinVersion } from "./twins";
export {
  applyVersion,
  findTwinGroups,
  linkAllIdentical,
  linkTwins,
  suggestSharedName,
  twinsOf,
} from "./twins";
export { LinkedCodePanel, SharedCard, TwinCard } from "./LinkedCode";

export type { ExtractAnalysis, ExtractOptions, ExtractResult, LineRange, LocalUse, Qualify } from "./extract";
export { analyseExtract, extractToMacro, extractTwinsToMacro, suggestMacroName } from "./extract";
export { ExtractMacroDialog } from "./ExtractMacroDialog";
export { EventCodeTools } from "./EventCodeTools";

export type { RenameChange, RenameNote, RenameResult } from "./rename";
export { componentNameProblem, isKeyboardPageName, renameComponent } from "./rename";

export type { CompileError, ErrorPlace } from "./compileErrors";
export { compilerMessage, locateCompileError, parseCompileLog } from "./compileErrors";

export type { CompletionItem, CompletionResult } from "./complete";
export { completeAt } from "./complete";
export { SNIPPETS } from "./snippets";
export { INSTRUCTIONS, SYSTEM_VARIABLES, CONSTANTS, KEYWORDS } from "./reference";
