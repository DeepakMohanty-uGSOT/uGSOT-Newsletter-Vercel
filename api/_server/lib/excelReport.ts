// Helpers shared by the reports that can be downloaded as an Excel file.
import * as XLSX from "xlsx";

// Formats like "2026-09-07 15:30", which still sorts correctly in Excel. The
// browser passes its own time zone so the file agrees with the page.
export function dateFormatter(tz: unknown): { zone: string; formatDate: (date: Date | null) => string } {
  const options = { dateStyle: "short", timeStyle: "short" } as const;
  let zone = "UTC";
  let formatter = new Intl.DateTimeFormat("sv-SE", { ...options, timeZone: zone });
  if (typeof tz === "string" && tz) {
    try {
      formatter = new Intl.DateTimeFormat("sv-SE", { ...options, timeZone: tz });
      zone = tz;
    } catch {
      // Unknown time zone: stay on UTC, which the file says it's using.
    }
  }
  return { zone, formatDate: (date) => (date ? formatter.format(date) : "") };
}

export const EXCEL_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface ExcelSheet {
  name: string;
  rows: unknown[][];
  /** Column widths, in characters. */
  widths: number[];
}

export function buildExcelFile(sheets: ExcelSheet[]): Buffer {
  const workbook = XLSX.utils.book_new();
  for (const { name, rows, widths } of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** Turns a name into something safe for a file name. */
export function fileSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
