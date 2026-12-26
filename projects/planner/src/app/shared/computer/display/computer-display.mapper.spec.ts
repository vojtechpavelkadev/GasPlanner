import {
    ComputerData,
    ComputerEventType,
    Gas,
    GasSwitchEvent,
    Options,
    RunTimePoint,
    Segment,
    StandardGases,
    StopEvent,
    Tank,
} from 'scuba-physics';
import { ComputerDisplayMapper } from './computer-display.mapper';
import { WarningsConfig } from '../models';

describe('ComputerDisplayMapper', () => {
    let mapper: ComputerDisplayMapper;

    const makePoint = (overrides: Partial<RunTimePoint> = {}): RunTimePoint => ({
        runTime: 0,
        depth: 0,
        maxDepth: 0,
        averageDepth: 0,
        ceiling: 0,
        ascentSpeed: 0,
        tissuesLoading: 0,
        ndl: Number.POSITIVE_INFINITY,
        tts: 0,
        ...overrides,
    });

    beforeEach(() => {
        mapper = new ComputerDisplayMapper();
    });

    it('returns undefined when ComputerData profile is empty', () => {
        const empty: ComputerData = { profile: [], events: [] };
        expect(mapper.map(empty, 0)).toBeUndefined();
    });

    it('maps direct RunTimePoint fields, converts ascentSpeed to m/min, and maps gradient factors and timeOfDay', () => {
        const options = new Options(0.4, 0.85, 1.4, 1.6);
        const air = StandardGases.air;
        const segments = [
            new Segment(0, 30, air, 100),
            new Segment(30, 30, air, 500),
        ];
        const point = makePoint({
            runTime: 1,
            depth: 20,
            maxDepth: 30,
            averageDepth: 15,
            ceiling: 0,
            ascentSpeed: 0.15, // 9 m/min
            tissuesLoading: 42,
            ndl: 1200,
            tts: 300,
        });
        const data: ComputerData = {
            profile: [makePoint({ runTime: 0 }), point],
            events: [],
        };

        const frame = mapper.map(data, 1, {
            profile: segments,
            options: options,
            tanks: [new Tank(12, 200, 21)],
            diveStartTimeOfDay: 86399, // wraps past midnight by +1s -> 0
        });

        expect(frame).toBeDefined();
        expect(frame?.runTime).toBe(1);
        expect(frame?.depth).toBe(20);
        expect(frame?.ascentSpeed).toBeCloseTo(9, 5);
        expect(frame?.activeGasName).toBe('Air');
        expect(frame?.activeGasFO2).toBe(21);
        expect(frame?.activeGasFHe).toBe(0);
        expect(frame?.activeGasMod).toBeCloseTo(56.98, 1);
        expect(frame?.ppO2).toBeGreaterThan(0.6);
        expect(frame?.gfLow).toBe(40);
        expect(frame?.gfHigh).toBe(85);
        expect(frame?.timeOfDay).toBe(0);
    });

    it('calculates nextStopRemaining before and during a stop and maps deco vs safety stop types', () => {
        const decoStop: StopEvent = {
            type: ComputerEventType.stop,
            runTime: 100,
            depth: 6,
            duration: 180,
        };
        const safetyStop: StopEvent = {
            type: ComputerEventType.safetyStop,
            runTime: 300,
            depth: 3,
            duration: 180,
        };

        const beforeStop = makePoint({ runTime: 80, depth: 12, nextStop: decoStop });
        const duringDeco = makePoint({ runTime: 150, depth: 6, nextStop: decoStop });
        const duringSafety = makePoint({ runTime: 360, depth: 3, nextStop: safetyStop });
        const data: ComputerData = { profile: [beforeStop, duringDeco, duringSafety], events: [decoStop, safetyStop] };

        const frameBefore = mapper.mapPoint(beforeStop, data);
        expect(frameBefore.nextStopDepth).toBe(6);
        expect(frameBefore.nextStopDuration).toBe(180);
        expect(frameBefore.nextStopRemaining).toBe(180);
        expect(frameBefore.nextStopType).toBe('deco');

        const frameDuring = mapper.mapPoint(duringDeco, data);
        expect(frameDuring.nextStopRemaining).toBe(130);
        expect(frameDuring.nextStopType).toBe('deco');

        const frameSafety = mapper.mapPoint(duringSafety, data);
        expect(frameSafety.nextStopDepth).toBe(3);
        expect(frameSafety.nextStopRemaining).toBe(120);
        expect(frameSafety.nextStopType).toBe('safety');
    });

    it('resolves active warnings including gasSwitch params, brokenCeiling condition, decoEntry, and custom displaySeconds', () => {
        const options = new Options(0.4, 0.85, 1.4, 1.6);
        const bottomTank = new Tank(12, 200, 21);
        const decoTank = new Tank(7, 200, 50);
        const gasSwitch: GasSwitchEvent = {
            type: ComputerEventType.gasSwitch,
            runTime: 2,
            depth: 21,
            gasName: new Gas(0.5, 0).name,
        };

        const profile: RunTimePoint[] = [
            makePoint({ runTime: 0, depth: 30, ceiling: 0, ndl: 60 }),
            makePoint({ runTime: 1, depth: 30, ceiling: 3, ndl: 0 }),
            makePoint({ runTime: 2, depth: 21, ceiling: 3, ndl: 0 }),
            makePoint({ runTime: 3, depth: 2, ceiling: 3, ndl: 0, ascentSpeed: 0.25 }),
        ];

        const warningsConfig: WarningsConfig = {
            defaultDisplaySeconds: 5,
            zones: [],
            rules: {
                gasSwitch: { zoneId: 'main', priority: 60, message: 'SWITCH', displaySeconds: 10 },
            },
        };

        const data: ComputerData = {
            profile: profile,
            events: [
                gasSwitch,
                { type: ComputerEventType.highAscentSpeed, runTime: 3, depth: 2 },
            ],
        };

        const atSwitch = mapper.map(data, 2, {
            options: options,
            tanks: [bottomTank, decoTank],
            warningsConfig: warningsConfig,
        });

        expect(atSwitch?.activeGasName).toBe('EAN50');
        const switchWarning = atSwitch?.warnings.find((w) => w.type === 'gasSwitch');
        expect(switchWarning).toBeDefined();
        expect(switchWarning?.params?.o2Percent).toBe(50);
        expect(switchWarning?.params?.mod).toBe(21);

        const decoWarning = atSwitch?.warnings.find((w) => w.type === 'decoEntry');
        expect(decoWarning?.triggeredAt).toBe(1);

        const atViolation = mapper.map(data, 3, {
            options: options,
            tanks: [bottomTank, decoTank],
            warningsConfig: warningsConfig,
        });

        expect(atViolation?.warnings.some((w) => w.type === 'brokenCeiling')).toBe(true);
        const speedWarning = atViolation?.warnings.find((w) => w.type === 'highAscentSpeed');
        expect(speedWarning?.params?.ascentSpeed).toBe(15);
    });
});
