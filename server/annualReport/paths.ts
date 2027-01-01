import fs from 'node:fs';
import path from 'node:path';

export interface AnnualReportPaths {
  root: string;
  raw: string;
  extracted: string;
  archive: string;
  metadata: string;
}

export function getAnnualReportRoot(projectRoot = process.cwd()): string {
  return path.resolve(projectRoot, 'annual_report');
}

export function ensureAnnualReportDirectories(projectRoot = process.cwd()): AnnualReportPaths {
  const root = getAnnualReportRoot(projectRoot);
  const paths: AnnualReportPaths = {
    root,
    raw: path.join(root, 'raw'),
    extracted: path.join(root, 'extracted'),
    archive: path.join(root, 'archive'),
    metadata: path.join(root, 'metadata'),
  };
  for (const dir of [paths.root, paths.raw, paths.extracted, paths.archive, paths.metadata]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return paths;
}

export function sanitizeSymbolForPath(symbol: string): string {
  const clean = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  if (!clean) throw new Error('Invalid company symbol for annual report path');
  return clean;
}

export function sanitizeFyForFilename(fiscalYear: string): string {
  const clean = String(fiscalYear || '')
    .trim()
    .replace(/\//g, '-')
    .replace(/[^0-9A-Za-z_-]/g, '');
  if (!clean) throw new Error('Invalid fiscal year for annual report filename');
  return clean;
}

/**
 * Resolves a relative path strictly inside annual_report/ to prevent directory traversal.
 */
export function safeAnnualResolve(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, ...segments);
  const rel = path.relative(resolvedBase, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Blocked unsafe path outside annual_report directory');
  }
  return target;
}

export function getAnnualPdfPath(symbol: string, fiscalYear: string, projectRoot = process.cwd()): string {
  const paths = ensureAnnualReportDirectories(projectRoot);
  const sym = sanitizeSymbolForPath(symbol);
  const fy = sanitizeFyForFilename(fiscalYear);
  const symDir = safeAnnualResolve(paths.raw, sym);
  if (!fs.existsSync(symDir)) fs.mkdirSync(symDir, { recursive: true });
  return safeAnnualResolve(symDir, `${fy}.pdf`);
}

export function getAnnualExtractedPath(symbol: string, fiscalYear: string, projectRoot = process.cwd()): string {
  const paths = ensureAnnualReportDirectories(projectRoot);
  const sym = sanitizeSymbolForPath(symbol);
  const fy = sanitizeFyForFilename(fiscalYear);
  const symDir = safeAnnualResolve(paths.extracted, sym);
  if (!fs.existsSync(symDir)) fs.mkdirSync(symDir, { recursive: true });
  return safeAnnualResolve(symDir, `${fy}.json`);
}

export function getAnnualMetadataPath(symbol: string, fiscalYear: string, projectRoot = process.cwd()): string {
  const paths = ensureAnnualReportDirectories(projectRoot);
  const sym = sanitizeSymbolForPath(symbol);
  const fy = sanitizeFyForFilename(fiscalYear);
  return safeAnnualResolve(paths.metadata, `${sym}_${fy}.json`);
}
