mod kinetics;

use std::alloc::{Layout, alloc_zeroed, dealloc};

const ABI_VERSION: u32 = 1;
const BUFFER_ALIGNMENT: usize = 8;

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
