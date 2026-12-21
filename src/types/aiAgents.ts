export type AiAgentPersona = 'trader' | 'value_investor' | 'dual_debate';

export type AiAgentVerdictAction =
  | 'BUY'
  | 'ACCUMULATE'
  | 'HOLD'
  | 'WATCH'
  | 'AVOID'
  | 'SELL';

export interface AiAgentToolCallTrace {
  name: string;
  args: Record<string, unknown>;
  summary: string;
}

export interface AiAgentHistoryItem {
  role: 'user' | 'assistant';
  persona?: AiAgentPersona;
  content: string;
}

export interface AiAgentPersonaResponse {
  persona: 'trader' | 'value_investor';
  label: string;
  reply: string;
  verdictAction: AiAgentVerdictAction | null;
  conviction: number | null;
  toolCalls: AiAgentToolCallTrace[];
  mentionedSymbols: string[];
}

export interface AiAgentDualDebateResult {
  trader: AiAgentPersonaResponse;
  valueInvestor: AiAgentPersonaResponse;
  consensusLabel: string;
  alignmentSummary: string;
}

export interface AiAgentDataCoverage {
  latestMarketDate: string | null;
  marketSessions: number;
  symbolsInScreener: number;
  mutualFundSchemes: number;
  mutualFundMonthLabel: string | null;
  floorSheetSessions: number;
  floorSheetStartDate: string | null;
  floorSheetEndDate: string | null;
}

export interface AiAgentStatusResponse {
  configured: boolean;
  model: string;
  dataCoverage: AiAgentDataCoverage;
}

export interface AiAgentChatRequest {
  persona: AiAgentPersona;
  message: string;
  symbol?: string | null;
  compareSymbol?: string | null;
  history?: AiAgentHistoryItem[];
}

export interface AiAgentChatResponse {
  runId?: string;
  persona: AiAgentPersona;
  model: string;
  generatedAt: string;
  reply: string;
  verdictAction: AiAgentVerdictAction | null;
  conviction: number | null;
  toolCalls: AiAgentToolCallTrace[];
  mentionedSymbols: string[];
  dual: AiAgentDualDebateResult | null;
  dataCoverage: AiAgentDataCoverage;
}

export interface AiAgentSavedRun {
  id: string;
  persona: AiAgentPersona;
  symbol: string | null;
  compareSymbol: string | null;
  prompt: string;
  model: string;
  consensusLabel: string | null;
  traderVerdict: AiAgentVerdictAction | null;
  traderConviction: number | null;
  valueVerdict: AiAgentVerdictAction | null;
  valueConviction: number | null;
  response: AiAgentChatResponse;
  createdAt: string;
}

export interface AiAgentHistoryResponse {
  runs: AiAgentSavedRun[];
  total: number;
}
