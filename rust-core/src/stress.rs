use std::collections::HashSet;

enum Section {
    Other,
    Kinetics,
    Impact,
    Capacity,
}

fn whitespace(c: char) -> bool {
    // Whitespace accepted by ECMAScript trim and \s.
    matches!(c, '\u{0009}'..='\u{000D}' | '\u{0020}' | '\u{00A0}' | '\u{1680}' |
        '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' |
        '\u{3000}' | '\u{FEFF}')
}

fn rate(text: &str) -> Option<f64> {
    let bytes = text.as_bytes();
    let digits = |part: &[u8]| part.iter().take_while(|byte| byte.is_ascii_digit()).count();
    let whole = digits(bytes);
    if whole == 0 {
        return None;
    }
    let mut rest = &bytes[whole..];
    if let Some(decimal) = rest.strip_prefix(b".") {
        let fraction = digits(decimal);
        if fraction == 0 {
            return None;
        }
        rest = &decimal[fraction..];
    }
    if let Some(b'e' | b'E') = rest.first() {
        rest = &rest[1..];
        if let Some(b'+' | b'-') = rest.first() {
            rest = &rest[1..];
        }
        let exponent = digits(rest);
        if exponent == 0 {
            return None;
        }
        rest = &rest[exponent..];
    }
    if !rest.is_empty() {
        return None;
    }
    text.parse::<f64>().ok().filter(|value| *value <= 1e7)
}

fn entry(line: &str) -> Option<(&str, f64)> {
    let (left, right) = line.split_once('=')?;
    let left = left.trim_end_matches(whitespace);
    let quoted = left.starts_with('"');
    let key = if quoted {
        left.strip_prefix('"')?.strip_suffix('"')?
    } else {
        left
    };
    let base = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_';
    if key.len() > 101
        || key.starts_with("__")
        || !key.bytes().next().is_some_and(base)
        || !key
            .bytes()
            .all(|byte| base(byte) || byte == b'-' || quoted && matches!(byte, b'.' | b'/'))
    {
        return None;
    }
    Some((key, rate(right.trim_start_matches(whitespace))?))
}

fn parse(text: &str) -> Vec<f64> {
    let mut section = Section::Other;
    let mut seen = [HashSet::new(), HashSet::new()];
    let mut values = vec![0.0, 0.0];
    for (index, line) in text.split('\n').enumerate() {
        let line = line
            .split_once('#')
            .map_or(line, |(part, _)| part)
            .trim_matches(whitespace);
        if line.starts_with('[') {
            section = match line {
                "[kinetics]" => Section::Kinetics,
                "[kinetics.stressValues.impact]" | "[kinetics.stressValues.v2.impact]" => {
                    Section::Impact
                }
                "[kinetics.stressValues.capacity]" | "[kinetics.stressValues.v2.capacity]" => {
                    Section::Capacity
                }
                _ => Section::Other,
            };
            continue;
        }
        if line.is_empty() {
            continue;
        }
        let bad_line = || vec![(index + 3) as f64];
        let group = match section {
            Section::Impact => 0,
            Section::Capacity => 1,
            Section::Kinetics => {
                if let Some(value) = line
                    .strip_prefix("disableStress")
                    .and_then(|rest| rest.trim_start_matches(whitespace).strip_prefix('='))
                {
                    values[1] = match value.trim_start_matches(whitespace) {
                        "true" => 2.0,
                        "false" => 1.0,
                        _ => return bad_line(),
                    };
                }
                continue;
            }
            Section::Other => continue,
        };
        let Some((key, value)) = entry(line) else {
            return bad_line();
        };
        if !seen[group].insert(key) {
            return bad_line();
        }
        if seen[group].len() <= 4096 {
            let offset = key.as_ptr() as usize - text.as_ptr() as usize;
            values.extend([group as f64, offset as f64, key.len() as f64, value]);
        }
    }
    if seen.iter().any(|keys| keys.len() > 4096) {
        return vec![1.0];
    }
    if values.len() == 2 && values[1] == 0.0 {
        return vec![2.0];
    }
    values
}

/// Input must be a live core_alloc buffer containing byte_len UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn stress_parse(ptr: *const u8, byte_len: u32) -> u64 {
    if ptr.is_null() || byte_len == 0 || byte_len > isize::MAX as u32 {
        return 0;
    }
    let bytes = unsafe { std::slice::from_raw_parts(ptr, byte_len as usize) };
    let Ok(text) = std::str::from_utf8(bytes) else {
        return 0;
    };
    let values = parse(text);
    let length = (values.len() * size_of::<f64>()) as u32;
    let output = crate::core_alloc(length);
    if output.is_null() {
        return 0;
    }
    unsafe { std::ptr::copy_nonoverlapping(values.as_ptr(), output.cast::<f64>(), values.len()) };
    (u64::from(length) << 32) | u64::from(output as u32)
}
