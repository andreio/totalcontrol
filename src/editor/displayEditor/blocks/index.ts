// The block engine: the model of a block, how it is stored in the project,
// and how it translates to and from Nextion's built-in components. No UI and
// no drawing here; see README.md for every function with an example.

export * from "./types";
export {
  BLOCK_NAME,
  LINE_LIMIT,
  genBody,
  genRegions,
  markerLines,
  normalSpec,
  readPageBlocks,
  readProjectBlocks,
  removeGen,
  setGen,
  setTheme,
  stableJson,
  themeOf,
  updatePageBlocks,
  userCode,
  writePageBlocks,
  writeProjectBlocks,
} from "./storage";
export type { GenRegion } from "./storage";
export {
  KIND_TRAITS,
  MIN_SIDE,
  SENDKEY,
  TRANSLATED_KINDS,
  artRequest,
  blockRect,
  effectiveArt,
  hasLitState,
  instancesOf,
  isPattern,
  keyboardPage,
  lookOf,
  mainRole,
  ownStates,
  partNames,
  pickFont,
  pictureId,
  planInstance,
  repeatRect,
  reportOf,
  shapeParts,
  sheetState,
} from "./plan";
export type { GenPlan, KindTraits, PartPlan, PictureRef, PlanEnv } from "./plan";
export { DEFAULT_BLINK, blinkCode, parseBlink, sameCode } from "./blink";
export type { BlinkTarget } from "./blink";
export {
  addBlock,
  blinkTargets,
  blockNameProblem,
  blockOfComponent,
  checkBlink,
  checkBlock,
  checkPage,
  deleteBlock,
  findBlock,
  freeIdsOf,
  instanceRects,
  moveBlock,
  pageBlocksOf,
  regenerateBlink,
  regenerateBlock,
  setBlink,
  setPictureIds,
  settleRecords,
  stateAttribute,
  updateBlock,
  withoutGenerated,
} from "./blocks";
export type { ApplyOptions, BlockStatus, DeleteOptions, Difference, PictureIds, UpdateOptions } from "./blocks";
export { blockRenameProblem, firmwareNamings, renameBlock, repeaterName, toRepeater, toSingle } from "./rename";
export type { BlockRename, FirmwareNaming } from "./rename";
export { clipCount, clipOf, clipRects, freshSpec, onScreen, pasteClip } from "./clipboard";
export type { BlockClip, ClippedBlock, Pasted } from "./clipboard";
export { renumberPictures } from "./renumber";
export { adoptBlink, adoptBlock, adoptPage, suggestBlocks, wrapSpec } from "./adopt";
export type { BlinkSuggestion, PageSuggestions, Suggestion } from "./adopt";
export {
  addShared,
  addSharedBlock,
  layoutOfPage,
  layoutStatus,
  layoutsOf,
  propagateLayouts,
  removeShared,
  setLayout,
  suggestLayouts,
  syncLayout,
} from "./layout";
export type { LayoutStatus, SharedSlot } from "./layout";
export { blockInterface, interfaceByComponent, pageInterface } from "./firmware";
export type { InterfaceLine, PageInterface } from "./firmware";
export { applyPictureIds, blockDrawings, materialise, planPictures } from "./materialise";
export type {
  BlockDrawing,
  DrawOp,
  Materialised,
  PictureIo,
  PictureJob,
  PicturePlan,
  PictureResults,
  RenderedPicture,
} from "./materialise";
export { canvasRenderer } from "./renderer";
export type { CanvasRendererOptions } from "./renderer";
export { assertIdsStable, idViolations, pictureIdViolations } from "./ids";
export type { IdAllowance, IdViolation, PictureIdPlan } from "./ids";
