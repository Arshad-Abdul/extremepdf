import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url'
import LazyPageThumbnail from './components/LazyPageThumbnail'
import RedactCanvas from './components/RedactCanvas'
import SignatureCanvas from './components/SignatureCanvas'
import WatermarkCanvas from './components/WatermarkCanvas'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000'

const TOOLS = [
  { id: 'super-editor', icon: '⚡', title: 'PDF Super-Editor', desc: 'Organize, Rotate, Compress, Watermark, Number & Protect in one pass.', featured: true },
  { id: 'compress', icon: '🗜️', title: 'Compress PDF', desc: '7 quality presets + Target File Size auto-compression (e.g. under 500 KB).' },
  { id: 'combine', icon: '🔗', title: 'Combine PDF', desc: 'Merge up to 100 PDFs with visual cover previews and drag-and-drop order.' },
  { id: 'split', icon: '✂️', title: 'Split & Rotate PDF', desc: 'Select, rotate, reorder, range-split, or burst into separate PDFs (ZIP).' },
  { id: 'crop', icon: '📐', title: 'Smart Auto-Crop', desc: 'Automatically detect content bounds and trim excess white margins.' },
  { id: 'sign', icon: '✍️', title: 'E-Sign PDF', desc: 'Draw or upload your signature and drag-place it onto any page.' },
  { id: 'redact', icon: '⬛', title: 'True Redact PDF', desc: 'Draw multiple boxes across pages to permanently destroy sensitive text.' },
  { id: 'watermark', icon: '💧', title: 'Pro Watermark', desc: 'Drag text or logo image with custom rotation, opacity, size & color.' },
  { id: 'image', icon: '🖼️', title: 'PDF to Image', desc: 'Export pages as 72/150/300 DPI JPG or PNG with 1-click ZIP download.' },
  { id: 'ocr', icon: '📝', title: 'Multi-Lingual OCR', desc: 'Extract text from images & scanned PDFs with searchable PDF export.' },
  { id: 'podcast', icon: '🎙️', title: 'PDF to Podcast', desc: 'Convert documents into listenable MP3 audio with accent selection.' },
  { id: 'number', icon: '🔢', title: 'Page Numbers', desc: 'Add customizable page numbers in 6 positions, formats & font sizes.' },
  { id: 'protect', icon: '🔒', title: 'Protect PDF', desc: '128-bit password encryption with print & copy permission controls.' },
  { id: 'unlock', icon: '🔓', title: 'Unlock PDF', desc: 'Remove PDF password restrictions cleanly and instantly.' },
  { id: 'repair', icon: '🛠️', title: 'Repair PDF', desc: 'Rebuild damaged or corrupted PDF cross-reference tables.' }
]

function App() {
  const [activeTab, setActiveTab] = useState('home')
  const [file, setFile] = useState(null)
  const [files, setFiles] = useState([])
  const [status, setStatus] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [result, setResult] = useState(null)
  const abortCtrlRef = useRef(null)

  // Compress state
  const [compressionLevel, setCompressionLevel] = useState('middle')
  const [targetSizeKB, setTargetSizeKB] = useState('500')

  // PDF to Image state
  const [imageFormat, setImageFormat] = useState('jpg')
  const [imageDpi, setImageDpi] = useState('150')

  // Split state
  const [splitMode, setSplitMode] = useState('visual') // visual | range | every_n | burst
  const [startPage, setStartPage] = useState('')
  const [endPage, setEndPage] = useState('')
  const [splitEveryN, setSplitEveryN] = useState('2')

  // Protect / Unlock state
  const [password, setPassword] = useState('')
  const [allowPrinting, setAllowPrinting] = useState(true)
  const [allowCopying, setAllowCopying] = useState(false)

  // Watermark state
  const [watermarkText, setWatermarkText] = useState('')
  const [watermarkImage, setWatermarkImage] = useState(null)
  const [watermarkPos, setWatermarkPos] = useState({ x: 50, y: 50 })
  const [watermarkRotation, setWatermarkRotation] = useState(-30)
  const [watermarkSize, setWatermarkSize] = useState(48)
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.35)
  const [watermarkColor, setWatermarkColor] = useState('#d92626')

  // Page Numbers state
  const [numPosition, setNumPosition] = useState('bottom-center')
  const [numStart, setNumStart] = useState('1')
  const [numFontSize, setNumFontSize] = useState('12')
  const [numFormat, setNumFormat] = useState('page_x_of_y')

  // Smart Crop state
  const [cropPadding, setCropPadding] = useState('10')

  // E-Signature state
  const [signatureDataUrl, setSignatureDataUrl] = useState('')
  const [sigPage, setSigPage] = useState(1)
  const [sigPos, setSigPos] = useState({ x: 75, y: 82 })
  const [sigWidthPct, setSigWidthPct] = useState(25)

  // Super Editor States
  const [doCompress, setDoCompress] = useState(false)
  const [doWatermark, setDoWatermark] = useState(false)
  const [doNumbering, setDoNumbering] = useState(false)
  const [doProtect, setDoProtect] = useState(false)

  // Lazy PDF Document & Visual Organizer State (handles 10,000+ pages!)
  const [pdfDoc, setPdfDoc] = useState(null)
  const [pageOrder, setPageOrder] = useState([]) // [1, 2, 3, ...]
  const [selectedPages, setSelectedPages] = useState([])
  const [deletedPages, setDeletedPages] = useState([])
  const [pageRotations, setPageRotations] = useState({}) // { pageNum: 90 | 180 | 270 }
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [draggedItemIndex, setDraggedItemIndex] = useState(null)
  const [dragOverItemIndex, setDragOverItemIndex] = useState(null)
  const [dragActive, setDragActive] = useState(false)

  // Redact multi-box state
  const [redactBoxes, setRedactBoxes] = useState([])

  // Podcast & OCR state
  const [podcastLanguage, setPodcastLanguage] = useState('en-us')
  const [ocrLanguage, setOcrLanguage] = useState('eng')

  // Live elapsed timer during processing
  useEffect(() => {
    if (!isProcessing) return
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [isProcessing])

  const openTool = (tab) => {
    if (abortCtrlRef.current) abortCtrlRef.current.abort()
    setActiveTab(tab)
    setFile(null)
    setFiles([])
    setResult(null)
    setStatus('')
    setIsProcessing(false)
    setPdfDoc(null)
    setPageOrder([])
    setSelectedPages([])
    setDeletedPages([])
    setPageRotations({})
    setRedactBoxes([])
    setSignatureDataUrl('')
    setSigPage(1)
    setPassword('')
    setStartPage('')
    setEndPage('')
    setWatermarkText('')
    setWatermarkImage(null)
    setWatermarkPos({ x: 50, y: 50 })
    setDoCompress(false)
    setDoWatermark(false)
    setDoNumbering(false)
    setDoProtect(false)
    setIsFullscreen(false)
    setDragOverItemIndex(null)
  }

  const loadPdfDocument = async (pdfFile) => {
    if (!pdfFile) return
    try {
      setStatus('Loading PDF...')
      const arrayBuffer = await pdfFile.arrayBuffer()
      const loadedDoc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise
      setPdfDoc(loadedDoc)
      setPageOrder(Array.from({ length: loadedDoc.numPages }, (_, i) => i + 1))
      setStatus('')
    } catch (err) {
      console.error(err)
      setStatus('Error loading PDF preview: ' + (err.message || String(err)))
    }
  }

  const handleMultipleFilesUpload = async (newFilesList) => {
    if (!newFilesList || newFilesList.length === 0) return
    setStatus('Loading cover thumbnails...')
    const processedFiles = []

    for (const f of newFilesList) {
      try {
        const arrayBuffer = await f.arrayBuffer()
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise
        const page = await doc.getPage(1)
        const viewport = page.getViewport({ scale: 0.3 })
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
        processedFiles.push({
          id: Date.now() + Math.random(),
          file: f,
          name: f.name,
          pages: doc.numPages,
          thumbnail: canvas.toDataURL('image/jpeg', 0.75)
        })
      } catch (err) {
        console.error('Thumbnail error:', err)
        processedFiles.push({ id: Date.now() + Math.random(), file: f, name: f.name, pages: '?', thumbnail: null })
      }
    }

    setFiles((prev) => [...prev, ...processedFiles])
    setResult(null)
    setStatus('')
  }

  const handleSingleFileSelect = (selectedFile) => {
    if (!selectedFile) return
    setFile(selectedFile)
    setResult(null)
    setStatus('')
    setPdfDoc(null)
    setPageOrder([])
    setSelectedPages([])
    setDeletedPages([])
    setPageRotations({})
    setRedactBoxes([])
    setSigPage(1)

    const isPdf =
      selectedFile.type === 'application/pdf' ||
      selectedFile.name.toLowerCase().endsWith('.pdf')

    if (isPdf && ['split', 'watermark', 'redact', 'sign', 'super-editor'].includes(activeTab)) {
      loadPdfDocument(selectedFile)
    }
  }

  const handleDropEvent = (e) => {
    e.preventDefault()
    setDragActive(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (activeTab === 'combine') {
        handleMultipleFilesUpload(Array.from(e.dataTransfer.files))
      } else {
        handleSingleFileSelect(e.dataTransfer.files[0])
      }
    }
  }

  const togglePageSelection = (pageNum) => {
    setSelectedPages((prev) =>
      prev.includes(pageNum) ? prev.filter((p) => p !== pageNum) : [...prev, pageNum]
    )
  }

  const togglePageDelete = (pageNum) => {
    setDeletedPages((prev) =>
      prev.includes(pageNum) ? prev.filter((p) => p !== pageNum) : [...prev, pageNum]
    )
  }

  const rotatePage = (pageNum) => {
    setPageRotations((prev) => ({
      ...prev,
      [pageNum]: ((prev[pageNum] || 0) + 90) % 360
    }))
  }

  // Combine Drag & Drop
  const handleDragStart = (e, index) => {
    setDraggedItemIndex(index)
    e.dataTransfer.effectAllowed = 'move'
    e.target.style.opacity = '0.5'
  }
  const handleDrop = (e, index) => {
    e.preventDefault()
    setDragOverItemIndex(null)
    if (draggedItemIndex === null) return
    const newFiles = [...files]
    const [draggedItem] = newFiles.splice(draggedItemIndex, 1)
    newFiles.splice(index, 0, draggedItem)
    setFiles(newFiles)
    setDraggedItemIndex(null)
  }

  // Visual Page Drag & Drop
  const handlePageDragStart = (e, index) => {
    setDraggedItemIndex(index)
    e.dataTransfer.effectAllowed = 'move'
  }
  const handlePageDragOver = (e, index) => {
    e.preventDefault()
    if (draggedItemIndex !== index) setDragOverItemIndex(index)
  }
  const handlePageDrop = (e, index) => {
    e.preventDefault()
    setDragOverItemIndex(null)
    if (draggedItemIndex === null || draggedItemIndex === index) return
    const next = [...pageOrder]
    const [moved] = next.splice(draggedItemIndex, 1)
    next.splice(index, 0, moved)
    setPageOrder(next)
    setDraggedItemIndex(null)
  }

  const isPagesReordered = () => pageOrder.some((p, idx) => p !== idx + 1)
  const hasRotations = () => Object.values(pageRotations).some((deg) => deg !== 0)

  const handleCancel = () => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort()
      setIsProcessing(false)
      setStatus('Operation cancelled.')
    }
  }

  const handleSubmit = async () => {
    if (activeTab !== 'combine' && !file) return setStatus('Error: Please select a file first.')
    if (activeTab === 'combine' && files.length < 2) {
      return setStatus('Error: Please select at least 2 PDF files to combine.')
    }

    const formData = new FormData()
    let endpoint = ''

    try {
      if (activeTab === 'compress') {
        formData.append('pdfFile', file)
        formData.append('level', compressionLevel)
        if (compressionLevel === 'target') {
          formData.append('targetSizeKB', targetSizeKB)
        }
        endpoint = `${API_BASE}/api/compress-pdf`
      } else if (activeTab === 'combine') {
        files.forEach((f) => formData.append('pdfFiles', f.file))
        endpoint = `${API_BASE}/api/combine-pdf`
      } else if (activeTab === 'image') {
        formData.append('pdfFile', file)
        formData.append('format', imageFormat)
        formData.append('dpi', imageDpi)
        endpoint = `${API_BASE}/api/pdf-to-image`
      } else if (activeTab === 'ocr') {
        formData.append('document', file)
        formData.append('language', ocrLanguage)
        endpoint = `${API_BASE}/api/ocr`
      } else if (activeTab === 'crop') {
        formData.append('pdfFile', file)
        formData.append('padding', cropPadding)
        endpoint = `${API_BASE}/api/crop-pdf`
      } else if (activeTab === 'sign') {
        if (!signatureDataUrl) return setStatus('Error: Please draw or upload a signature first.')
        formData.append('pdfFile', file)
        formData.append('signatureDataUrl', signatureDataUrl)
        formData.append('pageNumber', sigPage)
        formData.append('sigX', sigPos.x)
        formData.append('sigY', sigPos.y)
        formData.append('sigW', sigWidthPct)
        formData.append('sigH', Math.round(sigWidthPct * 0.35))
        endpoint = `${API_BASE}/api/sign-pdf`
      } else if (activeTab === 'protect') {
        if (!password) return setStatus('Error: Please enter a password.')
        formData.append('pdfFile', file)
        formData.append('password', password)
        formData.append('allowPrinting', allowPrinting)
        formData.append('allowCopying', allowCopying)
        endpoint = `${API_BASE}/api/protect-pdf`
      } else if (activeTab === 'split') {
        formData.append('pdfFile', file)
        if (splitMode === 'burst' || splitMode === 'every_n') {
          formData.append('splitMode', splitMode)
          formData.append('splitEveryN', splitEveryN)
        } else if (splitMode === 'range') {
          if (!startPage || !endPage) return setStatus('Error: Enter Start and End page numbers.')
          formData.append('startPage', startPage)
          formData.append('endPage', endPage)
        } else {
          if (hasRotations()) formData.append('rotations', JSON.stringify(pageRotations))
          if (selectedPages.length > 0) {
            const orderedSelected = pageOrder.filter(
              (p) => selectedPages.includes(p) && !deletedPages.includes(p)
            )
            if (orderedSelected.length === 0) return setStatus('Error: No valid pages selected.')
            formData.append('specificPages', orderedSelected.join(','))
          } else if (deletedPages.length > 0 || isPagesReordered() || hasRotations()) {
            const keepPages = pageOrder.filter((p) => !deletedPages.includes(p))
            if (keepPages.length === 0) return setStatus('Error: At least one page must remain.')
            formData.append('specificPages', keepPages.join(','))
          } else {
            return setStatus('Error: Select, rotate, reorder, or delete pages — or choose another split mode.')
          }
        }
        endpoint = `${API_BASE}/api/split-pdf`
      } else if (activeTab === 'watermark') {
        if (!watermarkText.trim() && !watermarkImage) {
          return setStatus('Error: Please enter watermark text or upload a logo image.')
        }
        formData.append('pdfFile', file)
        if (watermarkImage) formData.append('watermarkImage', watermarkImage)
        else formData.append('watermarkText', watermarkText)
        formData.append('watermarkX', watermarkPos.x)
        formData.append('watermarkY', watermarkPos.y)
        formData.append('rotation', watermarkRotation)
        formData.append('fontSize', watermarkSize)
        formData.append('opacity', watermarkOpacity)
        formData.append('color', watermarkColor)
        endpoint = `${API_BASE}/api/watermark-pdf`
      } else if (activeTab === 'redact') {
        if (redactBoxes.length === 0) {
          return setStatus('Error: Please draw at least one redaction box on the preview.')
        }
        formData.append('pdfFile', file)
        formData.append('boxes', JSON.stringify(redactBoxes))
        endpoint = `${API_BASE}/api/redact-pdf`
      } else if (activeTab === 'number') {
        formData.append('pdfFile', file)
        formData.append('position', numPosition)
        formData.append('startNumber', numStart)
        formData.append('fontSize', numFontSize)
        formData.append('format', numFormat)
        endpoint = `${API_BASE}/api/number-pdf`
      } else if (activeTab === 'unlock') {
        if (!password) return setStatus('Error: Please enter the PDF password.')
        formData.append('pdfFile', file)
        formData.append('password', password)
        endpoint = `${API_BASE}/api/unlock-pdf`
      } else if (activeTab === 'repair') {
        formData.append('pdfFile', file)
        endpoint = `${API_BASE}/api/repair-pdf`
      } else if (activeTab === 'podcast') {
        formData.append('pdfFile', file)
        formData.append('language', podcastLanguage)
        endpoint = `${API_BASE}/api/podcast-pdf`
      } else if (activeTab === 'super-editor') {
        formData.append('pdfFile', file)
        if (deletedPages.length > 0 || isPagesReordered()) {
          const keepPages = pageOrder.filter((p) => !deletedPages.includes(p))
          if (keepPages.length === 0) return setStatus('Error: At least one page must remain.')
          formData.append('specificPages', keepPages.join(','))
        }
        if (hasRotations()) formData.append('rotations', JSON.stringify(pageRotations))
        formData.append('doCompress', doCompress)
        if (doCompress) {
          formData.append('compressionLevel', compressionLevel)
          if (compressionLevel === 'target') {
            formData.append('targetSizeKB', targetSizeKB)
          }
        }
        formData.append('doWatermark', doWatermark)
        formData.append('watermarkText', watermarkText)
        formData.append('doNumbering', doNumbering)
        formData.append('doProtect', doProtect)
        formData.append('password', password)
        endpoint = `${API_BASE}/api/super-editor`
      }

      const controller = new AbortController()
      abortCtrlRef.current = controller
      setElapsedSec(0)
      setIsProcessing(true)
      setStatus('')
      setResult(null)

      const response = await axios.post(endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: controller.signal
      })

      if (response.data?.targetMet === false) {
        setStatus('Warning: Target size could not be reached — delivered smallest possible file.')
      } else {
        setStatus('Success!')
      }
      setResult(response.data)
    } catch (error) {
      if (axios.isCancel(error) || error.name === 'CanceledError') {
        setStatus('Operation cancelled.')
      } else {
        console.error(error)
        setStatus('Error: ' + (error.response?.data?.error || error.message))
      }
    } finally {
      setIsProcessing(false)
      abortCtrlRef.current = null
    }
  }

  const activeToolMeta = TOOLS.find((t) => t.id === activeTab)

  return (
    <>
      <nav className="navbar">
        <div className="brand" onClick={() => openTool('home')} style={{ cursor: 'pointer' }}>
          Extreme<span>PDF</span>
          <span className="pro-badge">PRO</span>
        </div>
        <div style={{ color: '#64748b', fontWeight: '500', fontSize: '0.95rem' }}>
          100% Local &amp; Private • Zero Limits • 15 Power Tools
        </div>
      </nav>

      {activeTab === 'home' ? (
        <div className="hero">
          <h1>Every PDF power tool — 100% Private &amp; Offline</h1>
          <p>
            No upload limits, no paywalls, no cloud leaks. Organize 10,000+ page PDFs, target-size compress,
            true redact, e-sign, auto-crop, and OCR locally.
          </p>
          <div className="tools-grid">
            {TOOLS.map((tool) => (
              <div
                key={tool.id}
                className={`tool-card ${tool.featured ? 'super-editor' : ''}`}
                onClick={() => openTool(tool.id)}
              >
                <div className="tool-icon">{tool.icon}</div>
                <h3>{tool.title}</h3>
                <p>{tool.desc}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="workspace">
          <button className="back-btn" onClick={() => openTool('home')}>
            ← Back to All Tools
          </button>

          <h2 style={{ marginBottom: '1.25rem', color: 'var(--text-main)' }}>
            {activeToolMeta ? `${activeToolMeta.icon} ${activeToolMeta.title}` : activeTab}
          </h2>

          <div className="file-drop-area">
            <label
              htmlFor="file-upload"
              className="upload-box"
              onDragOver={(e) => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDropEvent}
              style={{
                border: dragActive ? '2px dashed #3b82f6' : '2px dashed #cbd5e1',
                display: 'block',
                cursor: 'pointer'
              }}
            >
              <div className="upload-icon">📄</div>
              <h3>
                {activeTab === 'combine'
                  ? 'Add PDF Files'
                  : activeTab === 'ocr'
                    ? 'Select PDF or Image file'
                    : 'Select PDF file'}
              </h3>
              <p className="file-name">
                {file
                  ? `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)${pdfDoc ? ` • ${pdfDoc.numPages} pages` : ''}`
                  : files.length > 0
                    ? `${files.length} files selected (click or drop to add more)`
                    : 'Click to browse or drag & drop here'}
              </p>
            </label>

            <input
              type="file"
              multiple={activeTab === 'combine'}
              accept={activeTab === 'ocr' ? '.pdf,image/*' : '.pdf'}
              onChange={(e) => {
                const picked = e.target.files
                if (!picked || picked.length === 0) return
                if (activeTab === 'combine') {
                  handleMultipleFilesUpload(Array.from(picked))
                } else {
                  handleSingleFileSelect(picked[0])
                }
                e.target.value = ''
              }}
              style={{ display: 'none' }}
              id="file-upload"
            />
          </div>

          {/* SUPER EDITOR */}
          {activeTab === 'super-editor' && file && (
            <div className="options-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h3 style={{ color: '#333', margin: 0 }}>
                  Visual Organizer ({pageOrder.length} Pages • Drag, ↻ Rotate, 🗑 Delete)
                </h3>
                <button
                  type="button"
                  onClick={() => setIsFullscreen(!isFullscreen)}
                  style={{ background: '#3b82f6', color: 'white', border: 'none', padding: '0.5rem 1rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
                >
                  {isFullscreen ? 'Close Fullscreen' : '⛶ Fullscreen Mode'}
                </button>
              </div>

              {pdfDoc && pageOrder.length > 0 && (
                <div className={isFullscreen ? 'fullscreen-grid-overlay' : 'thumbnail-grid-box'}>
                  {isFullscreen && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                      <h2 style={{ margin: 0 }}>Organize PDF ({pageOrder.length} Pages — Lazy Rendered)</h2>
                      <button
                        type="button"
                        onClick={() => setIsFullscreen(false)}
                        style={{ background: '#ef4444', color: 'white', border: 'none', padding: '0.5rem 1rem', borderRadius: '6px', cursor: 'pointer', fontSize: '1rem', fontWeight: 'bold' }}
                      >
                        ✕ Close
                      </button>
                    </div>
                  )}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isFullscreen
                        ? 'repeat(auto-fill, minmax(150px, 1fr))'
                        : 'repeat(auto-fill, minmax(110px, 1fr))',
                      gap: isFullscreen ? '18px' : '12px'
                    }}
                  >
                    {pageOrder.map((pageNum, idx) => (
                      <LazyPageThumbnail
                        key={`se-${pageNum}`}
                        pdfDoc={pdfDoc}
                        pageNum={pageNum}
                        idx={idx}
                        rotation={pageRotations[pageNum] || 0}
                        isDeleted={deletedPages.includes(pageNum)}
                        isDragOver={dragOverItemIndex === idx}
                        isFullscreen={isFullscreen}
                        onDelete={togglePageDelete}
                        onRotate={rotatePage}
                        onDragStart={handlePageDragStart}
                        onDragOver={handlePageDragOver}
                        onDragLeave={() => setDragOverItemIndex(null)}
                        onDrop={handlePageDrop}
                        onDragEnd={(e) => {
                          e.target.style.opacity = '1'
                          setDragOverItemIndex(null)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              <h3 style={{ margin: '1.25rem 0 0.75rem', color: '#333' }}>Pipeline Actions:</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={doCompress} onChange={(e) => setDoCompress(e.target.checked)} />
                    Compress PDF
                  </label>
                  {doCompress && (
                    <div style={{ marginLeft: '1.75rem', marginTop: '0.5rem' }}>
                      <select value={compressionLevel} onChange={(e) => setCompressionLevel(e.target.value)}>
                        <option value="target">🎯 Target File Size (Auto-optimize to hit exact KB limit)</option>
                        <option value="extreme">Extreme Compression (36 DPI - Max compression)</option>
                        <option value="very_high_1">Very High 1 (48 DPI)</option>
                        <option value="very_high_2">Very High 2 (60 DPI)</option>
                        <option value="high">High Compression (72 DPI - Standard hard compression)</option>
                        <option value="middle">Recommended (150 DPI - Best quality/size balance)</option>
                        <option value="low">Less Compression (300 DPI - Print quality)</option>
                        <option value="rasterize">Advanced Rasterize (Flatten PDF to JPEGs)</option>
                      </select>
                      {compressionLevel === 'target' && (
                        <input
                          type="number"
                          min="10"
                          placeholder="Target max size in KB (e.g. 500)"
                          value={targetSizeKB}
                          onChange={(e) => setTargetSizeKB(e.target.value)}
                          className="text-input"
                          style={{ marginTop: '0.4rem' }}
                        />
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={doWatermark} onChange={(e) => setDoWatermark(e.target.checked)} />
                    Add Diagonal Watermark
                  </label>
                  {doWatermark && (
                    <input
                      type="text"
                      placeholder="Enter watermark text..."
                      value={watermarkText}
                      onChange={(e) => setWatermarkText(e.target.value)}
                      className="text-input"
                      style={{ marginTop: '0.5rem' }}
                    />
                  )}
                </div>

                <label className="checkbox-row">
                  <input type="checkbox" checked={doNumbering} onChange={(e) => setDoNumbering(e.target.checked)} />
                  Add Page Numbers
                </label>

                <div>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={doProtect} onChange={(e) => setDoProtect(e.target.checked)} />
                    Protect PDF with Password
                  </label>
                  {doProtect && (
                    <input
                      type="password"
                      placeholder="Set password..."
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="text-input"
                      style={{ marginTop: '0.5rem' }}
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* COMBINE */}
          {activeTab === 'combine' && files.length > 0 && (
            <div className="options-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h3 style={{ margin: 0 }}>Combine Order (Drag to Reorder)</h3>
                <label
                  htmlFor="file-upload"
                  style={{ background: '#3b82f6', color: 'white', padding: '0.5rem 1rem', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9rem' }}
                >
                  + Add More PDFs
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '14px' }}>
                {files.map((f, index) => (
                  <div
                    key={f.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragOver={(e) => handlePageDragOver(e, index)}
                    onDragLeave={() => setDragOverItemIndex(null)}
                    onDrop={(e) => handleDrop(e, index)}
                    onDragEnd={(e) => {
                      e.target.style.opacity = '1'
                      setDragOverItemIndex(null)
                    }}
                    style={{
                      cursor: 'grab',
                      border: dragOverItemIndex === index ? '3px solid #3b82f6' : '1px solid #cbd5e1',
                      borderRadius: '8px',
                      padding: '10px',
                      backgroundColor: dragOverItemIndex === index ? '#e0f2fe' : 'white',
                      transform: dragOverItemIndex === index ? 'scale(1.04)' : 'none',
                      transition: 'all 0.12s ease',
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center'
                    }}
                  >
                    <div
                      onClick={(e) => {
                        e.stopPropagation()
                        setFiles(files.filter((_, i) => i !== index))
                      }}
                      style={{
                        position: 'absolute',
                        top: '-8px',
                        right: '-8px',
                        backgroundColor: '#ef4444',
                        color: 'white',
                        borderRadius: '50%',
                        width: '24px',
                        height: '24px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        zIndex: 3
                      }}
                      title="Remove File"
                    >
                      ✕
                    </div>
                    {f.thumbnail ? (
                      <img src={f.thumbnail} alt={f.name} style={{ width: '100%', border: '1px solid #eee', marginBottom: '8px', pointerEvents: 'none' }} />
                    ) : (
                      <div style={{ width: '100%', aspectRatio: '1/1.35', backgroundColor: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '8px' }}>
                        📄
                      </div>
                    )}
                    <span style={{ fontSize: '0.8rem', wordBreak: 'break-all', textAlign: 'center' }}>{f.name}</span>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                      #{index + 1} • {f.pages} pg
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* COMPRESS */}
          {activeTab === 'compress' && file && (
            <div className="options-panel">
              <label style={{ fontWeight: '600', color: '#333' }}>Compression Mode</label>
              <select value={compressionLevel} onChange={(e) => setCompressionLevel(e.target.value)}>
                <option value="target">🎯 Target File Size (Auto-optimize to hit exact KB limit)</option>
                <option value="extreme">Extreme Compression (36 DPI - Max compression)</option>
                <option value="very_high_1">Very High 1 (48 DPI)</option>
                <option value="very_high_2">Very High 2 (60 DPI)</option>
                <option value="high">High Compression (72 DPI - Standard hard compression)</option>
                <option value="middle">Recommended (150 DPI - Best quality/size balance)</option>
                <option value="low">Less Compression (300 DPI - Print quality)</option>
                <option value="rasterize">Advanced Rasterize (Flatten PDF to JPEGs)</option>
              </select>

              {compressionLevel === 'target' && (
                <div style={{ marginTop: '1rem' }}>
                  <label style={{ fontWeight: '600', color: '#333' }}>Target Maximum Size (KB)</label>
                  <input
                    type="number"
                    min="20"
                    placeholder="e.g. 500 for 500 KB (2000 for 2 MB)"
                    value={targetSizeKB}
                    onChange={(e) => setTargetSizeKB(e.target.value)}
                    className="text-input"
                    style={{ marginTop: '0.4rem' }}
                  />
                  <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.35rem' }}>
                    Automatically searches DPI &amp; quality presets to fit under {targetSizeKB || 0} KB ({((Number(targetSizeKB) || 0) / 1024).toFixed(2)} MB).
                  </p>
                </div>
              )}
            </div>
          )}

          {/* PDF TO IMAGE */}
          {activeTab === 'image' && file && (
            <div className="options-panel">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Output Format</label>
                  <select value={imageFormat} onChange={(e) => setImageFormat(e.target.value)}>
                    <option value="jpg">JPG (Smaller size)</option>
                    <option value="png">PNG (Lossless sharp text)</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Resolution (DPI)</label>
                  <select value={imageDpi} onChange={(e) => setImageDpi(e.target.value)}>
                    <option value="72">72 DPI (Web / Fast)</option>
                    <option value="150">150 DPI (Standard HD)</option>
                    <option value="300">300 DPI (Ultra-Sharp Print)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* SMART AUTO-CROP */}
          {activeTab === 'crop' && file && (
            <div className="options-panel">
              <h3 style={{ marginBottom: '0.5rem', color: '#333' }}>Smart Auto-Margin Cropping 📐</h3>
              <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '1rem' }}>
                Automatically scans every page&apos;s true ink bounding box via Ghostscript and trims excess white margins.
              </p>
              <label style={{ fontWeight: '600', color: '#333' }}>Breathing Padding Around Content: {cropPadding} pt</label>
              <input
                type="range"
                min="0"
                max="48"
                value={cropPadding}
                onChange={(e) => setCropPadding(e.target.value)}
                style={{ width: '100%', marginTop: '0.5rem' }}
              />
            </div>
          )}

          {/* E-SIGN */}
          {activeTab === 'sign' && file && pdfDoc && (
            <SignatureCanvas
              pdfDoc={pdfDoc}
              totalPages={pdfDoc.numPages}
              signatureDataUrl={signatureDataUrl}
              setSignatureDataUrl={setSignatureDataUrl}
              sigPage={sigPage}
              setSigPage={setSigPage}
              sigPos={sigPos}
              setSigPos={setSigPos}
              sigWidthPct={sigWidthPct}
              setSigWidthPct={setSigWidthPct}
            />
          )}

          {/* REDACT */}
          {activeTab === 'redact' && file && pdfDoc && (
            <RedactCanvas
              pdfDoc={pdfDoc}
              totalPages={pdfDoc.numPages}
              boxes={redactBoxes}
              setBoxes={setRedactBoxes}
            />
          )}

          {/* WATERMARK */}
          {activeTab === 'watermark' && file && pdfDoc && (
            <WatermarkCanvas
              pdfDoc={pdfDoc}
              watermarkText={watermarkText}
              setWatermarkText={setWatermarkText}
              watermarkImage={watermarkImage}
              setWatermarkImage={setWatermarkImage}
              watermarkPos={watermarkPos}
              setWatermarkPos={setWatermarkPos}
              rotation={watermarkRotation}
              setRotation={setWatermarkRotation}
              fontSize={watermarkSize}
              setFontSize={setWatermarkSize}
              opacity={watermarkOpacity}
              setOpacity={setWatermarkOpacity}
              color={watermarkColor}
              setColor={setWatermarkColor}
            />
          )}

          {/* SPLIT */}
          {activeTab === 'split' && file && (
            <div className="options-panel">
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
                {[
                  { id: 'visual', label: 'Visual Select / Rotate' },
                  { id: 'range', label: 'Page Range' },
                  { id: 'every_n', label: 'Split Every N Pages (ZIP)' },
                  { id: 'burst', label: 'Burst All 1-Page PDFs (ZIP)' }
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSplitMode(m.id)}
                    className={splitMode === m.id ? 'mode-pill active' : 'mode-pill'}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {splitMode === 'visual' && pdfDoc && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <p style={{ fontWeight: '600', color: '#333', margin: 0 }}>
                      Click to select • Drag to reorder • ↻ Rotate • 🗑 Exclude
                    </p>
                    {selectedPages.length > 0 && (
                      <span style={{ color: '#e5322d', fontSize: '0.9rem', fontWeight: '600' }}>
                        {selectedPages.length} selected{' '}
                        <button type="button" onClick={() => setSelectedPages([])} className="btn-secondary" style={{ marginLeft: '0.4rem' }}>
                          Clear
                        </button>
                      </span>
                    )}
                  </div>
                  <div className="thumbnail-grid-box">
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '12px' }}>
                      {pageOrder.map((pageNum, idx) => (
                        <LazyPageThumbnail
                          key={`sp-${pageNum}`}
                          pdfDoc={pdfDoc}
                          pageNum={pageNum}
                          idx={idx}
                          rotation={pageRotations[pageNum] || 0}
                          selectable
                          isSelected={selectedPages.includes(pageNum)}
                          isDeleted={deletedPages.includes(pageNum)}
                          isDragOver={dragOverItemIndex === idx}
                          onSelect={togglePageSelection}
                          onDelete={togglePageDelete}
                          onRotate={rotatePage}
                          onDragStart={handlePageDragStart}
                          onDragOver={handlePageDragOver}
                          onDragLeave={() => setDragOverItemIndex(null)}
                          onDrop={handlePageDrop}
                          onDragEnd={(e) => {
                            e.target.style.opacity = '1'
                            setDragOverItemIndex(null)
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {splitMode === 'range' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ fontWeight: '600', color: '#333' }}>Start Page</label>
                    <input type="number" min="1" placeholder="e.g. 1" value={startPage} onChange={(e) => setStartPage(e.target.value)} className="text-input" style={{ marginTop: '0.4rem' }} />
                  </div>
                  <div>
                    <label style={{ fontWeight: '600', color: '#333' }}>End Page</label>
                    <input type="number" min="1" placeholder="e.g. 5" value={endPage} onChange={(e) => setEndPage(e.target.value)} className="text-input" style={{ marginTop: '0.4rem' }} />
                  </div>
                </div>
              )}

              {splitMode === 'every_n' && (
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Split every N pages into separate PDFs (downloaded as ZIP)</label>
                  <input type="number" min="1" value={splitEveryN} onChange={(e) => setSplitEveryN(e.target.value)} className="text-input" style={{ marginTop: '0.4rem' }} />
                </div>
              )}

              {splitMode === 'burst' && (
                <p style={{ color: '#475569', fontSize: '0.95rem' }}>
                  Every single page will be extracted into its own standalone PDF file and bundled into a single <strong>.ZIP</strong> download.
                </p>
              )}
            </div>
          )}

          {/* PAGE NUMBERS */}
          {activeTab === 'number' && file && (
            <div className="options-panel">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Position</label>
                  <select value={numPosition} onChange={(e) => setNumPosition(e.target.value)}>
                    <option value="bottom-center">Bottom Center</option>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="top-center">Top Center</option>
                    <option value="top-right">Top Right</option>
                    <option value="top-left">Top Left</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Format</label>
                  <select value={numFormat} onChange={(e) => setNumFormat(e.target.value)}>
                    <option value="page_x_of_y">Page 1 of 10</option>
                    <option value="x_slash_y">1 / 10</option>
                    <option value="x_only">1</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Starting Number</label>
                  <input type="number" min="1" value={numStart} onChange={(e) => setNumStart(e.target.value)} className="text-input" style={{ marginTop: '0.4rem' }} />
                </div>
                <div>
                  <label style={{ fontWeight: '600', color: '#333' }}>Font Size (pt)</label>
                  <input type="number" min="8" max="28" value={numFontSize} onChange={(e) => setNumFontSize(e.target.value)} className="text-input" style={{ marginTop: '0.4rem' }} />
                </div>
              </div>
            </div>
          )}

          {/* PROTECT */}
          {activeTab === 'protect' && file && (
            <div className="options-panel">
              <label style={{ fontWeight: '600', color: '#333' }}>Set Password (128-bit Encryption)</label>
              <input
                type="password"
                placeholder="Enter strong password..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="text-input"
                style={{ marginTop: '0.5rem', marginBottom: '1rem' }}
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <label className="checkbox-row">
                  <input type="checkbox" checked={allowPrinting} onChange={(e) => setAllowPrinting(e.target.checked)} />
                  Allow Printing
                </label>
                <label className="checkbox-row">
                  <input type="checkbox" checked={allowCopying} onChange={(e) => setAllowCopying(e.target.checked)} />
                  Allow Copying Text &amp; Images
                </label>
              </div>
            </div>
          )}

          {/* UNLOCK */}
          {activeTab === 'unlock' && file && (
            <div className="options-panel">
              <label style={{ fontWeight: '600', color: '#333' }}>Original Password to Unlock</label>
              <input
                type="password"
                placeholder="Enter password..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="text-input"
                style={{ marginTop: '0.5rem' }}
              />
            </div>
          )}

          {/* OCR */}
          {activeTab === 'ocr' && file && (
            <div className="options-panel">
              <h3 style={{ marginBottom: '0.5rem', color: '#333', fontWeight: 'bold' }}>Multi-Lingual OCR 🔍</h3>
              <p style={{ color: '#64748b', fontSize: '0.9rem', marginBottom: '1rem' }}>
                Works on both images and scanned PDFs (up to 20 pages) and outputs a fully searchable PDF.
              </p>
              <label style={{ fontWeight: '600', color: '#333' }}>Document Language</label>
              <select value={ocrLanguage} onChange={(e) => setOcrLanguage(e.target.value)}>
                <option value="eng">English</option>
                <option value="hin">Hindi</option>
                <option value="fra">French</option>
                <option value="spa">Spanish</option>
                <option value="deu">German</option>
                <option value="ita">Italian</option>
                <option value="por">Portuguese</option>
                <option value="chi_sim">Chinese (Simplified)</option>
                <option value="jpn">Japanese</option>
                <option value="kor">Korean</option>
                <option value="rus">Russian</option>
                <option value="ara">Arabic</option>
              </select>
            </div>
          )}

          {/* PODCAST */}
          {activeTab === 'podcast' && file && (
            <div className="options-panel">
              <h3 style={{ marginBottom: '0.5rem', color: '#333', fontWeight: 'bold' }}>PDF to Audio Podcast 🎙️</h3>
              <label style={{ fontWeight: '600', color: '#333' }}>Select Accent / Language</label>
              <select value={podcastLanguage} onChange={(e) => setPodcastLanguage(e.target.value)}>
                <option value="en-us">English (US)</option>
                <option value="en-uk">English (UK)</option>
                <option value="en-au">English (Australia)</option>
                <option value="en">English (Standard)</option>
                <option value="hi">Hindi</option>
                <option value="fr">French</option>
                <option value="es">Spanish</option>
                <option value="de">German</option>
                <option value="it">Italian</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
              </select>
            </div>
          )}

          {/* SUBMIT / SPINNER + CANCEL */}
          <div style={{ textAlign: 'center', marginTop: '1.5rem' }}>
            {!isProcessing ? (
              <button className="btn-primary" onClick={handleSubmit}>
                Process {activeTab === 'combine' ? 'Files' : 'PDF'}
              </button>
            ) : (
              <div className="processing-banner">
                <div className="spinner" />
                <span>Processing... ({elapsedSec}s)</span>
                <button type="button" onClick={handleCancel} className="btn-cancel">
                  Cancel
                </button>
              </div>
            )}
          </div>

          {status && !isProcessing && (
            <div
              style={{
                marginTop: '1.5rem',
                padding: '1rem',
                borderRadius: '8px',
                backgroundColor: status.includes('Error')
                  ? '#fee2e2'
                  : status.includes('Warning')
                    ? '#fef3c7'
                    : '#dcfce7',
                color: status.includes('Error')
                  ? '#991b1b'
                  : status.includes('Warning')
                    ? '#92400e'
                    : '#166534',
                textAlign: 'center',
                fontWeight: '500'
              }}
            >
              {status}
            </div>
          )}

          {/* RESULTS */}
          {result && (
            <div className="result-card">
              <h3 style={{ marginBottom: '1rem', color: '#1e293b' }}>{result.message}</h3>

              {result.text && (
                <textarea
                  readOnly
                  value={result.text}
                  style={{ width: '100%', height: '220px', padding: '1rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontFamily: 'monospace' }}
                />
              )}

              {result.file && (
                <div style={{ marginTop: '1.25rem' }}>
                  {result.originalSize && result.compressedSize && (
                    <div style={{ marginBottom: '1rem', textAlign: 'left', background: '#fff', border: '1px solid #e2e8f0', padding: '1rem', borderRadius: '8px' }}>
                      <p style={{ margin: '0.4rem 0' }}>
                        📦 <strong>Original Size:</strong> {(result.originalSize / 1024 / 1024).toFixed(2)} MB ({Math.round(result.originalSize / 1024)} KB)
                      </p>
                      <p style={{ margin: '0.4rem 0', color: '#047857' }}>
                        🚀 <strong>Compressed Size:</strong> {(result.compressedSize / 1024 / 1024).toFixed(2)} MB ({Math.round(result.compressedSize / 1024)} KB)
                      </p>
                      <p style={{ margin: '0.4rem 0', color: '#e5322d' }}>
                        📉 <strong>Saved:</strong>{' '}
                        {(((result.originalSize - result.compressedSize) / result.originalSize) * 100).toFixed(1)}%
                      </p>
                    </div>
                  )}

                  {result.file.toLowerCase().endsWith('.mp3') && (
                    <div style={{ marginBottom: '1rem' }}>
                      <audio controls src={`${API_BASE}/uploads/${encodeURIComponent(result.file)}`} style={{ width: '100%' }} />
                    </div>
                  )}

                  <a
                    href={`${API_BASE}/api/download/${encodeURIComponent(result.file)}`}
                    className="btn-primary"
                    style={{ display: 'inline-block', backgroundColor: '#16a34a', textDecoration: 'none' }}
                  >
                    ⬇ Download Output File
                  </a>
                </div>
              )}

              {result.zipFile && (
                <div style={{ marginTop: '1rem', marginBottom: '1.25rem' }}>
                  <a
                    href={`${API_BASE}/api/download/${encodeURIComponent(result.zipFile)}`}
                    className="btn-primary"
                    style={{ display: 'inline-block', backgroundColor: '#2563eb', textDecoration: 'none', marginTop: 0 }}
                  >
                    📦 Download All Pages as ZIP
                  </a>
                </div>
              )}

              {Array.isArray(result.files) && result.files.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
                  {result.files.map((fname, idx) => (
                    <div
                      key={fname}
                      style={{
                        background: '#fff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        padding: '0.75rem',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.5rem'
                      }}
                    >
                      <img
                        src={`${API_BASE}/uploads/${encodeURIComponent(fname)}`}
                        alt={`Page ${idx + 1}`}
                        style={{ width: '100%', borderRadius: '4px', border: '1px solid #eee' }}
                      />
                      <span style={{ fontSize: '0.85rem', fontWeight: '600' }}>Page {idx + 1}</span>
                      <a
                        href={`${API_BASE}/api/download/${encodeURIComponent(fname)}`}
                        style={{
                          backgroundColor: '#16a34a',
                          color: 'white',
                          padding: '0.4rem 0.8rem',
                          borderRadius: '6px',
                          textDecoration: 'none',
                          fontSize: '0.82rem',
                          fontWeight: '600'
                        }}
                      >
                        Download
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  )
}

export default App
