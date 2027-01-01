#[repr(C)]
pub struct Entry {
    name_offset: u32,
    name_length: u32,
    method: u32,
    flags: u32,
    compressed: u32,
    size: u32,
    offset: u32,
    kind: u32,
}

pub fn read_entries(directory: &[u8], output: &mut [Entry]) -> Option<usize> {
    let mut at = 0;
    let mut written = 0;
    for _ in 0..output.len() {
        let header = directory.get(at..at + 46)?;
        if header[..4] != [0x50, 0x4b, 0x01, 0x02] {
            return None;
        }
        let read_u16 = |at| u16::from_le_bytes([header[at], header[at + 1]]) as u32;
        let read_u32 =
            |at| u32::from_le_bytes([header[at], header[at + 1], header[at + 2], header[at + 3]]);
        let name_offset = at + header.len();
        let name_length = read_u16(28);
        let name_end = name_offset + name_length as usize;
        let name = directory.get(name_offset..name_end)?;
        at = name_end + read_u16(30) as usize + read_u16(32) as usize;
        if at > directory.len() {
            return None;
        }
        if name.starts_with(b"/") || name.contains(&b'\\') || name.windows(2).any(|p| p == b"..") {
            continue;
        }
        output[written] = Entry {
            name_offset: name_offset as u32,
            name_length,
            method: read_u16(10),
            flags: read_u16(8),
            compressed: read_u32(20),
            size: read_u32(24),
            offset: read_u32(42),
            kind: resource_kind(name),
        };
        written += 1;
    }
    Some(written)
}

fn resource_kind(name: &[u8]) -> u32 {
    let (path, asset) = if let Some(path) = name.strip_prefix(b"assets/") {
        (path, true)
    } else if let Some(path) = name.strip_prefix(b"data/") {
        (path, false)
    } else {
        return 0;
    };
    let Some((namespace, path)) = split_slash(path) else {
        return 0;
    };
    if namespace.is_empty()
        || !namespace
            .iter()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'.' | b'-'))
    {
        return 0;
    }

    let Some((directory, mut file)) = split_slash(path) else {
        return 0;
    };
    if asset {
        if !matches!(
            directory,
            b"blockstates" | b"models" | b"textures" | b"lang"
        ) {
            return 0;
        }
    } else {
        if matches!(directory, b"tags" | b"loot_table" | b"loot_tables") {
            let Some((kind, child)) = split_slash(file) else {
                return 0;
            };
            let valid = if directory == b"tags" {
                matches!(
                    kind,
                    b"block" | b"blocks" | b"item" | b"items" | b"fluid" | b"fluids"
                )
            } else {
                kind == b"entities"
            };
            if !valid {
                return 0;
            }
            file = child;
        } else if !matches!(directory, b"recipe" | b"recipes") {
            return 0;
        }
    }
    let Some(dot) = file.iter().rposition(|&b| b == b'.') else {
        return 0;
    };
    if dot == 0 {
        return 0;
    }
    // Preserve the JS regular expressions' Unicode and line-ending behavior.
    if file
        .iter()
        .any(|b| matches!(b, b'\r' | b'\n' | 0x80..=0xff))
    {
        return 3;
    }
    match &file[dot + 1..] {
        b"json" => {
            if asset {
                1
            } else {
                2
            }
        }
        b"png" | b"obj" | b"mtl" | b"mcmeta" if asset => 1,
        _ => 0,
    }
}

fn split_slash(path: &[u8]) -> Option<(&[u8], &[u8])> {
    let slash = path.iter().position(|&b| b == b'/')?;
    Some((&path[..slash], &path[slash + 1..]))
}
