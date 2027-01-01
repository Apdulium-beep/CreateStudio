use std::collections::HashMap;

const DIRECTIONS: [[i32; 3]; 6] = [
    [0, 0, -1],
    [0, 0, 1],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum KineticKind {
    Ordinary,
    Belt,
    Gearbox,
    Gearshift,
}

#[derive(Clone, Copy)]
pub enum Axis {
    X,
    Y,
    Z,
}

pub struct BeltLink {
    pub chain: u32,
    pub index: i64,
}

pub struct KineticBlock {
    pub id: u64,
    pub position: [i32; 3],
    pub axis: Axis,
    pub kind: KineticKind,
    pub size: u8,
    pub ports: u8,
    pub port_factors: [Option<f64>; 6],
    pub belt: Option<BeltLink>,
    pub drive: Option<f64>,
    pub generator: bool,
    pub impact_rate: f64,
    pub capacity_rate: f64,
}

pub struct Edge {
    pub index: usize,
    pub ratio: f64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Idle,
    InconsistentRatios,
    OpposingDrives,
    Overspeed,
    Powered,
    Overloaded,
}

pub struct Network {
    pub members: Vec<usize>,
    pub sources: Vec<usize>,
    pub status: Status,
    pub maximum_rpm: f64,
    pub limiting_block: usize,
    pub impact: f64,
    pub capacity: f64,
    pub reserve: f64,
    pub heaviest_block: Option<usize>,
}

#[derive(Default, Clone)]
pub struct BlockResult {
    pub calculated_rpm: f64,
    pub rpm: f64,
    pub safe_rpm: Option<f64>,
    pub impact: f64,
    pub capacity: f64,
}

pub struct Solution {
    pub blocks: Vec<BlockResult>,
    pub edges: Vec<Vec<Edge>>,
    pub networks: Vec<Network>,
    pub connections: usize,
    pub powered: usize,
    pub conflicts: usize,
}

fn axial_port(block: &KineticBlock, delta: [i32; 3]) -> bool {
    let axis = block.axis as usize;
    let port = if delta[axis] < 0 { 1 } else { 2 };
    delta[axis].abs() == 1
        && delta.iter().enumerate().all(|(i, &v)| i == axis || v == 0)
        && block.ports & port != 0
}

fn port_factor(block: &KineticBlock, delta: [i32; 3]) -> Option<f64> {
    let direction = DIRECTIONS.iter().position(|&vector| vector == delta)?;
    block.port_factors[direction]
        .or_else(|| (block.kind != KineticKind::Gearbox && axial_port(block, delta)).then_some(1.0))
}

fn transmission(a: &KineticBlock, b: &KineticBlock, delta: [i32; 3]) -> Option<f64> {
    if a.kind == KineticKind::Belt && b.kind == KineticKind::Belt {
        if let (Some(a_link), Some(b_link)) = (&a.belt, &b.belt) {
            if a_link.chain == b_link.chain && a_link.index.abs_diff(b_link.index) == 1 {
                return Some(1.0);
            }
        }
    }

    let abs = delta.map(i32::abs);
    let reverse = delta.map(|v| -v);
    let switches = |kind| matches!(kind, KineticKind::Gearbox | KineticKind::Gearshift);
    if abs.iter().sum::<i32>() == 1 && (switches(a.kind) || switches(b.kind)) {
        return Some(port_factor(a, delta)? / port_factor(b, reverse)?);
    }

    let ia = a.axis as usize;
    let ib = b.axis as usize;
    if ia == ib {
        if axial_port(a, delta) && axial_port(b, reverse) {
            return Some(1.0);
        }
        if a.size != 0 && b.size != 0 && delta[ia] == 0 {
            let plane = [abs[(ia + 1) % 3], abs[(ia + 2) % 3]];
            if a.size == 1 && b.size == 1 && plane[0] + plane[1] == 1 {
                return Some(-1.0);
            }
            if a.size != b.size && plane == [1, 1] {
                return Some(-f64::from(a.size) / f64::from(b.size));
            }
        }
    } else if a.size == 2 && b.size == 2 && abs[ia] == 1 && abs[ib] == 1 && abs[3 - ia - ib] == 0 {
        return Some(f64::from(delta[ia] * delta[ib]));
    }
    None
}

fn connections(blocks: &[KineticBlock]) -> (Vec<Vec<Edge>>, usize) {
    let grid: HashMap<_, _> = blocks
        .iter()
        .enumerate()
        .map(|(index, block)| (block.position, index))
        .collect();
    let mut edges: Vec<Vec<Edge>> = blocks.iter().map(|_| Vec::new()).collect();
    let mut count = 0;
    for (index, block) in blocks.iter().enumerate() {
        let [x, y, z] = block.position;
        // Match the JavaScript neighbor order and orient each pair by its actual block ID.
        for dx in -1..=1 {
            for dy in -1..=1 {
                for dz in -1..=1 {
                    let (Some(nx), Some(ny), Some(nz)) =
                        (x.checked_add(dx), y.checked_add(dy), z.checked_add(dz))
                    else {
                        continue;
                    };
                    let Some(&neighbor) = grid.get(&[nx, ny, nz]) else {
                        continue;
                    };
                    if block.id < blocks[neighbor].id {
                        if let Some(ratio) = transmission(block, &blocks[neighbor], [dx, dy, dz]) {
                            edges[index].push(Edge {
                                index: neighbor,
                                ratio,
                            });
                            edges[neighbor].push(Edge {
                                index,
                                ratio: 1.0 / ratio,
                            });
                            count += 1;
                        }
                    }
                }
            }
        }
    }
    (edges, count)
}

fn direction(value: f64) -> i8 {
    (value > 0.0) as i8 - (value < 0.0) as i8
}

pub fn solve_kinetics(blocks: &[KineticBlock], stress_disabled: bool) -> Solution {
    let (edges, connections) = connections(blocks);
    let mut solution = Solution {
        blocks: vec![BlockResult::default(); blocks.len()],
        edges,
        networks: Vec::new(),
        connections,
        powered: 0,
        conflicts: 0,
    };
    let mut visited = vec![false; blocks.len()];
    let mut weights = vec![0.0_f64; blocks.len()];
    for start in 0..blocks.len() {
        if visited[start] {
            continue;
        }
        weights[start] = 1.0;
        let mut queue = vec![start];
        let mut cursor = 0;
        let mut members = Vec::new();
        let mut inconsistent = false;
        while cursor < queue.len() {
            let index = queue[cursor];
            cursor += 1;
            if visited[index] {
                continue;
            }
            visited[index] = true;
            members.push(index);
            for edge in &solution.edges[index] {
                let value = weights[index] * edge.ratio;
                let magnitude = value.abs();
                if !value.is_finite() || !(1e-12..=1e12).contains(&magnitude) {
                    inconsistent = true;
                    continue;
                }
                // Zero denotes an unvisited weight because the valid magnitude has a lower bound.
                if weights[edge.index] != 0.0 {
                    if (weights[edge.index] - value).abs() > 1e-7 * magnitude.max(1.0) {
                        inconsistent = true;
                    }
                } else {
                    weights[edge.index] = value;
                    queue.push(edge.index);
                }
            }
        }

        let mut sources = Vec::new();
        let mut requested_base = 0.0_f64;
        for &index in &members {
            if let Some(rpm) = blocks[index].drive.filter(|&rpm| rpm != 0.0) {
                sources.push(index);
                let drive = rpm / weights[index];
                if drive.abs() > requested_base.abs() {
                    requested_base = drive;
                }
            }
        }
        let mut maximum_rpm = 0.0_f64;
        let mut limiting_block = start;
        let mut impact = 0.0;
        let mut capacity = 0.0;
        let mut heaviest_block = None;
        let mut heaviest_impact = 0.0;
        for &index in &members {
            let block = &blocks[index];
            let result = &mut solution.blocks[index];
            result.calculated_rpm = requested_base * weights[index];
            let speed = result.calculated_rpm.abs();
            if speed > maximum_rpm {
                maximum_rpm = speed;
                limiting_block = index;
            }
            result.impact = speed * block.impact_rate;
            result.capacity = block
                .drive
                .map_or(0.0, |rpm| rpm.abs() * block.capacity_rate);
            impact += result.impact;
            capacity += result.capacity;
            if result.impact > heaviest_impact {
                heaviest_impact = result.impact;
                heaviest_block = Some(index);
            }
        }
        let reserve = capacity - impact;
        let status = if sources.is_empty() {
            Status::Idle
        } else if inconsistent {
            Status::InconsistentRatios
        } else if sources.iter().any(|&index| {
            direction(blocks[index].drive.unwrap() / weights[index]) != direction(requested_base)
        }) {
            Status::OpposingDrives
        } else if maximum_rpm > 256.000001 {
            Status::Overspeed
        } else if reserve < -1e-6 && !stress_disabled {
            Status::Overloaded
        } else {
            Status::Powered
        };
        match status {
            Status::Powered => {
                solution.powered += members.len();
                for &index in &members {
                    solution.blocks[index].rpm = solution.blocks[index].calculated_rpm;
                }
            }
            Status::Idle => (),
            _ => solution.conflicts += 1,
        }
        if status == Status::Overspeed && sources.len() == 1 {
            let index = sources[0];
            if !blocks[index].generator {
                let rpm = blocks[index].drive.unwrap();
                let safe = (rpm.abs() * 256.0 / maximum_rpm).floor();
                if safe > 0.0 {
                    solution.blocks[index].safe_rpm = Some(rpm.signum() * safe);
                }
            }
        }
        for index in queue {
            weights[index] = 0.0;
        }
        solution.networks.push(Network {
            members,
            sources,
            status,
            maximum_rpm,
            limiting_block,
            impact,
            capacity,
            reserve,
            heaviest_block,
        });
    }
    solution
}

const INPUT_FIELDS: usize = 16;
const FLOAT_BYTES: usize = std::mem::size_of::<f64>();

fn decode_block(row: &[f64]) -> Option<KineticBlock> {
    let &[
        id,
        x,
        y,
        z,
        axis,
        kind,
        size,
        ports,
        positive,
        negative,
        chain,
        index,
        rpm,
        generator,
        impact_rate,
        capacity_rate,
    ] = row
    else {
        return None;
    };
    let axis = match axis {
        0.0 => Axis::X,
        1.0 => Axis::Y,
        2.0 => Axis::Z,
        _ => return None,
    };
    let kind = match kind {
        0.0 => KineticKind::Ordinary,
        1.0 => KineticKind::Belt,
        2.0 => KineticKind::Gearbox,
        3.0 => KineticKind::Gearshift,
        _ => return None,
    };
    let port_factors = std::array::from_fn(|i| {
        let bit = 1 << i;
        if positive as u8 & bit != 0 {
            Some(1.0)
        } else if negative as u8 & bit != 0 {
            Some(-1.0)
        } else {
            None
        }
    });
    Some(KineticBlock {
        id: id as u64,
        position: [x as i32, y as i32, z as i32],
        axis,
        kind,
        size: size as u8,
        ports: ports as u8,
        port_factors,
        belt: (chain != 0.0).then_some(BeltLink {
            chain: chain as u32,
            index: index as i64,
        }),
        drive: (rpm != 0.0).then_some(rpm),
        generator: generator != 0.0,
        impact_rate,
        capacity_rate,
    })
}

fn encode_solution(solution: Solution) -> Vec<f64> {
    let mut output = vec![
        solution.connections as f64,
        solution.powered as f64,
        solution.conflicts as f64,
        solution.networks.len() as f64,
    ];
    for (block, edges) in solution.blocks.iter().zip(solution.edges) {
        output.extend([
            block.calculated_rpm,
            block.rpm,
            block.safe_rpm.unwrap_or(0.0),
            block.impact,
            block.capacity,
            edges.len() as f64,
        ]);
        for edge in edges {
            output.extend([edge.index as f64, edge.ratio]);
        }
    }
    for network in solution.networks {
        let status = match network.status {
            Status::Idle => 0.0,
            Status::InconsistentRatios => 1.0,
            Status::OpposingDrives => 2.0,
            Status::Overspeed => 3.0,
            Status::Powered => 4.0,
            Status::Overloaded => 5.0,
        };
        output.extend([
            status,
            network.maximum_rpm,
            network.limiting_block as f64,
            network.impact,
            network.capacity,
            network.reserve,
            network.heaviest_block.map_or(-1.0, |index| index as f64),
            network.members.len() as f64,
            network.sources.len() as f64,
        ]);
        output.extend(network.members.into_iter().map(|index| index as f64));
        output.extend(network.sources.into_iter().map(|index| index as f64));
    }
    output
}

/// The input starts with a disabled-stress flag and uses 16 f64 values per
/// block, in the order read by decode_block. Belt IDs are one-based, with
/// zero for no chain. Directions use DIRECTIONS for the factor masks.
///
/// The output uses f64 values in encode_solution order. Member and edge
/// references are zero-based input indices. The returned u64 packs the
/// output length in bytes above the pointer. The caller frees it with core_dealloc.
///
/// # Safety
/// The input must be a live, aligned core_alloc buffer of input_bytes bytes.
#[cfg(target_arch = "wasm32")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kinetics_solve(input: *const f64, input_bytes: u32) -> u64 {
    if input.is_null() || input_bytes as usize % FLOAT_BYTES != 0 {
        return 0;
    }
    let input = unsafe { std::slice::from_raw_parts(input, input_bytes as usize / FLOAT_BYTES) };
    let Some((&stress_disabled, rows)) = input.split_first() else {
        return 0;
    };
    if rows.len() % INPUT_FIELDS != 0 {
        return 0;
    }
    let Some(blocks) = rows
        .chunks_exact(INPUT_FIELDS)
        .map(decode_block)
        .collect::<Option<Vec<_>>>()
    else {
        return 0;
    };
    let output = encode_solution(solve_kinetics(&blocks, stress_disabled != 0.0));
    let Ok(byte_len) = u32::try_from(output.len() * FLOAT_BYTES) else {
        return 0;
    };
    let pointer = crate::core_alloc(byte_len);
    if pointer.is_null() {
        return 0;
    }
    unsafe { std::ptr::copy_nonoverlapping(output.as_ptr(), pointer.cast(), output.len()) };
    (u64::from(byte_len) << 32) | u64::from(pointer as u32)
}
