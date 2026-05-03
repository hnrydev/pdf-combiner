import './style.css'
import { PDFDocument } from 'pdf-lib'

type Entry = {
  id: string
  file: File
  pages: number | null
}

function mergeOrdered<T>(arr: T[], from: number, to: number): T[] {
  const next = [...arr]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

async function countPages(file: File): Promise<number> {
  const bytes = await file.arrayBuffer()
  const doc = await PDFDocument.load(bytes)
  return doc.getPageCount()
}

async function mergePdfs(files: File[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create()
  for (const file of files) {
    const bytes = await file.arrayBuffer()
    const src = await PDFDocument.load(bytes)
    const pages = await merged.copyPages(src, src.getPageIndices())
    for (const page of pages) {
      merged.addPage(page)
    }
  }
  return merged.save()
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function downloadBlob(data: Uint8Array, filename: string): void {
  const copy = new Uint8Array(data.length)
  copy.set(data)
  const blob = new Blob([copy], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.click()
  URL.revokeObjectURL(url)
}

function init(): void {
  const root = document.querySelector<HTMLDivElement>('#app')
  if (!root) return

  let entries: Entry[] = []

  root.innerHTML = `
    <div class="shell">
      <header class="header">
        <h1 class="title">Combine PDFs</h1>
        <p class="lede">
          Add files, drag to reorder, then download a single PDF. Processing stays in your browser.
        </p>
      </header>

      <div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Add PDF files">
        <input type="file" id="file-input" accept="application/pdf,.pdf" multiple class="sr-only" />
        <span class="dropzone__label">Drop PDFs here or <span class="dropzone__browse">browse</span></span>
        <span class="dropzone__hint">Multiple files supported</span>
      </div>

      <section class="panel" id="panel" hidden>
        <div class="panel__bar">
          <span class="panel__count" id="panel-count"></span>
          <button type="button" class="btn-text" id="clear-btn">Clear all</button>
        </div>
        <ul class="list" id="list" aria-label="PDF order"></ul>
      </section>

      <div class="footer-bar">
        <button type="button" class="btn btn--primary" id="combine-btn" disabled>
          Combine &amp; download
        </button>
        <p class="status" id="status" role="status" aria-live="polite"></p>
      </div>
    </div>
  `

  const dropzone = root.querySelector<HTMLDivElement>('#dropzone')!
  const fileInput = root.querySelector<HTMLInputElement>('#file-input')!
  const panel = root.querySelector<HTMLElement>('#panel')!
  const listEl = root.querySelector<HTMLUListElement>('#list')!
  const panelCount = root.querySelector<HTMLSpanElement>('#panel-count')!
  const combineBtn = root.querySelector<HTMLButtonElement>('#combine-btn')!
  const statusEl = root.querySelector<HTMLParagraphElement>('#status')!
  const clearBtn = root.querySelector<HTMLButtonElement>('#clear-btn')!

  function setStatus(message: string): void {
    statusEl.textContent = message
  }

  function syncPanel(): void {
    const hasItems = entries.length > 0
    panel.hidden = !hasItems
    combineBtn.disabled = !hasItems
    panelCount.textContent = hasItems
      ? `${entries.length} file${entries.length === 1 ? '' : 's'}`
      : ''
  }

  function renderList(): void {
    listEl.innerHTML = ''
    entries.forEach((entry, index) => {
      const li = document.createElement('li')
      li.className = 'row'
      li.draggable = true
      li.dataset.id = entry.id

      li.innerHTML = `
        <span class="row__grip" aria-hidden="true" title="Drag to reorder"></span>
        <div class="row__main">
          <span class="row__name">${escapeHtml(entry.file.name)}</span>
          <span class="row__meta">
            ${formatBytes(entry.file.size)}
            ·
            ${entry.pages === null ? '…' : `${entry.pages} page${entry.pages === 1 ? '' : 's'}`}
          </span>
        </div>
        <div class="row__tools">
          <button type="button" class="icon-btn" data-action="up" aria-label="Move up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icon-btn" data-action="down" aria-label="Move down" ${index === entries.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="icon-btn icon-btn--danger" data-action="remove" aria-label="Remove">×</button>
        </div>
      `

      li.addEventListener('dragstart', (e) => {
        e.dataTransfer!.effectAllowed = 'move'
        e.dataTransfer!.setData('text/plain', entry.id)
        li.classList.add('row--dragging')
      })

      li.addEventListener('dragend', () => {
        li.classList.remove('row--dragging')
      })

      li.addEventListener('dragover', (e) => {
        e.preventDefault()
        e.dataTransfer!.dropEffect = 'move'
      })

      li.addEventListener('drop', (e) => {
        e.preventDefault()
        const fromId = e.dataTransfer!.getData('text/plain')
        if (!fromId || fromId === entry.id) return
        const from = entries.findIndex((x) => x.id === fromId)
        const to = entries.findIndex((x) => x.id === entry.id)
        if (from < 0 || to < 0) return
        entries = mergeOrdered(entries, from, to)
        renderList()
      })

      const tools = li.querySelector<HTMLDivElement>('.row__tools')!
      tools.addEventListener('click', (e) => {
        const t = e.target as HTMLElement
        const btn = t.closest('button')
        if (!btn || btn.disabled) return
        const action = btn.dataset.action
        if (action === 'remove') {
          entries = entries.filter((x) => x.id !== entry.id)
          renderList()
          syncPanel()
          setStatus('')
          return
        }
        if (action === 'up' && index > 0) {
          entries = mergeOrdered(entries, index, index - 1)
          renderList()
        }
        if (action === 'down' && index < entries.length - 1) {
          entries = mergeOrdered(entries, index, index + 1)
          renderList()
        }
      })

      listEl.appendChild(li)
    })

    syncPanel()
  }

  function escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  async function addFiles(fileList: FileList | File[]): Promise<void> {
    const incoming = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase()
      return f.type === 'application/pdf' || lower.endsWith('.pdf')
    })

    if (incoming.length === 0) {
      setStatus('Please choose PDF files.')
      return
    }

    setStatus('')

    for (const file of incoming) {
      const id = crypto.randomUUID()
      const entry: Entry = { id, file, pages: null }
      entries.push(entry)
      renderList()

      countPages(file)
        .then((n) => {
          const target = entries.find((x) => x.id === id)
          if (target) {
            target.pages = n
            renderList()
          }
        })
        .catch(() => {
          const target = entries.find((x) => x.id === id)
          if (target) {
            target.pages = null
            renderList()
            setStatus(`Could not read one PDF — it may be encrypted or invalid.`)
          }
        })
    }
  }

  dropzone.addEventListener('click', () => fileInput.click())

  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      fileInput.click()
    }
  })

  fileInput.addEventListener('change', () => {
    if (fileInput.files?.length) void addFiles(fileInput.files)
    fileInput.value = ''
  })

  ;['dragenter', 'dragover'].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault()
      dropzone.classList.add('dropzone--active')
    })
  })

  ;['dragleave', 'drop'].forEach((ev) => {
    dropzone.addEventListener(ev, () => {
      dropzone.classList.remove('dropzone--active')
    })
  })

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault()
    if (e.dataTransfer?.files.length) void addFiles(e.dataTransfer.files)
  })

  clearBtn.addEventListener('click', () => {
    entries = []
    renderList()
    syncPanel()
    setStatus('')
  })

  combineBtn.addEventListener('click', async () => {
    if (entries.length === 0) return
    combineBtn.disabled = true
    setStatus('Combining…')

    try {
      const files = entries.map((e) => e.file)
      const bytes = await mergePdfs(files)
      const stamp = new Date().toISOString().slice(0, 10)
      downloadBlob(bytes, `combined-${stamp}.pdf`)
      setStatus('Done. Your download should start automatically.')
    } catch {
      setStatus('Could not merge these files. Remove any damaged or encrypted PDFs and try again.')
    } finally {
      combineBtn.disabled = entries.length === 0
    }
  })
}

init()
