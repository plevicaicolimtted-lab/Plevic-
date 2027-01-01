import fs from 'node:fs';
import path from 'node:path';
import type { JobStatus, VideoJobRecord } from '../shared/types.ts';

const MAX_RECORDS = 500;

export class JsonJobStore {
  private readonly filePath: string;
  private records: VideoJobRecord[] = [];
  private loaded = false;

  constructor(dataDir?: string) {
    const resolvedDir = path.resolve(dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data'));
    this.filePath = path.join(resolvedDir, 'jobs.json');
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(this.filePath)) {
        this.records = [];
        return;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.records = parsed.filter(
          (item): item is VideoJobRecord =>
            item !== null && typeof item === 'object' && typeof item.id === 'string' && typeof item.prompt === 'string'
        );
      } else {
        this.records = [];
      }
    } catch {
      this.records = [];
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(this.records, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  list(options?: { status?: JobStatus; limit?: number }): VideoJobRecord[] {
    this.ensureLoaded();
    let items = [...this.records].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (options?.status) {
      items = items.filter((job) => job.status === options.status);
    }
    const max = options?.limit ? Math.min(Math.max(1, options.limit), MAX_RECORDS) : MAX_RECORDS;
    return items.slice(0, max);
  }

  getById(id: string): VideoJobRecord | null {
    this.ensureLoaded();
    return this.records.find((job) => job.id === id) ?? null;
  }

  create(record: VideoJobRecord): VideoJobRecord {
    this.ensureLoaded();
    this.records.unshift(record);
    if (this.records.length > MAX_RECORDS) {
      this.records = this.records.slice(0, MAX_RECORDS);
    }
    this.persist();
    return record;
  }

  update(id: string, patch: Partial<VideoJobRecord>): VideoJobRecord | null {
    this.ensureLoaded();
    const index = this.records.findIndex((job) => job.id === id);
    if (index === -1) return null;
    const updated: VideoJobRecord = {
      ...this.records[index],
      ...patch,
      id: this.records[index].id,
      updatedAt: new Date().toISOString(),
    };
    this.records[index] = updated;
    this.persist();
    return updated;
  }

  delete(id: string): boolean {
    this.ensureLoaded();
    const before = this.records.length;
    this.records = this.records.filter((job) => job.id !== id);
    if (this.records.length === before) return false;
    this.persist();
    return true;
  }
}

export const jobStore = new JsonJobStore();
