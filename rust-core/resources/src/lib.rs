mod archive;
mod obj;

use std::alloc::{Layout, alloc_zeroed, dealloc};
use std::ptr;
use std::slice;

#[unsafe(no_mangle)]
pub extern "C" fn resources_abi_version() -> u32 {
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn resources_alloc(length: u32) -> *mut u8 {
    let Ok(layout) = Layout::from_size_align(length as usize, 8) else {
        return ptr::null_mut();
    };
    if length == 0 {
        return ptr::null_mut();
    }
    // The layout is valid and nonzero.
    unsafe { alloc_zeroed(layout) }
}

/// # Safety
/// The buffer must be a live allocation from resources_alloc with the same length.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn resources_free(buffer: *mut u8, length: u32) {
    if !buffer.is_null() && length != 0 {
        // The caller supplies the original allocation and length.
        unsafe { dealloc(buffer, Layout::from_size_align(length as usize, 8).unwrap()) }
    }
}

/// # Safety
/// The directory and output must be disjoint live allocations with the given byte
/// length and space for count archive records respectively.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn resources_zip_entries(
    directory: *const u8,
    length: u32,
    output: *mut archive::Entry,
    count: u32,
) -> i32 {
    if count == 0 {
        return 0;
    }
    if directory.is_null() || output.is_null() || count >= 65_535 || length > 64 * 1024 * 1024 {
        return -1;
    }
    let directory = unsafe { slice::from_raw_parts(directory, length as usize) };
    let output = unsafe { slice::from_raw_parts_mut(output, count as usize) };
    archive::read_entries(directory, output).map_or(-1, |count| count as i32)
}

/// # Safety
/// Input and materials point to their respective live allocations. The length
/// pointer must be disjoint and writable. Release the result via resources_mesh_free.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn resources_obj_mesh(
    input: *const u8,
    input_len: u32,
    materials: *const u8,
    materials_len: u32,
    fallback: u32,
    flip_v: u32,
    output_len: *mut u32,
) -> *mut f64 {
    if input.is_null()
        || materials.is_null()
        || output_len.is_null()
        || input_len > obj::MAX_INPUT as u32
        || materials_len > obj::MAX_INPUT as u32
    {
        return ptr::null_mut();
    }
    let input = unsafe { slice::from_raw_parts(input, input_len as usize) };
    let materials = unsafe { slice::from_raw_parts(materials, materials_len as usize) };
    let Some(mesh) = obj::parse(input, materials, fallback, flip_v != 0) else {
        return ptr::null_mut();
    };
    let mesh = mesh.into_boxed_slice();
    unsafe { *output_len = mesh.len() as u32 };
    Box::into_raw(mesh).cast::<f64>()
}

/// # Safety
/// The pointer must be a live result of resources_obj_mesh with the same length.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn resources_mesh_free(result: *mut f64, length: u32) {
    if !result.is_null() {
        let slice = ptr::slice_from_raw_parts_mut(result, length as usize);
        unsafe { drop(Box::from_raw(slice)) }
    }
}
