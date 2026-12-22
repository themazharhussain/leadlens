import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import fs from "node:fs/promises";
import path from "node:path";
import { resolveFromRoot } from "../config/env.js";
import { SettingsService } from "../modules/settings/settings.service.js";
import { ObjectStore } from "./object-store.js";

const ID = /^[a-z0-9]{8,40}$/i;

/**
 * File storage for screenshots and reports. All paths are confined to the storage root.
 * When a bucket is configured (Neon Object Storage), it is the only lasting copy: files are
 * written to disk (the crawler's browser needs a file to write to), uploaded, and then the
 * local copy is deleted. Reads come from disk if the file is still there, otherwise straight
 * from the bucket. Without a bucket, the local folder is the store.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  /** Replaceable in tests. */
  objects: Pick<ObjectStore, "configured" | "bucket" | "putFile" | "getBytes" | "deletePrefix" | "check"> = new ObjectStore();

  constructor(private readonly settings: SettingsService) {}

  /**
   * Uploads stored files (storage-relative paths) to the bucket, then deletes the local copies.
   * No-op without a bucket. A failed upload is logged, not thrown, and that file is kept on disk
   * so nothing is lost. Returns how many files were uploaded.
   */
  async persist(...relatives: string[]): Promise<number> {
    if (!this.objects.configured) return 0;
    const root = await this.root();
    let uploaded = 0;
    for (const relative of relatives) {
      try {
        const absolute = this.confine(root, relative);
        await this.objects.putFile(toKey(relative), absolute);
        uploaded++;
        await fs.rm(absolute, { force: true });
        await pruneEmptyDirs(path.dirname(absolute), root);
      } catch (err) {
        this.logger.warn(`Bucket upload failed for ${relative}: ${(err as Error).message}`);
      }
    }
    return uploaded;
  }

  private confine(root: string, relative: string) {
    const absolute = path.resolve(root, relative);
    if (absolute === root || !absolute.startsWith(root + path.sep)) throw new NotFoundException("File not found");
    return absolute;
  }

  async root(): Promise<string> {
    return resolveFromRoot((await this.settings.get()).storageDir);
  }

  /** storage/screenshots/{businessId}/{analysisId}/ — created on demand. Returns absolute + relative paths. */
  async screenshotDir(businessId: string, analysisId: string) {
    if (!ID.test(businessId) || !ID.test(analysisId)) throw new Error("Invalid id for storage path");
    const relative = path.posix.join("screenshots", businessId, analysisId);
    const absolute = path.join(await this.root(), relative);
    await fs.mkdir(absolute, { recursive: true });
    return { absolute, relative };
  }

  async reportPath(businessId: string, analysisId: string, ext: "html" | "md" | "json") {
    if (!ID.test(businessId) || !ID.test(analysisId)) throw new Error("Invalid id for storage path");
    const relative = path.posix.join("reports", businessId, `${analysisId}.${ext}`);
    const absolute = path.join(await this.root(), relative);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    return { absolute, relative };
  }

  /** Reads a stored file (storage-relative path) from disk, or from the bucket when it is not on disk. */
  async read(relative: string): Promise<Buffer> {
    const root = await this.root();
    const absolute = this.confine(root, relative);
    try {
      return await fs.readFile(absolute);
    } catch {
      const data = this.objects.configured ? await this.objects.getBytes(toKey(relative)) : null;
      if (!data) throw new NotFoundException("File not found");
      return data;
    }
  }

  async removeAnalysisFiles(businessId: string, analysisId?: string) {
    if (!ID.test(businessId) || (analysisId && !ID.test(analysisId))) return;
    const root = await this.root();
    const target = analysisId
      ? path.join(root, "screenshots", businessId, analysisId)
      : path.join(root, "screenshots", businessId);
    await fs.rm(target, { recursive: true, force: true });
    if (!analysisId) await fs.rm(path.join(root, "reports", businessId), { recursive: true, force: true });
    if (!this.objects.configured) return;
    try {
      if (analysisId) {
        await this.objects.deletePrefix(`screenshots/${businessId}/${analysisId}/`);
        for (const ext of ["html", "md", "json"]) await this.objects.deletePrefix(`reports/${businessId}/${analysisId}.${ext}`);
      } else {
        await this.objects.deletePrefix(`screenshots/${businessId}/`);
        await this.objects.deletePrefix(`reports/${businessId}/`);
      }
    } catch (err) {
      // Deleting the records matters more than the bucket copies; log and carry on.
      this.logger.warn(`Bucket cleanup failed for ${businessId}${analysisId ? `/${analysisId}` : ""}: ${(err as Error).message}`);
    }
  }

  async bucketStatus() {
    if (!this.objects.configured) return { configured: false, name: null, reachable: false, error: null };
    return { configured: true, name: this.objects.bucket, ...(await this.objects.check()) };
  }

  async isWritable(): Promise<{ path: string; writable: boolean }> {
    const root = await this.root();
    try {
      await fs.mkdir(root, { recursive: true });
      const probe = path.join(root, `.write-test-${process.pid}`);
      await fs.writeFile(probe, "ok");
      await fs.rm(probe);
      return { path: root, writable: true };
    } catch {
      return { path: root, writable: false };
    }
  }
}

/** Removes now-empty folders from `dir` up to (not including) the storage root. */
async function pruneEmptyDirs(dir: string, root: string) {
  while (dir.startsWith(root + path.sep)) {
    try {
      await fs.rmdir(dir); // only succeeds when empty
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

/** Bucket keys use forward slashes whatever the OS. */
function toKey(relative: string) {
  return relative.split(path.sep).join("/").replace(/^\/+/, "");
}
