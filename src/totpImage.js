import jsQR from 'jsqr'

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
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const result = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })
    if (!result) throw new Error('未识别到二维码，请截取完整、清晰的验证码二维码')
    if (!/^otpauth:\/\/totp\//i.test(result.data)) {
      throw new Error('这不是动态验证码二维码，请使用网站两步验证设置中的二维码')
    }
    return result.data
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}
