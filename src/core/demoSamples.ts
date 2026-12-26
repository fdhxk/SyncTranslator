import type { LanguageCode, ParagraphPair } from '../types/alignment';
import { createAlignmentSpans } from './aligner';
import { buildParagraphSourceString, renderParagraphTarget } from './deletionEngine';

export interface DemoSample {
  id: string;
  label: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  description: string;
  pairs: Array<{
    sourceSentences: Array<{
      src: string;
      tgt: string;
      proj?: string;
    }>;
  }>;
}

export const DEMO_SAMPLES: DemoSample[] = [
  {
    id: 'zh-en',
    label: '中 → 英 示例',
    sourceLang: 'zh-Hans',
    targetLang: 'en',
    description: '体验选中右侧译文高亮左侧原文，删除译文同步裁剪原文',
    pairs: [
      {
        sourceSentences: [
          {
            src: '我今天去了北京的故宫和长城，感觉非常震撼。',
            tgt: 'I went to the Forbidden City and the Great Wall in Beijing today, and it felt amazing.',
            proj:
              '0:1-0:1 1:3-59:64 3:5-2:9 5:7-51:58 7:8-48:50 8:10-13:28 10:11-29:32 11:13-32:47 13:14-64:65 14:16-73:77 16:20-77:85 20:21-85:86',
          },
          {
            src: '红墙黄瓦的古老建筑和绵延起伏的山峦让我流连忘返。',
            tgt: 'The ancient architecture with red walls and yellow tiles and the rolling mountains made me reluctant to leave.',
            proj:
              '0:1-24:27 1:2-28:32 2:3-33:37 3:4-38:43 4:5-44:49 5:6-50:54 6:7-55:59 7:8-60:65 8:9-66:70 9:10-71:73 10:12-74:77 13:14-78:80 14:15-81:82 15:17-83:90 17:21-91:96 21:22-96:97',
          },
        ],
      },
      {
        sourceSentences: [
          {
            src: '这款双向联动翻译工具支持多语种分段对照，可以帮你快速精简文案。',
            tgt: 'This bidirectional linked translation tool supports multilingual paragraph comparison and can help you quickly streamline copy.',
            proj:
              '0:2-0:4 2:6-23:30 6:10-31:49 10:12-50:62 12:16-63:87 16:18-88:98 18:20-99:103 20:22-104:107 22:24-108:113 24:26-114:121 26:28-122:128 28:29-128:129',
          },
        ],
      },
    ],
  },
  {
    id: 'zh-ja',
    label: '中 → 日 示例',
    sourceLang: 'zh-Hans',
    targetLang: 'ja',
    description: '体验中日文无空格分词与词句级双向高亮、联动删除',
    pairs: [
      {
        sourceSentences: [
          {
            src: '春天的京都樱花盛开，吸引了来自世界各地的游客。',
            tgt: '春の京都は桜が満開で、世界中からの観光客を魅了しています。',
            proj:
              '0:2-0:1 2:3-1:2 3:5-2:4 5:7-4:6 7:9-6:9 9:10-9:10 10:12-10:12 12:14-13:15 14:16-16:18 16:18-18:20 18:19-20:21 19:21-22:28 21:22-28:29',
          },
          {
            src: '古老的寺庙和宁静的竹林让人感到心旷神怡。',
            tgt: '古いお寺と静かな竹林は人々に爽やかな気分を与えてくれます。',
            proj:
              '0:2-0:2 2:4-2:5 5:6-5:6 6:8-6:8 8:10-9:11 10:12-11:13 13:15-18:21 15:19-13:17 19:20-28:29',
          },
        ],
      },
    ],
  },
  {
    id: 'en-zh',
    label: '英 → 中 示例',
    sourceLang: 'en',
    targetLang: 'zh-Hans',
    description: '体验英文删词同步修改中文原文并自动清理多余空格与标点',
    pairs: [
      {
        sourceSentences: [
          {
            src: 'Modern desktop applications combine local performance with intelligent cloud services.',
            tgt: '现代桌面应用程序将本地性能与智能云服务相结合。',
            proj:
              '0:6-0:2 6:14-2:6 14:26-6:11 26:34-11:13 34:39-13:14 39:50-14:17 50:54-17:18 54:64-18:21 64:72-21:24 72:82-24:29 82:83-29:30',
          },
          {
            src: 'Users can edit translated text freely while keeping the original document perfectly synchronized.',
            tgt: '用户可以自由编辑译文，同时保持原始文档完美同步。',
            proj:
              '0:5-0:2 5:9-2:4 9:13-4:8 13:21-8:12 21:26-12:14 26:31-14:16 31:38-16:18 38:46-18:22 46:56-22:26 56:62-26:28 62:75-28:32 75:83-32:34 83:84-34:35',
          },
        ],
      },
    ],
  },
];

export function buildParagraphsFromDemo(sample: DemoSample): ParagraphPair[] {
  return sample.pairs.map((pair, pIdx) => {
    const sentences = pair.sourceSentences.map((item, sIdx) => {
      const links = createAlignmentSpans(
        item.src,
        item.tgt,
        sample.sourceLang,
        sample.targetLang,
        item.proj
      );
      const srcTrailing =
        sample.sourceLang === 'en' && sIdx < pair.sourceSentences.length - 1 ? ' ' : '';

      return {
        id: `demo_p${pIdx}_s${sIdx}`,
        originalSource: item.src,
        currentSource: item.src,
        originalTarget: item.tgt,
        currentTarget: item.tgt,
        links,
        leadingSpace: '',
        trailingSpace: srcTrailing,
        translated: true,
      };
    });

    const partial: ParagraphPair = {
      id: `demo_p${pIdx}`,
      originalSource: '',
      currentSource: '',
      originalTarget: '',
      currentTarget: '',
      sentences,
      detectedSourceLang: sample.sourceLang,
      translated: true,
    };

    const fullSrc = buildParagraphSourceString(sentences);
    const fullTgt = renderParagraphTarget(partial, sample.targetLang);

    return {
      ...partial,
      originalSource: fullSrc,
      currentSource: fullSrc,
      originalTarget: fullTgt,
      currentTarget: fullTgt,
    };
  });
}
