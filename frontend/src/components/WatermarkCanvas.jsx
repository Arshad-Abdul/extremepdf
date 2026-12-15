import { useEffect, useMemo, useState } from 'react'

export default function WatermarkCanvas({
  pdfDoc,
  watermarkText,
  setWatermarkText,
  watermarkImage,
  setWatermarkImage,
  watermarkPos,
  setWatermarkPos,
  rotation,
  setRotation,
  fontSize,
  setFontSize,
  opacity,
  setOpacity,
  color,
  setColor
}) {
  const [pageImage, setPageImage] = useState(null)
  const [dragging, setDragging] = useState(false)
  const logoPreview = useMemo(() => (watermarkImage ? URL.createObjectURL(watermarkImage) : null), [watermarkImage])

  useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview)
    }
  }, [logoPreview])

  useEffect(() => {
    if (!pdfDoc) return
    let cancelled = false
    const render = async () => {
      try {
        const page = await pdfDoc.getPage(1)
        if (cancelled) return
        const viewport = page.getViewport({ scale: 0.9 })
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
        if (!cancelled) setPageImage(canvas.toDataURL('image/png'))
      } catch (err) {
        console.error('Watermark preview error:', err)
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [pdfDoc])

  return (
    <div className="options-panel">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'end', marginBottom: '1rem' }}>
        <div>
          <label style={{ fontWeight: '600', color: '#333' }}>Watermark Text (or upload a logo image)</label>
          <input
            type="text"
            placeholder="e.g. CONFIDENTIAL"
            value={watermarkText}
            onChange={(e) => {
              setWatermarkText(e.target.value)
              if (e.target.value) setWatermarkImage(null)
            }}
            style={{ width: '100%', padding: '0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', marginTop: '0.4rem', fontSize: '1rem' }}
          />
        </div>
        <div>
          <label className="btn-secondary" style={{ display: 'inline-block', cursor: 'pointer', padding: '0.7rem 1rem' }}>
            {watermarkImage ? '✓ Logo Selected' : '🖼 Upload Logo'}
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) setWatermarkImage(f)
                e.target.value = ''
              }}
              style={{ display: 'none' }}
            />
          </label>
          {watermarkImage && (
            <button
              type="button"
              onClick={() => setWatermarkImage(null)}
              className="btn-secondary"
              style={{ marginLeft: '0.4rem', color: '#dc2626' }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Pro Styling Sliders */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem', marginBottom: '1.25rem', background: '#fff', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
        <label style={{ fontSize: '0.85rem', fontWeight: '600', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          Rotation: {rotation}°
          <input type="range" min="-90" max="90" value={rotation} onChange={(e) => setRotation(Number(e.target.value))} />
        </label>
        <label style={{ fontSize: '0.85rem', fontWeight: '600', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          Size: {fontSize}px
          <input type="range" min="16" max="100" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
        </label>
        <label style={{ fontSize: '0.85rem', fontWeight: '600', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          Opacity: {Math.round(opacity * 100)}%
          <input type="range" min="0.1" max="1" step="0.05" value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
        </label>
        {!watermarkImage && (
          <label style={{ fontSize: '0.85rem', fontWeight: '600', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            Color
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: '100%', height: '30px', border: 'none', cursor: 'pointer' }} />
          </label>
        )}
      </div>

      {pageImage && (
        <div>
          <p style={{ color: '#666', fontSize: '0.9rem', marginBottom: '0.75rem', textAlign: 'center' }}>
            Drag the watermark directly on the preview below.
          </p>
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '500px',
              margin: '0 auto',
              border: '1px solid #cbd5e1',
              boxShadow: '0 4px 10px rgba(0,0,0,0.08)',
              backgroundColor: '#f1f5f9',
              overflow: 'hidden'
            }}
            onMouseMove={(e) => {
              if (!dragging) return
              const rect = e.currentTarget.getBoundingClientRect()
              const newX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
              const newY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))
              setWatermarkPos({ x: newX, y: newY })
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
          >
            <img src={pageImage} alt="Watermark Background" style={{ width: '100%', display: 'block', pointerEvents: 'none' }} />

            <div
              onMouseDown={() => setDragging(true)}
              style={{
                position: 'absolute',
                left: `${watermarkPos.x}%`,
                top: `${watermarkPos.y}%`,
                transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                opacity,
                cursor: dragging ? 'grabbing' : 'grab',
                userSelect: 'none',
                border: dragging ? '2px dashed #ef4444' : '1px dashed transparent',
                padding: '4px',
                whiteSpace: 'nowrap'
              }}
            >
              {logoPreview ? (
                <img
                  src={logoPreview}
                  alt="Logo Watermark"
                  draggable="false"
                  style={{ width: `${Math.round(fontSize * 3)}px`, maxWidth: '350px', pointerEvents: 'none' }}
                />
              ) : (
                <span style={{ color, fontSize: `${Math.round(fontSize * 0.55)}px`, fontWeight: 'bold' }}>
                  {watermarkText || 'CONFIDENTIAL'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
