/** Types for `stops.mjs`, which the dashboard's tests import too. */
export interface Gate { readonly on: boolean; readonly at: number | { readonly times: number } }
export type GateTable = Readonly<Record<string, Gate | number>>;
export interface TenantConfig { readonly name: string; readonly cfg: any }
export declare const GATES: readonly string[];
export declare const COUNTED: readonly string[];
export declare const GATE_ROWS: readonly string[];
export declare const DEFAULT_GATES: GateTable;
export declare const STOP_KEYS: readonly string[];
export declare const saturateKeysOf: (table: any) => Record<string, any>;
export declare const gatesPath: (env?: Record<string, string | undefined>) => string;
export declare const tenantGatesPath: (cfg: any, env?: Record<string, string | undefined>) => string | null;
export declare const storedGatesOf: (path?: string | null) => GateTable;
export declare const machineGates: () => GateTable;
export declare const gatesFor: (cfg: any) => GateTable;
export declare const setGates: (cfg: any, patch: Readonly<Record<string, unknown>>, more?: { unset?: readonly string[]; tenants?: readonly TenantConfig[] }) => void;
export declare const liveStops: <T>(cfg: T) => T;
export declare const saturateWith: (saturate: any, patch: any) => any;
