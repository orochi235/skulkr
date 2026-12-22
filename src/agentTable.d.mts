/** Types for `agentTable.mjs`, which the dashboard's tests import too. */
export interface AgentRow { readonly harness: string; readonly model: string | null; readonly effort: string | null }
export interface AgentTable { readonly [stage: string]: AgentRow; readonly delve: AgentRow & { readonly sources: readonly AgentRow[] } }
export declare const agentsPath: (env?: Record<string, string | undefined>) => string;
export declare const TABLE_STAGES: readonly string[];
export declare const DEFAULT_ROWS: Readonly<Record<string, AgentRow>> & { readonly delve: { readonly sources: readonly AgentRow[] } };
export declare const tableFrom: (raw: unknown) => AgentTable;
export declare const agentTable: (path?: string) => AgentTable;
export declare const withAgentRows: <T>(cfg: T, rows: Readonly<Record<string, AgentRow | readonly AgentRow[]>>) => T;
export declare const agentRowOf: (cfg: unknown, stage: string) => AgentRow;
export declare const delveSourcesOf: (cfg?: unknown) => readonly AgentRow[];
export declare const delveSourceNamesOf: (cfg?: unknown) => string[];
export declare const rowWith: (cfg: unknown, stage: string, harness: string) => AgentRow;
export declare const storedRowsOf: (path?: string) => Record<string, unknown>;
export declare const writeAgentRow: (stage: string, next: AgentRow, path?: string) => void;
export declare const writeDelveSources: (sources: readonly AgentRow[], path?: string) => void;
