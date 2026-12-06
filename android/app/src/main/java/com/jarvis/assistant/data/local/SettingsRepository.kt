package com.jarvis.assistant.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.jarvis.assistant.BuildConfig
import com.jarvis.assistant.model.JarvisSettings
import com.jarvis.assistant.model.ResponseDepth
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.jarvisDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "jarvis_settings"
)

class SettingsRepository(private val context: Context) {

    private object Keys {
        val BACKEND_URL = stringPreferencesKey("backend_url")
        val RESPONSE_DEPTH = stringPreferencesKey("response_depth")
        val WEB_SEARCH_ENABLED = booleanPreferencesKey("web_search_enabled")
        val AUTO_SPEAK_REPLIES = booleanPreferencesKey("auto_speak_replies")
        val SPEECH_RATE = floatPreferencesKey("speech_rate")
        val SPEECH_PITCH = floatPreferencesKey("speech_pitch")
    }

    val settingsFlow: Flow<JarvisSettings> = context.jarvisDataStore.data.map { prefs ->
        JarvisSettings(
            backendUrl = prefs[Keys.BACKEND_URL]
                ?.takeIf { it.isNotBlank() }
                ?: BuildConfig.DEFAULT_BACKEND_URL,
            responseDepth = ResponseDepth.fromApiValue(prefs[Keys.RESPONSE_DEPTH]),
            webSearchEnabled = prefs[Keys.WEB_SEARCH_ENABLED] ?: false,
            autoSpeakReplies = prefs[Keys.AUTO_SPEAK_REPLIES] ?: false,
            speechRate = (prefs[Keys.SPEECH_RATE] ?: 1.0f).coerceIn(0.75f, 1.5f),
            speechPitch = (prefs[Keys.SPEECH_PITCH] ?: 1.0f).coerceIn(0.8f, 1.25f),
        )
    }

    suspend fun updateBackendUrl(rawUrl: String): Result<String> {
        val normalized = rawUrl.trim().trimEnd('/')
        if (normalized.isBlank()) {
            return Result.failure(IllegalArgumentException("Server URL cannot be empty."))
        }
        val lower = normalized.lowercase()
        val isHttps = lower.startsWith("https://")
        val isLocalDebug = BuildConfig.DEBUG && (
            lower.startsWith("http://10.0.2.2") ||
                lower.startsWith("http://localhost") ||
                lower.startsWith("http://127.0.0.1")
            )
        if (!isHttps && !isLocalDebug) {
            return Result.failure(
                IllegalArgumentException("Please enter a secure HTTPS server URL.")
            )
        }

        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.BACKEND_URL] = normalized
        }
        return Result.success(normalized)
    }

    suspend fun resetBackendUrl() {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.BACKEND_URL] = BuildConfig.DEFAULT_BACKEND_URL
        }
    }

    suspend fun setResponseDepth(depth: ResponseDepth) {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.RESPONSE_DEPTH] = depth.apiValue
        }
    }

    suspend fun setWebSearchEnabled(enabled: Boolean) {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.WEB_SEARCH_ENABLED] = enabled
        }
    }

    suspend fun setAutoSpeakReplies(enabled: Boolean) {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.AUTO_SPEAK_REPLIES] = enabled
        }
    }

    suspend fun setSpeechRate(rate: Float) {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.SPEECH_RATE] = rate.coerceIn(0.75f, 1.5f)
        }
    }

    suspend fun setSpeechPitch(pitch: Float) {
        context.jarvisDataStore.edit { prefs ->
            prefs[Keys.SPEECH_PITCH] = pitch.coerceIn(0.8f, 1.25f)
        }
    }
}
