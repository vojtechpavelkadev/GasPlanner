import {
    DATA_FIELD_KEYS,
    NEXT_STOP_TYPES,
    WARNING_TYPES,
    DataFieldKey,
    NextStopType,
    WarningType,
} from '../schemas';

export { DATA_FIELD_KEYS, NEXT_STOP_TYPES, WARNING_TYPES };
export type { DataFieldKey, NextStopType, WarningType };

/**
 * Dataset snapshot contract emitted by ComputerDisplayMapper for a single second
 * of a simulated dive (computers/plugin.md, Section 4).
 */

export interface ActiveWarningParams {
    gasName?: string;
    o2Percent?: number;
    hePercent?: number;
    mod?: number;
    depth?: number;
    ceiling?: number;
    ascentSpeed?: number;
}

export interface ActiveWarning {
    type: WarningType;
    /** Timestamp (seconds) when the underlying event started */
    triggeredAt: number;
    /** Optional contextual placeholders for message templates */
    params?: ActiveWarningParams;
}

/**
 * Complete snapshot of all displayable values for a single second of the dive.
 * Numeric values are normalized to metric display units in v1.
 * Undefined means the value is not applicable at this moment (e.g., no active stop).
 */
export interface ComputerDisplayFrame {
    // --- Directly available from scuba-physics RunTimePoint ---
    /** Elapsed dive time in seconds */
    runTime: number;
    /** Current depth in meters */
    depth: number;
    /** Maximum depth reached so far in meters */
    maxDepth: number;
    /** Time-weighted average depth so far in meters */
    averageDepth: number;
    /** Current decompression ceiling in meters (0 = no deco ceiling) */
    ceiling: number;
    /** Current ascent speed in meters per minute (converted from RunTimePoint.ascentSpeed * 60) */
    ascentSpeed: number;
    /** Leading tissue loading percentage (0..100, 100 = NDL reached / deco) */
    tissuesLoading: number;
    /** Remaining no-decompression limit in seconds (0 in deco, Infinity at surface / >1000 min) */
    ndl: number;
    /** Remaining total time to surface in seconds */
    tts: number;

    // --- Derived by host adapter from RunTimePoint, ComputerEvent[], and DiveSchedule ---
    /** Target depth of the current/next decompression or safety stop in meters */
    nextStopDepth?: number;
    /** Total planned duration of nextStop in seconds */
    nextStopDuration?: number;
    /** Remaining time of nextStop in seconds when currently executing it; otherwise total duration */
    nextStopRemaining?: number;
    /** Kind of next stop: 'deco' | 'safety' | undefined */
    nextStopType?: NextStopType;
    /** Current breathing gas name (e.g., 'Air', 'EAN32', 'EAN50', 'Trimix 21/35') */
    activeGasName?: string;
    /** Current breathing gas oxygen percentage (0..100) */
    activeGasFO2?: number;
    /** Current breathing gas helium percentage (0..100) */
    activeGasFHe?: number;
    /** Current breathing gas MOD in meters */
    activeGasMod?: number;
    /** Current inspired partial pressure of oxygen in bar */
    ppO2?: number;
    /** Configured gradient factor low (0..100) */
    gfLow?: number;
    /** Configured gradient factor high (0..100) */
    gfHigh?: number;
    /** Simulated or current wall-clock time as seconds since midnight (0..86399) */
    timeOfDay?: number;

    // --- Active warnings at this moment ---
    warnings: ActiveWarning[];
}
