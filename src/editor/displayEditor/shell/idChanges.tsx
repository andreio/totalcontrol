import { IdChange } from "../api";

/**
 * Which pages and components get another id, old → new. Shown before
 * anything that moves ids: firmware talking to the display uses these numbers.
 */
export const IdChangeList = ({ changes }: { changes: IdChange[] }) => (
  <div data-id-changes className="mt-3 max-h-56 overflow-y-auto rounded-md border border-slate-800 bg-slate-950">
    <table className="w-full border-separate border-spacing-0 text-left text-xs">
      <thead>
        <tr className="text-slate-500">
          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 font-normal">
            {changes.some((c) => c.component !== null) ? "Component" : "Page"}
          </th>
          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">
            Id now
          </th>
          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">
            Id after
          </th>
        </tr>
      </thead>
      <tbody>
        {changes.map((change) => (
          <tr key={`${change.page}/${change.component}/${change.from}`}>
            <td className="px-2.5 py-1 font-mono text-slate-200">
              {change.component === null ? (
                <>
                  {change.page} <span className="font-sans text-slate-500">page</span>
                </>
              ) : (
                <>
                  <span className="text-slate-500">{change.page}.</span>
                  {change.component}
                </>
              )}
            </td>
            <td className="px-2.5 py-1 text-right tabular-nums text-slate-400">{change.from}</td>
            <td className="px-2.5 py-1 text-right tabular-nums text-amber-200">{change.to}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
