const ABI_VERSION = 1;

let core = null;

export function getRustCore() {
  return core;
}

export function initializeRustCore(bytes) {
  if (core) return core;

  const module = new WebAssembly.Module(bytes);
  const exports = new WebAssembly.Instance(module).exports;
  if (!(exports.memory instanceof WebAssembly.Memory) ||
      typeof exports.core_alloc !== 'function' ||
      typeof exports.core_dealloc !== 'function' ||
      typeof exports.core_abi_version !== 'function' ||
      exports.core_abi_version() !== ABI_VERSION) {
    throw new Error('Несовместимый интерфейс вычислительного ядра Create Studio');
  }

  core = exports;
  return core;
}

export function initializeBundledRustCore() {
  // esbuild injects the bytes into the renderer bundle. Node can load them explicitly.
  if (typeof createStudioWasmBytes === 'undefined') return;

  try {
    initializeRustCore(createStudioWasmBytes);
  } catch (error) {
    console.warn('Не удалось запустить вычислительное ядро Create Studio.', error);
  }
}
