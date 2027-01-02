// Works out how large each picture is shown on the pages of a PDF. A photo that's
// 4000 pixels wide but shown as wide as a thumbnail can lose most of its pixels
// without anyone seeing a difference.
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFDocument,
} from "pdf-lib";

/** Width and height in points: 72 to an inch. */
export interface ShownSize {
  width: number;
  height: number;
}

type Matrix = [number, number, number, number, number, number];

const MAX_DEPTH = 12;
const MAX_FORMS = 20_000;
const SPACE = /(?:[\s\0]+|%[^\r\n]*)+/y;
const TOKEN = /\/[^\s\0()<>[\]{}/%]*|<<|>>|<[^>]*>|[[\]{}]|[^\s\0()<>[\]{}/%]+/y;
const INLINE_IMAGE_END = /[\s\0]EI(?=[\s\0]|$)/g;

/** What `inner` does, followed by what `outer` does. */
function combine(inner: Matrix, outer: Matrix): Matrix {
  const [a, b, c, d, e, f] = inner;
  const [A, B, C, D, E, F] = outer;
  return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
}

/** The position just after the closing bracket of a "(text)" that starts at `start`. */
function skipText(content: string, start: number): number {
  let depth = 0;
  for (let i = start; i < content.length; i++) {
    const char = content[i];
    if (char === "\\") i++;
    else if (char === "(") depth++;
    else if (char === ")" && --depth === 0) return i + 1;
  }
  return content.length;
}

function readContent(stream: PDFStream | undefined): string {
  if (!(stream instanceof PDFRawStream)) return "";
  return new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
}

function readMatrix(dict: PDFDict): Matrix {
  const values = dict.lookup(PDFName.of("Matrix"));
  if (!(values instanceof PDFArray) || values.size() !== 6) return [1, 0, 0, 1, 0, 0];
  return values.asArray().map((_, i) => values.lookup(i, PDFNumber).asNumber()) as Matrix;
}

/** The largest size each picture is shown at. Pictures used in unusual ways (inside patterns, say) are missing. */
export function findPictureSizes(pdf: PDFDocument): Map<PDFRef, ShownSize> {
  const sizes = new Map<PDFRef, ShownSize>();
  let forms = 0;

  const note = (ref: unknown, { width, height }: ShownSize) => {
    if (!(ref instanceof PDFRef)) return;
    const known = sizes.get(ref);
    sizes.set(ref, { width: Math.max(width, known?.width ?? 0), height: Math.max(height, known?.height ?? 0) });
  };

  const walk = (content: string, resources: PDFDict | undefined, start: Matrix, depth: number) => {
    const objects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!objects) return;

    const show = (name: string, matrix: Matrix) => {
      const ref = objects.get(PDFName.of(name));
      const object = pdf.context.lookup(ref);
      if (!(object instanceof PDFStream)) return;
      const type = object.dict.lookup(PDFName.of("Subtype"));
      if (type === PDFName.of("Image")) {
        // Every picture is drawn into a 1 by 1 square, which the matrix stretches.
        const size = { width: Math.hypot(matrix[0], matrix[1]), height: Math.hypot(matrix[2], matrix[3]) };
        note(ref, size);
        note(object.dict.get(PDFName.of("SMask")), size);
      } else if (type === PDFName.of("Form") && depth < MAX_DEPTH && ++forms < MAX_FORMS) {
        const own = object.dict.lookupMaybe(PDFName.of("Resources"), PDFDict) ?? resources;
        walk(readContent(object), own, combine(readMatrix(object.dict), matrix), depth + 1);
      }
    };

    const saved: Matrix[] = [];
    let matrix = start;
    let operands: string[] = [];
    let position = 0;
    while (position < content.length) {
      SPACE.lastIndex = position;
      if (SPACE.test(content)) {
        position = SPACE.lastIndex;
        continue;
      }
      if (content[position] === "(") {
        position = skipText(content, position);
        continue;
      }
      TOKEN.lastIndex = position;
      const token = TOKEN.exec(content)?.[0];
      if (!token) {
        position++;
        continue;
      }
      position += token.length;

      if (/^[\d+\-./<>[\]{}]/.test(token)) {
        operands.push(token);
        continue;
      }
      if (token === "q") saved.push(matrix);
      else if (token === "Q") matrix = saved.pop() ?? matrix;
      else if (token === "cm") {
        const values = operands.slice(-6).map(Number);
        if (values.length === 6 && values.every(Number.isFinite)) matrix = combine(values as Matrix, matrix);
      } else if (token === "Do") {
        const name = operands.at(-1);
        if (name?.startsWith("/")) show(name.slice(1), matrix);
      } else if (token === "ID") {
        // The raw bytes of a small picture written right into the page.
        INLINE_IMAGE_END.lastIndex = position;
        position = INLINE_IMAGE_END.test(content) ? INLINE_IMAGE_END.lastIndex : content.length;
      }
      operands = [];
    }
  };

  for (const page of pdf.getPages()) {
    try {
      const contents = page.node.Contents();
      const streams =
        contents instanceof PDFArray ? contents.asArray().map((_, i) => contents.lookupMaybe(i, PDFStream)) : [contents];
      walk(streams.map(readContent).join("\n"), page.node.Resources(), [1, 0, 0, 1, 0, 0], 0);
    } catch (err) {
      // Its pictures are then only shrunk if they're very large.
      console.warn("Couldn't work out how large a page's pictures are", err);
    }
  }
  return sizes;
}
