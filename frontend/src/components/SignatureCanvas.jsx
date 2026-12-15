import { useEffect, useRef, useState } from 'react'

export default function SignatureCanvas({
  pdfDoc,
  totalPages,
  signatureDataUrl,
  setSignatureDataUrl,
  sigPage,
  setSigPage,
  sigPos,
  setSigPos,
  sigWidthPct,
  setSigWidthPct
}) {
  const padRef = useRef(null)
  const [drawing, setDrawing] = useState(false)
  const [inkColor, setInkColor] = useState('#0f172a')
  const [pageImage, setPageImage] = useState(null)
  const [draggingSig, setDraggingSig] = useState(false)

  useEffect(() => {
    if (!pdfDoc) return
    let cancelled = false
    const render = async () => {
      try {
        const page = await pdfDoc.getPage(sigPage)
        if (cancelled) return
        const viewport = page.getViewport({ scale: 1.0 })
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
        if (!cancelled) setPageImage(canvas.toDataURL('image/png'))
      } catch (err) {
        console.error('Signature page preview error:', err)
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, sigPage])

  const getPadPoint = (e) => {
    const canvas = padRef.current
    const rect = canvas.getBoundingClientRect()
    const clientX = e.touches ? e.touches[0].clientX : e.clientX
    const clientY = e.touches ? e.touches[0].clientY : e.clientY
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    }
  }

  const startStroke = (e) => {
    e.preventDefault()
    const canvas = padRef.current
    const ctx = canvas.getContext('2d')
    const pt = getPadPoint(e)
    ctx.strokeStyle = inkColor
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
    setDrawing(true)
  }

  const moveStroke = (e) => {
    if (!drawing) return
    e.preventDefault()
    const canvas = padRef.current
    const ctx = canvas.getContext('2d')
    const pt = getPadPoint(e)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }

  const endStroke = () => {
    if (!drawing) return
    setDrawing(false)
    if (padRef.current) {
      setSignatureDataUrl(padRef.current.toDataURL('image/png'))
    }
  }

  const clearPad = () => {
    const canvas = padRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    setSignatureDataUrl('')
  }

  const handleUploadSig = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => setSignatureDataUrl(reader.result)
    reader.readAsDataURL(f)
    e.target.value = ''
  }

  return (
    <div className="options-panel">
      <h3 style={{ marginBottom: '0.5rem', color: '#333', fontWeight: 'bold' }}>
        Interactive E-Signature ✍️
      </h3>
      <p style={{ color: '#666', fontSize: '0.9rem', marginBottom: '1rem' }}>
        Draw your signature below (or upload a PNG/JPG), then drag it onto the exact spot on your PDF.
      </p>

      {/* Signature Drawing Pad */}
      <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '1rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: '600' }}>Ink:</span>
            {['#0f172a', '#1d4ed8', '#dc2626'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setInkColor(c)}
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  background: c,
                  border: inkColor === c ? '3px solid #f59e0b' : '1px solid #cbd5e1',
                  cursor: 'pointer'
                }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <label className="btn-secondary" style={{ cursor: 'pointer', display: 'inline-block' }}>
              Upload Image
              <input type="file" accept="image/*" onChange={handleUploadSig} style={{ display: 'none' }} />
            </label>
            <button type="button" onClick={clearPad} className="btn-secondary">
              Clear
            </button>
          </div>
        </div>

        <canvas
          ref={padRef}
          width={500}
          height={150}
          onMouseDown={startStroke}
          onMouseMove={moveStroke}
          onMouseUp={endStroke}
          onMouseLeave={endStroke}
          onTouchStart={startStroke}
          onTouchMove={moveStroke}
          onTouchEnd={endStroke}
          style={{
            width: '100%',
            height: '150px',
            border: '2px dashed #cbd5e1',
            borderRadius: '6px',
            background: '#fafafa',
            cursor: 'crosshair',
            touchAction: 'none'
          }}
        />
      </div>

      {/* Placement Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            disabled={sigPage <= 1}
            onClick={() => setSigPage((p) => Math.max(1, p - 1))}
            className="btn-secondary"
          >
            ← Prev
          </button>
          <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>
            Page {sigPage} of {totalPages}
          </span>
          <button
            type="button"
            disabled={sigPage >= totalPages}
            onClick={() => setSigPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary"
          >
            Next →
          </button>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: '600' }}>
          Size: {sigWidthPct}%
          <input
            type="range"
            min="10"
            max="60"
            value={sigWidthPct}
            onChange={(e) => setSigWidthPct(Number(e.target.value))}
          />
        </label>
      </div>

      {pageImage && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '520px',
            margin: '0 auto',
            border: '1px solid #cbd5e1',
            boxShadow: '0 4px 10px rgba(0,0,0,0.08)',
            background: '#fff',
            overflow: 'hidden',
            userSelect: 'none'
          }}
          onMouseMove={(e) => {
            if (!draggingSig) return
            const rect = e.currentTarget.getBoundingClientRect()
            const x = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100))
            const y = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100))
            setSigPos({ x, y })
          }}
          onMouseUp={() => setDraggingSig(false)}
          onMouseLeave={() => setDraggingSig(false)}
        >
          <img src={pageImage} alt={`Page ${sigPage}`} style={{ width: '100%', display: 'block', pointerEvents: 'none' }} />

          {signatureDataUrl && (
            <img
              src={signatureDataUrl}
              alt="Signature Preview"
              draggable="false"
              onMouseDown={() => setDraggingSig(true)}
              style={{
                position: 'absolute',
                left: `${sigPos.x}%`,
                top: `${sigPos.y}%`,
                width: `${sigWidthPct}%`,
                transform: 'translate(-50%, -50%)',
                cursor: draggingSig ? 'grabbing' : 'grab',
                border: draggingSig ? '2px dashed #3b82f6' : '1px dashed #94a3b8',
                background: 'rgba(255,255,255,0.2)',
                padding: '2px'
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
