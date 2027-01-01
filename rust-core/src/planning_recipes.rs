use super::Input;

struct Recipe {
    inputs: Vec<Vec<usize>>,
    products: Vec<(usize, f64)>,
}

pub(super) fn reachable(input: &mut Input) -> Option<Vec<f64>> {
    let count = input.index()?;
    let bases = input.indices()?;
    let recipes = input.list(|input| {
        Some(Recipe {
            inputs: input.list(Input::indices)?,
            products: input.list(|input| Some((input.index()?, input.number()?)))?,
        })
    })?;
    let mut costs = vec![f64::INFINITY; count];
    let mut order = Vec::new();
    for item in bases {
        let cost = costs.get_mut(item)?;
        if cost.is_infinite() {
            *cost = 0.0;
            order.push(item);
        }
    }
    for _ in 0..14 {
        let mut improved = false;
        for recipe in &recipes {
            let mut price = 0.0;
            for input in &recipe.inputs {
                let mut best = f64::INFINITY;
                for &item in input {
                    best = best.min(*costs.get(item)?);
                }
                price += best;
                if !price.is_finite() {
                    break;
                }
            }
            if !price.is_finite() {
                continue;
            }
            for &(item, increment) in &recipe.products {
                let value = price + increment;
                let cost = costs.get_mut(item)?;
                if value < *cost {
                    if cost.is_infinite() {
                        order.push(item);
                    }
                    *cost = value;
                    improved = true;
                }
            }
        }
        if !improved {
            break;
        }
    }
    let mut result = vec![0.0];
    for item in order {
        result.extend([item as f64, costs[item]]);
    }
    Some(result)
}

struct Variant {
    avoid: bool,
    cost: f64,
    fallback: f64,
    preferred: bool,
}

struct Slot {
    seed: Option<usize>,
    penalty: f64,
    variants: Vec<Variant>,
}

pub(super) fn rank(input: &mut Input) -> Option<Vec<f64>> {
    let candidates = input.list(|input| {
        let eligible = input.flag()?;
        let reachable = input.flag()?;
        let base_cost = input.number()?;
        let slots = input.list(|input| {
            let seed = input.index()?.checked_sub(1);
            let penalty = input.number()?;
            let variants = input.list(|input| {
                Some(Variant {
                    avoid: input.flag()?,
                    cost: input.number()?,
                    fallback: input.number()?,
                    preferred: input.flag()?,
                })
            })?;
            Some(Slot {
                seed,
                penalty,
                variants,
            })
        })?;
        Some((eligible, reachable, base_cost, slots))
    })?;
    let mut result = vec![0.0];
    for (index, (eligible, mut reachable, mut cost, slots)) in candidates.into_iter().enumerate() {
        if !eligible {
            continue;
        }
        let mut rows = Vec::new();
        let mut complete = true;
        for slot in slots {
            let mut variants: Vec<_> = slot
                .variants
                .iter()
                .enumerate()
                .filter_map(|(index, variant)| (!variant.avoid).then_some(index))
                .collect();
            let mut seed = false;
            if variants.is_empty() {
                let Some(index) = slot.seed else {
                    complete = false;
                    break;
                };
                variants.push(index);
                seed = true;
                cost += 15.0;
                reachable = false;
            }
            let best = variants
                .iter()
                .find(|&&i| slot.variants[i].preferred)
                .copied()
                .unwrap_or_else(|| {
                    variants
                        .iter()
                        .copied()
                        .reduce(|a, b| {
                            if slot.variants[b].cost < slot.variants[a].cost {
                                b
                            } else {
                                a
                            }
                        })
                        .unwrap_or(variants[0])
                });
            let chosen = slot.variants.get(best)?;
            if chosen.cost.is_infinite() {
                reachable = false;
                cost += chosen.fallback;
            } else {
                cost += chosen.cost;
            }
            cost += slot.penalty;
            rows.extend([best as f64, u8::from(seed) as f64, variants.len() as f64]);
            rows.extend(variants.into_iter().map(|index| index as f64));
        }
        if complete {
            result.extend([
                index as f64,
                u8::from(reachable) as f64,
                cost + if reachable { 0.0 } else { 100.0 },
            ]);
            result.extend(rows);
        }
    }
    Some(result)
}
