import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStorage, guardStorage } from '../server/storage';

describe('storage safeguard', () => {
  test('a real database is always fine', () => {
    assert.equal(checkStorage({ RAILWAY_PROJECT_ID: 'x' }, 'postgres').persistent, true);
  });
  test('the built-in database is fine on your own computer', () => {
    assert.equal(checkStorage({}, 'pglite').persistent, true);
  });
  test('Railway without DATABASE_URL or a volume is flagged', () => {
    const s = checkStorage({ RAILWAY_ENVIRONMENT_NAME: 'production' }, 'pglite');
    assert.equal(s.persistent, false);
    assert.match(s.warning!, /DATABASE_URL/);
  });
  test('Railway with the data folder inside a volume is fine', () => {
    assert.equal(checkStorage({ RAILWAY_PROJECT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: '/app/data', DATA_DIR: '/app/data' }, 'pglite').persistent, true);
    assert.equal(checkStorage({ RAILWAY_PROJECT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: '/mnt/vol', DATA_DIR: '/app/data' }, 'pglite').persistent, false);
  });
  test('REQUIRE_DATABASE refuses to start without a real database', () => {
    assert.throws(() => guardStorage('pglite', { REQUIRE_DATABASE: 'true' }), /REQUIRE_DATABASE/);
    assert.doesNotThrow(() => guardStorage('postgres', { REQUIRE_DATABASE: 'true' }));
  });
});
