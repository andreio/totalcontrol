// The right-hand panel of the Display pane. The work is done by the
// inspector in ./inspector; this file keeps the name the pane mounts.

import { Inspector, InspectorProps } from "./inspector/inspector";

export type PropertyPanelProps = InspectorProps;

/**
 * Shows and edits the selected component (or several, through `components`).
 * Edits come out as `onChange(values, key)` per attribute, `onEventChange`
 * for code, and `onEditEnd()` when an undo step is complete.
 */
export const PropertyPanel = (props: PropertyPanelProps) => <Inspector {...props} />;
