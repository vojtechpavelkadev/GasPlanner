import { Injectable } from '@angular/core';
import {
    BreathingModelFactory,
    ComputerData,
    ComputerEvent,
    ComputerEventType,
    DepthConverter,
    DepthConverterFactory,
    DepthLevels,
    Gas,
    GasSwitchCalculator,
    GasSwitchEvent,
    NitroxCalculator,
    OptionDefaults,
    Options,
    Precision,
    RunTimePoint,
    Segment,
    Tank,
} from 'scuba-physics';
import { DiveSchedule } from '../../dive.schedules';
import {
    ActiveWarning,
    ComputerDisplayFrame,
    DEFAULT_WARNING_DISPLAY_SECONDS,
    NextStopType,
    WarningsConfig,
    WarningType,
} from '../models';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 86400;

/**
 * Optional host dive context supplied alongside ComputerData to derive gas properties,
 * ppO2, gradient factors, wall-clock time, and per-screen warning display windows.
 */
export interface ComputerDisplayContext {
    /** Calculated dive profile segments (DiveResults.profile) used to determine active gas and ascent phase */
    profile?: readonly Segment[];
    /** Dive calculation options (gradient factors, environment, ppO2 limits, rebreather mode) */
    options?: Options;
    /** Dive tanks (used for fallback gas resolution and CCR breathing model) */
    tanks?: readonly Tank[];
    /** Diver RMV in liters/minute (used for pSCR breathing model) */
    diverRmv?: number;
    /** Optional simulated dive start time of day in seconds since midnight (0..86399) */
    diveStartTimeOfDay?: number;
    /** Optional active screen warning configuration for per-rule displaySeconds overrides */
    warningsConfig?: WarningsConfig;
}

interface ActiveGasSnapshot {
    gas?: Gas;
    gasName?: string;
    isAscent: boolean;
    isDecoGas: boolean;
}

/**
 * Host adapter mapping scuba-physics ComputerData + DiveSchedule context at playback time t
 * into a flat, unit-normalized ComputerDisplayFrame decoupled from scuba-physics internals.
 */
@Injectable()
export class ComputerDisplayMapper {
    /** Builds a ComputerDisplayContext from an existing GasPlanner DiveSchedule. */
    public static contextFromSchedule(
        schedule: DiveSchedule,
        warningsConfig?: WarningsConfig,
        diveStartTimeOfDay?: number
    ): ComputerDisplayContext {
        return {
            profile: schedule.diveResult.profile,
            options: schedule.optionsService.getOptions(),
            tanks: schedule.tanksService.tankData,
            diverRmv: schedule.optionsService.getDiver().rmv,
            diveStartTimeOfDay: diveStartTimeOfDay,
            warningsConfig: warningsConfig,
        };
    }

    /**
     * Maps ComputerData at the given playback runTime (in seconds) into a ComputerDisplayFrame.
     * Returns undefined if ComputerData contains no profile samples.
     */
    public map(
        computerData: ComputerData,
        runTime: number,
        context?: ComputerDisplayContext
    ): ComputerDisplayFrame | undefined {
        const profile = computerData.profile;
        if (profile.length === 0) {
            return undefined;
        }

        const clampedIndex = Math.min(Math.max(Math.floor(runTime), 0), profile.length - 1);
        const point = profile[clampedIndex];
        return this.mapPoint(point, computerData, context);
    }

    /** Maps a specific RunTimePoint sample along with its surrounding ComputerData and dive context. */
    public mapPoint(
        point: RunTimePoint,
        computerData: ComputerData,
        context?: ComputerDisplayContext
    ): ComputerDisplayFrame {
        const options = context?.options;
        const gasSnapshot = this.resolveActiveGas(point.runTime, computerData.events, context);
        const gasMetrics = this.computeGasMetrics(point.depth, gasSnapshot, context);
        const stopFields = this.extractStopFields(point);

        const warnings = this.resolveActiveWarnings(point, computerData, gasMetrics, context);

        return {
            runTime: point.runTime,
            depth: point.depth,
            maxDepth: point.maxDepth,
            averageDepth: point.averageDepth,
            ceiling: point.ceiling,
            ascentSpeed: point.ascentSpeed * SECONDS_PER_MINUTE,
            tissuesLoading: point.tissuesLoading,
            ndl: point.ndl,
            tts: point.tts,
            nextStopDepth: stopFields.depth,
            nextStopDuration: stopFields.duration,
            nextStopRemaining: stopFields.remaining,
            nextStopType: stopFields.type,
            activeGasName: gasMetrics.gasName,
            activeGasFO2: gasMetrics.o2Percent,
            activeGasFHe: gasMetrics.hePercent,
            activeGasMod: gasMetrics.mod,
            ppO2: gasMetrics.ppO2,
            gfLow: options ? Math.round(options.gfLow * 100) : undefined,
            gfHigh: options ? Math.round(options.gfHigh * 100) : undefined,
            timeOfDay: this.computeTimeOfDay(point.runTime, context?.diveStartTimeOfDay),
            warnings: warnings,
        };
    }

    private extractStopFields(point: RunTimePoint): {
        depth?: number;
        duration?: number;
        remaining?: number;
        type?: NextStopType;
    } {
        const nextStop = point.nextStop;
        if (!nextStop) {
            return {};
        }

        const remaining = point.runTime >= nextStop.runTime
            ? Math.max(0, nextStop.runTime + nextStop.duration - point.runTime)
            : nextStop.duration;

        const stopType: NextStopType = nextStop.type === ComputerEventType.stop ? 'deco' : 'safety';

        return {
            depth: nextStop.depth,
            duration: nextStop.duration,
            remaining: remaining,
            type: stopType,
        };
    }

    private resolveActiveGas(
        runTime: number,
        events: readonly ComputerEvent[],
        context?: ComputerDisplayContext
    ): ActiveGasSnapshot {
        const segments = context?.profile;
        if (segments && segments.length > 0) {
            const startAscentTime = this.findStartAscentTime(segments);
            const bottomGas = segments[0].gas;
            let elapsed = 0;

            for (let i = 0; i < segments.length; i++) {
                const segment = segments[i];
                const endTime = elapsed + segment.duration;

                if (runTime <= endTime || i === segments.length - 1) {
                    const isAscent = runTime >= startAscentTime;
                    const isDecoGas = isAscent && !segment.gas.compositionEquals(bottomGas);
                    return {
                        gas: segment.gas,
                        gasName: segment.gas.name,
                        isAscent: isAscent,
                        isDecoGas: isDecoGas,
                    };
                }

                elapsed = endTime;
            }
        }

        const tanks = context?.tanks ?? [];
        const initialGas = tanks[0]?.gas;
        let lastSwitch: GasSwitchEvent | undefined;

        for (const event of events) {
            if (event.type === ComputerEventType.gasSwitch && event.runTime <= runTime) {
                lastSwitch = event as GasSwitchEvent;
            }
        }

        if (lastSwitch) {
            const matchedGas = this.findGasByName(lastSwitch.gasName, context);
            return {
                gas: matchedGas,
                gasName: lastSwitch.gasName,
                isAscent: true,
                isDecoGas: true,
            };
        }

        return {
            gas: initialGas,
            gasName: initialGas?.name,
            isAscent: false,
            isDecoGas: false,
        };
    }

    private computeGasMetrics(
        depth: number,
        snapshot: ActiveGasSnapshot,
        context?: ComputerDisplayContext
    ): {
        gasName?: string;
        o2Percent?: number;
        hePercent?: number;
        mod?: number;
        ppO2?: number;
    } {
        const gas = snapshot.gas;
        if (!gas) {
            return { gasName: snapshot.gasName };
        }

        const options = context?.options;
        const o2Percent = Math.round(gas.fO2 * 100);
        const hePercent = Math.round(gas.fHe * 100);
        const ppO2Limit = snapshot.isDecoGas
            ? (options?.maxDecoPpO2 ?? OptionDefaults.maxDecoPpO2)
            : (options?.maxPpO2 ?? OptionDefaults.maxPpO2);

        const simpleConverter = DepthConverter.simple();
        const nitroxCalculator = new NitroxCalculator(simpleConverter);
        const mod = nitroxCalculator.mod(ppO2Limit, gas.fO2 * 100);

        const depthConverter = options ? new DepthConverterFactory(options).create() : simpleConverter;
        let ppO2: number;

        if (options) {
            const rmv = context?.diverRmv ?? 20;
            const tanks = context?.tanks ? [...context.tanks] : [];
            const breathingModel = BreathingModelFactory.create(options, rmv, tanks, depthConverter);
            ppO2 = breathingModel.ppO2(gas, depth, snapshot.isAscent);
        } else {
            ppO2 = gas.fO2 * depthConverter.toBar(depth);
        }

        return {
            gasName: snapshot.gasName ?? gas.name,
            o2Percent: o2Percent,
            hePercent: hePercent,
            mod: mod,
            ppO2: Precision.round(ppO2, 3),
        };
    }

    private computeTimeOfDay(runTime: number, diveStartTimeOfDay?: number): number | undefined {
        if (diveStartTimeOfDay === undefined || !Number.isFinite(diveStartTimeOfDay)) {
            return undefined;
        }

        const total = Math.floor(diveStartTimeOfDay + runTime);
        return ((total % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
    }

    private resolveActiveWarnings(
        point: RunTimePoint,
        computerData: ComputerData,
        gasMetrics: { gasName?: string; o2Percent?: number; hePercent?: number; mod?: number },
        context?: ComputerDisplayContext
    ): ActiveWarning[] {
        const activeByType = new Map<WarningType, ActiveWarning>();
        const ascentSpeedPerMin = Precision.round(point.ascentSpeed * SECONDS_PER_MINUTE, 1);

        const register = (warning: ActiveWarning): void => {
            const existing = activeByType.get(warning.type);
            if (!existing || warning.triggeredAt >= existing.triggeredAt) {
                activeByType.set(warning.type, warning);
            }
        };

        for (const event of computerData.events) {
            const warningType = this.mapEventTypeToWarningType(event.type);
            if (!warningType) {
                continue;
            }

            const windowSeconds = this.displaySecondsFor(warningType, context?.warningsConfig);
            if (point.runTime < event.runTime || point.runTime > event.runTime + windowSeconds) {
                continue;
            }

            if (warningType === 'gasSwitch') {
                const switchEvent = event as GasSwitchEvent;
                const switchedGas = this.findGasByName(switchEvent.gasName, context);
                const switchMod = switchedGas ? this.computeGasSwitchMod(switchedGas, context?.options) : undefined;

                register({
                    type: 'gasSwitch',
                    triggeredAt: event.runTime,
                    params: {
                        gasName: switchEvent.gasName,
                        o2Percent: switchedGas ? Math.round(switchedGas.fO2 * 100) : undefined,
                        hePercent: switchedGas ? Math.round(switchedGas.fHe * 100) : undefined,
                        mod: switchMod,
                        depth: event.depth,
                    },
                });
            } else if (warningType === 'brokenCeiling') {
                register({
                    type: 'brokenCeiling',
                    triggeredAt: event.runTime,
                    params: {
                        depth: point.depth,
                        ceiling: point.ceiling,
                    },
                });
            } else if (warningType === 'highAscentSpeed') {
                register({
                    type: 'highAscentSpeed',
                    triggeredAt: event.runTime,
                    params: {
                        ascentSpeed: ascentSpeedPerMin,
                        depth: point.depth,
                    },
                });
            } else {
                register({
                    type: warningType,
                    triggeredAt: event.runTime,
                    params: {
                        gasName: gasMetrics.gasName,
                        o2Percent: gasMetrics.o2Percent,
                        hePercent: gasMetrics.hePercent,
                        mod: gasMetrics.mod,
                        depth: point.depth,
                    },
                });
            }
        }

        // Continuous condition check for brokenCeiling while depth < ceiling
        if (point.ceiling > 0 && point.depth < point.ceiling && !activeByType.has('brokenCeiling')) {
            register({
                type: 'brokenCeiling',
                triggeredAt: point.runTime,
                params: {
                    depth: point.depth,
                    ceiling: point.ceiling,
                },
            });
        }

        // Derive decoEntry at the first second where ceiling rises above 0
        const decoEntryTime = this.findDecoEntryTime(computerData.profile);
        if (decoEntryTime !== undefined) {
            const decoWindow = this.displaySecondsFor('decoEntry', context?.warningsConfig);
            if (point.runTime >= decoEntryTime && point.runTime <= decoEntryTime + decoWindow) {
                register({
                    type: 'decoEntry',
                    triggeredAt: decoEntryTime,
                    params: {
                        depth: point.depth,
                        ceiling: point.ceiling,
                    },
                });
            }
        }

        return Array.from(activeByType.values());
    }

    private findDecoEntryTime(profile: readonly RunTimePoint[]): number | undefined {
        for (const sample of profile) {
            if (sample.ceiling > 0) {
                return sample.runTime;
            }
        }

        return undefined;
    }

    private findStartAscentTime(segments: readonly Segment[]): number {
        let maxDepth = 0;
        for (const segment of segments) {
            if (segment.endDepth > maxDepth) {
                maxDepth = segment.endDepth;
            }
        }

        let lastDeepestIndex = -1;
        for (let i = segments.length - 1; i >= 0; i--) {
            if (segments[i].endDepth === maxDepth) {
                lastDeepestIndex = i;
                break;
            }
        }

        let duration = 0;
        for (let i = 0; i <= lastDeepestIndex; i++) {
            duration += segments[i].duration;
        }

        return duration;
    }

    private findGasByName(gasName: string, context?: ComputerDisplayContext): Gas | undefined {
        const tanks = context?.tanks ?? [];
        for (const tank of tanks) {
            if (tank.gas.name === gasName) {
                return tank.gas;
            }
        }

        const segments = context?.profile ?? [];
        for (const segment of segments) {
            if (segment.gas.name === gasName) {
                return segment.gas;
            }
        }

        return undefined;
    }

    private computeGasSwitchMod(gas: Gas, options?: Options): number {
        const simpleConverter = DepthConverter.simple();
        const maxDecoPpO2 = options?.maxDecoPpO2 ?? OptionDefaults.maxDecoPpO2;

        if (options) {
            const levels = new DepthLevels(simpleConverter, options);
            const switchCalculator = new GasSwitchCalculator(levels);
            return switchCalculator.gasSwitch(maxDecoPpO2, gas.fO2 * 100);
        }

        const nitroxCalculator = new NitroxCalculator(simpleConverter);
        return Math.floor(nitroxCalculator.mod(maxDecoPpO2, gas.fO2 * 100));
    }

    private displaySecondsFor(type: WarningType, warningsConfig?: WarningsConfig): number {
        return warningsConfig?.rules[type]?.displaySeconds
            ?? warningsConfig?.defaultDisplaySeconds
            ?? DEFAULT_WARNING_DISPLAY_SECONDS;
    }

    private mapEventTypeToWarningType(eventType: ComputerEventType): WarningType | undefined {
        switch (eventType) {
            case ComputerEventType.highPpO2:
                return 'highPpO2';
            case ComputerEventType.lowPpO2:
                return 'lowPpO2';
            case ComputerEventType.brokenCeiling:
                return 'brokenCeiling';
            case ComputerEventType.gasSwitch:
                return 'gasSwitch';
            case ComputerEventType.highAscentSpeed:
                return 'highAscentSpeed';
            default:
                return undefined;
        }
    }
}
