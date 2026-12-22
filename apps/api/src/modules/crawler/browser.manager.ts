import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import fs from "node:fs";
import { chromium, type Browser } from "playwright";
import { env } from "../../config/env.js";

/**
 * Owns the single Playwright browser. Work is serialised through a mutex so only one
 * website is ever being inspected, and the browser is closed after each job to give
 * memory back to the machine.
 */
@Injectable()
export class BrowserManager implements OnModuleDestroy {
  private readonly logger = new Logger(BrowserManager.name);
  private chain: Promise<unknown> = Promise.resolve();
  private browser: Browser | null = null;

  /** Runs `fn` with exclusive use of a freshly launched browser, then closes it. */
  async withBrowser<T>(fn: (browser: Browser) => Promise<T>): Promise<T> {
    const run = async () => {
      this.browser = await this.launch();
      try {
        return await fn(this.browser);
      } finally {
        const b = this.browser;
        this.browser = null;
        await b?.close().catch(() => undefined);
      }
    };
    const result = this.chain.then(run, run);
    this.chain = result.catch(() => undefined);
    return result;
  }

  private launch() {
    return chromium.launch({
      headless: true,
      executablePath: env.playwrightExecutablePath,
      args: ["--disable-dev-shm-usage", "--disable-extensions", "--disable-background-networking", "--mute-audio"],
    });
  }

  /** Reports whether a browser binary is available, without launching it. */
  availability(): { available: boolean; executable: string | null; error: string | null } {
    try {
      const executable = env.playwrightExecutablePath ?? chromium.executablePath();
      const available = fs.existsSync(executable);
      return {
        available,
        executable,
        error: available ? null : "Browser not installed. Run: pnpm browsers:install (or set PLAYWRIGHT_EXECUTABLE_PATH)",
      };
    } catch (e) {
      return { available: false, executable: null, error: (e as Error).message };
    }
  }

  async onModuleDestroy() {
    await this.browser?.close().catch(() => undefined);
    this.logger.log("Browser closed");
  }
}
