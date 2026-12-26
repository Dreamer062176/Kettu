// Voice-to-text transcription in the agent host: reuses configured OpenAI-compatible model
// providers and their encrypted API keys via `/audio/transcriptions` (Whisper API).

import type { ModelProvider } from '@shared/providers'
import type { VoiceTranscribeParams, VoiceTranscribeResult } from '@shared/agent-host'
import { HostError } from './errors'
import { hostFetch } from './network'

/** Standard Whisper API upload ceiling (25 MiB). */
export const MAX_VOICE_AUDIO_BYTES = 25 * 1024 * 1024
export const DEFAULT_VOICE_MODEL = 'whisper-1'
const TRANSCRIBE_TIMEOUT_MS = 60_000

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
}

export interface VoiceTranscribeDeps {
  listProviders(): readonly ModelProvider[]
  getProvider(providerId: string): ModelProvider | null
  getSecretKey(providerId: string): string | null
  fetch?: typeof fetch
}

/** Normalizes a MIME string (stripping `;codecs=...`) and returns its file extension if allowed. */
export function normalizeAudioMime(raw: string): { mime: string; ext: string } | null {
  const base = raw.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  const ext = MIME_TO_EXT[base]
  if (!ext) return null
  return { mime: base, ext }
}

/** Builds the OpenAI-compatible `/audio/transcriptions` URL from a provider's base endpoint. */
export function buildTranscriptionUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (/\/audio\/transcriptions$/i.test(trimmed)) return trimmed
  return `${trimmed}/audio/transcriptions`
}

function openAiEndpointOf(provider: ModelProvider): string | null {
  const url = provider.endpoints.chat ?? provider.endpoints.responses ?? null
  return url && url.trim() !== '' ? url.trim() : null
}

function resolveProvider(
  deps: VoiceTranscribeDeps,
  requestedId?: string | null,
): { provider: ModelProvider; endpoint: string; apiKey: string | null } {
  const trimmedId = requestedId?.trim() || ''
  if (trimmedId) {
    const provider = deps.getProvider(trimmedId)
    if (!provider) {
      throw new HostError('not_found', `Voice provider "${trimmedId}" was not found.`)
    }
    const endpoint = openAiEndpointOf(provider)
    if (!endpoint) {
      throw new HostError(
        'invalid_params',
        `Provider "${provider.name}" has no OpenAI-compatible endpoint for Whisper transcription.`,
      )
    }
    const apiKey = deps.getSecretKey(provider.id)
    if (provider.authKind !== 'none' && !provider.isLocal && !apiKey) {
      throw new HostError(
        'invalid_params',
        `Provider "${provider.name}" has no API key configured for voice transcription.`,
      )
    }
    return { provider, endpoint, apiKey }
  }

  for (const provider of deps.listProviders()) {
    if (provider.disabled) continue
    const endpoint = openAiEndpointOf(provider)
    if (!endpoint) continue
    const apiKey = deps.getSecretKey(provider.id)
    if (provider.authKind === 'none' || provider.isLocal || apiKey) {
      return { provider, endpoint, apiKey }
    }
  }

  throw new HostError(
    'invalid_params',
    'No OpenAI-compatible model provider with an API key is configured for voice input. Add one in Settings > Model providers.',
  )
}

function extractErrorDetail(body: string, status: number): string {
  const trimmed = body.trim()
  if (!trimmed) return `HTTP ${status}`
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: unknown } | string
      message?: unknown
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim()
    if (
      parsed.error &&
      typeof parsed.error === 'object' &&
      typeof parsed.error.message === 'string' &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message.trim()
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim()
  } catch {
    // Plain text error body.
  }
  return trimmed.length > 240 ? `${trimmed.slice(0, 240)}...` : trimmed
}

const ASR_MODEL_RE = /(whisper|sensevoice|telespeech|transcribe|asr|speech-to-text)/i

/**
 * Resolves the model id to send to `/audio/transcriptions`. When the caller leaves the default
 * `whisper-1` unchanged and the provider lists a concrete ASR model (such as
 * `FunAudioLLM/SenseVoiceSmall` on SiliconFlow) without listing `whisper-1`, prefer that model so
 * voice input works out of the box.
 */
export function resolveVoiceModel(
  provider: Pick<ModelProvider, 'models'>,
  requestedModel?: string | null,
): string {
  const trimmed = requestedModel?.trim() || ''
  if (trimmed && trimmed !== DEFAULT_VOICE_MODEL) return trimmed
  const models = provider.models
  if (models.length > 0 && !models.some((m) => m.id === DEFAULT_VOICE_MODEL)) {
    const enabledAsr = models.find((m) => m.enabled !== false && ASR_MODEL_RE.test(m.id))
    if (enabledAsr) return enabledAsr.id
    const anyAsr = models.find((m) => ASR_MODEL_RE.test(m.id))
    if (anyAsr) return anyAsr.id
  }
  return trimmed || DEFAULT_VOICE_MODEL
}

export async function transcribeVoice(
  deps: VoiceTranscribeDeps,
  params: VoiceTranscribeParams,
): Promise<VoiceTranscribeResult> {
  const audioInfo = normalizeAudioMime(params.mimeType)
  if (!audioInfo) {
    throw new HostError('invalid_params', `Unsupported audio MIME type: ${params.mimeType}`)
  }

  const audioBuffer = Buffer.from(params.audioBase64, 'base64')
  if (audioBuffer.byteLength === 0) {
    throw new HostError('invalid_params', 'Recorded audio is empty.')
  }
  if (audioBuffer.byteLength > MAX_VOICE_AUDIO_BYTES) {
    throw new HostError('invalid_params', 'Recorded audio exceeds the 25 MiB Whisper limit.')
  }

  const { provider, endpoint, apiKey } = resolveProvider(deps, params.providerId)
  const model = resolveVoiceModel(provider, params.model)
  const language = params.language?.trim() || undefined
  const url = buildTranscriptionUrl(endpoint)

  const form = new FormData()
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: audioInfo.mime })
  form.append('file', blob, `voice.${audioInfo.ext}`)
  form.append('model', model)
  if (language) form.append('language', language)

  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(provider.headers)) {
    if (k.toLowerCase() === 'content-type' || k.toLowerCase() === 'authorization') continue
    headers[k] = v
  }
  if (apiKey) {
    if (provider.authKind === 'x-api-key') {
      headers['x-api-key'] = apiKey
    } else if (provider.authKind !== 'none') {
      headers['Authorization'] = `Bearer ${apiKey}`
    }
  }

  const fetchImpl = deps.fetch ?? hostFetch
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new HostError('internal', `Voice transcription request failed: ${detail}`)
  }

  const rawText = await response.text()
  if (!response.ok) {
    throw new HostError(
      'internal',
      `Voice transcription failed (${provider.name}, HTTP ${response.status}): ${extractErrorDetail(rawText, response.status)}`,
    )
  }

  let text: string
  try {
    const parsed = JSON.parse(rawText) as { text?: unknown }
    text = typeof parsed.text === 'string' ? parsed.text.trim() : ''
  } catch {
    text = rawText.trim()
  }

  return {
    text,
    providerId: provider.id,
    providerName: provider.name,
    model,
  }
}
