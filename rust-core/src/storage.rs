use std::collections::HashMap;

const FIELDS: usize = 9;

struct Container {
    position: [i32; 3],
    in_grid: bool,
    kind: u8,
    facing: u32,
    axis: u8,
    chest_type: u8,
    manual: bool,
}

fn groups(containers: &[Container]) -> Vec<Vec<usize>> {
    let mut order: Vec<_> = (0..containers.len()).collect();
    order.sort_by_key(|&index| {
        let [x, y, z] = containers[index].position;
        (y, x, z)
    });
    let grid: HashMap<_, _> = containers
        .iter()
        .enumerate()
        .filter(|(_, block)| block.in_grid)
        .map(|(index, block)| (block.position, index))
        .collect();
    let mut grouped = vec![false; containers.len()];
    let mut result = Vec::new();
    for index in order {
        if grouped[index] {
            continue;
        }
        let block = &containers[index];
        let available = |position| {
            grid.get(&position)
                .copied()
                .filter(|&other| !grouped[other] && containers[other].kind == block.kind)
        };
        let members = if block.kind == 2 {
            let axis = usize::from(block.axis == 2) * 2;
            let cross = 2 - axis;
            (1..=3)
                .rev()
                .find_map(|width| {
                    let mut members = Vec::new();
                    for step in 0..width * 3 {
                        let mut slice = Vec::new();
                        for y in 0..width {
                            for offset in 0..width {
                                let mut position = block.position;
                                position[axis] += step;
                                position[1] += y;
                                position[cross] += offset;
                                if let Some(other) = available(position) {
                                    if containers[other].axis == axis as u8 {
                                        slice.push(other);
                                    }
                                }
                            }
                        }
                        if slice.len() != (width * width) as usize {
                            break;
                        }
                        members.extend(slice);
                    }
                    (!members.is_empty()).then_some(members)
                })
                .unwrap_or_default()
        } else {
            let mut position = block.position;
            position[if block.facing <= 1 { 0 } else { 2 }] += 1;
            available(position)
                .filter(|&other| {
                    let neighbor = &containers[other];
                    block.facing == neighbor.facing
                        && (!(block.manual || neighbor.manual)
                            || (block.chest_type != 0
                                && neighbor.chest_type != 0
                                && block.chest_type != neighbor.chest_type))
                })
                .map_or_else(Vec::new, |other| vec![index, other])
        };
        if !members.is_empty() {
            for &member in &members {
                grouped[member] = true;
            }
            result.push(members);
        }
    }
    result
}

/// The caller owns an aligned allocation of input_len + output_len f64 values.
#[cfg(target_arch = "wasm32")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn storage_groups(ptr: *mut f64, input_len: u32, output_len: u32) -> u32 {
    let Some((input, output)) = (unsafe { crate::simulation_buffer(ptr, input_len, output_len) })
    else {
        return 0;
    };
    let rows = input.chunks_exact(FIELDS);
    if !rows.remainder().is_empty() || output.len() != 1 + 2 * rows.len() {
        return 0;
    }
    let containers: Vec<_> = rows
        .map(|row| Container {
            position: [row[0] as i32, row[1] as i32, row[2] as i32],
            in_grid: row[3] != 0.0,
            kind: row[4] as u8,
            facing: row[5] as u32,
            axis: row[6] as u8,
            chest_type: row[7] as u8,
            manual: row[8] != 0.0,
        })
        .collect();
    let result = groups(&containers);
    output[0] = result.len() as f64;
    let mut cursor = 1;
    for group in result {
        output[cursor] = group.len() as f64;
        cursor += 1;
        for index in group {
            output[cursor] = index as f64;
            cursor += 1;
        }
    }
    1
}
