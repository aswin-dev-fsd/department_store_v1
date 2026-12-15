import { formatPaise, type Item, type Page } from '@ds/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { api, ApiError } from '../api/client';
import { errorMessage } from '../api/errors';
import { t } from '../i18n/t';
import { BarcodeIcon } from './icons';
import { KeyHint } from './ui';
import { itemLookupPaths, itemSearchPath } from '../purchases/paths';

interface ItemPickerProps {
  /** Runs with the chosen item; the box then empties, ready for the next one. */
  onPick: (item: Item) => void;
  label?: string;
  /** Lets the screen put the cursor back here (e.g. after the last field of a line). */
  inputRef?: Ref<HTMLInputElement>;
  /** A key that brings the cursor here (the billing screen's F2), shown after the label. */
  keyHint?: string;
  /**
   * A key pressed while the box is empty and no list is open (the billing screen uses + − Delete
   * ↑ ↓ Esc on its lines). Return true when it was used, and the box ignores it.
   */
  onIdleKey?: (key: string) => boolean;
  /** The line of help under the box; the default explains Enter and the arrow keys. */
  hint?: string;
  /** Grey example text while the box is empty. */
  placeholder?: string;
  /**
   * The billing counter's look: a taller box with a barcode mark, and a match list that also shows
   * the stock and the price. It works the same either way.
   */
  counter?: boolean;
}

/** The exact item for a scanned barcode or typed code, or null when neither matches. */
async function findExact(text: string): Promise<Item | null> {
  for (const path of itemLookupPaths(text)) {
    try {
      return await api.get<Item>(path);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  return null;
}

/** How long typing must pause before a name search is sent. */
const SEARCH_DELAY_MS = 250;

/** Text with a letter in it, at least 2 characters: worth searching names as it is typed. */
function looksLikeName(text: string): boolean {
  return text.trim().length >= 2 && /\p{L}/u.test(text);
}

/**
 * Pick an active item of the branch, the fast way first: scan a barcode or type a code and press
 * Enter. Typing letters lists the names that match as you type; arrow keys move, Enter picks the
 * one moved to, Escape closes. Enter without moving always tries the exact barcode or code first,
 * so a scanned or typed code is never mistaken for a name match; if nothing matches exactly, it
 * picks the highlighted item of the list on screen, or, with no list yet, searches and lists the
 * text, and a second Enter picks the first. Used by purchases and billing.
 */
export function ItemPicker({
  onPick,
  label = t('picker.label'),
  inputRef,
  keyHint,
  onIdleKey,
  hint = t('picker.hint'),
  placeholder,
  counter = false,
}: ItemPickerProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState('');
  const [matches, setMatches] = useState<Item[] | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Whether Enter should pick from the list: after an arrow key, or after Enter itself listed it
  const [listChosen, setListChosen] = useState(false);
  const searchId = useRef(0);

  // Typing letters: search names after a short pause; a newer search replaces an older one
  useEffect(() => {
    if (!looksLikeName(text)) return;
    const id = ++searchId.current;
    const timer = setTimeout(() => {
      api
        .get<Page<Item>>(itemSearchPath(text))
        .then((page) => {
          if (id !== searchId.current) return;
          setMatches(page.items.length > 0 ? page.items : null);
          setActive(0);
          setListChosen(false);
        })
        .catch(() => {
          // A failed search while typing shows nothing; Enter reports the problem
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  function pick(item: Item) {
    searchId.current++;
    onPick(item);
    setText('');
    setMatches(null);
    setProblem(null);
    setListChosen(false);
  }

  /** Enter: the exact barcode or code first; otherwise the highlighted item of a list on screen. */
  async function find(shown: Item | undefined) {
    const query = text.trim();
    if (query === '' || busy) return;
    setBusy(true);
    setProblem(null);
    searchId.current++;
    try {
      const exact = await findExact(query);
      if (exact) {
        pick(exact);
        return;
      }
      if (shown) {
        pick(shown);
        return;
      }
      const page = await api.get<Page<Item>>(itemSearchPath(query));
      if (page.items.length === 0) {
        setProblem(t('picker.noMatch', { text: query }));
      } else {
        setMatches(page.items);
        setActive(0);
        setListChosen(true);
      }
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (text === '' && !matches && onIdleKey?.(event.key)) {
      event.preventDefault();
      return;
    }
    if (matches && event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, matches.length - 1));
      setListChosen(true);
    } else if (matches && event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
      setListChosen(true);
    } else if (matches && event.key === 'Escape') {
      event.preventDefault();
      setMatches(null);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (matches && listChosen && matches[active]) pick(matches[active]);
      else void find(matches?.[active]);
    }
  }

  return (
    <div className="relative">
      <label
        htmlFor={id}
        className={`block ${counter ? 'mb-1.5 text-[1.0625rem] font-semibold' : 'mb-1 text-sm font-medium text-slate-800'}`}
      >
        {label}
        {keyHint && <KeyHint>{keyHint}</KeyHint>}
      </label>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          type="text"
          autoComplete="off"
          role="combobox"
          aria-expanded={matches !== null}
          aria-controls={listId}
          aria-activedescendant={matches ? `${listId}-${active}` : undefined}
          aria-describedby={`${id}-hint`}
          aria-keyshortcuts={keyHint}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setMatches(null);
            setProblem(null);
          }}
          onKeyDown={onKeyDown}
          className={`w-full rounded-md bg-white ${
            counter
              ? 'h-13 border-2 border-navy pr-4 pl-17.5 text-xl placeholder:text-slate-500 focus-visible:border-blue-700 focus-visible:outline-3 focus-visible:outline-blue-300'
              : 'h-11 border border-slate-400 px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700'
          }`}
        />
        {counter && (
          <span className="pointer-events-none absolute inset-y-0.5 left-0.5 grid w-13.5 place-items-center rounded-l-sm border-r border-counter-rule bg-counter-tint text-navy">
            <BarcodeIcon className="h-5.5 w-7" />
          </span>
        )}
      </div>
      <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">
        {busy ? t('picker.searching') : hint}
      </p>
      {problem && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {problem}
        </p>
      )}
      {matches && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('picker.matches')}
          className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-md border border-slate-300 bg-white shadow-lg"
        >
          {matches.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                // Keep the focus in the box, so typing can continue after the pick
                event.preventDefault();
                pick(item);
              }}
              className={`cursor-pointer px-3 ${counter ? 'flex items-baseline gap-x-4 py-2.5' : 'py-2'} ${index === active ? 'bg-blue-100' : ''}`}
            >
              <span className="font-medium">{item.name}</span>{' '}
              <span className="text-sm text-slate-600">
                {t('picker.codeLine', { code: item.code })}
              </span>
              {counter && (
                <>
                  <span className="ml-auto text-sm whitespace-nowrap text-slate-600">
                    {t('billing.inStock', { count: item.stock })}
                  </span>
                  <span className="w-24 text-right font-semibold whitespace-nowrap">
                    {formatPaise(item.sellingPricePaise)}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
