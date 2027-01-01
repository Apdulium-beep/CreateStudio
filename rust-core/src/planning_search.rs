use super::Input;

struct Slot {
    selected: usize,
    stock: Vec<f64>,
}

struct Candidate {
    conditional: bool,
    chosen: bool,
    reachable: bool,
    entity: bool,
    entity_available: bool,
    slots: Vec<Slot>,
}

struct Stage {
    allow_source: bool,
    amount: f64,
    stock: f64,
    candidates: Vec<Candidate>,
}

enum Variant {
    Source,
    Recipe(usize),
    Ingredient(usize, usize, usize),
    Preferred(usize, Vec<(usize, usize)>),
}

pub(super) fn variants(input: &mut Input) -> Option<Vec<f64>> {
    let stages = input.list(|input| {
        Some(Stage {
            allow_source: input.flag()?,
            amount: input.number()?,
            stock: input.number()?,
            candidates: input.list(|input| {
                Some(Candidate {
                    conditional: input.flag()?,
                    chosen: input.flag()?,
                    reachable: input.flag()?,
                    entity: input.flag()?,
                    entity_available: input.flag()?,
                    slots: input.list(|input| {
                        Some(Slot {
                            selected: input.index()?,
                            stock: input.list(Input::number)?,
                        })
                    })?,
                })
            })?,
        })
    })?;
    let mut ranked = Vec::new();
    for (stage_index, stage) in stages.into_iter().enumerate() {
        if stage.allow_source && stage.stock > 0.0 {
            ranked.push((
                if stage.stock >= stage.amount { 0 } else { 4 },
                stage_index,
                Variant::Source,
            ));
        }
        for (index, candidate) in stage.candidates.into_iter().enumerate() {
            if candidate.conditional {
                continue;
            }
            if !candidate.chosen {
                let available = candidate
                    .slots
                    .iter()
                    .filter(|slot| slot.stock.iter().any(|&stock| stock > 0.0))
                    .count();
                let weight = if candidate.entity {
                    if candidate.entity_available { 1 } else { 7 }
                } else if available == candidate.slots.len() {
                    1
                } else if available > 0 {
                    2
                } else if candidate.reachable {
                    3
                } else {
                    6
                };
                ranked.push((weight, stage_index, Variant::Recipe(index)));
            }
            let mut preferred = Vec::new();
            for (slot_index, slot) in candidate.slots.into_iter().enumerate() {
                let chosen_stock = *slot.stock.get(slot.selected)?;
                let mut alternatives: Vec<_> = slot
                    .stock
                    .iter()
                    .enumerate()
                    .filter(|&(i, &stock)| i != slot.selected && stock > 0.0)
                    .collect();
                alternatives.sort_by(|(_, a), (_, b)| b.total_cmp(a));
                for &(ingredient, _) in alternatives.iter().take(8) {
                    ranked.push((
                        1,
                        stage_index,
                        Variant::Ingredient(index, slot_index, ingredient),
                    ));
                }
                if chosen_stock <= 0.0 {
                    if let Some(&(ingredient, _)) = alternatives.first() {
                        preferred.push((slot_index, ingredient));
                    }
                }
            }
            if !preferred.is_empty() {
                ranked.push((0, stage_index, Variant::Preferred(index, preferred)));
            }
        }
    }
    ranked.sort_by_key(|(weight, _, _)| *weight);
    let mut result = vec![0.0];
    for (weight, stage, variant) in ranked {
        result.extend([weight as f64, stage as f64]);
        match variant {
            Variant::Source => result.push(0.0),
            Variant::Recipe(recipe) => result.extend([1.0, recipe as f64]),
            Variant::Ingredient(recipe, slot, ingredient) => {
                result.extend([2.0, recipe as f64, slot as f64, ingredient as f64]);
            }
            Variant::Preferred(recipe, ingredients) => {
                result.extend([3.0, recipe as f64, ingredients.len() as f64]);
                for (slot, ingredient) in ingredients {
                    result.extend([slot as f64, ingredient as f64]);
                }
            }
        }
    }
    Some(result)
}
