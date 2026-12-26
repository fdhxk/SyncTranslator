export type LanguageCode =
  | 'auto'
  | 'zh-Hans'
  | 'zh-Hant'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'ru'
  | 'pt'
  | 'it'
  | 'ar'
  | 'vi'
  | 'th';

export type EngineId = 'volc' | 'google' | 'customApi' | 'ollama';

export interface CustomApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
}

export interface AlignmentSpan {
  id: string;
  srcStart: number;
  srcEnd: number;
  tgtStart: number;
  tgtEnd: number;
  confidence: number;
  source: 'native' | 'heuristic';
}

export interface DeletedGhost {
  id: string;
  paragraphId: string;
  sentenceId: string;
  sentenceOffset: number;
  paragraphOffset: number;
  deletedText: string;
  timestamp: number;
}

export interface SentencePair {
  id: string;
  originalSource: string;
  currentSource: string;
  originalTarget: string;
  currentTarget: string;
  links: AlignmentSpan[];
  leadingSpace: string;
  trailingSpace: string;
  isCodeBlock?: boolean;
  translated?: boolean;
}

export interface ParagraphPair {
  id: string;
  originalSource: string;
  currentSource: string;
  originalTarget: string;
  currentTarget: string;
  sentences: SentencePair[];
  detectedSourceLang?: string;
  isCodeBlock?: boolean;
  translated?: boolean;
}

export interface TranslationBatchItem {
  text: string;
  translatedText: string;
  detectedLanguage?: string;
  alignmentProj?: string;
}

export interface TranslationResponse {
  engineUsed: EngineId;
  items: TranslationBatchItem[];
  warning?: string;
  canceled?: boolean;
}

export interface TranslateProgress {
  requestId: string;
  completedBatches: number;
  totalBatches: number;
  completedSentences: number;
  totalSentences: number;
}

export interface SelectionMatch {
  paragraphId: string;
  sentenceId: string;
  srcStart: number;
  srcEnd: number;
  tgtStart: number;
  tgtEnd: number;
  paragraphSrcStart: number;
  paragraphSrcEnd: number;
  confidence: number;
}

export interface SourcePreviewSegment {
  paragraphId: string;
  text: string;
  highlighted: boolean;
}

export interface SelectionAnalysis {
  selectedTargetText: string;
  matches: SelectionMatch[];
  sourcePreviewSegments: SourcePreviewSegment[];
  willDeleteSource: boolean;
  predictedDeletionSummary: string;
  isManualInsertion: boolean;
}

export interface DeletionEvent {
  deletedSourceTexts: string[];
  ghosts: DeletedGhost[];
  sourceChanged: boolean;
}

export interface AppConfig {
  engine: EngineId;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  customApi: CustomApiConfig;
  ollamaBaseUrl: string;
  ollamaModel: string;
  theme: 'light' | 'dark';
  fontSize: number;
  autoTranslate: boolean;
}
