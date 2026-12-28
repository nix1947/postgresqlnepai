import crypto from 'node:crypto';
import type { DbPrimitive, DbRow } from './types.ts';
import type { SqliteDatabase } from './sqliteAdapter.ts';

export interface PgQueryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export type SyncColKind = 'text' | 'int' | 'bigint' | 'float';

export interface SyncColumnDef {
  name: string;
  kind: SyncColKind;
}

export interface SyncTableSpec {
  tableName: string;
  conflictCols: string[];
  columns: SyncColumnDef[];
  incrementalColumn?: string;
  orderBy?: string;
  hasSourcePriority?: boolean;
  nullableProtect?: boolean;
  sampleKeyCol?: string;
  sampleValueCols?: string[];
}

function cols(list: Array<[string, SyncColKind]>): SyncColumnDef[] {
  return list.map(([name, kind]) => ({ name, kind }));
}

export const SYNC_TABLE_SPECS: SyncTableSpec[] = [
  {
    tableName: 'app_kv_meta',
    conflictCols: ['key'],
    incrementalColumn: 'updated_at',
    columns: cols([['key', 'text'], ['value_json', 'text'], ['version', 'int'], ['updated_at', 'text']]),
  },
  {
    tableName: 'symbols',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['name', 'text'], ['sector', 'text'],
      ['is_equity', 'int'], ['last_date', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'company_profiles',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    sampleKeyCol: 'symbol',
    sampleValueCols: ['paid_up_capital_npr', 'listed_shares'],
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'], ['sector_group', 'text'],
      ['industry', 'text'], ['business_overview', 'text'], ['company_id', 'text'],
      ['paid_up_capital_npr', 'float'], ['listed_shares', 'bigint'], ['face_value', 'float'],
      ['promoter_pct', 'float'], ['public_pct', 'float'], ['promoter_shares', 'bigint'],
      ['public_shares', 'bigint'], ['registrar', 'text'], ['website', 'text'],
      ['email', 'text'], ['phone', 'text'], ['address', 'text'], ['listing_date', 'text'],
      ['source_website', 'text'], ['source_url', 'text'], ['collected_at', 'text'],
      ['updated_at', 'text'], ['validation_status', 'text'], ['source_priority', 'int'],
      ['profile_json', 'text'],
    ]),
  },
  {
    tableName: 'daily_prices',
    conflictCols: ['trading_date', 'symbol'],
    incrementalColumn: 'trading_date',
    orderBy: 'trading_date ASC, symbol ASC',
    sampleKeyCol: 'trading_date',
    sampleValueCols: ['close', 'volume', 'turnover'],
    columns: cols([
      ['trading_date', 'text'], ['symbol', 'text'], ['name', 'text'], ['conf', 'float'],
      ['open', 'float'], ['high', 'float'], ['low', 'float'], ['close', 'float'], ['ltp', 'float'],
      ['close_ltp', 'float'], ['close_ltp_pct', 'float'], ['vwap', 'float'], ['volume', 'bigint'],
      ['prev_close', 'float'], ['turnover', 'float'], ['trans', 'int'], ['diff', 'float'],
      ['price_range', 'float'], ['diff_pct', 'float'], ['range_pct', 'float'], ['vwap_pct', 'float'],
      ['d120', 'float'], ['d180', 'float'], ['w52_high', 'float'], ['w52_low', 'float'],
    ]),
  },
  {
    tableName: 'daily_market_aggregates',
    conflictCols: ['trading_date'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['trading_date', 'text'], ['turnover', 'float'], ['volume', 'bigint'],
      ['companies', 'int'], ['advancers', 'int'], ['decliners', 'int'],
      ['unchanged', 'int'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'daily_symbol_indicators',
    conflictCols: ['trading_date', 'symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['trading_date', 'text'], ['symbol', 'text'], ['avg_vol_20', 'float'], ['avg_turn_20', 'float'],
      ['sma20', 'float'], ['sma50', 'float'], ['rsi14', 'float'], ['atr14', 'float'],
      ['ret_5d', 'float'], ['ret_20d', 'float'], ['up_down_vol_ratio_20', 'float'],
      ['close_pos_pct', 'float'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'today_price_snapshots',
    conflictCols: ['trading_date'],
    incrementalColumn: 'fetched_at',
    columns: cols([
      ['trading_date', 'text'], ['fetched_at', 'text'], ['source', 'text'], ['source_url', 'text'],
      ['market_status', 'text'], ['total_market_cap_npr', 'float'], ['row_count', 'int'], ['rows_json', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_sessions',
    conflictCols: ['trading_date'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['trading_date', 'text'], ['collected_at', 'text'], ['source', 'text'], ['source_url', 'text'],
      ['raw_row_count', 'int'], ['valid_row_count', 'int'], ['duplicate_contract_count', 'int'],
      ['rejected_row_count', 'int'], ['missing_fields_count', 'int'], ['missing_fields_notes_json', 'text'],
      ['status', 'text'], ['total_volume', 'bigint'], ['total_turnover', 'float'],
      ['total_transactions', 'int'], ['unique_symbols', 'int'], ['unique_buy_brokers', 'int'],
      ['unique_sell_brokers', 'int'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_contracts',
    conflictCols: ['trading_date', 'contract_id'],
    incrementalColumn: 'trading_date',
    orderBy: 'trading_date ASC, contract_id ASC',
    columns: cols([
      ['trading_date', 'text'], ['contract_id', 'text'], ['symbol', 'text'],
      ['buyer_broker_id', 'text'], ['seller_broker_id', 'text'],
      ['quantity', 'bigint'], ['rate', 'float'], ['amount', 'float'], ['traded_at', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_stock_summaries',
    conflictCols: ['trading_date', 'symbol'],
    incrementalColumn: 'trading_date',
    orderBy: 'trading_date ASC, symbol ASC',
    columns: cols([
      ['trading_date', 'text'], ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'],
      ['ltp', 'float'], ['change_pct', 'float'], ['total_qty', 'bigint'], ['total_value', 'float'],
      ['tx_count', 'int'], ['active_buy_brokers', 'int'], ['active_sell_brokers', 'int'],
      ['net_top5_flow_value', 'float'], ['bnf_norm', 'float'], ['nas', 'float'], ['bsi', 'float'],
      ['bci', 'float'], ['smap', 'float'], ['vwbf', 'float'], ['uas', 'float'], ['drs', 'float'],
      ['pvbc', 'float'], ['top3_buyer_pct', 'float'], ['top5_buyer_pct', 'float'], ['top10_buyer_pct', 'float'],
      ['top3_seller_pct', 'float'], ['top5_seller_pct', 'float'], ['top10_seller_pct', 'float'],
      ['buyer_hhi', 'int'], ['seller_hhi', 'int'], ['self_match_tx_count', 'int'],
      ['self_match_qty', 'bigint'], ['self_match_value', 'float'], ['large_block_value_pct', 'float'],
      ['payload_json', 'text'], ['large_contracts_json', 'text'], ['repeated_brokers_json', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_broker_summaries',
    conflictCols: ['trading_date', 'broker_id'],
    incrementalColumn: 'trading_date',
    orderBy: 'trading_date ASC, broker_id ASC',
    columns: cols([
      ['trading_date', 'text'], ['broker_id', 'text'], ['buy_qty', 'bigint'], ['buy_value', 'float'],
      ['sell_qty', 'bigint'], ['sell_value', 'float'], ['net_qty', 'bigint'], ['net_value', 'float'],
      ['total_turnover', 'float'], ['tx_count', 'int'], ['securities_traded_count', 'int'],
      ['self_match_tx_count', 'int'], ['self_match_qty', 'bigint'], ['self_match_value', 'float'],
      ['matched_turnover_pct', 'float'], ['positions_json', 'text'],
      ['top_bought_json', 'text'], ['top_sold_json', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_collection_logs',
    conflictCols: ['id'],
    incrementalColumn: 'timestamp',
    columns: cols([
      ['id', 'text'], ['timestamp', 'text'], ['trigger', 'text'], ['status', 'text'],
      ['trading_date', 'text'], ['rows_saved', 'int'], ['duration_ms', 'int'], ['message', 'text'],
    ]),
  },
  {
    tableName: 'floorsheet_alerts',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['alert_type', 'text'], ['trading_date', 'text'],
      ['symbol', 'text'], ['payload_json', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'phase2_market_memory',
    conflictCols: ['memory_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['memory_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'financial_snapshots',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'], ['company_id', 'text'],
      ['scraped_at', 'text'], ['source_url', 'text'], ['periods_json', 'text'],
      ['tabs_json', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'fundamental_ledgers',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'],
      ['sector_group', 'text'], ['updated_at', 'text'], ['official_sources_json', 'text'],
    ]),
  },
  {
    tableName: 'fundamental_statements',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    sampleKeyCol: 'id',
    sampleValueCols: ['eps', 'net_profit', 'roe_pct'],
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['fiscal_year', 'text'], ['quarter', 'text'],
      ['period_label', 'text'], ['sort_key', 'int'], ['publication_date', 'text'],
      ['collection_date', 'text'], ['data_source', 'text'], ['source_url', 'text'],
      ['validation_status', 'text'], ['eps', 'float'], ['net_profit', 'float'],
      ['revenue', 'float'], ['operating_profit', 'float'], ['roe_pct', 'float'],
      ['roa_pct', 'float'], ['bvps', 'float'], ['net_worth', 'float'],
      ['total_assets', 'float'], ['debt_to_equity', 'float'], ['npl_pct', 'float'],
      ['car_pct', 'float'],
      ['share_capital', 'float'], ['reserves', 'float'], ['retained_earnings', 'float'],
      ['outstanding_shares', 'float'], ['total_liabilities', 'float'], ['total_debt', 'float'],
      ['cash_and_equivalents', 'float'], ['operating_cash_flow', 'float'], ['free_cash_flow', 'float'],
      ['deposits', 'float'], ['loans', 'float'], ['cd_ratio_pct', 'float'],
      ['eps_raw_quarter', 'float'], ['eps_ttm', 'float'], ['re_to_paid_up_pct', 'float'],
      ['updated_at', 'text'],
      ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'financial_statement_lines',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    sampleKeyCol: 'id',
    sampleValueCols: ['numeric_value'],
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['statement_type', 'text'], ['section', 'text'],
      ['particulars', 'text'], ['fiscal_year', 'text'], ['quarter', 'text'],
      ['period_label', 'text'], ['sort_key', 'int'], ['raw_value', 'text'],
      ['numeric_value', 'float'], ['unit', 'text'], ['source_website', 'text'],
      ['source_url', 'text'], ['source_priority', 'int'], ['reporting_date', 'text'],
      ['collected_at', 'text'], ['updated_at', 'text'], ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'fundamental_monitor_state',
    conflictCols: ['state_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['state_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'regulatory_notices',
    conflictCols: ['id'],
    incrementalColumn: 'retrieved_at',
    columns: cols([
      ['id', 'text'], ['agency', 'text'], ['title', 'text'], ['published_date', 'text'],
      ['summary', 'text'], ['url', 'text'], ['symbols_json', 'text'],
      ['impact', 'text'], ['retrieved_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'regulatory_company_kb',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'],
      ['sector_group', 'text'], ['rating_grade', 'text'], ['regulatory_standing', 'text'],
      ['updated_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'corporate_announcements',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['category', 'text'], ['title', 'text'],
      ['slug', 'text'], ['published_date', 'text'], ['body_text', 'text'],
      ['attachment_urls_json', 'text'], ['source_website', 'text'], ['source_url', 'text'],
      ['source_priority', 'int'], ['collected_at', 'text'], ['updated_at', 'text'],
      ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'dividend_history',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    sampleKeyCol: 'id',
    sampleValueCols: ['bonus_pct', 'cash_pct', 'total_pct'],
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['fiscal_year', 'text'], ['bonus_pct', 'float'],
      ['cash_pct', 'float'], ['total_pct', 'float'], ['announcement_date', 'text'],
      ['book_closure_date', 'text'], ['distribution_date', 'text'], ['bonus_listing_date', 'text'],
      ['source_website', 'text'], ['source_url', 'text'], ['source_priority', 'int'],
      ['collected_at', 'text'], ['updated_at', 'text'], ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'agm_history',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['agm_label', 'text'], ['fiscal_year', 'text'],
      ['meeting_date', 'text'], ['book_closure_date', 'text'], ['venue_time', 'text'],
      ['agenda', 'text'], ['resolutions', 'text'], ['notice_url', 'text'],
      ['source_website', 'text'], ['source_url', 'text'], ['source_priority', 'int'],
      ['collected_at', 'text'], ['updated_at', 'text'], ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'right_share_history',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['ratio_value', 'text'], ['ratio_pct', 'float'],
      ['total_units', 'float'], ['issue_price', 'float'], ['opening_date', 'text'],
      ['closing_date', 'text'], ['book_closure_date', 'text'], ['listing_date', 'text'],
      ['approval_status', 'text'], ['allotment_details', 'text'], ['issue_manager', 'text'],
      ['announcement_url', 'text'], ['source_website', 'text'], ['source_url', 'text'],
      ['source_priority', 'int'], ['collected_at', 'text'], ['updated_at', 'text'],
      ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'auction_history',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['share_type', 'text'],
      ['total_auction_units', 'float'], ['total_allotted', 'float'], ['cut_off_price', 'float'],
      ['bid_opening_date', 'text'], ['opening_date', 'text'], ['closing_date', 'text'],
      ['issue_manager', 'text'], ['announcement_url', 'text'], ['source_website', 'text'],
      ['source_url', 'text'], ['source_priority', 'int'], ['collected_at', 'text'],
      ['updated_at', 'text'], ['validation_status', 'text'],
    ]),
  },
  {
    tableName: 'corporate_actions',
    conflictCols: ['id'],
    incrementalColumn: 'book_closure_date',
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['company_name', 'text'], ['fiscal_year', 'text'],
      ['action_type', 'text'], ['book_closure_date', 'text'], ['announcement_date', 'text'],
      ['headline', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'lock_in_events',
    conflictCols: ['id'],
    incrementalColumn: 'unlock_date',
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['company_name', 'text'], ['unlock_date', 'text'],
      ['category', 'text'], ['headline', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'company_intel_snapshots',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['share_sansar_json', 'text'], ['articles_cache_json', 'text'],
      ['nepse_alpha_json', 'text'], ['distilled_json', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'knowledge_archive_manifest',
    conflictCols: ['doc_id'],
    incrementalColumn: 'archived_at',
    columns: cols([
      ['doc_id', 'text'], ['symbol', 'text'], ['doc_type', 'text'], ['title', 'text'],
      ['source_url', 'text'], ['sha256', 'text'], ['archived_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'knowledge_archive_misc',
    conflictCols: ['store_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['store_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'annual_reports',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['fiscal_year', 'text'], ['publication_year', 'int'],
      ['title', 'text'], ['document_url', 'text'], ['local_archive_path', 'text'],
      ['sha256', 'text'], ['source_type', 'text'], ['source_priority', 'int'],
      ['annual_financials_json', 'text'], ['mda_summary', 'text'],
      ['auditor_report_summary', 'text'], ['corporate_governance_summary', 'text'],
      ['business_performance_summary', 'text'], ['risk_disclosures_json', 'text'],
      ['future_outlook_summary', 'text'], ['extraction_status', 'text'],
      ['validation_status', 'text'], ['collected_at', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'valuation_company_metadata',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'], ['sector_group', 'text'],
      ['latest_available_fy', 'text'], ['updated_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'valuation_fy_records',
    conflictCols: ['symbol', 'fiscal_year'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['fiscal_year', 'text'], ['fy_slug', 'text'], ['summary_json', 'text'],
      ['valuation_json', 'text'], ['statements_json', 'text'], ['intelligence_json', 'text'],
      ['sources_json', 'text'], ['markdown_note', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'valuation_history',
    conflictCols: ['symbol', 'snapshot_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['symbol', 'text'], ['snapshot_id', 'text'], ['recorded_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'valuation_registry_state',
    conflictCols: ['state_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['state_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'regulatory_archive_docs',
    conflictCols: ['doc_id'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['doc_id', 'text'], ['agency_code', 'text'], ['published_date_ad', 'text'],
      ['market_impact_score', 'float'], ['title', 'text'], ['payload_json', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'regulatory_daily_reports',
    conflictCols: ['report_date'],
    incrementalColumn: 'generated_at',
    columns: cols([
      ['report_date', 'text'], ['generated_at', 'text'], ['headline', 'text'],
      ['markdown_content', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'regulatory_run_history',
    conflictCols: ['run_id'],
    incrementalColumn: 'started_at',
    columns: cols([
      ['run_id', 'text'], ['report_date', 'text'], ['started_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'macro_indicators',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['indicator_key', 'text'], ['category', 'text'], ['label', 'text'],
      ['value_numeric', 'float'], ['value_text', 'text'], ['unit', 'text'],
      ['period_label', 'text'], ['published_date', 'text'], ['source_agency', 'text'],
      ['source_website', 'text'], ['source_url', 'text'], ['is_official', 'int'],
      ['source_priority', 'int'], ['collected_at', 'text'], ['updated_at', 'text'],
      ['validation_status', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'macro_snapshots',
    conflictCols: ['snapshot_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['snapshot_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'research_analytics',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    hasSourcePriority: true,
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['sector', 'text'], ['analytics_type', 'text'],
      ['title', 'text'], ['summary', 'text'], ['published_date', 'text'],
      ['reporting_period', 'text'], ['source_website', 'text'], ['source_url', 'text'],
      ['is_official', 'int'], ['source_priority', 'int'], ['collected_at', 'text'],
      ['updated_at', 'text'], ['validation_status', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'intraday_ticks',
    conflictCols: ['trading_date', 'timestamp'],
    incrementalColumn: 'trading_date',
    orderBy: 'trading_date ASC, timestamp ASC',
    columns: cols([
      ['trading_date', 'text'], ['timestamp', 'text'], ['nepse_index', 'float'],
      ['total_turnover', 'float'], ['total_volume', 'bigint'], ['total_transactions', 'int'],
      ['advancers', 'int'], ['decliners', 'int'], ['unchanged', 'int'], ['stocks_json', 'text'],
    ]),
  },
  {
    tableName: 'intraday_kv_state',
    conflictCols: ['state_key'],
    incrementalColumn: 'updated_at',
    columns: cols([['state_key', 'text'], ['payload_json', 'text'], ['updated_at', 'text']]),
  },
  {
    tableName: 'paper_trading_accounts',
    conflictCols: ['account_id'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['account_id', 'text'], ['starting_capital_npr', 'float'],
      ['cash_balance_npr', 'float'], ['risk_config_json', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'paper_open_positions',
    conflictCols: ['id'],
    incrementalColumn: 'opened_at',
    columns: cols([
      ['id', 'text'], ['account_id', 'text'], ['symbol', 'text'],
      ['shares', 'int'], ['entry_price', 'float'], ['opened_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'paper_closed_trades',
    conflictCols: ['id'],
    incrementalColumn: 'closed_at',
    columns: cols([
      ['id', 'text'], ['account_id', 'text'], ['symbol', 'text'], ['shares', 'int'],
      ['entry_price', 'float'], ['exit_price', 'float'], ['net_pnl_npr', 'float'],
      ['closed_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'paper_equity_history',
    conflictCols: ['id'],
    incrementalColumn: 'timestamp',
    columns: cols([
      ['id', 'int'], ['account_id', 'text'], ['timestamp', 'text'], ['equity_npr', 'float'],
    ]),
  },
  {
    tableName: 'paper_portfolio_profiles',
    conflictCols: ['account_id'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['account_id', 'text'], ['display_name', 'text'], ['strategy_focus', 'text'],
      ['description', 'text'], ['auto_execute', 'int'], ['require_approval', 'int'],
      ['target_tabs_json', 'text'], ['created_at', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'recommendation_signal_snapshots',
    conflictCols: ['id'],
    incrementalColumn: 'observed_at',
    columns: cols([
      ['id', 'text'], ['trading_date', 'text'], ['observed_at', 'text'], ['data_freshness', 'text'],
      ['tab_id', 'text'], ['symbol', 'text'], ['sector', 'text'], ['entry_price', 'float'],
      ['stop_loss', 'float'], ['target_1', 'float'], ['target_2', 'float'],
      ['consolidated_score', 'float'], ['breakout_stage', 'text'], ['action_status', 'text'],
      ['portfolio_account_id', 'text'], ['resolved_at', 'text'], ['resolved_price', 'float'],
      ['outcome_status', 'text'], ['net_return_pct', 'float'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'paper_approval_queue',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['account_id', 'text'], ['symbol', 'text'], ['company_name', 'text'],
      ['sector', 'text'], ['tab_id', 'text'], ['signal_snapshot_id', 'text'], ['shares', 'int'],
      ['entry_price', 'float'], ['stop_loss', 'float'], ['target_1', 'float'], ['target_2', 'float'],
      ['consolidated_score', 'float'], ['rationale', 'text'], ['status', 'text'],
      ['created_at', 'text'], ['decided_at', 'text'], ['decision_note', 'text'],
    ]),
  },
  {
    tableName: 'portfolio_audit_logs',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['account_id', 'text'], ['event_type', 'text'], ['symbol', 'text'],
      ['summary', 'text'], ['payload_json', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'daily_ai_market_briefs',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['trading_date', 'text'], ['observed_at', 'text'], ['data_mode', 'text'],
      ['model', 'text'], ['headline', 'text'], ['payload_json', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'live_signal_ledger',
    conflictCols: ['id'],
    incrementalColumn: 'timestamp',
    columns: cols([
      ['id', 'text'], ['trading_date', 'text'], ['symbol', 'text'], ['category', 'text'],
      ['entry_price', 'float'], ['score', 'float'], ['timestamp', 'text'],
    ]),
  },
  {
    tableName: 'fundamental_audits',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['retrieved_at', 'text'], ['verdict', 'text'],
      ['payload_json', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'research_ai_cache',
    conflictCols: ['cache_key'],
    incrementalColumn: 'saved_at',
    columns: cols([
      ['cache_key', 'text'], ['kind', 'text'], ['symbol', 'text'], ['searched_date', 'text'],
      ['expires_at', 'bigint'], ['saved_at', 'text'], ['payload_json', 'text'],
    ]),
  },
  {
    tableName: 'scheduler_state',
    conflictCols: ['state_key'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['state_key', 'text'], ['config_json', 'text'], ['last_kb_crawl_date', 'text'],
      ['last_github_push_date', 'text'], ['last_github_push_at', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'scheduler_logs',
    conflictCols: ['id'],
    incrementalColumn: 'timestamp',
    columns: cols([
      ['id', 'text'], ['timestamp', 'text'], ['trigger', 'text'], ['status', 'text'],
      ['trading_date', 'text'], ['rows_saved', 'int'], ['duration_ms', 'int'], ['message', 'text'],
    ]),
  },
  {
    tableName: 'phase5_companies',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['company_name', 'text'], ['sector', 'text'], ['sector_group', 'text'],
      ['listed_status', 'text'], ['earliest_record_date', 'text'], ['latest_record_date', 'text'],
      ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_company_aliases',
    conflictCols: ['alias_normalized'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['alias_normalized', 'text'], ['alias_raw', 'text'], ['symbol', 'text'],
      ['confidence', 'float'], ['source', 'text'], ['verified_by_human', 'int'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_source_documents',
    conflictCols: ['doc_id'],
    incrementalColumn: 'last_checked_at',
    columns: cols([
      ['doc_id', 'text'], ['source_portal', 'text'], ['category', 'text'], ['symbol', 'text'],
      ['company_name', 'text'], ['match_confidence', 'float'], ['match_status', 'text'],
      ['source_url', 'text'], ['title', 'text'], ['published_date_ad', 'text'],
      ['fiscal_year', 'text'], ['quarter', 'text'], ['content_hash', 'text'], ['status', 'text'],
      ['raw_file_path', 'text'], ['extracted_text_path', 'text'], ['extracted_table_path', 'text'],
      ['attachment_urls_json', 'text'], ['version_number', 'int'], ['first_seen_at', 'text'],
      ['last_checked_at', 'text'], ['last_changed_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_document_versions',
    conflictCols: ['version_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['version_id', 'text'], ['doc_id', 'text'], ['version_number', 'int'], ['content_hash', 'text'],
      ['status', 'text'], ['snapshot_path', 'text'], ['change_summary', 'text'], ['recorded_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_company_news',
    conflictCols: ['news_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['news_id', 'text'], ['doc_id', 'text'], ['symbol', 'text'], ['source_portal', 'text'],
      ['category', 'text'], ['title', 'text'], ['published_date_ad', 'text'], ['source_url', 'text'],
      ['summary', 'text'], ['provenance', 'text'], ['importance_score', 'int'],
      ['sentiment_bias', 'text'], ['tags_json', 'text'], ['attachment_urls_json', 'text'],
      ['content_hash', 'text'], ['recorded_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_financial_statements',
    conflictCols: ['statement_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['statement_id', 'text'], ['symbol', 'text'], ['source_portal', 'text'], ['fiscal_year', 'text'],
      ['quarter', 'text'], ['period_label', 'text'], ['statement_scope', 'text'],
      ['period_basis', 'text'], ['extraction_method', 'text'], ['restated', 'int'],
      ['version_number', 'int'], ['publication_date', 'text'], ['source_url', 'text'],
      ['content_hash', 'text'], ['metrics_json', 'text'], ['notes_json', 'text'], ['recorded_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_corporate_actions',
    conflictCols: ['action_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['action_id', 'text'], ['symbol', 'text'], ['source_portal', 'text'], ['action_type', 'text'],
      ['fiscal_year', 'text'], ['announced_date_ad', 'text'], ['book_closure_date_ad', 'text'],
      ['meeting_date_ad', 'text'], ['bonus_pct', 'float'], ['cash_pct', 'float'],
      ['right_ratio_pct', 'float'], ['issue_units', 'float'], ['headline', 'text'],
      ['source_url', 'text'], ['provenance', 'text'], ['content_hash', 'text'], ['recorded_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_knowledge_facts',
    conflictCols: ['fact_id'],
    incrementalColumn: 'recorded_at',
    columns: cols([
      ['fact_id', 'text'], ['symbol', 'text'], ['topic', 'text'], ['statement', 'text'],
      ['provenance', 'text'], ['confidence', 'int'], ['source_portal', 'text'],
      ['source_url', 'text'], ['doc_id', 'text'], ['as_of_date', 'text'], ['recorded_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_unmatched_queue',
    conflictCols: ['queue_id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['queue_id', 'text'], ['source_portal', 'text'], ['category', 'text'], ['source_url', 'text'],
      ['title', 'text'], ['detected_company_name', 'text'], ['candidate_symbols_json', 'text'],
      ['reason', 'text'], ['published_date_ad', 'text'], ['excerpt', 'text'], ['status', 'text'],
      ['resolved_symbol', 'text'], ['created_at', 'text'], ['resolved_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_collection_runs',
    conflictCols: ['run_id'],
    incrementalColumn: 'started_at',
    columns: cols([
      ['run_id', 'text'], ['mode', 'text'], ['trigger', 'text'], ['started_at', 'text'],
      ['finished_at', 'text'], ['status', 'text'], ['sources_attempted_json', 'text'],
      ['documents_discovered', 'int'], ['documents_archived', 'int'], ['documents_updated', 'int'],
      ['documents_skipped_unchanged', 'int'], ['unmatched_queued', 'int'], ['failures_count', 'int'],
      ['source_stats_json', 'text'], ['notes_json', 'text'],
    ]),
  },
  {
    tableName: 'phase5_source_cursors',
    conflictCols: ['cursor_key'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['cursor_key', 'text'], ['source_portal', 'text'], ['section', 'text'],
      ['last_page', 'int'], ['last_url', 'text'], ['completed', 'int'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_source_health',
    conflictCols: ['source_portal'],
    incrementalColumn: 'last_run_at',
    columns: cols([
      ['source_portal', 'text'], ['base_url', 'text'], ['last_run_at', 'text'], ['last_success_at', 'text'],
      ['status', 'text'], ['total_documents', 'int'], ['total_failures', 'int'],
      ['consecutive_failures', 'int'], ['backoff_until', 'text'], ['last_http_status', 'int'],
      ['last_error', 'text'], ['cursor_page', 'int'], ['cursor_completed', 'int'],
    ]),
  },
  {
    tableName: 'phase5_event_studies',
    conflictCols: ['study_id'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['study_id', 'text'], ['symbol', 'text'], ['event_category', 'text'], ['title', 'text'],
      ['event_date_ad', 'text'], ['baseline_anchor_date', 'text'], ['first_reaction_session', 'text'],
      ['source_portal', 'text'], ['source_url', 'text'], ['horizons_json', 'text'],
      ['strictly_causal_verified', 'int'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'phase5_sync_watermarks',
    conflictCols: ['entity_key'],
    incrementalColumn: 'synced_at',
    columns: cols([['entity_key', 'text'], ['mtime_ms', 'float'], ['synced_at', 'text']]),
  },
  {
    tableName: 'data_quality_logs',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['dataset', 'text'], ['record_key', 'text'], ['severity', 'text'],
      ['rule_code', 'text'], ['message', 'text'], ['source_website', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'scrape_retry_queue',
    conflictCols: ['id'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['id', 'text'], ['job_type', 'text'], ['target_key', 'text'], ['source_website', 'text'],
      ['payload_json', 'text'], ['attempts', 'int'], ['max_attempts', 'int'], ['status', 'text'],
      ['last_error', 'text'], ['next_retry_at', 'text'], ['last_attempt_at', 'text'],
      ['created_at', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'strategy_auto_trades',
    conflictCols: ['plan_id', 'symbol', 'entry_date', 'close_horizon', 'source'],
    incrementalColumn: 'updated_at',
    orderBy: 'entry_date ASC, plan_id ASC, symbol ASC',
    columns: cols([
      ['plan_id', 'text'], ['plan_label', 'text'], ['symbol', 'text'], ['source', 'text'],
      ['entry_date', 'text'], ['entry_price', 'float'], ['stop_loss', 'float'],
      ['active_stop_loss', 'float'], ['target1', 'float'], ['target2', 'float'],
      ['close_horizon', 'text'], ['max_hold_sessions', 'int'], ['ratchet_mode', 'int'],
      ['partial_t1_hit', 'int'], ['partial_exit_price', 'float'], ['partial_exit_date', 'text'],
      ['status', 'text'], ['exit_date', 'text'], ['exit_price', 'float'], ['exit_reason', 'text'],
      ['hold_sessions', 'int'], ['gross_return_pct', 'float'], ['net_return_pct', 'float'],
      ['confidence_pct', 'float'], ['setup_note', 'text'], ['created_at', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'strategy_auto_runs',
    conflictCols: ['id'],
    incrementalColumn: 'run_at',
    orderBy: 'id ASC',
    columns: cols([
      ['id', 'int'], ['trading_date', 'text'], ['close_horizon', 'text'], ['run_type', 'text'],
      ['opened_count', 'int'], ['closed_count', 'int'], ['updated_count', 'int'],
      ['recommended_plan_id', 'text'], ['summary_note', 'text'], ['run_at', 'text'],
    ]),
  },
  {
    tableName: 'mutual_fund_schemes',
    conflictCols: ['scheme_symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['scheme_symbol', 'text'], ['scheme_name', 'text'], ['fund_type', 'text'],
      ['total_paid_up', 'float'], ['expense_ratio', 'float'], ['pe_ratio', 'float'],
      ['date_of_maturity', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'mutual_fund_monthly_navs',
    conflictCols: ['scheme_symbol', 'month_key'],
    incrementalColumn: 'scraped_at',
    columns: cols([
      ['scheme_symbol', 'text'], ['month_key', 'text'], ['month_label', 'text'],
      ['bs_year', 'int'], ['bs_month', 'int'], ['bs_ordinal', 'int'], ['fiscal_year', 'text'],
      ['monthly_nav', 'float'], ['weekly_nav', 'float'], ['market_price', 'float'],
      ['asset_stock_market_pct', 'float'], ['asset_cash_pct', 'float'], ['asset_fixed_income_pct', 'float'],
      ['asset_stock_market_amt', 'float'], ['asset_cash_amt', 'float'], ['asset_fixed_income_amt', 'float'],
      ['expected_dividend', 'text'], ['monthly_nav_date', 'text'], ['scraped_at', 'text'],
    ]),
  },
  {
    tableName: 'mutual_fund_monthly_holdings',
    conflictCols: ['scheme_symbol', 'month_key', 'stock_symbol'],
    incrementalColumn: 'scraped_at',
    columns: cols([
      ['scheme_symbol', 'text'], ['month_key', 'text'], ['stock_symbol', 'text'],
      ['stock_name', 'text'], ['shares', 'float'], ['month_label', 'text'],
      ['bs_ordinal', 'int'], ['fiscal_year', 'text'], ['ltp_at_snapshot', 'float'],
      ['market_value_rs', 'float'], ['avg_cost_price', 'float'], ['source_url', 'text'],
      ['scraped_at', 'text'],
    ]),
  },
  {
    tableName: 'mutual_fund_scrape_runs',
    conflictCols: ['run_id'],
    incrementalColumn: 'started_at',
    columns: cols([
      ['run_id', 'text'], ['triggered_by', 'text'], ['status', 'text'],
      ['schemes_total', 'int'], ['schemes_succeeded', 'int'], ['holdings_upserted', 'int'],
      ['months_detected_json', 'text'], ['errors_json', 'text'],
      ['started_at', 'text'], ['finished_at', 'text'],
    ]),
  },
  {
    tableName: 'ai_agent_runs',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['persona', 'text'], ['symbol', 'text'], ['compare_symbol', 'text'],
      ['prompt', 'text'], ['model', 'text'], ['consensus_label', 'text'],
      ['trader_verdict', 'text'], ['trader_conviction', 'int'],
      ['value_verdict', 'text'], ['value_conviction', 'int'],
      ['response_json', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'signal_calls',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['source', 'text'], ['archetype', 'text'],
      ['verdict', 'text'], ['conviction', 'int'], ['entry_price', 'float'],
      ['entry_date', 'text'], ['nepse_entry', 'float'], ['early_score', 'int'],
      ['confidence_score', 'int'], ['notes', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'user_alerts',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['symbol', 'text'], ['rule_type', 'text'], ['threshold', 'float'],
      ['label', 'text'], ['enabled', 'int'], ['last_triggered_at', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'alert_events',
    conflictCols: ['id'],
    incrementalColumn: 'triggered_at',
    columns: cols([
      ['id', 'text'], ['alert_id', 'text'], ['symbol', 'text'], ['rule_type', 'text'],
      ['title', 'text'], ['detail', 'text'], ['metric_value', 'float'], ['severity', 'text'],
      ['read_flag', 'int'], ['triggered_date', 'text'], ['triggered_at', 'text'],
    ]),
  },
  {
    tableName: 'daily_valuation_snapshots',
    conflictCols: ['snapshot_date', 'symbol'],
    incrementalColumn: 'snapshot_date',
    orderBy: 'snapshot_date ASC, symbol ASC',
    sampleKeyCol: 'snapshot_date',
    sampleValueCols: ['ltp', 'pe', 'pb'],
    columns: cols([
      ['snapshot_date', 'text'], ['symbol', 'text'], ['sector', 'text'],
      ['ltp', 'float'], ['pe', 'float'], ['pb', 'float'], ['roe_pct', 'float'],
      ['eps', 'float'], ['margin_of_safety_pct', 'float'], ['early_score', 'int'],
      ['nas', 'float'], ['confidence_score', 'int'], ['sector_median_pe', 'float'],
      ['sector_median_pb', 'float'], ['nepse_index', 'float'],
    ]),
  },
  {
    tableName: 'screener_presets',
    conflictCols: ['id'],
    incrementalColumn: 'created_at',
    columns: cols([
      ['id', 'text'], ['name', 'text'], ['scope', 'text'],
      ['filters_json', 'text'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'margin_trade_snapshots',
    conflictCols: ['business_date', 'symbol'],
    incrementalColumn: 'business_date',
    orderBy: 'business_date ASC, symbol ASC',
    columns: cols([
      ['business_date', 'text'], ['symbol', 'text'], ['security_id', 'int'],
      ['security_name', 'text'], ['share_type', 'text'], ['quantity', 'bigint'],
      ['amount_invested', 'float'], ['avg_margin_price', 'float'],
      ['source', 'text'], ['source_url', 'text'], ['raw_json', 'text'], ['collected_at', 'text'],
    ]),
  },
  {
    tableName: 'margin_eligible_securities',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    columns: cols([
      ['symbol', 'text'], ['security_id', 'int'], ['company_name', 'text'],
      ['security_name', 'text'], ['sector_name', 'text'], ['regulatory_body', 'text'],
      ['instrument_type', 'text'], ['status', 'text'],
      ['first_seen_date', 'text'], ['last_seen_date', 'text'], ['updated_at', 'text'],
    ]),
  },
  {
    tableName: 'margin_collection_logs',
    conflictCols: ['id'],
    incrementalColumn: 'collected_at',
    orderBy: 'id ASC',
    columns: cols([
      ['id', 'int'], ['business_date', 'text'], ['trigger_source', 'text'],
      ['source', 'text'], ['row_count', 'int'], ['eligible_count', 'int'],
      ['total_amount_invested', 'float'], ['status', 'text'], ['error_message', 'text'],
      ['duration_ms', 'int'], ['collected_at', 'text'],
    ]),
  },
  {
    tableName: 'early_compounder_snapshots',
    conflictCols: ['snapshot_date', 'symbol'],
    incrementalColumn: 'snapshot_date',
    orderBy: 'snapshot_date ASC, symbol ASC',
    sampleKeyCol: 'snapshot_date',
    sampleValueCols: ['score', 'ltp', 'pe'],
    columns: cols([
      ['snapshot_date', 'text'], ['symbol', 'text'], ['sector', 'text'], ['sector_group', 'text'],
      ['score', 'float'], ['stage', 'text'], ['ltp', 'float'], ['pe', 'float'], ['pb', 'float'],
      ['roe_pct', 'float'], ['eps_yoy_pct', 'float'], ['ret_60d_pct', 'float'],
      ['divergence_score', 'float'], ['sector_pct_score', 'float'],
      ['leverage_score', 'float'], ['broker_confluence_score', 'float'], ['kb_score', 'float'],
      ['pe_sector_pct', 'float'], ['pb_sector_pct', 'float'], ['peg_sector_pct', 'float'],
      ['sup_to_ltp_cost', 'float'], ['wash_risk_level', 'text'], ['peer_basis', 'text'],
      ['pillars_json', 'text'], ['ret_3m_pct', 'float'], ['ret_6m_pct', 'float'],
      ['ret_12m_pct', 'float'], ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'quarterly_report_snapshots',
    conflictCols: ['snapshot_date', 'symbol'],
    incrementalColumn: 'snapshot_date',
    orderBy: 'snapshot_date ASC, symbol ASC',
    sampleKeyCol: 'snapshot_date',
    sampleValueCols: ['undervalued_score', 'entry_ltp', 'pe'],
    columns: cols([
      ['snapshot_date', 'text'], ['symbol', 'text'], ['sector', 'text'], ['sector_group', 'text'],
      ['period_label', 'text'], ['quarter', 'text'], ['verdict', 'text'],
      ['undervalued_score', 'float'], ['report_quality_score', 'float'], ['valuation_score', 'float'],
      ['earnings_quality_flag', 'text'], ['dilution_status', 'text'], ['inflection_label', 'text'],
      ['entry_ltp', 'float'], ['pe', 'float'], ['pb', 'float'], ['margin_of_safety_pct', 'float'],
      ['price_ret_60d_pct', 'float'], ['reaction_gap_pct', 'float'],
      ['smart_broker_label', 'text'], ['own_pe_discount_pct', 'float'],
      ['session_mode', 'text'], ['ret_3m_pct', 'float'], ['ret_6m_pct', 'float'],
      ['ret_12m_pct', 'float'],
      ['paid_up_capital_cr', 'float'], ['market_cap_cr', 'float'], ['cap_category', 'text'],
      ['primary_archetype', 'text'], ['early_signal_score', 'float'], ['early_signal_count', 'int'],
      ['ebitda_cr', 'float'], ['interest_coverage', 'float'], ['reserve_to_capital_ratio', 'float'],
      ['fcf_yield_pct', 'float'], ['net_debt_cr', 'float'], ['price_to_ebitda', 'float'],
      ['buy_zone_status', 'text'], ['buy_zone_low', 'float'], ['buy_zone_high', 'float'],
      ['drawdown_52w_pct', 'float'],
      ['retained_earnings_cr', 'float'], ['net_profit_cr', 'float'], ['reserves_cr', 'float'],
      ['re_to_paid_up_pct', 'float'], ['re_plus_rem_np_pct', 'float'], ['est_dividend_pct', 'float'],
      ['eps_active', 'float'], ['eps_ttm', 'float'], ['eps_raw_quarter', 'float'],
      ['eps_source', 'text'], ['pe_ttm', 'float'],
      ['created_at', 'text'],
    ]),
  },
  {
    tableName: 'undervalued_sniper_watchlist',
    conflictCols: ['symbol'],
    incrementalColumn: 'updated_at',
    orderBy: 'symbol ASC',
    columns: cols([
      ['symbol', 'text'], ['target_buy_price', 'float'], ['thesis_note', 'text'],
      ['primary_archetype', 'text'], ['early_signal_score', 'float'],
      ['alert_enabled', 'int'], ['added_at', 'text'], ['updated_at', 'text'],
    ]),
  },
];

async function ensureQuarterlyAndSniperPgSchema(pg: PgQueryable, tableName: string): Promise<void> {
  if (tableName === 'quarterly_report_snapshots') {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS quarterly_report_snapshots (
        snapshot_date TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sector TEXT NOT NULL,
        sector_group TEXT NOT NULL,
        period_label TEXT NOT NULL,
        quarter TEXT NOT NULL,
        verdict TEXT NOT NULL,
        undervalued_score DOUBLE PRECISION NOT NULL,
        report_quality_score DOUBLE PRECISION NOT NULL,
        valuation_score DOUBLE PRECISION NOT NULL,
        earnings_quality_flag TEXT,
        dilution_status TEXT,
        inflection_label TEXT,
        entry_ltp DOUBLE PRECISION,
        pe DOUBLE PRECISION,
        pb DOUBLE PRECISION,
        margin_of_safety_pct DOUBLE PRECISION,
        price_ret_60d_pct DOUBLE PRECISION,
        reaction_gap_pct DOUBLE PRECISION,
        smart_broker_label TEXT,
        own_pe_discount_pct DOUBLE PRECISION,
        session_mode TEXT NOT NULL DEFAULT 'EOD',
        ret_3m_pct DOUBLE PRECISION,
        ret_6m_pct DOUBLE PRECISION,
        ret_12m_pct DOUBLE PRECISION,
        created_at TEXT NOT NULL,
        PRIMARY KEY (snapshot_date, symbol)
      )
    `);
    const extraCols = [
      'paid_up_capital_cr DOUBLE PRECISION',
      'market_cap_cr DOUBLE PRECISION',
      'cap_category TEXT',
      'primary_archetype TEXT',
      'early_signal_score DOUBLE PRECISION',
      'early_signal_count INTEGER',
      'ebitda_cr DOUBLE PRECISION',
      'interest_coverage DOUBLE PRECISION',
      'reserve_to_capital_ratio DOUBLE PRECISION',
      'fcf_yield_pct DOUBLE PRECISION',
      'net_debt_cr DOUBLE PRECISION',
      'price_to_ebitda DOUBLE PRECISION',
      'buy_zone_status TEXT',
      'buy_zone_low DOUBLE PRECISION',
      'buy_zone_high DOUBLE PRECISION',
      'drawdown_52w_pct DOUBLE PRECISION',
      'retained_earnings_cr DOUBLE PRECISION',
      'net_profit_cr DOUBLE PRECISION',
      'reserves_cr DOUBLE PRECISION',
      're_to_paid_up_pct DOUBLE PRECISION',
      're_plus_rem_np_pct DOUBLE PRECISION',
      'est_dividend_pct DOUBLE PRECISION',
      'eps_active DOUBLE PRECISION',
      'eps_ttm DOUBLE PRECISION',
      'eps_raw_quarter DOUBLE PRECISION',
      'eps_source TEXT',
      'pe_ttm DOUBLE PRECISION',
    ];
    for (const def of extraCols) {
      await pg.query(`ALTER TABLE quarterly_report_snapshots ADD COLUMN IF NOT EXISTS ${def}`);
    }
  } else if (tableName === 'fundamental_statements') {
    const stmtExtraCols = [
      'share_capital DOUBLE PRECISION',
      'reserves DOUBLE PRECISION',
      'retained_earnings DOUBLE PRECISION',
      'outstanding_shares DOUBLE PRECISION',
      'total_liabilities DOUBLE PRECISION',
      'total_debt DOUBLE PRECISION',
      'cash_and_equivalents DOUBLE PRECISION',
      'operating_cash_flow DOUBLE PRECISION',
      'free_cash_flow DOUBLE PRECISION',
      'deposits DOUBLE PRECISION',
      'loans DOUBLE PRECISION',
      'cd_ratio_pct DOUBLE PRECISION',
      'eps_raw_quarter DOUBLE PRECISION',
      'eps_ttm DOUBLE PRECISION',
      're_to_paid_up_pct DOUBLE PRECISION',
      'updated_at TEXT',
    ];
    for (const def of stmtExtraCols) {
      await pg.query(`ALTER TABLE fundamental_statements ADD COLUMN IF NOT EXISTS ${def}`);
    }
  } else if (tableName === 'undervalued_sniper_watchlist') {
    await pg.query(`
      CREATE TABLE IF NOT EXISTS undervalued_sniper_watchlist (
        symbol TEXT PRIMARY KEY,
        target_buy_price DOUBLE PRECISION,
        thesis_note TEXT,
        primary_archetype TEXT,
        early_signal_score DOUBLE PRECISION,
        alert_enabled INTEGER NOT NULL DEFAULT 1,
        added_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
}

const SPEC_MAP = new Map<string, SyncTableSpec>(SYNC_TABLE_SPECS.map((s) => [s.tableName, s]));

export function getSyncTableSpec(tableName: string): SyncTableSpec | undefined {
  return SPEC_MAP.get(tableName);
}

export function coercePgValue(raw: unknown, kind: SyncColKind): unknown {
  if (raw === null || raw === undefined) return null;
  if (kind === 'text') return String(raw);
  if (kind === 'int') {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }
  if (kind === 'bigint') {
    if (typeof raw === 'bigint') return raw.toString();
    const n = Number(raw);
    return Number.isFinite(n) ? String(Math.round(n)) : null;
  }
  if (kind === 'float') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw;
}

export function buildPgBatchUpsertSql(spec: SyncTableSpec, rowCount: number): string {
  const colNames = spec.columns.map((c) => `"${c.name}"`).join(', ');
  const conflictSet = new Set(spec.conflictCols);
  const numCols = spec.columns.length;
  const tuples: string[] = [];
  for (let r = 0; r < rowCount; r++) {
    const base = r * numCols;
    const placeholders = spec.columns.map((_, idx) => `$${base + idx + 1}`).join(', ');
    tuples.push(`(${placeholders})`);
  }

  const updateCols = spec.columns.filter((c) => !conflictSet.has(c.name));
  if (updateCols.length === 0) {
    const conflictColsSql = spec.conflictCols.map((c) => `"${c}"`).join(', ');
    return `INSERT INTO "${spec.tableName}" (${colNames}) VALUES ${tuples.join(', ')} ON CONFLICT (${conflictColsSql}) DO NOTHING`;
  }

  const assignments = updateCols.map((col) => {
    const qName = `"${col.name}"`;
    if (spec.hasSourcePriority && col.name === 'source_priority') {
      return `${qName} = GREATEST(COALESCE("${spec.tableName}".${qName}, 0), COALESCE(EXCLUDED.${qName}, 0))`;
    }
    if (spec.hasSourcePriority && col.name !== 'updated_at' && col.name !== 'collected_at') {
      return `${qName} = CASE WHEN COALESCE(EXCLUDED."source_priority", 0) >= COALESCE("${spec.tableName}"."source_priority", 0) THEN COALESCE(EXCLUDED.${qName}, "${spec.tableName}".${qName}) ELSE COALESCE("${spec.tableName}".${qName}, EXCLUDED.${qName}) END`;
    }
    if (spec.nullableProtect !== false) {
      return `${qName} = COALESCE(EXCLUDED.${qName}, "${spec.tableName}".${qName})`;
    }
    return `${qName} = EXCLUDED.${qName}`;
  });

  const conflictColsSql = spec.conflictCols.map((c) => `"${c}"`).join(', ');
  return `INSERT INTO "${spec.tableName}" (${colNames}) VALUES ${tuples.join(', ')} ON CONFLICT (${conflictColsSql}) DO UPDATE SET ${assignments.join(', ')}`;
}

async function ensurePostgresParentRows(sqliteDb: SqliteDatabase, pg: PgQueryable): Promise<void> {
  // Ensure any symbol referenced in daily_prices / daily_symbol_indicators exists in symbols
  sqliteDb.exec('SELECT 1');
  const now = new Date().toISOString();
  await pg.query(
    `INSERT INTO "symbols" ("symbol", "name", "sector", "is_equity", "updated_at")
     SELECT DISTINCT dp.symbol, dp.symbol, 'Other', 1, $1
     FROM "daily_prices" dp
     LEFT JOIN "symbols" s ON s.symbol = dp.symbol
     WHERE s.symbol IS NULL
     ON CONFLICT ("symbol") DO NOTHING`,
    [now]
  ).catch(() => {
    // Ignore when daily_prices is not yet populated
  });
}

export interface SyncRunOptions {
  sqliteDb: SqliteDatabase;
  pg: PgQueryable;
  mode?: 'incremental' | 'full' | 'resume';
  tables?: string[];
  batchSize?: number;
  verifyAfterSync?: boolean;
}

export interface TableSyncDetail {
  tableName: string;
  status: 'synced' | 'skipped_unchanged' | 'failed';
  sqliteCount: number;
  postgresCountBefore: number;
  postgresCountAfter: number;
  rowsProcessed: number;
  error?: string;
}

export interface SyncVerificationMismatch {
  tableName: string;
  sqliteCount: number;
  postgresCount: number;
  sampleMismatch?: string;
}

export interface SyncRunResult {
  runId: string;
  mode: 'incremental' | 'full' | 'resume';
  status: 'completed' | 'partial_failed';
  startedAt: string;
  finishedAt: string;
  tablesTotal: number;
  tablesCompleted: number;
  rowsValidated: number;
  rowsUpserted: number;
  rowsSkipped: number;
  verificationPassed: boolean;
  details: TableSyncDetail[];
  mismatches: SyncVerificationMismatch[];
  errorMessage?: string;
}

function getSqliteWatermark(sqliteDb: SqliteDatabase, tableName: string) {
  return sqliteDb.get<{
    table_name: string;
    last_cursor: string | null;
    last_synced_at: string;
    sqlite_row_count: number;
    postgres_row_count: number;
    status: string;
  }>('SELECT * FROM db_sync_watermarks WHERE table_name = ?', [tableName]);
}

function upsertSqliteWatermark(
  sqliteDb: SqliteDatabase,
  params: {
    tableName: string;
    lastRunId: string;
    lastCursor: string | null;
    lastSyncedAt: string;
    sqliteRowCount: number;
    postgresRowCount: number;
    status: string;
    errorMessage?: string | null;
  }
) {
  if (sqliteDb.isReadOnly()) return;
  sqliteDb.run(
    `INSERT INTO db_sync_watermarks (
      table_name, last_run_id, last_cursor, last_synced_at,
      sqlite_row_count, postgres_row_count, status, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(table_name) DO UPDATE SET
      last_run_id = excluded.last_run_id,
      last_cursor = COALESCE(excluded.last_cursor, db_sync_watermarks.last_cursor),
      last_synced_at = excluded.last_synced_at,
      sqlite_row_count = excluded.sqlite_row_count,
      postgres_row_count = excluded.postgres_row_count,
      status = excluded.status,
      error_message = excluded.error_message`,
    [
      params.tableName,
      params.lastRunId,
      params.lastCursor,
      params.lastSyncedAt,
      params.sqliteRowCount,
      params.postgresRowCount,
      params.status,
      params.errorMessage ?? null,
    ]
  );
}

export async function runSqliteToPostgresSync(opts: SyncRunOptions): Promise<SyncRunResult> {
  const mode = opts.mode ?? 'incremental';
  const batchSize = Math.max(25, Math.min(opts.batchSize ?? 250, 1000));
  const startedAt = new Date().toISOString();
  const runId = `pgsync-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const targetSpecs = opts.tables && opts.tables.length > 0
    ? SYNC_TABLE_SPECS.filter((s) => opts.tables!.includes(s.tableName))
    : SYNC_TABLE_SPECS;

  if (!opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `INSERT INTO db_sync_runs (
        run_id, mode, status, started_at, tables_total, tables_completed,
        rows_validated, rows_upserted, rows_skipped, verification_passed, report_json
      ) VALUES (?, ?, 'running', ?, ?, 0, 0, 0, 0, 0, '{}')`,
      [runId, mode, startedAt, targetSpecs.length]
    );
  }

  const details: TableSyncDetail[] = [];
  let tablesCompleted = 0;
  let rowsValidated = 0;
  let rowsUpserted = 0;
  let rowsSkipped = 0;
  let firstError: string | undefined;

  for (const spec of targetSpecs) {
    const table = spec.tableName;
    try {
      if (
        table === 'quarterly_report_snapshots' ||
        table === 'fundamental_statements' ||
        table === 'undervalued_sniper_watchlist'
      ) {
        await ensureQuarterlyAndSniperPgSchema(opts.pg, table);
      }
      const sqliteCountRow = opts.sqliteDb.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${table}"`);
      const sqliteCount = Number(sqliteCountRow?.cnt ?? 0);

      let pgCountBefore = 0;
      try {
        const pgCntRes = await opts.pg.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${table}"`);
        pgCountBefore = Number(pgCntRes.rows[0]?.cnt ?? 0);
      } catch {
        pgCountBefore = 0;
      }

      const watermark = getSqliteWatermark(opts.sqliteDb, table);
      if (mode === 'resume' && watermark?.status === 'synced' && sqliteCount <= pgCountBefore) {
        details.push({
          tableName: table,
          status: 'skipped_unchanged',
          sqliteCount,
          postgresCountBefore: pgCountBefore,
          postgresCountAfter: pgCountBefore,
          rowsProcessed: 0,
        });
        tablesCompleted++;
        rowsSkipped += sqliteCount;
        continue;
      }

      if (sqliteCount === 0) {
        upsertSqliteWatermark(opts.sqliteDb, {
          tableName: table,
          lastRunId: runId,
          lastCursor: watermark?.last_cursor ?? null,
          lastSyncedAt: new Date().toISOString(),
          sqliteRowCount: 0,
          postgresRowCount: pgCountBefore,
          status: 'synced',
          errorMessage: null,
        });
        details.push({
          tableName: table,
          status: 'skipped_unchanged',
          sqliteCount: 0,
          postgresCountBefore: pgCountBefore,
          postgresCountAfter: pgCountBefore,
          rowsProcessed: 0,
        });
        tablesCompleted++;
        continue;
      }

      // Stream candidate rows from SQLite in bounded pages so huge tables (e.g. 423k+ floorsheet contracts) never OOM small containers
      const colSelect = spec.columns.map((c) => `"${c.name}"`).join(', ');
      const useIncrementalCursor =
        mode === 'incremental' &&
        spec.incrementalColumn &&
        watermark?.status === 'synced' &&
        watermark.last_cursor &&
        pgCountBefore >= watermark.postgres_row_count;

      const pageSize = Math.max(batchSize * 4, 2000);
      const runSyncPass = async (incrementalOnly: boolean): Promise<{ processed: number; maxCur: string | null }> => {
        const whereClause =
          incrementalOnly && spec.incrementalColumn && watermark?.last_cursor
            ? `WHERE "${spec.incrementalColumn}" >= ?`
            : '';
        const baseParams: DbPrimitive[] =
          incrementalOnly && spec.incrementalColumn && watermark?.last_cursor
            ? [watermark.last_cursor]
            : [];
        const orderClause = spec.orderBy ? `ORDER BY ${spec.orderBy}` : '';

        const seenParentSymbols = new Set<string>();
        let localMaxCursor: string | null = watermark?.last_cursor ?? null;
        let localProcessed = 0;
        let offset = 0;

        while (true) {
          const rows = opts.sqliteDb.query<DbRow>(
            `SELECT ${colSelect} FROM "${table}" ${whereClause} ${orderClause} LIMIT ? OFFSET ?`,
            [...baseParams, pageSize, offset]
          );
          if (rows.length === 0) break;
          offset += rows.length;
          localProcessed += rows.length;

          // If parent FK table in PG needs symbols pre-populated before daily_prices / indicators:
          if (table === 'daily_prices' || table === 'daily_symbol_indicators') {
            const syms = Array.from(
              new Set(
                rows
                  .map((r) => String(r.symbol || '').trim())
                  .filter((s) => s && !seenParentSymbols.has(s))
              )
            );
            if (syms.length > 0) {
              syms.forEach((s) => seenParentSymbols.add(s));
              const nowIso = new Date().toISOString();
              for (let i = 0; i < syms.length; i += 250) {
                const chunk = syms.slice(i, i + 250);
                const placeholders = chunk
                  .map((_, idx) => `($${idx * 2 + 1}, $${idx * 2 + 1}, 'Other', 1, $${idx * 2 + 2})`)
                  .join(', ');
                const params: unknown[] = [];
                for (const sym of chunk) params.push(sym, nowIso);
                await opts.pg.query(
                  `INSERT INTO "symbols" ("symbol", "name", "sector", "is_equity", "updated_at") VALUES ${placeholders} ON CONFLICT ("symbol") DO NOTHING`,
                  params
                );
              }
            }
          }

          if (table === 'fundamental_statements') {
            const syms = Array.from(
              new Set(
                rows
                  .map((r) => String(r.symbol || '').trim())
                  .filter((s) => s && !seenParentSymbols.has(s))
              )
            );
            if (syms.length > 0) {
              syms.forEach((s) => seenParentSymbols.add(s));
              const nowIso = new Date().toISOString();
              for (let i = 0; i < syms.length; i += 200) {
                const chunk = syms.slice(i, i + 200);
                const placeholders = chunk
                  .map((_, idx) => `($${idx * 2 + 1}, $${idx * 2 + 1}, 'Other', 'Other', $${idx * 2 + 2}, '{}')`)
                  .join(', ');
                const params: unknown[] = [];
                for (const sym of chunk) params.push(sym, nowIso);
                await opts.pg.query(
                  `INSERT INTO "fundamental_ledgers" ("symbol", "company_name", "sector", "sector_group", "updated_at", "official_sources_json") VALUES ${placeholders} ON CONFLICT ("symbol") DO NOTHING`,
                  params
                );
              }
            }
          }

          for (let i = 0; i < rows.length; i += batchSize) {
            let chunk = rows.slice(i, i + batchSize);
            if (spec.conflictCols.length > 0 && chunk.length > 1) {
              const deduped = new Map<string, DbRow>();
              for (const row of chunk) {
                const key = spec.conflictCols.map((c) => String(row[c] ?? '\0')).join('\x1f');
                deduped.set(key, row);
              }
              if (deduped.size < chunk.length) {
                chunk = Array.from(deduped.values());
              }
            }
            const sql = buildPgBatchUpsertSql(spec, chunk.length);
            const params: unknown[] = [];
            for (const row of chunk) {
              rowsValidated++;
              for (const col of spec.columns) {
                params.push(coercePgValue(row[col.name], col.kind));
              }
              if (spec.incrementalColumn && row[spec.incrementalColumn] !== null && row[spec.incrementalColumn] !== undefined) {
                const cVal = String(row[spec.incrementalColumn]);
                if (!localMaxCursor || cVal > localMaxCursor) localMaxCursor = cVal;
              }
            }
            await opts.pg.query(sql, params);
            rowsUpserted += chunk.length;
          }

          if (rows.length < pageSize) break;
        }

        return { processed: localProcessed, maxCur: localMaxCursor };
      };

      const pass1 = await runSyncPass(Boolean(useIncrementalCursor));
      let processedRows = pass1.processed;
      let maxCursor = pass1.maxCur;

      let pgCountAfter = pgCountBefore;
      try {
        const pgCntRes = await opts.pg.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${table}"`);
        pgCountAfter = Number(pgCntRes.rows[0]?.cnt ?? pgCountBefore);
      } catch {
        pgCountAfter = pgCountBefore + processedRows;
      }

      // Self-heal if incremental cursor missed older or NULL-timestamped rows in SQLite
      if (useIncrementalCursor && pgCountAfter < sqliteCount) {
        const pass2 = await runSyncPass(false);
        processedRows += pass2.processed;
        if (pass2.maxCur && (!maxCursor || pass2.maxCur > maxCursor)) maxCursor = pass2.maxCur;
        try {
          const pgCntRes = await opts.pg.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${table}"`);
          pgCountAfter = Number(pgCntRes.rows[0]?.cnt ?? pgCountAfter);
        } catch {
          pgCountAfter = pgCountBefore + processedRows;
        }
      }

      if (
        processedRows > 0 &&
        (table === 'paper_equity_history' || table === 'strategy_auto_runs' || table === 'margin_collection_logs')
      ) {
        await opts.pg
          .query(
            `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1))`
          )
          .catch(() => {});
      }

      upsertSqliteWatermark(opts.sqliteDb, {
        tableName: table,
        lastRunId: runId,
        lastCursor: maxCursor,
        lastSyncedAt: new Date().toISOString(),
        sqliteRowCount: sqliteCount,
        postgresRowCount: pgCountAfter,
        status: 'synced',
        errorMessage: null,
      });

      details.push({
        tableName: table,
        status: 'synced',
        sqliteCount,
        postgresCountBefore: pgCountBefore,
        postgresCountAfter: pgCountAfter,
        rowsProcessed: processedRows,
      });
      tablesCompleted++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!firstError) firstError = `${table}: ${msg}`;
      upsertSqliteWatermark(opts.sqliteDb, {
        tableName: table,
        lastRunId: runId,
        lastCursor: null,
        lastSyncedAt: new Date().toISOString(),
        sqliteRowCount: 0,
        postgresRowCount: 0,
        status: 'failed',
        errorMessage: msg,
      });
      details.push({
        tableName: table,
        status: 'failed',
        sqliteCount: 0,
        postgresCountBefore: 0,
        postgresCountAfter: 0,
        rowsProcessed: 0,
        error: msg,
      });
    }
  }

  await ensurePostgresParentRows(opts.sqliteDb, opts.pg);

  const mismatches: SyncVerificationMismatch[] = [];
  if (opts.verifyAfterSync !== false) {
    for (const detail of details) {
      if (detail.status === 'failed') {
        mismatches.push({
          tableName: detail.tableName,
          sqliteCount: detail.sqliteCount,
          postgresCount: detail.postgresCountAfter,
          sampleMismatch: detail.error,
        });
        continue;
      }
      if (detail.postgresCountAfter < detail.sqliteCount) {
        mismatches.push({
          tableName: detail.tableName,
          sqliteCount: detail.sqliteCount,
          postgresCount: detail.postgresCountAfter,
        });
      }
    }
  }

  const verificationPassed = mismatches.length === 0 && !firstError;
  const finishedAt = new Date().toISOString();
  const status: 'completed' | 'partial_failed' = verificationPassed ? 'completed' : 'partial_failed';

  if (!opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `UPDATE db_sync_runs
       SET status = ?, finished_at = ?, tables_completed = ?, rows_validated = ?,
           rows_upserted = ?, rows_skipped = ?, verification_passed = ?, report_json = ?, error_message = ?
       WHERE run_id = ?`,
      [
        status,
        finishedAt,
        tablesCompleted,
        rowsValidated,
        rowsUpserted,
        rowsSkipped,
        verificationPassed ? 1 : 0,
        JSON.stringify({ mismatches, tablesCount: details.length }),
        firstError ?? null,
        runId,
      ]
    );
  }

  // Persist sync run & watermarks into PostgreSQL for observability
  try {
    await opts.pg.query(
      `INSERT INTO "db_sync_runs" (
        "run_id", "mode", "status", "started_at", "finished_at",
        "tables_total", "tables_completed", "rows_validated", "rows_upserted",
        "rows_skipped", "verification_passed", "report_json", "error_message"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      ON CONFLICT ("run_id") DO UPDATE SET
        "status" = EXCLUDED."status",
        "finished_at" = EXCLUDED."finished_at",
        "tables_completed" = EXCLUDED."tables_completed",
        "rows_validated" = EXCLUDED."rows_validated",
        "rows_upserted" = EXCLUDED."rows_upserted",
        "rows_skipped" = EXCLUDED."rows_skipped",
        "verification_passed" = EXCLUDED."verification_passed",
        "report_json" = EXCLUDED."report_json",
        "error_message" = EXCLUDED."error_message"`,
      [
        runId,
        mode,
        status,
        startedAt,
        finishedAt,
        targetSpecs.length,
        tablesCompleted,
        rowsValidated,
        rowsUpserted,
        rowsSkipped,
        verificationPassed ? 1 : 0,
        JSON.stringify({ mismatches, tablesCount: details.length }),
        firstError ?? null,
      ]
    );
  } catch {
    // Non-fatal if sync metadata table has transient connection issue
  }

  return {
    runId,
    mode,
    status,
    startedAt,
    finishedAt,
    tablesTotal: targetSpecs.length,
    tablesCompleted,
    rowsValidated,
    rowsUpserted,
    rowsSkipped,
    verificationPassed,
    details,
    mismatches,
    errorMessage: firstError,
  };
}

export async function verifyPostgresParity(
  sqliteDb: SqliteDatabase,
  pg: PgQueryable
): Promise<{
  ok: boolean;
  checkedTables: number;
  mismatches: SyncVerificationMismatch[];
}> {
  const mismatches: SyncVerificationMismatch[] = [];
  for (const spec of SYNC_TABLE_SPECS) {
    const sqRow = sqliteDb.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`);
    const sqCount = Number(sqRow?.cnt ?? 0);
    const pgRes = await pg.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`);
    const pgCount = Number(pgRes.rows[0]?.cnt ?? 0);

    let sampleMismatch: string | undefined;
    if (sqCount > 0 && spec.sampleKeyCol && spec.sampleValueCols && spec.sampleValueCols.length > 0) {
      const matchCols = spec.conflictCols.length > 0 ? spec.conflictCols : [spec.sampleKeyCol];
      const sqSample = sqliteDb.get<DbRow>(
        `SELECT ${matchCols.map((c) => `"${c}"`).join(', ')}, ${spec.sampleValueCols.map((c) => `"${c}"`).join(', ')}
         FROM "${spec.tableName}" ORDER BY ${matchCols.map((c) => `"${c}" DESC`).join(', ')} LIMIT 1`
      );
      if (sqSample && matchCols.every((c) => sqSample[c] !== undefined)) {
        const whereSql = matchCols.map((c, idx) => `"${c}" = $${idx + 1}`).join(' AND ');
        const whereParams = matchCols.map((c) => sqSample[c]);
        const pgSampleRes = await pg.query<Record<string, unknown>>(
          `SELECT ${spec.sampleValueCols.map((c) => `"${c}"`).join(', ')}
           FROM "${spec.tableName}" WHERE ${whereSql} LIMIT 1`,
          whereParams
        );
        const keyLabel = matchCols.map((c) => `${c}=${String(sqSample[c])}`).join(', ');
        const pgSample = pgSampleRes.rows[0];
        if (!pgSample) {
          sampleMismatch = `Missing sample key (${keyLabel}) in PostgreSQL`;
        } else {
          for (const vCol of spec.sampleValueCols) {
            const a = sqSample[vCol];
            const b = pgSample[vCol];
            if (a !== null && a !== undefined && b !== null && b !== undefined) {
              const na = Number(a);
              const nb = Number(b);
              if (Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) > 0.01) {
                sampleMismatch = `Value mismatch for ${vCol} on (${keyLabel}): sqlite=${na}, pg=${nb}`;
                break;
              }
            }
          }
        }
      }
    }

    if (pgCount < sqCount || sampleMismatch) {
      mismatches.push({
        tableName: spec.tableName,
        sqliteCount: sqCount,
        postgresCount: pgCount,
        sampleMismatch,
      });
    }
  }
  return {
    ok: mismatches.length === 0,
    checkedTables: SYNC_TABLE_SPECS.length,
    mismatches,
  };
}

export async function hydrateSqliteFromPostgres(opts: {
  sqliteDb: SqliteDatabase;
  pg: PgQueryable;
  onlyIfSqliteEmpty?: boolean;
}): Promise<{ hydratedTables: number; hydratedRows: number }> {
  if (opts.sqliteDb.isReadOnly()) {
    return { hydratedTables: 0, hydratedRows: 0 };
  }
  let hydratedTables = 0;
  let hydratedRows = 0;

  for (const spec of SYNC_TABLE_SPECS) {
    const sqCntRow = opts.sqliteDb.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`);
    const sqCnt = Number(sqCntRow?.cnt ?? 0);
    const pgCntRes = await opts.pg
      .query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`)
      .catch(() => ({ rows: [{ cnt: 0 }] }));
    const pgCnt = Number(pgCntRes.rows[0]?.cnt ?? 0);

    if (pgCnt === 0) continue;
    if (opts.onlyIfSqliteEmpty !== false && sqCnt >= pgCnt) continue;

    const colNames = spec.columns.map((c) => `"${c.name}"`).join(', ');
    const pgRowsRes = await opts.pg
      .query<Record<string, unknown>>(`SELECT ${colNames} FROM "${spec.tableName}"`)
      .catch(() => ({ rows: [] as Record<string, unknown>[] }));

    if (pgRowsRes.rows.length === 0) continue;

    const placeholders = spec.columns.map(() => '?').join(', ');
    const conflictCols = spec.conflictCols.map((c) => `"${c}"`).join(', ');
    const updateCols = spec.columns.filter((c) => !spec.conflictCols.includes(c.name));
    const upsertClause =
      updateCols.length === 0
        ? `ON CONFLICT(${conflictCols}) DO NOTHING`
        : `ON CONFLICT(${conflictCols}) DO UPDATE SET ${updateCols
            .map((c) => `"${c.name}" = COALESCE(excluded."${c.name}", "${spec.tableName}"."${c.name}")`)
            .join(', ')}`;

    const sql = `INSERT INTO "${spec.tableName}" (${colNames}) VALUES (${placeholders}) ${upsertClause}`;
    opts.sqliteDb.transaction(() => {
      for (const row of pgRowsRes.rows) {
        const params: DbPrimitive[] = spec.columns.map((col) => {
          const val = row[col.name];
          if (val === null || val === undefined) return null;
          if (col.kind === 'bigint') {
            const n = Number(val);
            return Number.isFinite(n) ? Math.round(n) : null;
          }
          if (col.kind === 'int') {
            const n = Number(val);
            return Number.isFinite(n) ? Math.trunc(n) : null;
          }
          if (col.kind === 'float') {
            const n = Number(val);
            return Number.isFinite(n) ? n : null;
          }
          return String(val);
        });
        opts.sqliteDb.run(sql, params);
      }
    });
    hydratedTables++;
    hydratedRows += pgRowsRes.rows.length;
  }

  return { hydratedTables, hydratedRows };
}

function upsertPostgresRowsIntoSqlite(
  sqliteDb: SqliteDatabase,
  spec: SyncTableSpec,
  rows: Array<Record<string, unknown>>
): void {
  if (rows.length === 0 || sqliteDb.isReadOnly()) return;
  const colNames = spec.columns.map((c) => `"${c.name}"`).join(', ');
  const placeholders = spec.columns.map(() => '?').join(', ');
  const conflictCols = spec.conflictCols.map((c) => `"${c}"`).join(', ');
  const updateCols = spec.columns.filter((c) => !spec.conflictCols.includes(c.name));
  const upsertClause =
    updateCols.length === 0
      ? `ON CONFLICT(${conflictCols}) DO NOTHING`
      : spec.hasSourcePriority
        ? `ON CONFLICT(${conflictCols}) DO UPDATE SET ${updateCols
            .map((c) => {
              if (c.name === 'source_priority') {
                return `"source_priority" = MAX(COALESCE("${spec.tableName}"."source_priority", 0), COALESCE(excluded."source_priority", 0))`;
              }
              if (c.name === 'updated_at' || c.name === 'collected_at') {
                return `"${c.name}" = COALESCE(excluded."${c.name}", "${spec.tableName}"."${c.name}")`;
              }
              return `"${c.name}" = CASE WHEN COALESCE(excluded."source_priority", 0) >= COALESCE("${spec.tableName}"."source_priority", 0) THEN COALESCE(excluded."${c.name}", "${spec.tableName}"."${c.name}") ELSE COALESCE("${spec.tableName}"."${c.name}", excluded."${c.name}") END`;
            })
            .join(', ')}`
        : `ON CONFLICT(${conflictCols}) DO UPDATE SET ${updateCols
            .map((c) => `"${c.name}" = COALESCE(excluded."${c.name}", "${spec.tableName}"."${c.name}")`)
            .join(', ')}`;

  const sql = `INSERT INTO "${spec.tableName}" (${colNames}) VALUES (${placeholders}) ${upsertClause}`;
  sqliteDb.transaction(() => {
    for (const row of rows) {
      const params: DbPrimitive[] = spec.columns.map((col) => {
        const val = row[col.name];
        if (val === null || val === undefined) return null;
        if (col.kind === 'bigint') {
          const n = Number(val);
          return Number.isFinite(n) ? Math.round(n) : null;
        }
        if (col.kind === 'int') {
          const n = Number(val);
          return Number.isFinite(n) ? Math.trunc(n) : null;
        }
        if (col.kind === 'float') {
          const n = Number(val);
          return Number.isFinite(n) ? n : null;
        }
        return String(val);
      });
      sqliteDb.run(sql, params);
    }
  });
}

const PG_PULL_CURSOR_KEY = 'pg_pull_last_sync_at';

/**
 * Incrementally pulls rows written into PostgreSQL by external workers / GitHub Actions
 * back into the running 24/7 server's local SQLite read cache.
 */
export async function pullUpdatedFromPostgres(opts: {
  sqliteDb: SqliteDatabase;
  pg: PgQueryable;
  sinceIso?: string;
  tables?: string[];
}): Promise<{
  pulledTables: number;
  pulledRows: number;
  changedTables: string[];
  cursorIso: string;
}> {
  if (opts.sqliteDb.isReadOnly()) {
    return { pulledTables: 0, pulledRows: 0, changedTables: [], cursorIso: new Date().toISOString() };
  }

  let effectiveSince = opts.sinceIso;
  if (!effectiveSince) {
    const kvRow = opts.sqliteDb.get<{ value_json: string }>(
      'SELECT value_json FROM app_kv_meta WHERE key = ?',
      [PG_PULL_CURSOR_KEY]
    );
    if (kvRow?.value_json) {
      try {
        const parsed = JSON.parse(kvRow.value_json) as { sinceIso?: string };
        if (parsed.sinceIso) effectiveSince = parsed.sinceIso;
      } catch {
        // ignore malformed cursor
      }
    }
  }

  // If no prior pull cursor exists yet, look back 48 hours for incremental tables
  // and check count mismatches for non-timestamped tables
  const fallbackSince = new Date(Date.now() - 48 * 60 * 60_000).toISOString();
  const sinceTimestamp = effectiveSince || fallbackSince;
  const sinceDateOnly = sinceTimestamp.slice(0, 10);
  const nextCursorIso = new Date().toISOString();

  const targetSpecs =
    opts.tables && opts.tables.length > 0
      ? SYNC_TABLE_SPECS.filter((s) => opts.tables!.includes(s.tableName))
      : SYNC_TABLE_SPECS;

  let pulledTables = 0;
  let pulledRows = 0;
  const changedTables: string[] = [];

  for (const spec of targetSpecs) {
    if (spec.tableName === 'app_kv_meta') continue;
    const colNames = spec.columns.map((c) => `"${c.name}"`).join(', ');
    let rows: Array<Record<string, unknown>> = [];

    if (spec.incrementalColumn) {
      const boundVal = spec.incrementalColumn === 'trading_date' ? sinceDateOnly : sinceTimestamp;
      const res = await opts.pg
        .query<Record<string, unknown>>(
          `SELECT ${colNames} FROM "${spec.tableName}" WHERE "${spec.incrementalColumn}" >= $1`,
          [boundVal]
        )
        .catch(() => ({ rows: [] as Array<Record<string, unknown>> }));
      rows = res.rows;
    } else {
      const sqCntRow = opts.sqliteDb.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`);
      const sqCnt = Number(sqCntRow?.cnt ?? 0);
      const pgCntRes = await opts.pg
        .query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${spec.tableName}"`)
        .catch(() => ({ rows: [{ cnt: 0 }] }));
      const pgCnt = Number(pgCntRes.rows[0]?.cnt ?? 0);
      if (pgCnt > sqCnt) {
        const res = await opts.pg
          .query<Record<string, unknown>>(`SELECT ${colNames} FROM "${spec.tableName}"`)
          .catch(() => ({ rows: [] as Array<Record<string, unknown>> }));
        rows = res.rows;
      }
    }

    if (rows.length > 0) {
      upsertPostgresRowsIntoSqlite(opts.sqliteDb, spec, rows);
      pulledTables++;
      pulledRows += rows.length;
      changedTables.push(spec.tableName);
    }
  }

  opts.sqliteDb.run(
    `INSERT INTO app_kv_meta (key, value_json, version, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [PG_PULL_CURSOR_KEY, JSON.stringify({ sinceIso: nextCursorIso }), nextCursorIso]
  );

  return {
    pulledTables,
    pulledRows,
    changedTables,
    cursorIso: nextCursorIso,
  };
}
