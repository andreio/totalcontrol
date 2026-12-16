// Progressive enhancement only. The introduction and editor links work without JavaScript;
// neither the pedal session nor the editor's large bundle is loaded on the landing page.
import { initPreviewMotion } from "./previewMotion";

const previews = initPreviewMotion();
const assets = `${import.meta.env.BASE_URL}images/landing/`;
const tours = {
  amp: {
    heading: "Start with an amp you love.",
    copy: "Make a favourite amp capture the heart of your rig. Pair it with the cabinet that gives it the right weight and bite, then dial in everything from a clean rhythm sound to a singing lead.",
    image: "amp.webp",
    alt: "NAM amp editor with capture selection, gain, master, presence, tone controls and the tone response graph",
    points: ["Your favourite compatible NAM captures", "Your own mono & stereo cabinets", "Familiar controls to shape your tone"],
  },
  drive: {
    heading: "Find the edge. Push it further.",
    copy: "Add a little bite to a clean amp, tighten a heavy riff or lose yourself in fuzz. Twelve drive models, six wahs and compression give you plenty of ways to shape the attack and sustain of every note.",
    image: "drive.webp",
    alt: "Drive block showing a TubeScreamer model and its drive, tone and level knobs",
    points: ["12 flavours of drive, distortion & fuzz", "Six wah voices to explore", "Shape attack, sustain & cleanup"],
  },
  mod: {
    heading: "From a gentle pulse to a deep swirl.",
    copy: "Give a clean part a soft shimmer, set a riff pulsing or send a sustained chord through a slow swirl. Explore tremolo, harmonic tremolo, phaser, Uni-Vibe, chorus, flanging and Rotary.",
    image: "mod.webp",
    alt: "Mod block in Phaser mode with sweep, stages, feedback, mix and position controls",
    points: ["Soft pulses, rhythmic chops & deep sweeps", "Shimmering chorus & sweeping flanger", "Slow swirls or a driven Rotary whirl"],
  },
  space: {
    heading: "Give every note some room.",
    copy: "Thicken a rhythm part with double-tracking, widen a lead with micropitch or let a melody trail into echoes. From intimate rooms to long reverb tails, build a space around your playing.",
    image: "delay.webp",
    alt: "Tape Echo with animated stereo repeats, feedback, heads and wet level controls",
    points: ["Thicker doubles & wide micropitch leads", "Six delay flavours & four reverb styles", "Your own room responses"],
  },
  control: {
    heading: "Make the hardware work your way.",
    copy: "Go from verse to chorus with a preset change, kick in a solo effect or swell into a chord with your expression pedal. Put the changes you use most under your feet and on the knobs.",
    image: "setup.webp",
    alt: "NAMplifire Setup page with footswitch modes, switch assignments and expression settings",
    points: ["Whole sounds or individual stomps by foot", "Hands-free expression & MIDI control", "Save your rig and keep it backed up"],
  },
} as const;

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-tour]"));
const panel = document.querySelector<HTMLElement>("#tour-panel")!;
const image = document.querySelector<HTMLImageElement>("#tour-image")!;
const mobile = window.matchMedia("(max-width: 760px)");
const tablist = document.querySelector<HTMLElement>("[role=tablist]")!;
const orientation = () => tablist.setAttribute("aria-orientation", mobile.matches ? "horizontal" : "vertical");
orientation();
mobile.addEventListener("change", orientation);
function select(tab: HTMLButtonElement) {
  const item = tours[tab.dataset.tour as keyof typeof tours];
  if (!item) return;
  for (const other of tabs) {
    const selected = other === tab;
    other.setAttribute("aria-selected", String(selected));
    other.tabIndex = selected ? 0 : -1;
  }
  panel.setAttribute("aria-labelledby", tab.id);
  document.querySelector("#tour-heading")!.textContent = item.heading;
  document.querySelector("#tour-copy")!.textContent = item.copy;
  image.src = assets + item.image;
  image.alt = item.alt;
  previews.update(image.closest<HTMLButtonElement>("[data-zoom]")!);
  document.querySelector("#tour-points")!.replaceChildren(...item.points.map((point) => {
    const li = document.createElement("li");
    li.textContent = point;
    return li;
  }));
  if (mobile.matches) tablist.scrollTo({ left: tab.offsetLeft - tablist.offsetLeft - 16, behavior: "instant" });
}
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => select(tab));
  tab.addEventListener("keydown", (event) => {
    const next = mobile.matches ? "ArrowRight" : "ArrowDown";
    const previous = mobile.matches ? "ArrowLeft" : "ArrowUp";
    const target = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : event.key === next ? (index + 1) % tabs.length : event.key === previous ? (index - 1 + tabs.length) % tabs.length : null;
    if (target === null) return;
    event.preventDefault();
    select(tabs[target]);
    tabs[target].focus({ preventScroll: true });
  });
}

const menu = document.querySelector<HTMLButtonElement>(".menu-toggle")!;
menu.hidden = false;
menu.addEventListener("click", () => {
  const expanded = menu.getAttribute("aria-expanded") !== "true";
  menu.setAttribute("aria-expanded", String(expanded));
  menu.querySelector("span")!.textContent = expanded ? "−" : "+";
});
function closeMenu() {
  menu.setAttribute("aria-expanded", "false");
  menu.querySelector("span")!.textContent = "+";
}
document.querySelectorAll("#site-nav a").forEach((link) => link.addEventListener("click", closeMenu));
menu.closest("header")!.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") { closeMenu(); menu.focus(); }
});

const dialog = document.querySelector<HTMLDialogElement>("#image-dialog")!;
const dialogImage = document.querySelector<HTMLImageElement>("#dialog-image")!;
let opener: HTMLButtonElement | null = null;
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-zoom]")) {
  button.addEventListener("click", () => {
    const source = button.querySelector("img")!;
    dialogImage.src = source.currentSrc || source.src;
    dialogImage.alt = source.alt;
    opener = button;
    dialog.showModal();
    previews.open(button);
  });
}
dialog.querySelector("button")!.addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  const r = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)) dialog.close();
});
dialog.addEventListener("close", () => {
  previews.close();
  opener?.focus({ preventScroll: true });
});
