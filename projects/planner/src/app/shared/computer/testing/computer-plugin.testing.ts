import { ComputerDisplayFrame, ComputerPluginConfig } from '../models';

/** Canonical 1x1 transparent PNG encoded as base64. */
const TINY_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function createTinyPngBlob(): Blob {
    const binary = atob(TINY_PNG_BASE64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return new Blob([bytes], { type: 'image/png' });
}

export function createSamplePluginConfig(overrides?: Partial<ComputerPluginConfig>): ComputerPluginConfig {
    return {
        schemaVersion: '1.0',
        id: 'mares-quad-ci',
        name: 'Quad Ci',
        manufacturer: 'Mares',
        version: '1.0.0',
        author: 'GasPlanner',
        description: 'Mares Quad Ci dive computer with Full and E-Z display modes.',
        defaultScreenId: 'full-display',
        screens: [
            {
                id: 'full-display',
                name: 'Full Display',
                canvas: { width: 480, height: 434 },
                background: {
                    image: 'screens/full.png',
                    color: '#111418',
                },
                viewport: {
                    x: 72,
                    y: 108,
                    width: 336,
                    height: 226,
                    borderRadius: 4,
                    clip: true,
                },
                defaults: {
                    fontFamily: '\'Roboto Mono\', monospace',
                    fontWeight: 'bold',
                    color: '#ffffff',
                    tabularNums: true,
                    baseline: 'hanging',
                },
                texts: [
                    {
                        id: 'current-depth',
                        source: 'depth',
                        x: 152,
                        y: 12,
                        fontSize: 52,
                        align: 'end',
                        maxWidth: 146,
                        format: { type: 'number', decimals: 1 },
                    },
                    {
                        id: 'ndl',
                        source: 'ndl',
                        x: 324,
                        y: 84,
                        fontSize: 46,
                        align: 'end',
                        maxWidth: 115,
                        format: {
                            type: 'duration',
                            durationPattern: 'm',
                            rounding: 'floor',
                            max: 99,
                            infinityText: '99',
                            zeroText: '0',
                        },
                    },
                    {
                        id: 'gradient-factor',
                        source: 'gfHigh',
                        x: 324,
                        y: 176,
                        fontSize: 24,
                        align: 'end',
                        format: { type: 'template', template: 'GF {gfLow}/{gfHigh}' },
                    },
                ],
                warnings: {
                    conflictStrategy: 'highestPriority',
                    defaultDisplaySeconds: 6,
                    zones: [
                        {
                            id: 'bottomBar',
                            x: 0,
                            y: 182,
                            width: 336,
                            height: 44,
                            padding: 6,
                            defaultStyle: {
                                backgroundColor: '#dc2626',
                                color: '#ffffff',
                                fontSize: 22,
                                fontWeight: 'bold',
                                align: 'middle',
                            },
                        },
                        {
                            id: 'gasSwitchOverlay',
                            x: 0,
                            y: 74,
                            width: 336,
                            height: 152,
                            padding: 12,
                            defaultStyle: {
                                backgroundColor: '#0891b2',
                                color: '#ffffff',
                                fontSize: 26,
                                fontWeight: 'bold',
                                align: 'middle',
                                lineHeight: 1.3,
                            },
                        },
                    ],
                    rules: {
                        brokenCeiling: {
                            zoneId: 'bottomBar',
                            priority: 100,
                            message: 'DECO STOP!',
                            animation: { type: 'blink', intervalMs: 800 },
                        },
                        highPpO2: {
                            zoneId: 'bottomBar',
                            priority: 95,
                            message: 'MOD EXCEEDED!',
                            animation: { type: 'blink', intervalMs: 800 },
                        },
                        highAscentSpeed: {
                            zoneId: 'bottomBar',
                            priority: 80,
                            message: 'SLOW!',
                            animation: { type: 'blink', intervalMs: 700 },
                        },
                        gasSwitch: {
                            zoneId: 'gasSwitchOverlay',
                            priority: 60,
                            message: 'SWITCH TO {o2Percent}%\nMOD {mod} m',
                            displaySeconds: 8,
                        },
                    },
                },
            },
            {
                id: 'ez-display',
                name: 'E-Z Display',
                canvas: { width: 480, height: 434 },
                background: {
                    image: 'screens/ez.png',
                    color: '#111418',
                },
                viewport: {
                    x: 72,
                    y: 108,
                    width: 336,
                    height: 226,
                },
                texts: [
                    {
                        id: 'ez-depth',
                        source: 'depth',
                        x: 280,
                        y: 16,
                        fontSize: 72,
                        align: 'end',
                        format: { type: 'number', decimals: 1 },
                    },
                    {
                        id: 'ez-unit',
                        source: 'static',
                        staticText: 'm',
                        x: 288,
                        y: 54,
                        fontSize: 24,
                    },
                ],
            },
        ],
        ...overrides,
    };
}

export function createSampleDisplayFrame(overrides?: Partial<ComputerDisplayFrame>): ComputerDisplayFrame {
    return {
        runTime: 625,
        depth: 30.44,
        maxDepth: 34.86,
        averageDepth: 22.15,
        ceiling: 0,
        ascentSpeed: 0,
        tissuesLoading: 65,
        ndl: 845,
        tts: 210,
        activeGasName: 'EAN32',
        activeGasFO2: 32,
        activeGasFHe: 0,
        activeGasMod: 33.75,
        ppO2: 1.29,
        gfLow: 40,
        gfHigh: 85,
        timeOfDay: 36615,
        warnings: [],
        ...overrides,
    };
}

export interface TestZipEntry {
    name: string;
    data: Uint8Array | string;
    compress?: boolean;
}

/** Builds a valid ZIP archive Blob (STORE or DEFLATE) without bitwise operations. */
export async function createTestZip(entries: readonly TestZipEntry[]): Promise<Blob> {
    const encoder = new TextEncoder();
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let localOffset = 0;

    for (const entry of entries) {
        const nameBytes = encoder.encode(entry.name);
        const rawBytes = typeof entry.data === 'string'
            ? encoder.encode(entry.data)
            : new Uint8Array(entry.data);

        let payload = rawBytes;
        let method = 0;

        if (entry.compress) {
            payload = await deflateRaw(rawBytes);
            method = 8;
        }

        const localHeader = new ArrayBuffer(30);
        const localView = new DataView(localHeader);
        localView.setUint32(0, 0x04034b50, true);
        localView.setUint16(4, 20, true);
        localView.setUint16(8, method, true);
        localView.setUint32(18, payload.byteLength, true);
        localView.setUint32(22, rawBytes.byteLength, true);
        localView.setUint16(26, nameBytes.byteLength, true);

        localParts.push(new Uint8Array(localHeader), nameBytes, payload);

        const centralHeader = new ArrayBuffer(46);
        const centralView = new DataView(centralHeader);
        centralView.setUint32(0, 0x02014b50, true);
        centralView.setUint16(4, 20, true);
        centralView.setUint16(6, 20, true);
        centralView.setUint16(10, method, true);
        centralView.setUint32(20, payload.byteLength, true);
        centralView.setUint32(24, rawBytes.byteLength, true);
        centralView.setUint16(28, nameBytes.byteLength, true);
        centralView.setUint32(42, localOffset, true);

        centralParts.push(new Uint8Array(centralHeader), nameBytes);
        localOffset += 30 + nameBytes.byteLength + payload.byteLength;
    }

    const centralDirSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
    const eocd = new ArrayBuffer(22);
    const eocdView = new DataView(eocd);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(8, entries.length, true);
    eocdView.setUint16(10, entries.length, true);
    eocdView.setUint32(12, centralDirSize, true);
    eocdView.setUint32(16, localOffset, true);

    const blobParts: BlobPart[] = [
        ...localParts.map((part) => new Uint8Array(part)),
        ...centralParts.map((part) => new Uint8Array(part)),
        new Uint8Array(eocd),
    ];

    return new Blob(blobParts, { type: 'application/zip' });
}

async function deflateRaw(input: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    const stream = new Blob([new Uint8Array(input)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    let done = false;
    while (!done) {
        const result = await reader.read();
        done = result.done;
        if (result.value) {
            chunks.push(result.value);
            total += result.value.byteLength;
        }
    }

    const out = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return out;
}
