import { useEffect, useRef, useState } from 'react'

// Lazily renders a PDF page thumbnail only when scrolled into view (supports 10,000+ page PDFs)
export default function LazyPageThumbnail({
  pdfDoc,
  pageNum,
  idx,
  rotation = 0,
  isSelected = false,
  isDeleted = false,
  isDragOver = false,
  isFullscreen = false,
  selectable = false,
  onSelect,
  onDelete,
  onRotate,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd
}) {
  const containerRef = useRef(null)
  const [thumbSrc, setThumbSrc] = useState(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setIsVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '250px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!isVisible || !pdfDoc || thumbSrc) return
    let cancelled = false

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum)
        if (cancelled) return
        const viewport = page.getViewport({ scale: 0.35 })
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
        if (!cancelled) {
          setThumbSrc(canvas.toDataURL('image/jpeg', 0.75))
        }
      } catch (err) {
        console.error(`Error rendering page ${pageNum}:`, err)
      }
    }

    renderPage()
    return () => {
      cancelled = true
    }
  }, [isVisible, pdfDoc, pageNum, thumbSrc])

  return (
    <div
      ref={containerRef}
      draggable={!isDeleted}
      onDragStart={(e) => onDragStart(e, idx)}
      onDragOver={(e) => onDragOver(e, idx)}
      onDragLeave={onDragLeave}
      onDrop={(e) => onDrop(e, idx)}
      onDragEnd={onDragEnd}
      onClick={() => selectable && !isDeleted && onSelect && onSelect(pageNum)}
      style={{
        cursor: isDeleted ? 'not-allowed' : selectable ? 'pointer' : 'grab',
        border: isDragOver
          ? '3px solid #3b82f6'
          : isSelected
            ? '3px solid var(--primary)'
            : '1px solid #cbd5e1',
        borderLeft: isDragOver ? '6px solid #2563eb' : undefined,
        transform: isDragOver ? 'scale(1.04)' : 'none',
        borderRadius: '6px',
        padding: '6px',
        backgroundColor: isDeleted
          ? '#f1f5f9'
          : isDragOver
            ? '#e0f2fe'
            : isSelected
              ? '#fee2e2'
              : 'white',
        position: 'relative',
        opacity: isDeleted ? 0.45 : 1,
        transition: 'all 0.12s ease',
        boxShadow: isFullscreen ? '0 4px 6px rgba(0,0,0,0.08)' : '0 1px 2px rgba(0,0,0,0.05)'
      }}
    >
      <div style={{ position: 'absolute', top: '4px', left: '6px', fontSize: '0.75rem', color: '#94a3b8', zIndex: 1 }}>
        ☰
      </div>

      <div
        style={{
          width: '100%',
          aspectRatio: '1 / 1.35',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          background: '#f8fafc',
          borderRadius: '3px'
        }}
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={`Page ${pageNum}`}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              display: 'block',
              transform: `rotate(${rotation}deg)`,
              transition: 'transform 0.2s ease',
              filter: isDeleted ? 'grayscale(100%)' : 'none',
              pointerEvents: 'none'
            }}
          />
        ) : (
          <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Page {pageNum}</span>
        )}
      </div>

      <div
        style={{
          textAlign: 'center',
          marginTop: '6px',
          fontWeight: 'bold',
          textDecoration: isDeleted ? 'line-through' : 'none',
          fontSize: isFullscreen ? '1rem' : '0.85rem',
          color: '#334155'
        }}
      >
        {pageNum} {rotation !== 0 && <span style={{ color: '#3b82f6', fontSize: '0.75rem' }}>({rotation}°)</span>}
      </div>

      {selectable && isSelected && !isDeleted && (
        <div
          style={{
            position: 'absolute',
            top: '-9px',
            left: '-9px',
            backgroundColor: 'var(--primary)',
            color: 'white',
            borderRadius: '50%',
            width: '24px',
            height: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 'bold',
            zIndex: 3,
            fontSize: '0.8rem'
          }}
        >
          ✓
        </div>
      )}

      {/* Rotate 90° button */}
      {!isDeleted && onRotate && (
        <div
          onClick={(e) => {
            e.stopPropagation()
            onRotate(pageNum)
          }}
          style={{
            position: 'absolute',
            bottom: '28px',
            right: '6px',
            backgroundColor: '#3b82f6',
            color: 'white',
            borderRadius: '50%',
            width: '24px',
            height: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 'bold',
            cursor: 'pointer',
            zIndex: 3,
            fontSize: '0.85rem',
            boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
          }}
          title="Rotate 90°"
        >
          ↻
        </div>
      )}

      {/* Delete / Restore button */}
      <div
        onClick={(e) => {
          e.stopPropagation()
          onDelete(pageNum)
        }}
        style={{
          position: 'absolute',
          top: '-9px',
          right: '-9px',
          backgroundColor: isDeleted ? '#64748b' : '#ef4444',
          color: 'white',
          borderRadius: '50%',
          width: isFullscreen ? '28px' : '24px',
          height: isFullscreen ? '28px' : '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 'bold',
          cursor: 'pointer',
          zIndex: 3,
          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
          fontSize: '0.8rem'
        }}
        title={isDeleted ? 'Restore Page' : 'Delete Page'}
      >
        {isDeleted ? '↺' : '🗑'}
      </div>
    </div>
  )
}
