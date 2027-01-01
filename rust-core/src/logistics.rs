use std::collections::HashMap;

const FIELDS: usize = 7;

fn links(
    grid: &HashMap<[i32; 3], usize>,
    position: [i32; 3],
    [dx, dy, dz]: [i32; 3],
    device: u8,
) -> [Option<usize>; 3] {
    let [x, y, z] = position;
    let at = |dx, dy, dz| grid.get(&[x + dx, y + dy, z + dz]).copied();
    match device {
        0 => [at(0, 1, 0), at(dx, -1, dz), None], // Chute
        1 => [at(dx, dy, dz), None, None],        // Detector
        2 => [at(0, -1, 0), None, None],          // Tunnel
        3 => [at(-dx, -dy, -dz), at(0, -1, 0), at(dx, dy, dz)], // Funnel
        _ => [None; 3],
    }
}

/// The caller owns an aligned allocation of input_len + output_len f64 values.
#[cfg(target_arch = "wasm32")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn logistics_links(
    ptr: *mut f64,
    input_len: u32,
    output_len: u32,
    grid_len: u32,
) -> u32 {
    let Some((input, output)) = (unsafe { crate::simulation_buffer(ptr, input_len, output_len) })
    else {
        return 0;
    };
    let Some(grid_fields) = (grid_len as usize).checked_mul(3) else {
        return 0;
    };
    let Some((cells, devices)) = input.split_at_checked(grid_fields) else {
        return 0;
    };
    let devices = devices.chunks_exact(FIELDS);
    if !devices.remainder().is_empty() || output.len() != 3 * devices.len() {
        return 0;
    }
    let grid = cells
        .chunks_exact(3)
        .enumerate()
        .map(|(index, point)| ([point[0] as i32, point[1] as i32, point[2] as i32], index))
        .collect();
    for (device, result) in devices.zip(output.chunks_exact_mut(3)) {
        let position = [device[0] as i32, device[1] as i32, device[2] as i32];
        let direction = [device[3] as i32, device[4] as i32, device[5] as i32];
        for (slot, link) in
            result
                .iter_mut()
                .zip(links(&grid, position, direction, device[6] as u8))
        {
            *slot = link.map_or(-1.0, |index| index as f64);
        }
    }
    1
}
