// The id map: every page, component and picture id, what the firmware calls
// each and does with it, and their export as C enums.
export { IdMap } from "./IdMap";
export { cEnums, cIdentifier, changedIds, cPictureName, idPages, idPictures, snapshotIds } from "./ids";
export type { EnumOptions, IdPage, IdRow, IdSnapshot, PictureRow } from "./ids";
export { firmwareFacts, namePattern } from "./firmware";
export type { ComponentFacts, FirmwareFacts, Mismatch, PageFacts, SetFact, TouchFact } from "./firmware";
