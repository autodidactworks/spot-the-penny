/** Hands a finished file to the browser's downloads. */
export async function saveFile(filename: string, bytes: Uint8Array | string, type: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
