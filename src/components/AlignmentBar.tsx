import React from 'react';
import { ArrowRight, Scissors } from 'lucide-react';
import type { SelectionAnalysis } from '../types/alignment';

interface AlignmentBarProps {
  analysis: SelectionAnalysis | null;
  isEditingSource: boolean;
  onDeleteSelection: () => void;
}

export const AlignmentBar: React.FC<AlignmentBarProps> = ({
  analysis,
  isEditingSource,
  onDeleteSelection,
}) => {
  if (isEditingSource) {
    return (
      <footer className="alignment-bar">
        <span className="bar-text">
          输入或粘贴原文，按 Ctrl+Enter 或点击开始翻译进入双栏对照。
        </span>
      </footer>
    );
  }

  if (analysis && analysis.selectedTargetText) {
    const shortTarget =
      analysis.selectedTargetText.length > 36
        ? `${analysis.selectedTargetText.slice(0, 36)}...`
        : analysis.selectedTargetText;
    const shortSource =
      analysis.predictedDeletionSummary.length > 40
        ? `${analysis.predictedDeletionSummary.slice(0, 40)}...`
        : analysis.predictedDeletionSummary;

    return (
      <footer className="alignment-bar alignment-bar-active">
        <div className="alignment-flow">
          <span className="bar-label">选中译文</span>
          <span className="bar-quote">{shortTarget}</span>
          {analysis.willDeleteSource ? (
            <>
              <ArrowRight size={13} strokeWidth={1.5} className="bar-arrow" />
              <span className="bar-label">对应原文</span>
              <span className="bar-quote-highlight">{shortSource}</span>
              <span className="bar-meta">删除右侧将同步移除左侧对应部分</span>
            </>
          ) : (
            <span className="bar-meta">{analysis.predictedDeletionSummary}</span>
          )}
        </div>

        {analysis.willDeleteSource ? (
          <button type="button" className="btn-danger" onClick={onDeleteSelection}>
            <Scissors size={13} strokeWidth={1.5} />
            <span>同步删除原文</span>
          </button>
        ) : null}
      </footer>
    );
  }

  return (
    <footer className="alignment-bar">
      <span className="bar-text">
        选中右侧译文可高亮左侧对应原文；删除右侧译文将同步修改左侧原文，支持 Ctrl+Z 撤销。
      </span>
    </footer>
  );
};
