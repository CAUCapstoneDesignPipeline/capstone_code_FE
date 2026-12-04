// 개발용 데모의 확인 도구. 배경(WebGL)과 그래프 캔버스를 겹친 픽셀을 읽어 확대해 보이거나 수치로 잰다.
// 운영 화면에서는 부르지 않는다 (WebGL 캔버스를 preserveDrawingBuffer로 만들어야 읽힌다, fieldDebug).

/** 화면 영역(CSS px)의 겹친 픽셀. 캔버스 해상도 그대로다 */
export function readComposite(root: HTMLElement, x: number, y: number, w: number, h: number) {
  const canvases = [...root.querySelectorAll('canvas')]
  const rect = root.getBoundingClientRect()
  const first = canvases[0]
  const dpr = first.width / Math.max(1, first.getBoundingClientRect().width)
  const out = document.createElement('canvas')
  out.width = Math.round(w * dpr)
  out.height = Math.round(h * dpr)
  const ctx = out.getContext('2d')!
  for (const canvas of canvases) {
    const r = canvas.getBoundingClientRect()
    const scale = canvas.width / Math.max(1, r.width)
    const sx = (x - (r.left - rect.left)) * scale
    const sy = (y - (r.top - rect.top)) * scale
    ctx.drawImage(canvas, sx, sy, w * scale, h * scale, 0, 0, out.width, out.height)
  }
  return { canvas: out, dpr, data: ctx.getImageData(0, 0, out.width, out.height) }
}

/** 영역을 확대해 화면 왼쪽 위에 띄운다. 다시 부르면 바꾸고, scale 0이면 닫는다 */
export function showLoupe(
  root: HTMLElement,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
) {
  document.getElementById('field-loupe')?.remove()
  if (scale <= 0) return
  const { canvas } = readComposite(root, x, y, w, h)
  canvas.id = 'field-loupe'
  Object.assign(canvas.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    zIndex: '10',
    width: `${w * scale}px`,
    height: `${h * scale}px`,
    imageRendering: 'pixelated',
    border: '1px solid #1c1b1a',
  })
  document.body.append(canvas)
}

function linear(v: number) {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * 배경(WebGL 캔버스만)의 밝기를 잰다. 라벨이 어디에 놓여도 되는지 보려고 화면의 모든 자리에서
 * 라벨 상자 크기(labelW × labelH CSS px)의 평균 상대 휘도 중 가장 낮은 값과, 선 둘레(edge × edge)의 평균 중 가장 낮은 값을 낸다
 */
export function fieldLuminance(root: HTMLElement, labelW = 72, labelH = 18, edge = 16) {
  const field = root.querySelector('canvas')!
  const w = field.width
  const h = field.height
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext(
    '2d',
  )!
  ctx.drawImage(field, 0, 0)
  const data = ctx.getImageData(0, 0, w, h).data
  const dpr = w / Math.max(1, field.getBoundingClientRect().width)
  // 합계 표 (적분 영상)로 상자 평균을 빨리 구한다
  const sum = new Float64Array((w + 1) * (h + 1))
  let total = 0
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const lum =
        0.2126 * linear(data[i]) + 0.7152 * linear(data[i + 1]) + 0.0722 * linear(data[i + 2])
      row += lum
      total += lum
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row
    }
  }
  const box = (bw: number, bh: number) => {
    const sw = Math.round(bw * dpr)
    const sh = Math.round(bh * dpr)
    let min = Infinity
    let at = [0, 0]
    for (let y = 0; y + sh <= h; y += 2)
      for (let x = 0; x + sw <= w; x += 2) {
        const s =
          sum[(y + sh) * (w + 1) + x + sw] -
          sum[y * (w + 1) + x + sw] -
          sum[(y + sh) * (w + 1) + x] +
          sum[y * (w + 1) + x]
        const mean = s / (sw * sh)
        if (mean < min) {
          min = mean
          at = [x / dpr, y / dpr]
        }
      }
    return { min, at }
  }
  return { mean: total / (w * h), label: box(labelW, labelH), edge: box(edge, edge) }
}
