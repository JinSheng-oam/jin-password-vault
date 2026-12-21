let jsQrLoader = null
function loadJsQr () {
  if (!jsQrLoader) {
    jsQrLoader = import('jsqr').then(mod => mod.default || mod)
  }
  return jsQrLoader
}

const TOTP_URI_PATTERN = /^otpauth:\/\/totp\//i

function drawImageToCanvas (image, width, height, padding = 0, smoothing = true) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width + padding * 2)
  canvas.height = Math.max(1, height + padding * 2)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = smoothing
  context.drawImage(image, padding, padding, width, height)
  return { canvas, context }
}

function decodeCanvasWithJsQr (jsQR, canvas, context) {
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const result = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })
  return result?.data || null
}

function decodeBinarized (jsQR, canvas, context, mode = 'stretch') {
  const source = context.getImageData(0, 0, canvas.width, canvas.height)
  const data = new Uint8ClampedArray(source.data)
  const count = data.length / 4
  let minLum = 255
  let maxLum = 0
  let sumLum = 0
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    if (lum < minLum) minLum = lum
    if (lum > maxLum) maxLum = lum
    sumLum += lum
  }
  const range = Math.max(1, maxLum - minLum)
  const threshold = mode === 'mean' ? sumLum / Math.max(1, count) : (minLum + maxLum) / 2
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    const value = mode === 'stretch'
      ? Math.max(0, Math.min(255, Math.round(((lum - minLum) / range) * 255)))
      : (lum < threshold ? 0 : 255)
    data[i] = value
    data[i + 1] = value
    data[i + 2] = value
    data[i + 3] = 255
  }
  const result = jsQR(data, source.width, source.height, { inversionAttempts: 'attemptBoth' })
  return result?.data || null
}

function toBinaryMask (pixels, width, height, threshold) {
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i++) {
    const o = i * 4
    const lum = 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2]
    mask[i] = lum < threshold ? 1 : 0
  }
  return mask
}

function morphDilate (src, width, height, rx, ry) {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hit = 0
      for (let dy = -ry; dy <= ry && !hit; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        const row = ny * width
        for (let dx = -rx; dx <= rx; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          if (src[row + nx]) {
            hit = 1
            break
          }
        }
      }
      out[y * width + x] = hit
    }
  }
  return out
}

function morphErode (src, width, height, rx, ry) {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let all = 1
      for (let dy = -ry; dy <= ry && all; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) {
          all = 0
          break
        }
        const row = ny * width
        for (let dx = -rx; dx <= rx; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) {
            all = 0
            break
          }
          if (!src[row + nx]) {
            all = 0
            break
          }
        }
      }
      out[y * width + x] = all
    }
  }
  return out
}

function decodeMaskWithJsQr (jsQR, mask, width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const value = mask[i] ? 0 : 255
    const o = i * 4
    rgba[o] = value
    rgba[o + 1] = value
    rgba[o + 2] = value
    rgba[o + 3] = 255
  }
  const result = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' })
  return result?.data || null
}

function decodeHairlineGaps (jsQR, canvas, context) {
  const { width, height } = canvas
  if (width * height > 1440000) return null
  const source = context.getImageData(0, 0, width, height)
  const pixels = source.data
  let minLum = 255
  let maxLum = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]
    if (lum < minLum) minLum = lum
    if (lum > maxLum) maxLum = lum
  }
  const threshold = Math.round((minLum + maxLum) / 2)
  const mask = toBinaryMask(pixels, width, height, threshold)

  // Heal 1px vertical or horizontal SVG/table subpixel cracks between QR modules.
  const closedH = morphErode(morphDilate(mask, width, height, 1, 0), width, height, 1, 0)
  const hResult = decodeMaskWithJsQr(jsQR, closedH, width, height)
  if (hResult) return hResult

  const closedV = morphErode(morphDilate(mask, width, height, 0, 1), width, height, 0, 1)
  const vResult = decodeMaskWithJsQr(jsQR, closedV, width, height)
  if (vResult) return vResult

  // Fallback: 3x3 box blur + threshold bridges diagonal/interleaved hairline seams.
  const blurred = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      let count = 0
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const o = (ny * width + nx) * 4
          sum += 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2]
          count++
        }
      }
      const value = (sum / count) < Math.min(200, Math.round(minLum + (maxLum - minLum) * 0.65)) ? 0 : 255
      const o = (y * width + x) * 4
      blurred[o] = value
      blurred[o + 1] = value
      blurred[o + 2] = value
      blurred[o + 3] = 255
    }
  }
  const blurResult = jsQR(blurred, width, height, { inversionAttempts: 'attemptBoth' })
  return blurResult?.data || null
}

async function decodeWithBarcodeDetector (canvas) {
  if (typeof window === 'undefined' || typeof window.BarcodeDetector !== 'function') return null
  try {
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
    const results = await detector.detect(canvas)
    if (!Array.isArray(results) || results.length === 0) return null
    const totp = results.find(item => TOTP_URI_PATTERN.test(item?.rawValue || ''))
    return totp?.rawValue || results.find(item => item?.rawValue)?.rawValue || null
  } catch (error) {
    return null
  }
}

async function decodeTotpFromImage (image) {
  const jsQR = await loadJsQr()
  const natW = image.naturalWidth
  const natH = image.naturalHeight
  const maxSide = Math.max(natW, natH)
  const minSide = Math.min(natW, natH)
  const baseScale = Math.min(1, 2048 / maxSide)
  const baseW = Math.max(1, Math.round(natW * baseScale))
  const baseH = Math.max(1, Math.round(natH * baseScale))
  const pad = Math.min(80, Math.max(24, Math.round(minSide * baseScale * 0.12)))

  // 1. Base resolution with white quiet-zone padding (fixes tightly cropped QR screenshots).
  const base = drawImageToCanvas(image, baseW, baseH, pad, true)
  const direct = decodeCanvasWithJsQr(jsQR, base.canvas, base.context)
  if (direct) return direct

  // 2. Native Chromium BarcodeDetector fallback (still 100% local/offline).
  const nativeResult = await decodeWithBarcodeDetector(base.canvas)
  if (nativeResult) return nativeResult

  // 3. Contrast stretch / binarization (fixes low-contrast, gray, or colored QR codes).
  const stretched = decodeBinarized(jsQR, base.canvas, base.context, 'stretch')
  if (stretched) return stretched
  const midpoint = decodeBinarized(jsQR, base.canvas, base.context, 'midpoint')
  if (midpoint) return midpoint
  const mean = decodeBinarized(jsQR, base.canvas, base.context, 'mean')
  if (mean) return mean

  // 4. Heal 1px vertical/horizontal hairline cracks from SVG/table subpixel rendering.
  const healed = decodeHairlineGaps(jsQR, base.canvas, base.context)
  if (healed) return healed

  // 5. Scale retries: upscale small QR codes or downscale large noisy screenshots.
  const scaleTargets = []
  if (maxSide < 480) {
    scaleTargets.push({ factor: Math.min(3, Math.ceil(640 / maxSide)), smoothing: false })
    scaleTargets.push({ factor: Math.min(3, Math.ceil(640 / maxSide)), smoothing: true })
  } else if (maxSide > 900) {
    scaleTargets.push({ factor: 720 / maxSide, smoothing: true })
    scaleTargets.push({ factor: 512 / maxSide, smoothing: true })
  }
  for (const target of scaleTargets) {
    const w = Math.max(1, Math.round(natW * target.factor))
    const h = Math.max(1, Math.round(natH * target.factor))
    const scaledPad = Math.min(80, Math.max(24, Math.round(Math.min(w, h) * 0.12)))
    const candidate = drawImageToCanvas(image, w, h, scaledPad, target.smoothing)
    const found = decodeCanvasWithJsQr(jsQR, candidate.canvas, candidate.context) ||
      decodeBinarized(jsQR, candidate.canvas, candidate.context, 'midpoint')
    if (found) return found
  }

  return null
}

export async function readTotpImage (source) {
  if (source instanceof Blob && source.size > 20 * 1024 * 1024) {
    throw new Error('图片不能超过 20 MB')
  }
  const objectUrl = source instanceof Blob ? URL.createObjectURL(source) : null
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('图片无法读取，请选择 PNG、JPEG 或 WebP 图片'))
      img.src = objectUrl || source
    })
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片内容为空')
    const decoded = await decodeTotpFromImage(image)
    if (!decoded) throw new Error('未识别到二维码，请截取完整、清晰的验证码二维码')
    if (!TOTP_URI_PATTERN.test(decoded)) {
      throw new Error('这不是动态验证码二维码，请使用网站两步验证设置中的二维码')
    }
    return decoded
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}
