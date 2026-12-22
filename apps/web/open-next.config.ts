import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Pages are client rendered, so the default cache is enough and no bucket is needed.
export default defineCloudflareConfig();
