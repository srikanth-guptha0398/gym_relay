package app.gymrelay.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import qrcode.raw.ErrorCorrectionLevel
import qrcode.raw.QRCodeProcessor

/**
 * A QR code on a white card with a quiet border, drawn dark-on-light as scanners expect (whatever the app's theme). Medium error
 * correction keeps the code small and quick to read from across a desk.
 */
@Composable
fun QrCode(
    text: String,
    modifier: Modifier = Modifier,
) {
    val grid = remember(text) { QRCodeProcessor(text, ErrorCorrectionLevel.MEDIUM).encode().map { row -> row.map { it.dark } } }
    val modules = grid.size
    Canvas(
        modifier =
            modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .clip(RoundedCornerShape(20.dp))
                .background(Color.White)
                .padding(18.dp)
                .semantics { contentDescription = "Your entry code. Show it to the front desk. It changes every 30 seconds." },
    ) {
        if (modules == 0) return@Canvas
        val cell = size.width / modules
        grid.forEachIndexed { y, row ->
            row.forEachIndexed { x, dark ->
                // A hair larger than a cell, so rounding never leaves white seams between neighbouring dark modules.
                if (dark) drawRect(Color.Black, topLeft = Offset(x * cell, y * cell), size = Size(cell + 0.6f, cell + 0.6f))
            }
        }
    }
}
