// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * NAM models for the AmpliFIRE's DSP 2, in the browser: what a .nam file is, and the words the
 * pedal stores for one of its models.
 *
 * A port of amplifire-nam's tools/nam_model.py, whose layouts follow hx-stomp-nam's
 * tools/sharc/nam_pack.py (GPL-3.0-or-later). nam_model.py IS THE FORMAT and this file MUST
 * FOLLOW IT: the same words for the same file, and the same text, word for word, for what it
 * says about a file. When nam_model.py changes, change this to match and run
 * tests/amplifire/namModel.test.ts, which compares the two on NeuralAmpModelerCore's example
 * models and on damaged and odd variants of them. Not ported: where the words go in DSP 2's
 * memory (Layout, layout, place, image, cfg, the self-check), which only the DSP 2 program
 * build needs.
 *
 * The words (nam_model.py's docstring has the whole of it), 32 bits each:
 *     0        0x4E414D01: "NAM", format 1
 *     1        channels: 8 (A2-Full) or 3 (A2-Lite)
 *     2        the number of words, this one and the check word included
 *     3, 4     the model's input gain and output gain (floats)
 *     5-7      its name: 12 characters, four a word, the first in the top byte, space-padded
 *     8, 9     the file's input level in dBu and loudness in dB (floats; 0.0 if it has none)
 *     10       bit 0: the file gives an input level; bit 1: a loudness
 *     11, 12   head bias, head scale (floats)
 *     13...    the weights, as the kernel for that channel count reads them
 *     last     the check: s1 = s2 = 0, for every word before it s1 += word, s2 += s1 (mod 2^32)
 *
 * Python semantics. The messages nam_model.py gives are made of Python's own texts (reprs of
 * lists, None, KeyError('config'), TypeError texts), and its checks lean on Python's
 * truthiness, on dict.get raising AttributeError for what is not a dict, on True == 1 and on
 * 6.0 == 6. The small layer below ("Python values") does the same with the values a JSON file
 * gives: it is what makes the messages match, so keep to it rather than to plain JS tests.
 * JSON numbers: Python reads "48000.0" as a float and "48000" as an int, and that shows ("made
 * for 44100.0 Hz", "WaveNet, not A2: 8.0"); JSON.parse cannot tell them apart, so
 * parseNamJson() (Python's json.loads) keeps a whole float as a PyFloat. It also takes NaN and
 * Infinity, as Python does. Use it for anything given to whatNam() and loadNam(); a document
 * from JSON.parse works too, with its whole floats taken for ints.
 *
 * Where it does not match the Python, knowingly:
 * - a file Python's main() stops on with a traceback (contents what() cannot read, a metadata
 *   it cannot make a dict of, a string where a number must be, a number too large for a float)
 *   gives a NamError "<file>: unexpected contents (<the Python exception's repr>)" here, in the
 *   words _a2_channels() uses for the same; analyseNam() says so for that model and goes on;
 * - the text of a JSON syntax error (it follows Python's wording, but no more);
 * - ints beyond 2^53 (doubles here), Unicode digits in a number in a string, and the Unicode
 *   version of what repr() escapes;
 * - an OverflowError from 10 ** x carries macOS's text for ERANGE ("Result too large").
 */

// ------------------------------------------------------------------ constants
const D7 = [1, 3, 7, 17, 41, 101, 239]
export const KERNEL: readonly number[] = Object.freeze([
  ...new Array<number>(14).fill(6),
  15,
  15,
  ...new Array<number>(7).fill(6),
])
export const DILATION: readonly number[] = Object.freeze([...D7, ...D7, 1, 13, ...D7])
export const LAYERS = KERNEL.length
export const HEAD_TAPS = 16
export const SLOPE = 0.01
export const FULL = 8
export const LITE = 3
export const MAGIC = 0x4e414d01 // "NAM", format 1
// dBu (of a sine) at the guitar input that gives +-1.0 after DSP 1's input stage. NOT MEASURED
// YET: nam_model.py says how to.
export const PEDAL_IN_DBU = 12.0
export const TARGET_LOUDNESS = -18.0 // dB, as NAM's plug-in normalises

export class NamError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "NamError"
  }
}

/** One A2 model: its weights (file order) and what its file says. */
export interface NamModel {
  channels: number
  weights: Float64Array
  meta: Record<string, unknown>
  name: string
  sampleRate: number
}

// ------------------------------------------------------------------ Python values
/** A JSON number Python reads as a float though it is whole ("48000.0", "1e3", "-0.0"). */
export class PyFloat {
  readonly value: number
  constructor(value: number) {
    this.value = value
  }
  valueOf(): number {
    return this.value
  }
  toString(): string {
    return floatRepr(this.value)
  }
  toJSON(): number {
    return this.value
  }
}

/** A Python exception, as nam_model.py would see it raised. */
class PyErr extends Error {
  readonly type: string
  readonly pyArgs: readonly unknown[]
  constructor(type: string, ...pyArgs: unknown[]) {
    super(type)
    this.type = type
    this.pyArgs = pyArgs
  }
  repr(): string {
    return `${this.type}(${this.pyArgs.map(repr).join(", ")})`
  }
}

const KEY_ORDER: unique symbol = Symbol("pyKeyOrder")
/** A JSON object. KEY_ORDER: its keys in file order, when JS would put some first. */
interface PyDict {
  [key: string]: unknown
  [KEY_ORDER]?: readonly string[]
}

function hasOwn(d: object, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(d, k)
}

function isDict(x: unknown): x is PyDict {
  return typeof x === "object" && x !== null && !Array.isArray(x) && !(x instanceof PyFloat)
}

function isNone(x: unknown): boolean {
  return x === null || x === undefined
}

function keysOf(d: PyDict): readonly string[] {
  return d[KEY_ORDER] ?? Object.keys(d)
}

function setKey(d: PyDict, k: string, v: unknown): void {
  if (k === "__proto__") Object.defineProperty(d, k, { value: v, writable: true, enumerable: true, configurable: true })
  else d[k] = v
}

function typeName(x: unknown): string {
  if (isNone(x)) return "NoneType"
  if (typeof x === "boolean") return "bool"
  if (typeof x === "number") return Number.isInteger(x) ? "int" : "float"
  if (x instanceof PyFloat) return "float"
  if (typeof x === "string") return "str"
  if (Array.isArray(x)) return "list"
  return typeof x === "object" ? "dict" : typeof x
}

/** The value of a Python int, float or bool; null for anything else. */
function num(x: unknown): number | null {
  if (typeof x === "number") return x
  if (typeof x === "boolean") return x ? 1 : 0
  if (x instanceof PyFloat) return x.value
  return null
}

/** isinstance(x, int): bools are ints. */
function isInt(x: unknown): boolean {
  return typeof x === "boolean" || (typeof x === "number" && Number.isInteger(x))
}

function isFloat(x: unknown): boolean {
  return x instanceof PyFloat || (typeof x === "number" && !Number.isInteger(x))
}

/** A float result: a PyFloat when it is whole, so that it shows as one. */
function asFloat(x: number): number | PyFloat {
  return Number.isInteger(x) ? new PyFloat(x) : x
}

function truthy(x: unknown): boolean {
  if (isNone(x)) return false
  if (typeof x === "boolean") return x
  if (typeof x === "number") return x !== 0 // NaN is true, as in Python
  if (x instanceof PyFloat) return x.value !== 0
  if (typeof x === "string" || Array.isArray(x)) return x.length > 0
  return isDict(x) ? keysOf(x).length > 0 : true
}

/** x.get(key, dflt) */
function get(x: unknown, key: string, dflt: unknown = null): unknown {
  return hasOwn(dictOf(x), key) ? (x as PyDict)[key] : dflt
}

/** x as a dict, or the AttributeError of calling x.get(). */
function dictOf(x: unknown): PyDict {
  if (!isDict(x)) throw new PyErr("AttributeError", `'${typeName(x)}' object has no attribute 'get'`)
  return x
}

/** x[key], key a str */
function item(x: unknown, key: string): unknown {
  if (isDict(x)) {
    if (hasOwn(x, key)) return x[key]
    throw new PyErr("KeyError", key)
  }
  if (Array.isArray(x)) throw new PyErr("TypeError", "list indices must be integers or slices, not str")
  if (typeof x === "string") throw new PyErr("TypeError", "string indices must be integers, not 'str'")
  throw new PyErr("TypeError", `'${typeName(x)}' object is not subscriptable`)
}

/** x[i], i an int */
function at(x: unknown, i: number): unknown {
  if (Array.isArray(x) || typeof x === "string") {
    const s: readonly unknown[] = Array.isArray(x) ? x : Array.from(x)
    const j = i < 0 ? i + s.length : i
    if (j < 0 || j >= s.length) throw new PyErr("IndexError", `${Array.isArray(x) ? "list" : "string"} index out of range`)
    return s[j]
  }
  if (isDict(x)) throw new PyErr("KeyError", i) // a JSON object's keys are all str
  throw new PyErr("TypeError", `'${typeName(x)}' object is not subscriptable`)
}

function len(x: unknown): number {
  if (Array.isArray(x)) return x.length
  if (typeof x === "string") return Array.from(x).length
  if (isDict(x)) return keysOf(x).length
  throw new PyErr("TypeError", `object of type '${typeName(x)}' has no len()`)
}

/** iter(x), all of it: a list's items, a str's characters, a dict's keys */
function iter(x: unknown): readonly unknown[] {
  if (Array.isArray(x)) return x
  if (typeof x === "string") return Array.from(x)
  if (isDict(x)) return keysOf(x)
  throw new PyErr("TypeError", `'${typeName(x)}' object is not iterable`)
}

/** a - b */
function sub(a: unknown, b: unknown): number {
  const x = num(a)
  const y = num(b)
  if (x === null || y === null) {
    throw new PyErr("TypeError", `unsupported operand type(s) for -: '${typeName(a)}' and '${typeName(b)}'`)
  }
  return x - y
}

/** a == b. Inside a list or dict Python compares identical objects as equal before it
 * compares them, and json.loads gives every NaN as the same object: nested NaNs are equal. */
function eq(a: unknown, b: unknown, nested = false): boolean {
  const x = num(a)
  const y = num(b)
  if (x !== null || y !== null) return x !== null && y !== null && (x === y || (nested && Number.isNaN(x) && Number.isNaN(y)))
  if (isNone(a) || isNone(b)) return isNone(a) && isNone(b)
  if (typeof a === "string" || typeof b === "string") return a === b
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => eq(v, b[i], true))
  }
  if (!isDict(a) || !isDict(b)) return a === b
  const ka = keysOf(a)
  return ka.length === keysOf(b).length && ka.every((k) => hasOwn(b, k) && eq(a[k], b[k], true))
}

function hex(n: number, width: number): string {
  return n.toString(16).padStart(width, "0")
}

function intRepr(x: number): string {
  return Math.abs(x) < 1e21 ? String(x === 0 ? 0 : x) : BigInt(x).toString()
}

/** repr() of a float: the shortest digits that read back as it (JS's String() has the same
 * ones), laid out as Python does. */
function floatRepr(x: number): string {
  if (Number.isNaN(x)) return "nan"
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf"
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0"
  const sign = x < 0 ? "-" : ""
  const [mant, ex = "0"] = String(Math.abs(x)).split("e")
  const [ip, fp = ""] = mant.split(".")
  let digits = ip + fp
  let point = ip.length + Number(ex) // digits before the decimal point
  const lead = digits.length - digits.replace(/^0+/, "").length
  digits = digits.slice(lead).replace(/0+$/, "")
  point -= lead
  if (point <= -4 || point > 16) {
    const e = point - 1
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits
    return `${sign}${m}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`
  }
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`
  if (point >= digits.length) return `${sign}${digits}${"0".repeat(point - digits.length)}.0`
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

// What Python's repr() escapes past ASCII (str.isprintable() false); the space is printable
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u

function strRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'"
  let out = q
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0
    if (ch === q || ch === "\\") out += "\\" + ch
    else if (ch === "\t") out += "\\t"
    else if (ch === "\n") out += "\\n"
    else if (ch === "\r") out += "\\r"
    else if (cp < 0x20 || cp === 0x7f) out += "\\x" + hex(cp, 2)
    else if (cp < 0x7f || ch === " " || !NOT_PRINTABLE.test(ch)) out += ch
    else if (cp < 0x100) out += "\\x" + hex(cp, 2)
    else if (cp < 0x10000) out += "\\u" + hex(cp, 4)
    else out += "\\U" + hex(cp, 8)
  }
  return out + q
}

function repr(x: unknown): string {
  if (isNone(x)) return "None"
  if (typeof x === "boolean") return x ? "True" : "False"
  if (typeof x === "number") return Number.isInteger(x) ? intRepr(x) : floatRepr(x)
  if (x instanceof PyFloat) return floatRepr(x.value)
  if (typeof x === "string") return strRepr(x)
  if (Array.isArray(x)) return `[${x.map(repr).join(", ")}]`
  if (isDict(x)) return `{${keysOf(x).map((k) => `${strRepr(k)}: ${repr(x[k])}`).join(", ")}}`
  return String(x)
}

function str(x: unknown): string {
  return typeof x === "string" ? x : repr(x)
}

// str.isspace(): what float() and str.strip() take for white space
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000"
const DIGITS = "[0-9](?:_?[0-9])*"
const FLOAT_TEXT = new RegExp(
  `^[${PY_SPACE}]*([+-]?(?:(?:(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?)|inf|infinity|nan))[${PY_SPACE}]*$`,
  "i",
)
const TRAILING_SPACE = new RegExp(`[${PY_SPACE}]+$`)

/** float(x) */
function toFloat(x: unknown): number {
  const v = num(x)
  if (v !== null) return v
  if (typeof x === "string") {
    const m = FLOAT_TEXT.exec(x)
    if (m) {
      const t = m[1].replace(/_/g, "").toLowerCase()
      const u = t.replace(/^[+-]/, "")
      if (u === "nan") return NaN
      if (u.startsWith("inf")) return t.startsWith("-") ? -Infinity : Infinity
      return Number(t)
    }
    throw new PyErr("ValueError", `could not convert string to float: ${repr(x)}`)
  }
  throw new PyErr("TypeError", `float() argument must be a string or a real number, not '${typeName(x)}'`)
}

/** d.update(src), as dict(src) and dict.update() take it: a dict, or (key, value) pairs */
function dictUpdate(d: PyDict, src: unknown): void {
  if (isDict(src)) {
    for (const k of keysOf(src)) setKey(d, k, src[k])
    return
  }
  iter(src).forEach((el, n) => {
    if (!(Array.isArray(el) || typeof el === "string" || isDict(el))) {
      throw new PyErr("TypeError", `cannot convert dictionary update sequence element #${n} to a sequence`)
    }
    const pair = iter(el)
    if (pair.length !== 2) throw new PyErr("ValueError", `dictionary update sequence element #${n} has length ${pair.length}; 2 is required`)
    const [k, v] = pair
    if (Array.isArray(k) || isDict(k)) throw new PyErr("TypeError", `unhashable type: '${typeName(k)}'`)
    // a key that is not a str (1, None) is kept under its repr: meta is shown, not looked into
    setKey(d, typeof k === "string" ? k : repr(k), v)
  })
}

/** A JSON value with its PyFloats as plain numbers, for what the app shows. */
function plain(x: unknown): unknown {
  if (x instanceof PyFloat) return x.value
  if (Array.isArray(x)) return x.map(plain)
  if (isDict(x)) {
    const d: PyDict = {}
    for (const k of keysOf(x)) setKey(d, k, plain(x[k]))
    return d
  }
  return x
}

/** '%.<digits>f' % x: correctly rounded, half to even when x is exactly half-way, where
 * toFixed() rounds up. */
function fixed(x: number, digits: number): string {
  if (Number.isNaN(x)) return "nan"
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf"
  const sign = x < 0 || Object.is(x, -0) ? "-" : ""
  const ax = Math.abs(x)
  if (ax >= 1e21) return sign + BigInt(ax).toString() + (digits > 0 ? "." + "0".repeat(digits) : "")
  let s = ax.toFixed(digits)
  const exact = ax.toFixed(100) // exact for any x that can be half-way at `digits` <= 20
  const dot = exact.indexOf(".")
  if (/^50*$/.test(exact.slice(dot + 1 + digits))) {
    const kept = exact.slice(0, digits > 0 ? dot + 1 + digits : dot)
    if ((kept.charCodeAt(kept.length - 1) - 48) % 2 === 0) s = kept
  }
  return sign + s
}

/** str(Path(p)) */
function pathStr(p: string): string {
  if (p === "") return "."
  const root = p.startsWith("//") && !p.startsWith("///") ? "//" : p.startsWith("/") ? "/" : ""
  return root + p.split("/").filter((s) => s !== "" && s !== ".").join("/") || "."
}

/** Path(p).stem */
function pathStem(p: string): string {
  const parts = p.split("/").filter((s) => s !== "" && s !== ".")
  const name = parts.length > 0 ? parts[parts.length - 1] : ""
  const i = name.lastIndexOf(".")
  return i > 0 && i < name.length - 1 ? name.slice(0, i) : name
}

// ------------------------------------------------------------------ JSON, as Python reads it
const ESCAPES: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }

function isIndexKey(k: string): boolean {
  return /^(?:0|[1-9][0-9]*)$/.test(k) && Number(k) < 4294967295
}

/**
 * json.loads(): a .nam file's contents as Python has them. Unlike JSON.parse it takes NaN,
 * Infinity and -Infinity, keeps a whole float ("48000.0") as a PyFloat so that it shows as one,
 * keeps the file's key order where JS would put "0", "1"... first, and refuses a leading BOM.
 * SyntaxError when it is not JSON; its text follows Python's wording but is not Python's
 * (the column counts UTF-16 units, for one).
 */
export function parseNamJson(text: string): unknown {
  const n = text.length
  let i = 0
  const fail = (msg: string, pos = i): never => {
    const line = text.slice(0, pos).split("\n").length
    const col = pos - text.lastIndexOf("\n", pos - 1)
    throw new SyntaxError(`${msg}: line ${line} column ${col} (char ${pos})`)
  }
  const ws = (): void => {
    for (; i < n; i++) {
      const ch = text.charCodeAt(i)
      if (ch !== 0x20 && ch !== 0x09 && ch !== 0x0a && ch !== 0x0d) break
    }
  }
  const isDigit = (k: number): boolean => {
    const ch = text.charCodeAt(k)
    return ch >= 0x30 && ch <= 0x39
  }
  const word = (w: string, v: unknown): unknown => {
    i += w.length
    return v
  }

  const readNumber = (): unknown => {
    const start = i
    if (text[i] === "-") i++
    if (text[i] === "0") {
      i++
    } else if (isDigit(i)) {
      while (isDigit(i)) i++
    } else {
      i = start
      return fail("Expecting value")
    }
    let float = false
    if (text[i] === "." && isDigit(i + 1)) {
      float = true
      i += 2
      while (isDigit(i)) i++
    }
    if (text[i] === "e" || text[i] === "E") {
      let j = i + 1
      if (text[j] === "+" || text[j] === "-") j++
      if (isDigit(j)) {
        while (isDigit(j)) j++
        i = j
        float = true
      }
    }
    const v = Number(text.slice(start, i))
    if (!float) return v === 0 ? 0 : v // int("-0") is 0
    return Number.isInteger(v) ? new PyFloat(v) : v
  }

  const readString = (): string => {
    const start = i++
    let out = ""
    let from = i
    for (;;) {
      if (i >= n) return fail("Unterminated string starting at", start)
      const ch = text.charCodeAt(i)
      if (ch === 0x22) {
        out += text.slice(from, i++)
        return out
      }
      if (ch === 0x5c) {
        out += text.slice(from, i)
        const e = text.charAt(i + 1)
        if (hasOwn(ESCAPES, e)) {
          out += ESCAPES[e]
          i += 2
        } else if (e === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
          out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)) // surrogates as they come
          i += 6
        } else return fail(e === "u" ? "Invalid \\uXXXX escape" : "Invalid \\escape", i)
        from = i
        continue
      }
      if (ch < 0x20) return fail("Invalid control character at", i)
      i++
    }
  }

  const readObject = (): PyDict => {
    const d: PyDict = {}
    const keys: string[] = []
    let ordered = false
    i++
    ws()
    if (text[i] === "}") {
      i++
      return d
    }
    for (;;) {
      if (text[i] !== '"') return fail("Expecting property name enclosed in double quotes")
      const k = readString()
      ws()
      if (text[i] !== ":") return fail("Expecting ':' delimiter")
      i++
      ws()
      const v = readValue()
      if (!hasOwn(d, k)) {
        keys.push(k)
        if (isIndexKey(k)) ordered = true
      }
      setKey(d, k, v) // a key twice: the last value, in the first one's place, as in Python
      ws()
      if (text[i] === "}") {
        i++
        break
      }
      if (text[i] !== ",") return fail("Expecting ',' delimiter")
      i++
      ws()
    }
    if (ordered) Object.defineProperty(d, KEY_ORDER, { value: keys })
    return d
  }

  const readArray = (): unknown[] => {
    const a: unknown[] = []
    i++
    ws()
    if (text[i] === "]") {
      i++
      return a
    }
    for (;;) {
      a.push(readValue())
      ws()
      if (text[i] === "]") {
        i++
        return a
      }
      if (text[i] !== ",") return fail("Expecting ',' delimiter")
      i++
      ws()
    }
  }

  const readValue = (): unknown => {
    switch (text[i]) {
      case '"':
        return readString()
      case "{":
        return readObject()
      case "[":
        return readArray()
      case "n":
        if (text.startsWith("null", i)) return word("null", null)
        break
      case "t":
        if (text.startsWith("true", i)) return word("true", true)
        break
      case "f":
        if (text.startsWith("false", i)) return word("false", false)
        break
      case "N":
        if (text.startsWith("NaN", i)) return word("NaN", NaN)
        break
      case "I":
        if (text.startsWith("Infinity", i)) return word("Infinity", Infinity)
        break
      case "-":
        if (text.startsWith("-Infinity", i)) return word("-Infinity", -Infinity)
        break
    }
    return readNumber()
  }

  if (text.charCodeAt(0) === 0xfeff) fail("Unexpected UTF-8 BOM (decode using utf-8-sig)", 0)
  ws()
  const v = readValue()
  ws()
  if (i !== n) fail("Extra data")
  return v
}

// ------------------------------------------------------------------ the words
const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)

/** struct.pack("<f", x) as a word: rounded to the nearest float; OverflowError past its range */
function f2b(x: number): number {
  if (Number.isNaN(x)) return 0x7fc00000 // what Python packs a NaN as
  f32[0] = x
  if (!Number.isFinite(f32[0]) && Number.isFinite(x)) throw new PyErr("OverflowError", "float too large to pack with f format")
  return u32[0]
}

function b2f(b: number): number {
  u32[0] = b
  return f32[0]
}

/** 10 ** x, a float x: OverflowError when a finite x gives more than a double holds */
function pow10(x: number): number {
  const r = 10 ** x
  if (!Number.isFinite(r) && Number.isFinite(x)) throw new PyErr("OverflowError", 34, "Result too large")
  return r
}

/** weight_count(c) for any c Python could be given: an int, float or bool, or the TypeError */
function pyWeightCount(c: unknown): number | PyFloat {
  const v = num(c)
  if (v === null) {
    if (typeof c === "string" || Array.isArray(c)) throw new PyErr("TypeError", `can't multiply sequence by non-int of type '${typeName(c)}'`)
    throw new PyErr("TypeError", `unsupported operand type(s) for *: '${typeName(c)}' and '${typeName(c)}'`)
  }
  let s = 0
  for (const k of KERNEL) s += v * v * k + v + v + v * v + v
  const r = v + s + v * HEAD_TAPS + 2
  return isFloat(c) ? asFloat(r) : r
}

/** The number of weights an A2 model with c channels has (weight_count). */
export function weightCount(c: number): number {
  return Number(pyWeightCount(c))
}

/** The check word of `words`: with s1 = s2 = 0, for every word s1 += word, s2 += s1, both
 * modulo 2^32; it is s2. The words are integers (a Python int that is not a word still counts
 * modulo 2^32; a fraction, which Python refuses, is cut off here). */
export function checkWord(words: ArrayLike<number>): number {
  return checkOf(words, words.length)
}

function checkOf(words: ArrayLike<number>, n: number): number {
  let s1 = 0
  let s2 = 0
  for (let i = 0; i < n; i++) {
    s1 = (s1 + words[i]) >>> 0
    s2 = (s2 + s1) >>> 0
  }
  return s2
}

// ------------------------------------------------------------------ reading a file
/** _a2_channels(m): the channel count (an int, bool or float, as in the file) if `m` (a
 * "WaveNet" entry of a .nam file) has the A2 shape, else a reason (a string). */
function a2Channels(m: PyDict): unknown {
  try {
    const la = item(item(m, "config"), "layers")
    const nla = len(la)
    if (nla !== 1) return `${nla} layer arrays of ${iter(la).map((x) => str(get(x, "channels"))).join(", ")} channels`
    const a = dictOf(at(la, 0))
    const ks = get(a, "kernel_sizes", get(a, "kernel_size"))
    if (!eq(ks, KERNEL) || !eq(get(a, "dilations"), DILATION)) {
      return `kernel sizes ${str(ks)}, ${len(get(a, "dilations", []))} dilations`
    }
    const act = get(a, "activation")
    const acts = Array.isArray(act) ? act : new Array<unknown>(LAYERS).fill(act)
    if (acts.some((x) => !isDict(x) || get(x, "type") !== "LeakyReLU" || Math.abs(sub(get(x, "negative_slope", SLOPE), SLOPE)) > 1e-12)) {
      return "an activation other than LeakyReLU 0.01"
    }
    const head = truthy(get(a, "head")) ? get(a, "head") : {}
    if (!eq(get(head, "kernel_size"), HEAD_TAPS) || !eq(get(head, "out_channels"), 1) || !truthy(get(head, "bias"))) {
      return "another head"
    }
    const c = item(a, "channels")
    const on = keysOf(a).filter((k) => isDict(a[k]) && truthy(get(a[k], "active")) && k !== "layer1x1")
    if (
      !eq(get(a, "input_size"), 1) ||
      !eq(get(a, "condition_size"), 1) ||
      !eq(get(a, "bottleneck", c), c) ||
      !truthy(get(get(a, "layer1x1", {}), "active")) ||
      on.length > 0 ||
      !isNone(get(item(m, "config"), "head")) ||
      iter(get(a, "gating_mode", [])).some((g) => g !== "none") ||
      iter(get(a, "secondary_activation", [])).some(truthy) ||
      !eq(get(a, "groups_input", 1), 1) ||
      !eq(get(a, "groups_input_mixin", 1), 1) ||
      !eq(get(get(a, "layer1x1", {}), "groups", 1), 1)
    ) {
      return "options the kernels do not have" + (on.length > 0 ? ` (${on.join(", ")})` : "")
    }
    const nw = len(item(m, "weights"))
    const wc = pyWeightCount(c)
    if (!eq(nw, wc)) return `${nw} weights, an A2 model with ${str(c)} channels has ${repr(wc)}`
    const last = at(item(m, "weights"), -1)
    if (Math.abs(sub(last, get(item(m, "config"), "head_scale", last))) > 1e-6) {
      return "a head scale that is not its last weight"
    }
    return c
  } catch (e) {
    if (e instanceof PyErr && (e.type === "KeyError" || e.type === "TypeError" || e.type === "AttributeError")) {
      return `unexpected contents (${e.repr()})`
    }
    throw e
  }
}

/** what(d), the A2 models as {channels: entry}; PyErr where Python's raises. */
function what(d: unknown): { text: string; found: Map<number, PyDict> } {
  const arch = get(d, "architecture")
  const container = arch === "SlimmableContainer"
  const entries = container ? iter(get(get(d, "config", {}), "submodels", [])).map((s) => get(s, "model", {})) : [d]
  const found = new Map<number, PyDict>()
  const parts: string[] = []
  for (const e of entries) {
    const m = dictOf(e)
    if (get(m, "architecture") !== "WaveNet") {
      parts.push(str(get(m, "architecture")))
      continue
    }
    const r = a2Channels(m)
    if (isInt(r)) {
      const c = Number(r) // True and 1 are the same key, as in a Python dict
      if (!found.has(c)) found.set(c, m)
      parts.push(c === FULL ? "A2-Full" : c === LITE ? "A2-Lite" : `A2 shape with ${str(r)} channels`)
    } else parts.push(`WaveNet, not A2: ${str(r)}`)
  }
  const text = parts.join(", ")
  return { text: container ? `SlimmableContainer of ${text}` : text, found }
}

/**
 * What a .nam file's contents (parseNamJson()) are, in one line, and the channel counts of the
 * A2 models in it: Python's what(). NamError "unexpected contents (...)" where what() raises.
 */
export function whatNam(doc: unknown): { text: string; found: number[] } {
  try {
    const { text, found } = what(doc)
    return { text, found: [...found.keys()] }
  } catch (e) {
    throw e instanceof PyErr ? new NamError(`unexpected contents (${e.repr()})`) : e
  }
}

function load(d: unknown, fileName: string, channels: number): NamModel {
  const path = pathStr(fileName)
  const { text, found } = what(d)
  const m = found.get(channels)
  if (m === undefined) {
    const kind = channels === FULL ? "A2-Full (8 channels)" : channels === LITE ? "A2-Lite (3 channels)" : `${repr(channels)} channels`
    throw new NamError(`${path}: no ${kind} model in it: it is ${text}`)
  }
  let rate = get(m, "sample_rate")
  if (!truthy(rate)) rate = get(d, "sample_rate")
  if (!truthy(rate)) rate = 48000
  if (Math.abs(sub(rate, 48000)) > 0.5) throw new NamError(`${path}: made for ${str(rate)} Hz; the pedal runs at 48000`)
  const meta: PyDict = {}
  dictUpdate(meta, truthy(get(d, "metadata")) ? get(d, "metadata") : {})
  dictUpdate(meta, truthy(get(m, "metadata")) ? get(m, "metadata") : {}) // a submodel's own loudness is the one that counts
  const name = str(truthy(get(meta, "name")) ? get(meta, "name") : pathStem(fileName))
  const weights = Float64Array.from(iter(item(m, "weights")), toFloat)
  return { channels, weights, meta: plain(meta) as Record<string, unknown>, name, sampleRate: num(rate) ?? NaN }
}

/**
 * The A2 model with `channels` channels in a .nam file's contents (parseNamJson()): Python's
 * load(), with the file's name where it has the path. NamError says why if there is none.
 */
export function loadNam(doc: unknown, fileName: string, channels: number): NamModel {
  try {
    return load(doc, fileName, channels)
  } catch (e) {
    throw e instanceof PyErr ? new NamError(`${pathStr(fileName)}: unexpected contents (${e.repr()})`) : e
  }
}

function gains(model: NamModel, inDbu: number, target = TARGET_LOUDNESS): [number, number] {
  const lvl = get(model.meta, "input_level_dbu")
  const loud = get(model.meta, "loudness")
  return [
    isNone(lvl) ? 1.0 : pow10(sub(new PyFloat(inDbu), lvl) / 20),
    isNone(loud) ? 1.0 : pow10(sub(new PyFloat(target), loud) / 20),
  ]
}

/** A model's own gains, as numbers to multiply by (Model.gains()): input 10 ^ ((inDbu -
 * input_level_dbu) / 20), output 10 ^ ((TARGET_LOUDNESS - loudness) / 20), 1.0 where the file
 * does not say. */
export function modelGains(model: NamModel, inDbu = PEDAL_IN_DBU): { gainIn: number; gainOut: number } {
  try {
    const [gainIn, gainOut] = gains(model, inDbu)
    return { gainIn, gainOut }
  } catch (e) {
    throw e instanceof PyErr ? new NamError(`unexpected contents (${e.repr()})`) : e
  }
}

interface Layer {
  k: number
  conv: number // conv[out][in][tap]: conv + (out * c + in) * k + tap
  bias: number
  mixin: number
  w1: number // w1[out][in]: w1 + out * c + in
  b1: number
}

/** split(): where the parts are in the weights (offsets, not copies). */
export function split(c: number): { rech: number; layers: Layer[]; head: number; hbias: number; scale: number } {
  let o = c
  const layers = KERNEL.map((k) => {
    const conv = o
    o += c * c * k
    const bias = o
    o += 2 * c
    const w1 = o
    o += c * c
    const b1 = o
    o += c
    return { k, conv, bias, mixin: bias + c, w1, b1 }
  })
  const head = o // head[in][tap]: head + in * HEAD_TAPS + tap
  o += c * HEAD_TAPS
  return { rech: 0, layers, head, hbias: o, scale: o + 1 }
}

/** full_body(): A2-Full's weights as src/dsp2/nam_full.asm reads them: rechannel (8), every
 * layer's bias (8 each), then the runs it reads through PM as pairs {channel 2p, 2p+1} (the
 * layers below FULL_SPLIT, then the others with the head after them; one after the other in
 * the words, so the layers simply go in order). A layer: 4 rows of {mix-in, w[tap][ch] (K*C
 * pairs, oldest tap first)}, then, but for the last layer, 4 rows of {w[ch] (C pairs), bias}.
 * The head: w[tap][ch], 64 pairs, and a pair of zeros. */
function fullBody(w: Float64Array, out: Uint32Array, at: number): number {
  const c = FULL
  const s = split(c)
  for (let i = 0; i < c; i++) out[at++] = f2b(w[s.rech + i])
  for (const la of s.layers) for (let i = 0; i < c; i++) out[at++] = f2b(w[la.bias + i])
  s.layers.forEach((la, n) => {
    const k = la.k
    for (let i = 0; i < c; i += 2) {
      out[at++] = f2b(w[la.mixin + i])
      out[at++] = f2b(w[la.mixin + i + 1])
      for (let t = 0; t < k; t++) {
        for (let j = 0; j < c; j++) {
          out[at++] = f2b(w[la.conv + (i * c + j) * k + t])
          out[at++] = f2b(w[la.conv + ((i + 1) * c + j) * k + t])
        }
      }
    }
    if (n === LAYERS - 1) return // the last layer's 1x1 is never worked out
    for (let i = 0; i < c; i += 2) {
      for (let j = 0; j < c; j++) {
        out[at++] = f2b(w[la.w1 + i * c + j])
        out[at++] = f2b(w[la.w1 + (i + 1) * c + j])
      }
      out[at++] = f2b(w[la.b1 + i])
      out[at++] = f2b(w[la.b1 + i + 1])
    }
  })
  for (let t = 0; t < HEAD_TAPS; t++) {
    for (let j = 0; j < c; j += 2) {
      out[at++] = f2b(w[s.head + j * HEAD_TAPS + t])
      out[at++] = f2b(w[s.head + (j + 1) * HEAD_TAPS + t])
    }
  }
  out[at++] = 0 // its loop fetches one pair ahead
  out[at++] = 0
  return at
}

function fullBodyLength(): number {
  const c = FULL
  let n = c + LAYERS * c + HEAD_TAPS * c + 2
  KERNEL.forEach((k, i) => (n += (c / 2) * 2 * (1 + k * c) + (i === LAYERS - 1 ? 0 : (c / 2) * 2 * (c + 1))))
  return n
}

/** lite_body(): A2-Lite's weights as src/dsp2/nam_lite.asm reads them through PM, in one run:
 * rechannel (3); head: bias, w[tap][ch] (48), a zero; then every layer: C x {bias, mixin,
 * w[tap][ch] (K*C)}, C x {bias, w[ch] (C)}; and a zero. As in the Python, the loops are for
 * three channels whatever the model has (which is three when it is used: what() and load()
 * see to that), and a model with fewer is an IndexError. */
function liteBody(w: Float64Array, cm: number, out: Uint32Array, at: number): number {
  const c = LITE
  const s = split(cm)
  for (let i = 0; i < cm; i++) out[at++] = f2b(w[s.rech + i])
  out[at++] = f2b(w[s.hbias])
  for (let t = 0; t < HEAD_TAPS; t++) for (let j = 0; j < c; j++) out[at++] = f2b(w[s.head + j * HEAD_TAPS + t])
  out[at++] = 0
  for (const la of s.layers) {
    const k = la.k
    for (let i = 0; i < c; i++) {
      out[at++] = f2b(w[la.bias + i])
      out[at++] = f2b(w[la.mixin + i])
      for (let t = 0; t < k; t++) for (let j = 0; j < c; j++) out[at++] = f2b(w[la.conv + (i * cm + j) * k + t])
    }
    for (let i = 0; i < c; i++) {
      out[at++] = f2b(w[la.b1 + i])
      for (let j = 0; j < cm; j++) out[at++] = f2b(w[la.w1 + i * cm + j])
    }
  }
  out[at++] = 0
  return at
}

function liteBodyLength(cm: number): number {
  const c = LITE
  let n = cm + 1 + HEAD_TAPS * c + 1 + 1
  for (const k of KERNEL) n += c * (2 + k * c) + c * (1 + cm)
  return n
}

function words(model: NamModel, inDbu: number): Uint32Array {
  const c = model.channels
  const w = model.weights
  const wc = pyWeightCount(c)
  if (!eq(w.length, wc)) throw new NamError(`${w.length} weights, an A2 model with ${repr(c)} channels has ${repr(wc)}`)
  if (!Number.isInteger(c)) throw new PyErr("TypeError", "'float' object cannot be interpreted as an integer")
  const [gin, gout] = gains(model, inDbu)
  const lvl = get(model.meta, "input_level_dbu")
  const loud = get(model.meta, "loudness")
  // name.encode("ascii", "replace")[:12].ljust(12): a "?" for every character past ASCII
  const name: number[] = []
  for (const ch of model.name) {
    if (name.length === 12) break
    const cp = ch.codePointAt(0) ?? 0
    name.push(cp < 0x80 ? cp : 0x3f)
  }
  while (name.length < 12) name.push(0x20)
  const head = [
    f2b(gin),
    f2b(gout),
    ...[0, 4, 8].map((k) => ((name[k] << 24) | (name[k + 1] << 16) | (name[k + 2] << 8) | name[k + 3]) >>> 0),
    f2b(truthy(lvl) ? (num(lvl) ?? 0) : 0.0),
    f2b(truthy(loud) ? (num(loud) ?? 0) : 0.0),
    (isNone(lvl) ? 0 : 1) | (isNone(loud) ? 0 : 2),
    f2b(w[w.length - 2]), // the head bias and scale: the last two weights
    f2b(w[w.length - 1]),
  ]
  const full = c === FULL
  if (!full && c < LITE) throw new PyErr("IndexError", "list index out of range")
  const out = new Uint32Array(3 + head.length + (full ? fullBodyLength() : liteBodyLength(c)) + 1)
  out[0] = MAGIC
  out[1] = c
  out[2] = out.length
  out.set(head, 3)
  const end = full ? fullBody(w, out, 3 + head.length) : liteBody(w, c, out, 3 + head.length)
  if (end !== out.length - 1) throw new Error(`namModel: ${end} words made, ${out.length - 1} counted`)
  out[end] = checkOf(out, end)
  return out
}

/**
 * The words of a model as the pedal takes them (model_words()): the top of this file has
 * them. `inDbu` is the pedal's input level, which sets the model's input gain. NamError where
 * Python's raises, or "unexpected contents (...)" where it raises something else.
 */
export function modelWords(model: NamModel, inDbu = PEDAL_IN_DBU): Uint32Array {
  try {
    return words(model, inDbu)
  } catch (e) {
    throw e instanceof PyErr ? new NamError(`unexpected contents (${e.repr()})`) : e
  }
}

/**
 * What a model's words say about themselves (describe()). NamError "not a model in this
 * format" or "a damaged model: its length or its check word is wrong". The words are 32-bit
 * unsigned integers (a Uint32Array, or what the pedal sent).
 */
export function describeModelWords(words: ArrayLike<number>): {
  channels: number
  words: number
  gainIn: number
  gainOut: number
  name: string
  inputLevelDbu: number | null
  loudness: number | null
} {
  const n = words.length
  if (n < 14 || words[0] !== MAGIC) throw new NamError("not a model in this format")
  if (words[2] !== n || words[n - 1] !== checkOf(words, n - 1)) {
    throw new NamError("a damaged model: its length or its check word is wrong")
  }
  let name = ""
  for (let k = 5; k < 8; k++) {
    for (const shift of [24, 16, 8, 0]) {
      const b = (words[k] >>> shift) & 0xff
      name += b < 0x80 ? String.fromCharCode(b) : "�" // decode("ascii", "replace")
    }
  }
  return {
    channels: words[1],
    words: words[2],
    gainIn: b2f(words[3]),
    gainOut: b2f(words[4]),
    name: name.replace(TRAILING_SPACE, ""),
    inputLevelDbu: words[10] & 1 ? b2f(words[8]) : null,
    loudness: words[10] & 2 ? b2f(words[9]) : null,
  }
}

// ------------------------------------------------------------------ a file, as main() says it
export interface NamFileModel {
  capture: NamModel
  channels: number
  kind: "A2-Full" | "A2-Lite"
  name: string
  words: number
  inputLevelDbu: number | null
  loudness: number | null
  gainIn: number
  gainOut: number
}

export interface NamAnalysis {
  /** what() says the file is; for what is not a .nam file, why ("not a .nam file (...)") */
  text: string
  /** the models the pedal can take from it, A2-Full first */
  models: NamFileModel[]
  /** why a model cannot be made, or the file is no use: the NamError texts main() prints
   * (and its "not usable: ..."), without its indent */
  problems: string[]
  /** whether an A2-Full or A2-Lite model can be made from it */
  usable: boolean
  /** the lines main() prints for the file, without their line ends */
  lines: string[]
}

/**
 * What Python's main() says about one file (`text`, its contents; `fileName`, as it would be
 * given to main()), as data, with the lines it prints.
 */
export function analyseNam(text: string, fileName: string): NamAnalysis {
  const path = pathStr(fileName)
  const no = (why: string): NamAnalysis => {
    const line = `${fileName}: ${why}`
    return { text: why, models: [], problems: [line], usable: false, lines: [line] }
  }
  let d: unknown
  try {
    d = parseNamJson(text)
  } catch (e) {
    // Python gives json's own text here; this one is only like it
    return no(`not a .nam file (${e instanceof Error ? e.message : String(e)})`)
  }
  let found: number[]
  let whatText: string
  try {
    const r = what(d)
    whatText = r.text
    found = [...r.found.keys()]
  } catch (e) {
    if (!(e instanceof PyErr)) throw e
    return no(`unexpected contents (${e.repr()})`) // Python's main() stops with a traceback
  }
  const lines = [`${fileName}: ${whatText}`]
  const problems: string[] = []
  const models: NamFileModel[] = []
  for (const c of [...found].sort((a, b) => b - a)) {
    if (c !== FULL && c !== LITE) continue
    let m: NamModel
    let n: number
    try {
      m = load(d, fileName, c)
      n = words(m, PEDAL_IN_DBU).length
    } catch (e) {
      if (!(e instanceof NamError || e instanceof PyErr)) throw e
      // a PyErr: where Python's main() stops with a traceback
      const msg = e instanceof NamError ? e.message : `${path}: unexpected contents (${e.repr()})`
      lines.push(`  ${msg}`)
      problems.push(msg)
      continue
    }
    const [gin, gout] = gains(m, PEDAL_IN_DBU)
    const lvl = get(m.meta, "input_level_dbu")
    const loud = get(m.meta, "loudness")
    const kind = c === FULL ? "A2-Full" : "A2-Lite"
    lines.push(
      `  ${kind}: usable; "${m.name}", ${n} words, ` +
        `input level ${isNone(lvl) ? "not given" : `${fixed(num(lvl) ?? NaN, 2)} dBu`}, ` +
        `loudness ${isNone(loud) ? "not given" : `${fixed(num(loud) ?? NaN, 2)} dB`}; ` +
        `gains: in ${fixed(gin, 4)}, out ${fixed(gout, 4)}`,
    )
    models.push({
      capture: m,
      channels: c,
      kind,
      name: m.name,
      words: n,
      inputLevelDbu: isNone(lvl) ? null : num(lvl),
      loudness: isNone(loud) ? null : num(loud),
      gainIn: gin,
      gainOut: gout,
    })
  }
  if (!found.includes(FULL) && !found.includes(LITE)) {
    const msg = "not usable: the pedal runs A2-Full and A2-Lite models only"
    lines.push(`  ${msg}`)
    problems.push(msg)
  }
  return { text: whatText, models, problems, usable: models.length > 0, lines }
}
