package com.jarvis.assistant.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object JarvisPalette {
    val Obsidian = Color(0xFF070B14)
    val SurfaceDark = Color(0xFF0D1424)
    val SurfaceElevated = Color(0xFF121C30)
    val UserBubble = Color(0xFF102342)
    val SkyAccent = Color(0xFF38BDF8)
    val BluePrimary = Color(0xFF2563EB)
    val BlueSoft = Color(0xFF1D4ED8)
    val TextPrimary = Color(0xFFF1F5F9)
    val TextSecondary = Color(0xFF94A3B8)
    val TextMuted = Color(0xFF64748B)
    val BorderSubtle = Color(0xFF1E293B)
    val BorderSky = Color(0x4D38BDF8)
    val ErrorSurface = Color(0xFF2A0F15)
    val ErrorBorder = Color(0xFF7F1D1D)
    val ErrorText = Color(0xFFFECACA)
    val SuccessText = Color(0xFF86EFAC)
}

private val JarvisDarkColorScheme = darkColorScheme(
    primary = JarvisPalette.BluePrimary,
    onPrimary = Color.White,
    primaryContainer = JarvisPalette.UserBubble,
    onPrimaryContainer = JarvisPalette.TextPrimary,
    secondary = JarvisPalette.SkyAccent,
    onSecondary = JarvisPalette.Obsidian,
    secondaryContainer = JarvisPalette.SurfaceElevated,
    onSecondaryContainer = JarvisPalette.TextPrimary,
    background = JarvisPalette.Obsidian,
    onBackground = JarvisPalette.TextPrimary,
    surface = JarvisPalette.SurfaceDark,
    onSurface = JarvisPalette.TextPrimary,
    surfaceVariant = JarvisPalette.SurfaceElevated,
    onSurfaceVariant = JarvisPalette.TextSecondary,
    outline = JarvisPalette.BorderSubtle,
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
    errorContainer = JarvisPalette.ErrorSurface,
    onErrorContainer = JarvisPalette.ErrorText,
)

private val JarvisTypography = Typography(
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 24.sp,
        lineHeight = 32.sp,
        letterSpacing = (-0.2).sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
        letterSpacing = 0.1.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 15.5.sp,
        lineHeight = 24.sp,
        letterSpacing = 0.15.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        letterSpacing = 0.15.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        letterSpacing = 0.2.sp,
    ),
)

@Composable
fun JarvisTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = JarvisDarkColorScheme,
        typography = JarvisTypography,
        content = content,
    )
}
