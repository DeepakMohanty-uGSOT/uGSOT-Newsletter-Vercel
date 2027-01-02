// Makes a PDF smaller by re-saving its pictures. Text, fonts, links and drawings
// aren't touched, so they stay sharp and keep working.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFRawStream, PDFRef, PDFStream } from "pdf-lib";
import { findPictureSizes } from "./pictureSizes";
import { shrinkPicture, type Strength } from "./pictures";

export type Quality = "best" | "balanced" | "smallest";

/** From gentle to strong. */
const STRENGTHS: Strength[] = [
  { dpi: 220, quality: 0.85 },
  { dpi: 190, quality: 0.8 },
  { dpi: 170, quality: 0.77 },
  { dpi: 150, quality: 0.75 },
  { dpi: 110, quality: 0.6 },
  { dpi: 90, quality: 0.45 },
  { dpi: 72, quality: 0.35 },
];
const FIRST_STRENGTH: Record<Quality, number> = { best: 0, balanced: 3, smallest: 4 };

/** Deletes what nothing in the PDF uses any more. Editors leave a surprising amount of it behind. */
function deleteUnused(pdf: PDFDocument): void {
  const used = new Set<PDFRef>();
  const { Root, Info } = pdf.context.trailerInfo;
  const waiting: (PDFObject | undefined)[] = [Root, Info];
  while (waiting.length > 0) {
    const object = waiting.pop();
    if (object instanceof PDFRef) {
      if (used.has(object)) continue;
      used.add(object);
      waiting.push(pdf.context.lookup(object));
    } else if (object instanceof PDFDict) waiting.push(...object.values());
    else if (object instanceof PDFStream) waiting.push(...object.dict.values());
    else if (object instanceof PDFArray) waiting.push(...object.asArray());
  }
  for (const [ref] of pdf.context.enumerateIndirectObjects()) if (!used.has(ref)) pdf.context.delete(ref);
}

/**
 * The smaller PDF. If it's still over `maxBytes`, its pictures are compressed
 * more and more strongly until it fits, or until nothing more can be done.
 */
export async function compressPdf(
  original: Uint8Array,
  quality: Quality,
  maxBytes: number,
  onProgress: (fraction: number) => void,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original, { updateMetadata: false });
  const pageCount = pdf.getPageCount();
  deleteUnused(pdf);

  const sizes = findPictureSizes(pdf);
  const masks = new Set<unknown>();
  const pictures: [PDFRef, PDFRawStream][] = [];
  for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    pictures.push([ref, object]);
    masks.add(object.dict.get(PDFName.of("SMask")));
  }

  let smallest = original;
  for (const [round, strength] of STRENGTHS.slice(FIRST_STRENGTH[quality]).entries()) {
    for (const [i, [ref, picture]] of pictures.entries()) {
      // How many rounds it takes isn't known, so each one covers 70% of what's left.
      onProgress(1 - 0.3 ** round * (1 - (0.7 * i) / pictures.length));
      const smaller = await shrinkPicture(picture, sizes.get(ref), strength, masks.has(ref)).catch((err: unknown) => {
        console.warn("Left a picture as it was", err);
        return null;
      });
      pdf.context.assign(ref, smaller ?? picture);
    }
    const result = await pdf.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    if (result.length < smallest.length) smallest = result;
    if (smallest.length <= maxBytes) break;
  }

  if (smallest !== original) {
    const check = await PDFDocument.load(smallest, { updateMetadata: false });
    if (check.getPageCount() !== pageCount) throw new Error("The smaller PDF is missing pages");
  }
  return smallest;
}
