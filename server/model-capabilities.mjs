const MODEL_CAPABILITIES_SOURCE = 'https://docs.kkone.vip/api/models'
const MAX_MODEL_CAPABILITY_BYTES = 2 * 1024 * 1024
const MAX_MODEL_CAPABILITY_COUNT = 500

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function normalizeModelCapabilitiesResponse(payload, refreshedAt = new Date().toISOString()) {
  if (!isRecord(payload) || payload.success !== true || !Array.isArray(payload.data)) {
    throw new Error('模型能力接口返回格式无效')
  }
  if (payload.data.length > MAX_MODEL_CAPABILITY_COUNT) {
    throw new Error(`模型能力数量超过上限 ${MAX_MODEL_CAPABILITY_COUNT}`)
  }

  const seenModels = new Set()
  const data = payload.data.map((item) => {
    if (!isRecord(item) || typeof item.model_name !== 'string' || !item.model_name.trim()) {
      throw new Error('模型能力数据缺少 model_name')
    }
    const modelName = item.model_name.trim()
    const normalizedName = modelName.toLowerCase()
    if (seenModels.has(normalizedName)) throw new Error(`模型能力包含重复模型 ${modelName}`)
    seenModels.add(normalizedName)
    if (!isRecord(item.duration) || !isRecord(item.reference_limits) || !isRecord(item.modes)) {
      throw new Error(`模型 ${modelName} 的能力字段不完整`)
    }
    return item
  })

  return {
    schema_version: typeof payload.schema_version === 'string' ? payload.schema_version : 'unknown',
    refreshed_at: refreshedAt,
    source: MODEL_CAPABILITIES_SOURCE,
    data,
  }
}

export async function fetchModelCapabilities(fetchImpl = fetch) {
  const response = await fetchImpl(MODEL_CAPABILITIES_SOURCE, {
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`模型能力文档返回 HTTP ${response.status}`)
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_MODEL_CAPABILITY_BYTES) {
    throw new Error('模型能力文档超过 2 MB')
  }
  const body = await response.text()
  if (Buffer.byteLength(body) > MAX_MODEL_CAPABILITY_BYTES) throw new Error('模型能力文档超过 2 MB')
  let payload
  try {
    payload = JSON.parse(body)
  } catch {
    throw new Error('模型能力文档不是有效 JSON')
  }
  return normalizeModelCapabilitiesResponse(payload)
}
