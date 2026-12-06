package com.jarvis.assistant.data.remote

import com.jarvis.assistant.model.ChatStreamEvent
import com.jarvis.assistant.model.GroundingSource
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
private data class RawSsePayload(
    val type: String = "",
    val text: String? = null,
    val error: String? = null,
    val sources: List<GroundingSource>? = null,
)

/**
 * Pure parser for Server-Sent Events emitted by JARVIS's `/api/chat` backend.
 */
object SseEventParser {
    private val json = Json { ignoreUnknownKeys = true }

    fun parseDataLine(line: String): ChatStreamEvent? {
        val trimmed = line.trim()
        if (!trimmed.startsWith("data:")) return null
        val payloadText = trimmed.removePrefix("data:").trim()
        if (payloadText.isEmpty()) return null

        val payload = runCatching { json.decodeFromString<RawSsePayload>(payloadText) }.getOrNull()
            ?: return null

        return when (payload.type) {
            "chunk" -> payload.text?.takeIf { it.isNotEmpty() }?.let { ChatStreamEvent.Chunk(it) }
            "sources" -> {
                val safeSources = payload.sources
                    .orEmpty()
                    .filter { isSafeWebUrl(it.uri) }
                    .distinctBy { it.uri }
                if (safeSources.isNotEmpty()) ChatStreamEvent.Sources(safeSources) else null
            }
            "done" -> ChatStreamEvent.Done
            "error" -> ChatStreamEvent.Error(
                payload.error?.takeIf { it.isNotBlank() }
                    ?: "JARVIS could not complete that request. Please try again."
            )
            else -> null
        }
    }

    fun isSafeWebUrl(url: String): Boolean {
        val trimmed = url.trim().lowercase()
        return trimmed.startsWith("https://") || trimmed.startsWith("http://")
    }
}
