import type { SocialProfiles } from "@leadlens/shared";
import { Mail, MapPin, Phone, Share2, Star } from "lucide-react";
import type { ReactNode } from "react";

const SOCIAL_LABELS: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  twitter: "X / Twitter",
  youtube: "YouTube",
  tiktok: "TikTok",
};

function isGoogleMaps(url: string) {
  try {
    const u = new URL(url);
    return /(^|\.)google\.[a-z.]+$/.test(u.hostname) || u.hostname === "maps.app.goo.gl";
  } catch {
    return false;
  }
}

function IconLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  const external = href.startsWith("http");
  return (
    <a
      href={href}
      title={label}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
      className="inline-flex size-7 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary [&_svg]:size-3.5"
    >
      {children}
    </a>
  );
}

/** Ways to reach a business: phone, email, its Google Maps page and social profiles. */
export function ContactLinks({
  name,
  phone,
  email,
  sourceUrl,
  socialProfiles,
}: {
  name: string;
  phone: string | null;
  email: string | null;
  sourceUrl: string | null;
  socialProfiles: SocialProfiles | null;
}) {
  const maps = sourceUrl && isGoogleMaps(sourceUrl) ? sourceUrl : null;
  const socials = Object.entries(socialProfiles ?? {}).filter(([, url]) => !!url) as [string, string][];
  if (!phone && !email && !maps && socials.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {phone && (
        <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} title={`Call ${name}`} className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-xs text-brand-text-2 hover:text-primary">
          <Phone className="size-3 shrink-0" aria-hidden /> {phone}
        </a>
      )}
      {email && (
        <IconLink href={`mailto:${email}`} label={`Email ${email}`}>
          <Mail />
        </IconLink>
      )}
      {maps && (
        <IconLink href={maps} label={`${name} on Google Maps`}>
          <MapPin />
        </IconLink>
      )}
      {socials.map(([network, url]) => (
        <IconLink key={network} href={url} label={`${name} on ${SOCIAL_LABELS[network] ?? network}`}>
          <Share2 />
        </IconLink>
      ))}
    </div>
  );
}

/** Google Maps star rating, e.g. "★ 4.8 (94)". Links to the Maps page when there is one. */
export function GoogleRating({ rating, reviewCount, mapsUrl }: { rating: number | null; reviewCount: number | null; mapsUrl?: string | null }) {
  if (rating == null) return <span className="text-xs text-muted-foreground">—</span>;
  const label = `Rated ${rating.toFixed(1)} out of 5 on Google${reviewCount != null ? ` from ${reviewCount.toLocaleString("en-GB")} reviews` : ""}`;
  const body = (
    <>
      <Star className="size-3 fill-current text-warn" aria-hidden />
      <span className="font-semibold text-foreground">{rating.toFixed(1)}</span>
      {reviewCount != null && <span className="text-muted-foreground">({reviewCount.toLocaleString("en-GB")})</span>}
    </>
  );
  return mapsUrl && isGoogleMaps(mapsUrl) ? (
    <a href={mapsUrl} target="_blank" rel="noreferrer noopener" title={label} aria-label={label} className="inline-flex items-center gap-1 whitespace-nowrap text-xs hover:text-primary">
      {body}
    </a>
  ) : (
    <span title={label} aria-label={label} className="inline-flex items-center gap-1 whitespace-nowrap text-xs">
      {body}
    </span>
  );
}
