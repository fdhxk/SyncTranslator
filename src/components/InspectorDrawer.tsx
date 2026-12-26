import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import type { AppConfig, CustomApiConfig, EngineId } from '../types/alignment';
import { checkOllama, fetchCustomApiModels, testCustomApi } from '../services/bridge';
import type { OllamaStatus } from '../../electron/translators/types';
import type {
  CustomApiModelsResult,
  CustomApiTestResult,
} from '../../electron/translators/openaiCompatibleTranslator';

interface InspectorDrawerProps {
  open: boolean;
  config: AppConfig;
  onUpdateConfig: (partial: Partial<AppConfig>) => void;
  onClose: () => void;
}

const ENGINE_SEGMENTS: Array<{ id: EngineId; label: string }> = [
  { id: 'volc', label: '火山' },
  { id: 'google', label: 'Google' },
  { id: 'customApi', label: '自定义 API' },
  { id: 'ollama', label: 'Ollama' },
];

const ENGINE_DESCRIPTIONS: Record<EngineId, string> = {
  volc: '默认免费引擎，国内网络直连，支持自动识别语种与批量翻译。',
  google: '免费备用引擎，主引擎异常时自动回退。',
  customApi: '兼容 OpenAI、DeepSeek、智谱 GLM、硅基流动、百炼与各类中转接口。',
  ollama: '调用本机开源模型，离线可用，数据保留在本地。',
};

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  open,
  config,
  onUpdateConfig,
  onClose,
}) => {
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);
  const [checkingOllama, setCheckingOllama] = useState(false);

  const [showApiKey, setShowApiKey] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<CustomApiTestResult | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [apiModelsResult, setApiModelsResult] = useState<CustomApiModelsResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const updateCustomApi = (partial: Partial<CustomApiConfig>) => {
    onUpdateConfig({
      customApi: {
        ...config.customApi,
        ...partial,
      },
    });
  };

  const handleCheckOllama = async () => {
    setCheckingOllama(true);
    const res = await checkOllama(config.ollamaBaseUrl);
    setOllamaStatus(res);
    if (res.available && res.models.length > 0 && !res.models.includes(config.ollamaModel)) {
      onUpdateConfig({ ollamaModel: res.models[0] });
    }
    setCheckingOllama(false);
  };

  const handleTestCustomApi = async () => {
    setTestingApi(true);
    setApiTestResult(null);
    const res = await testCustomApi(config.customApi, config.sourceLang, config.targetLang);
    setApiTestResult(res);
    setTestingApi(false);
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setApiModelsResult(null);
    const res = await fetchCustomApiModels(config.customApi.baseUrl, config.customApi.apiKey);
    setApiModelsResult(res);
    if (res.ok && res.models.length > 0 && !res.models.includes(config.customApi.model)) {
      updateCustomApi({ model: res.models[0] });
    }
    setFetchingModels(false);
  };

  return (
    <aside
      className={`inspector-drawer ${open ? 'is-open' : ''}`}
      aria-label="引擎与偏好检查器"
      aria-hidden={!open}
    >
      <div className="inspector-header">
        <div className="inspector-title-group">
          <SlidersHorizontal size={14} strokeWidth={1.5} />
          <h2>检查器</h2>
        </div>
        <button
          type="button"
          className="btn-icon btn-icon-sm"
          onClick={onClose}
          title="收起检查器 (Esc)"
          aria-label="收起检查器"
          tabIndex={open ? 0 : -1}
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>

      <div className="inspector-body">
        <section className="inspector-section">
          <div className="inspector-label">翻译引擎</div>
          <div className="segmented-control" role="tablist" aria-label="翻译引擎">
            {ENGINE_SEGMENTS.map((seg) => {
              const active = config.engine === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`segmented-item ${active ? 'is-active' : ''}`}
                  onClick={() => onUpdateConfig({ engine: seg.id })}
                  tabIndex={open ? 0 : -1}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>
          <div className="inspector-desc">{ENGINE_DESCRIPTIONS[config.engine]}</div>
        </section>

        {config.engine === 'customApi' ? (
          <section className="inspector-section">
            <div className="inspector-label">API 配置</div>

            <div className="field-stack">
              <label className="field-caption" htmlFor="custom-api-base-url">
                Base URL
              </label>
              <input
                id="custom-api-base-url"
                type="text"
                className="control-input"
                value={config.customApi.baseUrl}
                onChange={(e) => updateCustomApi({ baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                spellCheck={false}
                tabIndex={open ? 0 : -1}
              />
            </div>

            <div className="field-stack">
              <label className="field-caption" htmlFor="custom-api-key">
                API Key
              </label>
              <div className="input-with-action">
                <input
                  id="custom-api-key"
                  type={showApiKey ? 'text' : 'password'}
                  className="control-input"
                  value={config.customApi.apiKey}
                  onChange={(e) => updateCustomApi({ apiKey: e.target.value })}
                  placeholder="sk-..."
                  spellCheck={false}
                  tabIndex={open ? 0 : -1}
                />
                <button
                  type="button"
                  className="btn-icon input-inline-btn"
                  onClick={() => setShowApiKey((v) => !v)}
                  title={showApiKey ? '隐藏密钥' : '显示密钥'}
                  aria-label={showApiKey ? '隐藏密钥' : '显示密钥'}
                  tabIndex={open ? 0 : -1}
                >
                  {showApiKey ? (
                    <EyeOff size={14} strokeWidth={1.5} />
                  ) : (
                    <Eye size={14} strokeWidth={1.5} />
                  )}
                </button>
              </div>
            </div>

            <div className="field-stack">
              <label className="field-caption" htmlFor="custom-api-model">
                模型名称
              </label>
              <div className="setting-row">
                {apiModelsResult?.ok && apiModelsResult.models.length > 0 ? (
                  <select
                    id="custom-api-model"
                    className="control-input"
                    value={config.customApi.model}
                    onChange={(e) => updateCustomApi({ model: e.target.value })}
                    tabIndex={open ? 0 : -1}
                  >
                    {!apiModelsResult.models.includes(config.customApi.model) &&
                    config.customApi.model ? (
                      <option value={config.customApi.model}>{config.customApi.model}</option>
                    ) : null}
                    {apiModelsResult.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="custom-api-model"
                    type="text"
                    className="control-input"
                    value={config.customApi.model}
                    onChange={(e) => updateCustomApi({ model: e.target.value })}
                    placeholder="gpt-4o-mini / deepseek-chat / glm-4-flash"
                    spellCheck={false}
                    tabIndex={open ? 0 : -1}
                  />
                )}
                <button
                  type="button"
                  className="btn-neutral"
                  onClick={handleFetchModels}
                  disabled={fetchingModels}
                  tabIndex={open ? 0 : -1}
                >
                  <RefreshCw
                    size={13}
                    strokeWidth={1.5}
                    className={fetchingModels ? 'spin' : ''}
                  />
                  <span>拉取模型</span>
                </button>
              </div>
              {apiModelsResult ? (
                <div className={`inline-status ${apiModelsResult.ok ? 'ok' : 'err'}`}>
                  {apiModelsResult.ok
                    ? `已拉取 ${apiModelsResult.models.length} 个可用模型`
                    : apiModelsResult.error}
                </div>
              ) : null}
            </div>

            <div className="field-stack">
              <label className="field-caption" htmlFor="custom-api-prompt">
                自定义提示词（可选）
              </label>
              <textarea
                id="custom-api-prompt"
                className="control-textarea"
                rows={2}
                value={config.customApi.systemPrompt}
                onChange={(e) => updateCustomApi({ systemPrompt: e.target.value })}
                placeholder="留空使用默认翻译提示词，可指定术语表或文风"
                tabIndex={open ? 0 : -1}
              />
            </div>

            <div className="setting-row">
              <button
                type="button"
                className="btn-neutral"
                onClick={handleTestCustomApi}
                disabled={testingApi}
                tabIndex={open ? 0 : -1}
              >
                <RefreshCw size={13} strokeWidth={1.5} className={testingApi ? 'spin' : ''} />
                <span>测试连接</span>
              </button>
              <span className="inspector-hint-inline">密钥仅保存于本机</span>
            </div>

            {apiTestResult ? (
              <div className={`inline-status ${apiTestResult.ok ? 'ok' : 'err'}`}>
                {apiTestResult.ok
                  ? `连接成功 · ${apiTestResult.latencyMs}ms · 译文：${apiTestResult.sampleTranslation}`
                  : apiTestResult.error}
              </div>
            ) : null}
          </section>
        ) : null}

        {config.engine === 'ollama' ? (
          <section className="inspector-section">
            <div className="inspector-label">Ollama 服务</div>
            <div className="setting-row">
              <input
                type="text"
                className="control-input"
                value={config.ollamaBaseUrl}
                onChange={(e) => onUpdateConfig({ ollamaBaseUrl: e.target.value })}
                placeholder="http://127.0.0.1:11434"
                spellCheck={false}
                tabIndex={open ? 0 : -1}
              />
              <button
                type="button"
                className="btn-neutral"
                onClick={handleCheckOllama}
                disabled={checkingOllama}
                tabIndex={open ? 0 : -1}
              >
                <RefreshCw size={13} strokeWidth={1.5} className={checkingOllama ? 'spin' : ''} />
                <span>检测</span>
              </button>
            </div>
            <div className="field-stack">
              <label className="field-caption" htmlFor="ollama-model-input">
                模型名称
              </label>
              {ollamaStatus?.available && ollamaStatus.models.length > 0 ? (
                <select
                  id="ollama-model-input"
                  className="control-input"
                  value={config.ollamaModel}
                  onChange={(e) => onUpdateConfig({ ollamaModel: e.target.value })}
                  tabIndex={open ? 0 : -1}
                >
                  {ollamaStatus.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="ollama-model-input"
                  type="text"
                  className="control-input"
                  value={config.ollamaModel}
                  onChange={(e) => onUpdateConfig({ ollamaModel: e.target.value })}
                  placeholder="qwen2.5:7b"
                  spellCheck={false}
                  tabIndex={open ? 0 : -1}
                />
              )}
            </div>
            {ollamaStatus ? (
              <div className={`inline-status ${ollamaStatus.available ? 'ok' : 'err'}`}>
                {ollamaStatus.available
                  ? `已连接，检测到 ${ollamaStatus.models.length} 个本地模型`
                  : `连接失败：${ollamaStatus.error || '请确认 Ollama 服务已启动'}`}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="inspector-section">
          <div className="inspector-label-row">
            <span className="inspector-label">正文字号</span>
            <span className="tabular-readout">{config.fontSize}px</span>
          </div>
          <input
            type="range"
            className="control-range"
            min={13}
            max={20}
            value={config.fontSize}
            onChange={(e) => onUpdateConfig({ fontSize: Number(e.target.value) })}
            tabIndex={open ? 0 : -1}
          />
        </section>

        <section className="inspector-section inspector-toggle-row">
          <div>
            <div className="inspector-label">自动翻译</div>
            <div className="inspector-desc">停止输入 900ms 后自动翻译短文</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.autoTranslate}
            aria-label="自动翻译"
            className={`switch-control ${config.autoTranslate ? 'is-on' : ''}`}
            onClick={() => onUpdateConfig({ autoTranslate: !config.autoTranslate })}
            tabIndex={open ? 0 : -1}
          >
            <span className="switch-thumb" />
          </button>
        </section>
      </div>
    </aside>
  );
};
