import { Precision } from 'scuba-physics';
import {
    ActiveWarning,
    ActiveWarningOverlay,
    ComputerDisplayFrame,
    DATA_FIELD_KEYS,
    DataFieldKey,
    DEFAULT_WARNING_ANIMATION_INTERVAL_MS,
    DEFAULT_WARNING_CYCLE_INTERVAL_MS,
    DurationPattern,
    RenderedTextItem,
    RoundingMode,
    ScreenConfig,
    TextElementConfig,
    TextStyleConfig,
    TextTransform,
    ValueFormatConfig,
    ValueFormatType,
    WarningRuleConfig,
    WarningStyleConfig,
    WarningZoneConfig,
} from '../models';

const KNOWN_DATA_FIELDS: ReadonlySet<string> = new Set<string>(DATA_FIELD_KEYS);

const DURATION_FIELDS: ReadonlySet<DataFieldKey> = new Set<DataFieldKey>([
    'runTime',
    'ndl',
    'tts',
    'nextStopDuration',
    'nextStopRemaining',
    'timeOfDay',
]);

const CEIL_DEFAULT_DURATION_FIELDS: ReadonlySet<DataFieldKey> = new Set<DataFieldKey>([
    'ndl',
    'tts',
    'nextStopDuration',
    'nextStopRemaining',
]);

const DEFAULT_FONT_FAMILY = 'monospace';
const DEFAULT_FONT_SIZE = 16;
const DEFAULT_TEXT_COLOR = '#ffffff';
const DEFAULT_WARNING_BACKGROUND = '#dc2626';
const DEFAULT_ZONE_PADDING = 4;
const DEFAULT_LINE_HEIGHT = 1.2;

interface MatchedWarning {
    warning: ActiveWarning;
    rule: WarningRuleConfig;
}

/**
 * Pure formatting and view-model resolution utilities implementing ValueFormatConfig,
 * message template interpolation, SVG text element resolution, and per-zone warning overlays.
 */
export class ComputerValueFormatter {
    /**
     * Formats a single TextElementConfig against the current ComputerDisplayFrame.
     * Unknown field keys resolve to emptyText (default "") and log a warning once per warnedKeys set.
     */
    public static formatElement(
        element: TextElementConfig,
        frame: ComputerDisplayFrame,
        defaults?: TextStyleConfig,
        warnedUnknownKeys?: Set<string>
    ): string {
        const format = element.format;
        const transform = element.textTransform ?? defaults?.textTransform ?? 'none';

        if (element.source === 'static') {
            const staticValue = element.staticText ?? '';
            return ComputerValueFormatter.applyTransform(
                ComputerValueFormatter.applyAffixes(staticValue, format),
                transform
            );
        }

        if (format?.type === 'template' && format.template !== undefined) {
            return ComputerValueFormatter.formatTemplate(element.source, format, frame, transform);
        }

        if (!KNOWN_DATA_FIELDS.has(element.source)) {
            if (warnedUnknownKeys && !warnedUnknownKeys.has(element.source)) {
                warnedUnknownKeys.add(element.source);
                console.warn(`Unknown computer plugin source field "${element.source}".`);
            }

            return ComputerValueFormatter.applyTransform(format?.emptyText ?? '', transform);
        }

        const fieldKey = element.source;
        const rawValue = frame[fieldKey];

        if (rawValue === undefined || rawValue === null || (typeof rawValue === 'number' && Number.isNaN(rawValue))) {
            return ComputerValueFormatter.applyTransform(format?.emptyText ?? '', transform);
        }

        const effectiveType = format?.type ?? ComputerValueFormatter.inferFormatType(fieldKey, rawValue);

        switch (effectiveType) {
            case 'duration':
                return ComputerValueFormatter.formatDuration(Number(rawValue), fieldKey, format, transform);
            case 'number':
                return ComputerValueFormatter.formatNumber(Number(rawValue), format, transform);
            case 'template':
                return ComputerValueFormatter.formatTemplate(fieldKey, format ?? {}, frame, transform);
            default:
                return ComputerValueFormatter.applyTransform(
                    ComputerValueFormatter.applyAffixes(String(rawValue), format),
                    transform
                );
        }
    }

    /**
     * Interpolates a warning message template using ActiveWarning.params first, then ComputerDisplayFrame fields.
     * Supports explicit multi-line templates separated by "\n".
     */
    public static interpolateWarningMessage(
        template: string,
        warning: ActiveWarning,
        frame: ComputerDisplayFrame
    ): string {
        return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
            const paramValue = ComputerValueFormatter.readWarningParam(warning, key);
            if (paramValue !== undefined) {
                return ComputerValueFormatter.stringifyPlaceholder(paramValue);
            }

            if (KNOWN_DATA_FIELDS.has(key)) {
                const frameValue = frame[key as DataFieldKey];
                if (frameValue !== undefined) {
                    return ComputerValueFormatter.stringifyPlaceholder(frameValue);
                }
            }

            return '';
        });
    }

    /**
     * Resolves all visible SVG text elements for a screen by merging screen.defaults,
     * formatting values, and filtering hidden empty elements.
     */
    public static resolveTextElements(
        screen: ScreenConfig,
        frame: ComputerDisplayFrame,
        warnedUnknownKeys?: Set<string>
    ): RenderedTextItem[] {
        const defaults = screen.defaults;
        const resolved: RenderedTextItem[] = [];

        for (const element of screen.texts) {
            const text = ComputerValueFormatter.formatElement(element, frame, defaults, warnedUnknownKeys);
            const hideWhenEmpty = element.hideWhenEmpty ?? true;

            if (text.length === 0 && hideWhenEmpty) {
                continue;
            }

            resolved.push({
                id: element.id,
                x: element.x,
                y: element.y,
                text: text,
                fontFamily: element.fontFamily ?? defaults?.fontFamily ?? DEFAULT_FONT_FAMILY,
                fontSize: element.fontSize ?? defaults?.fontSize ?? DEFAULT_FONT_SIZE,
                fontWeight: element.fontWeight ?? defaults?.fontWeight ?? 'normal',
                fontStyle: element.fontStyle ?? defaults?.fontStyle ?? 'normal',
                color: element.color ?? defaults?.color ?? DEFAULT_TEXT_COLOR,
                letterSpacing: element.letterSpacing ?? defaults?.letterSpacing,
                opacity: element.opacity ?? defaults?.opacity,
                tabularNums: element.tabularNums ?? defaults?.tabularNums ?? true,
                align: element.align ?? defaults?.align ?? 'start',
                baseline: element.baseline ?? defaults?.baseline ?? 'hanging',
                maxWidth: element.maxWidth,
                rotation: element.rotation,
            });
        }

        return resolved;
    }

    /**
     * Resolves active warning overlays per zone in screen.warnings.zones[] order.
     * Supports priority sorting (tie-breaking by most recent triggeredAt),
     * per-zone conflict strategies ("highestPriority" and "cycle"), and multi-line SVG layout metrics.
     */
    public static resolveWarningOverlays(
        screen: ScreenConfig,
        frame: ComputerDisplayFrame,
        elapsedCycleMs = 0
    ): ActiveWarningOverlay[] {
        const warningsConfig = screen.warnings;
        if (!warningsConfig || frame.warnings.length === 0 || warningsConfig.zones.length === 0) {
            return [];
        }

        const byZone = new Map<string, MatchedWarning[]>();
        const zoneLookup = new Map<string, WarningZoneConfig>(
            warningsConfig.zones.map((zone) => [zone.id, zone])
        );

        for (const warning of frame.warnings) {
            const rule = warningsConfig.rules[warning.type] ?? warningsConfig.fallbackRule;
            if (!rule || rule.enabled === false || !zoneLookup.has(rule.zoneId)) {
                continue;
            }

            const existing = byZone.get(rule.zoneId);
            if (existing) {
                existing.push({ warning, rule });
            } else {
                byZone.set(rule.zoneId, [{ warning, rule }]);
            }
        }

        const strategy = warningsConfig.conflictStrategy ?? 'highestPriority';
        const cycleIntervalMs = warningsConfig.cycleIntervalMs ?? DEFAULT_WARNING_CYCLE_INTERVAL_MS;
        const overlays: ActiveWarningOverlay[] = [];

        for (const zone of warningsConfig.zones) {
            const candidates = byZone.get(zone.id);
            if (!candidates || candidates.length === 0) {
                continue;
            }

            candidates.sort((a, b) => {
                if (b.rule.priority !== a.rule.priority) {
                    return b.rule.priority - a.rule.priority;
                }

                return b.warning.triggeredAt - a.warning.triggeredAt;
            });

            let selectedIndex = 0;
            if (strategy === 'cycle' && candidates.length > 1 && cycleIntervalMs > 0) {
                selectedIndex = Math.floor(Math.max(0, elapsedCycleMs) / cycleIntervalMs) % candidates.length;
            }

            const selected = candidates[selectedIndex];
            overlays.push(
                ComputerValueFormatter.buildOverlay(screen.defaults, zone, selected.warning, selected.rule, frame)
            );
        }

        return overlays;
    }

    private static buildOverlay(
        screenDefaults: TextStyleConfig | undefined,
        zone: WarningZoneConfig,
        warning: ActiveWarning,
        rule: WarningRuleConfig,
        frame: ComputerDisplayFrame
    ): ActiveWarningOverlay {
        const style = ComputerValueFormatter.mergeWarningStyles(screenDefaults, zone.defaultStyle, rule.style);
        const rawMessage = ComputerValueFormatter.interpolateWarningMessage(rule.message, warning, frame);
        const transformedMessage = ComputerValueFormatter.applyTransform(rawMessage, style.textTransform ?? 'none');
        const lines = transformedMessage.split('\n');

        const padding = zone.padding ?? DEFAULT_ZONE_PADDING;
        const align = style.align ?? 'middle';
        const fontSize = style.fontSize ?? DEFAULT_FONT_SIZE;
        const lineHeight = style.lineHeight ?? DEFAULT_LINE_HEIGHT;
        const lineStep = fontSize * lineHeight;
        const firstLineDy = -((lines.length - 1) * lineStep) / 2;

        let textX = zone.x + zone.width / 2;
        if (align === 'start') {
            textX = zone.x + padding;
        } else if (align === 'end') {
            textX = zone.x + zone.width - padding;
        }

        const animationType = rule.animation?.type ?? 'none';
        const animationClass = animationType === 'none' ? '' : `warning-anim-${animationType}`;
        const intervalMs = rule.animation?.intervalMs ?? DEFAULT_WARNING_ANIMATION_INTERVAL_MS;

        return {
            zoneId: zone.id,
            warningType: warning.type,
            message: transformedMessage,
            x: zone.x,
            y: zone.y,
            width: zone.width,
            height: zone.height,
            borderRadius: zone.borderRadius ?? 0,
            backgroundColor: style.backgroundColor ?? DEFAULT_WARNING_BACKGROUND,
            borderColor: style.borderColor,
            borderWidth: style.borderWidth,
            color: style.color ?? DEFAULT_TEXT_COLOR,
            fontFamily: style.fontFamily ?? DEFAULT_FONT_FAMILY,
            fontSize: fontSize,
            fontWeight: style.fontWeight ?? 'bold',
            fontStyle: style.fontStyle ?? 'normal',
            letterSpacing: style.letterSpacing,
            opacity: style.opacity,
            align: align,
            textX: textX,
            textY: zone.y + zone.height / 2,
            lines: lines,
            firstLineDy: firstLineDy,
            lineStep: lineStep,
            animationType: animationType,
            animationClass: animationClass,
            intervalMs: intervalMs,
        };
    }

    private static mergeWarningStyles(
        screenDefaults?: TextStyleConfig,
        zoneStyle?: WarningStyleConfig,
        ruleStyle?: WarningStyleConfig
    ): WarningStyleConfig {
        return {
            ...screenDefaults,
            ...zoneStyle,
            ...ruleStyle,
        };
    }

    private static inferFormatType(fieldKey: DataFieldKey, value: number | string): ValueFormatType {
        if (typeof value === 'string') {
            return 'string';
        }

        return DURATION_FIELDS.has(fieldKey) ? 'duration' : 'number';
    }

    private static formatNumber(
        value: number,
        format: ValueFormatConfig | undefined,
        transform: TextTransform
    ): string {
        if (!Number.isFinite(value)) {
            return ComputerValueFormatter.applyTransform(format?.infinityText ?? '', transform);
        }

        if (value === 0 && format?.zeroText !== undefined) {
            return ComputerValueFormatter.applyTransform(format.zeroText, transform);
        }

        const scaled = value * (format?.scale ?? 1);
        const clamped = ComputerValueFormatter.clamp(scaled, format?.min, format?.max);
        const decimals = format?.decimals ?? 0;
        const rounding = format?.rounding ?? 'round';
        const rounded = ComputerValueFormatter.applyRounding(clamped, rounding, decimals);
        const formatted = ComputerValueFormatter.formatFixedWithPadding(rounded, decimals, format?.padStart);

        return ComputerValueFormatter.applyTransform(
            ComputerValueFormatter.applyAffixes(formatted, format),
            transform
        );
    }

    private static formatDuration(
        valueSeconds: number,
        fieldKey: DataFieldKey,
        format: ValueFormatConfig | undefined,
        transform: TextTransform
    ): string {
        if (!Number.isFinite(valueSeconds)) {
            return ComputerValueFormatter.applyTransform(format?.infinityText ?? '', transform);
        }

        if (valueSeconds === 0 && format?.zeroText !== undefined) {
            return ComputerValueFormatter.applyTransform(format.zeroText, transform);
        }

        const scaledSeconds = valueSeconds * (format?.scale ?? 1);
        const pattern: DurationPattern = format?.durationPattern ?? (fieldKey === 'timeOfDay' ? 'hh:mm' : 'mm:ss');
        const defaultRounding: RoundingMode = CEIL_DEFAULT_DURATION_FIELDS.has(fieldKey) ? 'ceil' : 'floor';
        const rounding = format?.rounding ?? defaultRounding;

        let formatted: string;

        if (pattern === 'm') {
            const decimals = format?.decimals ?? 0;
            const rawMinutes = scaledSeconds / 60;
            const roundedMinutes = ComputerValueFormatter.applyRounding(rawMinutes, rounding, decimals);
            const clampedMinutes = ComputerValueFormatter.clamp(roundedMinutes, format?.min, format?.max);
            formatted = ComputerValueFormatter.formatFixedWithPadding(clampedMinutes, decimals, format?.padStart);
        } else if (pattern === 's') {
            const decimals = format?.decimals ?? 0;
            const roundedSeconds = ComputerValueFormatter.applyRounding(scaledSeconds, rounding, decimals);
            const clampedSeconds = ComputerValueFormatter.clamp(roundedSeconds, format?.min, format?.max);
            formatted = ComputerValueFormatter.formatFixedWithPadding(clampedSeconds, decimals, format?.padStart);
        } else {
            const clampedSeconds = ComputerValueFormatter.clamp(scaledSeconds, format?.min, format?.max);
            const totalSeconds = ComputerValueFormatter.applyRounding(clampedSeconds, rounding, 0);
            formatted = ComputerValueFormatter.formatClockDuration(totalSeconds, pattern, format?.padStart);
        }

        return ComputerValueFormatter.applyTransform(
            ComputerValueFormatter.applyAffixes(formatted, format),
            transform
        );
    }

    private static formatClockDuration(
        totalSeconds: number,
        pattern: Exclude<DurationPattern, 'm' | 's'>,
        padStart?: number
    ): string {
        const negative = totalSeconds < 0;
        const absSeconds = Math.abs(totalSeconds);
        const sign = negative ? '-' : '';

        const effectivePattern = pattern === 'auto' ? (absSeconds >= 3600 ? 'hh:mm' : 'mm:ss') : pattern;

        const hours = Math.floor(absSeconds / 3600);
        const minutesOfHour = Math.floor((absSeconds % 3600) / 60);
        const totalMinutes = Math.floor(absSeconds / 60);
        const seconds = absSeconds % 60;

        switch (effectivePattern) {
            case 'mm:ss': {
                const minuteWidth = Math.max(2, padStart ?? 2);
                return `${sign}${String(totalMinutes).padStart(minuteWidth, '0')}:${String(seconds).padStart(2, '0')}`;
            }
            case 'm:ss': {
                const minuteStr = padStart ? String(totalMinutes).padStart(padStart, '0') : String(totalMinutes);
                return `${sign}${minuteStr}:${String(seconds).padStart(2, '0')}`;
            }
            case 'hh:mm': {
                const hourWidth = Math.max(2, padStart ?? 2);
                return `${sign}${String(hours).padStart(hourWidth, '0')}:${String(minutesOfHour).padStart(2, '0')}`;
            }
            case 'hh:mm:ss': {
                const hourWidth = Math.max(2, padStart ?? 2);
                const hh = String(hours).padStart(hourWidth, '0');
                const mm = String(minutesOfHour).padStart(2, '0');
                const ss = String(seconds).padStart(2, '0');
                return `${sign}${hh}:${mm}:${ss}`;
            }
        }
    }

    private static formatTemplate(
        source: string,
        format: ValueFormatConfig,
        frame: ComputerDisplayFrame,
        transform: TextTransform
    ): string {
        const template = format.template ?? '';
        let missingValue = false;

        const rendered = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
            if (key === 'value') {
                const val = KNOWN_DATA_FIELDS.has(source) ? frame[source as DataFieldKey] : undefined;
                if (val === undefined || val === null) {
                    missingValue = true;
                    return '';
                }

                return ComputerValueFormatter.stringifyPlaceholder(val);
            }

            if (KNOWN_DATA_FIELDS.has(key)) {
                const val = frame[key as DataFieldKey];
                if (val === undefined || val === null) {
                    missingValue = true;
                    return '';
                }

                return ComputerValueFormatter.stringifyPlaceholder(val);
            }

            missingValue = true;
            return '';
        });

        if (missingValue) {
            return ComputerValueFormatter.applyTransform(format.emptyText ?? '', transform);
        }

        return ComputerValueFormatter.applyTransform(
            ComputerValueFormatter.applyAffixes(rendered, format),
            transform
        );
    }

    private static applyRounding(value: number, mode: RoundingMode, decimals: number): number {
        const factor = Math.pow(10, decimals);
        // Compensate minor floating-point representation drift (e.g. 1.005 * 100)
        const scaled = Precision.fix(value * factor);

        let rounded: number;
        switch (mode) {
            case 'floor':
                rounded = Math.floor(scaled);
                break;
            case 'ceil':
                rounded = Math.ceil(scaled);
                break;
            default:
                rounded = Math.round(scaled);
                break;
        }

        const result = rounded / factor;
        return Object.is(result, -0) ? 0 : result;
    }

    private static formatFixedWithPadding(value: number, decimals: number, padStart?: number): string {
        const negative = value < 0;
        const abs = Math.abs(value);
        const fixed = abs.toFixed(decimals);

        if (!padStart || padStart <= 0) {
            return negative ? `-${fixed}` : fixed;
        }

        const [integerPart, fractionPart] = fixed.split('.');
        const paddedInteger = integerPart.padStart(padStart, '0');
        const combined = fractionPart !== undefined ? `${paddedInteger}.${fractionPart}` : paddedInteger;
        return negative ? `-${combined}` : combined;
    }

    private static clamp(value: number, min?: number, max?: number): number {
        let clamped = value;
        if (min !== undefined && clamped < min) {
            clamped = min;
        }

        if (max !== undefined && clamped > max) {
            clamped = max;
        }

        return clamped;
    }

    private static applyAffixes(value: string, format?: ValueFormatConfig): string {
        const prefix = format?.prefix ?? '';
        const suffix = format?.suffix ?? '';
        return `${prefix}${value}${suffix}`;
    }

    private static applyTransform(value: string, transform: TextTransform): string {
        switch (transform) {
            case 'uppercase':
                return value.toUpperCase();
            case 'lowercase':
                return value.toLowerCase();
            default:
                return value;
        }
    }

    private static readWarningParam(warning: ActiveWarning, key: string): string | number | undefined {
        const params = warning.params;
        if (!params) {
            return undefined;
        }

        switch (key) {
            case 'gasName':
                return params.gasName;
            case 'o2Percent':
                return params.o2Percent;
            case 'hePercent':
                return params.hePercent;
            case 'mod':
                return params.mod;
            case 'depth':
                return params.depth;
            case 'ceiling':
                return params.ceiling;
            case 'ascentSpeed':
                return params.ascentSpeed;
            default:
                return undefined;
        }
    }

    private static stringifyPlaceholder(value: string | number): string {
        if (typeof value === 'string') {
            return value;
        }

        if (!Number.isFinite(value)) {
            return '';
        }

        if (Number.isInteger(value)) {
            return String(value);
        }

        return String(Precision.round(value, 2));
    }
}
