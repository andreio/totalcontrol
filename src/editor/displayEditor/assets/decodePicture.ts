// Reads an image file into what `POST /api/picture` wants: the file as it
// is, and its pixels as RGBA with straight alpha. The server has no image
// decoder; the browser is the one.

/** A picture ready to send; `file` and `rgba` are base64. */
export type DecodedPicture = {
  fileName: string;
  file: string;
  width: number;
  height: number;
  rgba: string;
};

/** What the project can hold as a picture's source. */
export const PICTURE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  bmp: "image/bmp",
  gif: "image/gif",
};

export const PICTURE_ACCEPT = Object.keys(PICTURE_TYPES)
  .map((extension) => `.${extension}`)
  .join(",");

const extensionOf = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

export const isPictureFile = (file: File) => extensionOf(file.name) in PICTURE_TYPES;

export function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

type Pixels = { width: number; height: number; rgba: Uint8Array };

// The parts of WebCodecs' ImageDecoder used here (not in TypeScript's DOM types yet).
type DecodedFrame = {
  format: string | null;
  displayWidth: number;
  displayHeight: number;
  codedWidth: number;
  codedHeight: number;
  allocationSize: () => number;
  copyTo: (destination: Uint8Array) => Promise<unknown>;
  close: () => void;
};
type ImageDecoderLike = {
  decode: (options?: { frameIndex?: number }) => Promise<{ image: DecodedFrame }>;
  close: () => void;
};
type ImageDecoderClass = {
  new (init: {
    data: ArrayBuffer;
    type: string;
    premultiplyAlpha?: "none" | "premultiply" | "default";
    colorSpaceConversion?: "none" | "default";
  }): ImageDecoderLike;
  isTypeSupported: (type: string) => Promise<boolean>;
};

/**
 * The file's own pixels, through the image decoder. Unlike a canvas, it
 * hands out alpha that was never multiplied in, so half-transparent pixels
 * keep their exact colours. Null where the browser lacks it, or gives the
 * pixels in a layout other than four bytes per pixel (JPEG).
 */
async function decodeExactly(data: ArrayBuffer, type: string): Promise<Pixels | null> {
  const Decoder = (globalThis as { ImageDecoder?: ImageDecoderClass }).ImageDecoder;
  if (!Decoder || !(await Decoder.isTypeSupported(type).catch(() => false))) return null;
  let decoder: ImageDecoderLike | undefined;
  let frame: DecodedFrame | undefined;
  try {
    decoder = new Decoder({ data, type, premultiplyAlpha: "none", colorSpaceConversion: "none" });
    frame = (await decoder.decode({ frameIndex: 0 })).image;
    const { format, codedWidth: width, codedHeight: height } = frame;
    if (!format || !["RGBA", "RGBX", "BGRA", "BGRX"].includes(format)) return null;
    if (frame.displayWidth !== width || frame.displayHeight !== height) return null;
    if (frame.allocationSize() !== width * height * 4) return null;
    const rgba = new Uint8Array(width * height * 4);
    await frame.copyTo(rgba);
    const swap = format.startsWith("BGR");
    const opaque = format.endsWith("X");
    if (swap || opaque) {
      for (let at = 0; at < rgba.length; at += 4) {
        if (swap) {
          const blue = rgba[at];
          rgba[at] = rgba[at + 2];
          rgba[at + 2] = blue;
        }
        if (opaque) rgba[at + 3] = 255;
      }
    }
    return { width, height, rgba };
  } catch {
    return null;
  } finally {
    frame?.close();
    decoder?.close();
  }
}

/** The pixels through a canvas: exact for opaque pictures, a shade off where alpha is partial. */
async function decodeOnCanvas(file: Blob): Promise<Pixels> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  } catch {
    throw new Error("the browser can't read this file as a picture");
  }
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
  if (!context) throw new Error("the browser has no canvas to read the picture with");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, width, height);
  return { width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

/** Decodes an image file (PNG, JPEG, BMP or GIF; the first frame of an animation). */
export async function decodePictureFile(file: File): Promise<DecodedPicture> {
  const extension = extensionOf(file.name);
  const type = PICTURE_TYPES[extension];
  if (!type) throw new Error(`${file.name} is not a PNG, JPEG, BMP or GIF file`);
  const data = await file.arrayBuffer();
  const pixels = (await decodeExactly(data, type)) ?? (await decodeOnCanvas(new Blob([data], { type })));
  if (pixels.width < 1 || pixels.height < 1) throw new Error(`${file.name} has no pixels`);
  return {
    fileName: file.name,
    file: toBase64(new Uint8Array(data)),
    width: pixels.width,
    height: pixels.height,
    rgba: toBase64(pixels.rgba),
  };
}

export const fileBase64 = async (file: File) => toBase64(new Uint8Array(await file.arrayBuffer()));
