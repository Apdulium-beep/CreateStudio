import {getRustCore} from '../simulation/rust-core.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

// The result contains the offset and byte size of a core_alloc allocation.
// undefined means the core is unavailable, while null is a rejected packet.
function convert(core, operation, input) {
  const capacity = Math.max(input.byteLength, 1);
  let inputOffset = 0, resultOffset = 0, outputOffset = 0, outputLength = 0;
  try {
    inputOffset = core.core_alloc(capacity) >>> 0;
    resultOffset = core.core_alloc(8) >>> 0;
    if (!inputOffset || !resultOffset) return undefined;
    new Uint8Array(core.memory.buffer, inputOffset, input.byteLength).set(input);
    const status = core[operation](inputOffset, input.byteLength, resultOffset);
    if (status !== 0) return status === 1 ? null : undefined;
    // The operation may have grown memory, invalidating earlier views.
    const result = new DataView(core.memory.buffer, resultOffset, 8);
    outputOffset = result.getUint32(0, true);
    outputLength = result.getUint32(4, true);
    return new Uint8Array(core.memory.buffer, outputOffset, outputLength).slice();
  } catch {
    return undefined;
  } finally {
    if (outputOffset) core.core_dealloc(outputOffset, outputLength);
    if (resultOffset) core.core_dealloc(resultOffset, 8);
    if (inputOffset) core.core_dealloc(inputOffset, capacity);
  }
}

// These are renderer value kinds. Java tag parsing and validation are in Rust.
function decodePacket(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  function length() {
    const len = view.getUint32(offset, true);
    offset += 4;
    if (len > bytes.length - offset) throw Error('Invalid NBT packet length');
    return len;
  }
  function text() {
    const len = length();
    const result = decoder.decode(bytes.subarray(offset, offset + len));
    offset += len;
    return result;
  }
  function read() {
    switch (view.getUint8(offset++)) {
      case 0: return null;
      case 1: {
        const n = view.getFloat64(offset, true);
        offset += 8;
        return n;
      }
      case 2: return text();
      case 3: {
        const count = length(), values = new Array(count);
        for (let i = 0; i < count; i++) values[i] = read();
        return values;
      }
      case 4: {
        const count = length(), values = Object.create(null);
        for (let i = 0; i < count; i++) values[text()] = read();
        return values;
      }
      default: throw Error('Invalid NBT packet value');
    }
  }
  const result = read();
  if (offset !== bytes.length || !result) throw Error('Invalid NBT packet');
  return result;
}

export function decodeRustNbt(bytes) {
  const core = getRustCore();
  if (typeof core?.nbt_decode !== 'function') return undefined;
  const output = convert(core, 'nbt_decode', bytes);
  if (!output) return output;
  try {
    return decodePacket(output);
  } catch {
    return undefined;
  }
}

// The encode packet contains the existing structureData fields in schema order.
// Strings and sequences are length-prefixed. The Rust encoder owns the Java NBT layout.
class StructurePacket {
  constructor() {
    this.bytes = new Uint8Array(1024);
    this.view = new DataView(this.bytes.buffer);
    this.offset = 0;
  }

  reserve(size) {
    const start = this.offset;
    this.offset += size;
    if (this.offset > this.bytes.length) {
      const larger = new Uint8Array(Math.max(this.offset, this.bytes.length * 2));
      larger.set(this.bytes);
      this.bytes = larger;
      this.view = new DataView(larger.buffer);
    }
    return start;
  }

  int(n) {
    const offset = this.reserve(4);
    this.view.setInt32(offset, n, true);
  }
  byte(n) {
    const offset = this.reserve(1);
    this.view.setUint8(offset, n);
  }

  text(value) {
    const bytes = encoder.encode(value);
    if (bytes.length > 65535) throw Error('Слишком длинная строка NBT');
    this.int(bytes.length);
    const offset = this.reserve(bytes.length);
    this.bytes.set(bytes, offset);
  }

  ints(values) {
    this.int(values.length);
    for (const n of values) this.int(n);
  }

  settings(settings) {
    const fields = Object.entries(settings);
    this.int(fields.length);
    for (const [name, tag] of fields) {
      this.text(name);
      this.byte(tag.type);
      switch (tag.type) {
        case 1: this.byte(tag.value); break;
        case 3: this.int(tag.value); break;
        case 8: this.text(tag.value); break;
        case 9:
          this.int(tag.value.length);
          for (const row of tag.value) this.settings(row);
          break;
        case 10: this.settings(tag.value); break;
        default: throw Error('Неподдерживаемый тип настройки NBT');
      }
    }
  }

  structure(data) {
    this.int(data.DataVersion);
    this.ints(data.size);
    this.int(data.palette.length);
    for (const row of data.palette) {
      this.text(row.Name);
      const properties = Object.entries(row.Properties);
      this.int(properties.length);
      for (const [name, value] of properties) {
        this.text(name);
        this.text(value);
      }
    }
    this.int(data.blocks.length);
    for (const row of data.blocks) {
      this.ints(row.pos);
      this.int(row.state);
      this.byte(row.nbt ? 1 : 0);
      if (row.nbt) this.settings(row.nbt);
    }
    return this.bytes.subarray(0, this.offset);
  }
}

export function encodeRustNbt(data) {
  const core = getRustCore();
  if (typeof core?.nbt_encode !== 'function') return undefined;
  try {
    const input = new StructurePacket().structure(data);
    return convert(core, 'nbt_encode', input) ?? undefined;
  } catch {
    // Keep the existing JS errors for invalid structureData passed by callers.
    return undefined;
  }
}
