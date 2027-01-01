import { getRustCore } from '../simulation/rust-core.js';

const floatBytes = Float64Array.BYTES_PER_ELEMENT;
export const operation = Object.freeze({
  reachable: 1, rank: 2, ancestors: 3, levels: 4, schedule: 5, demand: 6, resize: 7, variants: 8,
});

// Estimate the amount of work before constructing an ABI buffer. Each
// caller passes its own unit: recipes, choices, graph entries or stages.
const minimumWork = Object.freeze({
  [operation.reachable]: 512,
  [operation.rank]: 24,
  [operation.ancestors]: 128,
  [operation.levels]: 96,
  [operation.schedule]: 96,
  [operation.demand]: 96,
  [operation.resize]: 128,
  [operation.variants]: 48,
});

export function useRustPlanning(operation, work) {
  return work >= minimumWork[operation] && typeof getRustCore()?.planning_run === 'function';
}

export function runPlanning(operation, values, payload = null) {
  const core = getRustCore();
  if (typeof core?.planning_run !== 'function') return null;
  const count = values.length + (payload?.length ?? 0);
  const byteLen = count * floatBytes;
  if (!byteLen || byteLen > 0x7fffffff) return null;
  let input = 0, output = 0, outputBytes = 0;
  try {
    input = core.core_alloc(byteLen) >>> 0;
    if (!input) return null;
    const buffer = new Float64Array(core.memory.buffer, input, count);
    buffer.set(values);
    if (payload) buffer.set(payload, values.length);
    const result = core.planning_run(operation, input, byteLen);
    if (!result) return null;
    output = Number(result & 0xffffffffn);
    outputBytes = Number((result >> 32n) & 0xffffffffn);
    return new Float64Array(core.memory.buffer, output, outputBytes / floatBytes).slice();
  } catch (error) {
    if (error instanceof WebAssembly.RuntimeError) return null;
    throw error;
  } finally {
    if (output) core.core_dealloc(output, outputBytes);
    if (input) core.core_dealloc(input, byteLen);
  }
}
