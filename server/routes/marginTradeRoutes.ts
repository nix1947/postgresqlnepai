import { Router } from 'express';
import type { MarginTradeService } from '../margin/marginTradeService.ts';

export function createMarginTradeRouter(
  service: MarginTradeService,
  opts?: { onAfterCollect?: () => void }
): Router {
  const router = Router();

  router.get('/summary', (req, res) => {
    try {
      const date =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
          ? req.query.date.trim()
          : undefined;
      const fromDate =
        typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate.trim())
          ? req.query.fromDate.trim()
          : undefined;
      const toDate =
        typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate.trim())
          ? req.query.toDate.trim()
          : undefined;
      const report = service.getSummaryReport({ date, fromDate, toDate });

      const regimeFilter = typeof req.query.regime === 'string' && req.query.regime.trim() ? req.query.regime.trim() : null;
      const sectorFilter = typeof req.query.sector === 'string' && req.query.sector.trim() ? req.query.sector.trim() : null;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const onlyActive = req.query.onlyActive === 'true' || req.query.onlyActive === '1';
      const onlyEligible = req.query.onlyEligible === 'true' || req.query.onlyEligible === '1';
      const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'amountInvested';

      let list = report.stocks;
      if (onlyActive) list = list.filter((s) => s.isActiveLatest);
      if (onlyEligible) list = list.filter((s) => s.isEligible);
      if (regimeFilter && regimeFilter !== 'all') {
        list = list.filter((s) => s.regime === regimeFilter);
      }
      if (sectorFilter && sectorFilter !== 'all') {
        list = list.filter((s) => s.sector.toLowerCase() === sectorFilter.toLowerCase());
      }
      if (search) {
        list = list.filter(
          (s) =>
            s.symbol.toLowerCase().includes(search) ||
            s.companyName.toLowerCase().includes(search) ||
            s.sector.toLowerCase().includes(search)
        );
      }

      list = [...list].sort((a, b) => {
        switch (sortBy) {
          case 'opportunity':
            return b.marginOpportunityScore - a.marginOpportunityScore || b.amountInvested - a.amountInvested;
          case 'risk':
            return b.marginRiskScore - a.marginRiskScore || b.amountInvested - a.amountInvested;
          case 'turnoverShare':
            return (b.marginTurnoverSharePct ?? -1) - (a.marginTurnoverSharePct ?? -1);
          case 'surge':
            return (b.leverageSurgeRatio ?? -1) - (a.leverageSurgeRatio ?? -1);
          case 'pnl5d':
            return (a.estMarginPnl5dPct ?? 999) - (b.estMarginPnl5dPct ?? 999);
          case 'streak':
            return b.streakDays - a.streakDays || b.amountInvested - a.amountInvested;
          default:
            return (
              Number(b.isActiveLatest) - Number(a.isActiveLatest) ||
              b.amountInvested - a.amountInvested ||
              b.marginOpportunityScore - a.marginOpportunityScore
            );
        }
      });

      res.json({ ...report, stocks: list });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute margin trades report',
      });
    }
  });

  router.get('/badges', (_req, res) => {
    try {
      const report = service.getSummaryReport();
      res.json({
        latestDate: report.latestDate,
        marketLeverageRegime: report.kpis.marketLeverageRegime,
        badgeMap: report.badgeMap,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load margin badges',
      });
    }
  });

  router.get('/history/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,24}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      const limit = Number(req.query.limit ?? 90);
      const fromDate =
        typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate.trim())
          ? req.query.fromDate.trim()
          : undefined;
      const toDate =
        typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate.trim())
          ? req.query.toDate.trim()
          : undefined;
      let points = service.getSymbolHistory(symbol, Number.isFinite(limit) ? limit : 90);
      if (fromDate || toDate) {
        const lo = fromDate && toDate && fromDate > toDate ? toDate : fromDate;
        const hi = fromDate && toDate && fromDate > toDate ? fromDate : toDate;
        points = points.filter((p) => (!lo || p.businessDate >= lo) && (!hi || p.businessDate <= hi));
      }
      res.json({ symbol, points });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load symbol margin history',
      });
    }
  });

  router.get('/market-history', (req, res) => {
    try {
      const limit = Number(req.query.limit ?? 60);
      res.json({
        points: service.getMarketHistory(Number.isFinite(limit) ? limit : 60),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load margin market history',
      });
    }
  });

  router.get('/logs', (req, res) => {
    try {
      const limit = Number(req.query.limit ?? 30);
      res.json({ logs: service.listCollectionLogs(Number.isFinite(limit) ? limit : 30) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load margin collection logs',
      });
    }
  });

  router.post('/collect', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        date?: string;
        backfillDays?: number;
        force?: boolean;
        writeCsv?: boolean;
      };
      const cleanDate =
        typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
          ? body.date.trim()
          : undefined;

      if (typeof body.backfillDays === 'number' && Number.isFinite(body.backfillDays) && body.backfillDays > 0) {
        const result = await service.backfillRecentSessions({
          days: Math.min(30, Math.max(1, Math.round(body.backfillDays))),
          trigger: 'manual_backfill',
          force: Boolean(body.force),
          writeCsv: body.writeCsv !== false,
        });
        opts?.onAfterCollect?.();
        res.json({ mode: 'backfill', ...result });
        return;
      }

      const outcome = await service.collectFromOfficialNepse({
        businessDate: cleanDate,
        trigger: 'manual',
        force: body.force ?? true,
        writeCsv: body.writeCsv !== false,
      });
      opts?.onAfterCollect?.();
      res.json({ mode: 'single', ...outcome });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to collect margin trades',
      });
    }
  });

  router.get('/export.csv', (req, res) => {
    try {
      const date =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
          ? req.query.date.trim()
          : undefined;
      const fromDate =
        typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate.trim())
          ? req.query.fromDate.trim()
          : undefined;
      const toDate =
        typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate.trim())
          ? req.query.toDate.trim()
          : undefined;
      const report = service.getSummaryReport({ date, fromDate, toDate });
      const csv = service.buildCsvExport(report);
      const fname = report.rangeMode && report.fromDate && report.toDate
        ? `nepse-margin-trades-${report.fromDate}-to-${report.toDate}.csv`
        : `nepse-margin-trades-${report.latestDate ?? 'latest'}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export margin CSV',
      });
    }
  });

  return router;
}
