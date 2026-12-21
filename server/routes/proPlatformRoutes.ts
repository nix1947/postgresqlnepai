import { Router } from 'express';
import type { AlertRuleType, ProPlatformService, SignalCallSource } from '../pro/proPlatformService.ts';
import { buildLongTrendCsv, type LongTrendReport } from '../tradeDesk/longTrendEngine.ts';

export function createProPlatformRouter(
  service: ProPlatformService,
  opts?: { getLongTrendReport?: () => LongTrendReport }
): Router {
  const router = Router();

  // ---- Track Record ----
  router.get('/track-record', (req, res) => {
    try {
      const source = typeof req.query.source === 'string' && req.query.source.trim() ? req.query.source.trim() : null;
      const limit = Number(req.query.limit ?? 100);
      res.json(service.getTrackRecordReport({ source, limit: Number.isFinite(limit) ? limit : 100 }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load track record' });
    }
  });

  router.post('/track-record', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const source = (String(body.source ?? 'manual') as SignalCallSource);
      const saved = service.recordSignalCall({
        symbol: String(body.symbol ?? ''),
        source,
        archetype: typeof body.archetype === 'string' ? body.archetype : null,
        verdict: typeof body.verdict === 'string' ? body.verdict : null,
        conviction: typeof body.conviction === 'number' ? body.conviction : null,
        entryPrice: typeof body.entryPrice === 'number' ? body.entryPrice : null,
        entryDate: typeof body.entryDate === 'string' ? body.entryDate : null,
        earlyScore: typeof body.earlyScore === 'number' ? body.earlyScore : null,
        confidenceScore: typeof body.confidenceScore === 'number' ? body.confidenceScore : null,
        notes: typeof body.notes === 'string' ? body.notes : null,
      });
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to log signal call' });
    }
  });

  router.post('/track-record/log-early-finder', (req, res) => {
    try {
      const limit = Number((req.body as { limit?: number } | undefined)?.limit ?? 5);
      res.json(service.logEarlyFinderTopPicks(Number.isFinite(limit) ? Math.max(1, Math.min(20, Math.round(limit))) : 5));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to log radar picks' });
    }
  });

  router.delete('/track-record/:id', (req, res) => {
    try {
      res.json({ deleted: service.deleteSignalCall(String(req.params.id || '')) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete call' });
    }
  });

  // ---- Smart Alerts & Inbox ----
  router.get('/alerts', (_req, res) => {
    try {
      const rules = service.listAlerts();
      const { events, unreadCount } = service.listAlertEvents(50);
      res.json({ rules, events, unreadCount });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load alerts' });
    }
  });

  router.post('/alerts', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rule = service.createAlert({
        symbol: typeof body.symbol === 'string' ? body.symbol : null,
        ruleType: String(body.ruleType ?? '') as AlertRuleType,
        threshold:
          typeof body.threshold === 'number' && Number.isFinite(body.threshold)
            ? body.threshold
            : body.threshold === '' || body.threshold === null || body.threshold === undefined
              ? null
              : Number(body.threshold),
        label: typeof body.label === 'string' ? body.label : null,
      });
      res.status(201).json(rule);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create alert rule' });
    }
  });

  router.patch('/alerts/:id', (req, res) => {
    try {
      const enabled = Boolean((req.body as { enabled?: boolean } | undefined)?.enabled);
      res.json({ updated: service.toggleAlert(String(req.params.id || ''), enabled) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update alert rule' });
    }
  });

  router.delete('/alerts/:id', (req, res) => {
    try {
      res.json({ deleted: service.deleteAlert(String(req.params.id || '')) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete alert rule' });
    }
  });

  router.post('/alerts/evaluate', (_req, res) => {
    try {
      const result = service.evaluateAlerts();
      const { events, unreadCount } = service.listAlertEvents(50);
      res.json({ ...result, events, unreadCount });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to evaluate alerts' });
    }
  });

  router.post('/alerts/events/read-all', (_req, res) => {
    try {
      res.json({ updated: service.markAllAlertEventsRead() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to mark alerts read' });
    }
  });

  router.post('/alerts/events/:id/read', (req, res) => {
    try {
      res.json({ updated: service.markAlertEventRead(String(req.params.id || '')) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to mark alert read' });
    }
  });

  // ---- Historical Valuation Snapshots ----
  router.post('/snapshots/capture', (_req, res) => {
    try {
      res.json(service.captureDailyValuationSnapshot());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to capture snapshot' });
    }
  });

  router.get('/valuation-history/:symbol', (req, res) => {
    try {
      const sym = String(req.params.symbol || '').trim().toUpperCase();
      const limit = Number(req.query.limit ?? 60);
      res.json({
        symbol: sym,
        points: service.getSymbolValuationHistory(sym, Number.isFinite(limit) ? limit : 60),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load valuation history' });
    }
  });

  // ---- Saved Filter Presets ----
  router.get('/presets', (req, res) => {
    try {
      const scope = typeof req.query.scope === 'string' ? req.query.scope : null;
      res.json({ presets: service.listPresets(scope) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load presets' });
    }
  });

  router.post('/presets', (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        name?: string;
        scope?: string;
        filters?: Record<string, unknown>;
      };
      res.status(201).json(
        service.createPreset({
          name: String(body.name ?? ''),
          scope: String(body.scope ?? 'early_finder'),
          filters: body.filters && typeof body.filters === 'object' ? body.filters : {},
        })
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create preset' });
    }
  });

  router.delete('/presets/:id', (req, res) => {
    try {
      res.json({ deleted: service.deletePreset(String(req.params.id || '')) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete preset' });
    }
  });

  // ---- CSV Exports ----
  router.get('/export/early-finder.csv', (req, res) => {
    try {
      const archetype = typeof req.query.archetype === 'string' && req.query.archetype.trim() ? req.query.archetype.trim() : null;
      const sector = typeof req.query.sector === 'string' && req.query.sector.trim() ? req.query.sector.trim() : null;
      const minConfRaw = Number(req.query.minConfidence ?? 0);
      const csv = service.buildEarlyFinderCsv({
        archetype,
        sector,
        minConfidence: Number.isFinite(minConfRaw) ? minConfRaw : 0,
        limit: 50,
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nepse-early-finder.csv"');
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export CSV' });
    }
  });

  router.get('/export/track-record.csv', (_req, res) => {
    try {
      const csv = service.buildTrackRecordCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nepse-track-record.csv"');
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export track record CSV' });
    }
  });

  // ---- Long-Trend Catcher (Weinstein Stage 2 + RS + VCP + Chandelier) ----
  const filterAndSortLongTrend = (base: LongTrendReport, q: Record<string, unknown>) => {
    const stageFilter = typeof q.stage === 'string' && q.stage.trim() ? q.stage.trim() : null;
    const archetypeFilter = typeof q.archetype === 'string' && q.archetype.trim() ? q.archetype.trim() : null;
    const sectorFilter = typeof q.sector === 'string' && q.sector.trim() ? q.sector.trim() : null;
    const symbolsParam =
      typeof q.symbols === 'string' && q.symbols.trim()
        ? q.symbols
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter((s) => /^[A-Z0-9]{1,16}$/.test(s))
        : [];
    const minScore = Number(q.minScore ?? 0);
    const minRs = Number(q.minRs ?? 0);
    const minUpside = Number(q.minUpside ?? 0);
    const maxRisk = Number(q.maxRisk ?? 0);
    const minRr20 = Number(q.minRr20 ?? 0);
    const maxPerSector = Number(q.maxPerSector ?? 0);
    const setupTier = typeof q.setupTier === 'string' && q.setupTier.trim() ? q.setupTier.trim() : null;
    const onlyClean = q.onlyClean === 'true' || q.onlyClean === '1';
    const onlyPocketPivot = q.onlyPocketPivot === 'true' || q.onlyPocketPivot === '1';
    const onlyIgnition = q.onlyIgnition === 'true' || q.onlyIgnition === '1';
    const sortBy = typeof q.sortBy === 'string' ? q.sortBy : 'bigMoveScore';
    const limit = Number(q.limit ?? 150);

    let list = base.candidates;
    if (symbolsParam.length > 0) {
      const allow = new Set(symbolsParam);
      list = list.filter((c) => allow.has(c.symbol.toUpperCase()));
    } else {
      if (setupTier === 'actionable_20') {
        list = list.filter(
          (c) =>
            c.swingOpportunity.tier !== 'Small Move (<20%)' &&
            c.swingOpportunity.tier !== 'Extended / Avoid'
        );
      } else if (setupTier === 'blue_sky') {
        list = list.filter(
          (c) =>
            c.swingOpportunity.isBlueSky &&
            c.swingOpportunity.tier !== 'Extended / Avoid'
        );
      } else if (setupTier && setupTier !== 'all') {
        list = list.filter((c) => c.swingOpportunity.tier === setupTier);
      }
      if (stageFilter === 'stage2_actionable') {
        list = list.filter(
          (c) =>
            c.stage === 'Stage 2A: Early Breakout' ||
            c.stage === 'Stage 2B: Trend Leader' ||
            c.stage === 'Stage 2C: Support Pullback'
        );
      } else if (stageFilter === 'bull_run_ready') {
        list = list.filter(
          (c) =>
            c.bullRun.archetype === 'Momentum Ignition' ||
            c.bullRun.archetype === 'Fresh Pivot Breakout' ||
            c.bullRun.archetype === 'Coiling Squeeze' ||
            c.bullRun.archetype === 'Pullback Bounce' ||
            c.bullRun.archetype === 'Steady Compounder'
        );
      } else if (stageFilter && stageFilter !== 'all') {
        list = list.filter((c) => c.stage === stageFilter);
      }
      if (archetypeFilter && archetypeFilter !== 'all') {
        list = list.filter((c) => c.bullRun.archetype === archetypeFilter);
      }
      if (sectorFilter && sectorFilter !== 'all') {
        list = list.filter((c) => c.sector.toLowerCase() === sectorFilter.toLowerCase());
      }
      if (Number.isFinite(minScore) && minScore > 0) {
        list = list.filter((c) => c.trendScore >= minScore || c.swingOpportunity.bigMoveScore >= minScore);
      }
      if (Number.isFinite(minRs) && minRs > 0) {
        list = list.filter((c) => c.rsRank >= minRs);
      }
      if (Number.isFinite(minUpside) && minUpside > 0) {
        list = list.filter((c) => c.swingOpportunity.projectedUpsidePct >= minUpside);
      }
      if (Number.isFinite(maxRisk) && maxRisk > 0) {
        list = list.filter((c) => c.tradePlan.stopRiskPct <= maxRisk);
      }
      if (Number.isFinite(minRr20) && minRr20 > 0) {
        list = list.filter((c) => c.swingOpportunity.rrTo20Pct >= minRr20);
      }
      if (onlyClean) {
        list = list.filter((c) => !c.flags.illiquid && !c.flags.lockInOverhang && !c.flags.accumulatedLoss);
      }
      if (onlyPocketPivot) {
        list = list.filter((c) => c.bullRun.pocketPivot);
      }
      if (onlyIgnition) {
        list = list.filter((c) => c.bullRun.archetype === 'Momentum Ignition' || c.bullRun.nearUpperCircuit);
      }
    }

    list = [...list].sort((a, b) => {
      switch (sortBy) {
        case 'bigMoveScore':
          return (
            b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore ||
            b.swingOpportunity.projectedUpsidePct - a.swingOpportunity.projectedUpsidePct
          );
        case 'projectedUpside':
          return (
            b.swingOpportunity.projectedUpsidePct - a.swingOpportunity.projectedUpsidePct ||
            b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore
          );
        case 'rrTo20':
          return (
            b.swingOpportunity.rrTo20Pct - a.swingOpportunity.rrTo20Pct ||
            b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore
          );
        case 'adr':
          return (
            b.swingOpportunity.adr14Pct - a.swingOpportunity.adr14Pct ||
            b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore
          );
        case 'fastest20':
          return (
            a.swingOpportunity.estSessionsTo20Pct - b.swingOpportunity.estSessionsTo20Pct ||
            b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore
          );
        case 'bullRunScore':
          return b.bullRun.bullRunScore - a.bullRun.bullRunScore || b.trendScore - a.trendScore;
        case 'rsRank':
          return b.rsRank - a.rsRank || b.bullRun.bullRunScore - a.bullRun.bullRunScore;
        case 'adx':
          return (b.metrics.adx14 ?? -1) - (a.metrics.adx14 ?? -1);
        case 'vcp':
          return (a.metrics.vcpRatio ?? 99) - (b.metrics.vcpRatio ?? 99);
        case 'rangeTightness':
          return (a.bullRun.rangeTightness10dPct ?? 999) - (b.bullRun.rangeTightness10dPct ?? 999);
        case 'closeLocation':
          return b.bullRun.closeLocationPct - a.bullRun.closeLocationPct || b.changePct - a.changePct;
        case 'upDownVol':
          return (b.metrics.upDownVolRatio20 ?? -1) - (a.metrics.upDownVolRatio20 ?? -1);
        case 'return5d':
          return (b.bullRun.momentumBurst5dPct ?? -999) - (a.bullRun.momentumBurst5dPct ?? -999);
        case 'return20d':
          return (b.metrics.return20dPct ?? -999) - (a.metrics.return20dPct ?? -999);
        case 'return60d':
          return (b.metrics.return60dPct ?? -999) - (a.metrics.return60dPct ?? -999);
        case 'extension':
          return Math.abs(a.metrics.extensionEma20Pct ?? 999) - Math.abs(b.metrics.extensionEma20Pct ?? 999);
        default:
          return b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore || b.trendScore - a.trendScore;
      }
    });

    const filteredCount = list.length;
    const rawSectorMix: Record<string, number> = {};
    for (const c of list) {
      rawSectorMix[c.sector] = (rawSectorMix[c.sector] || 0) + 1;
    }

    if (symbolsParam.length === 0 && Number.isFinite(maxPerSector) && maxPerSector >= 1) {
      const seen = new Map<string, number>();
      const cap = Math.floor(maxPerSector);
      list = list.filter((c) => {
        const cur = seen.get(c.sector) ?? 0;
        if (cur >= cap) return false;
        seen.set(c.sector, cur + 1);
        return true;
      });
    }

    const capped = list.slice(0, Number.isFinite(limit) ? Math.max(10, Math.min(350, Math.round(limit))) : 150);
    return { capped, filteredCount, rawSectorMix, diversifiedApplied: Number.isFinite(maxPerSector) && maxPerSector >= 1 };
  };

  router.get('/long-trend', (req, res) => {
    try {
      if (!opts?.getLongTrendReport) {
        res.status(501).json({ error: 'Long-trend engine not configured' });
        return;
      }
      const base = opts.getLongTrendReport();
      const { capped, filteredCount, rawSectorMix, diversifiedApplied } = filterAndSortLongTrend(
        base,
        req.query as Record<string, unknown>
      );
      res.json({
        ...base,
        filteredCount,
        sectorMix: rawSectorMix,
        diversifiedApplied,
        candidates: capped,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute long-trend report' });
    }
  });

  router.get('/export/long-trend.csv', (req, res) => {
    try {
      if (!opts?.getLongTrendReport) {
        res.status(501).json({ error: 'Long-trend engine not configured' });
        return;
      }
      const base = opts.getLongTrendReport();
      const hasQueryFilters = Object.keys(req.query).length > 0;
      const reportToExport: LongTrendReport = hasQueryFilters
        ? { ...base, candidates: filterAndSortLongTrend(base, req.query as Record<string, unknown>).capped }
        : base;
      const csv = buildLongTrendCsv(reportToExport);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nepse-long-trend.csv"');
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export long-trend CSV' });
    }
  });

  return router;
}
