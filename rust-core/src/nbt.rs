//! Java structure NBT and its bridge to the renderer. Gzip and project rules live in JS.
use std::{collections::HashSet, ptr, slice};

const MAX_TAGS: usize = 1_400_000;
const MAX_DEPTH: usize = 48;
const MAX_STRING_BYTES: usize = u16::MAX as usize;

// The decode packet contains only values the JS importer understands. Numbers
// are IEEE-754 doubles, lengths are u32, and all fields are little-endian.
const NULL: u8 = 0;
const NUMBER: u8 = 1;
const STRING: u8 = 2;
const LIST: u8 = 3;
const COMPOUND: u8 = 4;

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, at: 0 }
    }

    fn take(&mut self, len: usize) -> Option<&'a [u8]> {
        let end = self.at.checked_add(len)?;
        let value = self.bytes.get(self.at..end)?;
        self.at = end;
        Some(value)
    }

    fn fixed<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }

    fn byte(&mut self) -> Option<u8> {
        Some(self.take(1)?[0])
    }

    fn be_int(&mut self) -> Option<i32> {
        Some(i32::from_be_bytes(self.fixed()?))
    }

    fn le_int(&mut self) -> Option<i32> {
        Some(i32::from_le_bytes(self.fixed()?))
    }

    fn left(&self) -> usize {
        self.bytes.len() - self.at
    }

    fn nbt_text(&mut self) -> Option<&'a [u8]> {
        let len = u16::from_be_bytes(self.fixed()?) as usize;
        self.take(len)
    }

    fn packet_text(&mut self) -> Option<&'a [u8]> {
        let len = usize::try_from(self.le_int()?).ok()?;
        if len > MAX_STRING_BYTES {
            return None;
        }
        self.take(len)
    }

    fn packet_count(&mut self, min_item_bytes: usize) -> Option<i32> {
        let len = self.le_int()?;
        (usize::try_from(len).ok()? <= self.left() / min_item_bytes).then_some(len)
    }
}

fn packet_number(out: &mut Vec<u8>, value: f64) {
    out.push(NUMBER);
    out.extend(value.to_le_bytes());
}

fn packet_text(out: &mut Vec<u8>, value: &[u8]) {
    // Each NBT string has a u16 byte length.
    out.extend((value.len() as u32).to_le_bytes());
    out.extend(value);
}

struct Decoder<'a> {
    input: Reader<'a>,
    remaining: usize,
    out: Vec<u8>,
}

impl Decoder<'_> {
    fn value(&mut self, tag: u8, depth: usize) -> Option<()> {
        if depth > MAX_DEPTH || self.remaining == 0 {
            return None;
        }
        self.remaining -= 1;
        match tag {
            1 => packet_number(&mut self.out, f64::from(self.input.byte()? as i8)),
            2 => packet_number(
                &mut self.out,
                f64::from(i16::from_be_bytes(self.input.fixed()?)),
            ),
            3 => packet_number(&mut self.out, f64::from(self.input.be_int()?)),
            4 => {
                self.input.take(8)?;
                self.out.push(NULL);
            }
            5 => packet_number(
                &mut self.out,
                f64::from(f32::from_be_bytes(self.input.fixed()?)),
            ),
            6 => packet_number(&mut self.out, f64::from_be_bytes(self.input.fixed()?)),
            7 | 11 | 12 => self.array(tag)?,
            8 => {
                self.out.push(STRING);
                packet_text(&mut self.out, self.input.nbt_text()?);
            }
            9 => self.list(depth)?,
            10 => self.compound(depth)?,
            _ => return None,
        }
        Some(())
    }

    fn array(&mut self, tag: u8) -> Option<()> {
        let len = usize::try_from(self.input.be_int()?).ok()?;
        // The importer only exposes int arrays of three coordinates.
        if tag == 11 && len == 3 {
            self.out.push(LIST);
            self.out.extend(3u32.to_le_bytes());
            for _ in 0..3 {
                packet_number(&mut self.out, f64::from(self.input.be_int()?));
            }
        } else {
            let item_size = match tag {
                7 => 1,
                11 => 4,
                _ => 8,
            };
            self.input.take(len.checked_mul(item_size)?)?;
            self.out.push(NULL);
        }
        Some(())
    }

    fn list(&mut self, depth: usize) -> Option<()> {
        let child = self.input.byte()?;
        let len = usize::try_from(self.input.be_int()?).ok()?;
        if child > 12 || (child == 0 && len != 0) || len > self.remaining || len > self.input.left()
        {
            return None;
        }
        self.out.push(LIST);
        self.out.extend((len as u32).to_le_bytes());
        for _ in 0..len {
            self.value(child, depth + 1)?;
        }
        Some(())
    }

    fn compound(&mut self, depth: usize) -> Option<()> {
        let mut names = HashSet::new();
        self.out.push(COMPOUND);
        let count_offset = self.out.len();
        self.out.extend([0; 4]);
        let mut count = 0u32;
        loop {
            let tag = self.input.byte()?;
            if tag == 0 {
                break;
            }
            let name = self.input.nbt_text()?;
            // TextDecoder discards one initial UTF-8 BOM and replaces invalid UTF-8.
            let normalized = name.strip_prefix(b"\xef\xbb\xbf").unwrap_or(name);
            if !names.insert(String::from_utf8_lossy(normalized)) {
                return None;
            }
            packet_text(&mut self.out, name);
            self.value(tag, depth + 1)?;
            count += 1;
        }
        self.out[count_offset..count_offset + 4].copy_from_slice(&count.to_le_bytes());
        Some(())
    }
}

fn decode(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut decoder = Decoder {
        input: Reader::new(bytes),
        remaining: MAX_TAGS,
        out: Vec::new(),
    };
    if decoder.input.byte()? != 10 {
        return None;
    }
    decoder.input.nbt_text()?;
    decoder.value(10, 0)?;
    (decoder.input.left() == 0).then_some(decoder.out)
}

fn nbt_text(out: &mut Vec<u8>, text: &[u8]) {
    out.extend((text.len() as u16).to_be_bytes());
    out.extend(text);
}

fn header(out: &mut Vec<u8>, tag: u8, name: &[u8]) {
    out.push(tag);
    nbt_text(out, name);
}

fn list_header(out: &mut Vec<u8>, name: &[u8], element: u8, count: i32) {
    header(out, 9, name);
    out.push(element);
    out.extend(count.to_be_bytes());
}

struct Encoder<'a> {
    input: Reader<'a>,
    out: Vec<u8>,
}

impl Encoder<'_> {
    fn int(&mut self) -> Option<()> {
        self.out.extend(self.input.le_int()?.to_be_bytes());
        Some(())
    }

    fn ints(&mut self, name: &[u8]) -> Option<()> {
        let len = self.input.packet_count(4)?;
        list_header(&mut self.out, name, 3, len);
        for _ in 0..len {
            self.int()?;
        }
        Some(())
    }

    fn palette(&mut self) -> Option<()> {
        let len = self.input.packet_count(8)?;
        list_header(&mut self.out, b"palette", 10, len);
        for _ in 0..len {
            header(&mut self.out, 8, b"Name");
            nbt_text(&mut self.out, self.input.packet_text()?);
            let properties = self.input.packet_count(8)?;
            if properties != 0 {
                header(&mut self.out, 10, b"Properties");
                for _ in 0..properties {
                    header(&mut self.out, 8, self.input.packet_text()?);
                    nbt_text(&mut self.out, self.input.packet_text()?);
                }
                self.out.push(0);
            }
            self.out.push(0);
        }
        Some(())
    }

    fn settings(&mut self, depth: usize) -> Option<()> {
        if depth > MAX_DEPTH {
            return None;
        }
        let fields = self.input.packet_count(5)?;
        for _ in 0..fields {
            let name = self.input.packet_text()?;
            match self.input.byte()? {
                9 => {
                    let len = self.input.packet_count(4)?;
                    list_header(&mut self.out, name, 10, len);
                    for _ in 0..len {
                        self.settings(depth + 1)?;
                    }
                }
                tag => {
                    header(&mut self.out, tag, name);
                    match tag {
                        1 => self.out.push(self.input.byte()?),
                        3 => self.int()?,
                        8 => nbt_text(&mut self.out, self.input.packet_text()?),
                        10 => self.settings(depth + 1)?,
                        _ => return None,
                    }
                }
            }
        }
        self.out.push(0);
        Some(())
    }

    fn blocks(&mut self) -> Option<()> {
        let len = self.input.packet_count(9)?;
        list_header(&mut self.out, b"blocks", 10, len);
        for _ in 0..len {
            self.ints(b"pos")?;
            header(&mut self.out, 3, b"state");
            self.int()?;
            match self.input.byte()? {
                0 => (),
                1 => {
                    header(&mut self.out, 10, b"nbt");
                    self.settings(0)?;
                }
                _ => return None,
            }
            self.out.push(0);
        }
        Some(())
    }
}

fn encode(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut encoder = Encoder {
        input: Reader::new(bytes),
        out: Vec::new(),
    };
    header(&mut encoder.out, 10, b"");
    header(&mut encoder.out, 3, b"DataVersion");
    encoder.int()?;
    encoder.ints(b"size")?;
    encoder.palette()?;
    encoder.blocks()?;
    list_header(&mut encoder.out, b"entities", 10, 0);
    encoder.out.push(0);
    (encoder.input.left() == 0).then_some(encoder.out)
}

const OK: u32 = 0;
const INVALID: u32 = 1;
const UNAVAILABLE: u32 = 2;

unsafe fn convert(
    input: *const u8,
    length: u32,
    result: *mut usize,
    operation: fn(&[u8]) -> Option<Vec<u8>>,
) -> u32 {
    if input.is_null() || result.is_null() || length > isize::MAX as u32 {
        return UNAVAILABLE;
    }
    // The JS caller holds the input and result buffers for the duration of this call.
    let bytes = unsafe { slice::from_raw_parts(input, length as usize) };
    let Some(output) = operation(bytes) else {
        return INVALID;
    };
    let Ok(size) = u32::try_from(output.len()) else {
        return UNAVAILABLE;
    };
    let buffer = super::core_alloc(size);
    if buffer.is_null() {
        return UNAVAILABLE;
    }
    // The offset and length occupy four bytes each on wasm32.
    unsafe {
        ptr::copy_nonoverlapping(output.as_ptr(), buffer, output.len());
        result.write(buffer as usize);
        result.add(1).write(size as usize);
    }
    OK
}

/// Decodes Java NBT to the renderer value packet.
///
/// # Safety
/// `input` points to `length` readable bytes. `result` points to two writable
/// machine words for the output offset and size. Release successful output via `core_dealloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nbt_decode(input: *const u8, length: u32, result: *mut usize) -> u32 {
    unsafe { convert(input, length, result, decode) }
}

/// Encodes the renderer structure packet as Java NBT.
///
/// # Safety
/// Buffers and output ownership follow the same contract as `nbt_decode`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nbt_encode(input: *const u8, length: u32, result: *mut usize) -> u32 {
    unsafe { convert(input, length, result, encode) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn structure_packet_writes_a_java_template() {
        let mut input = Vec::new();
        for n in [3465i32, 3, 1, 1, 1, 1, 15] {
            input.extend(n.to_le_bytes());
        }
        input.extend(b"minecraft:stone");
        for n in [0i32, 1, 3, 0, 0, 0, 0] {
            input.extend(n.to_le_bytes());
        }
        input.push(0);
        let bytes = encode(&input).unwrap();
        assert_eq!(
            &bytes[..22],
            b"\x0a\0\0\x03\0\x0bDataVersion\0\0\x0d\x89\x09"
        );
        assert!(bytes.windows(15).any(|s| s == b"minecraft:stone"));
        assert_eq!(&bytes[bytes.len() - 14..], b"entities\x0a\0\0\0\0\0");
        let packet = decode(&bytes).unwrap();
        assert_eq!(&packet[..5], &[COMPOUND, 5, 0, 0, 0]);
        assert!(encode(&input[..input.len() - 1]).is_none());
    }

    #[test]
    fn rejects_trailing_truncated_and_duplicate_data() {
        assert!(decode(b"\x0a\0\0\x03\0\x01x\0").is_none());
        assert!(decode(b"\x0a\0\0\0\0").is_none());
        assert!(decode(b"\x0a\0\0\x01\0\x01x\x01\x01\0\x01x\x02\0").is_none());
        assert!(decode(b"\x0a\0\0\x01\0\x01x\x01\x01\0\x04\xef\xbb\xbfx\x02\0").is_none());
        assert!(decode(b"\x0a\0\0\x01\0\x01\xff\x01\x01\0\x01\xfe\x02\0").is_none());
    }

    #[test]
    fn validates_list_array_and_depth_limits() {
        assert!(decode(b"\x0a\0\0\x09\0\x01x\0\0\0\0\x01\0").is_none());
        assert!(decode(b"\x0a\0\0\x09\0\x01x\x01\x7f\xff\xff\xff\0").is_none());
        assert!(decode(b"\x0a\0\0\x0c\0\x01x\x40\0\0\0\0").is_none());
        let mut nested = vec![10, 0, 0];
        for _ in 0..MAX_DEPTH {
            nested.extend([10, 0, 0]);
        }
        nested.extend(vec![0; MAX_DEPTH + 1]);
        assert!(decode(&nested).is_some());
        nested.splice(3..3, [10, 0, 0]);
        nested.push(0);
        assert!(decode(&nested).is_none());
    }
}
