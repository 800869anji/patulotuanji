package com.jarvis.assistant.model

import kotlinx.serialization.Serializable

enum class MessageRole(val apiValue: String) {
    USER("user"),
    ASSISTANT("assistant");

    companion object {
        fun fromApiValue(value: String): MessageRole =
            if (value.equals("assistant", ignoreCase = true)) ASSISTANT else USER
    }
}

enum class ResponseDepth(val apiValue: String, val label: String) {
    QUICK("quick", "Quick"),
    BALANCED("balanced", "Balanced"),
    DETAILED("detailed", "Detailed");

    companion object {
        fun fromApiValue(value: String?): ResponseDepth =
            entries.firstOrNull { it.apiValue.equals(value, ignoreCase = true) } ?: BALANCED
    }
}

@Serializable
data class GroundingSource(
    val title: String,
    val uri: String,
)

data class ChatMessage(
    val id: String,
    val conversationId: String,
    val role: MessageRole,
    val content: String,
    val createdAt: Long,
    val viaVoice: Boolean = false,
    val sources: List<GroundingSource> = emptyList(),
)

data class ConversationSummary(
    val id: String,
    val title: String,
    val updatedAt: Long,
    val messageCount: Int,
)

data class JarvisSettings(
    val backendUrl: String,
    val responseDepth: ResponseDepth = ResponseDepth.BALANCED,
    val webSearchEnabled: Boolean = false,
    val autoSpeakReplies: Boolean = false,
    val speechRate: Float = 1.0f,
    val speechPitch: Float = 1.0f,
)

data class StarterPrompt(
    val id: String,
    val category: String,
    val title: String,
    val prompt: String,
)

sealed interface ChatStreamEvent {
    data class Chunk(val text: String) : ChatStreamEvent
    data class Sources(val sources: List<GroundingSource>) : ChatStreamEvent
    data object Done : ChatStreamEvent
    data class Error(val message: String) : ChatStreamEvent
}

object DefaultStarterPrompts {
    val items: List<StarterPrompt> = listOf(
        StarterPrompt(
            id = "learning",
            category = "Learning",
            title = "Explain HTTPS simply",
            prompt = "Explain how HTTPS encryption keeps my browsing private in simple, everyday terms.",
        ),
        StarterPrompt(
            id = "coding",
            category = "Coding",
            title = "Kotlin coroutine helper",
            prompt = "Write a clean Kotlin coroutine debounce helper for an Android search bar.",
        ),
        StarterPrompt(
            id = "planning",
            category = "Planning",
            title = "5-day SQL study plan",
            prompt = "Create a practical 5-day study plan to learn SQL fundamentals with 45 minutes per day.",
        ),
        StarterPrompt(
            id = "everyday",
            category = "Everyday",
            title = "Quick weeknight dinners",
            prompt = "Suggest 3 healthy, flavorful weeknight dinners I can cook in under 20 minutes with common ingredients.",
        ),
    )
}
