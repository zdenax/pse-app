// The clipboard of the PC. The browser may refuse to read the real one; then what was last copied on
// this screen is pasted.

let last = "";

export function copyText(text: string): void {
  if (!text) return;
  last = text;
  navigator.clipboard?.writeText(text).catch(() => {});
}

export async function readText(): Promise<string> {
  try {
    return (await navigator.clipboard.readText()) || last;
  } catch {
    return last;
  }
}
