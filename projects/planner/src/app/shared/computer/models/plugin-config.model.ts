/**
 * Re-exports declarative plugin.json configuration types and constants derived from the
 * Zod schemas in ../schemas so schema definitions remain the single source of truth.
 */
export {
    CURRENT_SCHEMA_VERSION,
    DEFAULT_WARNING_ANIMATION_INTERVAL_MS,
    DEFAULT_WARNING_CYCLE_INTERVAL_MS,
    DEFAULT_WARNING_DISPLAY_SECONDS,
    DURATION_PATTERNS,
    FONT_STYLES,
    ROUNDING_MODES,
    SUPPORTED_SCHEMA_MAJOR,
    TEXT_ALIGNS,
    TEXT_BASELINES,
    TEXT_TRANSFORMS,
    VALUE_FORMAT_TYPES,
    WARNING_ANIMATION_TYPES,
    WARNING_CONFLICT_STRATEGIES,
} from '../schemas';

export type {
    ComputerPluginConfig,
    DurationPattern,
    FontAssetConfig,
    FontStyle,
    FontWeight,
    RoundingMode,
    ScreenBackgroundConfig,
    ScreenCanvasConfig,
    ScreenConfig,
    ScreenViewportConfig,
    TextAlign,
    TextBaseline,
    TextElementConfig,
    TextElementSource,
    TextStyleConfig,
    TextTransform,
    ValueFormatConfig,
    ValueFormatType,
    WarningAnimationConfig,
    WarningAnimationType,
    WarningConflictStrategy,
    WarningRuleConfig,
    WarningsConfig,
    WarningStyleConfig,
    WarningZoneConfig,
} from '../schemas';
