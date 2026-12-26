import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Edit3, RotateCcw } from 'lucide-react';
import type { DeletedGhost, ParagraphPair, SelectionAnalysis } from '../types/alignment';

interface SourcePaneProps {
  paragraphs: ParagraphPair[];
  globalStartIndex: number;
  activeParagraphId: string | null;
  ghosts: DeletedGhost[];
  selectionAnalysis: SelectionAnalysis | null;
  isEditingSource: boolean;
  rawSourceText: string;
  detectedLangLabel?: string;
  fontSize: number;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: () => void;
  onRawSourceChange: (text: string) => void;
  onEnterEditSource: () => void;
  onTranslate: () => void;
  onRestoreOriginal: () => void;
  onCopySource: () => void;
}

interface TextSegment {
  text: string;
  highlighted: boolean;
  ghostBefore?: DeletedGhost;
}

export const SourcePane: React.FC<SourcePaneProps> = ({
  paragraphs,
  globalStartIndex,
  activeParagraphId,
  ghosts,
  selectionAnalysis,
  isEditingSource,
  rawSourceText,
  detectedLangLabel,
  fontSize,
  scrollRef,
  onScroll,
  onRawSourceChange,
  onEnterEditSource,
  onTranslate,
  onRestoreOriginal,
  onCopySource,
}) => {
  const [copied, setCopied] = useState(false);
  const firstHighlightRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isEditingSource && firstHighlightRef.current) {
      firstHighlightRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectionAnalysis, isEditingSource]);

  const stats = useMemo(() => {
    const originalLen = paragraphs.reduce((sum, p) => sum + p.originalSource.length, 0);
    const currentLen = paragraphs.reduce((sum, p) => sum + p.currentSource.length, 0);
    return {
      currentLen,
      diff: currentLen - originalLen,
      modified: paragraphs.some((p) => p.currentSource !== p.originalSource),
    };
  }, [paragraphs]);

  const handleCopy = () => {
    onCopySource();
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const renderSentenceContent = (
    paragraphId: string,
    sentence: ParagraphPair['sentences'][number]
  ) => {
    const activeMatches = (selectionAnalysis?.matches ?? []).filter(
      (m) => m.paragraphId === paragraphId && m.sentenceId === sentence.id
    );
    const activeGhosts = ghosts.filter(
      (g) => g.paragraphId === paragraphId && g.sentenceId === sentence.id
    );

    if (!sentence.currentSource) {
      const latestGhost = activeGhosts[activeGhosts.length - 1];
      return (
        <span className="deleted-ghost">
          -{latestGhost ? latestGhost.deletedText : '已同步移除'}
        </span>
      );
    }

    const text = sentence.currentSource;
    const points = new Set<number>([0, text.length]);
    const highlightRanges = activeMatches
      .map((m) => ({
        start: Math.max(0, Math.min(text.length, m.srcStart)),
        end: Math.max(0, Math.min(text.length, m.srcEnd)),
      }))
      .filter((r) => r.end > r.start);

    for (const r of highlightRanges) {
      points.add(r.start);
      points.add(r.end);
    }

    const ghostByOffset = new Map<number, DeletedGhost>();
    for (const g of activeGhosts) {
      const clamped = Math.max(0, Math.min(text.length, g.sentenceOffset));
      points.add(clamped);
      const existing = ghostByOffset.get(clamped);
      ghostByOffset.set(
        clamped,
        existing ? { ...existing, deletedText: `${existing.deletedText} ${g.deletedText}` } : g
      );
    }

    const sortedPoints = Array.from(points).sort((a, b) => a - b);
    const segments: TextSegment[] = [];

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const a = sortedPoints[i];
      const b = sortedPoints[i + 1];
      const isHighlighted = highlightRanges.some((r) => r.start <= a && r.end >= b);
      segments.push({
        text: text.slice(a, b),
        highlighted: isHighlighted,
        ghostBefore: ghostByOffset.get(a),
      });
    }

    const endGhost = ghostByOffset.get(text.length);
    let assignedFirstHighlight = false;

    return (
      <>
        {segments.map((seg, idx) => {
          if (seg.highlighted) {
            const attachRef = !assignedFirstHighlight;
            assignedFirstHighlight = true;
            return (
              <React.Fragment key={idx}>
                {seg.ghostBefore ? (
                  <span className="deleted-ghost">-{seg.ghostBefore.deletedText}</span>
                ) : null}
                <mark
                  ref={attachRef ? firstHighlightRef : undefined}
                  className="src-highlight"
                  title="对应右侧选中译文"
                >
                  {seg.text}
                </mark>
              </React.Fragment>
            );
          }

          return (
            <React.Fragment key={idx}>
              {seg.ghostBefore ? (
                <span className="deleted-ghost">-{seg.ghostBefore.deletedText}</span>
              ) : null}
              <span>{seg.text}</span>
            </React.Fragment>
          );
        })}
        {endGhost ? <span className="deleted-ghost">-{endGhost.deletedText}</span> : null}
      </>
    );
  };

  const metaParts: string[] = [];
  if (!isEditingSource && detectedLangLabel) metaParts.push(detectedLangLabel);
  metaParts.push(`${(isEditingSource ? rawSourceText.length : stats.currentLen).toLocaleString()} 字`);
  if (stats.modified) metaParts.push(`已精简 ${stats.diff} 字`);

  return (
    <section className="pane">
      <div className="pane-header">
        <div className="pane-title-group">
          <h2 className="pane-title">原文</h2>
          <span className="pane-meta tabular-readout">{metaParts.join(' · ')}</span>
        </div>

        {!isEditingSource ? (
          <div className="pane-actions">
            <button type="button" className="btn-ghost" onClick={handleCopy}>
              {copied ? <Check size={13} strokeWidth={1.5} /> : <Copy size={13} strokeWidth={1.5} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
            {stats.modified ? (
              <button type="button" className="btn-ghost" onClick={onRestoreOriginal}>
                <RotateCcw size={13} strokeWidth={1.5} />
                <span>恢复原文</span>
              </button>
            ) : null}
            <button type="button" className="btn-ghost" onClick={onEnterEditSource}>
              <Edit3 size={13} strokeWidth={1.5} />
              <span>编辑</span>
            </button>
          </div>
        ) : null}
      </div>

      <div
        ref={scrollRef}
        className={`pane-body ${isEditingSource ? 'is-editing' : ''}`}
        style={{ fontSize: `${fontSize}px` }}
        onScroll={onScroll}
      >
        {isEditingSource ? (
          <textarea
            className="raw-source-editor"
            value={rawSourceText}
            spellCheck={false}
            onChange={(e) => onRawSourceChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                onTranslate();
              }
            }}
            placeholder="输入或粘贴原文，按 Ctrl+Enter 或点击开始翻译..."
            style={{ fontSize: `${fontSize}px` }}
            autoFocus
          />
        ) : (
          <div className="aligned-list">
            {paragraphs.map((p, idx) => {
              const num = globalStartIndex + idx + 1;
              const isActiveRow = activeParagraphId === p.id;
              return (
                <div
                  key={p.id}
                  className={`paragraph-row ${isActiveRow ? 'is-active' : ''}`}
                  data-paragraph-id={p.id}
                >
                  <span className="para-gutter">{String(num).padStart(2, '0')}</span>
                  <div className="para-content">
                    {p.isCodeBlock ? (
                      <div className="code-block-wrap">
                        <div className="code-block-label">代码块 · 原样保留</div>
                        <pre className="code-block-pre">{p.currentSource}</pre>
                      </div>
                    ) : (
                      <div className="para-text">
                        {p.sentences.map((s) => (
                          <span key={s.id} className="sentence-span">
                            {s.leadingSpace}
                            {renderSentenceContent(p.id, s)}
                            {s.trailingSpace}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
