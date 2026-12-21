import type { SqliteDatabase } from '../sqliteAdapter.ts';
import {
  deterministicId,
  validateAgmHistory,
  validateAnnualReport,
  validateAuctionHistory,
  validateCompanyProfile,
  validateCorporateAnnouncement,
  validateDividendHistory,
  validateFinancialStatementLine,
  validateMacroIndicator,
  validateResearchAnalytic,
  validateRightShareHistory,
  type AgmHistoryInput,
  type AnnualReportInput,
  type AuctionHistoryInput,
  type CompanyProfileInput,
  type CorporateAnnouncementInput,
  type DataQualityIssue,
  type DividendHistoryInput,
  type FinancialLineInput,
  type MacroIndicatorInput,
  type ResearchAnalyticInput,
  type RightShareHistoryInput,
} from '../dataQualityValidator.ts';

export class ConsolidatedDataRepository {
  private readonly db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.db = db;
  }

  logQualityIssues(issues: DataQualityIssue[]): void {
    if (issues.length === 0 || this.db.isReadOnly()) return;
    const now = new Date().toISOString();
    this.db.transaction(() => {
      for (const issue of issues) {
        const id = deterministicId([issue.dataset, issue.recordKey, issue.ruleCode, now]);
        this.db.run(
          `INSERT INTO data_quality_logs (id, dataset, record_key, severity, rule_code, message, source_website, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO NOTHING`,
          [
            id,
            issue.dataset,
            issue.recordKey,
            issue.severity,
            issue.ruleCode,
            issue.message,
            issue.sourceWebsite ?? null,
            now,
          ]
        );
      }
    });
  }

  upsertCompanyProfile(input: CompanyProfileInput): boolean {
    const outcome = validateCompanyProfile(input);
    if (outcome.issues.length > 0) this.logQualityIssues(outcome.issues);
    if (!outcome.valid || !outcome.sanitized || this.db.isReadOnly()) return false;
    const s = outcome.sanitized;

    this.db.run(
      `INSERT INTO company_profiles (
        symbol, company_name, sector, sector_group, industry, business_overview,
        company_id, paid_up_capital_npr, listed_shares, face_value,
        promoter_pct, public_pct, promoter_shares, public_shares,
        registrar, website, email, phone, address, listing_date,
        source_website, source_url, collected_at, updated_at,
        validation_status, source_priority, profile_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol) DO UPDATE SET
        company_name = CASE WHEN excluded.source_priority >= company_profiles.source_priority AND length(excluded.company_name) > 0 THEN excluded.company_name ELSE company_profiles.company_name END,
        sector = CASE WHEN excluded.sector != 'Other' THEN excluded.sector ELSE company_profiles.sector END,
        sector_group = CASE WHEN excluded.sector_group != 'Other' THEN excluded.sector_group ELSE company_profiles.sector_group END,
        industry = COALESCE(excluded.industry, company_profiles.industry),
        business_overview = COALESCE(excluded.business_overview, company_profiles.business_overview),
        company_id = COALESCE(excluded.company_id, company_profiles.company_id),
        paid_up_capital_npr = CASE WHEN excluded.source_priority >= company_profiles.source_priority THEN COALESCE(excluded.paid_up_capital_npr, company_profiles.paid_up_capital_npr) ELSE COALESCE(company_profiles.paid_up_capital_npr, excluded.paid_up_capital_npr) END,
        listed_shares = CASE WHEN excluded.source_priority >= company_profiles.source_priority THEN COALESCE(excluded.listed_shares, company_profiles.listed_shares) ELSE COALESCE(company_profiles.listed_shares, excluded.listed_shares) END,
        face_value = COALESCE(excluded.face_value, company_profiles.face_value),
        promoter_pct = COALESCE(excluded.promoter_pct, company_profiles.promoter_pct),
        public_pct = COALESCE(excluded.public_pct, company_profiles.public_pct),
        promoter_shares = COALESCE(excluded.promoter_shares, company_profiles.promoter_shares),
        public_shares = COALESCE(excluded.public_shares, company_profiles.public_shares),
        registrar = COALESCE(excluded.registrar, company_profiles.registrar),
        website = COALESCE(excluded.website, company_profiles.website),
        email = COALESCE(excluded.email, company_profiles.email),
        phone = COALESCE(excluded.phone, company_profiles.phone),
        address = COALESCE(excluded.address, company_profiles.address),
        listing_date = COALESCE(excluded.listing_date, company_profiles.listing_date),
        source_website = CASE WHEN excluded.source_priority >= company_profiles.source_priority THEN excluded.source_website ELSE company_profiles.source_website END,
        source_url = COALESCE(excluded.source_url, company_profiles.source_url),
        updated_at = excluded.updated_at,
        validation_status = excluded.validation_status,
        source_priority = MAX(company_profiles.source_priority, excluded.source_priority),
        profile_json = CASE WHEN length(excluded.profile_json) > 2 THEN excluded.profile_json ELSE company_profiles.profile_json END`,
      [
        s.symbol,
        s.companyName,
        s.sector,
        s.sectorGroup,
        s.industry,
        s.businessOverview,
        s.companyId,
        s.paidUpCapitalNpr,
        s.listedShares,
        s.faceValue,
        s.promoterPct,
        s.publicPct,
        s.promoterShares,
        s.publicShares,
        s.registrar,
        s.website,
        s.email,
        s.phone,
        s.address,
        s.listingDate,
        s.sourceWebsite,
        s.sourceUrl,
        s.collectedAt,
        s.updatedAt,
        s.validationStatus,
        s.sourcePriority,
        s.profileJson,
      ]
    );
    return true;
  }

  upsertFinancialStatementLines(lines: FinancialLineInput[]): number {
    if (lines.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of lines) {
        const outcome = validateFinancialStatementLine(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO financial_statement_lines (
            id, symbol, statement_type, section, particulars, fiscal_year, quarter,
            period_label, sort_key, raw_value, numeric_value, unit,
            source_website, source_url, source_priority, reporting_date,
            collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, statement_type, section, particulars, fiscal_year, quarter) DO UPDATE SET
            period_label = excluded.period_label,
            sort_key = excluded.sort_key,
            raw_value = CASE WHEN excluded.source_priority >= financial_statement_lines.source_priority THEN COALESCE(excluded.raw_value, financial_statement_lines.raw_value) ELSE COALESCE(financial_statement_lines.raw_value, excluded.raw_value) END,
            numeric_value = CASE WHEN excluded.source_priority >= financial_statement_lines.source_priority THEN COALESCE(excluded.numeric_value, financial_statement_lines.numeric_value) ELSE COALESCE(financial_statement_lines.numeric_value, excluded.numeric_value) END,
            unit = COALESCE(excluded.unit, financial_statement_lines.unit),
            source_website = CASE WHEN excluded.source_priority >= financial_statement_lines.source_priority THEN excluded.source_website ELSE financial_statement_lines.source_website END,
            source_url = COALESCE(excluded.source_url, financial_statement_lines.source_url),
            source_priority = MAX(financial_statement_lines.source_priority, excluded.source_priority),
            reporting_date = COALESCE(excluded.reporting_date, financial_statement_lines.reporting_date),
            updated_at = excluded.updated_at,
            validation_status = excluded.validation_status`,
          [
            s.id,
            s.symbol,
            s.statementType,
            s.section,
            s.particulars,
            s.fiscalYear,
            s.quarter,
            s.periodLabel,
            s.sortKey,
            s.rawValue,
            s.numericValue,
            s.unit,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.reportingDate,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertCorporateAnnouncements(items: CorporateAnnouncementInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateCorporateAnnouncement(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO corporate_announcements (
            id, symbol, category, title, slug, published_date, body_text,
            attachment_urls_json, source_website, source_url, source_priority,
            collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            published_date = COALESCE(excluded.published_date, corporate_announcements.published_date),
            body_text = COALESCE(excluded.body_text, corporate_announcements.body_text),
            attachment_urls_json = CASE WHEN length(excluded.attachment_urls_json) > 2 THEN excluded.attachment_urls_json ELSE corporate_announcements.attachment_urls_json END,
            source_url = COALESCE(excluded.source_url, corporate_announcements.source_url),
            source_priority = MAX(corporate_announcements.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at`,
          [
            s.id,
            s.symbol,
            s.category,
            s.title,
            s.slug,
            s.publishedDate,
            s.bodyText,
            s.attachmentUrlsJson,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertDividendHistory(items: DividendHistoryInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateDividendHistory(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO dividend_history (
            id, symbol, fiscal_year, bonus_pct, cash_pct, total_pct,
            announcement_date, book_closure_date, distribution_date, bonus_listing_date,
            source_website, source_url, source_priority, collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            bonus_pct = COALESCE(excluded.bonus_pct, dividend_history.bonus_pct),
            cash_pct = COALESCE(excluded.cash_pct, dividend_history.cash_pct),
            total_pct = COALESCE(excluded.total_pct, dividend_history.total_pct),
            announcement_date = COALESCE(excluded.announcement_date, dividend_history.announcement_date),
            book_closure_date = COALESCE(excluded.book_closure_date, dividend_history.book_closure_date),
            distribution_date = COALESCE(excluded.distribution_date, dividend_history.distribution_date),
            bonus_listing_date = COALESCE(excluded.bonus_listing_date, dividend_history.bonus_listing_date),
            source_url = COALESCE(excluded.source_url, dividend_history.source_url),
            source_priority = MAX(dividend_history.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at,
            validation_status = excluded.validation_status`,
          [
            s.id,
            s.symbol,
            s.fiscalYear,
            s.bonusPct,
            s.cashPct,
            s.totalPct,
            s.announcementDate,
            s.bookClosureDate,
            s.distributionDate,
            s.bonusListingDate,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertAgmHistory(items: AgmHistoryInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateAgmHistory(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO agm_history (
            id, symbol, agm_label, fiscal_year, meeting_date, book_closure_date,
            venue_time, agenda, resolutions, notice_url,
            source_website, source_url, source_priority, collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            fiscal_year = COALESCE(excluded.fiscal_year, agm_history.fiscal_year),
            meeting_date = COALESCE(excluded.meeting_date, agm_history.meeting_date),
            book_closure_date = COALESCE(excluded.book_closure_date, agm_history.book_closure_date),
            venue_time = COALESCE(excluded.venue_time, agm_history.venue_time),
            agenda = COALESCE(excluded.agenda, agm_history.agenda),
            resolutions = COALESCE(excluded.resolutions, agm_history.resolutions),
            notice_url = COALESCE(excluded.notice_url, agm_history.notice_url),
            source_url = COALESCE(excluded.source_url, agm_history.source_url),
            source_priority = MAX(agm_history.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at`,
          [
            s.id,
            s.symbol,
            s.agmLabel,
            s.fiscalYear,
            s.meetingDate,
            s.bookClosureDate,
            s.venueTime,
            s.agenda,
            s.resolutions,
            s.noticeUrl,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertRightShareHistory(items: RightShareHistoryInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateRightShareHistory(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO right_share_history (
            id, symbol, ratio_value, ratio_pct, total_units, issue_price,
            opening_date, closing_date, book_closure_date, listing_date,
            approval_status, allotment_details, issue_manager, announcement_url,
            source_website, source_url, source_priority, collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            ratio_pct = COALESCE(excluded.ratio_pct, right_share_history.ratio_pct),
            total_units = COALESCE(excluded.total_units, right_share_history.total_units),
            issue_price = COALESCE(excluded.issue_price, right_share_history.issue_price),
            opening_date = COALESCE(excluded.opening_date, right_share_history.opening_date),
            closing_date = COALESCE(excluded.closing_date, right_share_history.closing_date),
            book_closure_date = COALESCE(excluded.book_closure_date, right_share_history.book_closure_date),
            listing_date = COALESCE(excluded.listing_date, right_share_history.listing_date),
            approval_status = COALESCE(excluded.approval_status, right_share_history.approval_status),
            allotment_details = COALESCE(excluded.allotment_details, right_share_history.allotment_details),
            issue_manager = COALESCE(excluded.issue_manager, right_share_history.issue_manager),
            announcement_url = COALESCE(excluded.announcement_url, right_share_history.announcement_url),
            source_url = COALESCE(excluded.source_url, right_share_history.source_url),
            source_priority = MAX(right_share_history.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at`,
          [
            s.id,
            s.symbol,
            s.ratioValue,
            s.ratioPct,
            s.totalUnits,
            s.issuePrice,
            s.openingDate,
            s.closingDate,
            s.bookClosureDate,
            s.listingDate,
            s.approvalStatus,
            s.allotmentDetails,
            s.issueManager,
            s.announcementUrl,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertAuctionHistory(items: AuctionHistoryInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateAuctionHistory(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO auction_history (
            id, symbol, share_type, total_auction_units, total_allotted, cut_off_price,
            bid_opening_date, opening_date, closing_date, issue_manager, announcement_url,
            source_website, source_url, source_priority, collected_at, updated_at, validation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            total_auction_units = COALESCE(excluded.total_auction_units, auction_history.total_auction_units),
            total_allotted = COALESCE(excluded.total_allotted, auction_history.total_allotted),
            cut_off_price = COALESCE(excluded.cut_off_price, auction_history.cut_off_price),
            bid_opening_date = COALESCE(excluded.bid_opening_date, auction_history.bid_opening_date),
            opening_date = COALESCE(excluded.opening_date, auction_history.opening_date),
            closing_date = COALESCE(excluded.closing_date, auction_history.closing_date),
            issue_manager = COALESCE(excluded.issue_manager, auction_history.issue_manager),
            announcement_url = COALESCE(excluded.announcement_url, auction_history.announcement_url),
            source_url = COALESCE(excluded.source_url, auction_history.source_url),
            source_priority = MAX(auction_history.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at`,
          [
            s.id,
            s.symbol,
            s.shareType,
            s.totalAuctionUnits,
            s.totalAllotted,
            s.cutOffPrice,
            s.bidOpeningDate,
            s.openingDate,
            s.closingDate,
            s.issueManager,
            s.announcementUrl,
            s.sourceWebsite,
            s.sourceUrl,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertAnnualReport(input: AnnualReportInput): boolean {
    const outcome = validateAnnualReport(input);
    if (outcome.issues.length > 0) this.logQualityIssues(outcome.issues);
    if (!outcome.valid || !outcome.sanitized || this.db.isReadOnly()) return false;
    const s = outcome.sanitized;

    this.db.run(
      `INSERT INTO annual_reports (
        id, symbol, fiscal_year, publication_year, title, document_url,
        local_archive_path, sha256, source_type, source_priority,
        annual_financials_json, mda_summary, auditor_report_summary,
        corporate_governance_summary, business_performance_summary,
        risk_disclosures_json, future_outlook_summary,
        extraction_status, validation_status, collected_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, fiscal_year, document_url) DO UPDATE SET
        publication_year = COALESCE(excluded.publication_year, annual_reports.publication_year),
        title = CASE WHEN length(excluded.title) > 0 THEN excluded.title ELSE annual_reports.title END,
        local_archive_path = COALESCE(excluded.local_archive_path, annual_reports.local_archive_path),
        sha256 = COALESCE(excluded.sha256, annual_reports.sha256),
        source_priority = MAX(annual_reports.source_priority, excluded.source_priority),
        annual_financials_json = COALESCE(excluded.annual_financials_json, annual_reports.annual_financials_json),
        mda_summary = COALESCE(excluded.mda_summary, annual_reports.mda_summary),
        auditor_report_summary = COALESCE(excluded.auditor_report_summary, annual_reports.auditor_report_summary),
        corporate_governance_summary = COALESCE(excluded.corporate_governance_summary, annual_reports.corporate_governance_summary),
        business_performance_summary = COALESCE(excluded.business_performance_summary, annual_reports.business_performance_summary),
        risk_disclosures_json = COALESCE(excluded.risk_disclosures_json, annual_reports.risk_disclosures_json),
        future_outlook_summary = COALESCE(excluded.future_outlook_summary, annual_reports.future_outlook_summary),
        extraction_status = CASE WHEN excluded.extraction_status = 'extracted' THEN 'extracted' ELSE annual_reports.extraction_status END,
        updated_at = excluded.updated_at`,
      [
        s.id,
        s.symbol,
        s.fiscalYear,
        s.publicationYear,
        s.title,
        s.documentUrl,
        s.localArchivePath,
        s.sha256,
        s.sourceType,
        s.sourcePriority,
        s.annualFinancialsJson,
        s.mdaSummary,
        s.auditorReportSummary,
        s.corporateGovernanceSummary,
        s.businessPerformanceSummary,
        s.riskDisclosuresJson,
        s.futureOutlookSummary,
        s.extractionStatus,
        s.validationStatus,
        s.collectedAt,
        s.updatedAt,
      ]
    );
    return true;
  }

  upsertMacroIndicators(items: MacroIndicatorInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateMacroIndicator(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO macro_indicators (
            id, indicator_key, category, label, value_numeric, value_text, unit,
            period_label, published_date, source_agency, source_website, source_url,
            is_official, source_priority, collected_at, updated_at, validation_status, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(indicator_key, period_label, source_agency) DO UPDATE SET
            label = excluded.label,
            value_numeric = CASE WHEN excluded.source_priority >= macro_indicators.source_priority THEN COALESCE(excluded.value_numeric, macro_indicators.value_numeric) ELSE COALESCE(macro_indicators.value_numeric, excluded.value_numeric) END,
            value_text = COALESCE(excluded.value_text, macro_indicators.value_text),
            unit = COALESCE(excluded.unit, macro_indicators.unit),
            published_date = COALESCE(excluded.published_date, macro_indicators.published_date),
            source_url = COALESCE(excluded.source_url, macro_indicators.source_url),
            source_priority = MAX(macro_indicators.source_priority, excluded.source_priority),
            updated_at = excluded.updated_at,
            payload_json = CASE WHEN length(excluded.payload_json) > 2 THEN excluded.payload_json ELSE macro_indicators.payload_json END`,
          [
            s.id,
            s.indicatorKey,
            s.category,
            s.label,
            s.valueNumeric,
            s.valueText,
            s.unit,
            s.periodLabel,
            s.publishedDate,
            s.sourceAgency,
            s.sourceWebsite,
            s.sourceUrl,
            s.isOfficial,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
            s.payloadJson,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  upsertResearchAnalytics(items: ResearchAnalyticInput[]): number {
    if (items.length === 0 || this.db.isReadOnly()) return 0;
    const issues: DataQualityIssue[] = [];
    let count = 0;
    this.db.transaction(() => {
      for (const item of items) {
        const outcome = validateResearchAnalytic(item);
        if (outcome.issues.length > 0) issues.push(...outcome.issues);
        if (!outcome.valid || !outcome.sanitized) continue;
        const s = outcome.sanitized;
        this.db.run(
          `INSERT INTO research_analytics (
            id, symbol, sector, analytics_type, title, summary, published_date,
            reporting_period, source_website, source_url, is_official, source_priority,
            collected_at, updated_at, validation_status, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            summary = CASE WHEN length(excluded.summary) > 0 THEN excluded.summary ELSE research_analytics.summary END,
            published_date = COALESCE(excluded.published_date, research_analytics.published_date),
            source_url = COALESCE(excluded.source_url, research_analytics.source_url),
            updated_at = excluded.updated_at,
            payload_json = CASE WHEN length(excluded.payload_json) > 2 THEN excluded.payload_json ELSE research_analytics.payload_json END`,
          [
            s.id,
            s.symbol,
            s.sector,
            s.analyticsType,
            s.title,
            s.summary,
            s.publishedDate,
            s.reportingPeriod,
            s.sourceWebsite,
            s.sourceUrl,
            s.isOfficial,
            s.sourcePriority,
            s.collectedAt,
            s.updatedAt,
            s.validationStatus,
            s.payloadJson,
          ]
        );
        count++;
      }
    });
    if (issues.length > 0) this.logQualityIssues(issues);
    return count;
  }

  getCompanyComprehensiveData(symbol: string) {
    const sym = String(symbol || '').trim().toUpperCase();
    const profile = this.db.get<Record<string, unknown>>(
      'SELECT * FROM company_profiles WHERE symbol = ?',
      [sym]
    ) ?? null;
    const statementLines = this.db.query<Record<string, unknown>>(
      'SELECT * FROM financial_statement_lines WHERE symbol = ? ORDER BY sort_key DESC, statement_type ASC, particulars ASC LIMIT 1200',
      [sym]
    );
    const announcements = this.db.query<Record<string, unknown>>(
      'SELECT * FROM corporate_announcements WHERE symbol = ? ORDER BY published_date DESC, updated_at DESC LIMIT 250',
      [sym]
    );
    const dividends = this.db.query<Record<string, unknown>>(
      'SELECT * FROM dividend_history WHERE symbol = ? ORDER BY fiscal_year DESC LIMIT 100',
      [sym]
    );
    const agms = this.db.query<Record<string, unknown>>(
      'SELECT * FROM agm_history WHERE symbol = ? ORDER BY meeting_date DESC LIMIT 100',
      [sym]
    );
    const rightShares = this.db.query<Record<string, unknown>>(
      'SELECT * FROM right_share_history WHERE symbol = ? ORDER BY book_closure_date DESC LIMIT 100',
      [sym]
    );
    const auctions = this.db.query<Record<string, unknown>>(
      'SELECT * FROM auction_history WHERE symbol = ? ORDER BY opening_date DESC LIMIT 100',
      [sym]
    );
    const annualReports = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_reports WHERE symbol = ? ORDER BY fiscal_year DESC, source_priority DESC LIMIT 50',
      [sym]
    );
    const researchAnalytics = this.db.query<Record<string, unknown>>(
      'SELECT * FROM research_analytics WHERE symbol = ? ORDER BY published_date DESC, updated_at DESC LIMIT 50',
      [sym]
    );
    return {
      symbol: sym,
      profile,
      statementLines,
      announcements,
      dividends,
      agms,
      rightShares,
      auctions,
      annualReports,
      researchAnalytics,
    };
  }

  getMacroAndResearchData(opts?: { category?: string; symbol?: string; limit?: number }) {
    const limit = Math.min(Math.max(Number(opts?.limit ?? 100), 1), 500);
    const category = opts?.category?.trim().toLowerCase();
    const symbol = opts?.symbol?.trim().toUpperCase();

    const officialMacro = category
      ? this.db.query<Record<string, unknown>>(
          'SELECT * FROM macro_indicators WHERE category = ? ORDER BY is_official DESC, published_date DESC, updated_at DESC LIMIT ?',
          [category, limit]
        )
      : this.db.query<Record<string, unknown>>(
          'SELECT * FROM macro_indicators ORDER BY is_official DESC, published_date DESC, updated_at DESC LIMIT ?',
          [limit]
        );

    const thirdPartyAnalytics = symbol
      ? this.db.query<Record<string, unknown>>(
          'SELECT * FROM research_analytics WHERE symbol = ? ORDER BY is_official DESC, published_date DESC, updated_at DESC LIMIT ?',
          [symbol, limit]
        )
      : this.db.query<Record<string, unknown>>(
          'SELECT * FROM research_analytics ORDER BY is_official DESC, published_date DESC, updated_at DESC LIMIT ?',
          [limit]
        );

    return {
      officialMacro,
      thirdPartyAnalytics,
    };
  }

  getSyncStatusSummary() {
    const latestRuns = this.db.query<Record<string, unknown>>(
      'SELECT * FROM db_sync_runs ORDER BY started_at DESC LIMIT 20'
    );
    const watermarks = this.db.query<Record<string, unknown>>(
      'SELECT * FROM db_sync_watermarks ORDER BY table_name ASC'
    );
    const recentQualityIssues = this.db.query<Record<string, unknown>>(
      'SELECT * FROM data_quality_logs ORDER BY created_at DESC LIMIT 50'
    );
    return { latestRuns, watermarks, recentQualityIssues };
  }
}
