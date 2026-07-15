import { useRef, useEffect } from 'react'

export default function Visualizer({ analyser, isRecording }) {
  const canvasRef = useRef(null)
  const rafRef    = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx    = canvas.getContext('2d')

    if (!isRecording || !analyser) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }

    const bufferLen = analyser.frequencyBinCount
    const dataArr   = new Uint8Array(bufferLen)

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw)
      analyser.getByteTimeDomainData(dataArr)

      ctx.clearRect(0, 0, canvas.width, canvas.height)

      // glow line
      ctx.lineWidth   = 2.5
      ctx.strokeStyle = '#7c3aed'
      ctx.shadowColor = '#7c3aed'
      ctx.shadowBlur  = 12
      ctx.beginPath()

      const sliceW = canvas.width / bufferLen
      let x = 0

      for (let i = 0; i < bufferLen; i++) {
        const v = dataArr[i] / 128.0
        const y = (v * canvas.height) / 2
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
        x += sliceW
      }
      ctx.lineTo(canvas.width, canvas.height / 2)
      ctx.stroke()
    }

    draw()
    return () => cancelAnimationFrame(rafRef.current)
  }, [isRecording, analyser])

  return (
    <div className="viz-wrap">
      <canvas ref={canvasRef} className="viz-canvas" width={680} height={80} />
      {!isRecording && <span className="viz-idle">🎤</span>}
    </div>
  )
}
