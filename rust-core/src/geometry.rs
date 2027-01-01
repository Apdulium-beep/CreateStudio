use std::collections::HashMap;

const MAX_BLOCKS: usize = 15_000;
const MAX_BELT_CELLS: usize = 65;
const NEIGHBORS: [[i32; 3]; 6] = [
    [0, 0, -1],
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
];
const OPPOSITE: [usize; 6] = [2, 3, 0, 1, 5, 4];

const FENCE: i32 = 1;
const WALL: i32 = 2;
const PANE: i32 = 3;
const PIPE: i32 = 4;
const STAIRS: i32 = 5;
const GATE: i32 = 6;

type Cell = [i32; 3];
type Row = [i32; 8];
type Grid = HashMap<Cell, usize>;

fn cell(row: &[i32]) -> Cell {
    [row[0], row[1], row[2]]
}

fn neighbor(grid: &Grid, position: Cell, direction: usize) -> Option<usize> {
    let adjacent =
        std::array::from_fn(|axis| position[axis].checked_add(NEIGHBORS[direction][axis]));
    let [Some(x), Some(y), Some(z)] = adjacent else {
        return None;
    };
    grid.get(&[x, y, z]).copied()
}

fn connected(block: &Row, other: &Row, direction: usize) -> bool {
    let kind = block[3];
    let other_kind = other[3];
    let solid = other[4] & (1 << OPPOSITE[direction]) != 0;
    let gate_axis = if (0..4).contains(&other[6]) {
        other[6] % 2
    } else {
        -1
    };
    let gate = other_kind == GATE && gate_axis != direction as i32 % 2;
    match kind {
        FENCE => match other_kind {
            FENCE => block[5] & 1 == other[5] & 1,
            GATE => gate,
            _ => solid,
        },
        WALL => other_kind == WALL || gate || solid,
        PANE => other_kind == PANE || solid,
        PIPE => {
            other_kind == PIPE
                || other[5] & 2 != 0
                || other[5] & 4 != 0
                    && (other[6] == direction as i32 || other[6] == OPPOSITE[direction] as i32)
        }
        _ => false,
    }
}

fn stair_shape(blocks: &[Row], grid: &Grid, block: &Row) -> i32 {
    let position = cell(block);
    let facing = block[6] as usize;
    let left = (facing + 3) % 4;
    let half = if block[7] == 0 { 1 } else { block[7] };
    let stair = |direction| {
        let other = &blocks[neighbor(grid, position, direction)?];
        (other[3] == STAIRS && other[7] == half).then_some(other[6] as usize)
    };
    if let Some(front) = stair(facing) {
        if front % 2 != facing % 2 && stair(OPPOSITE[front]) != Some(facing) {
            return if front == left { 1 } else { 2 };
        }
    }
    if let Some(back) = stair(OPPOSITE[facing]) {
        if back % 2 != facing % 2 && stair(back) != Some(facing) {
            return if back == left { 3 } else { 4 };
        }
    }
    0
}

fn connection_states(blocks: &[Row], output: &mut [i32]) {
    let grid: Grid = blocks
        .iter()
        .enumerate()
        .map(|(i, row)| (cell(row), i))
        .collect();
    for (block, out) in blocks.iter().zip(output.chunks_exact_mut(2)) {
        let kind = block[3];
        if kind == STAIRS {
            out[1] = stair_shape(blocks, &grid, block);
            continue;
        }
        if !matches!(kind, FENCE | WALL | PANE | PIPE) {
            continue;
        }
        let position = cell(block);
        for direction in 0..if kind == PIPE { 6 } else { 4 } {
            let other = neighbor(&grid, position, direction);
            if other.is_some_and(|i| connected(block, &blocks[i], direction)) {
                out[0] |= 1 << direction;
            }
        }
        if kind == WALL {
            let above = neighbor(&grid, position, 4);
            out[1] = above.map_or(-1, |i| i as i32);
            if above.is_some_and(|i| blocks[i][4] & (1 << 5) != 0) {
                out[0] |= 1 << 6;
            }
        }
    }
}

/// Each block is [x, y, z, kind, solid faces, trait, facing, half].
/// Each output record is [connection mask, shape or wall-above index].
///
/// # Safety
/// The caller supplies ten aligned i32 words per block in one allocation.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn editor_connections(buffer: *mut i32, count: u32) -> i32 {
    let count = count as usize;
    if buffer.is_null() || count == 0 || count > MAX_BLOCKS {
        return 0;
    }
    let buffer = unsafe { std::slice::from_raw_parts_mut(buffer, count * 10) };
    let (input, output) = buffer.split_at_mut(count * 8);
    // Row is exactly eight i32 values, with the same alignment as the input.
    let blocks = unsafe { std::slice::from_raw_parts(input.as_ptr().cast::<Row>(), count) };
    if blocks
        .iter()
        .any(|b| b[3] == STAIRS && !(0..4).contains(&b[6]))
    {
        return 0;
    }
    output.fill(0);
    connection_states(blocks, output);
    1
}

const BELT_HEADER: usize = 4;
const BELT_WORDS: usize = BELT_HEADER + MAX_BELT_CELLS * 4;

fn belt_plan(start: Cell, end: Cell, axis: usize, maximum: i32, blocks: &[i32], out: &mut [i32]) {
    let delta: Cell = std::array::from_fn(|i| end[i] - start[i]);
    let distances = delta.map(i32::abs);
    let steps = *distances.iter().max().unwrap();
    let dimensions = delta.iter().filter(|&&d| d != 0).count();
    out[0] = if delta[axis] != 0 {
        1
    } else if steps == 0 {
        2
    } else if dimensions == 2 && distances.iter().any(|&d| d != 0 && d != steps) {
        3
    } else if axis == 1 && dimensions != 1 {
        4
    } else if steps + 1 > maximum {
        5
    } else {
        0
    };
    if out[0] != 0 {
        return;
    }

    let step = delta.map(i32::signum);
    out[1] = if delta[0] != 0 || delta[2] == 0 && axis != 0 {
        if delta[0] < 0 { 3 } else { 1 }
    } else if delta[2] < 0 {
        0
    } else {
        2
    };
    out[2] = if axis == 1 {
        4
    } else if delta[1] == 0 {
        0
    } else if delta[0] == 0 && delta[2] == 0 {
        3
    } else if delta[1] > 0 {
        1
    } else {
        2
    };
    out[3] = steps + 1;
    let path_axis = step.iter().position(|&n| n != 0).unwrap();
    let mut occupied = [None; MAX_BELT_CELLS + 1];
    for (i, row) in blocks.chunks_exact(4).enumerate() {
        let offset =
            (i64::from(row[path_axis]) - i64::from(start[path_axis])) * i64::from(step[path_axis]);
        if offset >= 0
            && offset <= i64::from(steps)
            && offset <= MAX_BELT_CELLS as i64
            && (0..3).all(|a| row[a] == start[a] + step[a] * offset as i32)
        {
            // The last block at a repeated coordinate wins, as in the JS Map.
            occupied[offset as usize] = Some((i, row[3]));
        }
    }
    for (index, old) in occupied.into_iter().enumerate().take(steps as usize + 1) {
        let position: Cell = std::array::from_fn(|a| start[a] + step[a] * index as i32);
        if old.is_some_and(|(_, anchor)| anchor != axis as i32) {
            out[0] = 6;
            out[1..4].copy_from_slice(&position);
            return;
        }
        if position[0].abs() > 32 || position[2].abs() > 32 || !(0..=32).contains(&position[1]) {
            out[0] = 7;
            return;
        }
        let offset = BELT_HEADER + index * 4;
        out[offset..offset + 3].copy_from_slice(&position);
        out[offset + 3] = old.map_or(-1, |(i, _)| i as i32);
    }
}

/// Input rows are [x, y, z, anchor axis or -1]. Output is a status and three
/// detail words, then up to 65 records of [x, y, z, original block index].
///
/// # Safety
/// The buffer must contain four aligned i32 words per block plus BELT_WORDS.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn editor_belt_plan(
    buffer: *mut i32,
    count: u32,
    sx: i32,
    sy: i32,
    sz: i32,
    ex: i32,
    ey: i32,
    ez: i32,
    axis: u32,
    maximum: i32,
) -> i32 {
    let count = count as usize;
    if buffer.is_null()
        || count > MAX_BLOCKS
        || axis > 2
        || [sx, sy, sz, ex, ey, ez]
            .iter()
            .any(|coordinate| !(-1_000_000..=1_000_000).contains(coordinate))
    {
        return 0;
    }
    let buffer = unsafe { std::slice::from_raw_parts_mut(buffer, count * 4 + BELT_WORDS) };
    let (blocks, output) = buffer.split_at_mut(count * 4);
    belt_plan(
        [sx, sy, sz],
        [ex, ey, ez],
        axis as usize,
        maximum,
        blocks,
        output,
    );
    1
}
