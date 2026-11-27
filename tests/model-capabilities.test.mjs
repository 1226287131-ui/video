import assert from 'node:assert/strict'
import test from 'node:test'

import { fetchModelCapabilities, normalizeModelCapabilitiesResponse } from '../server/model-capabilities.mjs'
import { buildCapabilityVideoSubmitPayload, buildVideoV2SubmitPayload } from '../src/videoPayload.ts'
import {
  getCapabilityDurationOptions,
  getCapabilityMediaLimits,
  isCapabilityDurationAllowed,
  resolveModelCapability,
} from '../src/modelCapabilities.ts'

const model = {
  model_name: 'new-video-model',
  duration: { min_seconds: 4, max_seconds: 12 },
  reference_limits: {
    images: { max: 8 },
    videos: { max: 2 },
    audios: { max: 1 },
  },
  modes: { text_to_video: true, image_reference: true },
}

test('normalizes the documented model catalog and keeps capability data', () => {
  const result = normalizeModelCapabilitiesResponse({
    success: true,
    schema_version: '1',
    data: [model],
  }, '2026-11-27T00:00:00.000Z')

  assert.equal(result.refreshed_at, '2026-11-27T00:00:00.000Z')
  assert.equal(result.data[0].model_name, 'new-video-model')
  assert.equal(result.data[0].reference_limits.videos.max, 2)
})

test('rejects invalid catalogs and duplicate model names', () => {
  assert.throws(() => normalizeModelCapabilitiesResponse({ success: false, data: [] }), /格式无效/u)
  assert.throws(() => normalizeModelCapabilitiesResponse({ success: true, data: [model, { ...model, model_name: ' NEW-VIDEO-MODEL ' }] }), /重复模型/u)
  assert.throws(() => normalizeModelCapabilitiesResponse({ success: true, data: [{ ...model, duration: null }] }), /能力字段不完整/u)
})

test('reads discrete durations and applies mode and resolution overrides', () => {
  const capability = {
    ...model,
    notes: '生成时长仅支持 10、20、30 秒。',
    supported_resolutions: ['480p', '720p'],
    reference_limits: {
      images: { max: 8 },
      videos: { max: 2 },
      audios: { max: 1 },
    },
    modes: { text_to_video: true, image_reference: true, video_reference: true },
    mode_overrides: [{
      mode: 'video_reference',
      resolution: '720p',
      capabilities: { reference_limits: { images: { max: 5 } } },
    }],
  }
  const resolved = resolveModelCapability(capability, 'video_reference', '720p')

  assert.deepEqual(getCapabilityDurationOptions(capability), [10, 20, 30])
  assert.equal(isCapabilityDurationAllowed(20, capability, { min: 1, max: 30 }), true)
  assert.equal(isCapabilityDurationAllowed(15, capability, { min: 1, max: 30 }), false)
  assert.deepEqual(getCapabilityMediaLimits(resolved, { images: 9, videos: 3, audios: 3 }), {
    images: 5,
    videos: 2,
    audios: 1,
  })
})

test('builds the generic resource payload with the documented ratio field', () => {
  const payload = buildCapabilityVideoSubmitPayload({
    model: 'new-video-model',
    prompt: 'A quiet ocean at sunrise',
    duration: 10,
    ratio: '16:9',
    ratioField: 'aspect_ratio',
    resolution: '720p',
    images: ['https://example.com/reference.jpg'],
    videos: [],
    audios: [],
  })

  assert.equal(payload.aspect_ratio, '16:9')
  assert.equal(payload.resolution, '720p')
  assert.deepEqual(payload.images, ['https://example.com/reference.jpg'])
  assert.equal('ratio' in payload, false)
  assert.throws(() => buildCapabilityVideoSubmitPayload({
    model: 'new-video-model', prompt: 'test', duration: 5, ratio: '16:9', ratioField: 'aspect',
    images: [], videos: [], audios: [],
  }), /暂不支持自动提交/u)
})

test('requests fresh capability data from the documentation source', async () => {
  const result = await fetchModelCapabilities(async (url, options) => {
    assert.equal(url, 'https://docs.kkone.vip/api/models')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.headers['Cache-Control'], 'no-cache')
    return new Response(JSON.stringify({ success: true, schema_version: '1.0', data: [model] }))
  })
  assert.equal(result.data[0].model_name, model.model_name)
})

test('accepts the refreshed V2 special-price duration range through its existing adapter', () => {
  const capability = {
    ...model,
    model_name: 'video-v2-特价版',
    duration: { min_seconds: 2, max_seconds: 15 },
    supported_resolutions: ['720p'],
  }
  const payload = buildVideoV2SubmitPayload({
    model: capability.model_name, prompt: 'test', duration: 2, aspectRatio: '16:9',
    resolution: '720p', generateAudio: true, images: [], videos: [], audios: [], capability,
  })
  assert.equal(payload.duration, 2)
})

test('keeps audio references for image models that disable video references', () => {
  const capability = {
    ...model,
    model_name: 'vidu-720',
    reference_limits: { images: { min: 1, max: 10 }, videos: { max: 0 }, audios: { max: 3 } },
    modes: { text_to_video: false, image_reference: true, video_reference: false },
  }
  assert.deepEqual(getCapabilityMediaLimits(capability, { images: 9, videos: 3, audios: 3 }), {
    images: 10, videos: 0, audios: 3,
  })
})

test('enforces a single allowed duration even when bounds permit other values', () => {
  const capability = { ...model, duration: { min_seconds: 2, max_seconds: 30, allowed_values: [10] } }
  assert.equal(isCapabilityDurationAllowed(5, capability, { min: 2, max: 30 }), false)
  assert.equal(isCapabilityDurationAllowed(10, capability, { min: 2, max: 30 }), true)
})
