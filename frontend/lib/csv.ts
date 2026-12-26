// CSV export, built in the browser from what is already on screen.

import type { Lead } from "./types";

/**
 * One CSV cell. A cell that starts with = + - @ (or a tab or carriage return)
 * is run as a formula by Excel and Google Sheets, and a lead's name or note is
 * text somebody else may have typed, so those get a leading apostrophe.
 */
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function leadsCsv(leads: Lead[]): string {
  const head = ["Name", "Status", "Source", "Contact", "Note", "Added", "Updated", "First message"];
  const rows = leads.map((l) => [
    l.name, l.status, l.source, l.contact, l.note, l.created_at, l.updated_at,
    l.draft?.message ?? "",
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The most the server reads from one file. */
export const IMPORT_MAX_BYTES = 200_000;

/**
 * A spreadsheet file's bytes as text. Excel saves "Unicode text" as UTF-16
 * and plain "CSV" in the Windows code page, so reading every file as UTF-8
 * turns an accented name into rubbish.
 */
export function decodeSheet(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

/** Hand a file to the browser's own download. The BOM makes Excel read UTF-8. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
