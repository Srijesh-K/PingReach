import React, { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  Music,
} from 'lucide-react';
import { DataPacket, MessageKind } from '../types/chat';
import { resolveMediaUrl } from '../services/fileUploadService';

interface DataPacketCardProps {
  kind: MessageKind;
  packet: DataPacket;
}

export function DataPacketCard({ kind, packet }: DataPacketCardProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const isWebLink =
    packet.category === 'Web Link' &&
    Boolean(packet.fieldOneValue && /^https?:\/\//i.test(packet.fieldOneValue));
  const linkUrl = isWebLink ? packet.fieldOneValue! : '';
  const linkHost = (() => {
    if (!linkUrl) return '';
    try {
      return new URL(linkUrl).hostname;
    } catch {
      return '';
    }
  })();

  const isDirectFile =
    !isWebLink &&
    (packet.fieldOneLabel === 'File URL' ||
      Boolean(
        packet.fieldOneValue &&
          (packet.fieldOneValue.startsWith('http') ||
            packet.fieldOneValue.startsWith('firestore-media://'))
      ));
  const fileUrl = isDirectFile ? packet.fieldOneValue! : '';
  const isInternalMedia = fileUrl.startsWith('firestore-media://');
  const [resolvedFileUrl, setResolvedFileUrl] = useState<string>(() =>
    isInternalMedia ? '' : fileUrl
  );

  useEffect(() => {
    let cancelled = false;
    if (!fileUrl) {
      setResolvedFileUrl('');
      return;
    }
    if (!isInternalMedia) {
      setResolvedFileUrl(fileUrl);
      return;
    }
    resolveMediaUrl(fileUrl)
      .then((res) => {
        if (!cancelled) setResolvedFileUrl(res.url);
      })
      .catch((err) => {
        console.warn('Could not resolve media preview:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [fileUrl, isInternalMedia]);
  const mime = packet.fileMimeType?.toLowerCase() || '';
  const fname = packet.fileName?.toLowerCase() || packet.title.toLowerCase();

  const isVoiceNote = packet.category === 'Voice Note';
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(fname);
  const isAudio = isVoiceNote || mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(fname);
  const isVideo = !isAudio && (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/i.test(fname));

  const serializeForClipboard = (): string => {
    if (linkUrl) {
      return linkUrl;
    }
    if (fileUrl) {
      return fileUrl;
    }
    if (kind === 'data_record') {
      const lines = [`${packet.title} (${packet.category})`];
      if (packet.fieldOneValue) {
        lines.push(`${packet.fieldOneLabel || 'Field 1'}: ${packet.fieldOneValue}`);
      }
      if (packet.fieldTwoValue) {
        lines.push(`${packet.fieldTwoLabel || 'Field 2'}: ${packet.fieldTwoValue}`);
      }
      if (packet.fieldThreeValue) {
        lines.push(`${packet.fieldThreeLabel || 'Field 3'}: ${packet.fieldThreeValue}`);
      }
      return lines.join('\n');
    }
    return packet.payloadBody || packet.title;
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(serializeForClipboard());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = async () => {
    const downloadNameBase =
      packet.fileName ||
      `${packet.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    if (fileUrl) {
      if (downloading) return;
      setDownloading(true);
      try {
        const targetUrl = resolvedFileUrl || (await resolveMediaUrl(fileUrl)).url;
        const res = await fetch(targetUrl);
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = packet.fileName || packet.title || 'download';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        return;
      } catch {
        // Fallback if CORS blocks blob fetch: open direct attachment URL
        if (!isInternalMedia) {
          const a = document.createElement('a');
          a.href = fileUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.download = packet.fileName || packet.title;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
        return;
      } finally {
        setDownloading(false);
      }
    }

    let content = packet.payloadBody || '';
    let downloadName = downloadNameBase;
    let fileMime = packet.fileMimeType || 'text/plain;charset=utf-8';

    if (kind === 'data_record') {
      const recordObj: Record<string, string> = {
        title: packet.title,
        category: packet.category,
      };
      if (packet.fieldOneValue) {
        recordObj[packet.fieldOneLabel || 'field_1'] = packet.fieldOneValue;
      }
      if (packet.fieldTwoValue) {
        recordObj[packet.fieldTwoLabel || 'field_2'] = packet.fieldTwoValue;
      }
      if (packet.fieldThreeValue) {
        recordObj[packet.fieldThreeLabel || 'field_3'] = packet.fieldThreeValue;
      }
      content = JSON.stringify(recordObj, null, 2);
      downloadName = `${downloadName || 'record'}.json`;
      fileMime = 'application/json;charset=utf-8';
    } else if (kind === 'code_snippet') {
      const extMap: Record<string, string> = {
        JSON: 'json',
        CSV: 'csv',
        TypeScript: 'ts',
        Python: 'py',
        SQL: 'sql',
        Text: 'txt',
      };
      const ext = extMap[packet.codeLanguage || 'Text'] || 'txt';
      if (!downloadName.includes('.')) {
        downloadName = `${downloadName}.${ext}`;
      }
    } else if (!downloadName.includes('.')) {
      downloadName = `${downloadName}.txt`;
    }

    const blob = new Blob([content], { type: fileMime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const Icon = isWebLink
    ? Link2
    : isVoiceNote
    ? Mic
    : isImage
    ? ImageIcon
    : isVideo
    ? Film
    : isAudio
    ? Music
    : kind === 'data_record'
    ? Database
    : kind === 'code_snippet'
    ? Code2
    : FileText;

  return (
    <div className="mt-2 rounded-xl bg-white/95 border border-black/10 overflow-hidden text-left shadow-xs">
      {/* Header bar */}
      <div className="px-3.5 py-2.5 bg-neutral-50/90 border-b border-neutral-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#008069]/10 text-[#008069] flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#111B21] truncate">
              {isVoiceNote ? packet.title : (packet.fileName || packet.title)}
            </p>
            <p className="text-[11px] text-neutral-500 truncate">
              {isWebLink ? (linkHost ? `Web Link · ${linkHost}` : 'Web Link') : packet.category}
              {packet.fieldTwoLabel === 'Duration' && packet.fieldTwoValue ? ` · ${packet.fieldTwoValue}` : ''}
              {packet.fieldTwoLabel === 'Size' && packet.fieldTwoValue ? ` · ${packet.fieldTwoValue}` : ''}
              {packet.fieldThreeLabel === 'Size' && packet.fieldThreeValue ? ` · ${packet.fieldThreeValue}` : ''}
              {packet.codeLanguage ? ` · ${packet.codeLanguage}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isInternalMedia && (
            <button
              type="button"
              onClick={handleCopy}
              title={linkUrl || fileUrl ? 'Copy Link' : 'Copy Data'}
              className="px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200/70 rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-[#008069]" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : linkUrl || fileUrl ? 'Link' : 'Copy'}</span>
            </button>
          )}
          {isWebLink ? (
            <a
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open link in new tab"
              className="px-2.5 py-1 text-[11px] font-semibold bg-[#008069] hover:bg-[#006D59] text-white rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open</span>
            </a>
          ) : (
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              title={fileUrl ? 'Download to device' : 'Save file'}
              className="px-2.5 py-1 text-[11px] font-medium text-[#008069] hover:bg-[#008069]/10 rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>{downloading ? 'Saving...' : fileUrl ? 'Download' : 'Save'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Body / Preview */}
      {isWebLink ? (
        <a
          href={linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block p-3 bg-white hover:bg-[#F8FAF9] transition-colors space-y-1.5 group/link"
        >
          <p className="text-xs font-mono text-[#0284C7] group-hover/link:underline break-all flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#008069]" />
            <span>{linkUrl}</span>
          </p>
          {packet.fieldTwoValue && (
            <p className="text-xs text-neutral-600 break-words">{packet.fieldTwoValue}</p>
          )}
        </a>
      ) : isDirectFile && fileUrl ? (
        <div>
          {isImage && (
            <div className="p-2 bg-neutral-900/90 flex items-center justify-center min-h-[120px]">
              {resolvedFileUrl ? (
                <a href={resolvedFileUrl} target="_blank" rel="noopener noreferrer" className="block max-w-full">
                  <img
                    src={resolvedFileUrl}
                    alt={packet.fileName || 'Image'}
                    loading="lazy"
                    className="max-h-80 w-auto max-w-full rounded-lg object-contain mx-auto hover:opacity-95 transition-opacity"
                  />
                </a>
              ) : (
                <Loader2 className="w-5 h-5 animate-spin text-white/70" />
              )}
            </div>
          )}

          {isVideo && (
            <div className="p-2 bg-black flex items-center justify-center min-h-[120px]">
              {resolvedFileUrl ? (
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={resolvedFileUrl}
                  className="max-h-80 w-full rounded-lg"
                />
              ) : (
                <Loader2 className="w-5 h-5 animate-spin text-white/70" />
              )}
            </div>
          )}

          {isAudio && (
            <div className="p-3.5 bg-neutral-100 flex items-center justify-center">
              {resolvedFileUrl ? (
                <audio controls src={resolvedFileUrl} className="w-full" />
              ) : (
                <Loader2 className="w-4 h-4 animate-spin text-[#008069]" />
              )}
            </div>
          )}

          {!isImage && !isVideo && !isAudio && (
            <div className="p-4 bg-neutral-50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-8 h-8 text-[#008069] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111B21] truncate">{packet.fileName || packet.title}</p>
                  <p className="text-[11px] text-neutral-500">{packet.fieldTwoValue || packet.fileMimeType || 'File Attachment'}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownload}
                className="px-3 py-1.5 bg-[#008069] hover:bg-[#006D59] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                {downloading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{downloading ? 'Saving...' : 'Download'}</span>
              </button>
            </div>
          )}
        </div>
      ) : kind === 'data_record' ? (
        <div className="p-3 space-y-2 text-xs">
          {packet.fieldOneValue && (
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 pb-1.5 border-b border-neutral-100">
              <span className="text-neutral-500 font-medium">
                {packet.fieldOneLabel || 'Field 1'}
              </span>
              <span className="font-mono text-[#111B21] break-all">{packet.fieldOneValue}</span>
            </div>
          )}
          {packet.fieldTwoValue && (
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 pb-1.5 border-b border-neutral-100">
              <span className="text-neutral-500 font-medium">
                {packet.fieldTwoLabel || 'Field 2'}
              </span>
              <span className="font-mono text-[#111B21] break-all">{packet.fieldTwoValue}</span>
            </div>
          )}
          {packet.fieldThreeValue && (
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
              <span className="text-neutral-500 font-medium">
                {packet.fieldThreeLabel || 'Field 3'}
              </span>
              <span className="text-[#111B21] break-words">{packet.fieldThreeValue}</span>
            </div>
          )}
        </div>
      ) : (
        packet.payloadBody && (
          <pre className="p-3 text-[11px] leading-relaxed font-mono bg-[#111B21] text-emerald-100 overflow-x-auto max-h-52">
            <code>{packet.payloadBody}</code>
          </pre>
        )
      )}
    </div>
  );
}
