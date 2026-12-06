package com.jarvis.assistant.voice

import com.jarvis.assistant.model.ResponseDepth

sealed interface VoiceCommand {
    data object NewChat : VoiceCommand
    data class SetWebSearch(val enabled: Boolean) : VoiceCommand
    data class SetAutoSpeak(val enabled: Boolean) : VoiceCommand
    data object StopSpeaking : VoiceCommand
    data class SetDepth(val depth: ResponseDepth) : VoiceCommand
    data object OpenHistory : VoiceCommand
    data object OpenSettings : VoiceCommand
    data class SendPrompt(val text: String) : VoiceCommand
}

object VoiceCommandParser {
    private val wakePrefixRegex = Regex("^(hey\\s+jarvis|jarvis)[,\\s]*", RegexOption.IGNORE_CASE)
    private val trailingPunctuationRegex = Regex("[.!?]+$")

    private val newChatRegex = Regex(
        "^(new chat|start a? ?new chat|clear chat|clear conversation|reset chat|start over)$"
    )
    private val enableSearchRegex = Regex(
        "^(enable|turn on|activate|use)\\s+(web\\s+)?search(\\s+mode)?$"
    )
    private val disableSearchRegex = Regex(
        "^(disable|turn off|stop)\\s+(web\\s+)?search(\\s+mode)?$"
    )
    private val enableSpeakRegex = Regex(
        "^(enable|turn on)\\s+(auto\\s*speak|voice\\s*replies|voice\\s*output|spoken\\s*replies)|^read replies aloud$"
    )
    private val disableSpeakRegex = Regex(
        "^(disable|turn off)\\s+(auto\\s*speak|voice\\s*replies|voice\\s*output|spoken\\s*replies)|^(mute voice|mute jarvis)$"
    )
    private val stopSpeakRegex = Regex("^(stop speaking|stop talking|be quiet|quiet)$")
    private val detailedRegex = Regex("^(switch to\\s+)?(detailed|deep|in-depth)(\\s+mode)?$")
    private val quickRegex = Regex("^(switch to\\s+)?(quick|brief|concise|short)(\\s+mode)?$")
    private val balancedRegex = Regex("^(switch to\\s+)?(balanced|normal|default)(\\s+mode)?$")
    private val historyRegex = Regex("^(open|show)\\s+(chat\\s+)?history$")
    private val settingsRegex = Regex("^(open|show)\\s+settings$")

    val supportedExamples: List<Pair<String, String>> = listOf(
        "\"New chat\" or \"Clear chat\"" to "Starts a fresh conversation",
        "\"Enable web search\" / \"Disable web search\"" to "Toggles live web grounding",
        "\"Detailed mode\" / \"Quick mode\"" to "Adjusts response depth",
        "\"Enable voice replies\" / \"Mute voice\"" to "Toggles spoken JARVIS replies",
        "\"Open history\" / \"Open settings\"" to "Navigates directly to History or Settings",
        "Anything else you say" to "Sends your spoken question to JARVIS",
    )

    fun parse(rawTranscript: String): VoiceCommand {
        val trimmed = rawTranscript.trim()
        val normalized = trimmed
            .replace(wakePrefixRegex, "")
            .replace(trailingPunctuationRegex, "")
            .trim()
            .lowercase()

        if (normalized.isEmpty()) {
            return VoiceCommand.SendPrompt("")
        }

        return when {
            newChatRegex.matches(normalized) -> VoiceCommand.NewChat
            enableSearchRegex.matches(normalized) -> VoiceCommand.SetWebSearch(true)
            disableSearchRegex.matches(normalized) -> VoiceCommand.SetWebSearch(false)
            enableSpeakRegex.matches(normalized) -> VoiceCommand.SetAutoSpeak(true)
            disableSpeakRegex.matches(normalized) -> VoiceCommand.SetAutoSpeak(false)
            stopSpeakRegex.matches(normalized) -> VoiceCommand.StopSpeaking
            detailedRegex.matches(normalized) -> VoiceCommand.SetDepth(ResponseDepth.DETAILED)
            quickRegex.matches(normalized) -> VoiceCommand.SetDepth(ResponseDepth.QUICK)
            balancedRegex.matches(normalized) -> VoiceCommand.SetDepth(ResponseDepth.BALANCED)
            historyRegex.matches(normalized) -> VoiceCommand.OpenHistory
            settingsRegex.matches(normalized) -> VoiceCommand.OpenSettings
            else -> VoiceCommand.SendPrompt(trimmed)
        }
    }

    /**
     * Converts Markdown-formatted replies into clean natural prose for Android TextToSpeech.
     */
    fun stripMarkdownForSpeech(markdown: String, maxChars: Int = 1800): String {
        val cleaned = markdown
            .replace(Regex("```[\\s\\S]*?```"), " Code snippet omitted. ")
            .replace(Regex("`([^`]+)`"), "$1")
            .replace(Regex("!\\[[^\\]]*]\\([^)]*\\)"), "")
            .replace(Regex("\\[([^\\]]+)]\\([^)]*\\)"), "$1")
            .replace(Regex("^#{1,6}\\s+", RegexOption.MULTILINE), "")
            .replace(Regex("^\\s*[-*+]\\s+", RegexOption.MULTILINE), "")
            .replace(Regex("^\\s*\\d+[.)]\\s+", RegexOption.MULTILINE), "")
            .replace(Regex("^>\\s?", RegexOption.MULTILINE), "")
            .replace(Regex("\\*\\*([^*]+)\\*\\*"), "$1")
            .replace(Regex("\\*([^*]+)\\*"), "$1")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (cleaned.length <= maxChars) return cleaned
        val slice = cleaned.take(maxChars)
        val boundary = maxOf(
            slice.lastIndexOf(". "),
            slice.lastIndexOf("? "),
            slice.lastIndexOf("! "),
        )
        return if (boundary > maxChars / 2) {
            slice.substring(0, boundary + 1)
        } else {
            "${slice.trim()}..."
        }
    }
}
