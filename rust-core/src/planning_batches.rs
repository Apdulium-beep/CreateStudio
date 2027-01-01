use super::{Input, fixed_8};

struct Previous {
    first: f64,
    end: f64,
    rounds: f64,
}

pub(super) fn schedule(input: &mut Input) -> Option<Vec<f64>> {
    let count = input.index()?;
    let mut result = vec![0.0];
    let mut previous: Vec<Previous> = Vec::new();
    for _ in 0..count {
        let seconds = input.number()?;
        let span = input.number()?;
        let rounds = input.number()?;
        let fraction = (input.number()? / input.number()?).min(1.0);
        let pass = input.flag()?;
        let links = input.list(|input| Some((input.index()?, input.flag()?)))?;
        let mut start = 0.0_f64;
        let mut last_input = 0.0_f64;
        for (supplier, tool) in links {
            let prev = previous.get(supplier)?;
            let fraction = if tool { 1.0 } else { fraction };
            let wave = ((fraction * prev.rounds - 1e-8).ceil() - 1.0).max(0.0);
            let ready = prev.first + (prev.end - prev.first) * wave / (prev.rounds - 1.0).max(1.0);
            start = start.max(ready);
            last_input = last_input.max(prev.end);
        }
        let first = if pass { start } else { start + seconds };
        let end = if pass {
            last_input
        } else {
            (start + span).max(last_input + seconds)
        };
        previous.push(Previous { first, end, rounds });
        result.extend([start, first, end]);
    }
    Some(result)
}

pub(super) fn demand(input: &mut Input) -> Option<Vec<f64>> {
    let count = input.index()?;
    let mut result = vec![0.0, 0.0];
    let mut material = 0.0;
    let mut lack = 0.0;
    for _ in 0..count {
        let fluid = input.flag()?;
        let has_stock = input.flag()?;
        let stock = input.number()?;
        let parts = input.list(Input::number)?;
        let amount = parts.into_iter().fold(0.0, |sum, part| sum + part);
        let missing = if has_stock {
            fixed_8((amount - stock).max(0.0))
        } else {
            0.0
        };
        material += amount / if fluid { 1000.0 } else { 1.0 };
        if missing > 0.0 {
            lack += missing / amount.max(1.0);
        }
        result.extend([amount, missing]);
    }
    result[0] = material;
    result[1] = lack;
    Some(result)
}

struct Port {
    amount: f64,
    tool: bool,
}

struct Edge {
    out: usize,
    input: usize,
    auxiliary: bool,
    matches: bool,
}

struct Node {
    inputs: Vec<usize>,
    outputs: Vec<usize>,
    runs: f64,
    split: bool,
    mix: Option<(f64, f64)>,
}

fn amount(value: f64) -> Option<f64> {
    if !value.is_finite() || value <= 0.0 || value > 1e12 {
        return None;
    }
    let rounded = fixed_8(value);
    (rounded != 0.0).then_some(rounded)
}

pub(super) fn resize(input: &mut Input) -> Option<Vec<f64>> {
    let goal_port = input.index()?;
    let target_value = input.number()?;
    let mut ports = input.list(|input| {
        Some(Port {
            amount: input.number()?,
            tool: input.flag()?,
        })
    })?;
    let edges = input.list(|input| {
        Some(Edge {
            out: input.index()?,
            input: input.index()?,
            auxiliary: input.flag()?,
            matches: input.flag()?,
        })
    })?;
    let nodes = input.list(|input| {
        let inputs = input.indices()?;
        let outputs = input.indices()?;
        let runs = input.number()?;
        let split = input.flag()?;
        let mix = if input.flag()? {
            Some((input.number()?, input.number()?))
        } else {
            None
        };
        Some(Node {
            inputs,
            outputs,
            runs,
            split,
            mix,
        })
    })?;
    let mut parents = vec![Vec::new(); ports.len()];
    let mut children = vec![Vec::new(); ports.len()];
    for (index, edge) in edges.iter().enumerate() {
        parents.get_mut(edge.input)?.push(index);
        children.get_mut(edge.out)?.push(index);
    }
    if parents.get(goal_port)?.is_empty() {
        return None;
    }
    let mut shares = vec![1.0; edges.len()];
    for node in &nodes {
        for &port in &node.inputs {
            let rows = parents.get(port)?;
            if rows.len() < 2 {
                continue;
            }
            let sum = rows
                .iter()
                .fold(0.0, |sum, &row| sum + ports[edges[row].out].amount);
            for &row in rows {
                let out = edges[row].out;
                if children[out]
                    .iter()
                    .filter(|&&id| !edges[id].auxiliary)
                    .count()
                    != 1
                {
                    return None;
                }
                shares[row] = ports[out].amount / sum;
            }
        }
    }
    let target = amount(target_value)?;
    ports.get_mut(goal_port)?.amount = target;
    let mut touched = vec![false; ports.len()];
    touched[goal_port] = true;
    let mut result = vec![target];
    for (index, node) in nodes.iter().enumerate().skip(1) {
        let mut requests = Vec::new();
        let mut changing = false;
        for &port in &node.outputs {
            let mut wanted = 0.0;
            for &edge_index in children.get(port)? {
                let edge = &edges[edge_index];
                changing |= touched[edge.input];
                if !edge.auxiliary {
                    if !edge.matches {
                        return None;
                    }
                    wanted += ports[edge.input].amount * shares[edge_index];
                }
            }
            if !wanted.is_finite() {
                return None;
            }
            requests.push((port, wanted));
        }
        if !changing {
            continue;
        }
        let mut next_runs = 0.0;
        let factor = if node.split {
            let before = requests
                .iter()
                .fold(0.0, |sum, &(port, _)| sum + ports[port].amount);
            for &(port, wanted) in &requests {
                if wanted != 0.0 {
                    ports[port].amount = amount(wanted)?;
                }
            }
            requests
                .iter()
                .fold(0.0, |sum, &(port, _)| sum + ports[port].amount)
                / before
        } else {
            let mut factor = requests
                .iter()
                .fold(f64::NEG_INFINITY, |factor, &(port, wanted)| {
                    factor.max(wanted / ports[port].amount)
                });
            if node.runs != 0.0 {
                let exact = factor * node.runs;
                next_runs = (exact - (f64::EPSILON * exact * 4.0).max(1e-8))
                    .ceil()
                    .max(1.0);
                if !exact.is_finite() || next_runs > 1e15 {
                    return None;
                }
                factor = next_runs / node.runs;
            }
            for &(port, _) in &requests {
                ports[port].amount = amount(ports[port].amount * factor)?;
            }
            factor
        };
        result.extend([index as f64, next_runs]);
        for (port, wanted) in requests {
            result.extend([ports[port].amount, wanted]);
        }
        let counts = if let Some((a, b)) = node.mix {
            let total = ports[*node.outputs.first()?].amount;
            if total < 1.0 || total.fract() != 0.0 {
                return None;
            }
            let share = total * a / (a + b);
            let first = if total == 1.0 {
                1.0
            } else {
                (share.floor() + f64::from(u8::from(share.fract() >= 0.5)))
                    .max(1.0)
                    .min(total - 1.0)
            };
            Some([first, (total - first).max(1.0)])
        } else {
            None
        };
        for (offset, &port) in node.inputs.iter().enumerate() {
            let data = ports.get_mut(port)?;
            if let Some(counts) = counts {
                data.amount = *counts.get(offset)?;
            } else if !data.tool {
                data.amount = amount(data.amount * factor)?;
            }
            result.push(data.amount);
            touched[port] = true;
        }
    }
    Some(result)
}
