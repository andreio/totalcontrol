import { createContext, useContext } from "react";

/** The standalone editor has its own layout; the embedded Total Control pane stays compact. */
export const StandaloneEditor = createContext(false);
export const useStandaloneEditor = () => useContext(StandaloneEditor);

/** Quiet colour cues shared by the signal path and the open block. */
export const blockColour = (id: string) => ({
  drop: "#d9847a", gate: "#91a7af", wah: "#c6ad78", comp: "#c6ad78", drive: "#df976e",
  preeq: "#b3a0c5", nam: "#ed7a6a", cab: "#d3a779", posteq: "#b3a0c5",
  chorus: "#88b6c3", flanger: "#88b6c3", tri: "#88b6c3", mod: "#c2af80", dbl: "#9eb8ca",
  room: "#98bcae", loop: "#a5ada6", delay: "#b5bd87", reverb: "#b5a2c6",
} as Record<string, string>)[id] ?? "#b5b4b0";
