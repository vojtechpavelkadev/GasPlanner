import { WarningType } from './display-frame.model';
import {
    FontStyle,
    FontWeight,
    TextAlign,
    TextBaseline,
    WarningAnimationType,
} from './plugin-config.model';

/**
 * Resolved SVG rendering view-models emitted by ComputerValueFormatter for
 * ComputerDisplayComponent (computers/plugin.md, Section 7).
 */

/** Fully resolved text element ready to render inside the SVG viewport group. */
export interface RenderedTextItem {
    id: string;
    x: number;
    y: number;
    text: string;
    fontFamily: string;
    fontSize: number;
    fontWeight: FontWeight;
    fontStyle: FontStyle;
    color: string;
    letterSpacing?: number;
    opacity?: number;
    tabularNums: boolean;
    align: TextAlign;
    baseline: TextBaseline;
    maxWidth?: number;
    rotation?: number;
}

/** Fully resolved warning overlay ready to render inside the SVG viewport group. */
export interface ActiveWarningOverlay {
    zoneId: string;
    warningType: WarningType;
    message: string;
    x: number;
    y: number;
    width: number;
    height: number;
    borderRadius: number;
    backgroundColor: string;
    borderColor?: string;
    borderWidth?: number;
    color: string;
    fontFamily: string;
    fontSize: number;
    fontWeight: FontWeight;
    fontStyle: FontStyle;
    letterSpacing?: number;
    opacity?: number;
    align: TextAlign;
    textX: number;
    textY: number;
    lines: string[];
    firstLineDy: number;
    lineStep: number;
    animationType: WarningAnimationType;
    animationClass: string;
    intervalMs: number;
}
