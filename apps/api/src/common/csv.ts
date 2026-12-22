import Papa from "papaparse";
import type { BusinessCreateInput } from "@leadlens/shared";

/** Quotes every cell and neutralises spreadsheet formulas (CSV injection). */
export function toCsv(rows: Record<string, unknown>[], columns: { key: string; header: string }[]): string {
  const safe = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = Array.isArray(v) ? v.join("; ") : String(v);
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  };
  return Papa.unparse(
    {
      fields: columns.map((c) => c.header),
      data: rows.map((r) => columns.map((c) => safe(r[c.key]))),
    },
    { quotes: true },
  );
}

const HEADER_ALIASES: Record<string, keyof BusinessCreateInput | "linkedin" | "facebook" | "instagram" | "twitter"> = {
  name: "name",
  "business name": "name",
  company: "name",
  "company name": "name",
  organization: "name",
  organisation: "name",
  website: "websiteUrl",
  "website url": "websiteUrl",
  websiteurl: "websiteUrl",
  url: "websiteUrl",
  site: "websiteUrl",
  domain: "domain",
  industry: "industry",
  category: "category",
  "business category": "category",
  type: "category",
  country: "country",
  city: "city",
  town: "city",
  location: "location",
  address: "location",
  description: "description",
  about: "description",
  email: "email",
  "email address": "email",
  "public email": "email",
  phone: "phone",
  telephone: "phone",
  "phone number": "phone",
  tel: "phone",
  "source url": "sourceUrl",
  source: "sourceUrl",
  linkedin: "linkedin",
  facebook: "facebook",
  instagram: "instagram",
  twitter: "twitter",
  x: "twitter",
};

export interface CsvParseResult {
  rows: { row: number; data: BusinessCreateInput }[];
  unknownHeaders: string[];
  errors: { row: number; message: string }[];
}

export function parseBusinessCsv(text: string, maxRows = 2000): CsvParseResult {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase().replace(/[_-]+/g, " "),
  });
  const headers = parsed.meta.fields ?? [];
  const unknownHeaders = headers.filter((h) => !HEADER_ALIASES[h]);
  const errors = parsed.errors.slice(0, 20).map((e) => ({ row: (e.row ?? 0) + 2, message: e.message }));
  if (!headers.some((h) => HEADER_ALIASES[h] === "name")) {
    return { rows: [], unknownHeaders, errors: [{ row: 1, message: 'The CSV needs a "name" column (or "company" / "business name")' }] };
  }
  const rows: CsvParseResult["rows"] = [];
  parsed.data.slice(0, maxRows).forEach((raw, i) => {
    const data: Record<string, unknown> = {};
    const socials: Record<string, string> = {};
    for (const [header, value] of Object.entries(raw)) {
      const key = HEADER_ALIASES[header];
      const v = (value ?? "").trim();
      if (!key || !v) continue;
      if (key === "linkedin" || key === "facebook" || key === "instagram" || key === "twitter") {
        const url = /^https?:\/\//i.test(v) ? v : v.includes(".") ? `https://${v}` : null;
        if (url) socials[key] = url;
      }
      else data[key] = v;
    }
    if (Object.keys(socials).length) data.socialProfiles = socials;
    rows.push({ row: i + 2, data: data as BusinessCreateInput });
  });
  if (parsed.data.length > maxRows) errors.push({ row: maxRows + 2, message: `Only the first ${maxRows} rows were read` });
  return { rows, unknownHeaders, errors };
}
