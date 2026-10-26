package com.passwordvault

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.autofill.Dataset
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.view.inputmethod.EditorInfo
import android.widget.*
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import org.bouncycastle.crypto.generators.OpenBSDBCrypt
import org.bouncycastle.crypto.generators.SCrypt
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

/** Presentation for the short-lived fill flow; holds no decryption key. */
internal class VaultFillView(
  private val activity: FragmentActivity,
  private val onUnlock: () -> Unit,
  private val onBiometric: () -> Unit,
  private val onSelect: (JSONObject) -> Unit
) {
  private lateinit var rootLayout: LinearLayout
  private lateinit var headerSubtitle: TextView
  private lateinit var statusBanner: TextView
  private lateinit var authCard: LinearLayout
  private lateinit var pickerContainer: LinearLayout
  private lateinit var passwordInput: EditText
  private val authButtons = ArrayList<View>()
  private val cBg = Color.parseColor("#F8FAFC")
  private val cSurface = Color.parseColor("#FFFFFF")
  private val cSoft = Color.parseColor("#F1F5F9")
  private val cLine = Color.parseColor("#E2E8F0")
  private val cInk = Color.parseColor("#14283F")
  private val cMuted = Color.parseColor("#64748B")
  private val cPrimary = Color.parseColor("#162D4C")
  private val cAccent = Color.parseColor("#08735B")
  private val cAccentSoft = Color.parseColor("#E6F4F1")
  private val cDanger = Color.parseColor("#B42318")
  private val cDangerSoft = Color.parseColor("#FFF1EF")
  private val cWarn = Color.parseColor("#B45309")
  private val cWarnSoft = Color.parseColor("#FEF3C7")
  private val cBlueSoft = Color.parseColor("#EEF5FF")

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), activity.resources.displayMetrics).toInt()

  private fun rounded(fill: Int, radiusDp: Int, strokeColor: Int = 0, strokeWidthDp: Int = 0): GradientDrawable =
    GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = dp(radiusDp).toFloat()
      setColor(fill)
      if (strokeWidthDp > 0) {
        setStroke(dp(strokeWidthDp).coerceAtLeast(1), strokeColor)
      }
    }


  fun build(appLabel: String, targetPackage: String, domain: String) {
    rootLayout = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(cBg)
      setPadding(dp(18), dp(20), dp(18), dp(20))
    }
    ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
      view.setPadding(
        bars.left + dp(18),
        bars.top + dp(14),
        bars.right + dp(18),
        bars.bottom + dp(16)
      )
      insets
    }
    activity.setContentView(rootLayout)

    // 1. Top Header Bar
    val headerRow = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(14)
      }
    }
    val brandBadge = ImageView(activity).apply {
      layoutParams = LinearLayout.LayoutParams(dp(42), dp(42)).apply {
        marginEnd = dp(12)
      }
      background = rounded(cPrimary, 12)
      setPadding(dp(6), dp(6), dp(6), dp(6))
      setImageResource(R.drawable.vault_icon)
    }
    val headerTitles = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }
    headerTitles.addView(TextView(activity).apply {
      text = "认证并选择账号"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
      setTextColor(cInk)
      setTypeface(typeface, Typeface.BOLD)
    })
    headerSubtitle = TextView(activity).apply {
      text = "步骤 1/2 · 验证身份后填入目标应用"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      setTextColor(cMuted)
      setPadding(0, dp(2), 0, 0)
    }
    headerTitles.addView(headerSubtitle)

    val closeBtn = TextView(activity).apply {
      text = "关闭"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      setTextColor(cPrimary)
      setTypeface(typeface, Typeface.BOLD)
      gravity = Gravity.CENTER
      background = rounded(cSoft, 10, cLine, 1)
      setPadding(dp(14), dp(8), dp(14), dp(8))
      setOnClickListener { activity.finish() }
    }
    headerRow.addView(brandBadge)
    headerRow.addView(headerTitles)
    headerRow.addView(closeBtn)
    rootLayout.addView(headerRow)

    // 2. Target Application Security Verification Card
    val targetCard = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      background = rounded(cSurface, 16, cLine, 1)
      setPadding(dp(16), dp(14), dp(16), dp(14))
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(12)
      }
    }
    val targetTopRow = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    val appIconView = ImageView(activity).apply {
      layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)).apply {
        marginEnd = dp(12)
      }
      background = rounded(cSoft, 10)
      setPadding(dp(4), dp(4), dp(4), dp(4))
      try {
        setImageDrawable(activity.packageManager.getApplicationIcon(targetPackage))
      } catch (_: Exception) {
        setImageResource(R.drawable.vault_icon)
      }
    }
    val targetInfoCol = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }
    val targetTitleRow = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    targetTitleRow.addView(TextView(activity).apply {
      text = appLabel
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      setTextColor(cInk)
      setTypeface(typeface, Typeface.BOLD)
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    })
    targetTitleRow.addView(TextView(activity).apply {
      text = "目标应用"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
      setTextColor(cAccent)
      setTypeface(typeface, Typeface.BOLD)
      background = rounded(cAccentSoft, 6)
      setPadding(dp(8), dp(3), dp(8), dp(3))
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        marginStart = dp(8)
      }
    })
    targetInfoCol.addView(targetTitleRow)
    targetInfoCol.addView(TextView(activity).apply {
      text = "包名：$targetPackage"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setTextColor(cMuted)
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.MIDDLE
      setPadding(0, dp(2), 0, 0)
    })
    targetTopRow.addView(appIconView)
    targetTopRow.addView(targetInfoCol)
    targetCard.addView(targetTopRow)

    if (domain.isNotEmpty()) {
      targetCard.addView(TextView(activity).apply {
        text = "页面报告域名：$domain（尚未验证归属，请仔细核对）"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setTextColor(cWarn)
        background = rounded(cWarnSoft, 8)
        setPadding(dp(10), dp(7), dp(10), dp(7))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          topMargin = dp(10)
        }
      })
    }
    targetCard.addView(TextView(activity).apply {
      text = "请确认目标应用可信后再选择账号。仅填入用户名和密码，不会自动登录。"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setTextColor(cMuted)
      setPadding(0, dp(8), 0, 0)
    })
    rootLayout.addView(targetCard)

    // 3. Status / Error Banner
    statusBanner = TextView(activity).apply {
      visibility = View.GONE
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      setPadding(dp(12), dp(10), dp(12), dp(10))
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(12)
      }
    }
    rootLayout.addView(statusBanner)

    // 4. Step 1: Authentication Card
    authCard = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      background = rounded(cSurface, 16, cLine, 1)
      setPadding(dp(16), dp(16), dp(16), dp(16))
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }
    authCard.addView(TextView(activity).apply {
      text = "验证密码库身份"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      setTextColor(cInk)
      setTypeface(typeface, Typeface.BOLD)
    })
    authCard.addView(TextView(activity).apply {
      text = "本次填充采用独立短时会话，不会在后台保持主应用解锁状态。"
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
      setTextColor(cMuted)
      setPadding(0, dp(4), 0, dp(12))
    })

    passwordInput = EditText(activity).apply {
      hint = "输入密码库主密码"
      setHintTextColor(cMuted)
      setTextColor(cInk)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
      imeOptions = EditorInfo.IME_ACTION_DONE
      importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
      isSaveEnabled = false
      background = rounded(cSoft, 12, cLine, 1)
      setPadding(dp(14), dp(13), dp(14), dp(13))
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(12)
      }
      setOnEditorActionListener { _, actionId, _ ->
        if (actionId == EditorInfo.IME_ACTION_DONE) {
          onUnlock()
          true
        } else {
          false
        }
      }
    }
    authCard.addView(passwordInput)

    val hasBio = activity.getSharedPreferences("vault-security", android.content.Context.MODE_PRIVATE).contains("bio-key")
    val unlockPassBtn = createStyledButton(
      label = "使用主密码解锁",
      bgColor = cPrimary,
      textColor = Color.WHITE,
      topMarginDp = 0
    ) { onUnlock() }
    authButtons.add(unlockPassBtn)
    authCard.addView(unlockPassBtn)

    val bioBtn = createStyledButton(
      label = if (hasBio) "使用生物识别验证（已启用）" else "使用生物识别验证",
      bgColor = if (hasBio) cAccentSoft else cSoft,
      textColor = if (hasBio) cAccent else cPrimary,
      strokeColor = if (hasBio) cAccent else cLine,
      topMarginDp = 10
    ) { onBiometric() }
    authButtons.add(bioBtn)
    authCard.addView(bioBtn)

    authCard.addView(
      createStyledButton(
        label = "取消填充",
        bgColor = cSoft,
        textColor = cMuted,
        strokeColor = cLine,
        topMarginDp = 10
      ) { activity.finish() }
    )
    rootLayout.addView(authCard)

    // 5. Step 2: Account Selection Container (populated after unlock)
    pickerContainer = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
    }
    rootLayout.addView(pickerContainer)


    if (hasBio) rootLayout.post { onBiometric() }
  }

  fun takePassword(): String {
    val entered = passwordInput.text.toString()
    passwordInput.text.clear()
    return entered
  }

  fun setStatus(message: String, kind: String = "info") {
    if (message.isEmpty()) {
      statusBanner.visibility = View.GONE
      return
    }
    statusBanner.visibility = View.VISIBLE
    statusBanner.text = message
    when (kind) {
      "error" -> {
        statusBanner.setTextColor(cDanger)
        statusBanner.background = rounded(cDangerSoft, 12, cDanger, 1)
      }
      "success" -> {
        statusBanner.setTextColor(cAccent)
        statusBanner.background = rounded(cAccentSoft, 12, cAccent, 1)
      }
      else -> {
        statusBanner.setTextColor(cPrimary)
        statusBanner.background = rounded(cBlueSoft, 12, cLine, 1)
      }
    }
  }

  private fun createStyledButton(
    label: String,
    bgColor: Int,
    textColor: Int,
    strokeColor: Int = 0,
    topMarginDp: Int = 8,
    action: () -> Unit
  ): TextView = TextView(activity).apply {
    text = label
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
    setTextColor(textColor)
    setTypeface(typeface, Typeface.BOLD)
    gravity = Gravity.CENTER
    minHeight = dp(48)
    background = rounded(bgColor, 12, strokeColor, if (strokeColor != 0) 1 else 0)
    setPadding(dp(16), dp(12), dp(16), dp(12))
    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
      if (topMarginDp > 0) topMargin = dp(topMarginDp)
    }
    setOnClickListener { action() }
  }


  fun showAccounts(rawAccounts: List<VaultFillAccount>, appLabel: String, targetPackage: String, reportedDomain: String) {
      headerSubtitle.text = "步骤 2/2 · 选择要填入目标应用的账号"
      authCard.visibility = View.GONE
      pickerContainer.removeAllViews()
      pickerContainer.visibility = View.VISIBLE

      val all = rawAccounts.sortedWith(
        compareByDescending<VaultFillAccount> { it.matched }
          .thenBy { it.title.lowercase() }
          .thenBy { it.username.lowercase() }
      )
      val matchedCount = all.count { it.matched }

      if (all.isEmpty()) {
        setStatus("没有可填充账号；若存在同步冲突请先在主应用处理", "error")
        pickerContainer.addView(
          createStyledButton(
            label = "返回并关闭",
            bgColor = cSoft,
            textColor = cPrimary,
            strokeColor = cLine,
            topMarginDp = 8
          ) { activity.finish() }
        )
        return
      }

      setStatus(
        if (matchedCount > 0) "已为您优先匹配 $matchedCount 个推荐账号，点击即可确认填入"
        else "已解锁 ${all.size} 个可填充账号，点击账号确认后填入",
        "success"
      )

      val filtered = all.toMutableList()

      val searchInput = EditText(activity).apply {
        hint = "搜索账号名称、用户名或网址…"
        setHintTextColor(cMuted)
        setTextColor(cInk)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        isSaveEnabled = false
        inputType = InputType.TYPE_CLASS_TEXT
        background = rounded(cSurface, 12, cLine, 1)
        setPadding(dp(14), dp(11), dp(14), dp(11))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          bottomMargin = dp(8)
        }
      }
      pickerContainer.addView(searchInput)

      val countCaption = TextView(activity).apply {
        text = "共 ${filtered.size} 个账号"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setTextColor(cMuted)
        setPadding(dp(4), 0, dp(4), dp(6))
      }
      pickerContainer.addView(countCaption)

      val adapter = object : BaseAdapter() {
        override fun getCount(): Int = filtered.size
        override fun getItem(position: Int): VaultFillAccount = filtered[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
          val item = filtered[position]
          val card = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = rounded(
              cSurface,
              14,
              if (item.matched) cAccent else cLine,
              1
            )
            setPadding(dp(14), dp(12), dp(14), dp(12))
          }
          val avatarText = item.title.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "密"
          val avatar = TextView(activity).apply {
            text = avatarText
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(if (item.matched) cAccent else cPrimary)
            gravity = Gravity.CENTER
            background = rounded(if (item.matched) cAccentSoft else cBlueSoft, 11)
            layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)).apply {
              marginEnd = dp(12)
            }
          }
          val infoCol = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
          }
          val titleRow = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
          }
          titleRow.addView(TextView(activity).apply {
            text = item.title
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTextColor(cInk)
            setTypeface(typeface, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
          })
          if (item.matched) {
            titleRow.addView(TextView(activity).apply {
              text = "推荐匹配"
              setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
              setTextColor(cAccent)
              setTypeface(typeface, Typeface.BOLD)
              background = rounded(cAccentSoft, 6)
              setPadding(dp(6), dp(2), dp(6), dp(2))
              layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginStart = dp(8)
              }
            })
          }
          infoCol.addView(titleRow)

          val subtitleParts = ArrayList<String>()
          if (item.username.isNotBlank()) subtitleParts.add(item.username)
          if (item.host.isNotBlank()) subtitleParts.add(item.host)
          infoCol.addView(TextView(activity).apply {
            text = if (subtitleParts.isNotEmpty()) subtitleParts.joinToString(" · ") else "仅包含密码凭据"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(cMuted)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(2), 0, 0)
          })

          val actionPill = TextView(activity).apply {
            text = "填入"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(if (item.matched) Color.WHITE else cPrimary)
            setTypeface(typeface, Typeface.BOLD)
            background = rounded(if (item.matched) cAccent else cBlueSoft, 8)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
              marginStart = dp(10)
            }
          }

          card.addView(avatar)
          card.addView(infoCol)
          card.addView(actionPill)
          return card
        }
      }

      val listView = ListView(activity).apply {
        this.adapter = adapter
        divider = null
        dividerHeight = dp(8)
        isVerticalScrollBarEnabled = false
        clipToPadding = false
        setPadding(0, dp(2), 0, dp(12))
      }
      pickerContainer.addView(listView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

      listView.setOnItemClickListener { _, _, index, _ ->
        val item = filtered[index]
        val summaryLabel = if (item.username.isNotBlank()) "${item.title} · ${item.username}" else item.title
        val detailLines = buildString {
          append("所选账号：$summaryLabel")
          append("\n目标应用：$appLabel")
          append("\n目标包名：$targetPackage")
          if (reportedDomain.isNotEmpty()) {
            append("\n网页域名：$reportedDomain")
          }
        }
        AlertDialog.Builder(activity)
          .setTitle("确认填入此应用？")
          .setMessage(detailLines)
          .setNegativeButton("取消", null)
          .setPositiveButton("确认填入") { _, _ -> onSelect(item.doc) }
          .show()
      }

      searchInput.addTextChangedListener(object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
          val query = s.toString().trim()
          filtered.clear()
          filtered.addAll(
            if (query.isEmpty()) all
            else all.filter { it.searchKey.contains(query, ignoreCase = true) }
          )
          countCaption.text = if (query.isEmpty()) "共 ${filtered.size} 个账号" else "找到 ${filtered.size} 个匹配账号"
          adapter.notifyDataSetChanged()
        }
        override fun afterTextChanged(s: Editable?) {}
      })

  }
}
