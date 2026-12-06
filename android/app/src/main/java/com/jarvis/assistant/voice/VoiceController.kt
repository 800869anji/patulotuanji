package com.jarvis.assistant.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.Locale

data class VoiceUiState(
    val isListening: Boolean = false,
    val partialTranscript: String = "",
    val rmsLevel: Float = 0f,
    val speakingMessageId: String? = null,
    val isTtsReady: Boolean = false,
)

/**
 * Manages native Android SpeechRecognizer input and TextToSpeech output safely on the Main looper.
 */
class VoiceController(
    private val context: Context,
) : TextToSpeech.OnInitListener {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = TextToSpeech(context.applicationContext, this)

    private val _state = MutableStateFlow(VoiceUiState())
    val state: StateFlow<VoiceUiState> = _state.asStateFlow()

    private var onFinalTranscript: ((String) -> Unit)? = null
    private var onVoiceError: ((String) -> Unit)? = null

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale.getDefault()
            tts?.setOnUtteranceProgressListener(
                object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        _state.value = _state.value.copy(speakingMessageId = utteranceId)
                    }

                    override fun onDone(utteranceId: String?) {
                        if (_state.value.speakingMessageId == utteranceId) {
                            _state.value = _state.value.copy(speakingMessageId = null)
                        }
                    }

                    @Deprecated("Deprecated in Android API")
                    override fun onError(utteranceId: String?) {
                        if (_state.value.speakingMessageId == utteranceId) {
                            _state.value = _state.value.copy(speakingMessageId = null)
                        }
                    }

                    override fun onError(utteranceId: String?, errorCode: Int) {
                        if (_state.value.speakingMessageId == utteranceId) {
                            _state.value = _state.value.copy(speakingMessageId = null)
                        }
                    }
                }
            )
            _state.value = _state.value.copy(isTtsReady = true)
        } else {
            _state.value = _state.value.copy(isTtsReady = false)
        }
    }

    fun startListening(
        onResult: (String) -> Unit,
        onError: (String) -> Unit,
    ) {
        mainHandler.post {
            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                onError("Speech recognition service is not available on this device.")
                return@post
            }

            stopSpeaking()
            onFinalTranscript = onResult
            onVoiceError = onError

            val recognizer = speechRecognizer ?: SpeechRecognizer.createSpeechRecognizer(context).also {
                speechRecognizer = it
            }

            recognizer.setRecognitionListener(
                object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        _state.value = _state.value.copy(
                            isListening = true,
                            partialTranscript = "",
                            rmsLevel = 0f,
                        )
                    }

                    override fun onBeginningOfSpeech() = Unit

                    override fun onRmsChanged(rmsdB: Float) {
                        val normalized = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                        _state.value = _state.value.copy(rmsLevel = normalized)
                    }

                    override fun onBufferReceived(buffer: ByteArray?) = Unit

                    override fun onEndOfSpeech() {
                        _state.value = _state.value.copy(rmsLevel = 0f)
                    }

                    override fun onError(error: Int) {
                        _state.value = _state.value.copy(
                            isListening = false,
                            partialTranscript = "",
                            rmsLevel = 0f,
                        )
                        val message = when (error) {
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                                "Microphone permission is required for voice commands."
                            SpeechRecognizer.ERROR_NO_MATCH,
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                                "Didn't catch that. Tap the microphone and speak clearly."
                            SpeechRecognizer.ERROR_NETWORK,
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                                "Voice recognition encountered a network issue. Please try again."
                            SpeechRecognizer.ERROR_AUDIO ->
                                "Microphone audio capture failed. Check if another app is using the mic."
                            SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
                                "Voice recognizer is busy. Please wait a moment and try again."
                            else ->
                                "Voice input stopped unexpectedly. Please try again."
                        }
                        onVoiceError?.invoke(message)
                    }

                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val transcript = matches?.firstOrNull()?.trim().orEmpty()
                        _state.value = _state.value.copy(
                            isListening = false,
                            partialTranscript = "",
                            rmsLevel = 0f,
                        )
                        if (transcript.isNotEmpty()) {
                            onFinalTranscript?.invoke(transcript)
                        } else {
                            onVoiceError?.invoke("Didn't catch any speech. Please try again.")
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val partial = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            .orEmpty()
                        if (partial.isNotBlank()) {
                            _state.value = _state.value.copy(partialTranscript = partial)
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) = Unit
                }
            )

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                )
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }

            _state.value = _state.value.copy(isListening = true, partialTranscript = "")
            recognizer.startListening(intent)
        }
    }

    fun stopListening() {
        mainHandler.post {
            speechRecognizer?.stopListening()
            _state.value = _state.value.copy(isListening = false, rmsLevel = 0f)
        }
    }

    fun cancelListening() {
        mainHandler.post {
            speechRecognizer?.cancel()
            _state.value = _state.value.copy(
                isListening = false,
                partialTranscript = "",
                rmsLevel = 0f,
            )
        }
    }

    fun speak(
        messageId: String,
        rawText: String,
        rate: Float = 1.0f,
        pitch: Float = 1.0f,
    ) {
        if (_state.value.speakingMessageId == messageId) {
            stopSpeaking()
            return
        }

        val engine = tts
        if (engine == null || !_state.value.isTtsReady) {
            return
        }

        val cleanSpeech = VoiceCommandParser.stripMarkdownForSpeech(rawText)
        if (cleanSpeech.isBlank()) return

        engine.setSpeechRate(rate.coerceIn(0.75f, 1.5f))
        engine.setPitch(pitch.coerceIn(0.8f, 1.25f))
        engine.speak(cleanSpeech, TextToSpeech.QUEUE_FLUSH, null, messageId)
        _state.value = _state.value.copy(speakingMessageId = messageId)
    }

    fun stopSpeaking() {
        tts?.stop()
        _state.value = _state.value.copy(speakingMessageId = null)
    }

    fun release() {
        mainHandler.post {
            speechRecognizer?.destroy()
            speechRecognizer = null
        }
        tts?.stop()
        tts?.shutdown()
        tts = null
    }
}
