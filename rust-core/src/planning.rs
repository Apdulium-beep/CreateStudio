#[path = "planning_batches.rs"]
mod batches;
#[path = "planning_graph.rs"]
mod graph;
#[path = "planning_recipes.rs"]
mod recipes;
#[path = "planning_search.rs"]
mod search;

struct Input<'a>(&'a [f64]);

impl Input<'_> {
    fn number(&mut self) -> Option<f64> {
        let (&first, rest) = self.0.split_first()?;
        self.0 = rest;
        Some(first)
    }

    fn index(&mut self) -> Option<usize> {
        let value = self.number()?;
        (value >= 0.0 && value <= u32::MAX as f64 && value.fract() == 0.0).then_some(value as usize)
    }

    fn flag(&mut self) -> Option<bool> {
        Some(self.number()? != 0.0)
    }

    fn list<T>(&mut self, mut read: impl FnMut(&mut Self) -> Option<T>) -> Option<Vec<T>> {
        let count = self.index()?;
        if count > self.0.len() {
            return None;
        }
        (0..count).map(|_| read(self)).collect()
    }

    fn indices(&mut self) -> Option<Vec<usize>> {
        self.list(Self::index)
    }
}

// Match Number(value.toFixed(8)), including half ties and signed rounded zero.
fn fixed_8(value: f64) -> f64 {
    if !value.is_finite() || value.abs() >= 1e21 || value == 0.0 {
        return value + 0.0;
    }
    let bits = value.abs().to_bits();
    let exponent = ((bits >> 52) & 0x7ff) as i32;
    let significand = bits & ((1 << 52) - 1) | (u64::from(exponent != 0) << 52);
    let power = exponent.max(1) - 1075;
    let scaled = u128::from(significand) * 100_000_000;
    let rounded = if power >= 0 {
        scaled << power
    } else if power > -128 {
        (scaled + (1 << (-power - 1))) >> -power
    } else {
        0
    };
    let magnitude = if rounded <= (1 << 53) {
        rounded as f64 / 100_000_000.0
    } else {
        format!("{}.{:08}", rounded / 100_000_000, rounded % 100_000_000)
            .parse::<f64>()
            .unwrap_or(f64::NAN)
    };
    magnitude.copysign(value)
}

/// Dispatches a planning operation on an aligned core_alloc buffer of f64
/// values. The upper half of the result is its byte length and the lower
/// half is its address. Zero means the caller should use its fallback.
///
/// # Safety
/// The caller must pass a live core_alloc buffer of input_bytes bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn planning_run(
    operation: u32,
    pointer: *const f64,
    input_bytes: u32,
) -> u64 {
    let width = std::mem::size_of::<f64>();
    let byte_len = input_bytes as usize;
    if pointer.is_null() || byte_len % width != 0 || byte_len > isize::MAX as usize {
        return 0;
    }
    let mut input = Input(unsafe { std::slice::from_raw_parts(pointer, byte_len / width) });
    let result = match operation {
        1 => recipes::reachable(&mut input),
        2 => recipes::rank(&mut input),
        3 => graph::ancestors(&mut input),
        4 => graph::levels(&mut input),
        5 => batches::schedule(&mut input),
        6 => batches::demand(&mut input),
        7 => batches::resize(&mut input),
        8 => search::variants(&mut input),
        _ => None,
    };
    let Some(result) = result.filter(|_| input.0.is_empty()) else {
        return 0;
    };
    let Ok(bytes) = u32::try_from(result.len().saturating_mul(width)) else {
        return 0;
    };
    let destination = crate::core_alloc(bytes);
    if destination.is_null() {
        return 0;
    }
    unsafe { std::ptr::copy_nonoverlapping(result.as_ptr(), destination.cast(), result.len()) };
    (u64::from(bytes) << 32) | u64::from(destination as u32)
}
