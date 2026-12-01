/**
 * Pure TypeScript parser for Android Binary XML (AXML) used in compiled APK AndroidManifest.xml files.
 */

export interface AxmlElement {
  tag: string;
  attributes: Record<string, string>;
  children: AxmlElement[];
}

const RES_XML_TYPE = 0x0003;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;

const FLAG_UTF8 = 1 << 8;

const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_FLOAT = 0x04;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

function readUtf8Length(buf: Buffer, offset: number): { length: number; nextOffset: number } {
  const first = buf.readUInt8(offset);
  if ((first & 0x80) !== 0) {
    const second = buf.readUInt8(offset + 1);
    return {
      length: ((first & 0x7f) << 8) | second,
      nextOffset: offset + 2,
    };
  }
  return { length: first, nextOffset: offset + 1 };
}

function readUtf16Length(buf: Buffer, offset: number): { length: number; nextOffset: number } {
  const first = buf.readUInt16LE(offset);
  if ((first & 0x8000) !== 0) {
    const second = buf.readUInt16LE(offset + 2);
    return {
      length: ((first & 0x7fff) << 16) | second,
      nextOffset: offset + 4,
    };
  }
  return { length: first, nextOffset: offset + 2 };
}

function parseStringPool(buf: Buffer, chunkStart: number, headerSize: number): string[] {
  const stringCount = buf.readUInt32LE(chunkStart + 8);
  const flags = buf.readUInt32LE(chunkStart + 16);
  const stringsStart = buf.readUInt32LE(chunkStart + 20);
  const isUtf8 = (flags & FLAG_UTF8) !== 0;

  const offsetsBase = chunkStart + headerSize;
  const stringsDataBase = chunkStart + stringsStart;
  const strings: string[] = new Array(stringCount);

  for (let i = 0; i < stringCount; i++) {
    const relOffset = buf.readUInt32LE(offsetsBase + i * 4);
    let pos = stringsDataBase + relOffset;

    if (pos >= buf.length) {
      strings[i] = '';
      continue;
    }

    if (isUtf8) {
      const charInfo = readUtf8Length(buf, pos);
      const byteInfo = readUtf8Length(buf, charInfo.nextOffset);
      pos = byteInfo.nextOffset;
      const end = Math.min(pos + byteInfo.length, buf.length);
      strings[i] = buf.toString('utf8', pos, end);
    } else {
      const charInfo = readUtf16Length(buf, pos);
      pos = charInfo.nextOffset;
      const byteLen = charInfo.length * 2;
      const end = Math.min(pos + byteLen, buf.length);
      strings[i] = buf.toString('utf16le', pos, end);
    }
  }

  return strings;
}

function formatAttributeValue(
  strings: string[],
  rawValueIdx: number,
  dataType: number,
  data: number,
): string {
  if (rawValueIdx >= 0 && rawValueIdx < strings.length) {
    return strings[rawValueIdx];
  }

  switch (dataType) {
    case TYPE_STRING:
      return data >= 0 && data < strings.length ? strings[data] : '';
    case TYPE_INT_BOOLEAN:
      return data !== 0 ? 'true' : 'false';
    case TYPE_INT_DEC:
      return String(data | 0);
    case TYPE_INT_HEX:
      return `0x${(data >>> 0).toString(16)}`;
    case TYPE_REFERENCE:
      return `@0x${(data >>> 0).toString(16)}`;
    case TYPE_FLOAT: {
      const tmp = Buffer.allocUnsafe(4);
      tmp.writeUInt32LE(data >>> 0, 0);
      return String(tmp.readFloatLE(0));
    }
    default:
      return String(data >>> 0);
  }
}

export function parseAxml(buffer: Buffer): AxmlElement | null {
  if (buffer.length < 8) {
    return null;
  }

  const rootType = buffer.readUInt16LE(0);
  if (rootType !== RES_XML_TYPE) {
    // Plain-text XML fallback check
    const head = buffer.toString('utf8', 0, Math.min(64, buffer.length)).trimStart();
    if (head.startsWith('<')) {
      return null;
    }
    throw new Error(`Unsupported binary XML header: 0x${rootType.toString(16)}`);
  }

  const rootHeaderSize = buffer.readUInt16LE(2);
  let offset = rootHeaderSize;
  let strings: string[] = [];
  const stack: AxmlElement[] = [];
  let rootElement: AxmlElement | null = null;

  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.readUInt16LE(offset);
    const headerSize = buffer.readUInt16LE(offset + 2);
    const chunkSize = buffer.readUInt32LE(offset + 4);

    if (chunkSize < 8 || offset + chunkSize > buffer.length) {
      break;
    }

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = parseStringPool(buffer, offset, headerSize);
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      // Resource ID map chunk; not strictly required for attribute name lookup.
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE) {
      const extStart = offset + headerSize;
      if (extStart + 20 <= offset + chunkSize) {
        const nameIdx = buffer.readInt32LE(extStart + 4);
        const attrStart = buffer.readUInt16LE(extStart + 8);
        const attrSize = buffer.readUInt16LE(extStart + 10);
        const attrCount = buffer.readUInt16LE(extStart + 12);

        const tag = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : 'unknown';
        const attributes: Record<string, string> = {};

        for (let i = 0; i < attrCount; i++) {
          const attrOffset = extStart + attrStart + i * attrSize;
          if (attrOffset + 20 > offset + chunkSize) break;

          const attrNameIdx = buffer.readInt32LE(attrOffset + 4);
          const rawValueIdx = buffer.readInt32LE(attrOffset + 8);
          const dataType = buffer.readUInt8(attrOffset + 15);
          const data = buffer.readInt32LE(attrOffset + 16);

          const attrName =
            attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : `attr_${i}`;
          attributes[attrName] = formatAttributeValue(strings, rawValueIdx, dataType, data);
        }

        const element: AxmlElement = { tag, attributes, children: [] };
        if (stack.length > 0) {
          stack[stack.length - 1].children.push(element);
        } else {
          rootElement = element;
        }
        stack.push(element);
      }
    } else if (chunkType === RES_XML_END_ELEMENT_TYPE) {
      if (stack.length > 0) {
        stack.pop();
      }
    }

    offset += chunkSize;
  }

  return rootElement;
}
