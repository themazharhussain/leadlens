import type { DiscoveredBusiness, DiscoveryProviderInfo, DiscoverySearch, DiscoverySource } from "@leadlens/shared";

/**
 * A source of real business records. Add a provider by implementing this interface and
 * registering it in DiscoveryModule (see docs/API_INTEGRATIONS.md). Providers must return only
 * records that came from the source; they never invent businesses.
 */
export interface DiscoveryProvider {
  readonly info: Omit<DiscoveryProviderInfo, "configured">;
  /** Which BusinessSource value imported records are saved with. */
  readonly source: DiscoverySource;
  isConfigured(): boolean;
  search(query: DiscoverySearch): Promise<{ businesses: DiscoveredBusiness[]; total: number; notes: string[] }>;
  /** Optional: fills in details for one record before it is saved. Returns notes on what failed. */
  enrich?(business: DiscoveredBusiness): Promise<{ business: DiscoveredBusiness; notes: string[] }>;
  /** Optional: how much of a paid monthly allowance has been used. */
  usage?(): Promise<{ used: number; limit: number; period: string }>;
}

export const DISCOVERY_PROVIDERS = Symbol("DISCOVERY_PROVIDERS");
