const PACKET_GAP: f64 = 0.45;
const POSITION_EPSILON: f64 = 1e-9;
const END_TOLERANCE: f64 = 0.001;
const MAX_PACKETS: usize = 256;
const MAX_GATES: usize = 64;
const HELD_PACKET: u32 = 1;
const EMPTY_PACKET: u32 = 2;

fn packet_order(order: &mut [u32], positions: &[f64], sign: i32) {
    for (index, slot) in order.iter_mut().enumerate() {
        *slot = index as u32;
    }
    // Equal positions retain their incoming packet order.
    order.sort_by(|&a, &b| {
        let order = positions[a as usize].partial_cmp(&positions[b as usize]).unwrap();
        if sign > 0 { order.reverse() } else { order }
    });
}

fn desired_position(old: f64, step: f64, limit: f64, direction: f64) -> f64 {
    let desired = old + step;
    if direction > 0.0 {
        limit.min(desired)
    } else {
        limit.max(desired)
    }
}

fn follow_position(old: f64, next: f64, direction: f64, ahead: f64) -> f64 {
    old + direction
        * ((next - old) * direction)
            .min((ahead - old) * direction - PACKET_GAP)
            .max(0.0)
}

fn move_positions(positions: &mut [f64], step: f64, limit: f64, sign: i32) {
    let mut order = [0; MAX_PACKETS];
    let order = &mut order[..positions.len()];
    packet_order(order, positions, sign);
    let mut ahead = None;
    let direction = f64::from(sign);
    for &index in order.iter() {
        let index = index as usize;
        let old = positions[index];
        let desired = desired_position(old, step, limit, direction);
        let next = match ahead {
            None => desired,
            Some(leader) => follow_position(old, desired, direction, leader),
        };
        positions[index] = next;
        ahead = Some(next);
    }
}

#[repr(C)]
pub struct BeltQueue {
    positions: [f64; MAX_PACKETS],
    order: [u32; MAX_PACKETS],
    packets: [u32; MAX_PACKETS],
    gates: [u32; MAX_GATES],
}

fn reaches_gate(gates: &[u32], old: f64, next: f64, sign: i32) -> bool {
    let (low, high) = if sign > 0 { (old, next) } else { (next, old) };
    let first = gates.partition_point(|&gate| f64::from(gate) - low < -POSITION_EPSILON);
    gates
        .get(first)
        .is_some_and(|&gate| f64::from(gate) - high <= POSITION_EPSILON)
}

/// Moves a queue from its current front up to the next packet that may interact
/// with a device. The caller handles that packet using its proposed position,
/// then resumes with the updated leader and flags for any consumed packets.
///
/// # Safety
/// Queue must be a live core_alloc buffer holding a BeltQueue, with sorted
/// gate indices and the order produced by the first call on every continuation.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn transport_move_gated(
    queue: *mut BeltQueue,
    count: u32,
    gate_count: u32,
    cursor: u32,
    step: f64,
    limit: f64,
    sign: i32,
    saw: u32,
    mut ahead: f64,
) -> i32 {
    if queue.is_null()
        || count as usize > MAX_PACKETS
        || gate_count as usize > MAX_GATES
        || cursor > count
        || !step.is_finite()
        || !limit.is_finite()
        || !matches!(sign, -1 | 1)
    {
        return -1;
    }
    let queue = unsafe { &mut *queue };
    let positions = &mut queue.positions[..count as usize];
    let order = &mut queue.order[..count as usize];
    let gates = &queue.gates[..gate_count as usize];
    if cursor == 0 {
        if !positions.iter().all(|position| position.is_finite()) {
            return -1;
        }
        packet_order(order, positions, sign);
    }

    let direction = f64::from(sign);
    for (offset, &index) in order[cursor as usize..].iter().enumerate() {
        let index = index as usize;
        let packet = queue.packets[index];
        if packet == EMPTY_PACKET {
            continue;
        }
        let old = positions[index];
        let desired = desired_position(old, step, limit, direction);
        let next = if ahead.is_nan() {
            desired
        } else {
            follow_position(old, desired, direction, ahead)
        };
        positions[index] = next;
        if packet == HELD_PACKET
            || (saw != 0 && (next - limit).abs() < END_TOLERANCE)
            || reaches_gate(gates, old, next, sign)
        {
            return cursor as i32 + offset as i32;
        }
        ahead = next;
    }
    count as i32
}

/// Updates the positions on a single belt that has no devices interrupting its queue.
///
/// # Safety
/// Positions must be a live core_alloc buffer of count aligned f64 values.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn transport_move_batch(
    positions: *mut f64,
    count: u32,
    step: f64,
    limit: f64,
    sign: i32,
) -> u32 {
    if positions.is_null()
        || count as usize > MAX_PACKETS
        || !step.is_finite()
        || !limit.is_finite()
        || !matches!(sign, -1 | 1)
    {
        return 0;
    }
    let positions = unsafe { std::slice::from_raw_parts_mut(positions, count as usize) };
    if !positions.iter().all(|position| position.is_finite()) {
        return 0;
    }
    move_positions(positions, step, limit, sign);
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_behind_a_stopped_leader_in_both_directions() {
        let mut forward = [0.0, 0.75, 0.45];
        move_positions(&mut forward, 1.0, 0.9, 1);
        assert_eq!(forward, [0.0, 0.9, 0.45]);
        let mut reverse = [0.45, 0.0, 0.65];
        move_positions(&mut reverse, -1.0, -0.45, -1);
        assert_eq!(reverse, [0.0, -0.45, 0.45]);
    }
}
