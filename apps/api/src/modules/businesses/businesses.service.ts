import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  type BusinessCreate,
  type BusinessDetail,
  type BusinessListQuery,
  type BusinessStatus,
  type BusinessUpdateInput,
  type DiscoverySource,
  type ImportResult,
  businessCreateSchema,
  businessNameKey,
  normalizeDomain,
  normalizeWebsiteUrl,
} from "@leadlens/shared";
import { ActivityService } from "../../common/activity.service.js";
import { parseBusinessCsv, toCsv } from "../../common/csv.js";
import { PrismaService } from "../../common/prisma.service.js";
import { toAnalysisSummary, toBusinessSummary, toWebsite } from "../../common/serializers.js";
import { StorageService } from "../../common/storage.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { toJobRecord } from "../jobs/jobs.service.js";

export interface SourceInfo {
  source: DiscoverySource;
  externalId?: string | null;
  sourceUrl?: string | null;
  query?: Record<string, unknown> | null;
  raw?: unknown;
}

/** Normalised identity used for duplicate detection. */
export function identityOf(input: { name: string; websiteUrl?: string | null; domain?: string | null; city?: string | null }) {
  const websiteUrl = normalizeWebsiteUrl(input.websiteUrl ?? null);
  if (input.websiteUrl && !websiteUrl) throw new BadRequestException(`"${input.websiteUrl}" is not a valid public website URL`);
  const domain = normalizeDomain(input.domain ?? null) ?? normalizeDomain(websiteUrl);
  if (input.domain && !normalizeDomain(input.domain)) throw new BadRequestException(`"${input.domain}" is not a valid domain`);
  return {
    domain,
    websiteUrl: websiteUrl ?? (domain ? `https://${domain}/` : null),
    nameKey: businessNameKey(input.name, input.city),
  };
}

function normaliseSocials(input: Record<string, string | undefined> | null | undefined) {
  if (!input) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    if (!v) continue;
    const withScheme = /^https?:\/\//i.test(v) ? v : v.includes(".") ? `https://${v}` : null;
    if (!withScheme) continue;
    try {
      out[k] = new URL(withScheme).toString();
    } catch {
      /* skip invalid */
    }
  }
  return Object.keys(out).length ? out : undefined;
}

const SORT_MAP: Record<BusinessListQuery["sort"], (order: "asc" | "desc") => Prisma.BusinessOrderByWithRelationInput> = {
  createdAt: (order) => ({ createdAt: order }),
  name: (order) => ({ name: order }),
  status: (order) => ({ status: order }),
  leadScore: (order) => ({ leadScore: { sort: order, nulls: "last" } }),
  lastAnalysedAt: (order) => ({ lastAnalysedAt: { sort: order, nulls: "last" } }),
};

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly storage: StorageService,
  ) {}

  buildWhere(q: Partial<BusinessListQuery>): Prisma.BusinessWhereInput {
    const and: Prisma.BusinessWhereInput[] = [];
    if (q.q) {
      const s = q.q;
      and.push({
        OR: [
          { name: { contains: s, mode: "insensitive" } },
          { domain: { contains: s.toLowerCase() } },
          { email: { contains: s, mode: "insensitive" } },
          { phone: { contains: s } },
          { city: { contains: s, mode: "insensitive" } },
          { industry: { contains: s, mode: "insensitive" } },
        ],
      });
    }
    if (q.status?.length) and.push({ status: { in: q.status } });
    else and.push({ status: { not: "ARCHIVED" } });
    if (q.priority?.length) and.push({ leadPriority: { in: q.priority } });
    if (q.industry) and.push({ OR: [{ industry: { contains: q.industry, mode: "insensitive" } }, { category: { contains: q.industry, mode: "insensitive" } }] });
    if (q.country) and.push({ country: { equals: q.country, mode: "insensitive" } });
    if (q.city) and.push({ city: { contains: q.city, mode: "insensitive" } });
    if (q.hasWebsite === "yes") and.push({ OR: [{ websiteUrl: { not: null } }, { domain: { not: null } }] });
    if (q.hasWebsite === "no") and.push({ websiteUrl: null, domain: null });
    if (q.contact === "email") and.push({ email: { not: null } });
    if (q.contact === "phone") and.push({ phone: { not: null } });
    if (q.contact === "none") and.push({ email: null, phone: null });
    if (q.minScore !== undefined) and.push({ leadScore: { gte: q.minScore } });
    if (q.qualifiedOnly) and.push({ leadPriority: { in: ["HIGH", "MEDIUM", "LOW"] } });
    return { AND: and };
  }

  async list(q: BusinessListQuery) {
    const where = this.buildWhere(q);
    const [items, total] = await Promise.all([
      this.prisma.business.findMany({
        where,
        include: { sources: { select: { source: true } } },
        orderBy: [SORT_MAP[q.sort](q.order), { id: "asc" }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.business.count({ where }),
    ]);
    return { items: items.map(toBusinessSummary), total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  /** Facets for filter dropdowns, from real data. */
  async facets() {
    const [industries, countries, cities] = await Promise.all([
      this.prisma.business.groupBy({ by: ["industry"], where: { industry: { not: null } }, _count: { _all: true }, orderBy: { _count: { industry: "desc" } }, take: 50 }),
      this.prisma.business.groupBy({ by: ["country"], where: { country: { not: null } }, _count: { _all: true }, orderBy: { _count: { country: "desc" } }, take: 50 }),
      this.prisma.business.groupBy({ by: ["city"], where: { city: { not: null } }, _count: { _all: true }, orderBy: { _count: { city: "desc" } }, take: 50 }),
    ]);
    return {
      industries: industries.map((i) => i.industry!),
      countries: countries.map((c) => c.country!),
      cities: cities.map((c) => c.city!),
    };
  }

  async detail(id: string): Promise<BusinessDetail> {
    const b = await this.prisma.business.findUnique({
      where: { id },
      include: {
        sources: { select: { source: true } },
        websites: { orderBy: { createdAt: "asc" } },
        notes: { orderBy: { createdAt: "desc" } },
        analyses: { orderBy: { createdAt: "desc" }, include: { leadScore: true, _count: { select: { issues: true, opportunities: true } } } },
        jobs: { where: { status: { in: ["PENDING", "RUNNING", "PAUSED"] } }, orderBy: { createdAt: "desc" }, take: 1, include: { business: { select: { name: true } } } },
      },
    });
    if (!b) throw new NotFoundException("Business not found");
    return {
      ...toBusinessSummary(b),
      description: b.description,
      websites: b.websites.map(toWebsite),
      notes: b.notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString() })),
      analyses: b.analyses.map(toAnalysisSummary),
      activeJob: b.jobs[0] ? toJobRecord(b.jobs[0]) : null,
    };
  }

  async setGoogleRating(id: string, rating: number, reviewCount: number | null) {
    await this.prisma.business.update({ where: { id }, data: { googleRating: rating, googleReviewCount: reviewCount } });
  }

  /** Returns the existing business that this input duplicates, if any. */
  async findDuplicate(identity: { domain: string | null; nameKey: string }, excludeId?: string) {
    if (identity.domain) {
      const byDomain = await this.prisma.business.findUnique({ where: { domain: identity.domain }, select: { id: true, name: true } });
      if (byDomain && byDomain.id !== excludeId) return { ...byDomain, reason: `same domain (${identity.domain})` };
    }
    const byName = await this.prisma.business.findFirst({
      where: { nameKey: identity.nameKey, ...(excludeId ? { id: { not: excludeId } } : {}), ...(identity.domain ? { domain: null } : {}) },
      select: { id: true, name: true },
    });
    if (byName) return { ...byName, reason: "same name and city" };
    return null;
  }

  async create(input: BusinessCreate, source: SourceInfo, initialStatus: BusinessStatus = "NEW") {
    const identity = identityOf(input);
    const dup = await this.findDuplicate(identity);
    if (dup) throw new ConflictException({ message: `This business already exists: ${dup.name} (${dup.reason})`, details: { existingId: dup.id } });
    const business = await this.prisma.business.create({
      data: {
        name: input.name,
        domain: identity.domain,
        nameKey: identity.nameKey,
        websiteUrl: identity.websiteUrl,
        industry: input.industry ?? null,
        category: input.category ?? null,
        country: input.country ?? null,
        city: input.city ?? null,
        location: input.location ?? null,
        description: input.description ?? null,
        email: input.email?.toLowerCase() ?? null,
        phone: input.phone ?? null,
        socialProfiles: normaliseSocials(input.socialProfiles as Record<string, string>),
        sourceUrl: input.sourceUrl ?? source.sourceUrl ?? null,
        googleRating: input.googleRating ?? null,
        googleReviewCount: input.googleReviewCount ?? null,
        status: initialStatus,
        sources: {
          create: {
            source: source.source,
            externalId: source.externalId ?? null,
            sourceUrl: source.sourceUrl ?? input.sourceUrl ?? null,
            query: (source.query ?? undefined) as Prisma.InputJsonValue | undefined,
            raw: (source.raw ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        },
      },
      include: { sources: { select: { source: true } } },
    });
    return business;
  }

  async createManual(input: BusinessCreate) {
    const b = await this.create(input, { source: "MANUAL" });
    await this.activity.log("business.created", `Added ${b.name} manually`, b.id);
    return toBusinessSummary(b);
  }

  async update(id: string, patch: BusinessUpdateInput & { status?: BusinessStatus }) {
    const existing = await this.prisma.business.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Business not found");
    const parsed = businessCreateSchema.partial().parse(patch);
    const merged = {
      name: parsed.name ?? existing.name,
      websiteUrl: parsed.websiteUrl !== undefined ? parsed.websiteUrl : existing.websiteUrl,
      domain: parsed.domain !== undefined ? parsed.domain : parsed.websiteUrl !== undefined ? null : existing.domain,
      city: parsed.city !== undefined ? parsed.city : existing.city,
    };
    const identity = identityOf(merged);
    // Only a change to name, website, domain or city can create a duplicate; skip the lookups otherwise
    // (a status change shouldn't cost extra database round trips).
    const identityChanged = ["name", "websiteUrl", "domain", "city"].some((k) => k in parsed);
    const dup = identityChanged ? await this.findDuplicate(identity, id) : null;
    if (dup) throw new ConflictException({ message: `Another business already uses this: ${dup.name} (${dup.reason})`, details: { existingId: dup.id } });
    const data: Prisma.BusinessUpdateInput = {
      ...Object.fromEntries(Object.entries(parsed).filter(([k]) => !["websiteUrl", "domain", "socialProfiles", "email"].includes(k))),
      ...(parsed.email !== undefined ? { email: parsed.email?.toLowerCase() ?? null } : {}),
      ...(parsed.socialProfiles !== undefined ? { socialProfiles: normaliseSocials(parsed.socialProfiles as Record<string, string>) ?? undefined } : {}),
      domain: identity.domain,
      websiteUrl: identity.websiteUrl,
      nameKey: identity.nameKey,
      ...(patch.status ? { status: patch.status } : {}),
    };
    const b = await this.prisma.business.update({ where: { id }, data, include: { sources: { select: { source: true } } } });
    if (patch.status && patch.status !== existing.status) {
      await this.activity.log("business.status", `${b.name} marked ${patch.status.toLowerCase().replace("_", " ")}`, b.id);
    }
    return toBusinessSummary(b);
  }

  async remove(ids: string[]) {
    const found = await this.prisma.business.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    if (!found.length) throw new NotFoundException("Business not found");
    await this.prisma.business.deleteMany({ where: { id: { in: found.map((f) => f.id) } } });
    for (const b of found) await this.storage.removeAnalysisFiles(b.id);
    await this.activity.log("business.deleted", found.length === 1 ? `Deleted ${found[0].name}` : `Deleted ${found.length} businesses`);
    return { deleted: found.length };
  }

  async bulkStatus(ids: string[], status: BusinessStatus) {
    const res = await this.prisma.business.updateMany({ where: { id: { in: ids } }, data: { status } });
    await this.activity.log("business.status", `Marked ${res.count} business${res.count === 1 ? "" : "es"} ${status.toLowerCase().replace("_", " ")}`);
    return { updated: res.count };
  }

  async addNote(businessId: string, body: string) {
    await this.prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { id: true } });
    const n = await this.prisma.businessNote.create({ data: { businessId, body } });
    return { id: n.id, body: n.body, createdAt: n.createdAt.toISOString() };
  }

  async deleteNote(businessId: string, noteId: string) {
    const res = await this.prisma.businessNote.deleteMany({ where: { id: noteId, businessId } });
    if (!res.count) throw new NotFoundException("Note not found");
    return { deleted: true };
  }

  /** Creates many businesses, skipping duplicates (against the database and within the batch). */
  async importMany(rows: { row: number; data: unknown; externalId?: string | null; raw?: unknown }[], source: Omit<SourceInfo, "raw">): Promise<ImportResult> {
    const result: ImportResult = { created: 0, duplicates: [], errors: [], createdIds: [] };
    const seenDomains = new Map<string, string>();
    const seenKeys = new Map<string, string>();
    for (const r of rows) {
      const parsed = businessCreateSchema.safeParse(r.data);
      if (!parsed.success) {
        result.errors.push({ row: r.row, message: describeRowIssue(parsed.error.issues[0]) });
        continue;
      }
      let identity: ReturnType<typeof identityOf>;
      try {
        identity = identityOf(parsed.data);
      } catch (e) {
        result.errors.push({ row: r.row, message: (e as Error).message });
        continue;
      }
      const inBatch = (identity.domain && seenDomains.get(identity.domain)) || (!identity.domain && seenKeys.get(identity.nameKey));
      if (inBatch) {
        result.duplicates.push({ name: parsed.data.name, existingId: inBatch, reason: "appears twice in this import" });
        continue;
      }
      const dup = await this.findDuplicate(identity);
      if (dup) {
        result.duplicates.push({ name: parsed.data.name, existingId: dup.id, reason: dup.reason });
        continue;
      }
      try {
        const b = await this.create(parsed.data, { ...source, externalId: r.externalId ?? source.externalId ?? null, raw: r.raw }, source.source === "MANUAL" || source.source === "CSV" ? "NEW" : "DISCOVERED");
        result.created++;
        result.createdIds.push(b.id);
        if (identity.domain) seenDomains.set(identity.domain, b.id);
        seenKeys.set(identity.nameKey, b.id);
      } catch (e) {
        if (e instanceof ConflictException) {
          const details = (e.getResponse() as { details?: { existingId?: string } }).details;
          result.duplicates.push({ name: parsed.data.name, existingId: details?.existingId ?? "", reason: "already exists" });
        } else result.errors.push({ row: r.row, message: (e as Error).message });
      }
    }
    return result;
  }

  async importCsv(text: string): Promise<ImportResult & { unknownHeaders: string[] }> {
    const parsed = parseBusinessCsv(text);
    const result = await this.importMany(parsed.rows, { source: "CSV" });
    result.errors.unshift(...parsed.errors);
    if (result.created) await this.activity.log("business.imported", `Imported ${result.created} business${result.created === 1 ? "" : "es"} from CSV`);
    return { ...result, unknownHeaders: parsed.unknownHeaders };
  }

  async exportCsv(q: Partial<BusinessListQuery>) {
    const items = await this.prisma.business.findMany({
      where: this.buildWhere(q),
      include: { sources: { select: { source: true } } },
      orderBy: { createdAt: "desc" },
      take: 10000,
    });
    return toCsv(
      items.map((b) => {
        const socials = (b.socialProfiles as Record<string, string> | null) ?? {};
        return { ...b, sources: [...new Set(b.sources.map((s) => s.source))], ...socials, createdAt: b.createdAt.toISOString(), lastAnalysedAt: b.lastAnalysedAt?.toISOString() };
      }),
      [
        { key: "name", header: "name" },
        { key: "websiteUrl", header: "website" },
        { key: "domain", header: "domain" },
        { key: "industry", header: "industry" },
        { key: "category", header: "category" },
        { key: "country", header: "country" },
        { key: "city", header: "city" },
        { key: "location", header: "location" },
        { key: "email", header: "email" },
        { key: "phone", header: "phone" },
        { key: "sourceUrl", header: "source url" },
        { key: "googleRating", header: "google rating" },
        { key: "googleReviewCount", header: "google reviews" },
        { key: "linkedin", header: "linkedin" },
        { key: "facebook", header: "facebook" },
        { key: "instagram", header: "instagram" },
        { key: "twitter", header: "twitter" },
        { key: "description", header: "description" },
        { key: "status", header: "status" },
        { key: "leadScore", header: "lead score" },
        { key: "leadPriority", header: "priority" },
        { key: "lastAnalysedAt", header: "last analysed" },
        { key: "sources", header: "sources" },
        { key: "createdAt", header: "added" },
      ],
    );
  }
}

/** Turns a validation issue on an imported row into plain words, e.g. "name is missing". */
function describeRowIssue(issue: { code: string; path: PropertyKey[]; message: string; input?: unknown; maximum?: unknown }) {
  const field = issue.path.map(String).join(".") || "row";
  if (issue.code === "invalid_type" && (issue.input === undefined || issue.input === null)) return `${field} is missing`;
  if (issue.code === "too_small") return `${field} is empty`;
  if (issue.code === "too_big" && issue.maximum !== undefined) return `${field} is too long (max ${String(issue.maximum)} characters)`;
  return `${field}: ${issue.message}`;
}
