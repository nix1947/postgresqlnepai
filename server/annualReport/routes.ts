import { Router } from 'express';
import fs from 'node:fs';
import type { AnnualScreenerPresetId, AnnualValuationAssumptions } from '../../src/types/annualReportSuite.ts';
import type { AnnualReportSuiteService } from './annualReportService.ts';

function parseNum(v: unknown): number | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function createAnnualAnalysisRouter(service: AnnualReportSuiteService): Router {
  const router = Router();

  router.get('/dashboard', (_req, res) => {
    try {
      res.json(service.getDashboardSummary());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Dashboard failed' });
    }
  });

  router.get('/availability', (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const sector = typeof req.query.sector === 'string' ? req.query.sector : 'ALL';
      const fiscalYear = typeof req.query.fiscalYear === 'string' ? req.query.fiscalYear : 'ALL';
      res.json({ rows: service.getAvailabilityMatrix({ search, sector, fiscalYear }) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Availability query failed' });
    }
  });

  router.get('/statements/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      res.json(service.getCompanyStatements(symbol));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Statements query failed' });
    }
  });

  router.get('/ratios/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      const { ratios } = service.recomputeAnalyticsForSymbol(symbol);
      res.json({ symbol, ratios });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Ratios calculation failed' });
    }
  });

  router.get('/valuation/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      const overrides: Partial<AnnualValuationAssumptions> = {
        discountRatePct: parseNum(req.query.discountRatePct),
        terminalGrowthPct: parseNum(req.query.terminalGrowthPct),
        projectionYears: parseNum(req.query.projectionYears),
        costOfEquityPct: parseNum(req.query.costOfEquityPct),
        payoutRatioPct: parseNum(req.query.payoutRatioPct),
      };
      const cleanOverrides = Object.fromEntries(
        Object.entries(overrides).filter(([, v]) => v !== undefined)
      ) as Partial<AnnualValuationAssumptions>;
      const { valuations } = service.recomputeAnalyticsForSymbol(symbol, cleanOverrides);
      res.json({ symbol, valuations });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Valuation failed' });
    }
  });

  router.get('/sector-comparison', (req, res) => {
    try {
      const sector = typeof req.query.sector === 'string' ? req.query.sector : 'ALL';
      res.json({ rows: service.getSectorComparison(sector) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sector comparison failed' });
    }
  });

  router.get('/historical/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      const stmts = service.getCompanyStatements(symbol);
      const { ratios, valuations } = service.recomputeAnalyticsForSymbol(symbol);
      res.json({
        symbol,
        sector: stmts.sector,
        statements: {
          balanceSheets: stmts.balanceSheets,
          incomeStatements: stmts.incomeStatements,
          cashFlows: stmts.cashFlows,
        },
        ratios,
        valuations,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Historical trend failed' });
    }
  });

  router.get('/screener', (req, res) => {
    try {
      const validPresets = new Set<AnnualScreenerPresetId>([
        'all',
        'undervalued',
        'growth',
        'compounders',
        'garp',
        'dividend',
        'turnaround',
        'safe_bs',
      ]);
      const rawPreset = typeof req.query.preset === 'string' ? req.query.preset : 'all';
      const preset: AnnualScreenerPresetId = validPresets.has(rawPreset as AnnualScreenerPresetId)
        ? (rawPreset as AnnualScreenerPresetId)
        : 'all';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const overrides: Partial<AnnualValuationAssumptions> = {
        discountRatePct: parseNum(req.query.discountRatePct),
        terminalGrowthPct: parseNum(req.query.terminalGrowthPct),
        projectionYears: parseNum(req.query.projectionYears),
        costOfEquityPct: parseNum(req.query.costOfEquityPct),
        payoutRatioPct: parseNum(req.query.payoutRatioPct),
      };
      const cleanOverrides = Object.fromEntries(
        Object.entries(overrides).filter(([, v]) => v !== undefined)
      ) as Partial<AnnualValuationAssumptions>;

      const data = service.getScreenerData(
        {
          preset,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          sector: typeof req.query.sector === 'string' ? req.query.sector : 'ALL',
          minYears: parseNum(req.query.minYears),
          minScore: parseNum(req.query.minScore),
          maxPe: parseNum(req.query.maxPe),
          maxPb: parseNum(req.query.maxPb),
          minRoe: parseNum(req.query.minRoe),
          minMos: parseNum(req.query.minMos),
          minPatCagr: parseNum(req.query.minPatCagr),
          minRevCagr: parseNum(req.query.minRevCagr),
          maxDebtToEquity: parseNum(req.query.maxDebtToEquity),
          minDivYield: parseNum(req.query.minDivYield),
          minConfidence: parseNum(req.query.minConfidence),
          hideDataReview: req.query.hideDataReview === 'true' || req.query.hideDataReview === '1',
          sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : 'totalScore',
          sortDir,
        },
        cleanOverrides
      );
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Screener failed' });
    }
  });

  router.get('/status', (_req, res) => {
    try {
      res.json(service.getMonitorStatus());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Status query failed' });
    }
  });

  router.get('/pdf/:documentId', (req, res) => {
    try {
      const id = String(req.params.documentId || '').trim();
      if (!/^[A-Za-z0-9_.-]{3,120}$/.test(id)) {
        res.status(400).json({ error: 'Invalid document ID' });
        return;
      }
      const pdfPath = service.getSafePdfPath(id);
      if (!pdfPath) {
        res.status(404).json({ error: 'Original PDF not found locally' });
        return;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline');
      fs.createReadStream(pdfPath).pipe(res);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to open PDF' });
    }
  });

  router.post('/sync-company-directory', async (_req, res) => {
    try {
      res.json(await service.syncCompanyDirectory());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Company sync failed' });
    }
  });

  router.post('/scan', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        limit?: number;
        symbols?: string[];
        fiscalYear?: string;
        fiscalYears?: string[];
      };
      const limit = Number.isFinite(body.limit) ? Number(body.limit) : 25;
      const symbols = Array.isArray(body.symbols)
        ? body.symbols.filter((s): s is string => typeof s === 'string').slice(0, 200)
        : undefined;
      const fiscalYear =
        typeof body.fiscalYear === 'string' && body.fiscalYear.trim() ? body.fiscalYear.trim() : undefined;
      const fiscalYears = Array.isArray(body.fiscalYears)
        ? body.fiscalYears.filter((f): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 15)
        : undefined;
      res.json(await service.runDiscoveryScan({ limit, symbols, fiscalYear, fiscalYears }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scan failed' });
    }
  });

  router.post('/recompute/:symbol', (req, res) => {
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      res.json(service.recomputeAnalyticsForSymbol(symbol));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Recompute failed' });
    }
  });

  router.post('/sync-missing', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        symbol?: string;
        fiscalYear?: string;
        pdfUrl?: string;
        title?: string;
        source?: string;
        publicationDate?: string | null;
      };
      const symbol = String(body.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) {
        res.status(400).json({ error: 'Invalid symbol' });
        return;
      }
      const result = await service.syncMissingForSymbolFy({
        symbol,
        fiscalYear: typeof body.fiscalYear === 'string' && body.fiscalYear.trim() ? body.fiscalYear.trim() : undefined,
        pdfUrl: typeof body.pdfUrl === 'string' && body.pdfUrl.trim() ? body.pdfUrl.trim() : undefined,
        title: typeof body.title === 'string' ? body.title.trim() : undefined,
        source: typeof body.source === 'string' ? body.source.trim() : undefined,
        publicationDate: typeof body.publicationDate === 'string' ? body.publicationDate.trim() : null,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Sync missing failed' });
    }
  });

  router.get('/export-tracker-csv', (_req, res) => {
    try {
      const csv = service.exportTrackerCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="NEPSE_Equity_Annual_Reports_Tracker.csv"');
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'CSV export failed' });
    }
  });

  router.post('/import-tracker-csv', async (req, res) => {
    try {
      const body = (req.body || {}) as { csvText?: string };
      const csvText = typeof body.csvText === 'string' ? body.csvText : '';
      if (!csvText.trim()) {
        res.status(400).json({ error: 'CSV content is empty' });
        return;
      }
      res.json(await service.importTrackerCsv(csvText));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'CSV import failed' });
    }
  });

  return router;
}
