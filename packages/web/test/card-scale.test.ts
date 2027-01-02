import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_SCALES, DEFAULT_CARD_SCALE, titleCardScale, rowCardScale, scaledRowColumns, scaledGridColumns } from '../src/lib/performance/card-scale.ts';

test('card scale is Android TV only and defaults to Medium', () => {
  assert.deepEqual(CARD_SCALES, [100, 130, 150, 180]);
  assert.equal(DEFAULT_CARD_SCALE, 130);
  for (const scale of CARD_SCALES) {
    assert.equal(titleCardScale('android-app', true, scale), scale);
    assert.equal(titleCardScale('android-app', false, scale), 100);
    assert.equal(titleCardScale('web', true, scale), 100);
    assert.equal(rowCardScale(scale, 'live'), 100);
    assert.equal(rowCardScale(scale, undefined, true), 100);
    assert.equal(rowCardScale(scale, 'episodes:a', true, true), scale);
  }
});

test('compact rows retain fractional pitch but use whole render counts', () => {
  for (const scale of CARD_SCALES) {
    const row = scaledRowColumns(8, scale);
    assert.equal(row.visible, Math.ceil(8 * 100 / scale));
    assert.ok(Math.abs(8 / row.pitch - scale / 100) < 1e-10);
  }
  assert.deepEqual(scaledRowColumns(3, 180), { pitch: 3 * 100 / 180, visible: 2 });
});

test('grids retain responsive columns and never fall below one track', () => {
  const classes = 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-10';
  assert.deepEqual(Object.values(scaledGridColumns(classes, 100)), [3, 4, 5, 6, 7, 10]);
  assert.deepEqual(Object.values(scaledGridColumns(classes, 130)), [2, 3, 4, 5, 5, 8]);
  assert.deepEqual(Object.values(scaledGridColumns('grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5', 180)), [1, 1, 1, 2, 2, 3]);
});
