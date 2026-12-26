import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Languages, Loader2, Square } from 'lucide-react';

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalBlocks: number;
  translatedBlocks: number;
  isTranslating: boolean;
  progress: { completedBatches: number; totalBatches: number } | null;
  onPageChange: (page: number) => void;
  onTranslateCurrentPage: () => void;
  onTranslateAll: () => void;
  onCancelTranslate: () => void;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  totalPages,
  totalBlocks,
  translatedBlocks,
  isTranslating,
  progress,
  onPageChange,
  onTranslateCurrentPage,
  onTranslateAll,
  onCancelTranslate,
}) => {
  const [jumpInput, setJumpInput] = useState('');

  if (totalPages <= 1 && !isTranslating) {
    return null;
  }

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(jumpInput);
    if (Number.isInteger(num) && num >= 1 && num <= totalPages) {
      onPageChange(num);
      setJumpInput('');
    }
  };

  const pct =
    progress && progress.totalBatches > 0
      ? Math.min(100, Math.round((progress.completedBatches / progress.totalBatches) * 100))
      : 0;

  return (
    <div className="pagination-bar">
      <div className="pagination-left">
        <span className="pagination-meta tabular-readout">
          第 {currentPage} / {totalPages} 页 · 共 {totalBlocks} 段 · 已翻译 {translatedBlocks} 段
        </span>

        {isTranslating && progress ? (
          <div className="progress-inline">
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="pagination-meta tabular-readout">
              {progress.completedBatches} / {progress.totalBatches} 批（{pct}%）
            </span>
            <button type="button" className="btn-neutral" onClick={onCancelTranslate}>
              <Square size={11} strokeWidth={1.75} />
              <span>停止</span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="pagination-controls">
        {totalPages > 1 ? (
          <>
            <button
              type="button"
              className="btn-neutral"
              disabled={currentPage <= 1}
              onClick={() => onPageChange(currentPage - 1)}
              title="上一页"
            >
              <ChevronLeft size={13} strokeWidth={1.5} />
              <span>上一页</span>
            </button>

            <form onSubmit={handleJump} className="page-jump-form">
              <input
                type="text"
                className="page-jump-input tabular-readout"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder={String(currentPage)}
                aria-label="跳转页码"
              />
            </form>

            <button
              type="button"
              className="btn-neutral"
              disabled={currentPage >= totalPages}
              onClick={() => onPageChange(currentPage + 1)}
              title="下一页"
            >
              <span>下一页</span>
              <ChevronRight size={13} strokeWidth={1.5} />
            </button>
          </>
        ) : null}

        {!isTranslating && totalPages > 1 ? (
          <>
            <button type="button" className="btn-neutral" onClick={onTranslateCurrentPage}>
              <Languages size={13} strokeWidth={1.5} />
              <span>翻译当前页</span>
            </button>
            <button type="button" className="btn-neutral" onClick={onTranslateAll}>
              <Languages size={13} strokeWidth={1.5} />
              <span>翻译全文</span>
            </button>
          </>
        ) : null}

        {isTranslating && !progress ? (
          <span className="inline-loading">
            <Loader2 size={13} strokeWidth={1.5} className="spin" />
            <span>翻译中</span>
          </span>
        ) : null}
      </div>
    </div>
  );
};
