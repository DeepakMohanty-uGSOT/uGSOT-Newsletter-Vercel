// Re-saves a picture from a PDF with fewer pixels and stronger compression.
// Anything unusual is left exactly as it is: a large picture is better than a
// wrong one.
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
} from "pdf-lib";
import type { ShownSize } from "./pictureSizes";

export interface Strength {
  /** Pixels per inch, as shown on the page. */
  dpi: number;
  /** JPEG quality, from 0 to 1. */
  quality: number;
}

const name = (value: string) => PDFName.of(value);
const SMALLEST_WORTH_DOING = 8 * 1024;
/** The longest side, in inches, for a picture whose size on the page isn't known. */
const ASSUMED_INCHES = 12;

function listOf(value: unknown): unknown[] {
  if (value instanceof PDFArray) return value.asArray().map((_, i) => value.lookup(i));
  return value === undefined ? [] : [value];
}

function numberIn(dict: PDFDict, key: string, fallback = 0): number {
  const value = dict.lookup(name(key));
  return value instanceof PDFNumber ? value.asNumber() : fallback;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Undoes the PNG and TIFF filters that make raw pixels compress better. Null if it's a kind we don't know. */
function undoPredictor(data: Uint8Array, parms: unknown): Uint8Array | null {
  const predictor = parms instanceof PDFDict ? numberIn(parms, "Predictor", 1) : 1;
  if (predictor === 1 || !(parms instanceof PDFDict)) return data;
  const bits = numberIn(parms, "BitsPerComponent", 8);
  const perPixel = Math.max(1, (numberIn(parms, "Colors", 1) * bits) >> 3);
  const rowLength = Math.ceil((numberIn(parms, "Columns", 1) * numberIn(parms, "Colors", 1) * bits) / 8);

  if (predictor === 2) {
    if (bits !== 8) return null;
    const out = data.slice();
    for (let i = 0; i < out.length; i++) if (i % rowLength >= perPixel) out[i] += out[i - perPixel];
    return out;
  }
  if (predictor < 10) return null;

  const rows = Math.floor(data.length / (rowLength + 1));
  const out = new Uint8Array(rows * rowLength);
  for (let row = 0; row < rows; row++) {
    const filter = data[row * (rowLength + 1)];
    const from = row * (rowLength + 1) + 1;
    const to = row * rowLength;
    for (let i = 0; i < rowLength; i++) {
      const left = i >= perPixel ? out[to + i - perPixel] : 0;
      const up = row > 0 ? out[to + i - rowLength] : 0;
      const upLeft = row > 0 && i >= perPixel ? out[to + i - rowLength - perPixel] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const byLeft = Math.abs(estimate - left);
        const byUp = Math.abs(estimate - up);
        const byUpLeft = Math.abs(estimate - upLeft);
        guess = byLeft <= byUp && byLeft <= byUpLeft ? left : byUp <= byUpLeft ? up : upLeft;
      }
      out[to + i] = data[from + i] + guess;
    }
  }
  return out;
}

interface StoredPicture {
  kind: "jpeg" | "pixels";
  data: Uint8Array;
}

/** Unpacks a picture down to its JPEG file or its raw pixels. Null if it's stored in a way browsers can't read. */
function unpack(stream: PDFRawStream): StoredPicture | null {
  const { dict } = stream;
  const filters = listOf(dict.lookup(name("Filter")));
  const parms = listOf(dict.lookup(name("DecodeParms")));
  const isJpeg = filters.at(-1) === name("DCTDecode");
  const packing = isJpeg ? filters.slice(0, -1) : filters;

  let data = stream.getContents();
  for (const [i, filter] of packing.entries()) {
    if (![name("FlateDecode"), name("LZWDecode"), name("ASCII85Decode"), name("ASCIIHexDecode"), name("RunLengthDecode")].includes(filter as PDFName)) {
      return null;
    }
    const layer = dict.context.obj({ Filter: filter as PDFName });
    if (parms[i] instanceof PDFDict) layer.set(name("DecodeParms"), parms[i] as PDFDict);
    const undone = undoPredictor(decodePDFRawStream(PDFRawStream.of(layer, data)).decode(), parms[i]);
    if (!undone) return null;
    data = undone;
  }
  return { kind: isJpeg ? "jpeg" : "pixels", data };
}

/**
 * Takes out what a PDF viewer ignores but a browser acts on: the camera's
 * rotation and the colour profile. Null if it isn't a grey or RGB JPEG.
 */
function plainJpeg(data: Uint8Array): { file: Uint8Array; channels: 1 | 3 } | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) return null;
  const parts = [data.subarray(0, 2)];
  let channels = 0;
  let position = 2;
  while (position + 4 <= data.length && data[position] === 0xff) {
    const marker = data[position + 1];
    if (marker === 0xff) {
      position++;
      continue;
    }
    if (marker === 0xda) break; // The picture itself starts here.
    const end = position + 2 + ((data[position + 2] << 8) | data[position + 3]);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) channels = data[position + 9];
    if (marker !== 0xe1 && marker !== 0xe2) parts.push(data.subarray(position, end));
    position = end;
  }
  if (channels !== 1 && channels !== 3) return null;
  parts.push(data.subarray(position));

  const file = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    file.set(part, offset);
    offset += part.length;
  }
  return { file, channels };
}

/** How many numbers make up one pixel, and the palette if those are positions in one. Null for print colours. */
function readColors(space: unknown): { channels: 1 | 3; palette?: { channels: 1 | 3; colors: Uint8Array } } | null {
  if (space === name("DeviceRGB")) return { channels: 3 };
  if (space === name("DeviceGray")) return { channels: 1 };
  if (!(space instanceof PDFArray)) return null;
  const kind = space.lookup(0);
  if (kind === name("CalRGB")) return { channels: 3 };
  if (kind === name("CalGray")) return { channels: 1 };
  if (kind === name("ICCBased")) {
    const profile = space.lookup(1);
    const channels = profile instanceof PDFRawStream ? numberIn(profile.dict, "N") : 0;
    return channels === 1 || channels === 3 ? { channels } : null;
  }
  if (kind === name("Indexed")) {
    const base = readColors(space.lookup(1));
    const table = space.lookup(3);
    if (!base || base.palette) return null;
    if (table instanceof PDFString || table instanceof PDFHexString) {
      return { channels: 1, palette: { channels: base.channels, colors: table.asBytes() } };
    }
    if (table instanceof PDFRawStream) {
      return { channels: 1, palette: { channels: base.channels, colors: decodePDFRawStream(table).decode() } };
    }
  }
  return null;
}

function toImageData(
  data: Uint8Array,
  width: number,
  height: number,
  bits: number,
  { channels, palette }: NonNullable<ReturnType<typeof readColors>>,
): ImageData | null {
  const rowLength = Math.ceil((width * channels * bits) / 8);
  if (![1, 2, 4, 8].includes(bits) || data.length < rowLength * height) return null;
  const mask = (1 << bits) - 1;
  const read = (row: number, sample: number) => {
    const bit = sample * bits;
    return (data[row * rowLength + (bit >> 3)] >> (8 - bits - (bit & 7))) & mask;
  };

  const image = new ImageData(width, height);
  const out = image.data;
  for (let y = 0, at = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      const first = read(y, x * channels);
      if (palette) {
        const from = first * palette.channels;
        out[at] = palette.colors[from];
        out[at + 1] = palette.colors[from + (palette.channels === 3 ? 1 : 0)];
        out[at + 2] = palette.colors[from + (palette.channels === 3 ? 2 : 0)];
      } else if (channels === 3) {
        out[at] = first;
        out[at + 1] = read(y, x * 3 + 1);
        out[at + 2] = read(y, x * 3 + 2);
        if (bits !== 8) for (let i = 0; i < 3; i++) out[at + i] = (out[at + i] * 255) / mask;
      } else {
        out[at] = out[at + 1] = out[at + 2] = (first * 255) / mask;
      }
      out[at + 3] = 255;
    }
  }
  return image;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function targetSize(width: number, height: number, shown: ShownSize | undefined, dpi: number) {
  const scale = shown
    ? Math.max(((shown.width / 72) * dpi) / width, ((shown.height / 72) * dpi) / height)
    : (ASSUMED_INCHES * dpi) / Math.max(width, height);
  // A few pixels less isn't worth the blur of resizing.
  const applied = scale > 0.9 ? 1 : scale;
  return { width: Math.max(1, Math.round(width * applied)), height: Math.max(1, Math.round(height * applied)) };
}

/** A smaller copy of the picture, or null to keep the one that's there. `isMask` is for the see-through part of another picture. */
export async function shrinkPicture(
  original: PDFRawStream,
  shown: ShownSize | undefined,
  { dpi, quality }: Strength,
  isMask: boolean,
): Promise<PDFRawStream | null> {
  const { dict } = original;
  const before = original.getContentsSize();
  if (before < SMALLEST_WORTH_DOING) return null;
  if (dict.lookup(name("ImageMask")) === PDFBool.True) return null; // Black and white only, so already small.
  if (dict.lookup(name("Mask")) instanceof PDFArray) return null; // One exact colour is see-through. JPEG would change it.
  const hasDecode = dict.has(name("Decode"));
  if (isMask && dict.has(name("Matte"))) return null;
  const ownMask = dict.lookup(name("SMask"));
  if (ownMask instanceof PDFRawStream && ownMask.dict.has(name("Matte"))) return null;

  const width = numberIn(dict, "Width");
  const height = numberIn(dict, "Height");
  const colors = readColors(dict.lookup(name("ColorSpace")));
  const stored = unpack(original);
  if (!width || !height || !colors || !stored) return null;

  let source: ImageBitmap;
  let channels = colors.channels;
  if (stored.kind === "jpeg") {
    const jpeg = plainJpeg(stored.data);
    if (!jpeg || jpeg.channels !== colors.channels || colors.palette) return null;
    source = await createImageBitmap(new Blob([jpeg.file as BlobPart], { type: "image/jpeg" }));
  } else {
    if (hasDecode) return null;
    const image = toImageData(stored.data, width, height, numberIn(dict, "BitsPerComponent", 8), colors);
    if (!image) return null;
    source = await createImageBitmap(image);
    if (colors.palette) channels = colors.palette.channels;
  }

  try {
    if (source.width !== width || source.height !== height) return null;
    const size = targetSize(width, height, shown, dpi);
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: isMask });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, size.width, size.height);

    const smaller = dict.clone();
    for (const key of ["Filter", "DecodeParms", "Length"]) smaller.delete(name(key));
    smaller.set(name("Width"), PDFNumber.of(size.width));
    smaller.set(name("Height"), PDFNumber.of(size.height));
    smaller.set(name("BitsPerComponent"), PDFNumber.of(8));

    let result: PDFRawStream;
    if (isMask) {
      // Kept exact rather than as a JPEG, so that edges stay clean.
      const { data } = context.getImageData(0, 0, size.width, size.height);
      const grey = new Uint8Array(size.width * size.height);
      for (let i = 0; i < grey.length; i++) grey[i] = data[i * 4];
      result = dict.context.flateStream(grey);
      for (const [key, value] of smaller.entries()) if (!result.dict.has(key)) result.dict.set(key, value);
    } else {
      // Browsers only write RGB, so a grey picture becomes one too.
      if (hasDecode && channels === 1) return null;
      if (channels === 1 || colors.palette) smaller.set(name("ColorSpace"), name("DeviceRGB"));
      smaller.set(name("Filter"), name("DCTDecode"));
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      result = PDFRawStream.of(smaller, new Uint8Array(await blob.arrayBuffer()));
    }
    return result.getContentsSize() < before * 0.9 ? result : null;
  } finally {
    source.close();
  }
}
