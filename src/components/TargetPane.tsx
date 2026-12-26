import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Languages, Loader2, Scissors } from 'lucide-react';
import type { LanguageCode, ParagraphPair, SelectionAnalysis } from '../types/alignment';
import { getLanguageMeta } from '../core/languages';
import {
  getSentenceBoundsInParagraph,
  renderParagraphTarget,
  type TextRange,
} from '../core/deletionEngine';

interface TargetPaneProps {
  paragraphs: ParagraphPair[];
  globalStartIndex: number;
  activeParagraphId: string | null;
  targetLang: LanguageCode;
  selectionAnalysis: SelectionAnalysis | null;
  isEditingSource: boolean;
  isTranslating: boolean;
  fontSize: number;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: () => void;
  onActiveParagraphChange: (paragraphId: string | null) => void;
  onSelectionChange: (paragraphId: string | null, start: number, end: number) => void;
  onParagraphTargetEdit: (paragraphId: string, newText: string, hintRange?: TextRange) => void;
  onCopyTarget: () => void;
  onTranslateCurrentPage: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  paragraphId: string;
  start: number;
  end: number;
  selectedText: string;
}

interface ParagraphEditorProps {
  paragraph: ParagraphPair;
  globalIndex: number;
  isActiveRow: boolean;
  targetLang: LanguageCode;
  selectionAnalysis: SelectionAnalysis | null;
  fontSize: number;
  onActiveParagraphChange: (paragraphId: string | null) => void;
  onSelectionChange: (paragraphId: string | null, start: number, end: number) => void;
  onParagraphTargetEdit: (paragraphId: string, newText: string, hintRange?: TextRange) => void;
  onOpenContextMenu: (menu: ContextMenuState) => void;
}

const ParagraphTargetEditor: React.FC<ParagraphEditorProps> = ({
  paragraph,
  globalIndex,
  isActiveRow,
  targetLang,
  selectionAnalysis,
  fontSize,
  onActiveParagraphChange,
  onSelectionChange,
  onParagraphTargetEdit,
  onOpenContextMenu,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingHintRef = useRef<TextRange | undefined>(undefined);
  const isComposingRef = useRef(false);

  const value = useMemo(
    () => renderParagraphTarget(paragraph, targetLang),
    [paragraph, targetLang]
  );

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(28, el.scrollHeight)}px`;
  }, [value, fontSize]);

  const activeTargetHighlights = useMemo(() => {
    if (!selectionAnalysis || selectionAnalysis.matches.length === 0) return [];
    const bounds = getSentenceBoundsInParagraph(paragraph, targetLang);
    const ranges: TextRange[] = [];
    for (const m of selectionAnalysis.matches) {
      if (m.paragraphId !== paragraph.id) continue;
      const b = bounds.find((x) => paragraph.sentences[x.sentenceIndex]?.id === m.sentenceId);
      if (!b) continue;
      ranges.push({
        start: b.tgtStart + m.tgtStart,
        end: b.tgtStart + m.tgtEnd,
      });
    }
    return ranges;
  }, [paragraph, selectionAnalysis, targetLang]);

  const mirrorSegments = useMemo(() => {
    if (!value) return [];
    if (activeTargetHighlights.length === 0) return [{ text: value, active: false }];

    const points = new Set<number>([0, value.length]);
    for (const r of activeTargetHighlights) {
      points.add(Math.max(0, Math.min(value.length, r.start)));
      points.add(Math.max(0, Math.min(value.length, r.end)));
    }
    const sorted = Array.from(points).sort((a, b) => a - b);
    const out: Array<{ text: string; active: boolean }> = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const active = activeTargetHighlights.some((r) => r.start <= a && r.end >= b);
      out.push({ text: value.slice(a, b), active });
    }
    return out;
  }, [value, activeTargetHighlights]);

  const emitSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    onActiveParagraphChange(paragraph.id);
    onSelectionChange(paragraph.id, el.selectionStart, el.selectionEnd);
  };

  useEffect(() => {
    const onDocSelectionChange = () => {
      const el = textareaRef.current;
      if (!el) return;
      if (document.activeElement === el) {
        onActiveParagraphChange(paragraph.id);
        onSelectionChange(paragraph.id, el.selectionStart, el.selectionEnd);
      }
    };
    document.addEventListener('selectionchange', onDocSelectionChange);
    return () => document.removeEventListener('selectionchange', onDocSelectionChange);
  }, [onActiveParagraphChange, onSelectionChange, paragraph.id]);

  const captureHintRange = () => {
    const el = textareaRef.current;
    if (!el) return;
    pendingHintRef.current = {
      start: el.selectionStart,
      end: el.selectionEnd,
    };
  };

  return (
    <div
      className={`paragraph-row ${isActiveRow ? 'is-active' : ''}`}
      data-paragraph-id={paragraph.id}
    >
      <span className="para-gutter">{String(globalIndex + 1).padStart(2, '0')}</span>
      <div className="para-content">
        {paragraph.isCodeBlock ? (
          <div className="code-block-wrap">
            <div className="code-block-label">代码块 · 原样保留</div>
            <pre className="code-block-pre">{value}</pre>
          </div>
        ) : !paragraph.translated && !value ? (
          <div className="untranslated-placeholder">待翻译段落</div>
        ) : (
          <div className="target-editor-wrap">
            <div className="target-mirror" aria-hidden="true">
              {mirrorSegments.map((seg, i) =>
                seg.active ? (
                  <span key={i} className="tgt-highlight-span">
                    {seg.text}
                  </span>
                ) : (
                  <span key={i}>{seg.text}</span>
                )
              )}
              {value.endsWith('\n') ? '\u200b' : null}
            </div>
            <textarea
              ref={textareaRef}
              className="target-textarea"
              value={value}
              rows={1}
              spellCheck={false}
              onFocus={() => onActiveParagraphChange(paragraph.id)}
              onChange={(e) => {
                if (isComposingRef.current) return;
                const hint = pendingHintRef.current;
                pendingHintRef.current = undefined;
                onParagraphTargetEdit(paragraph.id, e.target.value, hint);
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const hint = pendingHintRef.current;
                pendingHintRef.current = undefined;
                onParagraphTargetEdit(paragraph.id, e.currentTarget.value, hint);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' || e.key === 'Delete') {
                  captureHintRange();
                }
              }}
              onCut={captureHintRange}
              onSelect={emitSelection}
              onMouseUp={emitSelection}
              onKeyUp={(e) => {
                if (e.shiftKey || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') {
                  emitSelection();
                }
              }}
              onDoubleClick={emitSelection}
              onContextMenu={(e) => {
                const el = textareaRef.current;
                if (!el) return;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                if (end > start) {
                  e.preventDefault();
                  onActiveParagraphChange(paragraph.id);
                  onSelectionChange(paragraph.id, start, end);
                  onOpenContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    paragraphId: paragraph.id,
                    start,
                    end,
                    selectedText: value.slice(start, end),
                  });
                }
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export const TargetPane: React.FC<TargetPaneProps> = ({
  paragraphs,
  globalStartIndex,
  activeParagraphId,
  targetLang,
  selectionAnalysis,
  isEditingSource,
  isTranslating,
  fontSize,
  scrollRef,
  onScroll,
  onActiveParagraphChange,
  onSelectionChange,
  onParagraphTargetEdit,
  onCopyTarget,
  onTranslateCurrentPage,
}) => {
  const [copied, setCopied] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [contextMenu]);

  const targetCharCount = useMemo(
    () => paragraphs.reduce((sum, p) => sum + renderParagraphTarget(p, targetLang).length, 0),
    [paragraphs, targetLang]
  );

  const untranslatedInView = useMemo(
    () => paragraphs.filter((p) => !p.isCodeBlock && !p.translated).length,
    [paragraphs]
  );

  const tgtMeta = getLanguageMeta(targetLang === 'auto' ? 'en' : targetLang);

  const handleCopy = () => {
    onCopyTarget();
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <section className="pane">
      <div className="pane-header">
        <div className="pane-title-group">
          <h2 className="pane-title">译文</h2>
          <span className="pane-meta tabular-readout">
            {isEditingSource
              ? tgtMeta.label
              : `${tgtMeta.label} · ${targetCharCount.toLocaleString()} 字符`}
          </span>
        </div>

        {!isEditingSource ? (
          <div className="pane-actions">
            {untranslatedInView > 0 ? (
              <button
                type="button"
                className="btn-ghost"
                onClick={onTranslateCurrentPage}
                disabled={isTranslating}
              >
                {isTranslating ? (
                  <Loader2 size={13} strokeWidth={1.5} className="spin" />
                ) : (
                  <Languages size={13} strokeWidth={1.5} />
                )}
                <span>翻译本页（{untranslatedInView}）</span>
              </button>
            ) : null}
            <button type="button" className="btn-ghost" onClick={handleCopy}>
              {copied ? <Check size={13} strokeWidth={1.5} /> : <Copy size={13} strokeWidth={1.5} />}
              <span>{copied ? '已复制' : '复制'}</span>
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
          <div className="empty-target-state">
            {isTranslating ? (
              <>
                <Loader2 size={20} strokeWidth={1.5} className="spin empty-icon" />
                <div className="empty-title">正在翻译</div>
                <div className="empty-desc">正在批量请求翻译并构建段落对齐。</div>
              </>
            ) : (
              <>
                <div className="empty-title">尚未翻译</div>
                <div className="empty-desc">在左侧输入或导入原文，点击开始翻译或按 Ctrl+Enter。</div>
                <button type="button" className="btn-primary" onClick={onTranslateCurrentPage}>
                  开始翻译
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="aligned-list">
            {paragraphs.map((p, idx) => (
              <ParagraphTargetEditor
                key={p.id}
                paragraph={p}
                globalIndex={globalStartIndex + idx}
                isActiveRow={activeParagraphId === p.id}
                targetLang={targetLang}
                selectionAnalysis={selectionAnalysis}
                fontSize={fontSize}
                onActiveParagraphChange={onActiveParagraphChange}
                onSelectionChange={onSelectionChange}
                onParagraphTargetEdit={onParagraphTargetEdit}
                onOpenContextMenu={setContextMenu}
              />
            ))}
          </div>
        )}
      </div>

      {contextMenu ? (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="context-menu-item danger"
            onClick={() => {
              const el = document.querySelector<HTMLTextAreaElement>(
                `.paragraph-row[data-paragraph-id="${contextMenu.paragraphId}"] textarea`
              );
              if (el) {
                const next =
                  el.value.slice(0, contextMenu.start) + el.value.slice(contextMenu.end);
                onParagraphTargetEdit(contextMenu.paragraphId, next, {
                  start: contextMenu.start,
                  end: contextMenu.end,
                });
                el.focus();
                el.setSelectionRange(contextMenu.start, contextMenu.start);
              }
              setContextMenu(null);
            }}
          >
            <Scissors size={13} strokeWidth={1.5} />
            <span>同步删除译文与对应原文</span>
          </button>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              void navigator.clipboard.writeText(contextMenu.selectedText);
              setContextMenu(null);
            }}
          >
            <Copy size={13} strokeWidth={1.5} />
            <span>复制选中译文</span>
          </button>
        </div>
      ) : null}
    </section>
  );
};
