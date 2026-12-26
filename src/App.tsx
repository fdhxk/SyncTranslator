import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RefreshCw, RotateCcw, X } from 'lucide-react';
import type {
  AppConfig,
  DeletedGhost,
  EngineId,
  LanguageCode,
  ParagraphPair,
  SelectionAnalysis,
  TranslateProgress,
} from './types/alignment';
import { detectTextLanguage, getLanguageMeta, normalizeEdgeLang } from './core/languages';
import { splitDocumentBlocks, splitSentences } from './core/sentenceSplitter';
import { createAlignmentSpans } from './core/aligner';
import {
  analyzeTargetSelection,
  applyTargetParagraphEdit,
  buildParagraphSourceString,
  renderParagraphSource,
  renderParagraphTarget,
  type TextRange,
} from './core/deletionEngine';
import {
  canRedo,
  canUndo,
  createHistoryState,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from './core/historyStore';
import { DEMO_SAMPLES, buildParagraphsFromDemo } from './core/demoSamples';
import {
  cancelTranslation,
  copyText,
  getConfig,
  openTextFile,
  runTranslation,
  saveConfig,
  saveTextFile,
  subscribeTranslateProgress,
} from './services/bridge';
import { Toolbar } from './components/Toolbar';
import { SourcePane } from './components/SourcePane';
import { TargetPane } from './components/TargetPane';
import { AlignmentBar } from './components/AlignmentBar';
import { InspectorDrawer } from './components/InspectorDrawer';
import { PaginationBar } from './components/PaginationBar';

interface ToastState {
  id: number;
  message: string;
  showUndo?: boolean;
}

interface ErrorBannerState {
  message: string;
}

const PAGE_SIZE = 20;
const LARGE_DOC_BLOCK_THRESHOLD = 40;

let idCounter = 0;
function uid(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now()}_${idCounter}`;
}

export const App: React.FC = () => {
  const initialDemo = DEMO_SAMPLES[0];
  const [config, setConfig] = useState<AppConfig>({
    engine: 'volc',
    sourceLang: initialDemo.sourceLang,
    targetLang: initialDemo.targetLang,
    customApi: {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      systemPrompt: '',
    },
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'qwen2.5:7b',
    theme: 'light',
    fontSize: 15,
    autoTranslate: false,
  });

  const [rawSourceText, setRawSourceText] = useState<string>(() =>
    buildParagraphsFromDemo(initialDemo)
      .map((p) => p.originalSource)
      .join('\n\n')
  );
  const [isEditingSource, setIsEditingSource] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [progress, setProgress] = useState<TranslateProgress | null>(null);
  const [errorBanner, setErrorBanner] = useState<ErrorBannerState | null>(null);
  const [detectedLangLabel, setDetectedLangLabel] = useState<string | undefined>(
    getLanguageMeta(initialDemo.sourceLang).label
  );

  const [history, setHistory] = useState<HistoryState>(() =>
    createHistoryState(buildParagraphsFromDemo(initialDemo))
  );
  const [ghosts, setGhosts] = useState<DeletedGhost[]>([]);
  const [activeParagraphId, setActiveParagraphId] = useState<string | null>(null);
  const [activeSelection, setActiveSelection] = useState<{
    paragraphId: string;
    start: number;
    end: number;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [splitRatio, setSplitRatio] = useState(50);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollingLockRef = useRef<'left' | 'right' | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const ghostTimerRef = useRef<number | null>(null);
  const autoTranslateTimerRef = useRef<number | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);

  const showToast = useCallback((message: string, showUndo = false) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, showUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, showUndo ? 4500 : 3000);
  }, []);

  useEffect(() => {
    void getConfig().then((saved) => {
      setConfig((prev) => ({
        ...prev,
        ...saved,
        customApi: {
          ...prev.customApi,
          ...(saved.customApi ?? {}),
        },
        sourceLang:
          saved.sourceLang === 'auto' && saved.targetLang === 'en'
            ? prev.sourceLang
            : saved.sourceLang,
      }));
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', config.theme);
  }, [config.theme]);

  useEffect(() => {
    return subscribeTranslateProgress((p) => {
      if (p.requestId === activeRequestIdRef.current) {
        setProgress(p);
      }
    });
  }, []);

  const updateConfig = useCallback((partial: Partial<AppConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...partial };
      void saveConfig(partial);
      return next;
    });
  }, []);

  const paragraphs = history.present.paragraphs;
  const totalPages = Math.max(1, Math.ceil(paragraphs.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * PAGE_SIZE;
  const visibleParagraphs = useMemo(
    () => paragraphs.slice(pageStartIdx, pageStartIdx + PAGE_SIZE),
    [paragraphs, pageStartIdx]
  );
  const translatedBlocksCount = useMemo(
    () => paragraphs.filter((p) => p.translated || p.isCodeBlock).length,
    [paragraphs]
  );

  const selectionAnalysis: SelectionAnalysis | null = useMemo(() => {
    if (!activeSelection || activeSelection.start === activeSelection.end) {
      return null;
    }
    return analyzeTargetSelection(
      paragraphs,
      activeSelection.paragraphId,
      activeSelection.start,
      activeSelection.end,
      config.targetLang
    );
  }, [activeSelection, paragraphs, config.targetLang]);

  const buildParagraphFromTranslations = useCallback(
    (
      blockRaw: string,
      pIdx: number,
      isCodeBlock: boolean,
      trItems: Array<{ translatedText: string; alignmentProj?: string }>,
      resolvedSrcLang: LanguageCode,
      tgtLang: LanguageCode,
      wasTranslated: boolean
    ): ParagraphPair => {
      const pId = uid(`p${pIdx}`);
      if (isCodeBlock) {
        const sentId = uid(`p${pIdx}_code`);
        const codeSent = {
          id: sentId,
          originalSource: blockRaw,
          currentSource: blockRaw,
          originalTarget: blockRaw,
          currentTarget: blockRaw,
          links: [],
          leadingSpace: '',
          trailingSpace: '',
          isCodeBlock: true,
          translated: true,
        };
        return {
          id: pId,
          originalSource: blockRaw,
          currentSource: blockRaw,
          originalTarget: blockRaw,
          currentTarget: blockRaw,
          sentences: [codeSent],
          detectedSourceLang: resolvedSrcLang,
          isCodeBlock: true,
          translated: true,
        };
      }

      const chunks = splitSentences(blockRaw);
      const effectiveChunks =
        chunks.length > 0 ? chunks : [{ text: blockRaw, leadingSpace: '', trailingSpace: '' }];

      const sentences = effectiveChunks.map((chunk, sIdx) => {
        const trItem = trItems[sIdx];
        const tgtText = wasTranslated ? (trItem?.translatedText ?? '') : '';
        const links =
          wasTranslated && tgtText
            ? createAlignmentSpans(
                chunk.text,
                tgtText,
                resolvedSrcLang,
                tgtLang,
                trItem?.alignmentProj
              )
            : [];
        return {
          id: uid(`p${pIdx}_s${sIdx}`),
          originalSource: chunk.text,
          currentSource: chunk.text,
          originalTarget: tgtText,
          currentTarget: tgtText,
          links,
          leadingSpace: chunk.leadingSpace,
          trailingSpace: chunk.trailingSpace,
          translated: wasTranslated && Boolean(tgtText),
        };
      });

      const partial: ParagraphPair = {
        id: pId,
        originalSource: blockRaw,
        currentSource: blockRaw,
        originalTarget: '',
        currentTarget: '',
        sentences,
        detectedSourceLang: resolvedSrcLang,
        translated: wasTranslated,
      };

      const fullSrc = buildParagraphSourceString(sentences);
      const fullTgt = wasTranslated ? renderParagraphTarget(partial, tgtLang) : '';
      return {
        ...partial,
        originalSource: fullSrc,
        currentSource: fullSrc,
        originalTarget: fullTgt,
        currentTarget: fullTgt,
      };
    },
    []
  );

  const translateBlockRange = useCallback(
    async (
      sourceText: string,
      targetBlockIndices: number[] | 'all',
      overrideSrcLang?: LanguageCode,
      overrideTgtLang?: LanguageCode
    ) => {
      const srcLang = overrideSrcLang ?? config.sourceLang;
      const tgtLang = overrideTgtLang ?? config.targetLang;
      const blocks = splitDocumentBlocks(sourceText);

      if (blocks.length === 0) {
        showToast('请先输入或导入原文');
        setIsEditingSource(true);
        return;
      }

      setErrorBanner(null);
      setActiveSelection(null);

      const sentenceRefs: Array<{ blockIdx: number; sentIdx: number; text: string }> = [];
      const indicesToRun =
        targetBlockIndices === 'all'
          ? blocks.map((_, i) => i)
          : targetBlockIndices.filter((i) => i >= 0 && i < blocks.length);

      for (const bIdx of indicesToRun) {
        const blk = blocks[bIdx];
        if (blk.isCodeBlock) continue;
        const chunks = splitSentences(blk.raw);
        const effective = chunks.length > 0 ? chunks : [{ text: blk.raw }];
        for (let sIdx = 0; sIdx < effective.length; sIdx++) {
          sentenceRefs.push({ blockIdx: bIdx, sentIdx: sIdx, text: effective[sIdx].text });
        }
      }

      let effectiveSrcLang: LanguageCode = srcLang;
      const firstProseBlock = blocks.find((b) => !b.isCodeBlock)?.raw ?? '';
      if (effectiveSrcLang !== 'auto' && firstProseBlock.length >= 12) {
        const guessed = detectTextLanguage(firstProseBlock);
        const isSameFamily =
          guessed === effectiveSrcLang ||
          (guessed.startsWith('zh') && effectiveSrcLang.startsWith('zh'));
        if (!isSameFamily && guessed !== tgtLang) {
          effectiveSrcLang = 'auto';
          updateConfig({ sourceLang: 'auto' });
        }
      }

      const requestId = uid('req');
      activeRequestIdRef.current = requestId;
      setIsTranslating(true);
      setProgress(null);

      try {
        let engineUsed = config.engine;
        let warning: string | undefined;
        let detectedRaw: string | undefined;
        const translatedByBlock = new Map<
          number,
          Array<{ translatedText: string; alignmentProj?: string }>
        >();

        if (sentenceRefs.length > 0) {
          const res = await runTranslation({
            requestId,
            texts: sentenceRefs.map((s) => s.text),
            sourceLang: effectiveSrcLang,
            targetLang: tgtLang,
            engine: config.engine,
            customApi: config.customApi,
            ollamaBaseUrl: config.ollamaBaseUrl,
            ollamaModel: config.ollamaModel,
          });

          engineUsed = res.engineUsed;
          warning = res.warning;
          detectedRaw = res.items.find((x) => x.detectedLanguage)?.detectedLanguage;

          for (let i = 0; i < sentenceRefs.length; i++) {
            const ref = sentenceRefs[i];
            const tr = res.items[i];
            if (!tr || !tr.translatedText) continue;
            let arr = translatedByBlock.get(ref.blockIdx);
            if (!arr) {
              arr = [];
              translatedByBlock.set(ref.blockIdx, arr);
            }
            arr[ref.sentIdx] = {
              translatedText: tr.translatedText,
              alignmentProj: tr.alignmentProj,
            };
          }
        }

        let resolvedSrcLang: LanguageCode = effectiveSrcLang;
        if (effectiveSrcLang === 'auto') {
          resolvedSrcLang = detectedRaw
            ? normalizeEdgeLang(detectedRaw)
            : detectTextLanguage(blocks.find((b) => !b.isCodeBlock)?.raw ?? blocks[0].raw);
          setDetectedLangLabel(`自动识别：${getLanguageMeta(resolvedSrcLang).label}`);
        } else {
          setDetectedLangLabel(getLanguageMeta(effectiveSrcLang).label);
        }

        const runSet = new Set(indicesToRun);
        const nextParagraphs: ParagraphPair[] = blocks.map((blk, bIdx) => {
          if (!runSet.has(bIdx)) {
            const existing = paragraphs[bIdx];
            if (existing) return existing;
            return buildParagraphFromTranslations(
              blk.raw,
              bIdx,
              blk.isCodeBlock,
              [],
              resolvedSrcLang,
              tgtLang,
              false
            );
          }
          const trItems = translatedByBlock.get(bIdx) ?? [];
          const wasTranslated = blk.isCodeBlock || trItems.some((x) => Boolean(x?.translatedText));
          return buildParagraphFromTranslations(
            blk.raw,
            bIdx,
            blk.isCodeBlock,
            trItems,
            resolvedSrcLang,
            tgtLang,
            wasTranslated
          );
        });

        setHistory(createHistoryState(nextParagraphs));
        setIsEditingSource(false);

        if (warning) {
          showToast(warning);
        } else if (activeRequestIdRef.current !== requestId) {
          const doneCount = translatedByBlock.size;
          showToast(`已停止翻译，保留已完成的 ${doneCount} 段结果`);
        } else {
          const doneCount = nextParagraphs.filter((p) => p.translated || p.isCodeBlock).length;
          const engineName =
            engineUsed === 'volc'
              ? '火山翻译'
              : engineUsed === 'google'
                ? 'Google'
                : engineUsed === 'customApi'
                  ? `自定义 API · ${config.customApi.model || 'OpenAI 兼容'}`
                  : 'Ollama';
          showToast(`翻译完成（${engineName}，已处理 ${doneCount} / ${nextParagraphs.length} 段）`);
        }
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        const cleanMsg = rawMsg
          .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '')
          .trim();
        setErrorBanner({ message: cleanMsg || rawMsg });
      } finally {
        setIsTranslating(false);
        setProgress(null);
      }
    },
    [
      buildParagraphFromTranslations,
      config.customApi,
      config.engine,
      config.ollamaBaseUrl,
      config.ollamaModel,
      config.sourceLang,
      config.targetLang,
      paragraphs,
      showToast,
      updateConfig,
    ]
  );

  const handleTranslate = useCallback(
    async (overrideSource?: string, overrideSrcLang?: LanguageCode, overrideTgtLang?: LanguageCode) => {
      const text = overrideSource ?? rawSourceText;
      const blocks = splitDocumentBlocks(text);
      if (blocks.length === 0) {
        showToast('请先输入或导入原文');
        setIsEditingSource(true);
        return;
      }

      setCurrentPage(1);
      if (blocks.length > LARGE_DOC_BLOCK_THRESHOLD) {
        const firstPageIndices = Array.from(
          { length: Math.min(PAGE_SIZE, blocks.length) },
          (_, i) => i
        );
        await translateBlockRange(text, firstPageIndices, overrideSrcLang, overrideTgtLang);
      } else {
        await translateBlockRange(text, 'all', overrideSrcLang, overrideTgtLang);
      }
    },
    [rawSourceText, showToast, translateBlockRange]
  );

  const handleTranslateCurrentPage = useCallback(async () => {
    const start = (safePage - 1) * PAGE_SIZE;
    const end = Math.min(paragraphs.length, start + PAGE_SIZE);
    const indices: number[] = [];
    for (let i = start; i < end; i++) {
      if (paragraphs[i] && !paragraphs[i].isCodeBlock && !paragraphs[i].translated) {
        indices.push(i);
      }
    }
    if (indices.length === 0) {
      showToast('当前页已全部翻译');
      return;
    }
    await translateBlockRange(rawSourceText, indices);
  }, [paragraphs, rawSourceText, safePage, showToast, translateBlockRange]);

  const handleTranslateAllRemaining = useCallback(async () => {
    const indices: number[] = [];
    for (let i = 0; i < paragraphs.length; i++) {
      if (paragraphs[i] && !paragraphs[i].isCodeBlock && !paragraphs[i].translated) {
        indices.push(i);
      }
    }
    if (indices.length === 0) {
      showToast('全文已全部翻译');
      return;
    }
    await translateBlockRange(rawSourceText, indices);
  }, [paragraphs, rawSourceText, showToast, translateBlockRange]);

  const handleCancelTranslate = useCallback(() => {
    if (activeRequestIdRef.current) {
      void cancelTranslation(activeRequestIdRef.current);
    }
  }, []);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      setCurrentPage(clamped);
      setActiveSelection(null);
      setActiveParagraphId(null);
      setGhosts([]);
      leftScrollRef.current?.scrollTo({ top: 0 });
      rightScrollRef.current?.scrollTo({ top: 0 });

      const start = (clamped - 1) * PAGE_SIZE;
      const end = Math.min(paragraphs.length, start + PAGE_SIZE);
      const hasUntranslated = paragraphs
        .slice(start, end)
        .some((p) => !p.isCodeBlock && !p.translated);
      if (hasUntranslated && !isTranslating) {
        const indices: number[] = [];
        for (let i = start; i < end; i++) {
          if (paragraphs[i] && !paragraphs[i].isCodeBlock && !paragraphs[i].translated) {
            indices.push(i);
          }
        }
        void translateBlockRange(rawSourceText, indices);
      }
    },
    [isTranslating, paragraphs, rawSourceText, totalPages, translateBlockRange]
  );

  const handleLoadDemo = useCallback(
    (sampleId: string) => {
      const sample = DEMO_SAMPLES.find((s) => s.id === sampleId);
      if (!sample) return;
      const demoParagraphs = buildParagraphsFromDemo(sample);
      setRawSourceText(demoParagraphs.map((p) => p.originalSource).join('\n\n'));
      updateConfig({ sourceLang: sample.sourceLang, targetLang: sample.targetLang });
      setDetectedLangLabel(getLanguageMeta(sample.sourceLang).label);
      setHistory(createHistoryState(demoParagraphs));
      setGhosts([]);
      setActiveSelection(null);
      setActiveParagraphId(null);
      setErrorBanner(null);
      setCurrentPage(1);
      setIsEditingSource(false);
      showToast(`已加载${sample.label}`);
    },
    [showToast, updateConfig]
  );

  const handleParagraphTargetEdit = useCallback(
    (paragraphId: string, newText: string, hintRange?: TextRange) => {
      setHistory((prevHistory) => {
        const { paragraphs: nextParagraphs, event } = applyTargetParagraphEdit(
          prevHistory.present.paragraphs,
          paragraphId,
          newText,
          config.targetLang,
          hintRange
        );

        const updatedRaw = nextParagraphs
          .map((p) => renderParagraphSource(p))
          .filter(Boolean)
          .join('\n\n');
        setRawSourceText(updatedRaw);

        if (event.sourceChanged) {
          if (ghostTimerRef.current) window.clearTimeout(ghostTimerRef.current);
          setGhosts(event.ghosts);
          ghostTimerRef.current = window.setTimeout(() => {
            setGhosts([]);
          }, 1800);

          const removedPreview = event.deletedSourceTexts.join('、');
          const shortPreview =
            removedPreview.length > 18 ? `${removedPreview.slice(0, 18)}...` : removedPreview;
          showToast(`已同步删除左侧原文：${shortPreview}`, true);

          return pushHistory(prevHistory, nextParagraphs, event.ghosts, `同步删除：${shortPreview}`);
        }

        if (nextParagraphs !== prevHistory.present.paragraphs) {
          return pushHistory(prevHistory, nextParagraphs, [], '编辑译文');
        }
        return prevHistory;
      });

      if (hintRange) {
        setActiveSelection({
          paragraphId,
          start: hintRange.start,
          end: hintRange.start,
        });
      }
    },
    [config.targetLang, showToast]
  );

  const handleDeleteCurrentSelection = useCallback(() => {
    if (!activeSelection || activeSelection.start === activeSelection.end) return;
    const p = paragraphs.find((x) => x.id === activeSelection.paragraphId);
    if (!p) return;
    const rendered = renderParagraphTarget(p, config.targetLang);
    const nextText = rendered.slice(0, activeSelection.start) + rendered.slice(activeSelection.end);
    handleParagraphTargetEdit(activeSelection.paragraphId, nextText, {
      start: activeSelection.start,
      end: activeSelection.end,
    });
    const el = document.querySelector<HTMLTextAreaElement>(
      `.paragraph-row[data-paragraph-id="${activeSelection.paragraphId}"] textarea`
    );
    if (el) {
      el.focus();
      el.setSelectionRange(activeSelection.start, activeSelection.start);
    }
  }, [activeSelection, config.targetLang, handleParagraphTargetEdit, paragraphs]);

  const handleUndo = useCallback(() => {
    if (!canUndo(history)) return;
    const next = undoHistory(history);
    setHistory(next);
    setGhosts([]);
    setActiveSelection(null);
    setRawSourceText(
      next.present.paragraphs
        .map((p) => renderParagraphSource(p))
        .filter(Boolean)
        .join('\n\n')
    );
    showToast(`已撤销：${history.present.description}`);
  }, [history, showToast]);

  const handleRedo = useCallback(() => {
    if (!canRedo(history)) return;
    const next = redoHistory(history);
    setHistory(next);
    setGhosts([]);
    setActiveSelection(null);
    setRawSourceText(
      next.present.paragraphs
        .map((p) => renderParagraphSource(p))
        .filter(Boolean)
        .join('\n\n')
    );
    showToast(`已重做：${next.present.description}`);
  }, [history, showToast]);

  const handleRestoreOriginal = useCallback(() => {
    const rebuilt: ParagraphPair[] = paragraphs.map((p) => {
      if (p.isCodeBlock) return p;
      const srcLang: LanguageCode = p.detectedSourceLang
        ? normalizeEdgeLang(p.detectedSourceLang)
        : config.sourceLang;
      const nextSentences = p.sentences.map((s) => ({
        ...s,
        currentSource: s.originalSource,
        currentTarget: s.originalTarget,
        links: s.originalTarget
          ? createAlignmentSpans(s.originalSource, s.originalTarget, srcLang, config.targetLang)
          : [],
        translated: Boolean(s.originalTarget),
      }));
      const partial: ParagraphPair = { ...p, sentences: nextSentences };
      return {
        ...partial,
        currentSource: buildParagraphSourceString(nextSentences),
        currentTarget: renderParagraphTarget(partial, config.targetLang),
      };
    });
    setHistory(pushHistory(history, rebuilt, [], '恢复原文'));
    setGhosts([]);
    setActiveSelection(null);
    setRawSourceText(rebuilt.map((p) => p.originalSource).join('\n\n'));
    showToast('已恢复初始原文');
  }, [config.sourceLang, config.targetLang, history, paragraphs, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditingSource) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          if (canUndo(history)) {
            e.preventDefault();
            handleUndo();
          }
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          if (canRedo(history)) {
            e.preventDefault();
            handleRedo();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, history, isEditingSource]);

  const handleRawSourceChange = (val: string) => {
    setRawSourceText(val);
    if (config.autoTranslate && val.trim() && val.length < 12000) {
      if (autoTranslateTimerRef.current) window.clearTimeout(autoTranslateTimerRef.current);
      autoTranslateTimerRef.current = window.setTimeout(() => {
        void handleTranslate(val);
      }, 900);
    }
  };

  const handleSwapLanguages = () => {
    const nextSrc = config.targetLang;
    const nextTgt = config.sourceLang === 'auto' ? 'zh-Hans' : config.sourceLang;
    const currentTargetJoined = paragraphs
      .map((p) => renderParagraphTarget(p, config.targetLang))
      .filter(Boolean)
      .join('\n\n');
    const currentSourceJoined = paragraphs
      .map((p) => renderParagraphSource(p))
      .filter(Boolean)
      .join('\n\n');

    updateConfig({ sourceLang: nextSrc, targetLang: nextTgt });

    if (!isEditingSource && currentTargetJoined) {
      setRawSourceText(currentTargetJoined);
      void handleTranslate(currentTargetJoined, nextSrc, nextTgt);
    } else if (currentSourceJoined) {
      void handleTranslate(currentSourceJoined, nextSrc, nextTgt);
    }
  };

  const handleImportFile = async () => {
    const res = await openTextFile();
    if (res.canceled || !res.content) return;
    setRawSourceText(res.content);
    setIsEditingSource(true);
    void handleTranslate(res.content);
  };

  const handleExportFile = async () => {
    const content = isEditingSource
      ? rawSourceText
      : paragraphs
          .map((p) => {
            if (p.isCodeBlock) return renderParagraphSource(p);
            const tgt = renderParagraphTarget(p, config.targetLang);
            return tgt ? `${renderParagraphSource(p)}\n\n${tgt}` : renderParagraphSource(p);
          })
          .join('\n\n');
    if (!content.trim()) {
      showToast('当前没有可导出的内容');
      return;
    }
    const saved = await saveTextFile(content, 'sync-translation.txt');
    if (!saved.canceled) {
      showToast('已导出文件');
    }
  };

  const handleClearAll = () => {
    setRawSourceText('');
    setHistory(createHistoryState([]));
    setGhosts([]);
    setActiveSelection(null);
    setActiveParagraphId(null);
    setDetectedLangLabel(undefined);
    setErrorBanner(null);
    setCurrentPage(1);
    setIsEditingSource(true);
    updateConfig({ sourceLang: 'auto' });
  };

  const handleSwitchFallbackEngine = () => {
    const nextEngine: EngineId = config.engine === 'volc' ? 'google' : 'volc';
    updateConfig({ engine: nextEngine });
    setErrorBanner(null);
    showToast(`已切换至${nextEngine === 'volc' ? '火山翻译' : 'Google 翻译'}`);
  };

  const handleDividerMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startRatio = splitRatio;
    const container = document.querySelector('.workspace-split');
    if (!container) return;
    const totalWidth = container.getBoundingClientRect().width;

    const onMove = (moveEvent: MouseEvent) => {
      const deltaPct = ((moveEvent.clientX - startX) / totalWidth) * 100;
      setSplitRatio(Math.max(28, Math.min(72, startRatio + deltaPct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handlePaneScroll = (side: 'left' | 'right') => {
    if (scrollingLockRef.current && scrollingLockRef.current !== side) return;
    const from = side === 'left' ? leftScrollRef.current : rightScrollRef.current;
    const to = side === 'left' ? rightScrollRef.current : leftScrollRef.current;
    if (!from || !to) return;

    const fromMax = from.scrollHeight - from.clientHeight;
    const toMax = to.scrollHeight - to.clientHeight;
    if (fromMax <= 0 || toMax <= 0) return;

    scrollingLockRef.current = side;
    to.scrollTop = (from.scrollTop / fromMax) * toMax;
    window.requestAnimationFrame(() => {
      scrollingLockRef.current = null;
    });
  };

  return (
    <div className={`app-shell ${inspectorOpen ? 'has-drawer-open' : ''}`}>
      <Toolbar
        config={config}
        isTranslating={isTranslating}
        isEditingSource={isEditingSource}
        inspectorOpen={inspectorOpen}
        onSourceLangChange={(lang) => updateConfig({ sourceLang: lang })}
        onTargetLangChange={(lang) => updateConfig({ targetLang: lang })}
        onSwapLanguages={handleSwapLanguages}
        onTranslate={() => void handleTranslate()}
        onCancelTranslate={handleCancelTranslate}
        onEngineChange={(engine: EngineId) => {
          updateConfig({ engine });
          if (engine === 'customApi' && !config.customApi.apiKey.trim()) {
            setInspectorOpen(true);
          }
        }}
        onLoadDemo={handleLoadDemo}
        onImportFile={() => void handleImportFile()}
        onExportFile={() => void handleExportFile()}
        onClearAll={handleClearAll}
        onToggleTheme={() => updateConfig({ theme: config.theme === 'dark' ? 'light' : 'dark' })}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />

      {errorBanner ? (
        <div className="error-banner" role="alert">
          <div className="error-banner-left">
            <AlertCircle size={14} strokeWidth={1.5} />
            <span>{errorBanner.message}</span>
          </div>
          <div className="error-banner-actions">
            {config.engine !== 'ollama' ? (
              <button type="button" className="btn-ghost" onClick={handleSwitchFallbackEngine}>
                <span>切换备用引擎</span>
              </button>
            ) : null}
            <button type="button" className="btn-ghost" onClick={() => void handleTranslate()}>
              <RefreshCw size={13} strokeWidth={1.5} />
              <span>重试</span>
            </button>
            <button
              type="button"
              className="btn-icon btn-icon-sm"
              onClick={() => setErrorBanner(null)}
              aria-label="关闭错误提示"
            >
              <X size={13} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      ) : null}

      {!isEditingSource ? (
        <PaginationBar
          currentPage={safePage}
          totalPages={totalPages}
          totalBlocks={paragraphs.length}
          translatedBlocks={translatedBlocksCount}
          isTranslating={isTranslating}
          progress={progress}
          onPageChange={handlePageChange}
          onTranslateCurrentPage={() => void handleTranslateCurrentPage()}
          onTranslateAll={() => void handleTranslateAllRemaining()}
          onCancelTranslate={handleCancelTranslate}
        />
      ) : null}

      <main className="workspace-stage">
        <div className="workspace-split">
          <div style={{ width: `${splitRatio}%`, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <SourcePane
              paragraphs={visibleParagraphs}
              globalStartIndex={pageStartIdx}
              activeParagraphId={activeParagraphId}
              ghosts={ghosts}
              selectionAnalysis={selectionAnalysis}
              isEditingSource={isEditingSource}
              rawSourceText={rawSourceText}
              detectedLangLabel={detectedLangLabel}
              fontSize={config.fontSize}
              scrollRef={leftScrollRef}
              onScroll={() => handlePaneScroll('left')}
              onRawSourceChange={handleRawSourceChange}
              onEnterEditSource={() => setIsEditingSource(true)}
              onTranslate={() => void handleTranslate()}
              onRestoreOriginal={handleRestoreOriginal}
              onCopySource={() => {
                const txt = isEditingSource
                  ? rawSourceText
                  : paragraphs.map((p) => renderParagraphSource(p)).join('\n\n');
                void copyText(txt);
              }}
            />
          </div>

          <div
            className="split-divider"
            onMouseDown={handleDividerMouseDown}
            title="拖拽调节宽度"
          />

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <TargetPane
              paragraphs={visibleParagraphs}
              globalStartIndex={pageStartIdx}
              activeParagraphId={activeParagraphId}
              targetLang={config.targetLang}
              selectionAnalysis={selectionAnalysis}
              isEditingSource={isEditingSource}
              isTranslating={isTranslating}
              fontSize={config.fontSize}
              scrollRef={rightScrollRef}
              onScroll={() => handlePaneScroll('right')}
              onActiveParagraphChange={setActiveParagraphId}
              onSelectionChange={(paragraphId, start, end) => {
                if (!paragraphId) {
                  setActiveSelection(null);
                } else {
                  setActiveSelection({ paragraphId, start, end });
                }
              }}
              onParagraphTargetEdit={handleParagraphTargetEdit}
              onCopyTarget={() => {
                const txt = paragraphs
                  .map((p) => renderParagraphTarget(p, config.targetLang))
                  .filter(Boolean)
                  .join('\n\n');
                void copyText(txt);
              }}
              onTranslateCurrentPage={() => {
                if (isEditingSource) {
                  void handleTranslate();
                } else {
                  void handleTranslateCurrentPage();
                }
              }}
            />
          </div>
        </div>

        {inspectorOpen ? (
          <div
            className="drawer-scrim"
            onClick={() => setInspectorOpen(false)}
            aria-hidden="true"
          />
        ) : null}

        <InspectorDrawer
          open={inspectorOpen}
          config={config}
          onUpdateConfig={updateConfig}
          onClose={() => setInspectorOpen(false)}
        />
      </main>

      <AlignmentBar
        analysis={selectionAnalysis}
        isEditingSource={isEditingSource}
        onDeleteSelection={handleDeleteCurrentSelection}
      />

      {toast ? (
        <div className="toast" key={toast.id}>
          <span>{toast.message}</span>
          {toast.showUndo && canUndo(history) ? (
            <button type="button" className="toast-undo-btn" onClick={handleUndo}>
              <RotateCcw size={12} strokeWidth={1.5} />
              <span>撤销</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn-icon btn-icon-sm toast-close"
            onClick={() => setToast(null)}
            aria-label="关闭通知"
          >
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default App;
