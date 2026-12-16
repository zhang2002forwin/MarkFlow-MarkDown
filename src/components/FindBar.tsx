import { useCallback, useEffect, useRef, useState } from 'react';
import { CaseSensitive, ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';

export interface FindResult {
  index: number;
  total: number;
}

export interface FindBarProps {
  initialQuery: string;
  /** 每次父组件希望重新聚焦输入框时递增 */
  focusSeq: number;
  focusTarget: 'find' | 'replace';
  replaceHint?: string;
  onClose: () => void;
  onSearch: (query: string, caseSensitive: boolean) => FindResult;
  onNext: (query: string, caseSensitive: boolean) => FindResult;
  onPrev: (query: string, caseSensitive: boolean) => FindResult;
  onReplaceNext: (query: string, caseSensitive: boolean, replacement: string) => FindResult;
  onReplaceAll: (query: string, caseSensitive: boolean, replacement: string) => FindResult;
}

export function FindBar(props: FindBarProps) {
  const { initialQuery, focusSeq, focusTarget, replaceHint, onClose, onSearch, onNext, onPrev, onReplaceNext, onReplaceAll } =
    props;

  const [query, setQuery] = useState(initialQuery);
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [showReplace, setShowReplace] = useState(focusTarget === 'replace');
  const [result, setResult] = useState<FindResult>({ index: -1, total: 0 });

  const findInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const queryRef = useRef(query);
  const caseRef = useRef(caseSensitive);
  const replacementRef = useRef(replacement);
  queryRef.current = query;
  caseRef.current = caseSensitive;
  replacementRef.current = replacement;

  const canReplace = !replaceHint;

  // 聚焦（Ctrl+F / Ctrl+H）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (focusTarget === 'replace') {
        setShowReplace(true);
        replaceInputRef.current?.focus();
        replaceInputRef.current?.select();
      } else {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }
    }, 20);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSeq]);

  // 查询条件变化时重新统计
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = onSearch(query, caseSensitive);
      setResult(next);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [query, caseSensitive, onSearch]);

  const goNext = useCallback(() => {
    if (!queryRef.current) return;
    setResult(onNext(queryRef.current, caseRef.current));
  }, [onNext]);

  const goPrev = useCallback(() => {
    if (!queryRef.current) return;
    setResult(onPrev(queryRef.current, caseRef.current));
  }, [onPrev]);

  const doReplaceNext = useCallback(() => {
    if (!queryRef.current) return;
    setResult(onReplaceNext(queryRef.current, caseRef.current, replacementRef.current));
  }, [onReplaceNext]);

  const doReplaceAll = useCallback(() => {
    if (!queryRef.current) return;
    setResult(onReplaceAll(queryRef.current, caseRef.current, replacementRef.current));
  }, [onReplaceAll]);

  // Esc 关闭；F3 / Shift+F3 跳转
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'F3') {
        event.preventDefault();
        if (event.shiftKey) goPrev();
        else goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onClose]);

  const countText = !query
    ? ''
    : result.total === 0
      ? '无结果'
      : result.index >= 0
        ? `${result.index + 1} / ${result.total}`
        : `${result.total} 个`;

  return (
    <div className="findbar" role="search" aria-label="查找与替换">
      <div className="find-row">
        <div className="find-input-wrap">
          <Search size={14} />
          <input
            ref={findInputRef}
            className="find-input"
            value={query}
            placeholder="查找…"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) goPrev();
                else goNext();
              }
            }}
          />
          <span className={`find-count${query && result.total === 0 ? ' no-result' : ''}`}>{countText}</span>
        </div>
        <button
          type="button"
          className={`find-btn${caseSensitive ? ' active' : ''}`}
          title="区分大小写"
          aria-label="区分大小写"
          aria-pressed={caseSensitive}
          onClick={() => setCaseSensitive((prev) => !prev)}
        >
          <CaseSensitive size={16} />
        </button>
        <button type="button" className="find-btn" title="上一个（Shift + Enter）" aria-label="上一个" onClick={goPrev}>
          <ChevronUp size={16} />
        </button>
        <button type="button" className="find-btn" title="下一个（Enter）" aria-label="下一个" onClick={goNext}>
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          className={`find-btn${showReplace ? ' active' : ''}`}
          title={canReplace ? '显示替换' : '替换仅在源代码模式可用'}
          aria-label="切换替换栏"
          onClick={() => setShowReplace((prev) => !prev)}
        >
          <Replace size={15} />
        </button>
        <button type="button" className="find-btn" title="关闭（Esc）" aria-label="关闭查找" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {showReplace ? (
        <div className="find-row">
          <div className="find-input-wrap">
            <Replace size={14} />
            <input
              ref={replaceInputRef}
              className="find-input"
              value={replacement}
              placeholder={canReplace ? '替换为…' : '替换需切换到源代码模式'}
              spellCheck={false}
              autoComplete="off"
              disabled={!canReplace}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (event.altKey) doReplaceAll();
                  else doReplaceNext();
                }
              }}
            />
          </div>
          {canReplace ? (
            <>
              <button
                type="button"
                className="find-btn text primary"
                title="替换当前匹配项"
                onClick={doReplaceNext}
                disabled={!query}
              >
                替换
              </button>
              <button
                type="button"
                className="find-btn text"
                title="替换全部匹配项"
                onClick={doReplaceAll}
                disabled={!query}
              >
                全部替换
              </button>
            </>
          ) : (
            <span className="find-hint">{replaceHint}</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
