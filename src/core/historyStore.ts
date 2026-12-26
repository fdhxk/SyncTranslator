import type { DeletedGhost, ParagraphPair } from '../types/alignment';

export interface HistorySnapshot {
  paragraphs: ParagraphPair[];
  ghosts: DeletedGhost[];
  description: string;
}

export interface HistoryState {
  past: HistorySnapshot[];
  present: HistorySnapshot;
  future: HistorySnapshot[];
}

const MAX_HISTORY = 80;

function deepCloneParagraphs(paragraphs: ParagraphPair[]): ParagraphPair[] {
  return paragraphs.map((p) => ({
    ...p,
    sentences: p.sentences.map((s) => ({
      ...s,
      links: s.links.map((l) => ({ ...l })),
    })),
  }));
}

export function createHistoryState(
  initialParagraphs: ParagraphPair[],
  ghosts: DeletedGhost[] = [],
  description = '初始状态'
): HistoryState {
  return {
    past: [],
    present: {
      paragraphs: deepCloneParagraphs(initialParagraphs),
      ghosts: [...ghosts],
      description,
    },
    future: [],
  };
}

export function pushHistory(
  state: HistoryState,
  paragraphs: ParagraphPair[],
  ghosts: DeletedGhost[],
  description: string
): HistoryState {
  const nextPast = [...state.past, state.present].slice(-MAX_HISTORY);
  return {
    past: nextPast,
    present: {
      paragraphs: deepCloneParagraphs(paragraphs),
      ghosts: [...ghosts],
      description,
    },
    future: [],
  };
}

export function undoHistory(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, MAX_HISTORY),
  };
}

export function redoHistory(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present].slice(-MAX_HISTORY),
    present: next,
    future: state.future.slice(1),
  };
}

export function canUndo(state: HistoryState): boolean {
  return state.past.length > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.future.length > 0;
}
