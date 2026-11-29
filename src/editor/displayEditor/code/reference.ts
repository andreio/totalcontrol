// The Nextion language as data: instructions, system variables and constants
// with a one-line description each. Taken from the Nextion Instruction Set
// (sections 3 to 6) as of editor 1.68.2; reworded to fit one line.

export type ReferenceEntry = {
  name: string;
  /** How it is written, e.g. "covx <src>,<dest>,<length>,<format>". */
  usage: string;
  description: string;
};

/** Words that shape control flow rather than do something. */
export const KEYWORDS: ReferenceEntry[] = [
  { name: "if", usage: "if(<condition>)", description: "Run the block in { } when the condition holds. The { goes on its own line; write }else with no space." },
  { name: "else", usage: "}else", description: "The block to run when the if condition does not hold. Also }else if(<condition>)." },
  { name: "while", usage: "while(<condition>)", description: "Repeat the block in { } as long as the condition holds." },
  { name: "for", usage: "for(<init>;<condition>;<step>)", description: "Run init, then repeat the block and the step as long as the condition holds." },
  { name: "goto", usage: "goto <label>", description: "Jump to the line \"label:\" in the same event." },
  { name: "return", usage: "return", description: "End this event (or macro) here." },
  { name: "call", usage: "call <macro>", description: "Run a macro (a global event from the Macros tab)." },
  { name: "int", usage: "int <name>[=<value>][,<name>...]", description: "Declare global 32-bit integers. Only in Program.s." },
];

export const INSTRUCTIONS: ReferenceEntry[] = [
  // Section 3: operational
  { name: "page", usage: "page <page>", description: "Leave the current page and load another, by name or number." },
  { name: "ref", usage: "ref <component>", description: "Redraw a component and bring it to the front. ref 0 redraws the whole page." },
  { name: "click", usage: "click <component>,<event>", description: "Run a component's touch event: 1 press, 0 release. Current page only." },
  { name: "ref_stop", usage: "ref_stop", description: "Stop redrawing the waveform for each added point, until ref_star." },
  { name: "ref_star", usage: "ref_star", description: "Resume redrawing the waveform for each added point." },
  { name: "get", usage: "get <attribute>", description: "Send an attribute or constant over serial (0x70 text, 0x71 number)." },
  { name: "sendme", usage: "sendme", description: "Send the current page number over serial (0x66)." },
  { name: "covx", usage: "covx <src>,<dest>,<length>,<format>", description: "Convert number to text or text to number. Format 0 integer, 1 with commas, 2 hex; length 0 is automatic." },
  { name: "cov", usage: "cov <src>,<dest>,<length>", description: "Deprecated, use covx. Convert number to text or text to number." },
  { name: "touch_j", usage: "touch_j", description: "Recalibrate a resistive touch panel, then restart." },
  { name: "substr", usage: "substr <src>,<dest>,<start>,<count>", description: "Copy count characters of a text, from position start (0 is the first)." },
  { name: "vis", usage: "vis <component>,<state>", description: "Hide (0) or show (1) a component on the current page. 255 means all." },
  { name: "tsw", usage: "tsw <component>,<state>", description: "Disable (0) or enable (1) a component's touch events. 255 means all." },
  { name: "com_stop", usage: "com_stop", description: "Stop running instructions that arrive over serial; they wait in the buffer." },
  { name: "com_star", usage: "com_star", description: "Run the waiting serial instructions and carry on as usual." },
  { name: "randset", usage: "randset <min>,<max>", description: "Set the range of the rand system variable." },
  { name: "code_c", usage: "code_c", description: "Empty the serial instruction buffer without running it." },
  { name: "prints", usage: "prints <attribute>,<length>", description: "Send the raw bytes of an attribute or constant over serial. Length 0 sends all." },
  { name: "print", usage: "print <attribute>", description: "Deprecated, use prints. Send the raw bytes of an attribute or constant." },
  { name: "printh", usage: "printh <hex> <hex> ...", description: "Send raw bytes over serial, written as hex pairs separated by spaces." },
  { name: "add", usage: "add <waveform id>,<channel>,<value>", description: "Add one value (0 to 255) to a waveform channel." },
  { name: "addt", usage: "addt <waveform id>,<channel>,<count>", description: "Take count raw bytes from serial into a waveform channel." },
  { name: "cle", usage: "cle <waveform id>,<channel>", description: "Clear a waveform channel. Channel 255 clears all." },
  { name: "rest", usage: "rest", description: "Restart the display." },
  { name: "doevents", usage: "doevents", description: "Redraw the screen and take in serial data now. For use inside long loops." },
  { name: "strlen", usage: "strlen <text>,<number>", description: "Put the length of a text, in characters, into a number." },
  { name: "btlen", usage: "btlen <text>,<number>", description: "Put the length of a text, in bytes, into a number." },
  { name: "wepo", usage: "wepo <attribute>,<address>", description: "Write a value or text to the EEPROM (addresses 0 to 1023)." },
  { name: "repo", usage: "repo <attribute>,<address>", description: "Read a value or text from the EEPROM." },
  { name: "wept", usage: "wept <address>,<count>", description: "Store count raw bytes from serial in the EEPROM." },
  { name: "rept", usage: "rept <address>,<count>", description: "Send count bytes of the EEPROM over serial." },
  { name: "cfgpio", usage: "cfgpio <io>,<mode>,<component>", description: "Set up a GPIO pin. Mode 0 pull-up input, 1 bound to a component, 2 output, 3 PWM, 4 open drain." },
  { name: "ucopy", usage: "ucopy <attribute>,<srcstart>,<length>,<deststart>", description: "Copy bytes from the serial buffer. Only while recmod=1." },
  { name: "move", usage: "move <component>,<x1>,<y1>,<x2>,<y2>,<priority>,<time>", description: "Slide a component from one position to another in time ms." },
  { name: "play", usage: "play <channel>,<resource>,<loop>", description: "Play an audio resource on channel 0 or 1. Loop 1 repeats it." },
  { name: "twfile", usage: "twfile <path>,<size>", description: "Receive a file over serial into \"ram/...\" or \"sd0/...\"." },
  { name: "delfile", usage: "delfile <path>", description: "Delete a file in ram/ or sd0/." },
  { name: "refile", usage: "refile <old path>,<new path>", description: "Rename a file in ram/ or sd0/." },
  { name: "findfile", usage: "findfile <path>,<number>", description: "Put 1 into the number if the file exists, 0 if not." },
  { name: "rdfile", usage: "rdfile <path>,<offset>,<count>,<crc>", description: "Send part of a file over serial. Count 0 sends its size. CRC 0 none, 1 Modbus, 10 CRC32." },
  { name: "setlayer", usage: "setlayer <component>,<above>", description: "Put a component on the layer above another. 255 puts it on top." },
  { name: "newdir", usage: "newdir <dir>", description: "Create a directory. The name ends with /." },
  { name: "deldir", usage: "deldir <dir>", description: "Remove a directory. The name ends with /." },
  { name: "redir", usage: "redir <old dir>,<new dir>", description: "Rename a directory. Names end with /." },
  { name: "finddir", usage: "finddir <dir>,<number>", description: "Put 1 into the number if the directory exists, 0 if not." },
  { name: "udelete", usage: "udelete <count>", description: "Drop count bytes from the start of the serial buffer. Only while recmod=1." },
  { name: "crcrest", usage: "crcrest <type>,<initial>", description: "Start a CRC. Type must be 1 (Modbus CRC16); initial is usually 0xFFFF." },
  { name: "crcputs", usage: "crcputs <attribute>,<length>", description: "Add an attribute or constant to the CRC. Length 0 is automatic." },
  { name: "crcputh", usage: "crcputh <hex> <hex> ...", description: "Add bytes, written as hex pairs separated by spaces, to the CRC." },
  { name: "crcputu", usage: "crcputu <start>,<count>", description: "Add bytes of the serial buffer to the CRC. Only while recmod=1." },
  { name: "spstr", usage: "spstr <src>,<dest>,<key>,<index>", description: "Split a text at the key and keep the part at index (0 is the first)." },
  { name: "newfile", usage: "newfile <path>,<size>", description: "Create a file in ram/ or sd0/ and reserve its size." },
  // Section 4: drawing
  { name: "cls", usage: "cls <colour>", description: "Clear the screen to a colour." },
  { name: "pic", usage: "pic <x>,<y>,<picture>", description: "Draw a picture with its top left corner at x,y." },
  { name: "picq", usage: "picq <x>,<y>,<w>,<h>,<picture>", description: "Draw the same area of a full-screen picture into that area." },
  { name: "xpic", usage: "xpic <x>,<y>,<w>,<h>,<srcx>,<srcy>,<picture>", description: "Draw an area of a picture at x,y." },
  { name: "xstr", usage: "xstr <x>,<y>,<w>,<h>,<font>,<pco>,<bco>,<xcen>,<ycen>,<sta>,<text>", description: "Draw text in an area. sta 0 crop picture, 1 solid colour, 2 picture, 3 none." },
  { name: "fill", usage: "fill <x>,<y>,<w>,<h>,<colour>", description: "Fill an area with a colour." },
  { name: "line", usage: "line <x1>,<y1>,<x2>,<y2>,<colour>", description: "Draw a line." },
  { name: "draw", usage: "draw <x1>,<y1>,<x2>,<y2>,<colour>", description: "Draw the outline of a rectangle." },
  { name: "cir", usage: "cir <x>,<y>,<radius>,<colour>", description: "Draw the outline of a circle." },
  { name: "cirs", usage: "cirs <x>,<y>,<radius>,<colour>", description: "Draw a filled circle." },
];

const numbered = (
  prefix: string,
  from: number,
  to: number,
  describe: (n: number) => string
): ReferenceEntry[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    name: `${prefix}${from + i}`,
    usage: `${prefix}${from + i}`,
    description: describe(from + i),
  }));

const RTC = ["year (2000 to 2099)", "month (1 to 12)", "day (1 to 31)", "hour (0 to 23)", "minute (0 to 59)", "second (0 to 59)", "day of the week (0 Sunday to 6 Saturday), read-only"];
const EQ = ["31 Hz", "62 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"];
const TOUCH = ["x while pressed, else 0", "y while pressed, else 0", "the last x", "the last y"];

export const SYSTEM_VARIABLES: ReferenceEntry[] = [
  { name: "dp", usage: "dp", description: "The number of the page being shown. Writing it changes page." },
  { name: "dim", usage: "dim=<0-100>", description: "Backlight level in percent, until the next restart." },
  { name: "dims", usage: "dims=<0-100>", description: "Backlight level in percent, kept as the power-on default." },
  { name: "baud", usage: "baud=<rate>", description: "Serial speed, until the next restart." },
  { name: "bauds", usage: "bauds=<rate>", description: "Serial speed, kept as the power-on default." },
  { name: "spax", usage: "spax=<pixels>", description: "Extra space between characters drawn by xstr." },
  { name: "spay", usage: "spay=<pixels>", description: "Extra space between lines drawn by xstr." },
  { name: "thc", usage: "thc=<colour>", description: "Brush colour for touch drawing." },
  { name: "thdra", usage: "thdra=<0|1>", description: "Touch drawing on (1) or off (0)." },
  { name: "ussp", usage: "ussp=<seconds>", description: "Sleep after this long without serial data (3 to 65535, 0 off)." },
  { name: "thsp", usage: "thsp=<seconds>", description: "Sleep after this long without a touch (3 to 65535, 0 off)." },
  { name: "thup", usage: "thup=<0|1>", description: "Wake from sleep on touch (1) or not (0)." },
  { name: "sendxy", usage: "sendxy=<0|1>", description: "Send touch coordinates over serial (0x67, 0x68) while 1." },
  { name: "delay", usage: "delay=<ms>", description: "Pause the code for this many milliseconds (up to 65535)." },
  { name: "sleep", usage: "sleep=<0|1>", description: "Enter (1) or leave (0) sleep mode." },
  { name: "bkcmd", usage: "bkcmd=<0-3>", description: "Which results of serial instructions are reported: 0 none, 1 success, 2 failure, 3 all." },
  { name: "rand", usage: "rand", description: "A new random number each time it is read. Range set by randset." },
  ...numbered("sys", 0, 2, () => "A global 32-bit integer for any use."),
  { name: "wup", usage: "wup=<page>", description: "The page to load on waking from sleep. 255 keeps the current page." },
  { name: "usup", usage: "usup=<0|1>", description: "Wake from sleep on serial data (1) or not (0)." },
  ...numbered("rtc", 0, 6, (n) => `Clock: ${RTC[n]}.`),
  ...numbered("pio", 0, 7, (n) => `GPIO pin ${n}, 0 or 1. Set its mode with cfgpio.`),
  ...numbered("pwm", 4, 7, (n) => `PWM duty of pin ${n} in percent.`),
  { name: "pwmf", usage: "pwmf=<Hz>", description: "PWM frequency for all PWM pins (1 to 65535 Hz)." },
  { name: "addr", usage: "addr=<address>", description: "Two-byte address mode: 0 off, or 256 to 2815. Kept across restarts." },
  ...numbered("tch", 0, 3, (n) => `Touch position: ${TOUCH[n]}. Read-only.`),
  { name: "recmod", usage: "recmod=<0|1>", description: "Serial handling: 0 instructions as usual, 1 your code reads the buffer (u[], usize)." },
  { name: "usize", usage: "usize", description: "Bytes waiting in the serial buffer. Only while recmod=1." },
  { name: "u", usage: "u[<index>]", description: "A byte of the serial buffer. Only while recmod=1." },
  { name: "p", usage: "p[<page>].b[<id>].<attribute>", description: "Pages by number: p[dp] is the page being shown." },
  { name: "b", usage: "b[<id>].<attribute>", description: "Components of a page by id." },
  { name: "eql", usage: "eql=<0-15>", description: "Equaliser, bass (31 to 125 Hz). 7 is flat." },
  { name: "eqm", usage: "eqm=<0-15>", description: "Equaliser, midrange (250 Hz to 2 kHz). 7 is flat." },
  { name: "eqh", usage: "eqh=<0-15>", description: "Equaliser, treble (4 to 16 kHz). 7 is flat." },
  ...numbered("eq", 0, 9, (n) => `Equaliser band ${EQ[n]} (0 to 15, 7 is flat).`),
  { name: "volume", usage: "volume=<0-100>", description: "Audio volume. Kept across restarts." },
  ...numbered("audio", 0, 1, (n) => `Audio channel ${n}: 0 stop, 1 resume, 2 pause.`),
  { name: "crcval", usage: "crcval", description: "The CRC accumulated so far. Read-only." },
  { name: "lowpower", usage: "lowpower=<0|1>", description: "Deep sleep on sleep=1 (Discovery series)." },
  { name: "appid", usage: "appid=<value>", description: "A 32-bit value kept across restarts. Write rarely: writes are limited." },
];

export const CONSTANTS: (ReferenceEntry & { value: number })[] = [
  { name: "BLACK", value: 0 },
  { name: "BLUE", value: 31 },
  { name: "BROWN", value: 48192 },
  { name: "GREEN", value: 2016 },
  { name: "YELLOW", value: 65504 },
  { name: "RED", value: 63488 },
  { name: "GRAY", value: 33840 },
  { name: "WHITE", value: 65535 },
].map((c) => ({ ...c, usage: c.name, description: `Colour constant, ${c.value}.` }));

/** What common component attributes mean. Attributes not listed still complete, without a description. */
export const ATTRIBUTE_NOTES: Record<string, string> = {
  type: "Component type code. Read-only.",
  id: "Position of the component in its page. Read-only.",
  vscope: "0 local (only while its page is shown), 1 global.",
  x: "Left edge.",
  y: "Top edge.",
  w: "Width.",
  h: "Height.",
  txt: "Text.",
  txt_maxl: "Bytes reserved for the text. Read-only.",
  val: "Value.",
  font: "Font number.",
  bco: "Background colour (RGB565).",
  bco2: "Background colour while pressed.",
  pco: "Text colour (RGB565).",
  pco2: "Text colour while pressed.",
  pic: "Picture number.",
  pic2: "Picture number while pressed.",
  picc: "Crop picture number.",
  picc2: "Crop picture number while pressed.",
  xcen: "Horizontal alignment: 0 left, 1 centre, 2 right.",
  ycen: "Vertical alignment: 0 top, 1 centre, 2 bottom.",
  sta: "Background: crop picture, solid colour or picture.",
  aph: "Opacity, 0 to 127.",
  tim: "Timer interval in ms.",
  en: "Timer running (1) or stopped (0).",
  pw: "Show characters (0) or hide them as a password (1).",
  isbr: "Wrap text onto several lines (1).",
  spax: "Space between characters.",
  spay: "Space between lines.",
  borderc: "Border colour.",
  borderw: "Border width.",
  drag: "Can be dragged (1).",
  effect: "Load effect.",
  key: "Keyboard page bound to this component.",
};

const names = (entries: ReferenceEntry[]) => new Set(entries.map((e) => e.name));

export const KEYWORD_NAMES: ReadonlySet<string> = names(KEYWORDS);
export const INSTRUCTION_NAMES: ReadonlySet<string> = names(INSTRUCTIONS);
export const SYSTEM_VARIABLE_NAMES: ReadonlySet<string> = names(SYSTEM_VARIABLES);
export const CONSTANT_NAMES: ReadonlySet<string> = names(CONSTANTS);

/** Instructions whose parameters are hex pairs separated by spaces. */
export const HEX_INSTRUCTIONS: ReadonlySet<string> = new Set(["printh", "crcputh"]);

/** Instructions that take a bare component name of the current page as a parameter. */
export const COMPONENT_INSTRUCTIONS: ReadonlySet<string> = new Set([
  "ref", "click", "vis", "tsw", "move", "setlayer", "cfgpio",
]);
