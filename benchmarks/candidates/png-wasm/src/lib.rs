use std::io::Cursor;
use std::slice;

#[unsafe(no_mangle)]
pub extern "C" fn allocate(size: u32) -> *mut u8 {
    Box::into_raw(vec![0u8; size as usize].into_boxed_slice()) as *mut u8
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn release(pointer: *mut u8, size: u32) {
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, size as usize)) });
}

fn result(bytes: Vec<u8>) -> u64 {
    let length = bytes.len() as u64;
    let pointer = Box::into_raw(bytes.into_boxed_slice()) as *mut u8;
    (length << 32) | pointer as u64
}

fn dimensions_fit(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216
}

fn read(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::ALPHA);
    let info = decoder.read_header_info().ok()?;
    if !dimensions_fit(info.width, info.height)
        || info.bit_depth == png::BitDepth::Sixteen
        || (info.color_type == png::ColorType::Grayscale && info.bit_depth != png::BitDepth::Eight)
        || (info.interlaced
            && info.color_type == png::ColorType::Indexed
            && info.bit_depth != png::BitDepth::Eight)
    {
        return None;
    }
    let mut reader = decoder.read_info().ok()?;
    let mut decoded = vec![0; reader.output_buffer_size()?];
    let frame = reader.next_frame(&mut decoded).ok()?;
    reader.finish().ok()?;
    let mut pixels = Vec::with_capacity((frame.width * frame.height * 4 + 8) as usize);
    pixels.extend_from_slice(&frame.width.to_le_bytes());
    pixels.extend_from_slice(&frame.height.to_le_bytes());
    match frame.color_type {
        png::ColorType::Rgba => pixels.extend_from_slice(&decoded),
        png::ColorType::Rgb => {
            for samples in decoded.chunks_exact(3) {
                pixels.extend_from_slice(&[samples[0], samples[1], samples[2], 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for samples in decoded.chunks_exact(2) {
                pixels.extend_from_slice(&[samples[0], samples[0], samples[0], samples[1]]);
            }
        }
        png::ColorType::Grayscale => {
            for sample in decoded {
                pixels.extend_from_slice(&[sample, sample, sample, 255]);
            }
        }
        png::ColorType::Indexed => return None,
    }
    Some(pixels)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn decode(pointer: *const u8, length: u32) -> u64 {
    if length > 80 * 1024 * 1024 {
        return 0;
    }
    read(unsafe { slice::from_raw_parts(pointer, length as usize) }).map_or(0, result)
}

fn write(pixels: &[u8], width: u32, height: u32, fast: bool) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(if fast {
        png::Compression::Fast
    } else {
        png::Compression::Balanced
    });
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(pixels).ok()?;
    writer.finish().ok()?;
    Some(bytes)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn encode(pointer: *const u8, width: u32, height: u32, fast: u32) -> u64 {
    if !dimensions_fit(width, height) {
        return 0;
    }
    write(
        unsafe { slice::from_raw_parts(pointer, (width * height * 4) as usize) },
        width,
        height,
        fast == 1,
    )
    .map_or(0, result)
}
