import { LoaderCircle, UploadCloud } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { Notice, PageTitle } from "../components";

type PreparedPage = {
  id: string;
  name: string;
  extractedText: string;
  blob?: Blob;
  preview?: string;
  rotation: number;
};

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const MAX_PAGE_BYTES = 10 * 1024 * 1024;
const TARGET_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_PAGES = 30;

type PositionedText = {
  str: string;
  transform: number[];
};

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function columnText(items: PositionedText[]) {
  const sorted = items
    .filter((item) => item.str.trim())
    .map((item) => ({ text: item.str.trim(), x: item.transform[4], y: item.transform[5] }))
    .sort((a, b) => Math.abs(b.y - a.y) > 2.5 ? b.y - a.y : a.x - b.x);
  const lines: Array<{ y: number; parts: Array<{ x: number; text: string }> }> = [];
  for (const item of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 2.5);
    if (line) line.parts.push({ x: item.x, text: item.text });
    else lines.push({ y: item.y, parts: [{ x: item.x, text: item.text }] });
  }
  lines.sort((a, b) => b.y - a.y);
  const gaps = lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 2);
  const normalGap = median(gaps) || 12;
  return lines
    .map((line, index) => {
      line.parts.sort((a, b) => a.x - b.x);
      const text = line.parts.map((part) => part.text).join(" ").replace(/\s+([,.;:!?])/g, "$1");
      const next = lines[index + 1];
      return next && line.y - next.y > normalGap * 1.55 ? `${text}\n` : text;
    })
    .join("\n")
    .trim();
}

function extractPageText(items: PositionedText[], pageWidth: number) {
  const visible = items.filter((item) => item.str.trim());
  const flat = visible.map((item) => item.str).join(" ");
  const englishChars = (flat.match(/[A-Za-z]/g) || []).length;
  const chineseChars = (flat.match(/[\u3400-\u9fff]/g) || []).length;
  const midpoint = pageWidth / 2;
  const left = visible.filter((item) => item.transform[4] < midpoint);
  const right = visible.filter((item) => item.transform[4] >= midpoint);
  const bilingual =
    englishChars >= 150 &&
    chineseChars >= 80 &&
    left.length >= 5 &&
    right.length >= 5;
  if (bilingual) {
    return `[LEFT COLUMN - ENGLISH ARTICLE]\n${columnText(left)}\n\n[RIGHT COLUMN - CHINESE TRANSLATION]\n${columnText(right)}`;
  }
  return columnText(visible);
}

async function renderPdf(file: File, onProgress: (message: string) => void): Promise<PreparedPage[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdfDocument = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  if (pdfDocument.numPages > MAX_PAGES) throw new Error(`一篇 PDF 最多支持 ${MAX_PAGES} 页`);
  const pages: PreparedPage[] = [];
  for (let number = 1; number <= pdfDocument.numPages; number += 1) {
    onProgress(`正在分析 PDF 第 ${number}/${pdfDocument.numPages} 页…`);
    const page = await pdfDocument.getPage(number);
    const content = await page.getTextContent();
    const positioned: PositionedText[] = content.items.flatMap((item) =>
      "str" in item && Array.isArray(item.transform)
        ? [{ str: item.str, transform: [...item.transform] }]
        : []
    );
    const text = extractPageText(positioned, page.getViewport({ scale: 1 }).width);
    const englishChars = (text.match(/[A-Za-z]/g) || []).length;
    const hasUsableTextLayer = englishChars >= 200;
    if (hasUsableTextLayer && number !== 1) {
      pages.push({
        id: crypto.randomUUID(),
        name: `第 ${number} 页`,
        extractedText: text,
        rotation: 0
      });
      continue;
    }
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2.4, 1800 / baseViewport.width);
    const viewport = page.getViewport({ scale });
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法渲染 PDF 页面");
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result: Blob | null) => (result ? resolve(result) : reject(new Error("无法转换 PDF 页面"))),
        "image/jpeg",
        0.86
      )
    );
    pages.push({
      id: crypto.randomUUID(),
      name: hasUsableTextLayer ? `第 ${number} 页` : `第 ${number} 页（扫描）`,
      extractedText: hasUsableTextLayer ? text : "",
      blob,
      preview: URL.createObjectURL(blob),
      rotation: 0
    });
  }
  return pages;
}

async function canvasToJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("无法压缩图片"))),
      "image/jpeg",
      quality
    )
  );
}

async function optimizeImage(file: File) {
  const { heicTo, isHeic } = await import("heic-to");
  const heic = await isHeic(file).catch(() => false);
  const input = heic ? await heicTo({ blob: file, type: "image/jpeg", quality: 0.86 }) : file;
  const bitmap = await createImageBitmap(input);
  try {
    let width = bitmap.width;
    let height = bitmap.height;
    const initialScale = Math.min(1, 1800 / width);
    width = Math.max(1, Math.round(width * initialScale));
    height = Math.max(1, Math.round(height * initialScale));
    let quality = 0.86;
    let result: Blob | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const canvas = window.document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法处理图片");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      result = await canvasToJpeg(canvas, quality);
      if (result.size <= TARGET_IMAGE_BYTES) break;
      quality = Math.max(0.62, quality - 0.07);
      width = Math.max(1, Math.round(width * 0.85));
      height = Math.max(1, Math.round(height * 0.85));
    }
    if (!result || result.size > MAX_PAGE_BYTES) throw new Error(`图片 ${file.name} 压缩后仍超过 10 MiB`);
    return result;
  } finally {
    bitmap.close();
  }
}

async function prepareImages(files: File[], onProgress: (message: string) => void): Promise<PreparedPage[]> {
  const pages: PreparedPage[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    onProgress(`正在优化第 ${index + 1}/${files.length} 张图片…`);
    const blob = await optimizeImage(file);
    pages.push({
      id: crypto.randomUUID(),
      name: file.name,
      extractedText: "",
      blob,
      preview: URL.createObjectURL(blob),
      rotation: 0
    });
  }
  return pages;
}

export default function ImportPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function selectFiles(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const selected = [...files];
    if (selected.length > MAX_PAGES) return setError(`一次最多选择 ${MAX_PAGES} 张图片`);
    try {
      let prepared: PreparedPage[];
      if (selected.length === 1 && selected[0].type === "application/pdf") {
        if (selected[0].size > MAX_SOURCE_BYTES) throw new Error("单个 PDF 不能超过 25 MiB");
        setBusy("正在读取 PDF…");
        prepared = await renderPdf(selected[0], setBusy);
        await submit(selected[0], selected[0].name, prepared);
      } else {
        if (selected.some((file) => !file.type.startsWith("image/") && !/\.hei[cf]$/i.test(file.name))) {
          throw new Error(`请只选择一份 PDF，或选择 1–${MAX_PAGES} 张图片`);
        }
        prepared = await prepareImages(selected, setBusy);
        await submit(prepared[0].blob!, selected[0].name, prepared);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy("");
    }
  }

  async function submit(sourceFile: Blob, originalFilename: string, pages: PreparedPage[]) {
    setError("");
    setBusy("正在建立文章…");
    const created = await api<{ id: string }>("/imports", {
      method: "POST",
      body: JSON.stringify({
        title: "未命名外刊",
        originalFilename,
        size: sourceFile.size
      })
    });
    setBusy("正在保存原文件…");
    await fetch(`/api/imports/${created.id}/source`, {
      method: "PUT",
      headers: { "Content-Type": sourceFile.type || "application/octet-stream" },
      body: sourceFile
    }).then(async (response) => {
      if (!response.ok) throw new Error((await response.json()).error || "原文件上传失败");
    });
    for (let index = 0; index < pages.length; index += 1) {
      setBusy(`正在上传第 ${index + 1}/${pages.length} 页…`);
      const form = new FormData();
      form.set("position", String(index));
      form.set("rotation", String(pages[index].rotation));
      form.set("extractedText", pages[index].extractedText);
      if (pages[index].blob) form.set("file", pages[index].blob!, `${index + 1}.jpg`);
      await api(`/imports/${created.id}/pages`, { method: "POST", body: form });
    }
    setBusy("上传完成，正在自动识别、翻译和配音…");
    await api(`/imports/${created.id}/submit`, { method: "POST", body: "{}" });
    navigate(`/review/${created.id}`);
  }

  return (
    <div className="page-stack import-page">
      <PageTitle eyebrow="NEW READING" title="导入今日外刊" />
      <section className="paper-panel">
        <label className="drop-zone">
          <input
            type="file"
            accept=".pdf,image/*,.heic,.heif"
            multiple
            onChange={(event) => selectFiles(event.target.files)}
            disabled={Boolean(busy)}
          />
          <UploadCloud size={34} strokeWidth={1.4} />
          <strong>选择 PDF 或图片</strong>
          <span>选择后会自动上传、识别、翻译并生成音频</span>
        </label>
      </section>
      {busy && (
        <Notice>
          <LoaderCircle size={17} className="spin" /> {busy}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
