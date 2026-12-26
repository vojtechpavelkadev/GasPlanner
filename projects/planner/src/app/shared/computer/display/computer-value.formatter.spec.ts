import { vi } from 'vitest';
import { ActiveWarning, TextElementConfig } from '../models';
import { createSampleDisplayFrame, createSamplePluginConfig } from '../testing/computer-plugin.testing';
import { ComputerValueFormatter } from './computer-value.formatter';

describe('ComputerValueFormatter', () => {
    const baseElement = (overrides: Partial<TextElementConfig>): TextElementConfig => ({
        id: 'test-el',
        source: 'depth',
        x: 0,
        y: 0,
        ...overrides,
    });

    describe('numeric formatting', () => {
        it('formats numbers with decimals, rounding modes, padding, clamping, scale, and affixes', () => {
            const frame = createSampleDisplayFrame({ depth: 30.46, ppO2: 1.245 });

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'depth', format: { type: 'number', decimals: 1 } }),
                frame
            )).toBe('30.5');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'depth', format: { type: 'number', decimals: 1, rounding: 'floor' } }),
                frame
            )).toBe('30.4');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'depth', format: { type: 'number', decimals: 0, rounding: 'ceil', padStart: 3, suffix: ' m' } }),
                frame
            )).toBe('031 m');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'depth', format: { type: 'number', max: 25, prefix: 'MAX ' } }),
                frame
            )).toBe('MAX 25');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'ppO2', format: { type: 'number', scale: 100, decimals: 0, suffix: '%' } }),
                frame
            )).toBe('125%');
        });

        it('handles emptyText, infinityText, and zeroText overrides', () => {
            const frame = createSampleDisplayFrame({
                nextStopDepth: undefined,
                ndl: Number.POSITIVE_INFINITY,
                ceiling: 0,
            });

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'nextStopDepth', format: { type: 'number', emptyText: '---' } }),
                frame
            )).toBe('---');

            expect(ComputerValueFormatter.formatElement(
                baseElement({
                    source: 'ndl',
                    format: { type: 'duration', durationPattern: 'm', infinityText: '99' },
                }),
                frame
            )).toBe('99');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'ceiling', format: { type: 'number', zeroText: '--' } }),
                frame
            )).toBe('--');
        });
    });

    describe('duration formatting', () => {
        it('supports all duration patterns and default rounding rules', () => {
            const frame = createSampleDisplayFrame({
                runTime: 1725, // 28m 45s
                ndl: 6200, // 103m 20s
                tts: 61, // 1m 01s -> ceil = 2m
                nextStopRemaining: 180, // 3m 00s
                timeOfDay: 4530, // 01:15:30
            });

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'runTime', format: { type: 'duration', durationPattern: 'm' } }),
                frame
            )).toBe('28');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'runTime', format: { type: 'duration', durationPattern: 'mm:ss' } }),
                frame
            )).toBe('28:45');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'nextStopRemaining', format: { type: 'duration', durationPattern: 'm:ss' } }),
                frame
            )).toBe('3:00');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'tts', format: { type: 'duration', durationPattern: 'm' } }),
                frame
            )).toBe('2');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'ndl', format: { type: 'duration', durationPattern: 'm', rounding: 'floor', max: 99 } }),
                frame
            )).toBe('99');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'timeOfDay', format: { type: 'duration', durationPattern: 'hh:mm' } }),
                frame
            )).toBe('01:15');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'timeOfDay', format: { type: 'duration', durationPattern: 'hh:mm:ss' } }),
                frame
            )).toBe('01:15:30');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'timeOfDay', format: { type: 'duration', durationPattern: 'auto' } }),
                frame
            )).toBe('01:15');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'runTime', format: { type: 'duration', durationPattern: 'auto' } }),
                frame
            )).toBe('28:45');

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'tts', format: { type: 'duration', durationPattern: 's' } }),
                frame
            )).toBe('61');
        });
    });

    describe('templates, static labels, and unknown sources', () => {
        it('formats template strings and falls back to emptyText if a placeholder is missing', () => {
            const frame = createSampleDisplayFrame({ activeGasFO2: 32, gfLow: 40, gfHigh: 85 });

            expect(ComputerValueFormatter.formatElement(
                baseElement({
                    source: 'activeGasName',
                    textTransform: 'uppercase',
                    format: { type: 'template', template: 'nx{activeGasFO2}' },
                }),
                frame
            )).toBe('NX32');

            expect(ComputerValueFormatter.formatElement(
                baseElement({
                    source: 'gfHigh',
                    format: { type: 'template', template: 'GF {gfLow}/{gfHigh}' },
                }),
                frame
            )).toBe('GF 40/85');

            const missingFrame = createSampleDisplayFrame({ gfLow: undefined });
            expect(ComputerValueFormatter.formatElement(
                baseElement({
                    source: 'gfHigh',
                    format: { type: 'template', template: 'GF {gfLow}/{gfHigh}', emptyText: '' },
                }),
                missingFrame
            )).toBe('');
        });

        it('renders static labels and warns once for unknown source keys', () => {
            const frame = createSampleDisplayFrame();
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const warned = new Set<string>();

            expect(ComputerValueFormatter.formatElement(
                baseElement({ source: 'static', staticText: 'm' }),
                frame
            )).toBe('m');

            const unknownEl = baseElement({
                source: 'futureField' as TextElementConfig['source'],
                format: { emptyText: '?' },
            });

            expect(ComputerValueFormatter.formatElement(unknownEl, frame, undefined, warned)).toBe('?');
            expect(ComputerValueFormatter.formatElement(unknownEl, frame, undefined, warned)).toBe('?');
            expect(warnSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe('resolveTextElements', () => {
        it('merges screen defaults and hides empty elements when hideWhenEmpty is true', () => {
            const config = createSamplePluginConfig();
            const screen = config.screens[0];
            const frame = createSampleDisplayFrame({ depth: 20.12, ndl: 600, gfLow: undefined });

            const items = ComputerValueFormatter.resolveTextElements(screen, frame);

            expect(items.map((item) => item.id)).toEqual(['current-depth', 'ndl']);
            expect(items[0].text).toBe('20.1');
            expect(items[0].fontFamily).toBe('\'Roboto Mono\', monospace');
            expect(items[0].tabularNums).toBe(true);
            expect(items[1].text).toBe('10');
        });
    });

    describe('resolveWarningOverlays', () => {
        it('resolves multi-zone warnings independently, picks highest priority per zone, and formats multi-line text', () => {
            const config = createSamplePluginConfig();
            const screen = config.screens[0];
            const warnings: ActiveWarning[] = [
                { type: 'highAscentSpeed', triggeredAt: 100 },
                { type: 'brokenCeiling', triggeredAt: 95 },
                {
                    type: 'gasSwitch',
                    triggeredAt: 100,
                    params: { gasName: 'EAN50', o2Percent: 50, mod: 21 },
                },
            ];
            const frame = createSampleDisplayFrame({ warnings });

            const overlays = ComputerValueFormatter.resolveWarningOverlays(screen, frame);

            expect(overlays.length).toBe(2);
            expect(overlays[0].zoneId).toBe('bottomBar');
            expect(overlays[0].warningType).toBe('brokenCeiling');
            expect(overlays[0].lines).toEqual(['DECO STOP!']);
            expect(overlays[0].animationClass).toBe('warning-anim-blink');

            expect(overlays[1].zoneId).toBe('gasSwitchOverlay');
            expect(overlays[1].warningType).toBe('gasSwitch');
            expect(overlays[1].lines).toEqual(['SWITCH TO 50%', 'MOD 21 m']);
            expect(overlays[1].firstLineDy).toBeCloseTo(-16.9, 1);
            expect(overlays[1].lineStep).toBeCloseTo(33.8, 1);
        });

        it('cycles through warnings in the same zone when conflictStrategy is cycle', () => {
            const config = createSamplePluginConfig();
            const screen = config.screens[0];
            if (screen.warnings) {
                screen.warnings.conflictStrategy = 'cycle';
                screen.warnings.cycleIntervalMs = 2000;
            }

            const frame = createSampleDisplayFrame({
                warnings: [
                    { type: 'highAscentSpeed', triggeredAt: 10 },
                    { type: 'brokenCeiling', triggeredAt: 12 },
                ],
            });

            const first = ComputerValueFormatter.resolveWarningOverlays(screen, frame, 0);
            const second = ComputerValueFormatter.resolveWarningOverlays(screen, frame, 2000);
            const wrapped = ComputerValueFormatter.resolveWarningOverlays(screen, frame, 4000);

            expect(first[0].warningType).toBe('brokenCeiling');
            expect(second[0].warningType).toBe('highAscentSpeed');
            expect(wrapped[0].warningType).toBe('brokenCeiling');
        });

        it('respects fallbackRule and enabled: false rules', () => {
            const config = createSamplePluginConfig();
            const screen = config.screens[0];
            if (screen.warnings) {
                screen.warnings.rules.highAscentSpeed = {
                    zoneId: 'bottomBar',
                    priority: 80,
                    message: 'SLOW!',
                    enabled: false,
                };
                screen.warnings.fallbackRule = {
                    zoneId: 'bottomBar',
                    priority: 10,
                    message: 'DECO AT {depth}m',
                };
            }

            const frame = createSampleDisplayFrame({
                depth: 18,
                warnings: [
                    { type: 'highAscentSpeed', triggeredAt: 50 },
                    { type: 'decoEntry', triggeredAt: 50 },
                ],
            });

            const overlays = ComputerValueFormatter.resolveWarningOverlays(screen, frame);

            expect(overlays.length).toBe(1);
            expect(overlays[0].warningType).toBe('decoEntry');
            expect(overlays[0].message).toBe('DECO AT 18m');
        });
    });
});
