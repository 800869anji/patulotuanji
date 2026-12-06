package com.jarvis.assistant.data.local

import android.content.Context
import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverter
import androidx.room.TypeConverters
import com.jarvis.assistant.model.ChatMessage
import com.jarvis.assistant.model.ConversationSummary
import com.jarvis.assistant.model.GroundingSource
import com.jarvis.assistant.model.MessageRole
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Entity(tableName = "conversations")
data class ConversationEntity(
    @PrimaryKey val id: String,
    val title: String,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)

@Entity(
    tableName = "messages",
    foreignKeys = [
        ForeignKey(
            entity = ConversationEntity::class,
            parentColumns = ["id"],
            childColumns = ["conversation_id"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [Index(value = ["conversation_id", "created_at"])],
)
data class MessageEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "conversation_id") val conversationId: String,
    val role: String,
    val content: String,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "via_voice") val viaVoice: Boolean = false,
    @ColumnInfo(name = "sources_json") val sourcesJson: String = "[]",
)

data class ConversationWithCount(
    val id: String,
    val title: String,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "message_count") val messageCount: Int,
)

class GroundingSourceConverter {
    private val json = Json { ignoreUnknownKeys = true }

    @TypeConverter
    fun encodeSources(sources: List<GroundingSource>): String = json.encodeToString(sources)

    @TypeConverter
    fun decodeSources(raw: String): List<GroundingSource> {
        if (raw.isBlank() || raw == "[]") return emptyList()
        return runCatching { json.decodeFromString<List<GroundingSource>>(raw) }
            .getOrDefault(emptyList())
    }
}

@Dao
interface JarvisDao {
    @Query(
        """
        SELECT c.id, c.title, c.updated_at, COUNT(m.id) AS message_count
        FROM conversations c
        LEFT JOIN messages m ON c.id = m.conversation_id
        GROUP BY c.id
        ORDER BY c.updated_at DESC
        """
    )
    fun observeConversationSummaries(): Flow<List<ConversationWithCount>>

    @Query("SELECT * FROM messages WHERE conversation_id = :conversationId ORDER BY created_at ASC")
    fun observeMessages(conversationId: String): Flow<List<MessageEntity>>

    @Query("SELECT * FROM messages WHERE conversation_id = :conversationId ORDER BY created_at ASC")
    suspend fun getMessagesOnce(conversationId: String): List<MessageEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertConversation(conversation: ConversationEntity)

    @Query("UPDATE conversations SET updated_at = :updatedAt WHERE id = :conversationId")
    suspend fun touchConversation(conversationId: String, updatedAt: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMessage(message: MessageEntity)

    @Query("DELETE FROM messages WHERE id = :messageId")
    suspend fun deleteMessage(messageId: String)

    @Query("DELETE FROM conversations WHERE id = :conversationId")
    suspend fun deleteConversation(conversationId: String)

    @Query("DELETE FROM conversations")
    suspend fun clearAllConversations()
}

@Database(
    entities = [ConversationEntity::class, MessageEntity::class],
    version = 1,
    exportSchema = false,
)
@TypeConverters(GroundingSourceConverter::class)
abstract class JarvisDatabase : RoomDatabase() {
    abstract fun jarvisDao(): JarvisDao

    companion object {
        fun create(context: Context): JarvisDatabase =
            Room.databaseBuilder(
                context.applicationContext,
                JarvisDatabase::class.java,
                "jarvis_conversations.db",
            )
                .fallbackToDestructiveMigration()
                .build()
    }
}

class ConversationRepository(private val dao: JarvisDao) {
    private val converter = GroundingSourceConverter()

    fun observeHistory(): Flow<List<ConversationSummary>> =
        dao.observeConversationSummaries().map { rows ->
            rows.map {
                ConversationSummary(
                    id = it.id,
                    title = it.title,
                    updatedAt = it.updatedAt,
                    messageCount = it.messageCount,
                )
            }
        }

    fun observeMessages(conversationId: String): Flow<List<ChatMessage>> =
        dao.observeMessages(conversationId).map { entities ->
            entities.map { it.toDomain(converter) }
        }

    suspend fun getMessagesSnapshot(conversationId: String): List<ChatMessage> =
        dao.getMessagesOnce(conversationId).map { it.toDomain(converter) }

    suspend fun createConversation(id: String, firstUserMessage: String, timestamp: Long) {
        val title = firstUserMessage
            .trim()
            .replace(Regex("\\s+"), " ")
            .take(56)
            .ifBlank { "New Conversation" }
        dao.upsertConversation(
            ConversationEntity(
                id = id,
                title = title,
                createdAt = timestamp,
                updatedAt = timestamp,
            )
        )
    }

    suspend fun saveMessage(message: ChatMessage) {
        dao.upsertMessage(
            MessageEntity(
                id = message.id,
                conversationId = message.conversationId,
                role = message.role.apiValue,
                content = message.content,
                createdAt = message.createdAt,
                viaVoice = message.viaVoice,
                sourcesJson = converter.encodeSources(message.sources),
            )
        )
        dao.touchConversation(message.conversationId, message.createdAt)
    }

    suspend fun deleteMessage(messageId: String) {
        dao.deleteMessage(messageId)
    }

    suspend fun deleteConversation(conversationId: String) {
        dao.deleteConversation(conversationId)
    }

    suspend fun clearAllHistory() {
        dao.clearAllConversations()
    }
}

private fun MessageEntity.toDomain(converter: GroundingSourceConverter): ChatMessage =
    ChatMessage(
        id = id,
        conversationId = conversationId,
        role = MessageRole.fromApiValue(role),
        content = content,
        createdAt = createdAt,
        viaVoice = viaVoice,
        sources = converter.decodeSources(sourcesJson),
    )
