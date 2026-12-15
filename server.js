const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { PDFDocument, rgb, degrees, StandardFonts } = require('pdf-lib');
const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const pdfParse = require('pdf-parse');
const gTTS = require('gtts');
const archiver = require('archiver');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 5000;

// Auto-detect Ghostscript executable (env -> Windows Program Files -> PATH)
function detectGhostscriptPath() {
    if (process.env.GS_PATH && fs.existsSync(process.env.GS_PATH)) {
        return process.env.GS_PATH;
    }
    if (process.platform === 'win32') {
        const gsRoot = 'C:\\Program Files\\gs';
        if (fs.existsSync(gsRoot)) {
            const versions = fs.readdirSync(gsRoot).sort().reverse();
            for (const ver of versions) {
                const candidate = path.join(gsRoot, ver, 'bin', 'gswin64c.exe');
                if (fs.existsSync(candidate)) return candidate;
                const candidate32 = path.join(gsRoot, ver, 'bin', 'gswin32c.exe');
                if (fs.existsSync(candidate32)) return candidate32;
            }
        }
        return 'gswin64c.exe';
    }
    return 'gs';
}

const GS_PATH = detectGhostscriptPath();

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Setup storage for Multer
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}-${safeName}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 250 * 1024 * 1024 } // 250 MB per file
});

// Auto-cleanup uploads older than 1 hour (runs every 15 minutes)
const FILE_TTL_MS = 60 * 60 * 1000;
function cleanupOldUploads() {
    try {
        const now = Date.now();
        const files = fs.readdirSync(uploadDir);
        for (const f of files) {
            const fullPath = path.join(uploadDir, f);
            try {
                const stat = fs.statSync(fullPath);
                if (stat.isFile() && now - stat.mtimeMs > FILE_TTL_MS) {
                    fs.unlinkSync(fullPath);
                }
            } catch {
                // ignore individual file errors
            }
        }
    } catch (err) {
        console.error('Upload cleanup error:', err.message);
    }
}
cleanupOldUploads();
setInterval(cleanupOldUploads, 15 * 60 * 1000);

// --- HELPERS ---

function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (err) {
        console.error('Cleanup failed for', filePath, err.message);
    }
}

function runGhostscript(args) {
    return new Promise((resolve, reject) => {
        execFile(GS_PATH, args, { windowsHide: true, maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                error.stderr = stderr;
                return reject(error);
            }
            resolve({ stdout, stderr });
        });
    });
}

function createZipArchive(fileEntries, zipOutputPath) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(zipOutputPath);
        const archive = archiver('zip', { zlib: { level: 6 } });
        output.on('close', () => resolve(zipOutputPath));
        archive.on('error', reject);
        archive.pipe(output);
        for (const entry of fileEntries) {
            archive.file(entry.path, { name: entry.name });
        }
        archive.finalize();
    });
}

function parseSpecificPages(specificPagesStr, totalPages) {
    return specificPagesStr
        .split(',')
        .map((n) => parseInt(n.trim(), 10) - 1)
        .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < totalPages);
}

function hexToRgb(hex) {
    const clean = (hex || '#d92626').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return rgb(0.85, 0.15, 0.15);
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return rgb(r, g, b);
}

function applyRotations(pages, pageIds, rotationsObj) {
    if (!rotationsObj || typeof rotationsObj !== 'object') return;
    for (let i = 0; i < pages.length; i++) {
        const origId = pageIds ? pageIds[i] : i + 1;
        const extraDeg = parseInt(rotationsObj[String(origId)], 10) || 0;
        if (extraDeg !== 0) {
            const current = pages[i].getRotation().angle || 0;
            pages[i].setRotation(degrees((current + extraDeg) % 360));
        }
    }
}

function buildGsCompressArgs(preset, dpi, jpegQ) {
    return [
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.4',
        `-dPDFSETTINGS=${preset}`,
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        '-dSAFER',
        '-dDetectDuplicateImages=true',
        '-dCompressFonts=true',
        '-dSubsetFonts=true',
        '-dDownsampleColorImages=true',
        '-dDownsampleGrayImages=true',
        '-dDownsampleMonoImages=true',
        '-dColorImageDownsampleType=/Bicubic',
        `-dColorImageResolution=${dpi}`,
        '-dColorImageDownsampleThreshold=1.0',
        '-dGrayImageDownsampleType=/Bicubic',
        `-dGrayImageResolution=${dpi}`,
        '-dGrayImageDownsampleThreshold=1.0',
        '-dMonoImageDownsampleType=/Bicubic',
        `-dMonoImageResolution=${dpi}`,
        '-dMonoImageDownsampleThreshold=1.0',
        '-dAutoFilterColorImages=false',
        '-dColorImageFilter=/DCTEncode',
        '-dAutoFilterGrayImages=false',
        '-dGrayImageFilter=/DCTEncode',
        `-dJPEGQ=${jpegQ}`
    ];
}

const COMPRESS_LEVEL_MAP = {
    extreme: { preset: '/screen', dpi: 36, jpegQ: 25 },
    very_high_1: { preset: '/screen', dpi: 48, jpegQ: 32 },
    very_high_2: { preset: '/screen', dpi: 60, jpegQ: 40 },
    high: { preset: '/screen', dpi: 72, jpegQ: 50 },
    middle: { preset: '/ebook', dpi: 150, jpegQ: 70 },
    low: { preset: '/printer', dpi: 300, jpegQ: 85 }
};

async function rasterizeAndRebuildPdf(inputPath, outputPath, dpi, jpegQuality, tempFilesToClean, grayscale = false) {
    const prefix = `temp-rast-${Date.now()}-${Math.round(Math.random() * 1e5)}`;
    const tempPattern = path.join(uploadDir, `${prefix}-%04d.jpg`);

    await runGhostscript([
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        `-sDEVICE=${grayscale ? 'jpeggray' : 'jpeg'}`,
        `-r${dpi}`,
        `-dJPEGQ=${jpegQuality}`,
        `-sOutputFile=${tempPattern}`,
        inputPath
    ]);

    const newPdf = await PDFDocument.create();
    const generatedImages = fs
        .readdirSync(uploadDir)
        .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.jpg'))
        .sort();

    for (const imgName of generatedImages) {
        const imgPath = path.join(uploadDir, imgName);
        tempFilesToClean.push(imgPath);
        const imgBytes = fs.readFileSync(imgPath);
        const image = await newPdf.embedJpg(imgBytes);
        const page = newPdf.addPage([image.width, image.height]);
        page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    }

    fs.writeFileSync(outputPath, await newPdf.save());
    return fs.statSync(outputPath).size;
}

async function compressToTargetSize(inputPath, outputPath, targetKB, tempFilesToClean) {
    const targetBytes = Math.round(targetKB * 1024);

    // Step 1: Try aggressive Ghostscript vector/image presets from highest quality downward
    const presets = [
        { preset: '/ebook', dpi: 150, jpegQ: 70, label: '150 DPI' },
        { preset: '/screen', dpi: 96, jpegQ: 55, label: '96 DPI' },
        { preset: '/screen', dpi: 72, jpegQ: 45, label: '72 DPI' },
        { preset: '/screen', dpi: 48, jpegQ: 30, label: '48 DPI' },
        { preset: '/screen', dpi: 36, jpegQ: 22, label: '36 DPI' }
    ];

    let bestPath = null;
    let bestSize = Infinity;
    let bestLabel = '';

    for (const p of presets) {
        const candPath = path.join(uploadDir, `cand-${Date.now()}-${p.dpi}.pdf`);
        tempFilesToClean.push(candPath);
        await runGhostscript([
            ...buildGsCompressArgs(p.preset, p.dpi, p.jpegQ),
            `-sOutputFile=${candPath}`,
            inputPath
        ]);
        const sz = fs.statSync(candPath).size;
        if (sz < bestSize) {
            bestSize = sz;
            bestPath = candPath;
            bestLabel = p.label;
        }
        if (sz <= targetBytes) {
            fs.copyFileSync(candPath, outputPath);
            return { compressedSize: sz, label: p.label, targetMet: true };
        }
    }

    // Step 2: Still above target -> progressive rasterization including grayscale ultra-compact fallback
    const rastAttempts = [
        { dpi: 100, q: 35, gray: false, label: 'Rasterized 100 DPI' },
        { dpi: 72, q: 25, gray: false, label: 'Rasterized 72 DPI' },
        { dpi: 48, q: 18, gray: true, label: 'Grayscale 48 DPI' },
        { dpi: 36, q: 14, gray: true, label: 'Ultra-Compact Grayscale 36 DPI' }
    ];
    for (const attempt of rastAttempts) {
        const candPath = path.join(uploadDir, `cand-rast-${Date.now()}-${attempt.dpi}.pdf`);
        tempFilesToClean.push(candPath);
        const sz = await rasterizeAndRebuildPdf(inputPath, candPath, attempt.dpi, attempt.q, tempFilesToClean, attempt.gray);
        if (sz < bestSize) {
            bestSize = sz;
            bestPath = candPath;
            bestLabel = attempt.label;
        }
        if (sz <= targetBytes) {
            fs.copyFileSync(candPath, outputPath);
            return { compressedSize: sz, label: attempt.label, targetMet: true };
        }
    }

    fs.copyFileSync(bestPath, outputPath);
    return { compressedSize: bestSize, label: bestLabel, targetMet: false };
}

// --- ROUTES ---

app.get('/', (req, res) => {
    res.json({ message: 'Extreme PDF & Image Tool Backend is Running!', ghostscript: GS_PATH });
});

// Safe Download Route
app.get('/api/download/:filename', (req, res) => {
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.join(uploadDir, safeFilename);
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File not found or expired' });
    }
    res.download(filePath, safeFilename);
});

// PDF Compress Route (Supports 7 presets + Target File Size binary search)
app.post('/api/compress-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });

    const tempFilesToClean = [];
    try {
        const originalSize = req.file.size;
        const outputPath = path.join(uploadDir, `compressed-${Date.now()}.pdf`);
        const level = req.body.level || 'middle';

        if (level === 'target') {
            const targetKB = parseFloat(req.body.targetSizeKB);
            if (!targetKB || targetKB < 10) {
                return res.status(400).json({ error: 'Please enter a valid target size (minimum 10 KB).' });
            }

            const result = await compressToTargetSize(req.file.path, outputPath, targetKB, tempFilesToClean);
            return res.json({
                message: result.targetMet
                    ? `Compressed under ${targetKB} KB target (${result.label})`
                    : `Target of ${targetKB} KB could not be reached — delivered smallest possible size (${result.label})`,
                file: path.basename(outputPath),
                originalSize,
                compressedSize: result.compressedSize,
                targetMet: result.targetMet
            });
        }

        if (level === 'rasterize') {
            const compressedSize = await rasterizeAndRebuildPdf(req.file.path, outputPath, 150, 40, tempFilesToClean);
            return res.json({
                message: 'PDF converted to images & compressed',
                file: path.basename(outputPath),
                originalSize,
                compressedSize,
                targetMet: true
            });
        }

        const cfg = COMPRESS_LEVEL_MAP[level] || COMPRESS_LEVEL_MAP.middle;

        await runGhostscript([
            ...buildGsCompressArgs(cfg.preset, cfg.dpi, cfg.jpegQ),
            `-sOutputFile=${outputPath}`,
            req.file.path
        ]);

        const stat = fs.statSync(outputPath);
        res.json({
            message: `Extreme PDF compression complete (${cfg.dpi} DPI)`,
            file: path.basename(outputPath),
            originalSize,
            compressedSize: stat.size,
            targetMet: true
        });
    } catch (error) {
        console.error('PDF Compression Error:', error);
        res.status(500).json({ error: 'PDF compression failed' });
    } finally {
        safeUnlink(req.file.path);
        tempFilesToClean.forEach(safeUnlink);
    }
});

// PDF Combine Route
app.post('/api/combine-pdf', upload.array('pdfFiles', 100), async (req, res) => {
    if (!req.files || req.files.length < 2) {
        if (req.files) req.files.forEach((f) => safeUnlink(f.path));
        return res.status(400).json({ error: 'Please upload at least 2 PDF files to combine' });
    }
    try {
        const mergedPdf = await PDFDocument.create();
        for (const file of req.files) {
            const pdfBytes = fs.readFileSync(file.path);
            const pdf = await PDFDocument.load(pdfBytes);
            const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedPdfBytes = await mergedPdf.save();
        const outputPath = path.join(uploadDir, `combined-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, mergedPdfBytes);

        res.json({ message: 'PDFs combined successfully', file: path.basename(outputPath) });
    } catch (error) {
        console.error('PDF Combine Error:', error);
        res.status(500).json({ error: 'PDF combination failed' });
    } finally {
        req.files.forEach((f) => safeUnlink(f.path));
    }
});

// PDF to Image Route (JPG/PNG + DPI + ZIP bundle)
app.post('/api/pdf-to-image', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });
    const format = req.body.format === 'png' ? 'png' : 'jpg';
    const dpi = [72, 150, 300].includes(parseInt(req.body.dpi, 10)) ? parseInt(req.body.dpi, 10) : 150;
    const device = format === 'png' ? 'png16m' : 'jpeg';
    const prefix = `pdfimg-${Date.now()}`;
    const outputPattern = path.join(uploadDir, `${prefix}-page-%04d.${format}`);

    try {
        const args = ['-dNOPAUSE', '-dBATCH', '-dSAFER', `-sDEVICE=${device}`, `-r${dpi}`];
        if (format === 'jpg') args.push('-dJPEGQ=90');
        args.push(`-sOutputFile=${outputPattern}`, req.file.path);

        await runGhostscript(args);

        const generatedFiles = fs
            .readdirSync(uploadDir)
            .filter((f) => f.startsWith(`${prefix}-page-`) && f.endsWith(`.${format}`))
            .sort();

        if (generatedFiles.length === 0) {
            return res.status(500).json({ error: 'No images were generated from this PDF' });
        }

        let zipFile = null;
        if (generatedFiles.length > 1) {
            const zipFilename = `pdf-images-${Date.now()}.zip`;
            const zipPath = path.join(uploadDir, zipFilename);
            await createZipArchive(
                generatedFiles.map((fname, idx) => ({
                    path: path.join(uploadDir, fname),
                    name: `page-${String(idx + 1).padStart(3, '0')}.${format}`
                })),
                zipPath
            );
            zipFile = zipFilename;
        }

        res.json({
            message: `Converted ${generatedFiles.length} PDF page(s) to ${format.toUpperCase()} (${dpi} DPI)`,
            files: generatedFiles,
            zipFile
        });
    } catch (error) {
        console.error('PDF to Image Error:', error);
        res.status(500).json({ error: 'PDF to Image conversion failed' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF Protect Route (Granular permissions)
app.post('/api/protect-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const password = req.body.password;
    if (!password) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Password is required' });
    }

    const allowPrinting = req.body.allowPrinting !== 'false';
    const allowCopying = req.body.allowCopying !== 'false';

    // PDF 128-bit permission bitmask (signed 32-bit int):
    // Base -3904 = deny all; bit 3 (+4) + bit 12 (+2048) = high-res print; bit 5 (+16) = copy text
    let perms = -3904;
    if (allowPrinting) perms += 4 + 2048;
    if (allowCopying) perms += 16;

    const outputPath = path.join(uploadDir, `protected-${Date.now()}.pdf`);
    try {
        await runGhostscript([
            '-sDEVICE=pdfwrite',
            '-dCompatibilityLevel=1.4',
            '-dNOPAUSE',
            '-dQUIET',
            '-dBATCH',
            '-dSAFER',
            '-dEncryptionR=3',
            '-dKeyLength=128',
            `-dPermissions=${perms}`,
            `-sOwnerPassword=${password}`,
            `-sUserPassword=${password}`,
            `-sOutputFile=${outputPath}`,
            req.file.path
        ]);
        res.json({ message: 'PDF securely encrypted with 128-bit protection', file: path.basename(outputPath) });
    } catch (error) {
        console.error('Protect Error:', error);
        res.status(500).json({ error: 'Failed to protect PDF' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF Split Route (Visual select/reorder/rotate, Manual range, Split every N pages ZIP, Burst 1-page ZIP)
app.post('/api/split-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const { startPage, endPage, specificPages, splitMode, splitEveryN, rotations } = req.body;
    const tempFilesToClean = [];

    try {
        let rotationsObj = {};
        if (rotations) {
            try {
                rotationsObj = JSON.parse(rotations);
            } catch {
                rotationsObj = {};
            }
        }

        if (splitMode === 'burst' || splitMode === 'every_n') {
            const pdfBytes = fs.readFileSync(req.file.path);
            const pdfDoc = await PDFDocument.load(pdfBytes);
            const totalPages = pdfDoc.getPageCount();
            const chunkSize = splitMode === 'burst' ? 1 : Math.max(1, parseInt(splitEveryN, 10) || 1);

            const zipEntries = [];
            let partNum = 1;
            for (let startIdx = 0; startIdx < totalPages; startIdx += chunkSize) {
                const indices = [];
                for (let j = startIdx; j < Math.min(startIdx + chunkSize, totalPages); j++) {
                    indices.push(j);
                }
                const partDoc = await PDFDocument.create();
                const copied = await partDoc.copyPages(pdfDoc, indices);
                copied.forEach((p) => partDoc.addPage(p));
                const partPath = path.join(uploadDir, `temp-part-${Date.now()}-${partNum}.pdf`);
                tempFilesToClean.push(partPath);
                fs.writeFileSync(partPath, await partDoc.save());
                zipEntries.push({
                    path: partPath,
                    name:
                        chunkSize === 1
                            ? `page-${String(startIdx + 1).padStart(3, '0')}.pdf`
                            : `part-${String(partNum).padStart(2, '0')}-pages-${startIdx + 1}-${startIdx + indices.length}.pdf`
                });
                partNum++;
            }

            const zipFilename = `split-parts-${Date.now()}.zip`;
            const zipPath = path.join(uploadDir, zipFilename);
            await createZipArchive(zipEntries, zipPath);

            return res.json({
                message: `Split into ${zipEntries.length} separate PDF files (bundled as ZIP)`,
                file: zipFilename
            });
        }

        const outputPath = path.join(uploadDir, `split-${Date.now()}.pdf`);

        if (specificPages && specificPages.trim().length > 0) {
            const pdfBytes = fs.readFileSync(req.file.path);
            const pdfDoc = await PDFDocument.load(pdfBytes);
            const pagesToExtract = parseSpecificPages(specificPages, pdfDoc.getPageCount());

            if (pagesToExtract.length === 0) {
                return res.status(400).json({ error: 'No valid pages selected to extract' });
            }

            const newPdf = await PDFDocument.create();
            const copiedPages = await newPdf.copyPages(pdfDoc, pagesToExtract);
            copiedPages.forEach((page) => newPdf.addPage(page));
            applyRotations(
                newPdf.getPages(),
                pagesToExtract.map((i) => i + 1),
                rotationsObj
            );

            fs.writeFileSync(outputPath, await newPdf.save());
            return res.json({
                message: `Extracted ${pagesToExtract.length} page(s) successfully`,
                file: path.basename(outputPath)
            });
        }

        const start = parseInt(startPage, 10);
        const end = parseInt(endPage, 10);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
            return res.status(400).json({ error: 'Please provide a valid Start Page and End Page' });
        }

        await runGhostscript([
            '-sDEVICE=pdfwrite',
            '-dCompatibilityLevel=1.4',
            '-dNOPAUSE',
            '-dQUIET',
            '-dBATCH',
            '-dSAFER',
            `-dFirstPage=${start}`,
            `-dLastPage=${end}`,
            `-sOutputFile=${outputPath}`,
            req.file.path
        ]);

        res.json({
            message: `Pages ${start} to ${end} extracted successfully`,
            file: path.basename(outputPath)
        });
    } catch (error) {
        console.error('Split Error:', error);
        res.status(500).json({ error: 'Failed to split PDF' });
    } finally {
        safeUnlink(req.file.path);
        tempFilesToClean.forEach(safeUnlink);
    }
});

// Smart Margin Cropping Route (Ghostscript bbox + pdf-lib cropBox)
app.post('/api/crop-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });

    const padding = Math.max(0, Math.min(72, parseFloat(req.body.padding) || 10));

    try {
        // Ghostscript bbox outputs %%HiResBoundingBox: llx lly urx ury to stderr for each page
        const { stdout, stderr } = await runGhostscript([
            '-dSAFER',
            '-dNOPAUSE',
            '-dBATCH',
            '-sDEVICE=bbox',
            req.file.path
        ]);

        const combinedOutput = `${stdout}\n${stderr}`;
        const boxes = [];
        const regex = /%%HiResBoundingBox:\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/g;
        let match;
        while ((match = regex.exec(combinedOutput)) !== null) {
            boxes.push({
                llx: parseFloat(match[1]),
                lly: parseFloat(match[2]),
                urx: parseFloat(match[3]),
                ury: parseFloat(match[4])
            });
        }

        const pdfBytes = fs.readFileSync(req.file.path);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        const pages = pdfDoc.getPages();
        let croppedCount = 0;

        for (let i = 0; i < pages.length; i++) {
            const box = boxes[i];
            if (!box) continue;
            const boxW = box.urx - box.llx;
            const boxH = box.ury - box.lly;
            if (boxW <= 1 || boxH <= 1) continue; // blank page

            const page = pages[i];
            const { width, height } = page.getSize();
            const x = Math.max(0, box.llx - padding);
            const y = Math.max(0, box.lly - padding);
            const maxX = Math.min(width, box.urx + padding);
            const maxY = Math.min(height, box.ury + padding);

            page.setCropBox(x, y, maxX - x, maxY - y);
            page.setMediaBox(x, y, maxX - x, maxY - y);
            croppedCount++;
        }

        const outputPath = path.join(uploadDir, `cropped-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, await pdfDoc.save());

        res.json({
            message: `Smart margin crop applied to ${croppedCount} page(s) (${padding}pt padding)`,
            file: path.basename(outputPath)
        });
    } catch (err) {
        console.error('Crop Error:', err);
        res.status(500).json({ error: 'Smart margin cropping failed' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// Interactive E-Signature Route
app.post('/api/sign-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });

    const { signatureDataUrl, pageNumber, sigX, sigY, sigW, sigH } = req.body;
    if (!signatureDataUrl || !signatureDataUrl.startsWith('data:image/')) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Please draw or upload a signature first' });
    }

    try {
        const base64Data = signatureDataUrl.split(',')[1];
        const rawImgBuffer = Buffer.from(base64Data, 'base64');
        // Normalize to clean PNG preserving transparency
        const pngBuffer = await sharp(rawImgBuffer).png().toBuffer();

        const pdfBytes = fs.readFileSync(req.file.path);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        const pages = pdfDoc.getPages();
        const pageIdx = Math.max(0, Math.min(pages.length - 1, (parseInt(pageNumber, 10) || 1) - 1));
        const page = pages[pageIdx];
        const { width, height } = page.getSize();

        const sigImage = await pdfDoc.embedPng(pngBuffer);
        const w = width * ((parseFloat(sigW) || 25) / 100);
        const h = height * ((parseFloat(sigH) || 10) / 100);
        const x = width * ((parseFloat(sigX) || 50) / 100) - w / 2;
        const y = height - height * ((parseFloat(sigY) || 80) / 100) - h / 2;

        page.drawImage(sigImage, { x, y, width: w, height: h });

        const outputPath = path.join(uploadDir, `signed-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, await pdfDoc.save());

        res.json({
            message: `Signature stamped on Page ${pageIdx + 1} successfully!`,
            file: path.basename(outputPath)
        });
    } catch (err) {
        console.error('Sign PDF Error:', err);
        res.status(500).json({ error: 'Failed to sign PDF' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF to Podcast Route
app.post('/api/podcast-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const requestedLang = (req.body.language || 'en').toLowerCase();

    try {
        const dataBuffer = fs.readFileSync(req.file.path);
        const data = await pdfParse(dataBuffer);
        let extractedText = data.text;

        if (!extractedText || extractedText.trim().length === 0) {
            return res.status(400).json({ error: 'No readable text found in PDF. Try OCR first.' });
        }

        if (extractedText.length > 5000) {
            extractedText = extractedText.substring(0, 5000) + '... (Document truncated)';
        }

        let gttsInstance;
        try {
            gttsInstance = new gTTS(extractedText, requestedLang);
        } catch {
            gttsInstance = new gTTS(extractedText, requestedLang.split('-')[0]);
        }

        const outputFilename = `podcast-${Date.now()}.mp3`;
        const outputPath = path.join(uploadDir, outputFilename);

        await new Promise((resolve, reject) => {
            gttsInstance.save(outputPath, (err) => {
                if (err) return reject(err);
                resolve();
            });
        });

        res.json({ message: 'Podcast generated successfully!', file: outputFilename });
    } catch (err) {
        console.error('Podcast Error:', err);
        res.status(500).json({ error: 'Failed to process document for podcast' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// Multi-Box Selective True PDF Redaction Route
app.post('/api/redact-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    let boxes = [];
    if (req.body.boxes) {
        try {
            boxes = JSON.parse(req.body.boxes);
        } catch {
            boxes = [];
        }
    } else if (req.body.redactW && req.body.redactH) {
        // Legacy single-box fallback
        boxes = [
            {
                page: parseInt(req.body.pageNumber, 10) || 1,
                x: parseFloat(req.body.redactX),
                y: parseFloat(req.body.redactY),
                width: parseFloat(req.body.redactW),
                height: parseFloat(req.body.redactH)
            }
        ];
    }

    boxes = boxes.filter(
        (b) =>
            b &&
            !Number.isNaN(b.x) &&
            !Number.isNaN(b.y) &&
            b.width > 0 &&
            b.height > 0 &&
            b.page >= 1
    );

    if (boxes.length === 0) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Please draw at least one redaction box first' });
    }

    const tempFilesToClean = [];
    try {
        const pdfBytes = fs.readFileSync(req.file.path);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        const pages = pdfDoc.getPages();
        const redactedPageSet = new Set();

        for (const box of boxes) {
            const pIdx = box.page - 1;
            if (pIdx < 0 || pIdx >= pages.length) continue;
            const page = pages[pIdx];
            const { width, height } = page.getSize();
            const xPos = width * (box.x / 100);
            const w = width * (box.width / 100);
            const h = height * (box.height / 100);
            const yPos = height - height * (box.y / 100) - h;

            page.drawRectangle({ x: xPos, y: yPos, width: w, height: h, color: rgb(0, 0, 0) });
            redactedPageSet.add(pIdx);
        }

        const tempPdfPath = path.join(uploadDir, `temp-redact-${Date.now()}.pdf`);
        tempFilesToClean.push(tempPdfPath);
        fs.writeFileSync(tempPdfPath, await pdfDoc.save());

        // Selectively rasterize ONLY the pages that were redacted -> untouched pages stay crisp & selectable!
        const finalPdf = await PDFDocument.create();
        const origDoc = await PDFDocument.load(fs.readFileSync(tempPdfPath));

        for (let i = 0; i < pages.length; i++) {
            if (redactedPageSet.has(i)) {
                const pngPath = path.join(uploadDir, `redact-p${i + 1}-${Date.now()}.png`);
                tempFilesToClean.push(pngPath);
                await runGhostscript([
                    '-dSAFER',
                    '-dBATCH',
                    '-dNOPAUSE',
                    '-sDEVICE=png16m',
                    '-r150',
                    `-dFirstPage=${i + 1}`,
                    `-dLastPage=${i + 1}`,
                    `-sOutputFile=${pngPath}`,
                    tempPdfPath
                ]);
                const pngImage = await finalPdf.embedPng(fs.readFileSync(pngPath));
                const origSize = pages[i].getSize();
                const newPage = finalPdf.addPage([origSize.width, origSize.height]);
                newPage.drawImage(pngImage, { x: 0, y: 0, width: origSize.width, height: origSize.height });
            } else {
                const [copied] = await finalPdf.copyPages(origDoc, [i]);
                finalPdf.addPage(copied);
            }
        }

        const finalOutputPath = path.join(uploadDir, `redacted-${Date.now()}.pdf`);
        fs.writeFileSync(finalOutputPath, await finalPdf.save());

        res.json({
            message: `Permanently redacted ${boxes.length} area(s) across ${redactedPageSet.size} page(s) (untouched pages kept crisp)`,
            file: path.basename(finalOutputPath)
        });
    } catch (err) {
        console.error('Redact Error:', err);
        res.status(500).json({ error: 'Failed to apply redaction' });
    } finally {
        safeUnlink(req.file.path);
        tempFilesToClean.forEach(safeUnlink);
    }
});

// Pro PDF Watermark Route (Text with rotation/size/color/opacity OR Logo Image)
app.post(
    '/api/watermark-pdf',
    upload.fields([
        { name: 'pdfFile', maxCount: 1 },
        { name: 'watermarkImage', maxCount: 1 }
    ]),
    async (req, res) => {
        const pdfUpload = req.files?.pdfFile?.[0];
        const imgUpload = req.files?.watermarkImage?.[0];
        if (!pdfUpload) {
            if (imgUpload) safeUnlink(imgUpload.path);
            return res.status(400).json({ error: 'No PDF file uploaded' });
        }

        const text = (req.body.watermarkText || req.body.text || '').trim();
        if (!text && !imgUpload) {
            safeUnlink(pdfUpload.path);
            return res.status(400).json({ error: 'Please enter watermark text or upload a logo image' });
        }

        const posXPercent = Number.isNaN(parseFloat(req.body.watermarkX)) ? 50 : parseFloat(req.body.watermarkX);
        const posYPercent = Number.isNaN(parseFloat(req.body.watermarkY)) ? 50 : parseFloat(req.body.watermarkY);
        const rotation = parseFloat(req.body.rotation) || 0;
        const opacity = Math.max(0.05, Math.min(1, parseFloat(req.body.opacity) || 0.35));
        const customSize = Math.max(12, Math.min(120, parseFloat(req.body.fontSize) || 48));
        const color = hexToRgb(req.body.color || '#d92626');

        try {
            const pdfBytes = fs.readFileSync(pdfUpload.path);
            const pdfDoc = await PDFDocument.load(pdfBytes);
            const pages = pdfDoc.getPages();

            if (imgUpload) {
                const pngBuffer = await sharp(imgUpload.path).png().toBuffer();
                const embeddedImg = await pdfDoc.embedPng(pngBuffer);
                const imgScale = customSize / 48; // reuse slider as scale factor

                for (const page of pages) {
                    const { width, height } = page.getSize();
                    const drawW = Math.min(width * 0.8, width * 0.3 * imgScale);
                    const drawH = (embeddedImg.height / embeddedImg.width) * drawW;
                    const xPos = width * (posXPercent / 100) - drawW / 2;
                    const yPos = height - height * (posYPercent / 100) - drawH / 2;
                    page.drawImage(embeddedImg, {
                        x: xPos,
                        y: yPos,
                        width: drawW,
                        height: drawH,
                        rotate: degrees(-rotation),
                        opacity
                    });
                }
            } else {
                const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
                for (const page of pages) {
                    const { width, height } = page.getSize();
                    const textWidth = font.widthOfTextAtSize(text, customSize);
                    const textHeight = font.heightAtSize(customSize);
                    const rad = (-rotation * Math.PI) / 180;
                    const cx = width * (posXPercent / 100);
                    const cy = height - height * (posYPercent / 100);
                    // Adjust anchor so rotated text stays centered on (cx, cy)
                    const xPos = cx - (textWidth / 2) * Math.cos(rad) + (textHeight / 2) * Math.sin(rad);
                    const yPos = cy - (textWidth / 2) * Math.sin(rad) - (textHeight / 2) * Math.cos(rad);

                    page.drawText(text, {
                        x: xPos,
                        y: yPos,
                        size: customSize,
                        font,
                        color,
                        rotate: degrees(-rotation),
                        opacity
                    });
                }
            }

            const outputPath = path.join(uploadDir, `watermarked-${Date.now()}.pdf`);
            fs.writeFileSync(outputPath, await pdfDoc.save());

            res.json({ message: 'Watermark added successfully', file: path.basename(outputPath) });
        } catch (err) {
            console.error('Watermark Error:', err);
            res.status(500).json({ error: 'Failed to add watermark' });
        } finally {
            safeUnlink(pdfUpload.path);
            if (imgUpload) safeUnlink(imgUpload.path);
        }
    }
);

// Pro PDF Page Numbering Route (6 positions, start number, font size, format)
app.post('/api/number-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const position = req.body.position || 'bottom-center';
    const startNumber = Math.max(1, parseInt(req.body.startNumber, 10) || 1);
    const fontSize = Math.max(8, Math.min(28, parseInt(req.body.fontSize, 10) || 12));
    const format = req.body.format || 'page_x_of_y';

    try {
        const pdfBytes = fs.readFileSync(req.file.path);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const pages = pdfDoc.getPages();
        const totalPages = pages.length;
        const margin = 24;

        for (let i = 0; i < totalPages; i++) {
            const page = pages[i];
            const { width, height } = page.getSize();
            const num = startNumber + i;
            const totalDisplay = startNumber + totalPages - 1;

            let label = `Page ${num} of ${totalDisplay}`;
            if (format === 'x_slash_y') label = `${num} / ${totalDisplay}`;
            else if (format === 'x_only') label = `${num}`;

            const labelWidth = font.widthOfTextAtSize(label, fontSize);
            let x = (width - labelWidth) / 2;
            let y = margin;

            if (position.includes('left')) x = margin;
            else if (position.includes('right')) x = width - labelWidth - margin;

            if (position.startsWith('top')) y = height - margin - fontSize;

            page.drawText(label, {
                x,
                y,
                size: fontSize,
                font,
                color: rgb(0.2, 0.2, 0.2)
            });
        }

        const outputPath = path.join(uploadDir, `numbered-${Date.now()}.pdf`);
        fs.writeFileSync(outputPath, await pdfDoc.save());

        res.json({ message: 'Page numbers added successfully', file: path.basename(outputPath) });
    } catch (err) {
        console.error('Numbering Error:', err);
        res.status(500).json({ error: 'Failed to add page numbers' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF Unlock Route
app.post('/api/unlock-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { password } = req.body;
    if (!password) {
        safeUnlink(req.file.path);
        return res.status(400).json({ error: 'Original password is required to unlock' });
    }

    const outputPath = path.join(uploadDir, `unlocked-${Date.now()}.pdf`);
    try {
        await runGhostscript([
            '-sDEVICE=pdfwrite',
            '-dCompatibilityLevel=1.4',
            '-dNOPAUSE',
            '-dQUIET',
            '-dBATCH',
            '-dSAFER',
            `-sPDFPassword=${password}`,
            `-sOutputFile=${outputPath}`,
            req.file.path
        ]);
        res.json({ message: 'PDF successfully unlocked and decrypted', file: path.basename(outputPath) });
    } catch (error) {
        console.error('Unlock Error:', error);
        res.status(500).json({ error: 'Failed to unlock PDF. Is the password correct?' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF Repair Route
app.post('/api/repair-pdf', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const outputPath = path.join(uploadDir, `repaired-${Date.now()}.pdf`);
    try {
        await runGhostscript([
            '-sDEVICE=pdfwrite',
            '-dCompatibilityLevel=1.4',
            '-dPDFSETTINGS=/default',
            '-dNOPAUSE',
            '-dQUIET',
            '-dBATCH',
            '-dSAFER',
            `-sOutputFile=${outputPath}`,
            req.file.path
        ]);
        res.json({ message: 'PDF structural repair complete', file: path.basename(outputPath) });
    } catch (error) {
        console.error('Repair Error:', error);
        res.status(500).json({ error: 'Ghostscript could not repair this PDF' });
    } finally {
        safeUnlink(req.file.path);
    }
});

// PDF Super-Editor Pipeline Route (Organize + Rotate + Compress + Watermark + Number + Protect)
app.post('/api/super-editor', upload.single('pdfFile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const {
        doCompress,
        compressionLevel,
        targetSizeKB,
        doWatermark,
        watermarkText,
        doNumbering,
        doProtect,
        password,
        specificPages,
        rotations
    } = req.body;

    const originalSize = req.file.size;
    let targetMet = true;
    let compressNote = '';

    let rotationsObj = {};
    if (rotations) {
        try {
            rotationsObj = JSON.parse(rotations);
        } catch {
            rotationsObj = {};
        }
    }
    const hasRotations = Object.values(rotationsObj).some((deg) => (parseInt(deg, 10) || 0) !== 0);

    let currentFilePath = req.file.path;
    const finalOutputPath = path.join(uploadDir, `super-edited-${Date.now()}.pdf`);
    const tempFilesToClean = [];

    try {
        if (
            doWatermark === 'true' ||
            doNumbering === 'true' ||
            hasRotations ||
            (specificPages && specificPages.trim().length > 0)
        ) {
            const pdfBytes = fs.readFileSync(currentFilePath);
            const originalDoc = await PDFDocument.load(pdfBytes);
            let pdfDoc = originalDoc;
            let pageIds = originalDoc.getPageIndices().map((i) => i + 1);

            if (specificPages && specificPages.trim().length > 0) {
                const pagesToExtract = parseSpecificPages(specificPages, originalDoc.getPageCount());
                if (pagesToExtract.length === 0) {
                    return res.status(400).json({ error: 'At least one page must remain in the PDF' });
                }
                pdfDoc = await PDFDocument.create();
                const copiedPages = await pdfDoc.copyPages(originalDoc, pagesToExtract);
                copiedPages.forEach((page) => pdfDoc.addPage(page));
                pageIds = pagesToExtract.map((i) => i + 1);
            }

            const pages = pdfDoc.getPages();
            applyRotations(pages, pageIds, rotationsObj);

            const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

            for (let i = 0; i < pages.length; i++) {
                const page = pages[i];
                const { width, height } = page.getSize();

                if (doWatermark === 'true' && watermarkText) {
                    const fontSize = Math.max(24, Math.min(60, Math.round(width * 0.06)));
                    const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
                    page.drawText(watermarkText, {
                        x: (width - textWidth) / 2,
                        y: height / 2,
                        size: fontSize,
                        font,
                        color: rgb(0.7, 0.7, 0.7),
                        rotate: degrees(45),
                        opacity: 0.3
                    });
                }

                if (doNumbering === 'true') {
                    const label = `Page ${i + 1} of ${pages.length}`;
                    const labelWidth = font.widthOfTextAtSize(label, 12);
                    page.drawText(label, {
                        x: (width - labelWidth) / 2,
                        y: 20,
                        size: 12,
                        font,
                        color: rgb(0.2, 0.2, 0.2)
                    });
                }
            }

            const tempPdfPath = path.join(uploadDir, `temp-super-${Date.now()}.pdf`);
            fs.writeFileSync(tempPdfPath, await pdfDoc.save());
            tempFilesToClean.push(currentFilePath);
            currentFilePath = tempPdfPath;
        }

        if (doCompress === 'true' || doProtect === 'true') {
            const level = compressionLevel || 'high';

            if (doCompress === 'true' && level === 'target') {
                const targetKB = parseFloat(targetSizeKB) || 500;
                const compressedTemp = doProtect === 'true' && password
                    ? path.join(uploadDir, `temp-super-target-${Date.now()}.pdf`)
                    : finalOutputPath;
                const resTarget = await compressToTargetSize(currentFilePath, compressedTemp, targetKB, tempFilesToClean);
                targetMet = resTarget.targetMet;
                compressNote = resTarget.targetMet
                    ? ` (Compressed under ${targetKB} KB via ${resTarget.label})`
                    : ` (Target ${targetKB} KB not reachable — smallest achieved via ${resTarget.label})`;
                tempFilesToClean.push(currentFilePath);

                if (doProtect === 'true' && password) {
                    tempFilesToClean.push(compressedTemp);
                    await runGhostscript([
                        '-sDEVICE=pdfwrite',
                        '-dCompatibilityLevel=1.4',
                        '-dNOPAUSE',
                        '-dQUIET',
                        '-dBATCH',
                        '-dSAFER',
                        `-sOwnerPassword=${password}`,
                        `-sUserPassword=${password}`,
                        `-sOutputFile=${finalOutputPath}`,
                        compressedTemp
                    ]);
                }
            } else if (doCompress === 'true' && level === 'rasterize') {
                const compressedTemp = doProtect === 'true' && password
                    ? path.join(uploadDir, `temp-super-rast-${Date.now()}.pdf`)
                    : finalOutputPath;
                await rasterizeAndRebuildPdf(currentFilePath, compressedTemp, 150, 40, tempFilesToClean);
                tempFilesToClean.push(currentFilePath);

                if (doProtect === 'true' && password) {
                    tempFilesToClean.push(compressedTemp);
                    await runGhostscript([
                        '-sDEVICE=pdfwrite',
                        '-dCompatibilityLevel=1.4',
                        '-dNOPAUSE',
                        '-dQUIET',
                        '-dBATCH',
                        '-dSAFER',
                        `-sOwnerPassword=${password}`,
                        `-sUserPassword=${password}`,
                        `-sOutputFile=${finalOutputPath}`,
                        compressedTemp
                    ]);
                }
            } else {
                const cfg = COMPRESS_LEVEL_MAP[level] || COMPRESS_LEVEL_MAP.high;
                const args =
                    doCompress === 'true'
                        ? buildGsCompressArgs(cfg.preset, cfg.dpi, cfg.jpegQ)
                        : [
                              '-sDEVICE=pdfwrite',
                              '-dCompatibilityLevel=1.4',
                              '-dPDFSETTINGS=/default',
                              '-dNOPAUSE',
                              '-dQUIET',
                              '-dBATCH',
                              '-dSAFER'
                          ];

                if (doProtect === 'true' && password) {
                    args.push(`-sOwnerPassword=${password}`, `-sUserPassword=${password}`);
                }

                args.push(`-sOutputFile=${finalOutputPath}`, currentFilePath);
                await runGhostscript(args);
                tempFilesToClean.push(currentFilePath);
            }
        } else {
            fs.renameSync(currentFilePath, finalOutputPath);
        }

        const finalSize = fs.statSync(finalOutputPath).size;
        res.json({
            message: `Super-Editor pipeline complete!${compressNote}`,
            file: path.basename(finalOutputPath),
            ...(doCompress === 'true' ? { originalSize, compressedSize: finalSize, targetMet } : {})
        });
    } catch (err) {
        console.error('Super Editor Error:', err);
        tempFilesToClean.push(currentFilePath);
        res.status(500).json({ error: 'Pipeline failed' });
    } finally {
        tempFilesToClean.forEach(safeUnlink);
    }
});

// Multi-Lingual OCR Route (Images + Scanned PDFs with Searchable PDF output)
app.post('/api/ocr', upload.single('document'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No document uploaded' });

    const tempFilesToClean = [];
    let worker = null;

    try {
        let extractedText = '';
        let outputFile = null;
        const ext = path.extname(req.file.originalname).toLowerCase();
        const lang = req.body.language || 'eng';

        if (ext === '.pdf') {
            const dataBuffer = fs.readFileSync(req.file.path);
            const data = await pdfParse(dataBuffer);
            extractedText = (data.text || '').trim();

            if (extractedText.length < 20) {
                const prefix = `ocr-page-${Date.now()}`;
                const imgPattern = path.join(uploadDir, `${prefix}-%04d.png`);

                await runGhostscript([
                    '-dSAFER',
                    '-dBATCH',
                    '-dNOPAUSE',
                    '-sDEVICE=png16m',
                    '-r200',
                    '-dFirstPage=1',
                    '-dLastPage=20',
                    `-sOutputFile=${imgPattern}`,
                    req.file.path
                ]);

                const generatedPngs = fs
                    .readdirSync(uploadDir)
                    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.png'))
                    .sort();

                worker = await Tesseract.createWorker(lang);
                const pageTexts = [];
                const mergedSearchable = await PDFDocument.create();

                for (let i = 0; i < generatedPngs.length; i++) {
                    const pngPath = path.join(uploadDir, generatedPngs[i]);
                    tempFilesToClean.push(pngPath);
                    const result = await worker.recognize(
                        pngPath,
                        { pdfTitle: `Searchable Page ${i + 1}` },
                        { pdf: true }
                    );
                    pageTexts.push(`--- Page ${i + 1} ---\n${result.data.text}`);

                    if (result.data.pdf) {
                        const pagePdf = await PDFDocument.load(Buffer.from(result.data.pdf));
                        const copied = await mergedSearchable.copyPages(pagePdf, pagePdf.getPageIndices());
                        copied.forEach((p) => mergedSearchable.addPage(p));
                    }
                }

                extractedText = pageTexts.join('\n\n');
                if (mergedSearchable.getPageCount() > 0) {
                    const pdfOutputPath = path.join(uploadDir, `searchable-${Date.now()}.pdf`);
                    fs.writeFileSync(pdfOutputPath, await mergedSearchable.save());
                    outputFile = path.basename(pdfOutputPath);
                }
            }
        } else {
            worker = await Tesseract.createWorker(lang);
            const { data } = await worker.recognize(
                req.file.path,
                { pdfTitle: 'Searchable Document' },
                { pdf: true }
            );
            extractedText = data.text;

            if (data.pdf) {
                const pdfOutputPath = path.join(uploadDir, `searchable-${Date.now()}.pdf`);
                fs.writeFileSync(pdfOutputPath, Buffer.from(data.pdf));
                outputFile = path.basename(pdfOutputPath);
            }
        }

        res.json({ message: 'OCR completed', text: extractedText, file: outputFile });
    } catch (error) {
        console.error('OCR Error:', error);
        res.status(500).json({ error: 'OCR processing failed' });
    } finally {
        if (worker) {
            try {
                await worker.terminate();
            } catch (e) {
                console.error('Worker terminate error:', e.message);
            }
        }
        safeUnlink(req.file.path);
        tempFilesToClean.forEach(safeUnlink);
    }
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT} (GS: ${GS_PATH})`);
});
