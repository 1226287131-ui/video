import assert from 'node:assert/strict'
import test from 'node:test'

import { normalizeModelCapabilitiesResponse } from '../server/model-capabilities.mjs'
import { buildCapabilityVideoSubmitPayload } from '../src/videoPayload.ts'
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
