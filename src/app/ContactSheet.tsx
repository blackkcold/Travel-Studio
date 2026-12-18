import { useEffect, useMemo, useRef, useState } from 'react';
import type { JourneySnapshot, PhotoRecord } from '../domain';
import { Button, Modal } from '../ui';
import { saveBlob, useServices } from './context';
import './contact-sheet.css';

const PAGE_SIZE = 6;
type Entry = { id: string; name: string; date: string; assetId?: string; fallbackId?: string };
export function contactSheetEntries(journey: JourneySnapshot, photos: PhotoRecord[]): Entry[] {
  const visits = new Map(journey.resolvedVisits.map(v => [v.id, v]));
  const media = new Map(photos.map(p => [p.id, p]));
  const selected = new Set(journey.selectedPhotoIds);
  return [...new Set([...journey.order.orderedVisitIds, ...journey.order.unresolvedVisitIds])].flatMap(id => {
    const visit = visits.get(id);
    if (!visit) return [];
    const photo = visit.photoIds.map(photoId => selected.has(photoId) ? media.get(photoId) : undefined).find(Boolean);
    return [{
      id, name: visit.status !== 'confirmed' ? '地点未确认' : /^\s*[+-]?\d+(?:\.\d+)?\s*[,，]\s*[+-]?\d+(?:\.\d+)?\s*$/.test(visit.name) ? '已确认地点' : visit.name,
      date: visit.time.precision !== 'unknown' && visit.time.value ? visit.time.value.slice(0, 10) : '日期未记录',
      assetId: photo?.proxyAssetId ?? photo?.thumbnailAssetId ?? photo?.assetId, fallbackId: photo?.assetId,
    }];
  });
}

function fileImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const source = URL.createObjectURL(blob), image = new Image();
    image.onload = () => { URL.revokeObjectURL(source); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(source); reject(new Error('照片无法读取。')); };
    image.src = source;
  });
}
function fittedText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, width: number) {
  const chars = Array.from(value);
  if (ctx.measureText(value).width > width) {
    while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
    ctx.fillText(chars.join('') + '…', x, y);
  } else ctx.fillText(value, x, y);
}

export function ContactSheet({ journey, photos, title, onClose }: {
  journey: JourneySnapshot; photos: PhotoRecord[]; title: string; onClose: () => void;
}) {
  const { storage } = useServices();
  const entries = useMemo(() => contactSheetEntries(journey, photos), [journey, photos]);
  const total = Math.ceil(entries.length / PAGE_SIZE);
  const [page, setPage] = useState(0), [wide, setWide] = useState(false);
  const current = Math.min(page, Math.max(0, total - 1));
  const [ready, setReady] = useState(false), [failure, setFailure] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null), exporting = useRef(false);
  const [saving, setSaving] = useState(false);
  const width = wide ? 2400 : 1800, height = wide ? 1600 : 2300;
  useEffect(() => {
    let stopped = false;
    setReady(false); setFailure('');
    if (!entries.length) return;
    const drawing = canvas.current?.getContext('2d');
    if (!drawing) { setFailure('当前浏览器无法预览印相。'); return; }
    const ctx = drawing, start = current * PAGE_SIZE;
    async function draw() {
      const rows = entries.slice(start, start + PAGE_SIZE);
      const images = [];
      for (const row of rows) {
        if (stopped) return;
        const blob = row.assetId ? await storage.assets.getAsset(row.assetId) : undefined;
        const original = !blob && row.fallbackId && row.fallbackId !== row.assetId
          ? await storage.assets.getAsset(row.fallbackId) : undefined;
        images.push(blob || original ? await fileImage((blob ?? original)!) : undefined);
      }
      if (stopped) return;
      const cols = wide ? 3 : 2, pad = wide ? 105 : 82, gap = wide ? 34 : 30;
      const tile = (width - 2 * pad - (cols - 1) * gap) / cols;
      const step = wide ? 538 : 620, standardHeight = wide ? 427 : 501;
      const contentWidth = width - 2 * pad;
      const chart = rows.length <= 3 ? rows.map((_, i) => {
        if (rows.length === 1) return { x: pad, y: 304, w: contentWidth, h: height - 583 };
        if (wide && rows.length === 2) return { x: pad + i * (contentWidth + gap) / 2, y: 348, w: (contentWidth - gap) / 2, h: 956 };
        if (wide) {
          const large = Math.round(contentWidth * .59);
          return i === 0 ? { x: pad, y: 304, w: large, h: 1068 }
            : { x: pad + large + gap, y: 304 + (i - 1) * 592, w: contentWidth - large - gap, h: 476 };
        }
        if (i === 0) return { x: pad, y: 304, w: contentWidth, h: 853 };
        if (rows.length === 2) return { x: pad, y: 1284, w: contentWidth, h: 735 };
        return { x: pad + (i - 1) * (contentWidth + gap) / 2, y: 1320, w: (contentWidth - gap) / 2, h: 704 };
      }) : rows.map((_, i) => ({
        x: pad + (i % cols) * (tile + gap), y: 304 + Math.floor(i / cols) * step, w: tile, h: standardHeight,
      }));
      ctx.fillStyle = '#f4efe4'; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#734215'; ctx.font = '600 26px monospace'; ctx.fillText('TRAVEL STUDIO  /  CONTACT SHEET', pad, 84);
      ctx.fillStyle = '#28251e'; ctx.font = '600 83px serif'; fittedText(ctx, title || '我的旅行', pad, 186, width - 2 * pad);
      ctx.fillStyle = '#565147'; ctx.font = '32px sans-serif';
      ctx.fillText('按行程排序 · ' + entries.length + ' 条行程记录', pad, 244);
      ctx.strokeStyle = '#b1a694'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pad, 275); ctx.lineTo(width - pad, 275); ctx.stroke();
      for (const [i, row] of rows.entries()) {
        const { x, y, w: frameWidth, h: imageH } = chart[i];
        ctx.fillStyle = '#e4dac9'; ctx.fillRect(x, y, frameWidth, imageH);
        const image = images[i];
        if (image) {
          const scale = Math.min(frameWidth / image.naturalWidth, imageH / image.naturalHeight);
          const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
          ctx.drawImage(image, x + (frameWidth - w) / 2, y + (imageH - h) / 2, w, h);
        } else {
          ctx.fillStyle = '#565147'; ctx.font = '30px sans-serif';
          ctx.fillText(row.assetId ? '照片不可用' : '未选照片', x + 26, y + 57);
        }
        ctx.fillStyle = '#734215'; ctx.font = '600 34px monospace';
        ctx.fillText(String(start + i + 1).padStart(2, '0'), x, y + imageH + 48);
        ctx.fillStyle = '#28251e'; ctx.font = '600 38px sans-serif';
        fittedText(ctx, row.name, x + 82, y + imageH + 48, frameWidth - 82);
        ctx.fillStyle = '#565147'; ctx.font = '28px sans-serif';
        ctx.fillText(row.date, x + 82, y + imageH + 88);
      }
      ctx.fillStyle = '#565147'; ctx.font = '29px monospace'; ctx.fillText('第 ' + (current + 1) + ' / ' + total + ' 页', pad, height - 69);
      setReady(true);
    }
    void draw().catch(() => { if (!stopped) setFailure('照片暂时无法读取，未生成印相。'); });
    return () => { stopped = true; };
  }, [current, entries, height, storage, title, total, wide, width]);

  function download() {
    if (!ready || exporting.current || !canvas.current) return;
    exporting.current = true;
    setSaving(true);
    canvas.current.toBlob(blob => {
      exporting.current = false;
      setSaving(false);
      if (blob) saveBlob(blob, 'travel-contact-sheet-' + (current + 1) + '.png');
      else setFailure('导出失败，原照片未修改。');
    }, 'image/png');
  }
  return <Modal title="行程印相" onClose={onClose} wide>
    <div className="contact-sheet-controls">
      <Button aria-pressed={!wide} onClick={() => { setReady(false); setWide(false); }} disabled={!wide}>竖版</Button>
      <Button aria-pressed={wide} onClick={() => { setReady(false); setWide(true); }} disabled={wide}>横版</Button>
      <p className="help-text">每次到访保留一张已选照片。同地重访分别保留，不拉伸、不裁照片。</p>
    </div>
    {entries.length ? <>
      <div role="status">{failure || (!ready ? '正在制作本地印相…' : '')}</div>
      <canvas className="contact-sheet-preview" ref={canvas} width={width} height={height}
        aria-label={'行程印相第 ' + (current + 1) + ' 页'} style={{visibility: ready ? 'visible' : 'hidden'}}>
        当前浏览器不支持印相预览。
      </canvas>
      {ready && <details className="contact-sheet-captions"><summary>查看本页地点和日期</summary><ol start={current * PAGE_SIZE + 1}>
        {entries.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(row =>
          <li key={row.id}>{row.name}，{row.date}{row.assetId ? '' : '，未选照片'}</li>)}
      </ol></details>}
      <div className="modal-actions contact-sheet-controls">
        <Button disabled={current === 0} onClick={() => { setReady(false); setPage(current - 1); }}>上一页</Button>
        <span>{current + 1} / {total}</span>
        <Button disabled={current + 1 >= total} onClick={() => { setReady(false); setPage(current + 1); }}>下一页</Button>
        <Button variant="primary" disabled={!ready || saving} onClick={download}>导出本页 PNG</Button>
      </div>
      <p className="help-text">PNG 不复制原图 EXIF；标题、地名和日期会印在作品上，分享前请检查。</p>
    </> : <p role="status">还没有可印相的到访。返回行程，先选照片或到访。</p>}
  </Modal>;
}
