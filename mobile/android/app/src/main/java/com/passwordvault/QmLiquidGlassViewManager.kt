package com.passwordvault

import android.graphics.Outline
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.views.view.ReactViewGroup
import com.qmdeve.liquidglass.LiquidGlass
import com.qmdeve.liquidglass.widget.LiquidGlassView
import java.util.WeakHashMap

class QmLiquidGlassViewManager : ViewGroupManager<LiquidGlassView>() {
  companion object {
    const val NAME = "QmLiquidGlassView"
    private const val TAG = "QmGlass"
  }

  private class HostState(val contentHost: ReactViewGroup) {
    var explicitSourceTag: Int = -1
    var targetDepth: Int = 0
    var allowGlassTarget: Boolean = false
    var boundTarget: ViewGroup? = null
    var cornerRadiusPx: Float = PixelUtil.toPixelFromDIP(32f)
  }

  private val states = WeakHashMap<LiquidGlassView, HostState>()

  override fun getName(): String = NAME

  override fun createViewInstance(context: ThemedReactContext): LiquidGlassView {
    val view = object : LiquidGlassView(context) {
      override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        post { bindSourceIfNeeded(this, forceResize = true) }
      }
    }
    view.setDraggableEnabled(false)
    view.setElasticEnabled(false)
    view.setTouchEffectEnabled(false)
    view.clipToOutline = true
    view.outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(target: View, outline: Outline) {
        val radiusPx = (states[view]?.cornerRadiusPx ?: 0f)
          .coerceAtLeast(0f)
          .coerceAtMost(minOf(target.width, target.height) / 2f)
        outline.setRoundRect(0, 0, target.width, target.height, radiusPx)
      }
    }

    val host = ReactViewGroup(context)
    view.addView(
      host,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      ),
    )
    view.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
      val w = right - left
      val h = bottom - top
      val oldW = oldRight - oldLeft
      val oldH = oldBottom - oldTop
      if (w > 0 && h > 0 && (w != oldW || h != oldH || states[view]?.boundTarget == null)) {
        view.invalidateOutline()
        view.post { bindSourceIfNeeded(view, forceResize = true) }
      }
    }
    states[view] = HostState(host)
    return view
  }

  private fun findGlassChild(view: LiquidGlassView): LiquidGlass? {
    for (i in 0 until view.childCount) {
      val child = view.getChildAt(i)
      if (child is LiquidGlass) return child
    }
    return null
  }

  private fun isDescendantOrSelf(ancestor: View, node: View): Boolean {
    var cur: View? = node
    while (cur != null) {
      if (cur === ancestor) return true
      cur = cur.parent as? View
    }
    return false
  }

  private fun resolveTarget(view: LiquidGlassView, state: HostState): ViewGroup? {
    if (state.explicitSourceTag > 0) {
      val target = view.rootView?.findViewById<View>(state.explicitSourceTag) as? ViewGroup
      if (target != null && !isDescendantOrSelf(target, view)) return target
    }
    var anchor: View = view
    for (step in 0 until state.targetDepth) {
      anchor = anchor.parent as? View ?: return null
    }
    val parent = anchor.parent as? ViewGroup ?: return null
    val idx = parent.indexOfChild(anchor)
    if (idx > 0) {
      for (i in (idx - 1) downTo 0) {
        val sibling = parent.getChildAt(i)
        if (sibling is ViewGroup && (state.allowGlassTarget || sibling !is LiquidGlassView) && !isDescendantOrSelf(sibling, view)) {
          return sibling
        }
      }
    }
    return null
  }

  private fun bindSourceIfNeeded(view: LiquidGlassView, forceResize: Boolean = false) {
    val state = states[view] ?: return
    val target = resolveTarget(view, state) ?: return
    val needsBind = state.boundTarget !== target
    if (needsBind) {
      view.bind(target)
      state.boundTarget = target
      Log.d(TAG, "bound LiquidGlassView(${view.width}x${view.height}) to ${target.javaClass.simpleName}(${target.width}x${target.height})")
    }
    if ((needsBind || forceResize) && view.width > 0 && view.height > 0) {
      val glass = findGlassChild(view)
      if (glass != null) {
        if (glass.width != view.width || glass.height != view.height || needsBind) {
          glass.layout(0, 0, 0, 0)
          glass.layout(0, 0, view.width, view.height)
        }
        glass.updateParameters()
        glass.invalidate()
      }
      view.invalidate()
    }
  }

  private fun hostOf(parent: LiquidGlassView): ViewGroup =
    states[parent]?.contentHost ?: parent

  override fun addView(parent: LiquidGlassView, child: View, index: Int) {
    hostOf(parent).addView(child, index)
  }

  override fun getChildCount(parent: LiquidGlassView): Int = hostOf(parent).childCount

  override fun getChildAt(parent: LiquidGlassView, index: Int): View? =
    hostOf(parent).getChildAt(index)

  override fun removeViewAt(parent: LiquidGlassView, index: Int) {
    hostOf(parent).removeViewAt(index)
  }

  override fun removeAllViews(parent: LiquidGlassView) {
    hostOf(parent).removeAllViews()
  }

  override fun onAfterUpdateTransaction(view: LiquidGlassView) {
    super.onAfterUpdateTransaction(view)
    findGlassChild(view)?.let {
      it.updateParameters()
      it.invalidate()
    }
    view.invalidate()
  }

  @ReactProp(name = "cornerRadius", defaultFloat = 32f)
  fun setCornerRadius(view: LiquidGlassView, value: Float) {
    val radiusPx = PixelUtil.toPixelFromDIP(value.coerceAtLeast(0f))
    states[view]?.cornerRadiusPx = radiusPx
    view.setCornerRadius(radiusPx)
    view.invalidateOutline()
  }

  @ReactProp(name = "refractionHeight", defaultFloat = 20f)
  fun setRefractionHeight(view: LiquidGlassView, value: Float) {
    view.setRefractionHeight(PixelUtil.toPixelFromDIP(value.coerceAtLeast(0f)))
  }

  @ReactProp(name = "refractionOffset", defaultFloat = -50f)
  fun setRefractionOffset(view: LiquidGlassView, value: Float) {
    view.setRefractionOffset(PixelUtil.toPixelFromDIP(value))
  }

  @ReactProp(name = "blurRadius", defaultFloat = 0.03f)
  fun setBlurRadius(view: LiquidGlassView, value: Float) {
    view.setBlurRadius(value.coerceAtLeast(0f))
  }

  @ReactProp(name = "dispersion", defaultFloat = 0.5f)
  fun setDispersion(view: LiquidGlassView, value: Float) {
    view.setDispersion(value.coerceIn(0f, 1f))
  }

  @ReactProp(name = "tintAlpha", defaultFloat = 0.08f)
  fun setTintAlpha(view: LiquidGlassView, value: Float) {
    view.setTintAlpha(value.coerceIn(0f, 1f))
  }

  @ReactProp(name = "tintColorRed", defaultFloat = 1f)
  fun setTintColorRed(view: LiquidGlassView, value: Float) {
    view.setTintColorRed(value.coerceIn(0f, 1f))
  }

  @ReactProp(name = "tintColorGreen", defaultFloat = 1f)
  fun setTintColorGreen(view: LiquidGlassView, value: Float) {
    view.setTintColorGreen(value.coerceIn(0f, 1f))
  }

  @ReactProp(name = "tintColorBlue", defaultFloat = 1f)
  fun setTintColorBlue(view: LiquidGlassView, value: Float) {
    view.setTintColorBlue(value.coerceIn(0f, 1f))
  }

  @ReactProp(name = "sourceViewTag", defaultInt = -1)
  fun setSourceViewTag(view: LiquidGlassView, tag: Int) {
    states[view]?.let {
      it.explicitSourceTag = tag
      it.boundTarget = null
    }
    if (view.isAttachedToWindow) {
      bindSourceIfNeeded(view, forceResize = true)
    }
  }

  @ReactProp(name = "targetDepth", defaultInt = 0)
  fun setTargetDepth(view: LiquidGlassView, depth: Int) {
    states[view]?.let {
      it.targetDepth = depth.coerceAtLeast(0)
      it.boundTarget = null
    }
    if (view.isAttachedToWindow) {
      bindSourceIfNeeded(view, forceResize = true)
    }
  }

  @ReactProp(name = "allowGlassTarget", defaultBoolean = false)
  fun setAllowGlassTarget(view: LiquidGlassView, allow: Boolean) {
    states[view]?.let {
      it.allowGlassTarget = allow
      it.boundTarget = null
    }
    if (view.isAttachedToWindow) {
      bindSourceIfNeeded(view, forceResize = true)
    }
  }
}
