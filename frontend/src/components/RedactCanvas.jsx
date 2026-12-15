import { useEffect, useState } from 'react'

export default function RedactCanvas({ pdfDoc, totalPages, boxes, setBoxes }) {
  const [currentPage, setCurrentPage] = useState(1)
  const [pageImage, setPageImage] = useState(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [drawStart, setDrawStart] = useState({ x: 0, y: 0 })
  const [draftBox, setDraftBox] = useState(null)

  const safePage = Math.min(currentPage, Math.max(1, totalPages))

  useEffect(() => {
    if (!pdfDoc) return
    let cancelled = false
    const render = async () => {
      try {
        const page = await pdfDoc.getPage(safePage)
        if (cancelled) return
        const viewport = page.getViewport({ scale: 1.0 })
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
        if (!cancelled) setPageImage(canvas.toDataURL('image/png'))
      } catch (err) {
        console.error('Redact preview error:', err)
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, safePage])

  const pageBoxes = boxes.filter((b) => b.page === safePage)

  const finishDraw = () => {
    if (!isDrawing) return
    setIsDrawing(false)
    if (draftBox && draftBox.width > 0.5 && draftBox.height > 0.5) {
      setBoxes((prev) => [...prev, { ...draftBox, id: Date.now() + Math.random(), page: currentPage }])
    }
    setDraftBox(null)
  }

  return (
    <div className="options-panel">
      <h3 style={{ marginBottom: '0.5rem', color: '#333', fontWeight: 'bold' }}>
        Multi-Box True PDF Redaction ⬛
      </h3>
      <p style={{ color: '#dc2626', fontSize: '0.9rem', marginBottom: '1rem', fontWeight: '500' }}>
        ⚠️ Draw as many boxes as needed across any pages. Only redacted pages are rasterized so untouched pages stay crisp and searchable.
      </p>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="btn-secondary"
          >
            ← Prev
          </button>
          <span style={{ fontWeight: '600', fontSize: '0.95rem' }}>
            Page {currentPage} of {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary"
          >
            Next →
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: '600', color: '#334155' }}>
            Total Boxes: {boxes.length} (This page: {pageBoxes.length})
          </span>
          {pageBoxes.length > 0 && (
            <button
              type="button"
              onClick={() => setBoxes((prev) => prev.filter((b) => b.page !== currentPage))}
              className="btn-secondary"
              style={{ color: '#dc2626', borderColor: '#fca5a5' }}
            >
              Clear Page
            </button>
          )}
        </div>
      </div>

      {pageImage && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: '560px',
            margin: '0 auto',
            border: '1px solid #cbd5e1',
            boxShadow: '0 4px 10px rgba(0,0,0,0.08)',
            backgroundColor: '#fff',
            cursor: 'crosshair',
            userSelect: 'none'
          }}
          onMouseDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const startX = ((e.clientX - rect.left) / rect.width) * 100
            const startY = ((e.clientY - rect.top) / rect.height) * 100
            setDrawStart({ x: startX, y: startY })
            setDraftBox({ x: startX, y: startY, width: 0, height: 0 })
            setIsDrawing(true)
          }}
          onMouseMove={(e) => {
            if (!isDrawing) return
            const rect = e.currentTarget.getBoundingClientRect()
            const currentX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
            const currentY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))
            setDraftBox({
              x: Math.min(drawStart.x, currentX),
              y: Math.min(drawStart.y, currentY),
              width: Math.abs(currentX - drawStart.x),
              height: Math.abs(currentY - drawStart.y)
            })
          }}
          onMouseUp={finishDraw}
          onMouseLeave={finishDraw}
        >
          <img
            draggable="false"
            src={pageImage}
            alt={`Page ${currentPage}`}
            style={{ width: '100%', display: 'block', pointerEvents: 'none' }}
          />

          {pageBoxes.map((b) => (
            <div
              key={b.id}
              style={{
                position: 'absolute',
                left: `${b.x}%`,
                top: `${b.y}%`,
                width: `${b.width}%`,
                height: `${b.height}%`,
                backgroundColor: 'rgba(0, 0, 0, 0.88)',
                border: '1px solid #ef4444'
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setBoxes((prev) => prev.filter((item) => item.id !== b.id))
                }}
                title="Remove box"
                style={{
                  position: 'absolute',
                  top: '-10px',
                  right: '-10px',
                  width: '20px',
                  height: '20px',
                  borderRadius: '50%',
                  border: 'none',
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: '0.7rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ✕
              </button>
            </div>
          ))}

          {draftBox && (
            <div
              style={{
                position: 'absolute',
                left: `${draftBox.x}%`,
                top: `${draftBox.y}%`,
                width: `${draftBox.width}%`,
                height: `${draftBox.height}%`,
                backgroundColor: 'rgba(0, 0, 0, 0.55)',
                border: '2px dashed #ef4444',
                pointerEvents: 'none'
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
