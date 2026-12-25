// Reading a money record from disk (review 2026-12-23).
//
// The records of used payments, held deposits and owed payouts each began with
// `try { JSON.parse(readFile) } catch { start empty }`. A file that is not there yet is an empty
// record, and that is right. But a file that IS there and cannot be read (damaged, wrong owner after
// a restore) was treated the same way, and the next save then wrote the empty record over it:
// payments could be claimed twice and what the game owed was forgotten, without a word.
// Now: only "no such file" is empty. Anything else is said loudly and the unreadable file is kept
// beside the new one (name.damaged-<time>), so nothing is ever overwritten unseen.
import fs from "node:fs";

export function readBook(file: string): unknown | null {
  let text: string;
  try { text = fs.readFileSync(file, "utf8"); }
  catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    console.error(`[fatal] ${file} exists but could not be read (${(e as Error)?.message}). Starting with an empty record: check this file before anything else.`);
    return null;
  }
  try { return JSON.parse(text); }
  catch {
    const kept = `${file}.damaged-${Date.now()}`;
    try { fs.writeFileSync(kept, text, { mode: 0o600 }); } catch { /* said below either way */ }
    console.error(`[fatal] ${file} is damaged and could not be understood. It is kept as ${kept}; starting with an empty record: check it before anything else.`);
    return null;
  }
}
