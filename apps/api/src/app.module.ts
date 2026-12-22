import { Global, Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { ActivityService } from "./common/activity.service.js";
import { AllExceptionsFilter } from "./common/http-exception.filter.js";
import { PrismaService } from "./common/prisma.service.js";
import { StorageService } from "./common/storage.service.js";
import { AnalysisController } from "./modules/analysis/analysis.controller.js";
import { AnalysisPipeline } from "./modules/analysis/analysis-pipeline.service.js";
import { AnalysisService } from "./modules/analysis/analysis.service.js";
import { AiAnalysisService } from "./modules/analysis/ai-analysis.service.js";
import { BusinessesController } from "./modules/businesses/businesses.controller.js";
import { BusinessesService } from "./modules/businesses/businesses.service.js";
import { BrowserManager } from "./modules/crawler/browser.manager.js";
import { CrawlerService } from "./modules/crawler/crawler.service.js";
import { DashboardController } from "./modules/dashboard/dashboard.controller.js";
import { DISCOVERY_PROVIDERS } from "./modules/discovery/discovery-provider.js";
import { DiscoveryController } from "./modules/discovery/discovery.controller.js";
import { DiscoveryService } from "./modules/discovery/discovery.service.js";
import { GooglePlacesDiscoveryProvider } from "./modules/discovery/google-places.provider.js";
import { HunterDiscoveryProvider } from "./modules/discovery/hunter.provider.js";
import { AnthropicService, CLAUDE_CLIENT_FACTORY } from "./modules/integrations/anthropic.service.js";
import { GOOGLE_PLACES_FETCH, GooglePlacesClient } from "./modules/integrations/google-places.client.js";
import { HUNTER_FETCH, HunterClient } from "./modules/integrations/hunter.client.js";
import { IntegrationsController } from "./modules/integrations/integrations.controller.js";
import { JobWorker } from "./modules/jobs/job-worker.service.js";
import { JobsController } from "./modules/jobs/jobs.controller.js";
import { JobsService } from "./modules/jobs/jobs.service.js";
import { LeadsController } from "./modules/leads/leads.controller.js";
import { LeadsService } from "./modules/leads/leads.service.js";
import { OpportunitiesController } from "./modules/opportunities/opportunities.controller.js";
import { OutreachController } from "./modules/outreach/outreach.controller.js";
import { OutreachService } from "./modules/outreach/outreach.service.js";
import { ReportsController } from "./modules/reports/reports.controller.js";
import { ReportsService } from "./modules/reports/reports.service.js";
import { SettingsController } from "./modules/settings/settings.controller.js";
import { SettingsService } from "./modules/settings/settings.service.js";

/** Infrastructure shared by every feature: database, settings, storage, integrations, browser. */
@Global()
@Module({
  providers: [
    PrismaService,
    SettingsService,
    StorageService,
    ActivityService,
    AnthropicService,
    HunterClient,
    GooglePlacesClient,
    BrowserManager,
    CrawlerService,
    JobsService,
    // Swappable in tests: null means "use the real SDK client / global fetch".
    { provide: CLAUDE_CLIENT_FACTORY, useValue: null },
    { provide: HUNTER_FETCH, useValue: null },
    { provide: GOOGLE_PLACES_FETCH, useValue: null },
  ],
  exports: [PrismaService, SettingsService, StorageService, ActivityService, AnthropicService, HunterClient, GooglePlacesClient, BrowserManager, CrawlerService, JobsService],
})
export class CoreModule {}

@Module({ controllers: [BusinessesController], providers: [BusinessesService], exports: [BusinessesService] })
export class BusinessesModule {}

@Module({
  imports: [BusinessesModule],
  controllers: [DiscoveryController],
  providers: [
    DiscoveryService,
    HunterDiscoveryProvider,
    GooglePlacesDiscoveryProvider,
    // Register more discovery providers here.
    {
      provide: DISCOVERY_PROVIDERS,
      useFactory: (hunter: HunterDiscoveryProvider, google: GooglePlacesDiscoveryProvider) => [hunter, google],
      inject: [HunterDiscoveryProvider, GooglePlacesDiscoveryProvider],
    },
  ],
})
export class DiscoveryModule {}

@Module({ controllers: [AnalysisController, JobsController], providers: [AnalysisService, AiAnalysisService, AnalysisPipeline, JobWorker], exports: [AnalysisService] })
export class AnalysisModule {}

@Module({ imports: [BusinessesModule], controllers: [LeadsController, OpportunitiesController], providers: [LeadsService] })
export class LeadsModule {}

@Module({ controllers: [OutreachController], providers: [OutreachService] })
export class OutreachModule {}

@Module({ imports: [AnalysisModule, BusinessesModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}

@Module({ controllers: [DashboardController, SettingsController, IntegrationsController] })
export class SystemModule {}

@Module({
  imports: [CoreModule, BusinessesModule, DiscoveryModule, AnalysisModule, LeadsModule, OutreachModule, ReportsModule, SystemModule],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
