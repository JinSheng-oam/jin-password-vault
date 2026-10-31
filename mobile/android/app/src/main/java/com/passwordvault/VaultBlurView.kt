package com.passwordvault

import android.content.Context
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.widget.FrameLayout
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp

class VaultBlurView(context: Context) : FrameLayout(context) {
    private var blurRadius = 25f

    init {
        // 允许子视图绘制并裁剪
        clipChildren = false
        clipToPadding = false
    }

    fun setBlurRadius(radius: Float) {
        blurRadius = radius
        applyEffect()
    }

    private fun applyEffect() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (blurRadius > 0.1f) {
                try {
                    val density = context.resources.displayMetrics.density
                    val px = blurRadius * density
                    val effect = RenderEffect.createBlurEffect(px, px, Shader.TileMode.CLAMP)
                    setRenderEffect(effect)
                } catch (_: Throwable) {
                    setRenderEffect(null)
                }
            } else {
                setRenderEffect(null)
            }
        }
    }
}

class VaultBlurViewManager : ViewGroupManager<VaultBlurView>() {
    override fun getName() = "VaultBlurView"

    override fun createViewInstance(reactContext: ThemedReactContext): VaultBlurView {
        return VaultBlurView(reactContext)
    }

    @ReactProp(name = "blurRadius", defaultFloat = 25f)
    fun setBlurRadius(view: VaultBlurView, radius: Float) {
        view.setBlurRadius(radius)
    }
}
