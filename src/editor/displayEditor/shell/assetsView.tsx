import { DisplayProject, ServerStatus } from "../api";
import { AssetChange, AssetsManager } from "../assets";
import { Doc } from "../document";

type Props = {
  project: DisplayProject;
  doc: Doc;
  status: ServerStatus;
  /** The document has unsaved edits. */
  dirty: boolean;
  /** The server changed the project's pictures or fonts; this is the project now. */
  onProjectChanged: (project: DisplayProject, change: AssetChange) => void;
  /** Go to a component, by page and position in the page. */
  onShowComponent: (pageIndex: number, componentIndex: number) => void;
};

/** The stage's "Pictures and fonts" view: the assets manager (../assets). */
export const AssetsView = (props: Props) => <AssetsManager {...props} />;
