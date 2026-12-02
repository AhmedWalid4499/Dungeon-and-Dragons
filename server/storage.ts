import { resolve, sep } from 'node:path';

/**
 * Works out whether the data we save will survive a redeploy.
 *
 * With DATABASE_URL set we use a real PostgreSQL server, which is always safe.
 * Without it we fall back to an embedded database in DATA_DIR. That is fine on
 * your own computer, but hosts like Railway give every deploy a fresh disk, so
 * accounts and campaigns would vanish each time the app restarts unless a
 * volume is mounted where DATA_DIR points.
 */
export interface StorageStatus {
  persistent: boolean;
  /** Plain-English explanation, set only when data is at risk. */
  warning?: string;
}

let status: StorageStatus = { persistent: true };

export const storageStatus = () => status;

const inside = (dir: string, parent: string) => {
  const d = resolve(dir), p = resolve(parent);
  return d === p || d.startsWith(p.endsWith(sep) ? p : p + sep);
};

/** Pure check, exported for tests. */
export function checkStorage(env: NodeJS.ProcessEnv, kind: 'postgres' | 'pglite'): StorageStatus {
  if (kind === 'postgres') return { persistent: true };
  const dataDir = resolve(env.DATA_DIR || 'data');

  const onRailway = !!(env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID || env.RAILWAY_SERVICE_ID);
  if (onRailway) {
    const volume = env.RAILWAY_VOLUME_MOUNT_PATH;
    if (volume && inside(dataDir, volume)) return { persistent: true };
    return {
      persistent: false,
      warning: volume
        ? `This app is on Railway without DATABASE_URL, and its data folder (${dataDir}) is not inside the mounted volume (${volume}). Accounts and campaigns will be lost on every redeploy. Add a DATABASE_URL reference to your Railway Postgres, or set DATA_DIR inside the volume.`
        : 'This app is on Railway without DATABASE_URL, so it is using a temporary built-in database. Accounts and campaigns will be lost on every redeploy or restart. In Railway, add the variable DATABASE_URL = ${{Postgres.DATABASE_URL}} to this service.',
    };
  }

  const ephemeralHost = env.RENDER ? 'Render' : env.DYNO ? 'Heroku' : env.K_SERVICE ? 'Cloud Run' : null;
  if (ephemeralHost) {
    return {
      persistent: false,
      warning: `This app is on ${ephemeralHost} without DATABASE_URL, so it is using a temporary built-in database. Accounts and campaigns may be lost on every redeploy. Set DATABASE_URL to a PostgreSQL database.`,
    };
  }
  return { persistent: true };
}

/**
 * Runs once at startup. Logs a loud warning when data is at risk, and refuses
 * to start at all when REQUIRE_DATABASE=true and there is no real database.
 */
export function guardStorage(kind: 'postgres' | 'pglite', env: NodeJS.ProcessEnv = process.env) {
  status = checkStorage(env, kind);
  if (kind === 'pglite' && /^(1|true|yes)$/i.test(env.REQUIRE_DATABASE ?? '')) {
    throw new Error('REQUIRE_DATABASE is set but DATABASE_URL is missing. Refusing to start with a temporary database. Set DATABASE_URL to your PostgreSQL connection string.');
  }
  if (!status.persistent) {
    const bar = '!'.repeat(78);
    console.error(`\n${bar}\n!! WARNING: DATA WILL NOT BE SAVED PERMANENTLY\n!! ${status.warning}\n${bar}\n`);
  }
  return status;
}
