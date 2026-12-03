'use strict';

/**
 * Минимальный читатель ZIP central directory для тестов релизных ассетов.
 * Повторяет формат, который пишет tools/package-chrome.mjs (deflate, UTF-8).
 */

const zlib = require('zlib');

module.exports.readZipEntries = function readZipEntries(zip) {
  const out = [];
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('ZIP: нет EOCD');
  const count = zip.readUInt16LE(eocd + 10);
  let ptr = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(ptr) !== 0x02014b50) throw new Error('ZIP: битый central directory');
    const method = zip.readUInt16LE(ptr + 10);
    const compSize = zip.readUInt32LE(ptr + 20);
    const nameLen = zip.readUInt16LE(ptr + 28);
    const extraLen = zip.readUInt16LE(ptr + 30);
    const commentLen = zip.readUInt16LE(ptr + 32);
    const localOffset = zip.readUInt32LE(ptr + 42);
    const name = zip.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = zip.slice(dataStart, dataStart + compSize);
    out.push({ name, data: method === 0 ? raw : zlib.inflateRawSync(raw) });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return out;
};
