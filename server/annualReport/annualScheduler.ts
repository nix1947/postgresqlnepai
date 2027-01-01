import cron, { type ScheduledTask } from 'node-cron';
import type { AnnualReportSuiteService } from './annualReportService.ts';

export const ANNUAL_REPORT_CRON = '30 6 * * *';
export const ANNUAL_REPORT_TIMEZONE = 'Asia/Kathmandu';

/**
 * Independent daily scheduler running at 06:30 AM Asia/Kathmandu.
 * Completely isolated from the existing quarterly processing scheduler.
 */
export class AnnualReportDailyScheduler {
  private task: ScheduledTask | null = null;
  private readonly service: AnnualReportSuiteService;

  constructor(service: AnnualReportSuiteService) {
    this.service = service;
  }

  public start(): void {
    if (this.task) return;
    this.task = cron.schedule(
      ANNUAL_REPORT_CRON,
      async () => {
        try {
          await this.service.runDiscoveryScan({ limit: 500, rateLimitMs: 350 });
        } catch (err) {
          this.service.logEvent({
            action: 'scheduled_scan_error',
            status: 'failed',
            message: err instanceof Error ? err.message : 'Scheduled daily scan failed',
          });
        }
      },
      { timezone: ANNUAL_REPORT_TIMEZONE }
    );
  }

  public stop(): void {
    if (this.task) {
      this.task.stop();
      this.task = null;
    }
  }

  public isRunning(): boolean {
    return this.task !== null;
  }
}
