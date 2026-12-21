import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { createBrowserStore, spatialCache } from '../src/storage';
import { DepthOrder } from '../src/app/spatial/renderer';

it('stores relative depth with bounded quantization error and removes it with the actual photo', async () => {
  const store = await createBrowserStore('spatial-cache-test');
  const cache = spatialCache();
  const photo = await store.assets.putAsset(new Blob(['original'], { type: 'image/jpeg' }), { kind: 'original' });
  const depth = Float32Array.of(0, .198, .79, 1);
  await cache.put(photo.id, { width: 2, height: 2, depth });
  const copy = await spatialCache().get(photo.id);
  expect(copy).toMatchObject({ width: 2, height: 2 });
  for (let i = 0; i < depth.length; i++) expect(Math.abs(copy!.depth[i] - depth[i])).toBeLessThan(1/65535);
  await expect(store.assets.deleteAsset(photo.id, new Set([photo.id]))).rejects.toThrow();
  expect(await cache.get(photo.id)).toBeDefined();
  await store.assets.deleteAsset(photo.id);
  expect(await cache.get(photo.id)).toBeUndefined();
  store.close();
});

it('reorders Gaussian splats from far to near after moving the camera and preserves ties', () => {
  const order = new DepthOrder(Float32Array.of(1,0,1, -2,0,4, 1,0,4, 0,0,2), 4);
  expect([...order.sort(0,0,1)]).toEqual([1,2,3,0]);
  expect([...order.sort(1,0,0)]).toEqual([0,2,3,1]);
  expect([...order.sort(0,0,-1)]).toEqual([0,3,1,2]);
  expect([...order.sort(0,1,0)]).toEqual([0,1,2,3]);
});
