use std::collections::HashSet;

/// Input contains rows of [recipe index, input count, held count, input IDs...,
/// held IDs...]. A zero held count denotes pressing and uses held ID zero.
/// The caller owns an aligned allocation of input_len + output_len f64 values.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn processing_recipe_index(
    ptr: *mut f64,
    input_len: u32,
    output_len: u32,
) -> u32 {
    let Some((mut input, output)) =
        (unsafe { crate::simulation_buffer(ptr, input_len, output_len) })
    else {
        return 0;
    };
    if output.is_empty() {
        return 0;
    }
    let mut seen = HashSet::new();
    let mut cursor = 1;
    while let Some((&[recipe, inputs, held], items)) = input.split_first_chunk::<3>() {
        let Some((ingredients, rest)) = items.split_at_checked(inputs as usize) else {
            return 0;
        };
        let Some((tools, rest)) = rest.split_at_checked(held as usize) else {
            return 0;
        };
        input = rest;
        let tools = if tools.is_empty() { &[0.0] } else { tools };
        for &ingredient in ingredients {
            for &tool in tools {
                if seen.insert((ingredient as u32, tool as u32)) {
                    let Some(entry) = output.get_mut(cursor..cursor + 3) else {
                        return 0;
                    };
                    entry.copy_from_slice(&[ingredient, tool, recipe]);
                    cursor += 3;
                }
            }
        }
    }
    if !input.is_empty() {
        return 0;
    }
    output[0] = ((cursor - 1) / 3) as f64;
    1
}
