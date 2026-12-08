// What a person who just plugged in an AmpliFIRE can do about an error: the client's and the
// browser's messages (precise, for a developer) as one plain sentence with the next step. ""
// means there is nothing to say (the browser's chooser was closed without a pick).

const RULES: [RegExp, string][] = [
  [/No device selected|NotFoundError|user cancel/i, ""],
  [
    /Atomic's own firmware/,
    "This AmpliFIRE runs Atomic's original firmware. The editor works only with the NAM firmware, which Firmware installs. Nothing was changed on the pedal.",
  ],
  [
    /DSP is silent|does not answer B4|does not answer B5|nothing answers/i,
    "The pedal answers, but its firmware does not: it may still be starting, or it is not the NAM firmware. Wait a few seconds and click Connect again.",
  ],
  [/speaks protocol version/, "The pedal's firmware is of another generation than this editor. Reload the page; if that does not help, the firmware needs an update."],
  [/could not be opened|Failed to open/i, "The browser could not open the pedal. Another program or browser tab may be using it: close that, then click Connect again."],
  [/unplugged|switched off/i, "The pedal was unplugged or switched off. Plug it in and switch it on: it connects by itself."],
  [/stopped answering|no reply|is not connected/i, "The pedal stopped answering. Check the USB cable, switch the pedal off and on, then click Connect again."],
  [/NotAllowedError|SecurityError/i, "The browser did not allow the page to use USB. Allow it, or open the page in Chrome or Edge."],
];

export function plainError(message: string): string {
  for (const [re, text] of RULES) if (re.test(message)) return text;
  return message;
}
