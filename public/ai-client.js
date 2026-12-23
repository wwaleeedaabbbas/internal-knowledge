// Browser side of the AI: status check, grounded answers, and reading files people add (txt, md, pdf, docx).
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs';
const MAMMOTH = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js';
export const MAX_FILE_MB = 4;

export async function aiStatus() {
  try {
    const r = await fetch('/api/ai', { cache: 'no-store' }); if (!r.ok) return { live: false };
    const j = await r.json(); const p = j.providers || {};
    return { live: Boolean(p.bedrock || p.openrouter || p.gemini), label: p.bedrock ? 'Claude' : p.openrouter ? 'OpenRouter' : p.gemini ? 'Gemini' : null };
  } catch { return { live: false }; }
}

export async function aiAnswer(payload) {
  const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task: 'answer', ...payload }) });
  let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j.ok) { const e = new Error(j.reason || `http_${r.status}`); e.reason = j.reason || `http_${r.status}`; throw e; }
  return j;
}

function loadScript(src) {
  return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('script')); document.head.append(s); });
}

export async function readFileText(file) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Files must be ${MAX_FILE_MB} MB or less.`);
  const name = file.name.toLowerCase();
  if (/\.(txt|md|markdown|csv)$/.test(name) || file.type.startsWith('text/')) return await file.text();
  if (name.endsWith('.pdf')) {
    const pdfjs = await import(PDFJS); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; const out = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
      const page = await pdf.getPage(i); const tc = await page.getTextContent(); let line = '', lastY = null;
      for (const it of tc.items) { const y = it.transform?.[5]; if (lastY !== null && Math.abs(y - lastY) > 4) { out.push(line); line = ''; } line += it.str; lastY = y; }
      out.push(line, '');
    }
    const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 40) throw new Error('No readable text found in this PDF (it may be a scanned image).');
    return text;
  }
  if (name.endsWith('.docx')) {
    if (!window.mammoth) await loadScript(MAMMOTH);
    const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() }); return r.value;
  }
  throw new Error('Use a .txt, .md, .pdf or .docx file.');
}

// keep added documents in this browser only, so a refresh does not lose them
const KEY = 'ka-added-docs-v1';
export function loadSaved() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
export function saveDocs(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked or full: keep in memory only */ } }
