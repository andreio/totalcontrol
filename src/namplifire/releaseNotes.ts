// Rendered into the landing HTML by Vite, in development and production. Keep one
// release-history source, readable without JavaScript and without loading React.
import { CHANGELOG, dateText, grouped } from "../amplifire/changelog.ts";
import { NAM_VERSION } from "../amplifire/firmwareManifest.ts";

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderReleaseNotes(): string {
  const releases = CHANGELOG.map((release, index) => {
    const status = release.unreleased
      ? '<span class="release-status unreleased">Unreleased</span>'
      : `${release.date ? `<time datetime="${escape(release.date)}">${escape(dateText(release.date))}</time>` : ""}${release.version === NAM_VERSION ? '<span class="release-status available">Available</span>' : ""}`;
    const groups = grouped(release).map((group) => `<section class="release-group">
      <h4>${escape(group.heading)}</h4>
      <ul class="release-changes ${group.kind === "feature" ? "release-features" : "release-fixes"}">${group.changes.map((change) => `<li><strong>${escape(change.title)}</strong><p>${escape(change.text)}</p></li>`).join("")}</ul>
    </section>`).join("");
    return `<details class="release"${index === 0 ? " open" : ""}>
      <summary><span class="release-heading"><span class="release-version">${escape(release.version)}</span>${status}</span><span class="release-summary">${escape(release.summary)}</span></summary>
      <div class="release-body"><h3 class="release-body-title">Changes in ${escape(release.version)}</h3>${groups}</div>
    </details>`;
  }).join("\n");
  return `<p class="release-current">Available in the editor’s Firmware tab: <strong>${escape(NAM_VERSION)}</strong>.</p><div class="release-history">${releases}</div>`;
}
