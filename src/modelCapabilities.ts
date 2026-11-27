export type ModelCapabilityMediaKind = 'images' | 'videos' | 'audios'
export type ModelCapabilityMode = 'text_to_video' | 'image_reference' | 'video_reference'

export type ModelCapability = {
  model_name: string
  display_name?: string
  description?: string
  notes?: string
  supported_ratios?: string[] | null
  default_ratio?: string | null
  ratio_field?: string | null
  supported_resolutions?: string[] | null
  default_resolution?: string | null
  duration: {
    min_seconds?: number | null
    max_seconds?: number | null
    default_seconds?: number | null
    allowed_values?: number[] | null
  }
  reference_limits: Record<ModelCapabilityMediaKind, { min?: number | null, max?: number | null }>
  modes: Partial<Record<ModelCapabilityMode, boolean | null>>
  mode_overrides?: unknown[] | null
  updated_at?: string
  supported?: boolean | null
}

export type ModelCapabilityCatalog = {
  schema_version?: string | null
  refreshed_at?: string | null
  source?: string
  data: ModelCapability[]
}

export const EMPTY_MODEL_CAPABILITY_CATALOG: ModelCapabilityCatalog = { data: [] }

export function findModelCapability(catalog: ModelCapabilityCatalog, modelName: unknown) {
  const normalizedName = String(modelName || '').trim().toLocaleLowerCase()
  if (!normalizedName) return undefined
  return catalog.data.find((capability) => capability.model_name.trim().toLocaleLowerCase() === normalizedName)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizedResolution(value: unknown) {
  return String(value || '').trim().toLowerCase()
}

export function resolveModelCapability(
  capability: ModelCapability | undefined,
  mode: ModelCapabilityMode,
  resolution: unknown,
): ModelCapability | undefined {
  if (!capability) return undefined
  const selectedResolution = normalizedResolution(resolution)
  const resolved = { ...capability, duration: { ...capability.duration }, reference_limits: { ...capability.reference_limits }, modes: { ...capability.modes } }
  for (const rawOverride of capability.mode_overrides ?? []) {
    if (!isRecord(rawOverride)) continue
    const overrideMode = String(rawOverride.mode || '').trim()
    const overrideResolution = normalizedResolution(rawOverride.resolution)
    if (overrideMode && overrideMode !== mode) continue
    if (overrideResolution && overrideResolution !== selectedResolution) continue
    const patch = isRecord(rawOverride.capabilities) ? rawOverride.capabilities : rawOverride
    if (Array.isArray(patch.supported_ratios)) resolved.supported_ratios = patch.supported_ratios as string[]
    if (Array.isArray(patch.supported_resolutions)) resolved.supported_resolutions = patch.supported_resolutions as string[]
    if (typeof patch.default_ratio === 'string' || patch.default_ratio === null) resolved.default_ratio = patch.default_ratio as string | null
    if (typeof patch.ratio_field === 'string' || patch.ratio_field === null) resolved.ratio_field = patch.ratio_field as string | null
    if (typeof patch.default_resolution === 'string' || patch.default_resolution === null) resolved.default_resolution = patch.default_resolution as string | null
    if (isRecord(patch.duration)) resolved.duration = { ...resolved.duration, ...patch.duration } as ModelCapability['duration']
    if (isRecord(patch.reference_limits)) resolved.reference_limits = { ...resolved.reference_limits, ...patch.reference_limits } as ModelCapability['reference_limits']
    if (isRecord(patch.modes)) resolved.modes = { ...resolved.modes, ...patch.modes } as ModelCapability['modes']
    if (typeof patch.supported === 'boolean' || patch.supported === null) resolved.supported = patch.supported as boolean | null
  }
  return resolved
}

export function getCapabilityDurationBounds(capability: ModelCapability | undefined, fallback: { min: number, max: number }) {
  const minimum = capability?.duration.min_seconds
  const maximum = capability?.duration.max_seconds
  return {
    min: Number.isInteger(minimum) && Number(minimum) >= 0 ? Number(minimum) : fallback.min,
    max: Number.isInteger(maximum) && Number(maximum) >= 0 ? Number(maximum) : fallback.max,
  }
}

export function getCapabilityDurationOptions(capability: ModelCapability | undefined) {
  const configuredValues = capability?.duration.allowed_values
  if (Array.isArray(configuredValues)) {
    const values = [...new Set(configuredValues.filter((value) => Number.isInteger(value) && value >= 0))]
    if (values.length > 0) return values.sort((left, right) => left - right)
  }

  const minimum = capability?.duration.min_seconds
  const maximum = capability?.duration.max_seconds
  if (Number.isInteger(minimum) && minimum === maximum) return [Number(minimum)]

  // The current docs API omits a structured list for models with discrete durations.
  const notes = `${capability?.description || ''}\n${capability?.notes || ''}`
  const discreteDurationText = notes.match(/(?:仅支持|支持)\s*((?:\d+\s*[、,，/]\s*)+\d+)\s*秒(?:之一)?/)
  if (!discreteDurationText) return undefined
  const values = [...new Set(discreteDurationText[1].split(/[、,，/]/).map((value) => Number(value.trim())))]
    .filter((value) => Number.isInteger(value) && value >= 0)
    .sort((left, right) => left - right)
  return values.length > 0 ? values : undefined
}

export function getCapabilityMediaLimit(
  capability: ModelCapability | undefined,
  kind: ModelCapabilityMediaKind,
  fallback: number,
) {
  const limit = capability?.reference_limits[kind]?.max
  return Number.isInteger(limit) && Number(limit) >= 0 ? Number(limit) : fallback
}

export function isCapabilityDurationAllowed(value: unknown, capability: ModelCapability | undefined, fallback: { min: number, max: number }) {
  const duration = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  if (!Number.isInteger(duration)) return false
  const allowedValues = getCapabilityDurationOptions(capability)
  if (allowedValues) return allowedValues.includes(duration)
  const bounds = getCapabilityDurationBounds(capability, fallback)
  return duration >= bounds.min && duration <= bounds.max
}

export function capabilityModeSupported(capability: ModelCapability | undefined, mode: ModelCapabilityMode) {
  return capability?.modes[mode] !== false
}

export function getCapabilityRatios(capability: ModelCapability | undefined, fallback: readonly string[]) {
  const ratios = capability?.supported_ratios
  if (Array.isArray(ratios) && ratios.length > 0) return ratios
  return capability?.default_ratio ? [capability.default_ratio] : [...fallback]
}

export function getCapabilityResolutions(capability: ModelCapability | undefined, fallback: readonly string[]) {
  const resolutions = capability?.supported_resolutions
  if (Array.isArray(resolutions) && resolutions.length > 0) return resolutions
  return capability?.default_resolution ? [capability.default_resolution] : [...fallback]
}

export function getCapabilityMediaLimits(
  capability: ModelCapability | undefined,
  fallback: { images: number, videos: number, audios: number },
) {
  return {
    images: capabilityModeSupported(capability, 'image_reference') ? getCapabilityMediaLimit(capability, 'images', fallback.images) : 0,
    videos: capabilityModeSupported(capability, 'video_reference') ? getCapabilityMediaLimit(capability, 'videos', fallback.videos) : 0,
    audios: getCapabilityMediaLimit(capability, 'audios', fallback.audios),
  }
}

export function isGenericCapabilityVideoModel(modelName: unknown, capability: ModelCapability | undefined) {
  if (!capability) return false
  const normalizedName = String(modelName || '').trim().toLocaleLowerCase()
  return normalizedName !== 'minimax-h3'
    && !normalizedName.startsWith('video-v2')
    && !normalizedName.startsWith('grok-imagine')
}
