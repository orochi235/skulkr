/** Types for `agentTable.mjs`, which the dashboard's tests import too. */
export interface AgentRow { readonly harness: string; readonly model: string | null; readonly effort: string | null }
/** The fields a file sets in a row; one it leaves out follows the table behind. */
export interface AgentFields { readonly harness?: string; readonly model?: string | null; readonly effort?: string | null }
export interface AgentTable { readonly [stage: string]: AgentRow; readonly delve: AgentRow & { readonly sources: readonly AgentRow[] } }
export declare const agentsPath: (env?: Record<string, string | undefined>) => string;
export declare const tenantAgentsPath: (cfg: unknown, env?: Record<string, string | undefined>) => string | null;
export declare const withState: <T>(cfg: T, state: string) => T;
export declare const machineScope: <T>(cfg: T) => T;
export declare const tenantRowsOf: (cfg: unknown) => Partial<AgentTable>;
export declare const tableFor: (cfg?: unknown) => AgentTable;
export declare const TABLE_STAGES: readonly string[];
export declare const DEFAULT_ROWS: Readonly<Record<string, AgentRow>> & { readonly delve: { readonly sources: readonly AgentRow[] } };
export declare const tableFrom: (raw: unknown) => AgentTable;
export declare const agentTable: (path?: string) => AgentTable;
export declare const withAgentRows: <T>(cfg: T, rows: Readonly<Record<string, AgentRow | readonly AgentRow[]>>) => T;
export declare const agentRowOf: (cfg: unknown, stage: string) => AgentRow;
export declare const delveSourcesOf: (cfg?: unknown) => readonly AgentRow[];
export declare const delveSourceNamesOf: (cfg?: unknown) => string[];
export declare const rowWith: (cfg: unknown, stage: string, harness: string) => AgentRow;
export declare const behindFor: (table: AgentTable, stage: string, harness: string) => AgentRow;
export declare const storedFieldsOf: (path?: string) => Readonly<Record<string, AgentFields & { readonly sources?: readonly AgentFields[] }>>;
export declare const ACCOUNT: string;
export declare const storedAccountOf: (path?: string) => string | null;
export declare const accountSetFor: (cfg?: unknown) => string | null;
export declare const writeAccount: (dir: string, path?: string) => void;
export declare const writeAgentRow: (stage: string, next: AgentFields, path?: string) => void;
export declare const writeDelveSources: (sources: readonly AgentFields[], path?: string) => void;
export declare const removeAgentRows: (stages: readonly string[], path?: string) => void;
