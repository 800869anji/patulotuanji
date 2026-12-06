package com.jarvis.assistant.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.jarvis.assistant.ui.theme.JarvisPalette

/**
 * Geometric precision-ring JARVIS emblem rendered natively on Compose Canvas.
 */
@Composable
fun JarvisEmblem(
    size: Dp = 32.dp,
    active: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val transition = rememberInfiniteTransition(label = "jarvis_emblem")
    val rotation by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 12000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "orbital_rotation",
    )
    val coreScale by transition.animateFloat(
        initialValue = 0.92f,
        targetValue = 1.08f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1800, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "core_pulse",
    )

    val angle = if (active) rotation else 0f
    val pulse = if (active) coreScale else 1f

    Canvas(modifier = modifier.size(size)) {
        val diameter = this.size.minDimension
        val center = Offset(this.size.width / 2f, this.size.height / 2f)
        val strokeThin = diameter * 0.032f
        val strokeArc = diameter * 0.048f

        // Subtle outer structural ring
        drawCircle(
            color = JarvisPalette.SkyAccent.copy(alpha = 0.22f),
            radius = diameter * 0.44f,
            center = center,
            style = Stroke(width = strokeThin),
        )

        // Segmented orbital arcs
        rotate(degrees = angle, pivot = center) {
            val arcRadius = diameter * 0.385f
            val topLeft = Offset(center.x - arcRadius, center.y - arcRadius)
            val arcSize = Size(arcRadius * 2f, arcRadius * 2f)

            drawArc(
                color = JarvisPalette.SkyAccent,
                startAngle = -85f,
                sweepAngle = 72f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeArc, cap = StrokeCap.Round),
            )
            drawArc(
                color = JarvisPalette.BluePrimary,
                startAngle = 15f,
                sweepAngle = 82f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeArc, cap = StrokeCap.Round),
            )
            drawArc(
                color = JarvisPalette.SkyAccent.copy(alpha = 0.65f),
                startAngle = 135f,
                sweepAngle = 75f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeArc * 0.9f, cap = StrokeCap.Round),
            )
        }

        // Inner calibration ring
        drawCircle(
            color = Color(0xFF60A5FA).copy(alpha = 0.4f),
            radius = diameter * 0.255f,
            center = center,
            style = Stroke(width = strokeThin),
        )

        // Luminous core
        drawCircle(
            color = JarvisPalette.BluePrimary.copy(alpha = 0.30f),
            radius = diameter * 0.145f * pulse,
            center = center,
        )
        drawCircle(
            color = JarvisPalette.SkyAccent,
            radius = diameter * 0.085f * pulse,
            center = center,
        )
        drawCircle(
            color = Color(0xFFF0F9FF),
            radius = diameter * 0.036f,
            center = center,
        )
    }
}
