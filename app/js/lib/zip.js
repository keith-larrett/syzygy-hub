// Minimal zip reader for import bundles (photos and receipts plus a manifest).
// Reads the central directory, then each entry on demand, so a 100 MB file never sits in memory at once.
// Handles stored entries and deflated ones (through the browser's DecompressionStream).

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

/** Is this a zip file? Checks the first four bytes. */
export async function isZip(blob) {
  const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
}

/** List the entries: [{ name, size, method, offset, compSize }]. */
export async function readZip(blob) {
  // End of central directory: in the last 64 KB + 22 bytes.
  const tailLen = Math.min(blob.size, 65557);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = u16(tail, eocd + 10);
  const cdSize = u32(tail, eocd + 12);
  const cdOffset = u32(tail, eocd + 16);
  const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const entries = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (u32(cd, p) !== 0x02014b50) throw new Error('Damaged zip file');
    const method = u16(cd, p + 10);
    const compSize = u32(cd, p + 20);
    const size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28); const extraLen = u16(cd, p + 30); const commentLen = u16(cd, p + 32);
    const offset = u32(cd, p + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    if (!name.endsWith('/')) entries.push({ name, size, method, offset, compSize });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** One entry's bytes as a Blob. */
export async function entryBlob(blob, entry, type = '') {
  const head = new DataView(await blob.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (u32(head, 0) !== 0x04034b50) throw new Error('Damaged zip file');
  const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
  const raw = blob.slice(start, start + entry.compSize);
  if (entry.method === 0) return new Blob([raw], { type });
  if (entry.method === 8) {
    const stream = raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Blob([await new Response(stream).arrayBuffer()], { type });
  }
  throw new Error(`Unsupported zip compression (${entry.method})`);
}

export async function entryText(blob, entry) { return (await entryBlob(blob, entry)).text(); }
