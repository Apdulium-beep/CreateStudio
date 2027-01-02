use std::collections::HashMap;

type Point = [i32; 3];

fn point(row: &[f64]) -> Point {
    [row[0] as i32, row[1] as i32, row[2] as i32]
}

fn index<K: std::hash::Hash + Eq>(map: &HashMap<K, usize>, key: K) -> f64 {
    map.get(&key).map_or(-1.0, |&i| i as f64)
}

fn layout(input: &[f64], output: &mut [f64]) -> Option<()> {
    let (&[cells, heads, saws, chains], data) = input.split_first_chunk::<4>()?;
    let (cells, data) = data.split_at_checked((cells as usize).checked_mul(3)?)?;
    let (heads, data) = data.split_at_checked((heads as usize).checked_mul(3)?)?;
    let (saws, mut data) = data.split_at_checked((saws as usize).checked_mul(5)?)?;
    let grid: HashMap<_, _> = cells.chunks_exact(3).map(point).zip(0..).collect();
    let saw_by_cell: HashMap<_, _> = saws.chunks_exact(5).map(point).zip(0..).collect();
    let (depots, output) = output.split_at_mut_checked(heads.len() / 3)?;
    let (saw_outputs, output) = output.split_at_mut_checked(2 * (saws.len() / 5))?;
    let (inlets, output) = output.split_at_mut_checked((chains as usize).checked_mul(2)?)?;
    let (hit_count, hits) = output.split_first_mut()?;

    let mut heads_by_belt = HashMap::new();
    for (head, (row, depot)) in heads.chunks_exact(3).zip(depots).enumerate() {
        let [x, y, z] = point(row);
        let below = [x, y - 2, z];
        heads_by_belt.insert(below, head);
        *depot = index(&grid, below);
    }
    for (saw, targets) in saws.chunks_exact(5).zip(saw_outputs.chunks_exact_mut(2)) {
        let [x, y, z] = point(saw);
        let [dx, dz] = [saw[3] as i32, saw[4] as i32];
        targets[0] = index(&grid, [x - dx, y, z - dz]);
        targets[1] = index(&grid, [x + dx, y, z + dz]);
    }

    let mut adjacency = Vec::new();
    for (chain, ends) in inlets.chunks_exact_mut(2).enumerate() {
        let (length, rest) = data.split_first()?;
        let (belts, rest) = rest.split_at_checked((*length as usize).checked_mul(3)?)?;
        data = rest;
        if belts.len() < 6 {
            return None;
        }
        let [ax, ay, az] = point(belts);
        let [bx, by, bz] = point(&belts[belts.len() - 3..]);
        let [dx, dz] = [(bx - ax).signum(), (bz - az).signum()];
        ends[0] = index(&saw_by_cell, [ax - dx, ay, az - dz]);
        ends[1] = index(&saw_by_cell, [bx + dx, by, bz + dz]);
        for (belt, row) in belts.chunks_exact(3).enumerate() {
            if let Some(&head) = heads_by_belt.get(&point(row)) {
                adjacency.push((chain, head, belt));
            }
        }
    }
    if !data.is_empty() || adjacency.len() > hits.len() / 3 {
        return None;
    }
    // Machine insertion order matters when one step reaches multiple gates.
    adjacency.sort_unstable();
    *hit_count = adjacency.len() as f64;
    for ((chain, head, belt), row) in adjacency.into_iter().zip(hits.chunks_exact_mut(3)) {
        row.copy_from_slice(&[chain as f64, head as f64, belt as f64]);
    }
    Some(())
}

/// Resolves machine input, output and belt gates at scene synchronization.
///
/// # Safety
/// The caller owns an aligned allocation of input_len + output_len f64 values.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn machines_layout(ptr: *mut f64, input_len: u32, output_len: u32) -> u32 {
    let Some((input, output)) = (unsafe { crate::simulation_buffer(ptr, input_len, output_len) })
    else {
        return 0;
    };
    u32::from(layout(input, output).is_some())
}
