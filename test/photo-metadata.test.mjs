import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPhotoMetadata } from '../photo-metadata.js';
import { addExif, BARE_JPEG } from './exif-fixture.mjs';

const read = (exif) => readPhotoMetadata(new Blob([addExif(BARE_JPEG, exif)]));
const FLAGSTAFF = { lat: 35.1983, lon: -111.6513 };

test('reads signed coordinates and applies the recorded UTC offset', async () => {
  const { location, takenAtMs } = await read({ ...FLAGSTAFF, taken: '2026:12:22 10:30:00', offset: '-07:00' });
  assert.ok(Math.abs(location.lat - FLAGSTAFF.lat) < 1e-5);
  assert.ok(Math.abs(location.lon - FLAGSTAFF.lon) < 1e-5);
  assert.equal(takenAtMs, Date.UTC(2026, 11, 22, 17, 30));
});

test('uses the GPS clock when the photo has no UTC offset', async () => {
  const { takenAtMs } = await read({ ...FLAGSTAFF, taken: '2026:12:22 10:30:00', gpsDate: '2026:12:22', gpsTime: [17, 29, 58] });
  assert.equal(takenAtMs, Date.UTC(2026, 11, 22, 17, 29, 58));
});

test('reads the capture time in the device time zone when nothing else is recorded', async () => {
  const { location, takenAtMs } = await read({ taken: '2026:12:22 10:30:00' });
  assert.equal(location, null);
  assert.equal(takenAtMs, new Date(2026, 11, 22, 10, 30).getTime());
});

test('treats zeroed coordinates as a missing location', async () => {
  const { location, takenAtMs } = await read({ lat: 0, lon: 0, taken: '2026:12:22 10:30:00', offset: '+00:00' });
  assert.equal(location, null);
  assert.equal(takenAtMs, Date.UTC(2026, 11, 22, 10, 30));
});

test('reports when the location was blanked rather than never recorded', async () => {
  const blanked = await read({ blanked: true, taken: '2026:12:22 10:30:00' });
  assert.equal(blanked.location, null);
  assert.equal(blanked.locationRemoved, true);
  assert.equal((await read({ lat: 0, lon: 0 })).locationRemoved, true);
  assert.equal((await read({ taken: '2026:12:22 10:30:00' })).locationRemoved, false);
  assert.equal((await read(FLAGSTAFF)).locationRemoved, false);
});

test('ignores blank and impossible capture times', async () => {
  assert.equal((await read({ taken: '0000:00:00 00:00:00' })).takenAtMs, null);
  assert.equal((await read({ taken: '    :  :     :  :  ' })).takenAtMs, null);
});

test('returns nothing for files without readable metadata', async () => {
  const empty = { location: null, locationRemoved: false, takenAtMs: null };
  assert.deepEqual(await readPhotoMetadata(new Blob([BARE_JPEG])), empty);
  assert.deepEqual(await readPhotoMetadata(new Blob(['not an image'])), empty);
});
