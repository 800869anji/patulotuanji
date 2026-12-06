package com.jarvis.assistant.data.remote

import com.jarvis.assistant.model.ChatMessage
import com.jarvis.assistant.model.ChatStreamEvent
import com.jarvis.assistant.model.ResponseDepth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

@Serializable
private data class ApiMessageDto(
    val role: String,
    val content: String,
)

@Serializable
private data class ChatRequestDto(
    val messages: List<ApiMessageDto>,
    val webSearch: Boolean,
    val depth: String,
)

@Serializable
private data class ErrorBodyDto(
    val error: String? = null,
)

@Serializable
data class HealthStatus(
    val ok: Boolean = false,
    val service: String = "jarvis",
    val capabilities: List<String> = emptyList(),
)

/**
 * Communicates with the secure JARVIS server-side backend (`/api/chat` and `/api/health`).
 * No Gemini API key is ever bundled in or transmitted from the Android application.
 */
class JarvisApiClient {
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun streamChat(
        baseUrl: String,
        messages: List<ChatMessage>,
        webSearch: Boolean,
        depth: ResponseDepth,
    ): Flow<ChatStreamEvent> = callbackFlow {
        val cleanBase = baseUrl.trim().trimEnd('/')
        val payload = ChatRequestDto(
            messages = messages
                .filter { it.content.isNotBlank() }
                .takeLast(40)
                .map { ApiMessageDto(role = it.role.apiValue, content = it.content) },
            webSearch = webSearch,
            depth = depth.apiValue,
        )

        val request = Request.Builder()
            .url("$cleanBase/api/chat")
            .header("Accept", "text/event-stream")
            .post(json.encodeToString(payload).toRequestBody(jsonMediaType))
            .build()

        val call = client.newCall(request)

        try {
            call.execute().use { response ->
                if (!response.isSuccessful) {
                    val rawError = response.body?.string().orEmpty()
                    val parsedMsg = runCatching {
                        json.decodeFromString<ErrorBodyDto>(rawError).error
                    }.getOrNull()
                    trySend(
                        ChatStreamEvent.Error(
                            parsedMsg?.takeIf { it.isNotBlank() }
                                ?: "Server returned HTTP ${response.code}. Please try again."
                        )
                    )
                    close()
                    return@callbackFlow
                }

                val source = response.body?.source()
                if (source == null) {
                    trySend(ChatStreamEvent.Error("Empty response stream from server."))
                    close()
                    return@callbackFlow
                }

                var sawDone = false
                while (!source.exhausted()) {
                    val line = source.readUtf8Line() ?: break
                    val event = SseEventParser.parseDataLine(line) ?: continue
                    trySend(event)
                    if (event is ChatStreamEvent.Done || event is ChatStreamEvent.Error) {
                        sawDone = true
                        break
                    }
                }

                if (!sawDone) {
                    trySend(ChatStreamEvent.Done)
                }
            }
        } catch (e: IOException) {
            if (!call.isCanceled()) {
                trySend(
                    ChatStreamEvent.Error(
                        "Unable to reach JARVIS server. Check your internet connection or server URL in Settings."
                    )
                )
            }
        } catch (e: Exception) {
            if (!call.isCanceled()) {
                trySend(
                    ChatStreamEvent.Error(
                        e.localizedMessage ?: "An unexpected error occurred while contacting JARVIS."
                    )
                )
            }
        }

        close()
        awaitClose {
            call.cancel()
        }
    }.flowOn(Dispatchers.IO)

    suspend fun checkHealth(baseUrl: String): Result<HealthStatus> = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        val request = Request.Builder()
            .url("$cleanBase/api/health")
            .get()
            .build()

        runCatching {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    error("Server responded with HTTP ${response.code}.")
                }
                val body = response.body?.string().orEmpty()
                val health = json.decodeFromString<HealthStatus>(body)
                if (!health.ok) {
                    error("Backend reported an unhealthy status.")
                }
                health
            }
        }
    }
}
