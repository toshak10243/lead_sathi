const MB = 1024 * 1024;
const FILE_TYPES = {
  '.jpg': { mime: 'image/jpeg', mediaType: 'image', maxSize: 5 * MB },
  '.jpeg': { mime: 'image/jpeg', mediaType: 'image', maxSize: 5 * MB },
  '.png': { mime: 'image/png', mediaType: 'image', maxSize: 5 * MB },
  '.webp': { mime: 'image/webp', mediaType: 'image', maxSize: 5 * MB },
  '.mp4': { mime: 'video/mp4', mediaType: 'video', maxSize: 16 * MB },
  '.pdf': { mime: 'application/pdf', mediaType: 'document', maxSize: 100 * MB },
};

function hasExpectedSignature(buffer, extension) {
  if (extension === '.jpg' || extension === '.jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (extension === '.png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (extension === '.webp') {
    const validWebp = buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    const animated = buffer.length >= 21 && buffer.toString('ascii', 12, 16) === 'VP8X' && (buffer[20] & 0x02) !== 0;
    return validWebp && !animated;
  }
  if (extension === '.mp4') return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
  if (extension === '.pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  return false;
}

function isAnimatedWebp(buffer) {
  return buffer.length >= 21 && buffer.toString('ascii', 12, 16) === 'VP8X' && (buffer[20] & 0x02) !== 0;
}

export function validateMediaFile(file) {
  const extension = file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] || '';
  const definition = FILE_TYPES[extension];
  if (!definition || file.mimetype !== definition.mime) {
    const error = new Error('Unsupported file. Upload JPG, PNG, WebP, MP4, or PDF with a matching file type.');
    error.status = 415;
    throw error;
  }
  if (file.size > definition.maxSize) {
    const maxMb = definition.maxSize / MB;
    const error = new Error(`${extension === '.pdf' ? 'PDF' : extension === '.mp4' ? 'Video' : 'Image'} exceeds the ${maxMb} MB limit.`);
    error.status = 413;
    throw error;
  }
  if (extension === '.webp' && isAnimatedWebp(file.buffer)) {
    const error = new Error('Animated WebP is not supported. Upload a static WebP image.');
    error.status = 415;
    throw error;
  }
  if (!hasExpectedSignature(file.buffer, extension)) {
    const error = new Error('File contents do not match the selected file type.');
    error.status = 415;
    throw error;
  }
  return { ...definition, extension };
}
