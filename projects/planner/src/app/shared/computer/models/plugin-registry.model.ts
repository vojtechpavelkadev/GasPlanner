import {
    ALLOWED_FONT_EXTENSIONS,
    ALLOWED_IMAGE_EXTENSIONS,
    ComputerPluginConfig,
    ComputerPluginManifest,
    ComputerPluginManifestEntry,
} from '../schemas';

export { ALLOWED_FONT_EXTENSIONS, ALLOWED_IMAGE_EXTENSIONS };
export type { ComputerPluginManifest, ComputerPluginManifestEntry };

/**
 * Registry catalog, IndexedDB persistence, asset safety limits, and
 * validation result types (computers/plugin.md, Sections 3 & 9).
 */

/** Maximum allowed total byte size for a locally imported plugin bundle (5 MB). */
export const MAX_IMPORT_BUNDLE_BYTES = 5 * 1024 * 1024;

/** Maximum allowed pixel width or height for a locally imported screen image. */
export const MAX_IMAGE_DIMENSION_PX = 2048;

export const ALLOWED_IMAGE_MIME_TYPES: readonly string[] = [
    'image/png',
    'image/webp',
    'image/jpeg',
];

export const ALLOWED_FONT_MIME_TYPES: readonly string[] = [
    'font/woff2',
    'font/ttf',
    'application/font-woff2',
    'application/x-font-ttf',
    'application/octet-stream',
];

export type ComputerPluginSource = 'builtin' | 'local';

/** Catalog entry exposed to the simulator UI dropdown (merged builtin + local). */
export interface ComputerPluginDescriptor {
    id: string;
    name: string;
    manufacturer: string;
    version: string;
    source: ComputerPluginSource;
    /** Relative path under assets/computers/ for builtin entries */
    path?: string;
    /** Resolved URL for an optional preview thumbnail */
    thumbnailUrl?: string;
    /** True when a local import shadows a builtin plugin sharing the same id */
    hasLocalOverride?: boolean;
    /** Populated when loading/validation of this plugin failed */
    error?: string;
}

/** IndexedDB persisted record for a locally imported computer plugin. */
export interface StoredComputerPluginRecord {
    id: string;
    importedAt: number;
    config: ComputerPluginConfig;
    /** Stored binary assets keyed by normalized relative path (e.g. "screens/full.png") */
    files: Record<string, Blob>;
}

/** Loaded and validated plugin ready to be bound to ComputerDisplayComponent. */
export interface ResolvedComputerPlugin {
    readonly config: ComputerPluginConfig;
    readonly source: ComputerPluginSource;
    /** Map of normalized relative asset path -> resolved runtime URL (static URL or blob: URL) */
    readonly assetUrls: ReadonlyMap<string, string>;
    /** Resolves a relative path from plugin.json to a runtime URL. */
    resolveAssetUrl(relativePath: string | undefined): string | undefined;
    /** Releases any allocated object URLs associated with this loaded plugin. */
    dispose(): void;
}

export type PluginValidationErrorCode =
    | 'INVALID_TYPE'
    | 'MISSING_REQUIRED'
    | 'UNSUPPORTED_SCHEMA_VERSION'
    | 'INVALID_FORMAT'
    | 'OUT_OF_RANGE'
    | 'DUPLICATE_ID'
    | 'BROKEN_REFERENCE'
    | 'UNSAFE_PATH'
    | 'UNSUPPORTED_ASSET_TYPE'
    | 'MISSING_ASSET_FILE'
    | 'BUNDLE_TOO_LARGE'
    | 'IMAGE_TOO_LARGE';

export interface PluginValidationError {
    path: string;
    code: PluginValidationErrorCode;
    message: string;
}

export interface PluginValidationResult<T = unknown> {
    valid: boolean;
    errors: PluginValidationError[];
    data?: T;
}
