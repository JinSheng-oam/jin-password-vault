package com.passwordvault

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import com.journeyapps.barcodescanner.ViewfinderView

class VaultQrViewfinder(context: Context, attrs: AttributeSet) : ViewfinderView(context, attrs) {
  override fun onDraw(canvas: Canvas) {
    refreshSizes()
    val frame = framingRect ?: return
    paint.style = Paint.Style.FILL
    paint.color = 0x99000000.toInt()
    canvas.drawRect(0f, 0f, width.toFloat(), frame.top.toFloat(), paint)
    canvas.drawRect(0f, frame.top.toFloat(), frame.left.toFloat(), frame.bottom.toFloat(), paint)
    canvas.drawRect(frame.right.toFloat(), frame.top.toFloat(), width.toFloat(), frame.bottom.toFloat(), paint)
    canvas.drawRect(0f, frame.bottom.toFloat(), width.toFloat(), height.toFloat(), paint)
    paint.color = Color.WHITE
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 3 * resources.displayMetrics.density
    paint.strokeCap = Paint.Cap.ROUND
    val l = frame.left.toFloat(); val t = frame.top.toFloat()
    val r = frame.right.toFloat(); val b = frame.bottom.toFloat()
    val corner = 24 * resources.displayMetrics.density
    canvas.drawLine(l, t, l + corner, t, paint); canvas.drawLine(l, t, l, t + corner, paint)
    canvas.drawLine(r, t, r - corner, t, paint); canvas.drawLine(r, t, r, t + corner, paint)
    canvas.drawLine(l, b, l + corner, b, paint); canvas.drawLine(l, b, l, b - corner, paint)
    canvas.drawLine(r, b, r - corner, b, paint); canvas.drawLine(r, b, r, b - corner, paint)
    paint.style = Paint.Style.FILL
  }
}
