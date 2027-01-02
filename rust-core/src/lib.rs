mod kinetics;
mod geometry;
mod nbt;
#[cfg(target_arch = "wasm32")]
mod planning;
#[cfg(target_arch = "wasm32")]
mod logistics;
#[cfg(target_arch = "wasm32")]
mod machines;
#[cfg(target_arch = "wasm32")]
mod processing;
#[cfg(target_arch = "wasm32")]
mod storage;
#[cfg(target_arch = "wasm32")]
mod stress;
mod transport;

use std::alloc::{Layout, alloc_zeroed, dealloc};

const ABI_VERSION: u32 = 1;
const BUFFER_ALIGNMENT: usize = 8;

#[cfg(target_arch = "wasm32")]
unsafe fn simulation_buffer<'a>(
    ptr: *mut f64,
    input_len: u32,
    output_len: u32,
) -> Option<(&'a [f64], &'a mut [f64])> {
    let length = usize::try_from(input_len.checked_add(output_len)?).ok()?;
    if ptr.is_null() || !ptr.is_aligned() || length > isize::MAX as usize / size_of::<f64>() {
        return None;
    }
    // The exported kernel requires an allocation of exactly this extent.
    let values = unsafe { std::slice::from_raw_parts_mut(ptr, length) };
    let (input, output) = values.split_at_mut(input_len as usize);
    Some((input, output))
}

#[unsafe(no_mangle)]
pub extern "C" fn core_abi_version() -> u32 {
    ABI_VERSION
}

/// Allocates a zeroed, eight-byte aligned buffer in linear memory.
/// Returns null for a zero length, an invalid layout or an allocation failure.
#[unsafe(no_mangle)]
pub extern "C" fn core_alloc(byte_len: u32) -> *mut u8 {
    if byte_len == 0 {
        return std::ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(byte_len as usize, BUFFER_ALIGNMENT) else {
        return std::ptr::null_mut();
    };
    // The layout is valid and nonzero.
    unsafe { alloc_zeroed(layout) }
}

/// Releases a buffer allocated by `core_alloc`.
///
/// # Safety
/// A non-null pointer must refer to a live `core_alloc` allocation and
/// `byte_len` must be its original length. Release each allocation once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn core_dealloc(buffer: *mut u8, byte_len: u32) {
    if buffer.is_null() || byte_len == 0 {
        return;
    }
    let Ok(layout) = Layout::from_size_align(byte_len as usize, BUFFER_ALIGNMENT) else {
        return;
    };
    // The caller supplies the original allocation and length.
    unsafe { dealloc(buffer, layout) };
}
