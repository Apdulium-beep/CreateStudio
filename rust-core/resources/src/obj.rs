use std::borrow::Cow;
use std::collections::HashMap;
use std::str;

pub const MAX_INPUT: usize = 8 * 1024 * 1024;
const MAX_OUTPUT: usize = 4 * 1024 * 1024; // f64 values
const NO_TEXTURE: u32 = u32::MAX;

#[derive(Default)]
struct Batch {
    texture: u32,
    positions: Vec<f64>,
    uvs: Vec<f64>,
    normals: Vec<f64>,
}

pub fn parse(input: &[u8], materials: &[u8], fallback: u32, flip_v: bool) -> Option<Vec<f64>> {
    let text = str::from_utf8(input).ok()?;
    let materials = read_materials(materials)?;
    let mut positions = Vec::new();
    let mut uvs = Vec::new();
    let mut normals: Vec<[f64; 3]> = Vec::new();
    let mut batches: Vec<Batch> = Vec::new();
    let mut batch_indices = HashMap::new();
    let mut material = Cow::Borrowed("");
    let mut size = 0;

    for line in text.split('\n') {
        let mut fields = line.split(js_whitespace).filter(|field| !field.is_empty());
        match fields.next() {
            Some("v") => positions.push(coordinates(&mut fields)?),
            Some("vt") => uvs.push(coordinates(&mut fields)?),
            Some("vn") => normals.push(coordinates(&mut fields)?),
            Some("usemtl") => {
                let first = fields.next().unwrap_or("");
                material = Cow::Borrowed(first);
                for field in fields {
                    material.to_mut().push(' ');
                    material.to_mut().push_str(field);
                }
            }
            Some("f") => {
                let texture = if let Some(texture) = materials.get(material.as_ref()) {
                    *texture
                } else if fallback != NO_TEXTURE && !object_property(&material) {
                    fallback
                } else {
                    return None;
                };
                let batch_index = *batch_indices.entry(texture).or_insert_with(|| {
                    batches.push(Batch {
                        texture,
                        ..Batch::default()
                    });
                    size += 2;
                    batches.len() - 1
                });
                let batch = &mut batches[batch_index];
                let (Some(first), Some(mut previous)) = (fields.next(), fields.next()) else {
                    continue;
                };
                for current in fields {
                    size += 24;
                    if size > MAX_OUTPUT {
                        return None;
                    }
                    for vertex in [first, previous, current] {
                        let mut indices = vertex.split('/');
                        let [x, y, z] = lookup(indices.next()?, &positions)??;
                        let [u, v] = optional_lookup(indices.next(), &uvs)?;
                        let normal = optional_lookup(indices.next(), &normals)?;
                        batch.positions.extend_from_slice(&[x - 0.5, *y, z - 0.5]);
                        batch
                            .uvs
                            .extend_from_slice(&[*u, if flip_v { 1.0 - v } else { *v }]);
                        batch.normals.extend_from_slice(normal);
                    }
                    previous = current;
                }
            }
            _ => {}
        }
    }

    let mut output = Vec::with_capacity(size);
    for batch in batches {
        output.push(batch.texture as f64);
        output.push((batch.positions.len() / 3) as f64);
        output.extend(batch.positions);
        output.extend(batch.uvs);
        output.extend(batch.normals);
    }
    Some(output)
}

fn coordinates<const N: usize>(fields: &mut dyn Iterator<Item = &str>) -> Option<[f64; N]> {
    let mut coordinates = [0.0; N];
    for coordinate in &mut coordinates {
        let value: f64 = fields.next()?.parse().ok()?;
        if !value.is_finite() {
            return None;
        }
        *coordinate = value;
    }
    Some(coordinates)
}

fn lookup<'a, const N: usize>(value: &str, values: &'a [[f64; N]]) -> Option<Option<&'a [f64; N]>> {
    let index = if value.is_empty() {
        0.0
    } else {
        value.parse::<f64>().ok()?
    };
    let offset = if index < 0.0 {
        values.len() as f64 + index
    } else {
        index - 1.0
    };
    Some(if offset >= 0.0 && offset.fract() == 0.0 {
        values.get(offset as usize)
    } else {
        None
    })
}

fn optional_lookup<'a, const N: usize>(
    value: Option<&str>,
    values: &'a [[f64; N]],
) -> Option<&'a [f64; N]> {
    match value {
        Some(index) if !index.is_empty() => Some(lookup(index, values)?.unwrap_or(&[0.0; N])),
        _ => Some(&[0.0; N]),
    }
}

fn read_materials(mut input: &[u8]) -> Option<HashMap<&str, u32>> {
    let read = |input: &mut &[u8]| {
        let (prefix, rest) = input.split_at_checked(4)?;
        *input = rest;
        Some(u32::from_le_bytes(prefix.try_into().ok()?))
    };
    let count = read(&mut input)? as usize;
    if count > input.len() / 8 {
        return None;
    }
    let mut materials = HashMap::with_capacity(count);
    for _ in 0..count {
        let length = read(&mut input)? as usize;
        let texture_id = read(&mut input)?;
        let (name, rest) = input.split_at_checked(length)?;
        input = rest;
        materials.insert(str::from_utf8(name).ok()?, texture_id);
    }
    Some(materials)
}

fn js_whitespace(c: char) -> bool {
    matches!(
        c, '\u{0009}'..='\u{000d}' | ' ' | '\u{00a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
            | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}'
    )
}

// Unknown names can find a property on the JS material object's prototype.
fn object_property(name: &str) -> bool {
    matches!(
        name,
        "__proto__"
            | "constructor"
            | "toString"
            | "toLocaleString"
            | "valueOf"
            | "hasOwnProperty"
            | "isPrototypeOf"
            | "propertyIsEnumerable"
            | "__defineGetter__"
            | "__defineSetter__"
            | "__lookupGetter__"
            | "__lookupSetter__"
    )
}
