const PACKET_GAP: f64 = 0.45;
const MAX_PACKETS: usize = 256;

fn move_positions(positions: &mut [f64], step: f64, limit: f64, sign: i32) {
    let mut order = [0; MAX_PACKETS];
    let order = &mut order[..positions.len()];
    for (index, slot) in order.iter_mut().enumerate() {
        *slot = index;
    }
    // Equal positions retain their incoming packet order.
    order.sort_by(|&a, &b| {
        let order = positions[a].partial_cmp(&positions[b]).unwrap();
        if sign > 0 { order.reverse() } else { order }
    });

    let mut ahead = None;
    let direction = f64::from(sign);
    for &index in order.iter() {
        let old = positions[index];
        let desired = old + step;
        let next = if sign > 0 {
            limit.min(desired)
        } else {
            limit.max(desired)
        };
        let next = match ahead {
            None => next,
            Some(leader) => {
                old + direction
                    * ((next - old) * direction)
                        .min((leader - old) * direction - PACKET_GAP)
                        .max(0.0)
            }
        };
        positions[index] = next;
        ahead = Some(next);
    }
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
