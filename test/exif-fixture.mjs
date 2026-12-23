const ASCII = 2;
const LONG = 4;
const RATIONAL = 5;
const BYTES_PER_VALUE = { [ASCII]: 1, [LONG]: 4, [RATIONAL]: 8 };
const TIFF_HEADER = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8]);
const IFD0_LENGTH = 2 + 2 * 12 + 4;

const uint16 = (value) => { const buffer = Buffer.alloc(2); buffer.writeUInt16BE(value); return buffer; };
const uint32 = (value) => { const buffer = Buffer.alloc(4); buffer.writeUInt32BE(value); return buffer; };
const ascii = (tag, text) => ({ tag, type: ASCII, data: Buffer.from(`${text}\0`, 'latin1') });
const long = (tag, value) => ({ tag, type: LONG, data: uint32(value) });
const rationals = (tag, values) => ({
  tag, type: RATIONAL, data: Buffer.concat(values.flatMap((value) => [uint32(Math.round(value * 10_000)), uint32(10_000)])),
});

function buildDirectory(entries, startOffset) {
  const dataStart = startOffset + 2 + entries.length * 12 + 4;
  const { records, overflow } = entries.reduce((built, { tag, type, data }) => {
    const isInline = data.length <= 4;
    const value = isInline ? Buffer.concat([data, Buffer.alloc(4 - data.length)]) : uint32(dataStart + built.overflow.length);
    const record = Buffer.concat([uint16(tag), uint16(type), uint32(data.length / BYTES_PER_VALUE[type]), value]);
    return {
      records: Buffer.concat([built.records, record]),
      overflow: isInline ? built.overflow : Buffer.concat([built.overflow, data]),
    };
  }, { records: Buffer.alloc(0), overflow: Buffer.alloc(0) });
  return Buffer.concat([uint16(entries.length), records, uint32(0), overflow]);
}

const toDegreesMinutesSeconds = (decimal) => {
  const degrees = Math.floor(Math.abs(decimal));
  const minutes = Math.floor((Math.abs(decimal) - degrees) * 60);
  return [degrees, minutes, (Math.abs(decimal) - degrees - minutes / 60) * 3600];
};

// Android blanks the GPS values in place and leaves the tags, so each number reads as 0/0.
const blankedGpsEntries = () => [1, 2, 3, 4].map((tag) => (tag % 2 === 1
  ? { tag, type: ASCII, data: Buffer.alloc(2) }
  : { tag, type: RATIONAL, data: Buffer.alloc(24) }));

function gpsEntries({ lat, lon, gpsTime, gpsDate, blanked }) {
  if (blanked) return blankedGpsEntries();
  return [
    ...(lat === undefined ? [] : [
      ascii(1, lat < 0 ? 'S' : 'N'), rationals(2, toDegreesMinutesSeconds(lat)),
      ascii(3, lon < 0 ? 'W' : 'E'), rationals(4, toDegreesMinutesSeconds(lon)),
    ]),
    ...(gpsTime ? [rationals(7, gpsTime)] : []),
    ...(gpsDate ? [ascii(29, gpsDate)] : []),
  ];
}

// Inserts an EXIF segment directly after the JPEG start marker.
export function addExif(jpeg, { taken, offset, ...gps }) {
  const exifDirectoryOffset = TIFF_HEADER.length + IFD0_LENGTH;
  const exifDirectory = buildDirectory([
    ...(taken ? [ascii(0x9003, taken)] : []),
    ...(offset ? [ascii(0x9011, offset)] : []),
  ], exifDirectoryOffset);
  const gpsDirectoryOffset = exifDirectoryOffset + exifDirectory.length;
  const rootDirectory = buildDirectory([long(0x8769, exifDirectoryOffset), long(0x8825, gpsDirectoryOffset)], TIFF_HEADER.length);
  const payload = Buffer.concat([
    Buffer.from('Exif\0\0', 'latin1'), TIFF_HEADER, rootDirectory, exifDirectory, buildDirectory(gpsEntries(gps), gpsDirectoryOffset),
  ]);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), uint16(payload.length + 2), payload, jpeg.subarray(2)]);
}

export const BARE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
