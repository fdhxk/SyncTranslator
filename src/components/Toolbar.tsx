import React from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Download,
  Languages,
  Moon,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppConfig, EngineId, LanguageCode } from '../types/alignment';
import { LANGUAGES } from '../core/languages';
import { DEMO_SAMPLES } from '../core/demoSamples';
import { GlassSelect, type GlassSelectOption } from './GlassSelect';

interface ToolbarProps {
  config: AppConfig;
  isTranslating: boolean;
  isEditingSource: boolean;
  inspectorOpen: boolean;
  onSourceLangChange: (lang: LanguageCode) => void;
  onTargetLangChange: (lang: LanguageCode) => void;
  onSwapLanguages: () => void;
  onTranslate: () => void;
  onCancelTranslate: () => void;
  onEngineChange: (engine: EngineId) => void;
  onLoadDemo: (sampleId: string) => void;
  onImportFile: () => void;
  onExportFile: () => void;
  onClearAll: () => void;
  onToggleTheme: () => void;
  onToggleInspector: () => void;
}

function getEngineDisplay(config: AppConfig): { label: string; dot: 'active' | 'muted' | 'warn' } {
  if (config.engine === 'volc') return { label: '火山翻译', dot: 'active' };
  if (config.engine === 'google') return { label: 'Google', dot: 'active' };
  if (config.engine === 'ollama') {
    return { label: `Ollama · ${config.ollamaModel || '本地'}`, dot: 'active' };
  }
  const model = config.customApi.model?.trim();
  return {
    label: model ? `API · ${model}` : '自定义 API',
    dot: config.customApi.apiKey.trim() ? 'active' : 'warn',
  };
}

export const Toolbar: React.FC<ToolbarProps> = ({
  config,
  isTranslating,
  isEditingSource,
  inspectorOpen,
  onSourceLangChange,
  onTargetLangChange,
  onSwapLanguages,
  onTranslate,
  onCancelTranslate,
  onEngineChange,
  onLoadDemo,
  onImportFile,
  onExportFile,
  onClearAll,
  onToggleTheme,
  onToggleInspector,
}) => {
  const targetLanguages = LANGUAGES.filter((l) => l.code !== 'auto');

  const engineInfo = getEngineDisplay(config);
  const engineOptions: GlassSelectOption[] = [
    { value: 'volc', label: '火山翻译', hint: '免 Key', dot: 'active' },
    { value: 'google', label: 'Google 翻译', hint: '免 Key', dot: 'active' },
    {
      value: 'customApi',
      label: '自定义 API',
      hint: config.customApi.model || 'OpenAI 兼容',
      dot: config.customApi.apiKey.trim() ? 'active' : 'warn',
    },
    {
      value: 'ollama',
      label: '本地 Ollama',
      hint: config.ollamaModel || '离线',
      dot: 'muted',
    },
  ];

  const sourceLangOptions: GlassSelectOption[] = LANGUAGES.map((lang) => ({
    value: lang.code,
    label: lang.label,
    hint: lang.code === 'auto' ? undefined : lang.nativeLabel,
  }));

  const targetLangOptions: GlassSelectOption[] = targetLanguages.map((lang) => ({
    value: lang.code,
    label: lang.label,
    hint: lang.nativeLabel,
  }));

  const demoOptions: GlassSelectOption[] = DEMO_SAMPLES.map((sample) => ({
    value: sample.id,
    label: sample.label,
  }));

  const currentSourceLabel =
    LANGUAGES.find((l) => l.code === config.sourceLang)?.label ?? '自动检测';
  const currentTargetLabel =
    targetLanguages.find((l) => l.code === config.targetLang)?.label ?? '简体中文';

  return (
    <header className="toolbar">
      <div className="toolbar-group toolbar-left">
        <div className="brand">
          <Languages size={15} strokeWidth={1.6} />
          <span className="brand-title">SyncTranslator</span>
        </div>

        <GlassSelect
          value={config.engine}
          displayLabel={engineInfo.label}
          statusDot={engineInfo.dot}
          options={engineOptions}
          onChange={(val) => onEngineChange(val as EngineId)}
          ariaLabel="选择翻译引擎"
          title="切换翻译引擎"
          menuWidth={248}
          footerAction={{
            label: '配置引擎与 API',
            icon: <SlidersHorizontal size={13} strokeWidth={1.5} />,
            onClick: onToggleInspector,
          }}
        />

        <GlassSelect
          value=""
          displayLabel="示例"
          prefixIcon={<BookOpen size={13} strokeWidth={1.5} />}
          options={demoOptions}
          onChange={onLoadDemo}
          ariaLabel="加载演示示例"
          title="加载多语种精标示例"
          compact
          menuWidth={172}
        />
      </div>

      <div className="toolbar-group toolbar-center">
        <GlassSelect
          value={config.sourceLang}
          displayLabel={currentSourceLabel}
          options={sourceLangOptions}
          onChange={(val) => onSourceLangChange(val as LanguageCode)}
          ariaLabel="源语言"
          title="源语言"
          align="right"
          menuWidth={196}
        />

        <button
          type="button"
          className="btn-icon"
          onClick={onSwapLanguages}
          title="互换源语言与目标语言"
          aria-label="互换语种"
        >
          <ArrowLeftRight size={14} strokeWidth={1.5} />
        </button>

        <GlassSelect
          value={config.targetLang}
          displayLabel={currentTargetLabel}
          options={targetLangOptions}
          onChange={(val) => onTargetLangChange(val as LanguageCode)}
          ariaLabel="目标语言"
          title="目标语言"
          menuWidth={196}
        />

        {isTranslating ? (
          <button type="button" className="btn-primary btn-stop" onClick={onCancelTranslate}>
            <Square size={11} strokeWidth={1.75} />
            <span>停止翻译</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            onClick={onTranslate}
            title="翻译原文 (Ctrl+Enter)"
          >
            <span>{isEditingSource ? '开始翻译' : '重新翻译'}</span>
          </button>
        )}
      </div>

      <div className="toolbar-group toolbar-right">
        <button type="button" className="btn-icon" onClick={onImportFile} title="导入文件" aria-label="导入文件">
          <Upload size={15} strokeWidth={1.5} />
        </button>
        <button type="button" className="btn-icon" onClick={onExportFile} title="导出文本" aria-label="导出文本">
          <Download size={15} strokeWidth={1.5} />
        </button>
        <button type="button" className="btn-icon" onClick={onClearAll} title="清空原文" aria-label="清空原文">
          <Trash2 size={15} strokeWidth={1.5} />
        </button>

        <span className="group-sep" aria-hidden="true" />

        <button
          type="button"
          className="btn-icon"
          onClick={onToggleTheme}
          title={config.theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          aria-label="切换主题"
        >
          {config.theme === 'dark' ? (
            <Sun size={15} strokeWidth={1.5} />
          ) : (
            <Moon size={15} strokeWidth={1.5} />
          )}
        </button>

        <button
          type="button"
          className={`btn-icon ${inspectorOpen ? 'is-active' : ''}`}
          onClick={onToggleInspector}
          title="引擎与偏好检查器"
          aria-label="打开检查器"
          aria-pressed={inspectorOpen}
        >
          <SlidersHorizontal size={15} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
};
