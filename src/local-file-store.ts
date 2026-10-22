import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

const locks = new Map<string, Promise<void>>();

function withLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const current = previous.then(operation, operation);
  const settled = current.then(() => undefined, () => undefined);
  locks.set(key, settled);
  return current.finally(() => {
    if (locks.get(key) === settled) locks.delete(key);
  });
}

function safeKey(key: string): string {
  if (!key || key === '.' || key === '..' || key.includes('/') || key.includes('\\') || key.includes('\0')) {
    throw new Error(`Invalid local store key: ${key}`);
  }
  return key;
}

/** A small JSON store. Each write is completed by rename, so readers see old or new data. */
export class LocalFileStore<T> {
  readonly directory: string;

  constructor(directory: string) {
    this.directory = resolve(directory);
  }

  private path(key: string): string {
    return join(this.directory, `${safeKey(key)}.json`);
  }

  async get(key: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(this.path(key), 'utf8')) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async set(key: string, value: T): Promise<void> {
    const destination = this.path(key);
    await withLock(destination, async () => {
      await mkdir(this.directory, { recursive: true });
      const temporary = `${destination}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(value)}\n`, 'utf8');
        await rename(temporary, destination);
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    });
  }

  async update(key: string, updater: (current: T | undefined) => T): Promise<T> {
    const destination = this.path(key);
    return withLock(destination, async () => {
      let current: T | undefined;
      try {
        current = JSON.parse(await readFile(destination, 'utf8')) as T;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const next = updater(current);
      await mkdir(this.directory, { recursive: true });
      const temporary = `${destination}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(next)}\n`, 'utf8');
        await rename(temporary, destination);
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined);
      }
      return next;
    });
  }

  async delete(key: string): Promise<void> {
    const destination = this.path(key);
    await withLock(destination, () => rm(destination, { force: true }));
  }

  read(key: string): Promise<T | undefined> { return this.get(key); }
  write(key: string, value: T): Promise<void> { return this.set(key, value); }
  remove(key: string): Promise<void> { return this.delete(key); }

  async list(): Promise<string[]> {
    try {
      return (await readdir(this.directory, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
        .map((entry) => entry.name.slice(0, -5))
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
}
