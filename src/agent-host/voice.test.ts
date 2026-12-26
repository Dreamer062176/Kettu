import { describe, expect, it, vi } from 'vitest'
import type { ModelProvider } from '@shared/providers'
import {
  buildTranscriptionUrl,
  DEFAULT_VOICE_MODEL,
  normalizeAudioMime,
  resolveVoiceModel,
  transcribeVoice,
} from './voice'

function fakeProvider(overrides: Partial<ModelProvider> = {}): ModelProvider {
  return {
    id: 'openai',
    name: 'OpenAI',
    icon: 'openai',
    kind: 'preset',
    presetId: 'openai',
    followPresetUpdates: true,
    isLocal: false,
    endpoints: { chat: 'https://api.openai.com/v1' },
    authKind: 'bearer',
    headers: {},
    key: { set: true, last4: '1234' },
    currency: null,
    balanceSpec: null,
    balance: null,
    budget: null,
    status: { state: 'connected', checkedAt: null, latencyMs: null, error: null },
    models: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

describe('voice helpers', () => {
  it('normalizes audio MIME types and strips codec suffixes', () => {
    expect(normalizeAudioMime('audio/webm;codecs=opus')).toEqual({
      mime: 'audio/webm',
      ext: 'webm',
    })
    expect(normalizeAudioMime('audio/mp4')).toEqual({ mime: 'audio/mp4', ext: 'm4a' })
    expect(normalizeAudioMime('video/mp4')).toBeNull()
  })

  it('builds the Whisper transcription URL without duplicating suffixes', () => {
    expect(buildTranscriptionUrl('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/audio/transcriptions',
    )
    expect(buildTranscriptionUrl('https://example.com/v1/audio/transcriptions')).toBe(
      'https://example.com/v1/audio/transcriptions',
    )
  })

  it('auto-selects a provider ASR model when default whisper-1 is unavailable', () => {
    const siliconflow = fakeProvider({
      models: [
        {
          id: 'deepseek-ai/DeepSeek-V3',
          contextWindow: null,
          price: null,
          enabled: true,
          source: 'synced',
        },
        {
          id: 'FunAudioLLM/SenseVoiceSmall',
          contextWindow: null,
          price: null,
          enabled: true,
          source: 'synced',
        },
      ],
    })
    expect(resolveVoiceModel(siliconflow, DEFAULT_VOICE_MODEL)).toBe('FunAudioLLM/SenseVoiceSmall')
    expect(resolveVoiceModel(siliconflow, '')).toBe('FunAudioLLM/SenseVoiceSmall')
    expect(resolveVoiceModel(siliconflow, 'TeleAI/TeleSpeechASR')).toBe('TeleAI/TeleSpeechASR')

    const openaiWithWhisper = fakeProvider({
      models: [
        {
          id: 'whisper-1',
          contextWindow: null,
          price: null,
          enabled: true,
          source: 'preset',
        },
        {
          id: 'FunAudioLLM/SenseVoiceSmall',
          contextWindow: null,
          price: null,
          enabled: true,
          source: 'synced',
        },
      ],
    })
    expect(resolveVoiceModel(openaiWithWhisper, DEFAULT_VOICE_MODEL)).toBe('whisper-1')
  })
})

describe('transcribeVoice', () => {
  it('auto-selects the first enabled OpenAI-compatible provider with a key and sends multipart form data', async () => {
    const anthropicOnly = fakeProvider({
      id: 'anthropic',
      name: 'Anthropic',
      endpoints: { anthropic: 'https://api.anthropic.com' },
    })
    const openai = fakeProvider({
      id: 'siliconflow',
      name: 'SiliconFlow',
      endpoints: { chat: 'https://api.siliconflow.cn/v1/' },
      headers: { 'X-Custom': '1', 'Content-Type': 'application/json' },
    })

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(url).toBe('https://api.siliconflow.cn/v1/audio/transcriptions')
      expect(init?.method).toBe('POST')
      const headers = init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer sk-test-secret')
      expect(headers['X-Custom']).toBe('1')
      expect(headers['Content-Type']).toBeUndefined()
      const form = init?.body as FormData
      expect(form.get('model')).toBe(DEFAULT_VOICE_MODEL)
      expect(form.get('language')).toBe('zh')
      const file = form.get('file') as File
      expect(file.name).toBe('voice.webm')
      return new Response(JSON.stringify({ text: '  你好，世界  ' }), { status: 200 })
    })

    const result = await transcribeVoice(
      {
        listProviders: () => [anthropicOnly, openai],
        getProvider: (id) => (id === 'siliconflow' ? openai : null),
        getSecretKey: (id) => (id === 'siliconflow' ? 'sk-test-secret' : null),
        fetch: fetchMock as unknown as typeof fetch,
      },
      {
        audioBase64: Buffer.from('fake-webm-audio').toString('base64'),
        mimeType: 'audio/webm;codecs=opus',
        language: 'zh',
      },
    )

    expect(result).toEqual({
      text: '你好，世界',
      providerId: 'siliconflow',
      providerName: 'SiliconFlow',
      model: 'whisper-1',
    })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('rejects unsupported audio types and missing providers cleanly', async () => {
    await expect(
      transcribeVoice(
        {
          listProviders: () => [],
          getProvider: () => null,
          getSecretKey: () => null,
        },
        { audioBase64: Buffer.from('abc').toString('base64'), mimeType: 'text/plain' },
      ),
    ).rejects.toThrow(/Unsupported audio MIME type/)

    await expect(
      transcribeVoice(
        {
          listProviders: () => [],
          getProvider: () => null,
          getSecretKey: () => null,
        },
        { audioBase64: Buffer.from('abc').toString('base64'), mimeType: 'audio/webm' },
      ),
    ).rejects.toThrow(/No OpenAI-compatible model provider/)
  })
})
