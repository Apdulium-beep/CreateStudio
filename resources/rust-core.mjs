import {readFileSync} from 'node:fs';

const wasmName = 'create_studio_resources.wasm';
const candidates = [
  new URL(wasmName, import.meta.url),
  new URL(`../.build/rust-core/wasm32-unknown-unknown/release/${wasmName}`, import.meta.url),
];
const noTexture = 0xffffffff;
const maxObjInput = 8 * 1024 * 1024;
const archiveEntryWords = 8;
const exportedFunctions = [
  'resources_abi_version', 'resources_alloc', 'resources_free', 'resources_zip_entries',
  'resources_obj_mesh', 'resources_mesh_free',
];

let loadedCore;

export function getResourceCore() {
  if (loadedCore !== undefined) return loadedCore;
  for (const candidate of candidates) {
    try {
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(candidate)));
      const api = instance.exports;
      if (api.memory instanceof WebAssembly.Memory &&
          exportedFunctions.every(name => typeof api[name] === 'function') &&
          api.resources_abi_version() === 1) {
        loadedCore = resourceCore(api);
        return loadedCore;
      }
    } catch {
      // The worker can run with only JavaScript, including from an ordinary source checkout.
    }
  }
  return loadedCore = null;
}

function resourceCore(api) {
  function run(operation) {
    const allocations = [];
    function allocate(length) {
      const pointer = api.resources_alloc(length) >>> 0;
      if (!pointer) throw Error('Rust resource buffer allocation failed');
      allocations.push([pointer, length]);
      return pointer;
    }
    try {
      const result = operation(allocate);
      for (const [pointer, length] of allocations) api.resources_free(pointer, length);
      return result;
    } catch {
      // A trap may leave the instance in an invalid state. Let the worker discard it.
      loadedCore = null;
      return null;
    }
  }

  function readZipEntries(directoryLength, count, readDirectory, classify) {
    if (!count) return {entries: new Map(), indexed: new Set()};
    if (!directoryLength) return null;
    return run(allocate => {
      const input = allocate(directoryLength);
      const output = allocate(count * archiveEntryWords * 4);
      const directory = Buffer.from(api.memory.buffer, input, directoryLength);
      readDirectory(directory);
      const written = api.resources_zip_entries(input, directory.length, output, count);
      if (written < 0) return null;
      const records = new Uint32Array(api.memory.buffer, output, written * archiveEntryWords);
      const entries = new Map(), indexed = new Set();
      for (let at = 0; at < records.length; at += archiveEntryWords) {
        const nameOffset = records[at], nameLength = records[at + 1];
        const name = directory.toString('utf8', nameOffset, nameOffset + nameLength);
        entries.set(name, {
          method: records[at + 2], flags: records[at + 3], compressed: records[at + 4],
          size: records[at + 5], offset: records[at + 6],
        });
        const kind = records[at + 7];
        if (kind === 1 || kind === 2 || kind === 3 && classify(name)) indexed.add(name);
      }
      return {entries, indexed};
    });
  }

  function parseObj(input, materials, fallback, flipV) {
    if (typeof input === 'string') {
      if (input.length > maxObjInput || !input.isWellFormed()) return null;
      input = Buffer.from(input);
    }
    if (!Buffer.isBuffer(input) || input.length > maxObjInput) return null;
    if (!input.length) return [];
    if (!materials || ![null, Object.prototype].includes(Object.getPrototypeOf(materials))) return null;
    if (fallback && typeof fallback !== 'string') return null;
    const textures = [], textureIds = new Map(), rows = [];
    function textureId(texture) {
      if (!textureIds.has(texture)) {
        textureIds.set(texture, textures.length);
        textures.push(texture);
      }
      return textureIds.get(texture);
    }
    let materialBytes = 4;
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(materials))) {
      if (!Object.hasOwn(descriptor, 'value')) return null;
      const texture = descriptor.value;
      if (!texture) continue;
      if (typeof texture !== 'string' || !name.isWellFormed()) return null;
      const bytes = Buffer.from(name);
      materialBytes += 8 + bytes.length;
      if (materialBytes > maxObjInput) return null;
      rows.push([bytes, textureId(texture)]);
    }
    const fallbackId = fallback ? textureId(fallback) : noTexture;

    return run(allocate => {
      const inputPointer = allocate(input.length);
      const materialPointer = allocate(materialBytes);
      const lengthPointer = allocate(4);
      new Uint8Array(api.memory.buffer, inputPointer, input.length).set(input);
      const table = Buffer.from(api.memory.buffer, materialPointer, materialBytes);
      table.writeUInt32LE(rows.length, 0);
      let offset = 4;
      for (const [name, id] of rows) {
        table.writeUInt32LE(name.length, offset);
        table.writeUInt32LE(id, offset + 4);
        name.copy(table, offset + 8);
        offset += 8 + name.length;
      }
      const meshPointer = api.resources_obj_mesh(inputPointer, input.length, materialPointer,
        materialBytes, fallbackId, Number(!!flipV), lengthPointer) >>> 0;
      if (!meshPointer) return null;
      const length = new Uint32Array(api.memory.buffer, lengthPointer, 1)[0];
      try {
        const vertices = new Float64Array(api.memory.buffer, meshPointer, length);
        const batches = [];
        for (let offset = 0; offset < vertices.length;) {
          const texture = textures[vertices[offset]], count = vertices[offset + 1];
          const start = offset + 2, uv = start + count * 3, normal = uv + count * 2;
          offset = normal + count * 3;
          if (!texture || !Number.isSafeInteger(count) || count < 0 || offset > vertices.length) {
            throw Error('Invalid Rust OBJ result');
          }
          batches.push({
            texture,
            positions: Array.from(vertices.subarray(start, uv)),
            uvs: Array.from(vertices.subarray(uv, normal)),
            normals: Array.from(vertices.subarray(normal, offset)),
          });
        }
        return batches;
      } finally {
        api.resources_mesh_free(meshPointer, length);
      }
    });
  }

  return {readZipEntries, parseObj};
}
