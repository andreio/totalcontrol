"""The Room IR response's summary words (format 1), for tools/mkrevir.py --room: what an editor
draws of a response without reading its taps back. Standard library only; the same arithmetic,
in the same order, as Total Control's src/amplifire/roomSummary.ts (summaryWords), which
tests/amplifire/roomprep.test.ts holds this to (each quantised value within one step).

    left_words, right_words = summary_words(left, right, info)

left, right: the two sides' taps as mkrevir.responses() returns them (h[0] first, the float32
values the DSP holds); info: its info dict (for a response made from a file: rate, frames, onset,
cut_before, ramp, fade_taps, longer_than_kept, resample, decay_at_cut_db, decay_at_fade_start_db,
level_factor, energy; the synthetic room's has no onset, and its summary no file figures).
Returns two lists of 89 32-bit words, to put behind each side's taps (roomlay.side_words()), in
front of the record's two check words: the record's n is then 15,898 + 89.

The words, a side (multi-byte fields little-endian within a word, signed ones two's complement):
  0      0x524D5301: "RMS" and the format number (1) in the low byte
  1      bits 0-15 the words (89), 16-23 the side (0 left, 1 right), 24-31 flags: 1 made from a
         file (words 2-8 hold its figures, else 0), 2 longer than kept (faded), 4 resampled,
         8 mono (both sides' taps the same)
  2      the file's sample rate, Hz              3   its length, samples
  4      the onset, samples into the file        5   samples cut before it
  6      bits 0-15 the fade, taps at 24 kHz; 16-31 the ramp in front of the onset, samples
  7      bits 0-15 decay at the cut, 16-31 where the fade begins: signed, 0.1 dB
  8      bits 0-15 20 log10(level factor), 16-31 10 log10(energy left / energy right): signed, 0.01 dB
  9      bits 0-15 this side's decay time, ms (0xFFFF: none); 16-23 envelope points (132);
         24-31 response bands (53)
  10-42  the envelope, 132 bytes (point k in word 10 + k // 4, bits 8 (k % 4)): the mean power
         of taps 120 k .. 120 k + 239 (to the end for the last), 0.5 dB steps under the loudest
         point, at most 240
  43-56  the response, 53 signed bytes, 0.5 dB steps: band b the mean of |X|^2 over the FFT bins
         BAND_EDGES[b] .. BAND_EDGES[b + 1] - 1 of the taps zero-padded to 16,384; 3 bytes of 0
  57-88  the thumbnail, 64 columns of 248 taps: byte 2c the column's lowest tap, 2c + 1 its
         highest, signed, in 1/127 of the side's largest tap
Every value is floor(x * m + 0.5) for its step 1/m, held to its field: a last-bit difference in
a float moves it by one step at most. Sums are plain loops, not sum() (whose float sums changed in
Python 3.12).
"""
import math

SUM_MAGIC = 0x524D5300
SUM_FORMAT = 1
SUM_WORDS = 89
FS = 24000
ENV_WINDOW, ENV_HOP, ENV_POINTS = 240, 120, 132
BAND_NFFT = 16384
BAND_EDGES = [16, 18, 20, 23, 26, 29, 32, 36, 41, 46, 51, 57, 64, 72, 81, 91, 102, 115, 129, 145, 162, 182, 205,
              230, 258, 289, 325, 365, 409, 459, 515, 579, 649, 729, 818, 918, 1031, 1157, 1299, 1458, 1637,
              1837, 2062, 2314, 2598, 2916, 3273, 3674, 4124, 4629, 5196, 5832, 6546, 7348]
BANDS = len(BAND_EDGES) - 1
THUMB_COLUMNS, THUMB_TAPS = 64, 248
ENV_AT, BANDS_AT, THUMB_AT = 10, 43, 57


def _q(x, m):
    return math.floor(x * m + 0.5)


def _hold(v, lo, hi):
    return min(hi, max(lo, v))


def _u16(v):
    return _hold(v, -32768, 32767) & 0xFFFF


def _put(w, at, k, b):
    w[at + k // 4] |= (b & 0xFF) << (8 * (k % 4))


def decay_time(h, fs=FS):
    """The decay time to 60 dB from Schroeder's backward-integrated energy, s, or None: from
    -5 to -25 dB (x 3) while -25 dB falls within 95 % of the length, else -5 to -15 dB (x 6)."""
    n = len(h)
    edc = [0.0] * (n + 1)
    for i in range(n - 1, -1, -1):
        edc[i] = edc[i + 1] + h[i] * h[i]
    if edc[0] <= 0:
        return None

    def at(db):
        lim = edc[0] * 10 ** (db / 10)
        for i in range(1, n):
            if edc[i] <= lim:
                return (i - 1 + (edc[i - 1] - lim) / (edc[i - 1] - edc[i])) / fs
        return None

    t5, t25 = at(-5), at(-25)
    if t5 is not None and t25 is not None and t25 < 0.95 * n / fs:
        return 3 * (t25 - t5)
    t15 = at(-15)
    return 6 * (t15 - t5) if t5 is not None and t15 is not None else None


def _fft(re, im):
    """Forward DFT in place, iterative radix 2 (bit reversal, then the butterflies with
    twiddles cos / sin of -2 pi k / n)."""
    n = len(re)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            re[i], re[j] = re[j], re[i]
            im[i], im[j] = im[j], im[i]
    half = n // 2
    twr = [1.0] + [math.cos(-2 * math.pi * k / n) for k in range(1, half)]
    twi = [0.0] + [math.sin(-2 * math.pi * k / n) for k in range(1, half)]
    size = 2
    while size <= n:
        hs = size >> 1
        step = n // size
        for start in range(0, n, size):
            w = 0
            for k in range(hs):
                i = start + k
                jj = i + hs
                wr, wi = twr[w], twi[w]
                br, bi = re[jj], im[jj]
                tr = wr * br - wi * bi
                ti = wr * bi + wi * br
                ar, ai = re[i], im[i]
                re[i] = ar + tr
                im[i] = ai + ti
                re[jj] = ar - tr
                im[jj] = ai - ti
                w += step
        size <<= 1


def _side(h, side, flags, info):
    w = [0] * SUM_WORDS
    w[0] = SUM_MAGIC | SUM_FORMAT
    w[1] = SUM_WORDS | side << 16 | flags << 24
    if info is not None:
        w[2] = info["rate"] & 0xFFFFFFFF
        w[3] = info["frames"] & 0xFFFFFFFF
        w[4] = info["onset"] & 0xFFFFFFFF
        w[5] = info["cut_before"] & 0xFFFFFFFF
        w[6] = (info["fade_taps"] & 0xFFFF) | (info["ramp"] & 0xFFFF) << 16
        w[7] = _u16(_q(info["decay_at_cut_db"], 10)) | _u16(_q(info["decay_at_fade_start_db"], 10)) << 16
        e0, e1 = info["energy"]
        lr = _q(10 * math.log10(e0 / e1), 100) if e0 > 0 and e1 > 0 else 32767 if e0 > 0 else -32768 if e1 > 0 else 0
        w[8] = _u16(_q(20 * math.log10(info["level_factor"]), 100)) | _u16(lr) << 16
    rt = decay_time(h)
    w[9] = (0xFFFF if rt is None else _hold(_q(rt, 1000), 0, 0xFFFE)) | ENV_POINTS << 16 | BANDS << 24
    # the envelope
    pts = []
    for k in range(ENV_POINTS):
        s = k * ENV_HOP
        end = min(len(h), s + ENV_WINDOW)
        e = 0.0
        for i in range(s, end):
            e += h[i] * h[i]
        pts.append(e / (end - s))
    top = 0.0
    for e in pts:
        if e > top:
            top = e
    for k, e in enumerate(pts):
        _put(w, ENV_AT, k, min(240, _q(-10 * math.log10(max(e, top * 1e-12) / top), 2)) if top > 0 else 240)
    # the response in its bands
    re = [0.0] * BAND_NFFT
    im = [0.0] * BAND_NFFT
    for i in range(min(len(h), BAND_NFFT)):
        re[i] = float(h[i])
    _fft(re, im)
    for b in range(BANDS):
        s = 0.0
        for j in range(BAND_EDGES[b], BAND_EDGES[b + 1]):
            s += re[j] * re[j] + im[j] * im[j]
        mean = s / (BAND_EDGES[b + 1] - BAND_EDGES[b])
        _put(w, BANDS_AT, b, _hold(_q(10 * math.log10(max(mean, 1e-30)), 2), -128, 127))
    # the thumbnail
    peak = 0.0
    for v in h:
        peak = max(peak, abs(v))
    for c in range(THUMB_COLUMNS):
        lo = hi = 0.0
        for i in range(c * THUMB_TAPS, (c + 1) * THUMB_TAPS):
            if h[i] < lo:
                lo = h[i]
            if h[i] > hi:
                hi = h[i]
        for k, v in ((2 * c, lo), (2 * c + 1, hi)):
            _put(w, THUMB_AT, k, _hold(_q(v / peak * 127, 1), -127, 127) if peak > 0 else 0)
    return w


def summary_words(left, right, info=None):
    """The two sides' summary words (lists of 89 32-bit words): see the module's text."""
    mono = len(left) == len(right) and all(a == b for a, b in zip(left, right))
    file = info if info is not None and "onset" in info else None
    rs = file.get("resample") if file is not None else None
    flags = ((1 if file is not None else 0)
             | (2 if file is not None and file.get("longer_than_kept") else 0)
             | (4 if rs and rs["up"] != rs["down"] else 0)
             | (8 if mono else 0))
    return _side(left, 0, flags, file), _side(right, 1, flags, file)
