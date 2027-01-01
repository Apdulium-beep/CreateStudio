use super::Input;
use std::collections::VecDeque;

struct Parent {
    node: usize,
    matches: bool,
}

pub(super) fn ancestors(input: &mut Input) -> Option<Vec<f64>> {
    let root = input.index()?;
    let parents = input.list(|input| {
        input.list(|input| {
            Some(Parent {
                node: input.index()?,
                matches: input.flag()?,
            })
        })
    })?;
    let mut state = vec![0; parents.len()];
    let mut stack = vec![(root, 0)];
    *state.get_mut(root)? = 1;
    let mut result = vec![0.0];
    while let Some((node, next)) = stack.last_mut() {
        let Some(parent) = parents[*node].get(*next) else {
            state[*node] = 2;
            result.push(*node as f64);
            stack.pop();
            continue;
        };
        *next += 1;
        if !parent.matches {
            return Some(vec![2.0, *node as f64]);
        }
        match *state.get(parent.node)? {
            1 => return Some(vec![1.0, parent.node as f64]),
            2 => (),
            _ => {
                state[parent.node] = 1;
                stack.push((parent.node, 0));
            }
        }
    }
    Some(result)
}

pub(super) fn levels(input: &mut Input) -> Option<Vec<f64>> {
    let links = input.list(Input::indices)?;
    let mut incoming = vec![0; links.len()];
    for &to in links.iter().flatten() {
        *incoming.get_mut(to)? += 1;
    }
    let mut queue: VecDeque<_> = (0..links.len())
        .filter(|&node| incoming[node] == 0)
        .collect();
    let mut remaining = vec![true; links.len()];
    let mut level = vec![None; links.len()];
    let mut insertion = Vec::with_capacity(links.len());
    let mut first_remaining = 0;
    let mut processed = 0;
    while processed < links.len() {
        let node = match queue.pop_front() {
            Some(node) => node,
            None => {
                while !remaining[first_remaining] {
                    first_remaining += 1;
                }
                first_remaining
            }
        };
        if !remaining[node] {
            continue;
        }
        remaining[node] = false;
        processed += 1;
        let depth = *level[node].get_or_insert_with(|| {
            insertion.push(node);
            0
        });
        for &next in &links[node] {
            if remaining[next] {
                let slot = level[next].get_or_insert_with(|| {
                    insertion.push(next);
                    0
                });
                *slot = (*slot).max(depth + 1);
                incoming[next] -= 1;
                if incoming[next] == 0 {
                    queue.push_back(next);
                }
            }
        }
    }
    let mut result = vec![0.0];
    for node in insertion {
        result.extend([node as f64, level[node]? as f64]);
    }
    Some(result)
}
