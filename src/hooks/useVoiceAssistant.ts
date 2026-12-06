import { useCallback, useEffect, useRef, useState } from 'react';
import type { JarvisVoiceName } from '../types/chat';
import { clampSpeakingRate } from '../utils/storage';

export type VoiceInputState = 'idle' | 'recording' | 'transcribing';

const MAX_RECORDING_SECONDS = 60;

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode recorded audio.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToAudioUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

interface UseVoiceAssistantOptions {
  speakingRate: number;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
}

export function useVoiceAssistant({
  speakingRate,
  onTranscript,
  onError,
}: UseVoiceAssistantOptions) {
  const [voiceState, setVoiceState] = useState<VoiceInputState>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingAudioMessageId, setLoadingAudioMessageId] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speakingRateRef = useRef(clampSpeakingRate(speakingRate));

  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;

  useEffect(() => {
    const safeRate = clampSpeakingRate(speakingRate);
    speakingRateRef.current = safeRate;
    if (audioRef.current) {
      audioRef.current.playbackRate = safeRate;
    }
  }, [speakingRate]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stopSpeaking = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;

    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeakingMessageId(null);
    setLoadingAudioMessageId(null);
  }, []);

  const stopAndTranscribe = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      cancelledRef.current = false;
      clearTimer();
      recorder.stop();
    }
  }, [clearTimer]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    clearTimer();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      releaseStream();
      setVoiceState('idle');
      setRecordingSeconds(0);
    }
  }, [clearTimer, releaseStream]);

  const startRecording = useCallback(async () => {
    if (voiceState !== 'idle') return;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      onErrorRef.current(
        'Voice recording is not supported in this browser. You can still type messages directly.'
      );
      return;
    }

    stopSpeaking();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelledRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        clearTimer();
        releaseStream();
        recorderRef.current = null;

        if (cancelledRef.current) {
          chunksRef.current = [];
          setVoiceState('idle');
          setRecordingSeconds(0);
          return;
        }

        const recordedType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: recordedType });
        chunksRef.current = [];

        if (blob.size < 256) {
          setVoiceState('idle');
          setRecordingSeconds(0);
          onErrorRef.current('Recording was too short. Hold or speak clearly and try again.');
          return;
        }

        setVoiceState('transcribing');
        const transcribeController = new AbortController();
        const transcribeTimeout = window.setTimeout(() => transcribeController.abort(), 25_000);
        try {
          const audioBase64 = await blobToBase64(blob);
          const response = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: recordedType,
            }),
            signal: transcribeController.signal,
          });

          const data = (await response.json()) as { text?: string; error?: string };
          if (!response.ok || !data.text) {
            throw new Error(data.error || 'Could not transcribe voice recording.');
          }

          onTranscriptRef.current(data.text);
        } catch (err) {
          const isTimeout = err instanceof DOMException && err.name === 'AbortError';
          const msg = isTimeout
            ? 'Voice transcription timed out. Please try speaking again.'
            : err instanceof Error && err.message
              ? err.message
              : 'Voice transcription failed. Please try again.';
          onErrorRef.current(msg);
        } finally {
          window.clearTimeout(transcribeTimeout);
          setVoiceState('idle');
          setRecordingSeconds(0);
        }
      };

      recorder.start(250);
      setVoiceState('recording');
      setRecordingSeconds(0);

      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            stopAndTranscribe();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      releaseStream();
      setVoiceState('idle');
      setRecordingSeconds(0);
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      onErrorRef.current(
        isDenied
          ? 'Microphone access was denied. Allow microphone permissions in your browser settings to use voice commands.'
          : 'Unable to access microphone. Check that a microphone is connected and try again.'
      );
    }
  }, [clearTimer, releaseStream, stopAndTranscribe, stopSpeaking, voiceState]);

  const speakMessage = useCallback(
    async (messageId: string, text: string, voiceName: JarvisVoiceName) => {
      if (speakingMessageId === messageId || loadingAudioMessageId === messageId) {
        stopSpeaking();
        return;
      }

      stopSpeaking();
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setLoadingAudioMessageId(messageId);
      let timedOut = false;
      const ttsTimeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 25_000);

      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceName }),
          signal: controller.signal,
        });

        const data = (await response.json()) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (!response.ok || !data.audioBase64) {
          throw new Error(data.error || 'Unable to generate spoken audio.');
        }

        if (controller.signal.aborted) {
          return;
        }

        const audioUrl = base64ToAudioUrl(data.audioBase64, data.mimeType || 'audio/wav');
        const audio = new Audio(audioUrl);
        audio.playbackRate = speakingRateRef.current;
        if ('preservesPitch' in audio) {
          audio.preservesPitch = true;
        }
        audioUrlRef.current = audioUrl;
        audioRef.current = audio;

        audio.onended = () => {
          stopSpeaking();
        };
        audio.onerror = () => {
          stopSpeaking();
          onErrorRef.current('Audio playback could not start on this device.');
        };

        setLoadingAudioMessageId(null);
        setSpeakingMessageId(messageId);
        await audio.play();
      } catch (err) {
        if (controller.signal.aborted && !timedOut) {
          return;
        }
        stopSpeaking();
        const msg = timedOut
          ? 'Speech generation timed out. Please try listening again.'
          : err instanceof Error && err.message
            ? err.message
            : 'Unable to play spoken audio right now.';
        onErrorRef.current(msg);
      } finally {
        window.clearTimeout(ttsTimeout);
      }
    },
    [loadingAudioMessageId, speakingMessageId, stopSpeaking]
  );

  useEffect(() => {
    return () => {
      clearTimer();
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      releaseStream();
      stopSpeaking();
    };
  }, [clearTimer, releaseStream, stopSpeaking]);

  return {
    voiceState,
    recordingSeconds,
    speakingMessageId,
    loadingAudioMessageId,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
    speakMessage,
    stopSpeaking,
  };
}
