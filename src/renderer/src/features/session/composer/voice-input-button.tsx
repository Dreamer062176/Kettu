// Microphone button for the session and New session composers: records audio via MediaRecorder,
// transcribes through the agent host's Whisper-compatible `voice.transcribe` RPC (reusing
// configured OpenAI-compatible model providers), and inserts the text into the prompt box.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic01Icon, StopIcon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { onAppEvent } from '@renderer/app/events'
import { Kbd } from '@renderer/components/ui/kbd'
import { Spinner } from '@renderer/components/ui/spinner'
import { toast } from '@renderer/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { Glyph } from '@renderer/features/shell/glyph'
import { clearBeat, setBeatInterval } from '@renderer/lib/beat'
import { errorMessage, host } from '@renderer/lib/host'
import { useFormattedShortcut } from '@renderer/lib/shortcuts'
import { useSettingsStore } from '@renderer/stores/settings'
import { usePaneFocused } from '@renderer/features/split/pane-context'

type VoicePhase = 'idle' | 'recording' | 'transcribing'

const PREFERRED_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
] as const

function pickAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined
  }
  return PREFERRED_MIMES.find((mime) => MediaRecorder.isTypeSupported(mime))
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read recorded audio'))
    reader.readAsDataURL(blob)
  })
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export function VoiceInputButton({
  disabled = false,
  onTranscript,
}: {
  paneId?: string | null
  disabled?: boolean
  onTranscript: (text: string) => void
}) {
  const { t } = useTranslation('composer')
  const shortcut = useFormattedShortcut('voiceInput')
  const paneFocused = usePaneFocused()
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const phaseRef = useRef<VoicePhase>('idle')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const discardRef = useRef(false)
  const onTranscriptRef = useRef(onTranscript)
  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])

  const setPhaseSync = useCallback((next: VoicePhase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const stopTracks = useCallback(() => {
    const stream = streamRef.current
    streamRef.current = null
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
    }
  }, [])

  const stopRecording = useCallback(
    (discard = false) => {
      discardRef.current = discard
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          stopTracks()
          setPhaseSync('idle')
        }
      } else {
        stopTracks()
        setPhaseSync('idle')
      }
    },
    [setPhaseSync, stopTracks],
  )

  const startRecording = useCallback(async () => {
    if (disabled || phaseRef.current !== 'idle') return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast(t('controls.voiceUnsupported'), undefined, { tone: 'warning' })
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      toast(t('controls.voiceMicDenied', { error: errorMessage(error) }), undefined, {
        tone: 'warning',
      })
      return
    }

    const mimeType = pickAudioMime()
    let recorder: MediaRecorder
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
    } catch (error) {
      for (const track of stream.getTracks()) track.stop()
      toast(errorMessage(error), undefined, { tone: 'warning' })
      return
    }

    streamRef.current = stream
    recorderRef.current = recorder
    chunksRef.current = []
    discardRef.current = false
    setElapsed(0)
    setPhaseSync('recording')

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
    }

    recorder.onstop = () => {
      const recordedMime = recorder.mimeType || mimeType || 'audio/webm'
      const chunks = chunksRef.current
      chunksRef.current = []
      recorderRef.current = null
      stopTracks()

      if (discardRef.current || chunks.length === 0) {
        setPhaseSync('idle')
        return
      }

      const blob = new Blob(chunks, { type: recordedMime })
      setPhaseSync('transcribing')
      void (async () => {
        try {
          const audioBase64 = await blobToBase64(blob)
          const { voiceProviderId, voiceModel } = useSettingsStore.getState().settings.general
          const result = await host('voice.transcribe', {
            audioBase64,
            mimeType: recordedMime,
            ...(voiceProviderId ? { providerId: voiceProviderId } : {}),
            ...(voiceModel ? { model: voiceModel } : {}),
          })
          if (result.text) {
            onTranscriptRef.current(result.text)
          } else {
            toast(t('controls.voiceEmpty'), undefined, { tone: 'warning' })
          }
        } catch (error) {
          toast(errorMessage(error), undefined, { tone: 'warning' })
        } finally {
          setPhaseSync('idle')
        }
      })()
    }

    recorder.start()
  }, [disabled, setPhaseSync, stopTracks, t])

  const toggle = useCallback(() => {
    if (phaseRef.current === 'recording') {
      stopRecording(false)
    } else if (phaseRef.current === 'idle') {
      void startRecording()
    }
  }, [startRecording, stopRecording])

  // Elapsed recording timer + Esc to discard active recording.
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = setBeatInterval(() => setElapsed((n) => n + 1), 1000)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        stopRecording(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearBeat(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [phase, stopRecording])

  // Clean up microphone stream on unmount.
  useEffect(() => {
    return () => {
      discardRef.current = true
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop()
        } catch {
          // Ignore teardown errors.
        }
      }
      stopTracks()
    }
  }, [stopTracks])

  // Global shortcut `voiceInput` (default Alt+V) toggles the active pane's composer button.
  useEffect(() => {
    if (!paneFocused) return
    return onAppEvent((event) => {
      if (event.kind !== 'voice-toggle') return
      toggle()
    })
  }, [paneFocused, toggle])

  const label =
    phase === 'recording'
      ? t('controls.voiceStop')
      : phase === 'transcribing'
        ? t('controls.voiceTranscribing')
        : t('controls.voiceInput')

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="kettu-voice-btn"
            data-phase={phase}
            aria-label={label}
            aria-pressed={phase === 'recording'}
            disabled={disabled || phase === 'transcribing'}
            onClick={toggle}
          />
        }
      >
        {phase === 'transcribing' ? (
          <Spinner className="size-3.5" />
        ) : phase === 'recording' ? (
          <>
            <span className="kettu-voice-btn__dot" aria-hidden="true" />
            <span className="kettu-voice-btn__time">{formatElapsed(elapsed)}</span>
            <Glyph icon={StopIcon} size={13} />
          </>
        ) : (
          <Glyph icon={Mic01Icon} size={15} />
        )}
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {phase !== 'transcribing' && shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
