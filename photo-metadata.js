import { parse } from './vendor/exifr-7.1.3.lite.esm.js';

const PARSE_OPTIONS = { tiff: true, exif: true, gps: true, reviveValues: false };
const EXIF_DATE_TIME = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2})/;
const UTC_OFFSET = /^([+-])(\d{2}):(\d{2})/;
const MS_PER_MINUTE = 60_000;

function readLocation({ latitude, longitude }) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  // Android's photo picker can zero the coordinates instead of removing them.
  if (latitude === 0 && longitude === 0) return null;
  return { lat: latitude, lon: longitude };
}

function readGpsTime({ GPSDateStamp: date, GPSTimeStamp: time }) {
  const dateMatch = EXIF_DATE.exec(date ?? '');
  if (!dateMatch || time?.length !== 3 || !Array.from(time).every(Number.isFinite)) return null;
  const [year, month, day] = dateMatch.slice(1).map(Number);
  if (year === 0 || month === 0 || day === 0) return null;
  const [hours, minutes, seconds] = time;
  return Date.UTC(year, month - 1, day, hours, minutes, seconds);
}

// EXIF capture times are local wall-clock times, so the time zone has to come from another field.
function readTakenAt(tags) {
  const gpsTimeMs = readGpsTime(tags);
  const match = EXIF_DATE_TIME.exec(tags.DateTimeOriginal ?? '');
  if (!match) return gpsTimeMs;
  const [year, month, day, hours, minutes, seconds] = match.slice(1).map(Number);
  if (year === 0 || month === 0 || day === 0) return gpsTimeMs;

  const offset = UTC_OFFSET.exec(tags.OffsetTimeOriginal ?? '');
  if (offset) {
    const offsetMinutes = Number(`${offset[1]}1`) * (Number(offset[2]) * 60 + Number(offset[3]));
    return Date.UTC(year, month - 1, day, hours, minutes, seconds) - offsetMinutes * MS_PER_MINUTE;
  }
  return gpsTimeMs ?? new Date(year, month - 1, day, hours, minutes, seconds).getTime();
}

export async function readPhotoMetadata(file) {
  try {
    const tags = (await parse(await file.arrayBuffer(), PARSE_OPTIONS)) ?? {};
    const location = readLocation(tags);
    return { location, locationRemoved: !location && tags.GPSLatitude !== undefined, takenAtMs: readTakenAt(tags) };
  } catch (error) {
    console.warn('Photo metadata could not be read', error);
    return { location: null, locationRemoved: false, takenAtMs: null };
  }
}
